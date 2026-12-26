// Filling one never-recorded field on a saved row, against the database:
// it writes through the field store, refuses a recorded field and a row
// the current answer does not name, and never adds a row.

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  costItems,
  decisionLog,
  fieldRecords,
  offers,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import { bootstrapIntake, fillableEntityRows, fillEntityField, IntakeError } from "./service";

let accountId: string;
let profileId: string;
let liveId: string;
let orphanId: string;

const at = () => isoDateTime(new Date().toISOString());
const stated = (key: string, value: unknown) =>
  writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at(),
      recorded_at: at(),
      note: null,
    }),
  );

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "USD" });
  accountId = s.account_id;
  profileId = s.profile_id;
  const rows = await db
    .insert(offers)
    .values([
      { profile_id: profileId, kind: "physical" },
      { profile_id: profileId, kind: "physical" },
    ])
    .returning({ id: offers.id });
  liveId = rows[0]!.id;
  orphanId = rows[1]!.id;
  // The answer names only the first row; the second is a row no answer holds.
  await stated("offers", { entity_ids: [liveId] });
  await stated(`offers.${liveId}.name`, "Ribbon");
  await stated(`offers.${liveId}.price`, { amount_minor: 2299, currency: "USD" });
});

afterAll(async () => {
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
  await db.delete(offers).where(eq(offers.profile_id, profileId));
  await db.delete(costItems).where(eq(costItems.profile_id, profileId));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
  await db.delete(accounts).where(eq(accounts.id, accountId));
});

const current = async (key: string) =>
  db
    .select()
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, key),
        isNull(fieldRecords.superseded_at),
      ),
    );

describe("fillable rows", () => {
  it("lists the live row's never-recorded fields and nothing it already holds", async () => {
    const rows = await fillableEntityRows(profileId);
    const row = rows.find((r) => r.entity === `offers.${liveId}`);
    expect(row?.name).toBe("Ribbon");
    const keys = row?.fields.map((f) => f.key) ?? [];
    expect(keys).toContain("description");
    expect(keys).toContain("lifecycle");
    expect(keys).not.toContain("name");
    expect(keys).not.toContain("price");
    expect(keys).not.toContain("kind");
    expect(rows.some((r) => r.entity === `offers.${orphanId}`)).toBe(false);
  });
});

describe("filling a field", () => {
  it("writes the value as the owner's statement, with its decision-log entry", async () => {
    const res = await fillEntityField(profileId, `offers.${liveId}`, "lifecycle", "active");
    expect(res.field_key).toBe(`offers.${liveId}.lifecycle`);
    const [rec] = await current(res.field_key);
    expect(rec?.status).toBe("answered");
    expect(rec?.value).toEqual({ code: "active" });
    const logged = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.profile_id, profileId), eq(decisionLog.ref_id, rec!.id)));
    expect(logged).toHaveLength(1);
  });

  it("keeps a hedged figure an estimate (TASKS-TEDI 45)", async () => {
    const res = await fillEntityField(profileId, `offers.${liveId}`, "volume_period", {
      cell: 40,
      estimate: true,
    });
    const [rec] = await current(res.field_key);
    expect(rec).toMatchObject({ value: 40, status: "answered", note: "owner marked as estimate" });
    expect(Number(rec?.confidence)).toBe(0.55);
    await expect(
      fillEntityField(profileId, `offers.${liveId}`, "cost_to_deliver", {
        cell: null,
        estimate: true,
      }),
    ).rejects.toMatchObject({ code: "needs_answer" });
  });

  it("refuses a field that already holds an answer, and leaves it as it was", async () => {
    await expect(fillEntityField(profileId, `offers.${liveId}`, "price", "9.99")).rejects.toThrow(
      IntakeError,
    );
    const [rec] = await current(`offers.${liveId}.price`);
    expect(rec?.value).toEqual({ amount_minor: 2299, currency: "USD" });
  });

  it("refuses a row the current answer does not name", async () => {
    await expect(
      fillEntityField(profileId, `offers.${orphanId}`, "description", "x"),
    ).rejects.toThrow(IntakeError);
  });

  it("refuses an unknown field, an empty value and a code the vocabulary lacks", async () => {
    await expect(fillEntityField(profileId, `offers.${liveId}`, "colour", "red")).rejects.toThrow(
      IntakeError,
    );
    await expect(fillEntityField(profileId, `offers.${liveId}`, "description", "")).rejects.toThrow(
      IntakeError,
    );
    await expect(
      fillEntityField(profileId, `offers.${liveId}`, "purchase_type", "not_a_code"),
    ).rejects.toThrow(IntakeError);
  });

  it("never adds a row to the list", async () => {
    await fillEntityField(profileId, `offers.${liveId}`, "description", "Motion sensor strip.");
    const all = await db.select().from(offers).where(eq(offers.profile_id, profileId));
    expect(all).toHaveLength(2);
    const [marker] = await current("offers");
    expect(marker?.value).toEqual({ entity_ids: [liveId] });
  });
});

// The test stores' Shopify plan: a 5.1 row with no amount, billed in EUR on
// a USD profile. Break-even waits for it, so it must be fillable.
describe("a cost row left without its amount", () => {
  it("is listed by its label, and takes an amount in the currency it is billed in", async () => {
    const [row] = await db
      .insert(costItems)
      .values({ profile_id: profileId, bucket: "fixed", scales_with_sales: false })
      .returning({ id: costItems.id });
    const entity = `costs.${row!.id}`;
    await stated("costs.fixed_monthly", { entity_ids: [row!.id] });
    await stated(`${entity}.category`, { code: "software" });
    await stated(`${entity}.cadence`, { code: "monthly" });

    const listed = async () =>
      (await fillableEntityRows(profileId)).find((r) => r.entity === entity);
    expect((await listed())?.name).toBeTruthy(); // its category, with no label yet
    await stated(`${entity}.label`, "Shopify plan");
    expect((await listed())?.name).toBe("Shopify plan");
    expect((await listed())?.fields.map((f) => f.key)).toEqual(["amount"]);

    await fillEntityField(profileId, entity, "amount", { amount_major: "1", currency: "EUR" });
    const [rec] = await current(`${entity}.amount`);
    expect(rec?.value).toEqual({ amount_minor: 100, currency: "EUR" });
    expect(await listed()).toBeUndefined();
    // A share of each sale is asked of the costs that come with a sale, not here.
    await expect(fillEntityField(profileId, entity, "share_of_sale", 2)).rejects.toThrow(
      IntakeError,
    );
  });
});
