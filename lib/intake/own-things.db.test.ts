// TASKS-TEDI 154 against the database: "all of them" and the person's own words
// on a question about their own products, from the tiles to the diagnosis and
// the plan. The model is the test's own.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  channels,
  fieldRecords,
  intakeEvents,
  offers,
  profileSnapshots,
  snapshotRecords,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { loadBankWords } from "../bank/words";
import { channelNamed } from "../content/marketing-answers";
import { ALL_CODE } from "../core/enum-value";
import { factLine } from "../diagnosis/findings";
import { planInputs } from "../marketing/plan-inputs";
import type { ReadTypedLlm } from "../parser/read-typed";
import { readCurrentField } from "../profile/field-store";
import { buildFactSheet } from "../profile/factsheet";
import { applicableQuestions } from "../resolver/applicability";
import { changeAnswer, openChange } from "./change";
import { ownAnswer } from "./own-answer";
import {
  bootstrapIntake,
  getIntakeState,
  optionsFor,
  submitAnswer,
  submitEntities,
} from "./service";
import { understandReply } from "./understand";

const GROW = "offers.strategic_id";
let a: string;
let p: string;
let mug: string;
let calls = 0;
const noneFits: ReadTypedLlm = async () => {
  calls += 1;
  return {
    text: JSON.stringify({ outcome: "none_fits", options: [], covers_all: true }),
    calls: [],
  };
};
const read = (text: string, locale: "en" | "hu-HU" = "en") =>
  understandReply({
    ...{ accountId: a, profileId: p, questionId: "3.4", field: null, text, today: undefined },
    ...{ locale, llm: noneFits },
  });
const tiles = async (questionId: string, locale: "en" | "hu-HU" = "en") => {
  const q = (await applicableQuestions(p)).find((x) => x.id === questionId)!;
  return optionsFor(p, q.input as never, await loadBankWords(locale), questionId);
};

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "EUR" });
  a = s.account_id;
  p = s.profile_id;
  await submitAnswer(a, p, "1.4", { kind: "value", wire: ["physical_products"] });
  await submitEntities(a, p, "3.1", [
    { name: "Ceramic mug", kind: "physical", price: { amount_major: 20, currency: "EUR" } },
    { name: "Oak lamp", kind: "physical", price: { amount_major: 50, currency: "EUR" } },
  ]);
  mug = (await readCurrentField<{ entity_ids: string[] }>(p, "offers"))!.value!.entity_ids[0]!;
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
  for (const t of [offers, channels, intakeEvents]) await db.delete(t).where(eq(t.profile_id, p));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, p));
  await db.delete(accounts).where(eq(accounts.id, a));
});

describe("which of your products do you most want to grow", () => {
  it("offers all of them last, in the person's language", async () => {
    expect((await tiles("3.4")).map((o) => o.label)).toEqual([
      ...["Ceramic mug", "Oak lamp", "All of them equally"],
    ]);
    expect((await tiles("3.4", "hu-HU")).at(-1)).toEqual({
      ...{ code: ALL_CODE, label: "Mindegyik egyformán" },
    });
  });

  it("reads their words as all of them or as the near name, with no model", async () => {
    const all = { kind: "options", codes: [ALL_CODE], whole: true };
    expect(await read("i want all of them to grow because they all sell")).toEqual(all);
    expect(await read("szeretném, ha mindegyik nőne", "hu-HU")).toEqual(all);
    expect(await read("cermic mug")).toEqual({ ...all, codes: [mug] });
    expect(calls).toBe(0);
    expect(await read("whatever people reorder")).toEqual({ kind: "not_clear" });
    expect(calls).toBe(1);
  });

  it("all of them is an answer with its provenance, and no single one to whoever reads it", async () => {
    await submitAnswer(a, p, "3.4", { kind: "value", wire: ALL_CODE });
    const field = (await readCurrentField<unknown>(p, GROW))!;
    expect(field).toMatchObject({
      status: "answered",
      value: { code: ALL_CODE },
      source: { kind: "owner_input" },
    });
    expect(factLine(GROW, field)).toContain("all of them (no single one is named)");
    expect((await openChange(p, GROW)).now).toMatchObject({ kind: "value", wire: ALL_CODE });
    const sheet = JSON.stringify(await buildFactSheet(p));
    expect(sheet).toContain("all of them");
    const fact = (locale: "en" | "hu-HU") =>
      getIntakeState(a, p, undefined, undefined, locale).then(
        (s) => s.record.facts.find((f) => f.key === GROW)?.value_words,
      );
    expect(await fact("en")).toBe("All of them equally");
    expect(await fact("hu-HU")).toBe("Mindegyik egyformán");
  });

  it("other words are kept as said, replace nothing silently, and are no product either", async () => {
    const said = "whatever people reorder";
    await changeAnswer(a, p, GROW, { kind: "value", wire: ownAnswer(said) });
    const field = (await readCurrentField<unknown>(p, GROW))!;
    expect(field.value).toEqual({ code: "other", label_raw: said });
    expect(factLine(GROW, field)).toContain(said);
    const rows = await db.select().from(fieldRecords).where(eq(fieldRecords.profile_id, p));
    const before = rows.filter((r) => r.field_key === GROW && r.superseded_at !== null);
    expect(before.map((r) => r.value)).toEqual([{ code: ALL_CODE }]);
  });
});

describe("the other questions about their own things", () => {
  it("the marketing plan takes 'all of them' for no best seller, and for an answered question", async () => {
    await submitAnswer(a, p, "3.2", { kind: "value", wire: ALL_CODE });
    const inputs = await planInputs(p);
    expect(inputs.offers).toHaveLength(2);
    expect(inputs.offers.some((o) => o.id === inputs.best_seller_id)).toBe(false);
    expect(inputs.best_seller_id).not.toBeNull();
  });

  it("where several can be picked, all of them is each of them", async () => {
    await submitAnswer(a, p, "1.4.1.2", { kind: "value", wire: "yes" });
    expect((await tiles("1.4.1.2.1d")).at(-1)?.label).toBe("All of them");
    await submitAnswer(a, p, "1.4.1.2.1d", { kind: "value", wire: [ALL_CODE] });
    const slow = await readCurrentField<{ code: string }[]>(
      p,
      "offers.physical.inventory.slow_moving_items",
    );
    expect(slow?.value).toHaveLength(2);
    expect(slow?.value?.map((v) => v.code)).toContain(mug);
  });

  it("a channel is named, all of them are said so, and one channel alone offers no 'all'", async () => {
    const question = (await applicableQuestions(p)).find(
      (q) => (q.input as { entity_schema?: string }).entity_schema === "channel",
    )!;
    await submitEntities(a, p, question.id, [
      { type: ownAnswer("church fairs") },
      { type: ownAnswer("door to door") },
    ]);
    expect((await tiles("7.3a")).at(-1)?.code).toBe(ALL_CODE);
    expect(await channelNamed(p, { code: ALL_CODE })).toBe("all of them");
    const [first] = await db.select().from(channels).where(eq(channels.profile_id, p));
    expect(await channelNamed(p, { code: first!.id })).toMatch(/church fairs|door to door/);
    // Said in their own words, the plan gets the words and no id.
    await submitAnswer(a, p, "7.3a", { kind: "value", wire: ownAnswer("Instagram, by message") });
    await submitAnswer(a, p, "7.3b", { kind: "value", wire: ownAnswer("the fairs") });
    expect(await planInputs(p)).toMatchObject({
      primary_words: "Instagram, by message",
      underperforming_words: "the fairs",
    });
    const spec = { type: "single_select", vocabulary_id: "__suppliers__" } as const;
    expect(await optionsFor(p, spec)).toEqual([]);
  });
});
