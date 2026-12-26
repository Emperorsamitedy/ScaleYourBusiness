// "None" on a list (TASKS-TEDI 74), against the database: an answer of its
// own, never a gap or a row with 0; read as zero by the arithmetic; offered
// only where the bank says so; and what each list then offers in its rows.

import "dotenv/config";
import { eq } from "drizzle-orm";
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
  suppliers,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { computeEconomics } from "../economics/unit-economics";
import { readCurrentField } from "../profile/field-store";
import { readSnapshot, takeSnapshot } from "../profile/snapshot";
import { applicableQuestions } from "../resolver/applicability";
import { openFindings } from "../validation/engine";
import { getIntakeState, submitAnswer, submitEntities, bootstrapIntake } from "./service";

let a: string;
let p: string;
const none = (id: string) => submitAnswer(a, p, id, { kind: "none" });
const money = (major: number) => ({ amount_major: major, currency: "EUR" });
const economics = async () =>
  computeEconomics(await readSnapshot((await takeSnapshot(p, "report")).id), "EUR");
const asked = async () => new Set((await applicableQuestions(p)).map((q) => q.id));
const question = async (id: string) => (await getIntakeState(a, p, id)).question!;

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "EUR" });
  a = s.account_id;
  p = s.profile_id;
  await submitAnswer(a, p, "1.4", { kind: "value", wire: ["physical_products"] });
  await submitEntities(a, p, "3.1", [
    { name: "Mug", price: money(20), cost_to_deliver: money(8), volume_period: 10 },
  ]);
});

afterAll(async () => {
  await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, p));
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, p));
  for (const t of [offers, costItems, suppliers, intakeEvents])
    await db.delete(t).where(eq(t.profile_id, p));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, p));
  await db.delete(accounts).where(eq(accounts.id, a));
});

describe("None", () => {
  it("is offered where the bank says so, and refused where it doesn't", async () => {
    expect((await question("5.2")).allow_none).toBe(true);
    await expect(none("13.1")).rejects.toMatchObject({ status: 422 });
    await expect(none("5.3c")).rejects.toMatchObject({ status: 422 });
  });

  it("each cost list offers the kinds and the rhythm that belong to it", async () => {
    const codes = async (id: string, key: string) =>
      (await question(id)).entity_fields!.find((f) => f.key === key)?.options.map((o) => o.code);
    expect(await codes("5.2", "cadence")).toEqual(["per_unit", "per_job", "monthly"]);
    expect(await codes("5.2", "category")).not.toContain("rent");
    expect(await codes("5.1", "cadence")).toEqual(["monthly", "quarterly", "annual"]);
    expect(await codes("5.1", "share_of_sale")).toBeUndefined();
    const share = (await question("5.2")).entity_fields!.find((f) => f.key === "share_of_sale");
    expect(share?.priority).toBe("core");
  });

  it("is an answer with nothing on the list, and makes no row", async () => {
    const { state } = await none("5.2");
    expect(await readCurrentField(p, "costs.variable")).toMatchObject({
      status: "answered",
      value: { entity_ids: [] },
      confidence: 0.75,
    });
    expect(await db.select().from(costItems).where(eq(costItems.profile_id, p))).toHaveLength(0);
    const fact = state.record.facts.find((f) => f.key === "costs.variable")!;
    expect(fact).toMatchObject({ status: "answered", text: "none" });
    // Not a gap: going back through what is open does not ask it again.
    expect((await getIntakeState(a, p, "5.2")).question?.id).not.toBe("5.2");
  });

  it("reads as zero: fixed costs of 0 break even at once, where a gap refuses", async () => {
    const before = await economics();
    expect(before.fixed_costs_monthly).toBeNull();
    expect(before.break_even).toBeNull();
    expect(before.costs_per_sale?.value.per_item.amount_minor).toBe(0);

    await none("5.1");
    const after = await economics();
    expect(after.fixed_costs_monthly?.value).toEqual({ amount_minor: 0, currency: "EUR" });
    expect(after.fixed_costs_monthly?.derived_from).toEqual(["costs.fixed_monthly"]);
    expect(after.break_even?.value.units_per_month).toBe(0);
  });

  it("can be taken back and given rows; rows a newer answer replaced count no more", async () => {
    const rent = (major: number) => ({
      category: "rent",
      amount: money(major),
      cadence: "monthly",
    });
    for (const major of [100, 120]) {
      await submitAnswer(a, p, "5.1", { kind: "reopen", reason: "it changed" });
      await submitEntities(a, p, "5.1", [rent(major)]);
    }
    expect((await economics()).fixed_costs_monthly?.value.amount_minor).toBe(12000);
  });

  it("no suppliers is no finding, and no competitors asks nothing about them", async () => {
    await submitAnswer(a, p, "1.4.1.2", { kind: "value", wire: "yes" });
    const missing = async () =>
      (await openFindings(p)).some((f) => f.rule_id === "inventory_without_supplier");
    expect(await missing()).toBe(true);
    await none("1.4.1.3");
    expect(await missing()).toBe(false);

    expect(await asked()).toContain("12.2c");
    await none("12.1");
    expect(await asked()).not.toContain("12.2c");
  });
});
