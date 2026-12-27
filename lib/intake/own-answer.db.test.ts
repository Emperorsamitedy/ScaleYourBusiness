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
import { listChannels } from "../content/plan";
import { withinRateLimit } from "../core/rate-limit";
import type { ReadTypedLlm } from "../parser/read-typed";
import { loadKitFacts } from "../pages/kit-load";
import { loadSiteFacts } from "../presence/load";
import { readCurrentField } from "../profile/field-store";
import { buildFactSheet } from "../profile/factsheet";
import { applicableQuestions } from "../resolver/applicability";
import { changeAnswer, changeRows, openChange } from "./change";
import { ownAnswer } from "./own-answer";
import { bootstrapIntake, getIntakeState, submitAnswer, submitEntities } from "./service";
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
  await submitAnswer(a, p, "1.1", { kind: "value", wire: "Kineglow" });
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

  it("stand beside the ticks, count as other to the conditions, and answer the question that asks for them", async () => {
    expect(await askedNow("1.4a")).toBe(false);
    await changeAnswer(a, p, "identity.sells", {
      kind: "value",
      wire: ["physical_products", ownAnswer("bike tours")],
    });
    expect((await readCurrentField(p, "identity.sells"))?.value).toEqual([
      { code: "physical_products" },
      { code: "other", label_raw: "bike tours" },
    ]);
    expect(await askedNow("1.4a")).toBe(true);
    expect(await askedNow(PAYER_Q)).toBe(true);
    expect(await readCurrentField(p, "identity.sells_other")).toMatchObject({
      status: "answered",
      value: "bike tours",
    });
    expect((await getIntakeState(a, p)).question?.id).not.toBe("1.4a");
  });

  it("leave a better answer to that question alone, until the words themselves change", async () => {
    const other = async () => (await readCurrentField(p, "identity.sells_other"))?.value;
    const sells = (words: string, ...codes: string[]) =>
      changeAnswer(a, p, "identity.sells", { kind: "value", wire: [...codes, ownAnswer(words)] });
    await changeAnswer(a, p, "identity.sells_other", {
      kind: "value",
      wire: "guided bike tours in Buda",
    });
    await sells("bike tours", "physical_products", "services");
    expect(await other()).toBe("guided bike tours in Buda");
    await sells("boat tours", "physical_products");
    expect(await other()).toBe("boat tours");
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
    expect((await readCurrentField(p, "identity.business_type_other"))?.value).toBe("bike café");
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
