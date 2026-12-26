// A yes to an answer ScaleX worked out is the person's answer from then on
// (data-model §6.4), so what reads an answer reads it too. The same record
// without the yes is ScaleX's own working, and none of them build on it.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import { accounts, businessProfiles, fieldRecords } from "../../../db/schema";
import { monthlyAdCeiling } from "../../ads/proposals";
import { loadBenchInputs } from "../../benchmarks/load";
import { connectReminders } from "../../connectors/named-tools";
import { createField } from "../../core/field";
import { fieldId } from "../../core/ids";
import { isoDateTime } from "../../core/iso";
import { outboundPosture } from "../../crm/contacts";
import { ensureOpeningSchedule } from "../../hours/schedule";
import { ensureTimezone } from "../../hours/timezone";
import { openHourCost } from "../../hours/trading";
import { writeField } from "../../profile/field-store";
import { ensureHardLimits } from "../../proposals/hard-limits";
import { segmentOf } from "../../segments/read";

const code = (vocabulary_id: string, value: string) => ({ vocabulary_id, code: value });
const eur = (major: number) => ({ amount_minor: major * 100, currency: "EUR" });

const VALUES: Readonly<Record<string, unknown>> = {
  "marketing.monthly_ad_ceiling": eur(800),
  "presence.opening_hours": "Mon to Fri 9:00 to 17:00",
  "presence.open_hour_cost": eur(30),
  "identity.business_type": code("business_type", "bakery"),
  "identity.size_band": code("size_band", "small"),
  "legal.country": "Hungary",
  "customers.marketing_consent_status": code("marketing_consent_status", "no_consent"),
  "goals.owner_boundaries": "Never discount.",
  "legal.entity_type": code("legal_entity_type", "llc_ltd"),
  "presence.platforms": [code("ecommerce_platform", "woocommerce")],
};

describe("an answer the person said yes to", () => {
  let accountId: string;
  let profileId: string;
  const made: string[] = [];

  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  beforeEach(async () => {
    const [a] = await db
      .insert(accounts)
      .values({ reporting_currency: "EUR", locale: "en" })
      .returning();
    const [p] = await db
      .insert(businessProfiles)
      .values({ account_id: a!.id, schema_version: "1.0.0" })
      .returning();
    accountId = a!.id;
    profileId = p!.id;
    made.push(accountId);
  });
  afterAll(async () => {
    for (const id of made) {
      const rows = await db
        .select({ id: businessProfiles.id })
        .from(businessProfiles)
        .where(eq(businessProfiles.account_id, id));
      for (const p of rows) {
        await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, p.id));
        await db.delete(businessProfiles).where(eq(businessProfiles.id, p.id));
      }
      await db.delete(accounts).where(eq(accounts.id, id));
    }
  });

  async function workedOut(saidYes: boolean) {
    const at = isoDateTime(new Date().toISOString());
    for (const [key, value] of Object.entries(VALUES)) {
      await writeField(
        profileId,
        createField<unknown>({
          id: fieldId(key),
          value,
          status: "inferred",
          confidence: 0.7,
          source: {
            kind: "inferred",
            derived_from: [fieldId("customers.main_problem_solved")],
            method: "an earlier answer says it",
            ...(saidYes ? { confirmed: true as const } : {}),
          },
          observed_at: at,
          recorded_at: at,
        }),
      );
    }
  }

  /** What each reader makes of the profile. */
  async function read() {
    const hours = vi.fn(async () => ({ text: '{"days":[],"unparsed":[]}', calls: [] }));
    const limits = vi.fn(async () => ({ text: '{"limits":[]}', calls: [] }));
    await ensureOpeningSchedule(profileId, hours).catch(() => undefined);
    await ensureHardLimits(profileId, limits).catch(() => undefined);
    const bench = await loadBenchInputs(profileId);
    return {
      ceiling: await monthlyAdCeiling(profileId),
      hours_read: hours.mock.calls.length,
      limits_read: limits.mock.calls.length,
      hour_cost: await openHourCost(profileId, "EUR"),
      bench: [bench.size_band, bench.business_type],
      segment: (await segmentOf(profileId)).segment,
      zone: (await ensureTimezone(profileId)).zone,
      posture: await outboundPosture(profileId),
      reminders: (await connectReminders(accountId, profileId)).map((r) => r.platform),
    };
  }

  it("is read wherever a typed one is", async () => {
    await workedOut(true);
    expect(await read()).toMatchObject({
      ceiling: eur(800),
      hours_read: 1,
      limits_read: 1,
      hour_cost: 3000,
      bench: ["small", code("business_type", "bakery")],
      zone: "Europe/Budapest",
      segment: "small_corp",
      posture: "disabled",
      reminders: ["woocommerce"],
    });
  });

  it("is not there without the yes", async () => {
    await workedOut(false);
    expect(await read()).toMatchObject({
      ceiling: null,
      hours_read: 0,
      limits_read: 0,
      hour_cost: null,
      bench: [null, null],
      zone: null,
      segment: null,
      posture: "unknown",
      reminders: [],
    });
  });
});
