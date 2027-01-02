// TASKS-TEDI 100 against the database: a choice answered in the person's own
// words is stored as they wrote it, shown so wherever it is read, asked back
// so when it is changed, and is "other" to the conditions. The model is the
// test's own.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  channels,
  costItems,
  fieldRecords,
  intakeEvents,
  offers,
  profileSnapshots,
  snapshotRecords,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { costLines } from "../cash/inputs";
import { offerOf, ownOutcome, ownReadFrom } from "../../components/intake/understand";
import { listChannels } from "../content/plan";
import { confidence } from "../core/confidence";
import { MAX_OWN_WORDS } from "../core/enum-value";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { withinRateLimit } from "../core/rate-limit";
import { readable } from "../parser/read-option";
import type { ReadTypedLlm } from "../parser/read-typed";
import { loadKitFacts } from "../pages/kit-load";
import { loadSiteFacts } from "../presence/load";
import { readCurrentField, writeField } from "../profile/field-store";
import { buildFactSheet } from "../profile/factsheet";
import { applicableQuestions } from "../resolver/applicability";
import { changeAnswer, changeRows, openChange } from "./change";
import { afterReading, ownAnswer, ownStep, unsureOffer } from "./own-answer";
import { bootstrapIntake, submitAnswer, submitEntities } from "./service";
import { READS_PER_HOUR, understandReply } from "./understand";

let a: string;
let p: string;
const PAYER = "fulfilment.shipping_paid_by";
const PAYER_Q = "1.4.1.5b";
const own = (words: string) => ({ kind: "value" as const, wire: ownAnswer(words) });
const askedNow = async (id: string) => (await applicableQuestions(p)).some((q) => q.id === id);
let calls = 0;
const says =
  (options: number[], outcome = "read"): ReadTypedLlm =>
  async () => {
    calls += 1;
    return { text: JSON.stringify({ outcome, options, covers_all: true }), calls: [] };
  };
const read = (
  questionId: string,
  text: string,
  llm: ReadTypedLlm,
  field: string | null = null,
  locale: "en" | "hu-HU" = "en",
) =>
  understandReply({
    ...{ accountId: a, profileId: p, questionId, field, text, today: undefined, locale, llm },
  });

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "EUR" });
  a = s.account_id;
  p = s.profile_id;
  await submitAnswer(a, p, "1.1", { kind: "value", wire: "Fernhill" });
  await submitAnswer(a, p, "1.4", { kind: "value", wire: ["physical_products"] });
  await submitAnswer(a, p, "1.4.1.5", { kind: "value", wire: true });
  await submitEntities(a, p, "3.1", [
    { name: "Mug", kind: "physical", price: { amount_major: 20, currency: "EUR" } },
    { name: "Lamp", kind: "physical", price: { amount_major: 50, currency: "EUR" } },
  ]);
});

afterAll(async () => {
  const kept = await db
    .select({ id: profileSnapshots.id })
    .from(profileSnapshots)
    .where(eq(profileSnapshots.profile_id, p));
  for (const { id } of kept) {
    await db.delete(snapshotRecords).where(eq(snapshotRecords.snapshot_id, id));
  }
  await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, p));
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, p));
  for (const t of [offers, costItems, channels, intakeEvents])
    await db.delete(t).where(eq(t.profile_id, p));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, p));
  await db.delete(accounts).where(eq(accounts.id, a));
});

describe("reading words typed under the tiles", () => {
  it("an option by name is it, in the person's language or English, with no model", async () => {
    const before = calls;
    const pays = { kind: "options", codes: ["business_pays"], whole: true };
    const label = (await openLabel("business_pays", "hu-HU")).toUpperCase();
    expect(await read(PAYER_Q, label, says([1]), null, "hu-HU")).toEqual(pays);
    expect(await read(PAYER_Q, "business pays", says([1]), null, "hu-HU")).toEqual(pays);
    expect(await read(PAYER_Q, "not sure", says([1]))).toEqual({ kind: "unknown" });
    expect(await read("1.4.1.5", "igen", says([2]))).toMatchObject({ codes: ["yes"] });
    expect(calls).toBe(before);
  });

  it("other words are read as the option they mean, or as none", async () => {
    expect(await read(PAYER_Q, "it's free", says([2]))).toMatchObject({ codes: ["business_pays"] });
    expect(await read(PAYER_Q, "whoever loses at cards", says([], "none_fits"))).toEqual({
      kind: "not_clear",
    });
    // A list of the person's own records gives the record's id.
    const listed = await readCurrentField<{ entity_ids: string[] }>(p, "offers");
    const mug = listed!.value!.entity_ids[0];
    expect(await read("3.1", "a yearly plan", says([2]), "price_model")).toMatchObject({
      codes: ["subscription"],
    });
    expect(await askedNow("3.2")).toBe(true);
    expect(await read("3.2", "the cup", says([1]))).toMatchObject({ codes: [mug] });
  });
});

/** An option's label as the question shows it in a language. */
async function openLabel(code: string, locale: "hu-HU"): Promise<string> {
  const { loadBankWords } = await import("../bank/words");
  const { optionsFor } = await import("./service");
  const q = (await applicableQuestions(p)).find((x) => x.id === PAYER_Q)!;
  const all = await optionsFor(p, q.input as never, await loadBankWords(locale), PAYER_Q);
  return all.find((o) => o.code === code)!.label;
}

describe("own words as the answer", () => {
  it("are stored as other with the exact words, and shown as typed", async () => {
    const after = await submitAnswer(a, p, PAYER_Q, own("free, but only by bike"));
    expect(await readCurrentField(p, PAYER)).toMatchObject({
      status: "answered",
      value: { code: "other", label_raw: "free, but only by bike" },
      source: { kind: "owner_input" },
    });
    const fact = after.state.record.facts.find((f) => f.key === PAYER);
    expect(JSON.stringify(fact)).toContain("free, but only by bike");
    const sheet = JSON.stringify(await buildFactSheet(p));
    expect(sheet).toContain("free, but only by bike");
  });

  it("stay the answer when they read as an option nobody took (TASKS-TEDI 152)", async () => {
    const said = "we cover it ourselves";
    expect(await read(PAYER_Q, said, says([2]))).toMatchObject({ codes: ["business_pays"] });
    await changeAnswer(a, p, PAYER, own(said));
    const kept = { code: "other", label_raw: said };
    expect(await readCurrentField(p, PAYER)).toMatchObject({ status: "answered", value: kept });
    expect((await openChange(p, PAYER)).now).toMatchObject({ kind: "value", wire: kept });
    expect(JSON.stringify(await buildFactSheet(p))).toContain(said);
    await changeAnswer(a, p, PAYER, own("free, but only by bike"));
  });

  it("come back in the field when opened, and can become an option or 'not sure'", async () => {
    const card = await openChange(p, PAYER);
    expect(card.question.own_words).toBe(true);
    expect(card.now).toEqual({
      kind: "value",
      wire: { code: "other", label_raw: "free, but only by bike" },
      estimate: false,
    });
    await changeAnswer(a, p, PAYER, { kind: "value", wire: "business_pays" });
    expect((await readCurrentField(p, PAYER))?.value).toEqual({ code: "business_pays" });
    await changeAnswer(a, p, PAYER, own("I don't know"));
    expect(await readCurrentField(p, PAYER)).toMatchObject({ status: "unknown", value: null });
  });

  it("are refused where a yes, a no or a record is the only answer", async () => {
    await expect(
      changeAnswer(a, p, "fulfilment.ships_products", own("sometimes")),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("stand beside the ticks, count as other to the conditions, and are asked for no second time", async () => {
    expect(await askedNow("1.4a")).toBe(false);
    await changeAnswer(a, p, "identity.sells", {
      kind: "value",
      wire: ["physical_products", ownAnswer("bike tours")],
    });
    expect((await readCurrentField(p, "identity.sells"))?.value).toEqual([
      { code: "physical_products" },
      { code: "other", label_raw: "bike tours" },
    ]);
    // The words are the answer: nothing is written beside them, and nothing asks for them again.
    expect(await askedNow("1.4a")).toBe(false);
    expect(await askedNow(PAYER_Q)).toBe(true);
    expect(await readCurrentField(p, "identity.sells_other")).toBeNull();
  });

  it("with \u201cOther\u201d ticked beside them are the words alone", async () => {
    await changeAnswer(a, p, "identity.sells", {
      kind: "value",
      wire: ["physical_products", "other", ownAnswer("boat tours")],
    });
    expect((await readCurrentField(p, "identity.sells"))?.value).toEqual([
      { code: "physical_products" },
      { code: "other", label_raw: "boat tours" },
    ]);
  });

  it("given to the question that asks after a bare \u201cOther\u201d, answer the choice itself", async () => {
    await changeAnswer(a, p, "identity.sells", {
      kind: "value",
      wire: ["physical_products", "other"],
    });
    expect(await askedNow("1.4a")).toBe(true);
    await expect(
      submitAnswer(a, p, "1.4a", { kind: "value", wire: "w".repeat(MAX_OWN_WORDS + 1) }),
    ).rejects.toMatchObject({ code: "words_too_long" });
    await submitAnswer(a, p, "1.4a", { kind: "value", wire: "guided bike tours" });
    expect((await readCurrentField(p, "identity.sells"))?.value).toEqual([
      { code: "physical_products" },
      { code: "other", label_raw: "guided bike tours" },
    ]);
    expect(await readCurrentField(p, "identity.sells_other")).toBeNull();
    expect(await askedNow("1.4a")).toBe(false);
  });

  it("kept before the limit, they let another tick be saved, and only new ones are held to it", async () => {
    const long = `${"guided tours by bike and by boat, ".repeat(7)}all year`;
    expect(long.length).toBeGreaterThan(MAX_OWN_WORDS);
    await changeAnswer(a, p, "identity.sells", { kind: "value", wire: ["services", "other"] });
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      p,
      createField<string>({
        id: fieldId("identity.sells_other"),
        value: long,
        status: "answered",
        confidence: confidence(0.75),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    const save = (words: string) =>
      changeAnswer(a, p, "identity.sells", {
        kind: "value",
        wire: ["services", "physical_products", ownAnswer(words)],
      });
    await expect(save(`${long} long`)).rejects.toMatchObject({ code: "words_too_long" });
    await save(long);
    expect((await readCurrentField(p, "identity.sells"))?.value).toEqual([
      { code: "services" },
      { code: "physical_products" },
      { code: "other", label_raw: long },
    ]);
  });

  it("are refused where the next questions hang on the answer", async () => {
    await expect(submitAnswer(a, p, "1.5", own("somewhere in between"))).rejects.toMatchObject({
      status: 422,
    });
    expect(await readCurrentField(p, "identity.stage")).toBeNull();
  });
});

describe("a kind of business in the owner's words", () => {
  it("is what the pages and the website draft call it", async () => {
    await submitAnswer(a, p, "1.2", own("bike café"));
    expect((await loadKitFacts(p, "hu-HU")).business_type).toBe("bike café");
    expect(JSON.stringify(await loadSiteFacts(p, "en"))).toContain("bike café");
    expect(await readCurrentField(p, "identity.business_type_other")).toBeNull();
  });
});

describe("own words in a table's row", () => {
  it("are kept, name the row, and leave a cost with no frequency rather than out of sight", async () => {
    await submitEntities(a, p, "5.1", [
      {
        category: ownAnswer("bike repairs"),
        amount: { amount_major: 40, currency: "EUR" },
        cadence: ownAnswer("whenever one breaks"),
      },
    ]);
    const [row] = await db.select().from(costItems).where(eq(costItems.profile_id, p));
    expect(await readCurrentField(p, `costs.${row!.id}.cadence`)).toMatchObject({
      value: { code: "other", label_raw: "whenever one breaks" },
    });
    const facts = new Map(
      await Promise.all(
        ["category", "cadence", "amount"].map(async (f) => {
          const key = `costs.${row!.id}.${f}`;
          return [key, (await readCurrentField<unknown>(p, key))!] as const;
        }),
      ),
    );
    const [line] = costLines(facts, [{ id: row!.id, bucket: "fixed" }]);
    expect(line).toMatchObject({ label: "bike repairs", cadence: null });
  });

  it("an offer's kind takes its own codes alone, and says so", async () => {
    const now = (await readCurrentField<{ entity_ids: string[] }>(p, "offers"))!.value!.entity_ids;
    const rows = now.map((id) => ({ id }));
    await expect(
      changeRows(a, p, "offers", [...rows, { name: "Tour", kind: ownAnswer("a ride") }]),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("a channel is called what the owner called it", async () => {
    const question = (await applicableQuestions(p)).find(
      (q) => (q.input as { entity_schema?: string }).entity_schema === "channel",
    );
    await submitEntities(a, p, question!.id, [{ type: ownAnswer("church fairs") }]);
    expect((await listChannels(p))[0]).toMatchObject({ type: "other", label: "church fairs" });
  });
});

// The card's own steps (components/intake/QuestionCard recordOwn) with the
// database behind them. The reader's reply is given: which options it names,
// "?" for "does not know", none for "none fits".
describe("typed, pressed on, saved and read back (TASKS-TEDI 152)", () => {
  type Press = "next" | "take" | "keep";
  /** What the last press did, when it saved nothing; otherwise "saved". */
  async function typed(
    field: string,
    text: string,
    reader: string[] | "?",
    press: Press | null,
    locale: "en" | "hu-HU",
  ): Promise<string> {
    const { question } = await openChange(p, field, locale);
    const boolean = question.input_type === "boolean";
    const offered = boolean
      ? [
          { code: "yes", label: "Yes" },
          { code: "no", label: "No" },
        ]
      : question.options;
    const state = {
      ...{ type: question.input_type, text, offered, picked: [] as string[] },
      ...{ takesUnknown: question.allow_unknown, ownWords: question.own_words === true },
      ...{ canLookUp: false, decidesNext: question.decides_next === true },
    };
    const save = async (codes: string[], words: string | null) => {
      if (codes[0] === "__unknown__") await changeAnswer(a, p, field, { kind: "unknown" });
      else {
        const kept = words === null ? [] : [ownAnswer(words)];
        const all = [...codes, ...kept];
        const one = boolean ? codes[0] === "yes" : all[0];
        const wire = question.input_type === "multi_select" ? all : one;
        await changeAnswer(a, p, field, { kind: "value", wire });
      }
      return "saved";
    };
    let step = ownStep(state, null);
    if (step.do === "read") {
      const numbers =
        reader === "?"
          ? []
          : reader.map((c) => readable(offered).findIndex((o) => o.code === c) + 1);
      expect(numbers).not.toContain(0);
      const outcome = reader === "?" ? "does_not_know" : numbers.length ? "read" : "none_fits";
      const out = await read(question.id, step.words, says(numbers, outcome), null, locale);
      const unsure = unsureOffer(state, "Not sure");
      const found = ownReadFrom(out, step.words, offered, [], locale, unsure);
      step = afterReading(state, ownOutcome(out, found));
      const offer = offerOf(found, []);
      expect(offer !== null, text).toBe(press !== null);
      if (offer && press === "take") return save(offer.codes, null);
      if (offer && press === "keep") return save([], offer.words);
      if (offer) step = ownStep(state, offer);
    }
    if (step.do === "unknown") return save(["__unknown__"], null);
    return step.do === "send" ? save(step.codes, step.words) : step.do;
  }
  const stored = async (field: string) => {
    const now = await readCurrentField(p, field);
    return now?.status === "unknown" ? "unknown" : now?.value;
  };
  const words = (label_raw: string) => ({ code: "other", label_raw });

  it.each<[string, string[] | "?", Press | null, "en" | "hu-HU", unknown]>([
    ["Business pays.", [], null, "en", { code: "business_pays" }],
    ["we cover it ourselves", ["business_pays"], "next", "en", words("we cover it ourselves")],
    ["we cover the courier", ["business_pays"], "take", "en", { code: "business_pays" }],
    ["customer pays, business pays", [], null, "en", words("customer pays, business pays")],
    ["4.90", [], null, "en", words("4.90")],
    ["I'd rather not say", [], null, "en", words("I'd rather not say")],
    ["asdf qwer", [], null, "en", words("asdf qwer")],
    ["not sure", [], null, "en", "unknown"],
    ["ask my husband", "?", "next", "en", words("ask my husband")],
    ["you'd have to ask him", "?", "take", "en", "unknown"],
    ["mi álljuk", ["business_pays"], "keep", "hu-HU", words("mi álljuk")],
    ["fele-fele", ["mixed"], "next", "hu-HU", words("fele-fele")],
    [
      "50 euró felett ingyen",
      ["free_over_threshold"],
      "take",
      "hu-HU",
      { code: "free_over_threshold" },
    ],
    ["ezt nem mondanám meg", [], null, "hu-HU", words("ezt nem mondanám meg")],
    ["nem tudom", [], null, "hu-HU", "unknown"],
  ])("who pays for shipping: %s", async (text, reader, press, locale, expected) => {
    expect(await typed(PAYER, text, reader, press, locale)).toBe("saved");
    expect(await stored(PAYER)).toEqual(expected);
    const { now } = await openChange(p, PAYER, locale);
    if (expected === "unknown") expect(now).toMatchObject({ kind: "unknown" });
    else {
      const own = (expected as { label_raw?: string }).label_raw;
      expect(now).toMatchObject({ wire: own ? expected : (expected as { code: string }).code });
    }
  });

  it("nothing in it, or no answer a yes/no can hold: what was there stays", async () => {
    const before = await stored(PAYER);
    expect(await typed(PAYER, "???", [], null, "en")).toBe("empty");
    expect(await stored(PAYER)).toEqual(before);
    const ships = "fulfilment.ships_products";
    expect(await typed(ships, "csak ha kérik", ["no"], "next", "hu-HU")).toBe("take_or_choose");
    expect(await typed(ships, "a kék", [], null, "hu-HU")).toBe("not_yes_or_no");
    expect(await stored(ships)).toBe(true);
    expect(await askedNow(PAYER_Q)).toBe(true);
  });

  it("an answer the next questions hang on is never lost to a Next out of habit", async () => {
    const sells = "identity.sells";
    const STOCK_Q = "1.4.1.2";
    const before = await stored(sells);
    expect(await typed(sells, "kézműves gyertyák", ["physical_products"], "next", "hu-HU")).toBe(
      "take_or_keep",
    );
    expect(await stored(sells)).toEqual(before);
    await typed(sells, "handmade candles", ["physical_products"], "keep", "en");
    expect(await stored(sells)).toEqual([words("handmade candles")]);
    expect(await askedNow(STOCK_Q)).toBe(false);
    await typed(sells, "handmade candles", ["physical_products"], "take", "en");
    expect(await stored(sells)).toEqual([{ code: "physical_products" }]);
    expect(await askedNow(STOCK_Q)).toBe(true);

    await submitAnswer(a, p, "11.1a", { kind: "value", wire: "sole_trader" });
    expect(await askedNow("11.1b")).toBe(true);
    const legal = "legal.entity_type";
    expect(await typed(legal, "még nincs cégem", ["not_registered"], "next", "hu-HU")).toBe(
      "take_or_keep",
    );
    await typed(legal, "még nincs cégem", ["not_registered"], "take", "hu-HU");
    expect(await askedNow("11.1b")).toBe(false);
  });
});

describe("past the hour's cap", () => {
  it("no model is asked: the words are unread, and the card asks before it keeps them", async () => {
    for (let i = 0; i < READS_PER_HOUR; i++) {
      await withinRateLimit(`read-typed:${p}`, READS_PER_HOUR, 3_600_000);
    }
    const before = calls;
    expect(await read(PAYER_Q, "it's free", says([2]))).toEqual({ kind: "unread" });
    expect(await read(PAYER_Q, "mixed", says([2]))).toMatchObject({ codes: ["mixed"] });
    expect(calls).toBe(before);
  });
});
