// An answer opened from the strip of known facts and changed (TASKS-TEDI 73),
// against the database: today's answer comes with its question, a save
// supersedes only what differs, a list is changed by its rows, and the
// interview goes on from where the person was.

import "dotenv/config";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  costItems,
  fieldRecords,
  intakeEvents,
  offers,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { readCurrentField, writeField } from "../profile/field-store";
import { marginFact } from "../profile/fill-rows";
import { gapCell } from "./basis";
import { changeAnswer, changeRows, openChange } from "./change";
import { bootstrapIntake, getIntakeState, submitAnswer, submitEntities } from "./service";
import type { ChangeCard } from "./types";

let a: string;
let p: string;
let mug: string;
let lamp: string;
const money = (major: number) => ({ amount_major: major, currency: "EUR" });
/** Every record of a key, oldest first; one a newer replaced reads "superseded" (rule 3). */
const history = async (key: string) =>
  (
    await db
      .select()
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, p), eq(fieldRecords.field_key, key)))
      .orderBy(asc(fieldRecords.recorded_at))
  ).map((r) => ({ status: r.superseded_at ? "superseded" : r.status, value: r.value }));
const idsOf = async (key: string) =>
  ((await readCurrentField(p, key))!.value as { entity_ids: string[] }).entity_ids;
const rowsOf = (card: ChangeCard) => {
  if (card.now.kind !== "rows") throw new Error(`opened as ${card.now.kind}`);
  return card.now;
};
const factOf = async (key: string) =>
  (await getIntakeState(a, p)).record.facts.find((f) => f.key === key);

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "EUR" });
  a = s.account_id;
  p = s.profile_id;
  await submitAnswer(a, p, "1.1", { kind: "value", wire: "Kineglow" });
  await submitAnswer(a, p, "1.4", { kind: "value", wire: ["physical_products"] });
  await submitEntities(a, p, "3.1", [
    { name: "Mug", kind: "physical", price: money(20), margin_stated: 60 },
    { name: "Lamp", kind: "physical", price: money(50), cost_to_deliver: money(22) },
  ]);
  [mug, lamp] = (await idsOf("offers")) as [string, string];
  await submitEntities(a, p, "5.1", [
    { category: "rent", amount: money(400), cadence: "monthly" },
    { category: "insurance", amount: money(30), cadence: "monthly" },
  ]);
});

afterAll(async () => {
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, p));
  for (const t of [offers, costItems, intakeEvents]) await db.delete(t).where(eq(t.profile_id, p));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, p));
  await db.delete(accounts).where(eq(accounts.id, a));
});

describe("a plain answer", () => {
  it("opens with today's answer; saving supersedes it and returns to the question the person was at", async () => {
    const at = (await getIntakeState(a, p)).question!.id;
    const card = await openChange(p, "identity.legal_name");
    expect(card.question.id).toBe("1.1");
    expect(card.now).toEqual({ kind: "value", wire: "Kineglow", estimate: false });
    expect(await history("identity.legal_name")).toHaveLength(1);

    const next = await changeAnswer(
      a,
      p,
      "identity.legal_name",
      { kind: "value", wire: "Kineglow Kft" },
      { back: at },
    );
    expect(next.question?.id).toBe(at);
    expect((await history("identity.legal_name")).map((r) => [r.status, r.value])).toEqual([
      ["superseded", "Kineglow"],
      ["answered", "Kineglow Kft"],
    ]);
  });

  it("writes nothing when the answer is the same, and refuses a skip", async () => {
    const wire = "Kineglow Kft";
    await changeAnswer(a, p, "identity.legal_name", { kind: "value", wire });
    expect(await history("identity.legal_name")).toHaveLength(2);
    await expect(changeAnswer(a, p, "identity.legal_name", { kind: "skip" })).rejects.toMatchObject(
      { code: "not_askable" },
    );
  });

  it("isn't opened where the owner didn't say it, or nothing is on file", async () => {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      p,
      createField<unknown>({
        id: fieldId("legal.country"),
        value: "HU",
        status: "answered",
        confidence: 0.5,
        source: { kind: "web_research", researched_url: "https://example.com" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    expect((await factOf("legal.country"))?.can_change).toBeUndefined();
    for (const key of ["legal.country", "identity.founded", `offers.${p}.price`]) {
      await expect(openChange(p, key)).rejects.toMatchObject({ code: "not_askable" });
    }
    expect((await factOf("identity.legal_name"))?.can_change).toBe(true);
  });
});

describe("a fact of a list's row", () => {
  it("opens that row alone, whole, at the field pressed", async () => {
    const key = `offers.${mug}.margin_stated`;
    expect(await factOf(key)).toMatchObject({ can_change: true, percent: true, entity: "Mug" });
    const now = rowsOf(await openChange(p, key));
    expect(now).toMatchObject({ field: "margin_stated", can_remove: false });
    expect(now.rows).toHaveLength(1);
    expect(now.rows[0]).toMatchObject({
      id: mug,
      cells: { name: "Mug", kind: "physical", margin_stated: 60 },
    });
  });

  it("saves only the cell that differs, and leaves the other row and the list alone", async () => {
    const key = `offers.${mug}.margin_stated`;
    const [row] = rowsOf(await openChange(p, key)).rows;
    await changeRows(a, p, key, [{ id: mug, ...row!.cells, margin_stated: 55 }]);
    expect((await history(key)).map((r) => [r.status, r.value])).toEqual([
      ["superseded", 60],
      ["answered", 55],
    ]);
    expect(await history(`offers.${mug}.price`)).toHaveLength(1);
    expect(await history("offers")).toHaveLength(1);
    expect(await idsOf("offers")).toEqual([mug, lamp]);
  });

  it("a box emptied is a gap; the name can't be emptied, nor the row left out", async () => {
    const key = `offers.${lamp}.cost_to_deliver`;
    await changeRows(a, p, key, [{ id: lamp, cost_to_deliver: gapCell("unknown") }]);
    expect((await readCurrentField(p, key))?.status).toBe("unknown");
    await expect(
      changeRows(a, p, key, [{ id: lamp, name: gapCell("skipped") }]),
    ).rejects.toMatchObject({ code: "needs_answer" });
    await expect(changeRows(a, p, key, [{ name: "Vase" }])).rejects.toMatchObject({
      code: "not_askable",
    });
    // Another row's id is not this one's to change.
    await expect(changeRows(a, p, key, [{ id: mug, price: money(1) }])).rejects.toMatchObject({
      code: "not_askable",
    });
  });
});

describe("a whole list", () => {
  it("keeps the rows sent, adds a new one, and takes off one left out, in history", async () => {
    const card = await openChange(p, "costs.fixed_monthly");
    const now = rowsOf(card);
    expect(now).toMatchObject({ field: null, can_remove: true });
    const [rent, insurance] = now.rows;
    await changeRows(a, p, "costs.fixed_monthly", [
      { id: rent!.id, ...rent!.cells },
      { category: "software", amount: money(15), cadence: "monthly" },
    ]);
    const ids = await idsOf("costs.fixed_monthly");
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(rent!.id);
    const off = `costs.${insurance!.id}.amount`;
    expect((await history(off)).map((r) => r.status)).toEqual(["superseded", "not_applicable"]);
    expect(await history(`costs.${rent!.id}.amount`)).toHaveLength(1);
  });

  it("can become None, and be given rows again", async () => {
    await changeAnswer(a, p, "costs.fixed_monthly", { kind: "none" });
    expect(await idsOf("costs.fixed_monthly")).toEqual([]);
    const now = rowsOf(await openChange(p, "costs.fixed_monthly"));
    expect(now.rows).toEqual([]);
    await changeRows(a, p, "costs.fixed_monthly", [
      { category: "rent", amount: money(450), cadence: "monthly" },
    ]);
    expect(await idsOf("costs.fixed_monthly")).toHaveLength(1);
  });

  it("what the business sells is never taken off by an answer", async () => {
    expect(rowsOf(await openChange(p, "offers")).can_remove).toBe(false);
    await expect(changeRows(a, p, "offers", [{ id: mug }])).rejects.toMatchObject({
      code: "not_askable",
    });
    await expect(changeAnswer(a, p, "offers", { kind: "none" })).rejects.toMatchObject({
      code: "not_askable",
    });
  });
});

describe("a margin the owner gave in money", () => {
  const eur = (minor: number, currency = "EUR") => ({ amount_minor: minor, currency });
  const now = () => isoDateTime(new Date().toISOString());
  const keys = () => ({
    price: `offers.${lamp}.price`,
    percent: `offers.${lamp}.margin_stated`,
    amount: `offers.${lamp}.margin_amount_stated`,
  });
  const reprice = (wire: unknown) =>
    changeRows(a, p, keys().price, [{ id: lamp, name: "Lamp", price: wire }]);

  it("takes its old percentage with it when it no longer fits the price, and comes back when it does", async () => {
    const k = keys();
    await reprice(money(100));
    await writeField(
      p,
      createField<unknown>({
        id: fieldId(k.amount),
        value: eur(6000),
        status: "answered",
        confidence: 0.75,
        source: { kind: "owner_input" },
        observed_at: now(),
        recorded_at: now(),
        note: null,
      }),
    );
    await writeField(p, marginFact(`offers.${lamp}`, eur(6000), eur(10000), 60, 0.75, now()));

    for (const [wire, why] of [
      [money(50), "over_price"],
      [{ amount_major: 100, currency: "USD" }, "other_currency"],
      [gapCell("unknown"), "no_price"],
    ] as const) {
      await reprice(wire);
      const gone = await readCurrentField(p, k.percent);
      expect(gone, why).toMatchObject({ status: "unasked", value: null });
      expect(gone?.note, why).toContain("no longer gives this margin");
      await reprice(money(120));
      expect(await readCurrentField(p, k.percent), why).toMatchObject({
        status: "inferred",
        value: 50,
      });
    }
    expect((await readCurrentField(p, k.amount))?.value).toEqual(eur(6000));
  });

  it("is replaced by a percentage given later, and kept in the history", async () => {
    const k = keys();
    await changeRows(a, p, k.percent, [{ id: lamp, name: "Lamp", margin_stated: 70 }]);
    expect(await readCurrentField(p, k.percent)).toMatchObject({ status: "answered", value: 70 });
    expect((await readCurrentField(p, k.amount))?.status).toBe("not_applicable");
    expect(await history(k.amount)).toHaveLength(2);
  });
});
