// Audit 2026-12-20, S6: a row on the fact sheet entered without one of its
// details can get that detail added, in place, as a new record (rule 3).

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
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
import { addRowField, missingFields, rowFieldGaps, rowsOf } from "./row-field";
import { bootstrapIntake, submitEntities } from "./service";

const ID = "0b5c3a52-6f1e-4c55-9a43-1d2e3f405162";
const PREFIXES = new Map([
  ["offers", "offer"],
  ["costs", "cost_item"],
]);

describe("which details a row is missing (pure)", () => {
  it("reads rows from their records, named by their own name field", () => {
    const rows = rowsOf(
      [
        { field_key: `offers.${ID}.name`, status: "answered", value: "Szörp 0.5L" },
        { field_key: `offers.${ID}.price`, status: "answered", value: { amount_minor: 1 } },
        { field_key: `offers.${ID}.cost_to_deliver`, status: "unknown", value: null },
        { field_key: "identity.legal_name", status: "answered", value: "Not a row" },
        { field_key: `elsewhere.${ID}.name`, status: "answered", value: "Not a list" },
      ],
      PREFIXES,
    );
    expect([...rows.keys()]).toEqual([`offers.${ID}`]);
    const row = rows.get(`offers.${ID}`);
    expect(row?.name).toBe("Szörp 0.5L");
    // An "I don't know" stays a detail to add (rule 5 keeps it as a gap).
    expect(row?.have.has("cost_to_deliver")).toBe(false);
    expect(row?.have.has("price")).toBe(true);
  });

  it("offers core and important details only, never a spine column", () => {
    const fields = [
      { key: "name", priority: "core" as const },
      { key: "kind", priority: "core" as const },
      { key: "price", priority: "core" as const },
      { key: "cost_to_deliver", priority: "core" as const },
      { key: "main_customer_segment", priority: "deep" as const },
    ];
    expect(missingFields("offer", fields, new Set(["name", "price"]))).toEqual(["cost_to_deliver"]);
  });

  it("does not ask for what another detail already stands in for", () => {
    const fields = [
      { key: "amount", priority: "core" as const },
      { key: "cadence", priority: "core" as const },
      { key: "share_of_sale", priority: "important" as const },
    ];
    expect(missingFields("cost_item", fields, new Set(["share_of_sale"]))).toEqual([]);
    expect(missingFields("cost_item", fields, new Set(["amount"]))).toEqual(["cadence"]);
    expect(missingFields("cost_item", fields, new Set())).toEqual([
      "amount",
      "cadence",
      "share_of_sale",
    ]);
  });
});

describe("adding a missing detail to an existing row", () => {
  const created: { account_id: string; profile_id: string }[] = [];

  beforeAll(async () => {
    await loadBank("specs/question-bank-v1.json");
  });

  afterAll(async () => {
    for (const s of created) {
      await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, s.profile_id));
      await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
      await db.delete(offers).where(eq(offers.profile_id, s.profile_id));
      await db.delete(costItems).where(eq(costItems.profile_id, s.profile_id));
      await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
      await db.delete(accounts).where(eq(accounts.id, s.account_id));
    }
  });

  async function current(profileId: string, key: string) {
    const [r] = await db
      .select()
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          eq(fieldRecords.field_key, key),
          isNull(fieldRecords.superseded_at),
        ),
      );
    return r;
  }

  it("lists a product's missing cost, adds it, and stops listing it", async () => {
    const s = await bootstrapIntake({ currency: "HUF" });
    created.push(s);
    await submitEntities(s.account_id, s.profile_id, "3.1", [
      { name: "Szörp 0.5L", kind: "physical", price: { amount_major: 5000 } },
    ]);
    const before = await rowFieldGaps(s.profile_id);
    const gap = before.find((g) => g.field === "cost_to_deliver");
    expect(gap?.row_name).toBe("Szörp 0.5L");
    expect(gap?.input_type).toBe("money");
    expect(before.some((g) => g.field === "kind")).toBe(false);

    const out = await addRowField({
      profileId: s.profile_id,
      row: gap!.row,
      field: "cost_to_deliver",
      value: { amount_major: 4100 },
      estimate: true,
    });
    expect(out.status).toBe("answered");
    const rec = await current(s.profile_id, `${gap!.row}.cost_to_deliver`);
    expect(rec?.value).toEqual({ amount_minor: 410000, currency: "HUF" });
    // The owner's estimate enters at the estimate's confidence (§8.1, S1).
    expect(Number(rec?.confidence)).toBe(0.55);

    const after = await rowFieldGaps(s.profile_id);
    expect(after.some((g) => g.row === gap!.row && g.field === "cost_to_deliver")).toBe(false);
  });

  it("refuses a field the row's list doesn't have, and a row that isn't this profile's", async () => {
    const s = await bootstrapIntake({ currency: "HUF" });
    created.push(s);
    await submitEntities(s.account_id, s.profile_id, "3.1", [
      { name: "X", kind: "physical", price: { amount_major: 10 } },
    ]);
    const [gap] = await rowFieldGaps(s.profile_id);
    await expect(
      addRowField({ profileId: s.profile_id, row: gap!.row, field: "lead_time_days", value: 3 }),
    ).rejects.toMatchObject({ status: 422, code: "unknown_field" });
    await expect(
      addRowField({ profileId: s.profile_id, row: `offers.${ID}`, field: "price", value: 3 }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      addRowField({ profileId: s.profile_id, row: gap!.row, field: "kind", value: "digital" }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("checks the value as the intake does, and writes nothing when it is wrong", async () => {
    const s = await bootstrapIntake({ currency: "HUF" });
    created.push(s);
    await submitEntities(s.account_id, s.profile_id, "3.1", [
      { name: "X", kind: "physical", price: { amount_major: 10 } },
    ]);
    const gap = (await rowFieldGaps(s.profile_id)).find((g) => g.field === "cost_to_deliver");
    await expect(
      addRowField({
        profileId: s.profile_id,
        row: gap!.row,
        field: "cost_to_deliver",
        value: "lots",
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(await current(s.profile_id, `${gap!.row}.cost_to_deliver`)).toBeUndefined();
  });

  it("adds a missing cadence; a changed mind is a new record, never an edit (rule 3)", async () => {
    const s = await bootstrapIntake({ currency: "HUF" });
    created.push(s);
    await submitEntities(s.account_id, s.profile_id, "5.1", [
      { category: "rent", label: "Rent", amount: { amount_major: 450000 } },
    ]);
    const gap = (await rowFieldGaps(s.profile_id)).find((g) => g.field === "cadence");
    expect(gap).toBeDefined();
    expect((await rowFieldGaps(s.profile_id)).some((g) => g.field === "share_of_sale")).toBe(false);
    await addRowField({
      profileId: s.profile_id,
      row: gap!.row,
      field: "cadence",
      value: "monthly",
    });
    await addRowField({
      profileId: s.profile_id,
      row: gap!.row,
      field: "cadence",
      value: "quarterly",
    });
    const all = await db
      .select()
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, s.profile_id),
          eq(fieldRecords.field_key, `${gap!.row}.cadence`),
        ),
      );
    expect(all).toHaveLength(2);
    const live = all.filter((r) => r.superseded_at === null);
    expect(live.map((r) => r.value)).toEqual([{ code: "quarterly" }]);
    expect(all.find((r) => r.superseded_at !== null)?.value).toEqual({ code: "monthly" });
  });
});
