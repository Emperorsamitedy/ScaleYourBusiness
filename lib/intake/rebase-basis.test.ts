// Audit 2026-12-20, S1/S2: records written before the basis fix are
// corrected as new records (rule 3), owner records only, lowering only.

import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords } from "../../db/schema";
import { createField } from "../core/field";
import type { FieldStatus } from "../core/field-status";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { readCurrentField, writeField } from "../profile/field-store";
import type { RebaseRow } from "./rebase-basis";
import { planRebase, rebaseProfile } from "./rebase-basis";

const ROW = "offers.0b5c3a52-6f1e-4c55-9a43-1d2e3f405162";
const OWNER = { kind: "owner_input" };
const row = (over: Partial<RebaseRow>): RebaseRow => ({
  field_key: "identity.description",
  status: "answered",
  value: "A bakery",
  confidence: 0.75,
  source: OWNER,
  note: null,
  observed_at: "2026-12-01T10:00:00Z",
  ...over,
});

describe("planRebase (pure)", () => {
  it("leaves a plain stated answer, and a record that isn't the owner's, alone", () => {
    expect(planRebase([row({})])).toEqual([]);
    expect(
      planRebase([row({ value: "Estimate: 300 a day", source: { kind: "inferred" } })]),
    ).toEqual([]);
  });

  it("lowers an answer whose own words say estimate or research", () => {
    const [e] = planRebase([row({ value: "Estimate: 300 a day" })]);
    expect(e).toMatchObject({ why: "estimate", to: { status: "answered", confidence: 0.55 } });
    const [r] = planRebase([row({ value: "Research: 4 rivals (research)" })]);
    expect(r).toMatchObject({ why: "research", to: { confidence: 0.5 } });
  });

  it("lowers every field of a row one of whose texts says (estimate)", () => {
    const out = planRebase([
      row({ field_key: `${ROW}.name`, value: "Szörp (estimate)" }),
      row({ field_key: `${ROW}.price`, value: { amount_minor: 500000, currency: "HUF" } }),
    ]);
    expect(out.map((c) => [c.field_key, c.to.confidence])).toEqual([
      [`${ROW}.name`, 0.55],
      [`${ROW}.price`, 0.55],
    ]);
  });

  it("never raises: an estimate already at 0.55 is left as it is", () => {
    expect(planRebase([row({ value: "Estimate: 3", confidence: 0.55 })])).toEqual([]);
  });

  it("turns a pick of Unsure into a gap, and takes a gap's confidence to 0", () => {
    const [u] = planRebase([row({ value: { code: "unsure" } })]);
    expect(u).toMatchObject({
      why: "unsure",
      to: { status: "unknown", value: null, confidence: 0, note: 'owner chose "unsure"' },
    });
    const statuses: FieldStatus[] = ["unknown", "skipped", "unasked"];
    for (const status of statuses) {
      const [g] = planRebase([row({ status, value: null, confidence: 0.75 })]);
      expect(g).toMatchObject({ why: "gap", to: { status, confidence: 0 } });
      expect(planRebase([row({ status, value: null, confidence: 0 })])).toEqual([]);
    }
  });
});

describe("rebaseProfile", () => {
  const made: { account: string; profile: string }[] = [];
  afterAll(async () => {
    for (const m of made) {
      await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, m.profile));
      await db.delete(businessProfiles).where(eq(businessProfiles.id, m.profile));
      await db.delete(accounts).where(eq(accounts.id, m.account));
    }
  });

  async function profileWith(key: string, value: unknown, status: FieldStatus = "answered") {
    const [account] = await db
      .insert(accounts)
      .values({ reporting_currency: "HUF", locale: "hu-HU" })
      .returning();
    const [profile] = await db
      .insert(businessProfiles)
      .values({ account_id: account!.id, schema_version: "1.0.0" })
      .returning();
    made.push({ account: account!.id, profile: profile!.id });
    const at = isoDateTime("2026-12-01T10:00:00Z");
    await writeField(
      profile!.id,
      createField<unknown>({
        id: fieldId(key),
        value,
        status,
        confidence: 0.75,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: null,
      }),
    );
    return profile!.id;
  }

  it("a dry run plans and writes nothing", async () => {
    const id = await profileWith("identity.description", "Estimate: 30 covers a night");
    const out = await rebaseProfile(id, false);
    expect(out.planned).toHaveLength(1);
    expect(out.written).toBe(0);
    expect((await readCurrentField(id, "identity.description"))?.confidence).toBe(0.75);
  });

  it("applied, it writes a new record and keeps the old one superseded", async () => {
    const id = await profileWith("revenue.trend", { code: "unsure" });
    const out = await rebaseProfile(id, true);
    expect(out.written).toBe(1);
    const now = await readCurrentField(id, "revenue.trend");
    expect(now).toMatchObject({ status: "unknown", value: null, confidence: 0 });
    expect(now?.observed_at).toBe("2026-12-01T10:00:00.000Z");
    const all = await db
      .select()
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, id), eq(fieldRecords.field_key, "revenue.trend")));
    expect(all).toHaveLength(2);
    expect(all.filter((r) => r.superseded_at !== null)).toHaveLength(1);
    // Run again: nothing left to correct.
    expect((await rebaseProfile(id, true)).written).toBe(0);
  });
});
