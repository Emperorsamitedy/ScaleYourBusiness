// What own words are closest to, against the database (data-model §3.4):
// written beside the answer, shown with it and counted nowhere, gone with the
// words, and the owner's own say from the moment they give it.

import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  costItems,
  fieldRecords,
  intakeEvents,
  offers,
  profileSnapshots,
  snapshotRecords,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { kindFor, kindsFor } from "../core/own-words";
import { readCurrentField, writeField } from "../profile/field-store";
import { buildFactSheet } from "../profile/factsheet";
import { applicableQuestions } from "../resolver/applicability";
import { computeCompleteness } from "../scorer/completeness";
import { changeAnswer, changeRows } from "./change";
import { settleBesideKey, wordsHome } from "./nearest";
import { answerNearest, nearestCard } from "./nearest-answer";
import { bootstrapIntake, getIntakeState, submitAnswer, submitEntities } from "./service";

let a: string;
let p: string;
const KIND = "identity.business_type";
const NEAR = `${KIND}_nearest`;
/** Own words as the card sends them, with what they were read as nearest to. */
const own = (words: string, codes?: string[], near = "same_kind") => ({
  ...{ code: "other", label_raw: words },
  ...(codes ? { nearest: { codes, near } } : {}),
});
const value = (wire: unknown) => ({ kind: "value" as const, wire });
const field = (key: string) => readCurrentField<unknown>(p, key);
const factsOf = async () =>
  new Map(
    (await db.select().from(fieldRecords).where(eq(fieldRecords.profile_id, p)))
      .filter((r) => r.superseded_at === null)
      .map((r) => [r.field_key, r]),
  );
/** Two kinds of the question's own list. */
let one: string;
let two: string;

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "EUR" });
  a = s.account_id;
  p = s.profile_id;
  await submitAnswer(a, p, "1.1", value("Fernhill"));
  await submitAnswer(a, p, "1.2", value(own("mobile dog grooming")));
  const { options } = await nearestCard(p, KIND, "en");
  [one, two] = options.map((o) => o.code) as [string, string];
});

afterAll(async () => {
  const kept = await db
    .select({ id: profileSnapshots.id })
    .from(profileSnapshots)
    .where(eq(profileSnapshots.profile_id, p));
  for (const { id } of kept)
    await db.delete(snapshotRecords).where(eq(snapshotRecords.snapshot_id, id));
  await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, p));
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, p));
  for (const t of [offers, costItems, intakeEvents]) await db.delete(t).where(eq(t.profile_id, p));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, p));
  await db.delete(accounts).where(eq(accounts.id, a));
});

describe("the nearest of an answer in own words", () => {
  it("isn't there when nobody read them, and the words stand", async () => {
    expect(await field(NEAR)).toBeNull();
    expect((await field(KIND))?.value).toEqual({ code: "other", label_raw: "mobile dog grooming" });
    // It can still be said: the record and the fact sheet offer the list.
    const open = { key: KIND, basis: "open", codes: [] };
    const { facts } = (await getIntakeState(a, p)).record;
    expect(facts.find((f) => f.key === KIND)?.nearest).toMatchObject(open);
    expect(facts.find((f) => f.key === "identity.legal_name")?.nearest).toBeUndefined();
    const rows = (await buildFactSheet(p)).sections.flatMap((s) => s.facts);
    expect(rows.find((f) => f.key === KIND)?.nearest).toMatchObject(open);
  });

  it("is a record of its own beside them, inferred, with what it came from", async () => {
    await changeAnswer(a, p, KIND, value(own("mobile dog grooming", [one])));
    expect((await field(KIND))?.value).toEqual({ code: "other", label_raw: "mobile dog grooming" });
    expect(await field(NEAR)).toMatchObject({
      ...{ status: "inferred", value: { code: one }, confidence: 0.5 },
      source: { kind: "inferred", derived_from: [KIND] },
    });
    expect(kindFor(KIND, await factsOf())).toMatchObject({ code: one, basis: "nearest" });
  });

  it("is shown under the words, and is no fact, count or answer of its own", async () => {
    const before = (await getIntakeState(a, p)).record;
    const fact = before.facts.find((f) => f.key === KIND);
    expect(fact?.text).toBe("mobile dog grooming");
    expect(fact?.nearest).toMatchObject({ key: KIND, codes: [one], basis: "nearest" });
    expect(before.facts.some((f) => f.key === NEAR)).toBe(false);
    expect(before.derived.some((f) => f.key === NEAR)).toBe(false);
    const sheet = await buildFactSheet(p);
    const rows = sheet.sections.flatMap((s) => s.facts);
    expect(rows.some((f) => f.key === NEAR)).toBe(false);
    expect(rows.find((f) => f.key === KIND)?.nearest?.codes).toEqual([one]);

    // Without it every count is the same.
    const score = (await computeCompleteness(p)).overall;
    await changeAnswer(a, p, KIND, value(own("mobile dog grooming for cats")));
    expect(await field(NEAR)).toMatchObject({ status: "not_applicable", value: null });
    const after = (await getIntakeState(a, p)).record;
    expect(after.fact_count).toBe(before.fact_count);
    expect((await computeCompleteness(p)).overall).toBe(score);
    expect((await buildFactSheet(p)).fact_count).toBe(sheet.fact_count);
  });

  it("drops what isn't an option of this question", async () => {
    await changeAnswer(a, p, KIND, value(own("kite school", ["made_up"])));
    expect((await field(NEAR))?.value).toBeNull();
  });
});

describe("what the owner says about it", () => {
  const KITES = "kite school";
  const say = (what: Parameters<typeof answerNearest>[2], about = KITES) =>
    answerNearest(p, KIND, what, about);

  it("can't be a yes to nothing, to other words, or to what isn't on the list", async () => {
    await expect(say("yes")).rejects.toMatchObject({ code: "changed_since" });
    await expect(say({ codes: ["other"] })).rejects.toMatchObject({ code: "unknown_option" });
    await expect(say({ codes: [one, two] })).rejects.toMatchObject({ code: "unknown_option" });
    await changeAnswer(a, p, KIND, value(own(KITES, [one], "loosely")));
    expect(await field(NEAR)).toMatchObject({ confidence: 0.3 });
    await expect(say("yes", "mobile dog grooming")).rejects.toMatchObject({
      code: "changed_since",
    });
  });

  it("is their own statement, which no later reading of the same words replaces", async () => {
    await say("yes");
    expect(await field(NEAR)).toMatchObject({
      ...{ status: "answered", value: { code: one }, source: { kind: "owner_input" } },
    });
    expect(kindFor(KIND, await factsOf())).toMatchObject({ code: one, basis: "confirmed" });
    await say({ codes: [two] });
    await changeAnswer(a, p, KIND, value(own(KITES, [one])));
    expect((await field(NEAR))?.value).toEqual({ code: two });
    expect((await field(KIND))?.value).toEqual({ code: "other", label_raw: KITES });
  });

  it("'not quite' takes it away for these words, and new words are read anew", async () => {
    await say("none");
    await changeAnswer(a, p, KIND, value(own(KITES, [one])));
    expect(kindFor(KIND, await factsOf())).toBeNull();
    const shown = async () =>
      (await getIntakeState(a, p)).record.facts.find((f) => f.key === KIND)?.nearest?.basis;
    expect(await shown()).toBe("open");
    // A wrong press is undone from the list.
    await say({ codes: [two] });
    expect(await shown()).toBe("confirmed");
    await changeAnswer(a, p, KIND, value(own("surf school", [one])));
    expect(kindFor(KIND, await factsOf())).toMatchObject({ code: one, basis: "nearest" });
  });

  it("goes once the answer is an option, a gap, or asked again", async () => {
    await changeAnswer(a, p, KIND, value(one));
    expect((await field(NEAR))?.status).toBe("not_applicable");
    await changeAnswer(a, p, KIND, value(own("surf school", [one])));
    await submitAnswer(a, p, "1.2", { kind: "reopen", reason: "again" });
    expect((await field(NEAR))?.status).toBe("not_applicable");
    await submitAnswer(a, p, "1.2", value(own("surf school", [one])));
    expect((await field(NEAR))?.status).toBe("inferred");
  });
});

describe("what the business sells, in own words", () => {
  const asked = async (id: string) => (await applicableQuestions(p)).some((q) => q.id === id);
  it("opens the questions of what it is nearest to, and closes them with it", async () => {
    await submitAnswer(a, p, "1.4", value([own("handmade candles at fairs")]));
    expect(await asked("1.4.1.5")).toBe(false);
    await changeAnswer(
      a,
      p,
      "identity.sells",
      value([own("handmade candles at fairs", ["physical_products"])]),
    );
    expect((await field("identity.sells_nearest"))?.value).toEqual([{ code: "physical_products" }]);
    expect(await asked("1.4.1.5")).toBe(true);
    await answerNearest(p, "identity.sells", "none", "handmade candles at fairs");
    expect(await asked("1.4.1.5")).toBe(false);
  });
});

describe("words an older answer kept apart", () => {
  const TWIN = `${KIND}_other`;
  const write = async (key: string, v: unknown) => {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      p,
      createField<unknown>({
        ...{ id: fieldId(key), value: v, status: "answered", confidence: 0.75, note: null },
        ...{ source: { kind: "owner_input" }, observed_at: at, recorded_at: at },
      }),
    );
  };
  it("are read in the answer, listed once, and go when the answer moves on", async () => {
    await write(KIND, { code: "other" });
    await write(TWIN, "a repair café");
    const { facts } = (await getIntakeState(a, p)).record;
    expect(facts.find((f) => f.key === KIND)?.text).toBe("a repair café");
    expect(facts.some((f) => f.key === TWIN)).toBe(false);
    await changeAnswer(a, p, KIND, value(one));
    expect(await field(TWIN)).toMatchObject({ status: "not_applicable", value: null });
  });

  it("said in a conversation go into the answer, or stay where they are when it holds no Other", async () => {
    expect(await wordsHome(p, TWIN, "a repair café")).toEqual({
      key: TWIN,
      value: "a repair café",
    });
    await write(KIND, { code: "other" });
    expect(await wordsHome(p, TWIN, "a repair café")).toEqual({
      key: KIND,
      value: { code: "other", label_raw: "a repair café" },
    });
    expect(await wordsHome(p, "identity.legal_name", "Fernhill")).toMatchObject({
      key: "identity.legal_name",
    });
    await write(KIND, { code: "other", label_raw: "a repair café" });
    await settleBesideKey({
      ...{ profileId: p, key: KIND, value: { code: "other", label_raw: "a repair café" } },
      sent: { codes: [two], near: "loosely" },
    });
    expect((await field(NEAR))?.value).toEqual({ code: two });
  });
});

describe("a condition typed beside a yes or no", () => {
  const key = "customers.has_contact_database";
  it("is kept with the answer picked, shown under it, and gone with a new answer", async () => {
    await submitAnswer(a, p, "6.4", { ...value(true), said: "only in summer" });
    expect((await field(key))?.value).toBe(true);
    const shown = async () => (await getIntakeState(a, p)).record.facts.find((f) => f.key === key);
    expect(await shown()).toMatchObject({ said: "only in summer" });
    expect((await shown())?.note ?? "").not.toContain("summer");
    const sheet = (await buildFactSheet(p)).sections.flatMap((s) => s.facts);
    expect(sheet.find((f) => f.key === key)).toMatchObject({ said: "only in summer" });
    await changeAnswer(a, p, key, value(false));
    expect((await shown())?.said).toBeUndefined();
  });
});

describe("a row's own words", () => {
  const near = async (f: string) => {
    const [row] = await db
      .select({ id: costItems.id })
      .from(costItems)
      .where(and(eq(costItems.profile_id, p)));
    return { id: row!.id, key: `costs.${row!.id}.${f}` };
  };
  it("carry theirs from the list, through a change, and take the owner's say", async () => {
    await submitEntities(a, p, "5.1", [
      {
        category: own("bike repairs", ["software"]),
        amount: { amount_major: 40, currency: "EUR" },
        cadence: own("whenever one breaks", ["monthly"]),
      },
    ]);
    const { id, key } = await near("category");
    expect((await field(`${key}_nearest`))?.value).toEqual({ code: "software" });
    // How often is no list to be near on: plain code reads it (lib/core/interval).
    expect(await field(`costs.${id}.cadence_nearest`)).toBeNull();
    expect(kindsFor(key, await factsOf())).toMatchObject([{ code: "software", basis: "nearest" }]);
    const { options } = await nearestCard(p, key, "en");
    expect(options.some((o) => o.code === "other")).toBe(false);
    await answerNearest(p, key, "yes", "bike repairs");
    expect((await field(`${key}_nearest`))?.status).toBe("answered");
    await changeRows(a, p, "costs.fixed_monthly", [{ id, category: "software" }]);
    expect((await field(`${key}_nearest`))?.status).toBe("not_applicable");
  });
});
