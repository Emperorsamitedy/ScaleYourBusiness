// Review 2026-11-08: an executed Google Ads or TikTok Ads change is judged on
// ITS platform's campaign series, never looked up in Meta's — where the same
// id may be another campaign entirely. Database-backed; no network.

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  metricObservations,
} from "../../db/schema";
import { bootstrapIntake } from "../intake/service";
import { adMarginOf } from "../ads/break-even";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import type { CampaignWindow } from "./campaign-readback";
import {
  AD_READBACK,
  adPlatformOf,
  campaignOutcome,
  judgeCampaign,
  judgeNewAd,
} from "./campaign-readback";
import { shiftDay } from "./series";

const created: { account_id: string; profile_id: string }[] = [];
afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  const accountIds = created.map((s) => s.account_id);
  if (ids.length === 0) return;
  const conns = await db
    .select({ id: connections.id })
    .from(connections)
    .where(inArray(connections.account_id, accountIds));
  if (conns.length > 0) {
    await db.delete(metricObservations).where(
      inArray(
        metricObservations.connection_id,
        conns.map((c) => c.id),
      ),
    );
  }
  await db.delete(connections).where(inArray(connections.account_id, accountIds));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
});

const NOW = new Date();
const today = NOW.toISOString().slice(0, 10);
const CHANGED = shiftDay(today, -20);
const REF = "1800000000000001";

/** Ten spending days before the change, then covered days of no spend (a pause that held). */
async function seed(
  accountId: string,
  provider: string,
  purpose: "measure" | "execute",
  value: number,
) {
  const [conn] = await db
    .insert(connections)
    .values({ account_id: accountId, provider, purpose })
    .returning({ id: connections.id });
  const rows = [];
  const dims = { currency: "EUR", campaign_ref: REF, campaign_name: "Autumn" };
  for (let i = 1; i <= 10; i++) {
    const d = shiftDay(CHANGED, -i);
    for (const [metric_key, v] of [
      ["ad_spend.campaign.daily", 1000],
      ["ad_purchase_value.campaign.daily", value],
    ] as const) {
      rows.push({
        connection_id: conn!.id,
        provider,
        metric_key,
        dimensions: dims,
        dimension_key: JSON.stringify(dims),
        period_date: d,
        value_minor: v,
        currency: "EUR",
        observed_at: NOW.toISOString(),
      });
    }
  }
  for (let i = 1; i <= 15; i++) {
    rows.push({
      connection_id: conn!.id,
      provider,
      metric_key: "ad_spend.daily",
      dimensions: { currency: "EUR" },
      dimension_key: JSON.stringify({ currency: "EUR" }),
      period_date: shiftDay(CHANGED, i),
      value_minor: 0,
      currency: "EUR",
      observed_at: NOW.toISOString(),
    });
  }
  await db.insert(metricObservations).values(rows);
}

describe("campaign readback per platform", () => {
  it("judges a TikTok pause on TikTok's series, a Meta one on Meta's — same campaign id", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    await seed(s.account_id, "meta_ads", "measure", 2000); // ROAS 2.00: pausing it backfired
    await seed(s.account_id, "tiktok_ads", "execute", 500); // ROAS 0.50: pausing it helped
    const base = {
      accountId: s.account_id,
      campaignRef: REF,
      campaignName: "Autumn",
      changedOn: CHANGED,
      now: NOW,
    };
    const tiktok = await campaignOutcome({ ...base, platform: "tiktok" });
    expect(tiktok.verdict).toBe("helped");
    expect(tiktok.delta_pct).toBe(50);
    expect(tiktok.arithmetic).toContain("TikTok attributes");
    expect(tiktok.arithmetic).not.toContain("Meta");
    const meta = await campaignOutcome(base);
    expect(meta.verdict).toBe("backfired");
    expect(meta.arithmetic).toContain("Meta attributes");
  });

  it("a Google change with no Google read connection is unmeasured, never Meta's numbers", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    await seed(s.account_id, "meta_ads", "measure", 2000);
    const google = await campaignOutcome({
      accountId: s.account_id,
      campaignRef: REF,
      campaignName: "Autumn",
      changedOn: CHANGED,
      now: NOW,
      platform: "google",
    });
    expect(google.verdict).toBe("unmeasured");
    expect(google.arithmetic).toMatch(/no Google ads read connection/);
  });

  it("reads a proposal's platform, Meta when absent", () => {
    expect(adPlatformOf("google")).toBe("google");
    expect(adPlatformOf("tiktok")).toBe("tiktok");
    expect(adPlatformOf(undefined)).toBe("meta");
    expect(adPlatformOf("myspace")).toBe("meta");
  });
});

/* ── M-3 and M-5: judged against the business's own break-even ── */

const marginOf = (stated: number | null, computed: number | null = null) =>
  adMarginOf({
    computed_pct: computed,
    computed_formula: null,
    stated_pct: stated,
    stated_basis: null,
  });
const span = (days: number, spend: number, value: number): CampaignWindow => ({
  from: "x",
  to: "y",
  days,
  spend_minor: spend,
  value_minor: value,
  roas: spend > 0 ? value / spend : null,
});
const fresh = (after: CampaignWindow, margin = marginOf(25), ended = false) =>
  judgeNewAd({
    name: "First ad",
    currency: "EUR",
    changed_on: "2026-12-01",
    after,
    ended,
    margin,
  });

describe("M-5 — a new ad is judged against its break-even, not a past it doesn't have", () => {
  it("at a 25% margin: 4.20 earned +5% and helped, 4.19 did nothing, 3.80 lost 5% and backfired, 3.81 did nothing", () => {
    expect(fresh(span(7, 10_000, 42_000))).toMatchObject({ verdict: "helped", delta_pct: 5 });
    expect(fresh(span(7, 10_000, 41_900)).verdict).toBe("did_nothing");
    expect(fresh(span(7, 10_000, 38_000))).toMatchObject({ verdict: "backfired", delta_pct: -5 });
    expect(fresh(span(7, 10_000, 38_100)).verdict).toBe("did_nothing");
    expect(fresh(span(7, 10_000, 42_000)).arithmetic).toContain(
      "break-even is 4.00 at a 25% margin",
    );
  });

  it("what a sale costs comes off first: 45% less 20% is judged at 25%", () => {
    const m = adMarginOf({
      computed_pct: 45,
      computed_formula: null,
      stated_pct: null,
      stated_basis: null,
      sale_costs_pct: 20,
    });
    expect(fresh(span(7, 10_000, 42_000), m)).toMatchObject({ verdict: "helped", delta_pct: 5 });
    expect(fresh(span(7, 10_000, 38_000), m)).toMatchObject({
      verdict: "backfired",
      delta_pct: -5,
    });
  });

  it("with a cost of each sale not counted, only a loss can be told", () => {
    const m = adMarginOf({
      ...{ computed_pct: 25, computed_formula: null, stated_pct: null, stated_basis: null },
      sale_costs_uncounted: "Gift box",
    });
    const well = fresh(span(7, 10_000, 90_000), m);
    expect(well).toMatchObject({ verdict: "unmeasured", delta_pct: null });
    expect(well.arithmetic).toContain("isn't counted yet (Gift box)");
    expect(fresh(span(7, 10_000, 38_000), m).verdict).toBe("backfired");
  });

  it("is read after 5 days of spend, or 3 once it has stopped; before that it is too early", () => {
    const { new_ad_min_days: min, new_ad_ended_min_days: ended } = AD_READBACK;
    expect([min, ended]).toEqual([5, 3]);
    expect(fresh(span(5, 10_000, 90_000)).verdict).toBe("helped");
    expect(fresh(span(4, 10_000, 90_000)).verdict).toBe("too_early");
    expect(fresh(span(3, 10_000, 90_000), marginOf(25), true).verdict).toBe("helped");
    expect(fresh(span(2, 10_000, 90_000), marginOf(25), true).verdict).toBe("too_early");
  });

  it("no margin on record: a return below 1.00 is a loss; above it, what is missing is said", () => {
    expect(fresh(span(7, 10_000, 9_000), null).verdict).toBe("backfired");
    const above = fresh(span(7, 10_000, 30_000), null);
    expect(above.verdict).toBe("unmeasured");
    expect(above.arithmetic).toMatch(/your margin isn't on record/);
  });

  it("two margins on record: between their break-evens it did nothing", () => {
    const both = marginOf(50, 25); // 2.00 to 4.00
    expect(fresh(span(7, 10_000, 30_000), both).verdict).toBe("did_nothing");
    expect(fresh(span(7, 10_000, 45_000), both).verdict).toBe("helped");
    expect(fresh(span(7, 10_000, 15_000), both).verdict).toBe("backfired");
  });
});

describe("M-3 — a held pause is counted at the margin it was paused on", () => {
  const paused = (value: number, margin = marginOf(25)) =>
    judgeCampaign({
      name: "Autumn",
      currency: "EUR",
      changed_on: "2026-12-01",
      before: span(14, 10_000, value),
      after: span(10, 0, 0),
      margin,
    });
  it("stopping a return of 2.00 at a 25% margin helped by half of what it cost; stopping 6.00 backfired", () => {
    expect(paused(20_000)).toMatchObject({ verdict: "helped", delta_pct: 50 });
    expect(paused(60_000)).toMatchObject({ verdict: "backfired", delta_pct: -50 });
    expect(paused(40_000)).toMatchObject({ verdict: "did_nothing", delta_pct: 0 });
    // With no margin the 1.00 line stands, as before.
    expect(paused(20_000, null).verdict).toBe("backfired");
  });
});

describe("M-5 — read from the platform's days, before a 7-day ad ends", () => {
  /** Live on `live`, spending every day since; read each morning up to yesterday. */
  async function newAd(marginPct: number | null, live: string, value: number) {
    const s = await bootstrapIntake();
    created.push(s);
    if (marginPct !== null) {
      const at = isoDateTime(NOW.toISOString());
      await writeField(
        s.profile_id,
        createField<number>({
          id: fieldId("costs.gross_margin"),
          value: marginPct,
          status: "answered",
          confidence: confidence(0.8),
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
        }),
      );
    }
    const [conn] = await db
      .insert(connections)
      .values({ account_id: s.account_id, provider: "meta_ads" })
      .returning({ id: connections.id });
    const dims = { currency: "EUR", campaign_ref: REF, campaign_name: "First ad" };
    const rows = [];
    for (let d = live; d < today; d = shiftDay(d, 1)) {
      for (const [metric_key, v, dimensions] of [
        ["ad_spend.campaign.daily", 1000, dims],
        ["ad_purchase_value.campaign.daily", value, dims],
        ["ad_spend.daily", 1000, { currency: "EUR" }],
      ] as const) {
        rows.push({
          connection_id: conn!.id,
          provider: "meta_ads",
          metric_key,
          dimensions,
          dimension_key: JSON.stringify(dimensions),
          period_date: d,
          value_minor: v,
          currency: "EUR",
          observed_at: NOW.toISOString(),
        });
      }
    }
    await db.insert(metricObservations).values(rows);
    return campaignOutcome({
      accountId: s.account_id,
      campaignRef: REF,
      campaignName: "First ad",
      changedOn: live,
      now: NOW,
    });
  }

  it("five days in, with two still to run, it has its result", async () => {
    const out = await newAd(25, shiftDay(today, -5), 2000);
    expect(out).toMatchObject({ verdict: "backfired", delta_pct: -50, currency: "EUR" });
    expect(out.arithmetic).toContain("over the 5 day(s) it spent");
  });

  it("four days in it is too early, not unmeasured", async () => {
    expect((await newAd(25, shiftDay(today, -4), 2000)).verdict).toBe("too_early");
  });
});
