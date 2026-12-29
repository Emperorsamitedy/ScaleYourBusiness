// A list told in the person's own words (TASKS-TEDI 153), against the
// database: kept as written with its source, shown again, changed without
// losing the old words, and never "None" or a row nobody asked for.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  fieldRecords,
  intakeEvents,
  profileSnapshots,
  suppliers,
  validationFindings,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { readCurrentField, readFieldHistory } from "../profile/field-store";
import { payableThings } from "../payments/store";
import { buildFactSheet, displayValue } from "../profile/factsheet";
import { MAX_IN_WORDS } from "../profile/named-rows";
import { buildConditionContext } from "../resolver/applicability";
import { loadSuppliers } from "../stock/cover-load";
import { openFindings } from "../validation/engine";
import { changeAnswer, changeRows, openChange } from "./change";
import { bootstrapIntake, getIntakeState, submitAnswer, submitEntities } from "./service";
import { understandReply } from "./understand";

const Q = "1.4.1.3";
const KEY = "suppliers";
const SAID = "Mostly Nord Wholesale.\nA friend (Tímár) sews the bags, about 40 a week";
let a: string;
let p: string;
const write = (words: unknown, rows: Record<string, unknown>[] = []) =>
  submitEntities(a, p, Q, rows, undefined, "en", { words });
const now = () => readCurrentField<unknown>(p, KEY);
const rowCount = async () =>
  (await db.select().from(suppliers).where(eq(suppliers.profile_id, p))).length;

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "EUR" });
  a = s.account_id;
  p = s.profile_id;
  await submitAnswer(a, p, "1.4", { kind: "value", wire: ["physical_products"] });
  await submitAnswer(a, p, "1.4.1.2", { kind: "value", wire: "yes" });
});
afterAll(async () => {
  for (const t of [profileSnapshots, validationFindings, fieldRecords, suppliers, intakeEvents])
    await db.delete(t).where(eq(t.profile_id, p));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, p));
  await db.delete(accounts).where(eq(accounts.id, a));
});

describe("a list in the person's own words", () => {
  it("is asked with the box and its example, in the person's language", async () => {
    const asked = async (locale: "en" | "hu-HU") =>
      (await getIntakeState(a, p, Q, undefined, locale)).question!;
    expect((await asked("en")).in_words).toMatchObject({ said: null });
    expect((await asked("en")).in_words!.example).toContain("For example");
    expect((await asked("hu-HU")).in_words!.example).toContain("Például");
    expect((await getIntakeState(a, p, "13.1")).question!.in_words).toBeUndefined();
  });

  it("is refused where the list takes none, when too long, and when there is nothing at all", async () => {
    await expect(
      submitEntities(a, p, "13.1", [], undefined, "en", { words: "grow" }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(write("x".repeat(MAX_IN_WORDS + 1))).rejects.toMatchObject({
      code: "words_too_long",
    });
    await expect(write("  ")).rejects.toMatchObject({ code: "rows_range" });
    expect(await now()).toBeNull();
  });

  it("is kept word for word as the owner's answer, and makes no row", async () => {
    const { state, chip, kept_list } = await write(` ${SAID} `);
    // No row stays behind, so it can be taken back whole.
    expect(kept_list).toBe(false);
    expect(chip.display).toBe(SAID);
    expect(await now()).toMatchObject({
      ...{ status: "answered", value: { in_words: SAID }, confidence: 0.75 },
      source: { kind: "owner_input" },
    });
    expect(await rowCount()).toBe(0);
    expect(state.record.facts.find((f) => f.key === KEY)).toMatchObject({ text: SAID });
    expect(displayValue({ in_words: SAID })).toBe(SAID);
  });

  it("answers the question: not asked again, no missing supplier, and no count of rows", async () => {
    expect((await getIntakeState(a, p, Q)).question?.id).not.toBe(Q);
    expect((await openFindings(p)).some((f) => f.rule_id === "inventory_without_supplier")).toBe(
      false,
    );
    const view = (await buildConditionContext(p)).get(KEY);
    expect(view).toMatchObject({ status: "answered" });
    expect(Array.isArray(view?.value)).toBe(false);
  });

  it("is there again when the answer is taken back", async () => {
    await submitAnswer(a, p, Q, { kind: "reopen", reason: "back" });
    expect((await getIntakeState(a, p, Q)).question?.in_words?.said).toBe(SAID);
    // Passed over after that, it is still there.
    await submitAnswer(a, p, Q, { kind: "skip" });
    expect((await getIntakeState(a, p, Q)).question?.in_words?.said).toBe(SAID);
    await write(SAID);
  });

  it("stays beside the names the person accepts, and opens with both", async () => {
    const card = await openChange(p, KEY);
    expect(card.now).toMatchObject({ kind: "rows", rows: [], words: SAID });
    await changeRows(a, p, KEY, [{ name: "Nord Wholesale" }], { shown: card.shown }, SAID);
    const value = (await now())!.value as { entity_ids: string[]; in_words: string };
    expect(value.in_words).toBe(SAID);
    expect(value.entity_ids).toHaveLength(1);
    expect(await readCurrentField(p, `suppliers.${value.entity_ids[0]}.name`)).toMatchObject({
      ...{ value: "Nord Wholesale", source: { kind: "owner_input" } },
    });
    expect(displayValue(value, new Map([[value.entity_ids[0]!, "Nord Wholesale"]]))).toBe(
      `Nord Wholesale · ${SAID}`,
    );
  });

  it("changes with the old words in history, and an unchanged save writes nothing", async () => {
    const card = await openChange(p, KEY);
    const rows = card.shown.ids.map((id) => ({ id }));
    const before = (await readFieldHistory(p, KEY)).length;
    await changeRows(a, p, KEY, rows, { shown: card.shown }, SAID);
    // An older screen sends no words: they stay.
    await changeRows(a, p, KEY, rows, { shown: card.shown });
    expect(await readFieldHistory(p, KEY)).toHaveLength(before);

    await changeRows(a, p, KEY, rows, { shown: card.shown }, "Only Nord now");
    expect((await now())!.value).toEqual({ entity_ids: card.shown.ids, in_words: "Only Nord now" });
    const past = await readFieldHistory<{ in_words?: string }>(p, KEY);
    expect(past.some((h) => h.field.value?.in_words === SAID)).toBe(true);
  });

  it("stays when every row is taken off, and with neither there is nothing to save", async () => {
    const card = await openChange(p, KEY);
    await changeRows(a, p, KEY, [], { shown: card.shown }, "Only Nord now");
    expect((await now())!.value).toEqual({ in_words: "Only Nord now" });
    const empty = await openChange(p, KEY);
    expect(empty.now).toMatchObject({ rows: [], words: "Only Nord now" });
    await expect(changeRows(a, p, KEY, [], { shown: empty.shown }, "")).rejects.toMatchObject({
      code: "rows_range",
    });
  });

  it("gives way to None, which is a different answer", async () => {
    const card = await openChange(p, KEY);
    await changeAnswer(a, p, KEY, { kind: "none" }, { shown: card.shown });
    expect((await now())!.value).toEqual({ entity_ids: [] });
    expect((await openChange(p, KEY)).now).toMatchObject({ rows: [], words: null });
  });
});

describe("five owners", () => {
  const made: { a: string; p: string }[] = [];
  /** A new business that sells products, and its answer to the question. */
  const owner = async (words: string, ticked: string[] = []) => {
    const s = await bootstrapIntake({ currency: "HUF" });
    const [acc, pro] = [s.account_id, s.profile_id];
    made.push({ a: acc, p: pro });
    await submitAnswer(acc, pro, "1.4", { kind: "value", wire: ["physical_products"] });
    await submitAnswer(acc, pro, "1.4.1.2", { kind: "value", wire: "yes" });
    const rows = ticked.map((name) => ({ name }));
    const saved = await submitEntities(acc, pro, Q, rows, undefined, "en", { words });
    const value = (await readCurrentField<{ entity_ids?: string[] }>(pro, KEY))!.value;
    const facts = (await buildFactSheet(pro)).sections.flatMap((x) => x.facts);
    const fact = facts.find((f) => f.key === KEY);
    return {
      ...{ value, saved, sheet: fact?.value },
      said: (value as { in_words?: string }).in_words,
      card: (await openChange(pro, KEY)).now,
      stock: (await loadSuppliers(pro)).map((x) => x.name),
      pay: (await payableThings(pro)).suppliers.map((x) => x.name),
      again: (await getIntakeState(acc, pro, Q)).question?.id === Q,
    };
  };
  afterAll(async () => {
    for (const m of made) {
      for (const t of [profileSnapshots, validationFindings, fieldRecords, suppliers, intakeEvents])
        await db.delete(t).where(eq(t.profile_id, m.p));
      await db.delete(businessProfiles).where(eq(businessProfiles.id, m.p));
      await db.delete(accounts).where(eq(accounts.id, m.a));
    }
  });

  it("one supplier, ticked, is one name everywhere", async () => {
    const o = await owner("Alibaba", ["Alibaba"]);
    expect(o).toMatchObject({ said: "Alibaba", sheet: "Alibaba", again: false });
    expect(o.stock).toEqual(["Alibaba"]);
    expect(o.pay).toEqual(["Alibaba"]);
    expect(o.card).toMatchObject({ words: "Alibaba", rows: [{ cells: { name: "Alibaba" } }] });
  });

  it("ten in one messy paragraph: the words whole, and each ticked name once, in order", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => `Shop ${"ABCDEFGHIJ"[i]}`);
    const messy = `${ten.slice(0, 6).join(",")} ,, then\n${ten.slice(6).join(" / ")} (sometimes!!)`;
    const o = await owner(messy, ten);
    expect(o).toMatchObject({ said: messy, again: false });
    expect(o.stock).toEqual(ten);
    expect(o.pay).toEqual(ten);
    expect(o.sheet).toBe(`${ten.join(", ")} · ${messy}`);
  });

  it("a refusal is kept as said, and gives stock and payments nobody", async () => {
    const said = "I don't want to say";
    const o = await owner(said);
    expect(o).toMatchObject({ said, sheet: said, again: false, stock: [], pay: [] });
    expect(o.value).not.toHaveProperty("entity_ids");
  });

  it("Hungarian with prices and phone numbers comes back to the letter", async () => {
    const said =
      "Lisztet a Kovács Malomtól veszek, 320 Ft/kg, tel. 06 30 123 4567.\nDoboz: Tímár Nyomda, 45,50 Ft/db (+36-1-555-0101)";
    const o = await owner(said, ["Kovács Malom"]);
    expect(o).toMatchObject({ said, again: false, stock: ["Kovács Malom"] });
    expect(o.sheet).toBe(`Kovács Malom · ${said}`);
    expect(o.card).toMatchObject({ words: said });
  });
});

describe("the names in it", () => {
  const read = (id: string, text: string, names: string[]) => {
    let calls = 0;
    return understandReply({
      ...{ accountId: a, profileId: p, questionId: id, field: null, text, today: undefined },
      locale: "en",
      llm: async () => {
        calls += 1;
        return { text: JSON.stringify({ names }), calls: [] };
      },
    }).then((reading) => ({ reading, calls }));
  };

  it("are read for a list that takes words, and written nowhere", async () => {
    const before = await readFieldHistory(p, KEY);
    expect(await read(Q, SAID, ["Nord Wholesale", "Somebody Else"])).toEqual({
      ...{ reading: { kind: "names", names: ["Nord Wholesale"] }, calls: 1 },
    });
    expect(await readFieldHistory(p, KEY)).toHaveLength(before.length);
    expect(await rowCount()).toBe(1);
  });

  it("cost no call on any other list, or for words too long to keep", async () => {
    const none = { reading: { kind: "not_clear" }, calls: 0 };
    expect(await read("13.1", "grow with Nord", ["Nord"])).toEqual(none);
    expect(await read(Q, "Nord ".repeat(500), ["Nord"])).toEqual(none);
  });
});
