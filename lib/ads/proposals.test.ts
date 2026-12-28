// P3-22a / P3-22c (generation side) — ad proposals from measured facts
// only. What must hold: a pause needs ROAS strictly below the business's own
// break-even over 14 measured days; a raise needs 1.25 times break-even or
// more over 28 days with 14 measured, and a margin on record; fewer than 14
// measured days proposes nothing; a change beyond
// ±50% or over a stated ceiling is refused with the number named;
// proposals are deduped, limited, never pre-bound to a plan (the runner
// builds one from the row once approved — P3-22b), and never made while a
// business is being watched.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  metricObservations,
  modeDecisions,
  proposals,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { preboundPlan } from "../execution/due";
import { writeField } from "../profile/field-store";
import { bootstrapIntake } from "../intake/service";
import type { LimitLlm } from "../proposals/hard-limits";
import { shiftDay } from "../trust/series";
import { adMarginOf } from "./break-even";
import type { CampaignSeries } from "./proposals";
import {
  ADS,
  adChangeFor,
  budgetGuard,
  campaignKeyOfRef,
  TOO_FEW_SALES,
  isStopped,
  loadCampaignSeries,
  proposeAdChanges,
  resumeFor,
} from "./proposals";
import { adsPlan } from "./executing";
import type { ProposalRow } from "../proposals/service";

const TODAY = "2026-10-17";
const YESTERDAY = shiftDay(TODAY, -1);

/** n measured days ending yesterday, each spending `spend` and returning `value`. */
function series(n: number, spend: number, value: number, ref = "1"): CampaignSeries {
  return {
    campaign_ref: ref,
    campaign_name: `Campaign ${ref}`,
    currency: "EUR",
    days: Array.from({ length: n }, (_, i) => ({
      date: shiftDay(YESTERDAY, -i),
      spend_minor: spend,
      value_minor: value,
    })),
  };
}

const margin = (pct: number) =>
  adMarginOf({ computed_pct: null, computed_formula: null, stated_pct: pct, stated_basis: null });
/** Break-even at 4.00, more spend from 5.00. */
const M25 = margin(25);

describe("M-3 — what the measured days call for, at the business's own margin", () => {
  it("pauses strictly below break-even over 14 measured days: at a 25% margin, 4.00 pays for itself", () => {
    expect(adChangeFor(series(14, 1_000, 3_990), TODAY, M25)?.change).toBe("pause");
    expect(adChangeFor(series(14, 1_000, 4_000), TODAY, M25)).toBeNull();
  });

  it("raises at 1.25 times break-even and above over 28 days: 5.00 is enough, 4.99 is not", () => {
    expect(adChangeFor(series(20, 1_000, 5_000), TODAY, M25)).toMatchObject({
      change: "raise_budget",
      share: ADS.raise_share,
    });
    expect(adChangeFor(series(20, 1_000, 4_990), TODAY, M25)).toBeNull();
  });

  it("the return of 3.0 that used to raise every business now pauses one at a 25% margin, and still raises one at 50%", () => {
    expect(adChangeFor(series(20, 1_000, 3_000), TODAY, M25)?.change).toBe("pause");
    expect(adChangeFor(series(20, 1_000, 3_000), TODAY, margin(50))?.change).toBe("raise_budget");
  });

  it("with no margin known: never a raise, and a pause only below 1.0", () => {
    expect(adChangeFor(series(20, 1_000, 90_000), TODAY, null)).toBeNull();
    expect(adChangeFor(series(14, 1_000, 990), TODAY, null)?.change).toBe("pause");
    expect(adChangeFor(series(14, 1_000, 1_000), TODAY, null)).toBeNull();
  });

  it("proposes nothing without 14 measured days behind it, however bad or good", () => {
    expect(adChangeFor(series(13, 1_000, 0), TODAY, M25)).toBeNull();
    expect(adChangeFor(series(13, 1_000, 9_000), TODAY, M25)).toBeNull();
  });

  it("days outside the window, or today's partial day, don't count", () => {
    const s = series(14, 1_000, 500);
    s.days.push({ date: TODAY, spend_minor: 99_999, value_minor: 0 }); // today: never whole
    const change = adChangeFor(s, TODAY, M25);
    expect(change?.window.spend_minor).toBe(14_000);
  });
});

/** The same days with `each` orders behind each one. */
const sold = (s: CampaignSeries, each: number): CampaignSeries => ({
  ...s,
  days: s.days.map((d) => ({ ...d, orders: each })),
});

describe("no campaign is called on what could easily be chance", () => {
  const M50 = margin(50);

  it("a loss: one order a day where two pay is a pause; the same money from a single order isn't", () => {
    // €28 a day each way: 14 orders where 28 of them would have paid.
    expect(adChangeFor(sold(series(14, 2_800, 2_800), 1), TODAY, M50)?.change).toBe("pause");
    // The same money from one order: two would have paid, and one of two is no news.
    const one = series(14, 2_800, 0);
    one.days = one.days.map((d, i) => ({
      ...d,
      orders: i === 0 ? 1 : 0,
      value_minor: i === 0 ? 39_200 : 0,
    }));
    expect(adChangeFor(one, TODAY, M50)).toBeNull();
    // Orders not measured: the money alone decides, as before.
    one.days = one.days.map((d) => ({ ...d, orders: null }));
    expect(adChangeFor(one, TODAY, M50)?.change).toBe("pause");
  });

  it("a win: 40 orders where 20 pay is a raise; two where one pays isn't", () => {
    expect(adChangeFor(sold(series(20, 1_000, 4_000), 2), TODAY, M50)?.change).toBe("raise_budget");
    const two = series(20, 1_000, 0);
    two.days = two.days.map((d, i) => ({
      ...d,
      orders: i < 2 ? 1 : 0,
      value_minor: i < 2 ? 40_000 : 0,
    }));
    expect(adChangeFor(two, TODAY, M50)).toBeNull();
  });

  it("no order at all: held against the account's average order, and a day without a count means not measured", () => {
    const none = sold(series(14, 1_000, 0), 0); // €140 spent
    // €100 orders at a half margin: 2.8 would have paid; none in 2.8 is 6%.
    expect(adChangeFor(none, TODAY, M50, 10_000)?.change).toBe("pause");
    // €200 orders: 1.4 would have paid; none is a quarter of the time.
    expect(adChangeFor(none, TODAY, M50, 20_000)).toBeNull();
    none.days[3]!.orders = null;
    expect(adChangeFor(none, TODAY, M50, 20_000)?.change).toBe("pause");
  });

  it("a stopped campaign is resumed on enough orders, not on two lucky ones", () => {
    const quiet = stopped(20, 10, 1_000, 4_000);
    expect(resumeFor(sold(quiet, 2), TODAY, M50)?.change).toBe("resume");
    expect(resumeFor(sold(quiet, 0.1), TODAY, M50)).toBeNull(); // two orders in all
  });
});

/** n active days whose last is `endAgo` days before TODAY. */
function stopped(
  n: number,
  endAgo: number,
  spend: number,
  value: number,
  ref = "9",
): CampaignSeries {
  const s = series(n, spend, value, ref);
  s.days = s.days.map((d) => ({ ...d, date: shiftDay(d.date, -(endAgo - 1)) }));
  return s;
}

/** Break-even at 2.50, more spend from 3.125. */
const M40 = margin(40);

describe("P3-22g — resuming a stopped campaign that earned it", () => {
  it("stopped is 7 days without spend; 6 isn't", () => {
    expect(isStopped(stopped(20, 8, 1_000, 3_500), TODAY)).toBe(true);
    expect(isStopped(stopped(20, 7, 1_000, 3_500), TODAY)).toBe(false);
    expect(isStopped(series(20, 1_000, 3_500), TODAY)).toBe(false);
  });

  it("resumes at 1.25 times break-even over its last 28 active days with 14 measured, and counts the quiet days", () => {
    expect(resumeFor(stopped(20, 10, 1_000, 3_500), TODAY, M40)).toMatchObject({
      change: "resume",
      last_spend_date: shiftDay(TODAY, -10),
      quiet_days: 9,
      window: { measured_days: 20, spend_minor: 20_000, value_minor: 70_000 },
    });
    expect(resumeFor(stopped(20, 10, 1_000, 3_120), TODAY, M40)).toBeNull();
    expect(resumeFor(stopped(20, 10, 1_000, 9_000), TODAY, null)).toBeNull();
    expect(resumeFor(stopped(13, 10, 1_000, 9_000), TODAY, M40)).toBeNull();
  });

  it("leaves a campaign that stopped more than 90 days ago, and one still running", () => {
    expect(resumeFor(stopped(20, 91, 1_000, 5_000), TODAY, M40)).toBeNull();
    expect(resumeFor(stopped(20, 90, 1_000, 5_000), TODAY, M40)?.change).toBe("resume");
    expect(resumeFor(series(20, 1_000, 5_000), TODAY, M40)).toBeNull();
  });

  it("reads the campaign a pause ref names, on every platform", () => {
    expect(campaignKeyOfRef("ads:120000001:pause:2026-09", "pause")).toBe("meta:120000001");
    expect(campaignKeyOfRef("ads:google:555:pause:2026-10", "pause")).toBe("google:555");
    expect(campaignKeyOfRef("ads:tiktok:777:pause:2026-10", "pause")).toBe("tiktok:777");
    expect(campaignKeyOfRef("ads:120000001:raise_budget:2026-09", "pause")).toBeNull();
    expect(campaignKeyOfRef("ads:run:abc", "pause")).toBeNull();
  });
});

describe("P3-22c — guardrails at generation", () => {
  it("a change within ±50% passes; beyond it is refused, naming the number", () => {
    expect(budgetGuard({ share: 0.2, daily_spend_minor: 1_000, currency: "EUR" })).toBeNull();
    expect(budgetGuard({ share: 0.6, daily_spend_minor: 1_000, currency: "EUR" })).toBe(
      "a 60% change is beyond the 50% allowed in one approval",
    );
    expect(budgetGuard({ share: -0.6, daily_spend_minor: 1_000, currency: "EUR" })).toMatch(/-60%/);
  });

  it("the ceiling covers the whole account: a small raise is refused when the others already fill it", () => {
    // This campaign €10/day (+20% = +€2), the account €60/day in all: (60 + 2) × 30 = €1,860 > €1,800.
    expect(
      budgetGuard({
        share: 0.2,
        daily_spend_minor: 1_000,
        account_daily_spend_minor: 6_000,
        currency: "EUR",
        monthly_ceiling_minor: 180_000,
      }),
    ).toMatch(/1,?860.*over your stated ceiling/);
  });

  it("a stated monthly ceiling refuses a raise that would cross it, with both figures", () => {
    // €10/day × 1.2 × 30 = €360/month, over a €300 ceiling.
    expect(
      budgetGuard({
        share: 0.2,
        daily_spend_minor: 1_000,
        currency: "EUR",
        monthly_ceiling_minor: 30_000,
      }),
    ).toMatch(/360.*over your stated ceiling of .*300/);
    expect(
      budgetGuard({
        share: 0.2,
        daily_spend_minor: 1_000,
        currency: "EUR",
        monthly_ceiling_minor: 40_000,
      }),
    ).toBeNull();
  });
});

/* ── end to end, against the database ── */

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
    await db.delete(connections).where(inArray(connections.account_id, accountIds));
  }
  await db.delete(proposals).where(inArray(proposals.profile_id, ids));
  await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
});

const NOW = new Date(`${TODAY}T08:00:00Z`);
const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });
const noPaidAds: LimitLlm = async () => ({
  text: JSON.stringify({ limits: [{ code: "no_paid_ads", quote: "we don't do paid ads" }] }),
  calls: [],
});

/** A business whose stated margin is `marginPct` (50%: break-even 2.00, more spend from 2.50). */
async function business(mode: "instant" | "watching" = "instant", marginPct: number | null = 50) {
  const s = await bootstrapIntake();
  created.push(s);
  if (marginPct !== null) {
    const at = isoDateTime(new Date().toISOString());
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
  await db.insert(modeDecisions).values({
    profile_id: s.profile_id,
    mode,
    watch_weeks: mode === "watching" ? 6 : null,
    inputs: {},
    reasoning: "fixture",
    confidence: "0.800",
    review_at: new Date(NOW.getTime() + 30 * 86_400_000).toISOString(),
  });
  const [conn] = await db
    .insert(connections)
    // Read this morning: a quiet campaign on it really has stopped (P3-22g).
    .values({ account_id: s.account_id, provider: "meta_ads", last_sync_at: NOW.toISOString() })
    .returning({ id: connections.id });
  const campaign = async (
    ref: string,
    name: string,
    days: number,
    spend: number,
    value: number,
    /** The last measured day is this many days before TODAY (1 = yesterday: still running). */
    endAgo = 1,
    /** Orders on the first `sales` of those days; not measured when absent. */
    sales: number | null = null,
  ) => {
    const rows = [];
    for (let i = endAgo; i < endAgo + days; i++) {
      const date = shiftDay(TODAY, -i);
      for (const [metric, v] of [
        ["ad_spend.campaign.daily", spend],
        ["ad_purchase_value.campaign.daily", value],
      ] as const) {
        const dimensions = { campaign_ref: ref, campaign_name: name, currency: "EUR" };
        rows.push({
          connection_id: conn!.id,
          provider: "meta_ads",
          metric_key: metric,
          dimensions,
          dimension_key: JSON.stringify({ campaign_ref: ref, currency: "EUR" }),
          period_date: date,
          value_minor: v,
          currency: "EUR",
          observed_at: NOW.toISOString(),
        });
      }
    }
    await db.insert(metricObservations).values(rows);
    if (sales === null) return;
    await db.insert(metricObservations).values(
      Array.from({ length: days }, (_, i) => ({
        connection_id: conn!.id,
        provider: "meta_ads",
        metric_key: "ad_purchases.campaign.daily",
        dimensions: { campaign_ref: ref, campaign_name: name },
        dimension_key: JSON.stringify({ campaign_ref: ref }),
        period_date: shiftDay(TODAY, -(endAgo + i)),
        value_num: String(i < sales ? 1 : 0),
        observed_at: NOW.toISOString(),
      })),
    );
  };
  return { ...s, campaign };
}

describe("P3-22a — proposeAdChanges", () => {
  it("reads the orders beside the money, and leaves a campaign alone whose sales are too few to tell", async () => {
    const b = await business();
    await b.campaign("140000001", "Two sales", 14, 1_000, 1_200, 1, 2); // 2 of 2.3 needed
    await b.campaign("140000002", "Many", 14, 1_000, 1_200, 1, 14); // 14 of 23.3 needed
    await b.campaign("140000003", "Not counted", 14, 1_000, 1_200);
    const read = await loadCampaignSeries(b.account_id, shiftDay(TODAY, -30), YESTERDAY);
    const orders = (ref: string) =>
      read.find((c) => c.campaign_ref === ref)!.days.map((d) => d.orders);
    expect(orders("140000001").filter((n) => n === 1)).toHaveLength(2);
    expect(orders("140000001").filter((n) => n === 0)).toHaveLength(12);
    expect(orders("140000003").every((n) => n === null)).toBe(true);

    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(
      run.created.map(
        (p) => (p.action as { detail: { campaign_ref: string } }).detail.campaign_ref,
      ),
    ).toEqual(expect.arrayContaining(["140000002", "140000003"]));
    expect(run.created).toHaveLength(2);
    expect(run.skipped.find((s) => s.ref === "140000001")?.reason).toBe(TOO_FEW_SALES);
  });

  it("a loss-maker gets a pause, a strong campaign a raise, a new one nothing — with the arithmetic, never pre-bound", async () => {
    const b = await business();
    await b.campaign("120000001", "Autumn menu", 14, 2_000, 1_200); // ROAS 0.6
    await b.campaign("120000002", "Brand", 20, 1_000, 3_500); // ROAS 3.5
    await b.campaign("120000003", "Launch", 10, 1_000, 0); // too new to judge

    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created.map((p) => (p.action as { kind: string }).kind).sort()).toEqual([
      "paid_ads_decrease_or_pause",
      "paid_ads_start_or_increase",
    ]);
    const pause = run.created.find(
      (p) => (p.action as { detail: { change: string } }).detail.change === "pause",
    )!;
    expect(pause.action).toMatchObject({
      summary: expect.stringContaining('Pause "Autumn menu"'),
      detail: {
        campaign_ref: "120000001",
        measured_days: 14,
        spend_minor: 28_000,
        value_minor: 16_800,
        currency: "EUR",
        roas: 0.6,
      },
    });
    // No pre-bound plan: the runner builds it from this row (P3-22b, adsPlan), on approval.
    expect(preboundPlan(pause)).toBeNull();
    expect(pause.action).toMatchObject({ detail: { execute_on_approval: true } });
    expect(run.skipped.find((s) => s.ref === "120000003")?.reason).toMatch(
      /nothing the measured days/,
    );

    const again = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(again.created).toHaveLength(0);
  });

  const why = (p: ProposalRow) =>
    p.scenario as { assumptions: { statement: string }[]; breakeven_condition: string };

  it("M-3: at a 25% margin a return of 3.5 is a pause, and the card says the sum in one line", async () => {
    const b = await business("instant", 25);
    await b.campaign("130000001", "Looks good", 20, 1_000, 3_500);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toHaveLength(1);
    const p = run.created[0]!;
    // The title is the one the reader's language already knows.
    expect((p.action as { summary: string }).summary).toBe(
      'Pause "Looks good": return on ad spend 3.50 over 14 days',
    );
    expect(why(p).assumptions[1]).toMatchObject({
      statement:
        "Break-even is a return of 4.00 at a 25% margin (100 ÷ 25). This campaign returned 3.50, so it loses money.",
      source_field: "costs.gross_margin",
    });
    expect(why(p).breakeven_condition).toBe("a return of 4.00 on ad spend, at a 25% margin");
    // €140 spent, €490 back at 25% = €122.50 kept: €17.50 lost in 14 days, €37.50 a month.
    expect((p.scenario as { base_case: { statement: string } }).base_case.statement).toMatch(
      /About €37\.50 a month stops being lost/,
    );
  });

  it("M-3: a raise names break-even and ScaleX's own line", async () => {
    const b = await business("instant", 25);
    await b.campaign("130000002", "Earns", 20, 1_000, 5_000);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toHaveLength(1);
    expect(why(run.created[0]!).assumptions[1]?.statement).toBe(
      "Break-even is a return of 4.00 at a 25% margin (100 ÷ 25). This campaign returned 5.00. ScaleX's own line for spending more is 5.00.",
    );
  });

  it("M-3: with no margin on record a strong campaign gets no raise, and the skip says why; a loss is still paused", async () => {
    const b = await business("instant", null);
    await b.campaign("130000003", "Strong", 20, 1_000, 9_000);
    await b.campaign("130000004", "Loss", 14, 1_000, 900);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toHaveLength(1);
    expect(why(run.created[0]!).assumptions[1]?.statement).toBe(
      "Below a return of 1.00, an ad loses money at any margin. Yours isn't on record yet.",
    );
    expect(run.skipped.find((s) => s.ref === "130000003")?.reason).toMatch(
      /your margin isn't on record/,
    );
  });

  it("a 'no paid ads' limit blocks the raise outright, and still lets a pause through", async () => {
    const b = await business();
    // Limits come from the owner's own stated boundaries (13.5), in their words.
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      b.profile_id,
      createField<string>({
        id: fieldId("goals.owner_boundaries"),
        value: "We don't do paid ads.",
        status: "answered",
        confidence: confidence(0.8),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    await b.campaign("220000001", "Loss", 14, 2_000, 1_000);
    await b.campaign("220000002", "Winner", 20, 1_000, 4_000);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noPaidAds });
    const status = (change: string) =>
      run.created.find((p) => (p.action as { detail: { change: string } }).detail.change === change)
        ?.status;
    expect(status("raise_budget")).toBe("blocked");
    expect(status("pause")).toBe("pending");
  });

  it("a business being watched gets nothing (rule 15)", async () => {
    const b = await business("watching");
    await b.campaign("320000001", "Loss", 14, 2_000, 0);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toHaveLength(0);
    expect(run.skipped[0]?.reason).toMatch(/I'm watching until/);
  });
});

describe("8.1i — the owner's stated ad ceiling, at generation", () => {
  async function withCeiling(amount_minor: number, currency: string) {
    const b = await business();
    await b.campaign("420000001", "Winner", 20, 1_000, 4_000); // ROAS 4.0 → a raise
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      b.profile_id,
      createField<{ amount_minor: number; currency: string }>({
        id: fieldId("marketing.monthly_ad_ceiling"),
        value: { amount_minor, currency },
        status: "answered",
        confidence: confidence(0.8),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    return proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
  }

  it("a raise past the ceiling is refused at generation, naming both figures", async () => {
    // €10/day × 1.2 × 30 = €360/month against a €300 ceiling.
    const run = await withCeiling(30_000, "EUR");
    expect(run.created).toHaveLength(0);
    expect(run.skipped.find((s) => s.ref.includes("raise_budget"))?.reason).toMatch(
      /360.*over your stated ceiling of .*300/,
    );
  });

  it("room under the ceiling lets the raise through", async () => {
    const run = await withCeiling(100_000, "EUR");
    expect(run.created).toHaveLength(1);
  });

  it("a ceiling in another currency is never converted: the raise is refused, saying why (rule 1)", async () => {
    const run = await withCeiling(10_000_000, "HUF");
    expect(run.created).toHaveLength(0);
    expect(run.skipped.find((s) => s.ref.includes("raise_budget"))?.reason).toMatch(
      /ceiling is in HUF and this campaign spends in EUR/,
    );
  });
});

describe("P3-22g — proposeAdChanges resumes a stopped campaign that earned it", () => {
  const detail = (p: ProposalRow) => (p.action as { detail: Record<string, unknown> }).detail;

  it("proposes the resume with its arithmetic, routed to resume_campaign — never a raise for a stopped one", async () => {
    const b = await business();
    await b.campaign("520000001", "Summer glazes", 20, 1_000, 3_500, 10); // ROAS 3.5, stopped 9 days
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toHaveLength(1);
    const p = run.created[0]!;
    expect(p.action).toMatchObject({
      kind: "paid_ads_start_or_increase",
      summary: expect.stringContaining('Resume "Summer glazes"'),
    });
    expect(detail(p)).toMatchObject({
      change: "resume",
      campaign_ref: "520000001",
      measured_days: 20,
      quiet_days: 9,
      daily_spend_minor: 1_000,
      execute_on_approval: true,
    });
    expect(p.reversibility).toMatchObject({ level: "easy" });
    expect(adsPlan(p)).toEqual({
      plan: { provider: "meta_ads", op: "resume_campaign", params: { campaign_id: "520000001" } },
    });
    // Deduped for the month.
    expect(
      (await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits })).created,
    ).toEqual([]);
  });

  it("a quiet campaign on a connection that hasn't been read for days isn't called stopped", async () => {
    const b = await business();
    await db
      .update(connections)
      .set({ last_sync_at: new Date(NOW.getTime() - 4 * 86_400_000).toISOString() })
      .where(eq(connections.account_id, b.account_id));
    await b.campaign("520000006", "Maybe running", 20, 1_000, 4_000, 10);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toEqual([]);
    expect(run.skipped.find((s) => s.ref === "520000006")?.reason).toMatch(
      /hasn't been read in the last 3 days/,
    );
  });

  it("a stopped campaign that didn't earn it gets nothing at all", async () => {
    const b = await business();
    await b.campaign("520000002", "Old loss", 20, 1_000, 500, 10);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toEqual([]);
    expect(run.skipped.find((s) => s.ref === "520000002")?.reason).toMatch(/stopped/);
  });

  it("never proposes resuming a campaign ScaleX paused itself", async () => {
    const b = await business();
    await b.campaign("520000003", "Paused by us", 20, 1_000, 3_500, 10);
    await db.insert(proposals).values({
      profile_id: b.profile_id,
      module: "ads",
      originating_finding: "ads:520000003:pause:2026-09",
      action: { kind: "paid_ads_decrease_or_pause", summary: "fixture", detail: {} },
      scenario: {},
      reversibility: { level: "easy" },
      status: "executed",
      // proposals_decided_by_human / _executed_has_result: an executed row carries its decision and result.
      approved_within_limits: true,
      decided_at: NOW.toISOString(),
      execution_result: { op: "pause_campaign", ok: true },
      expires_at: NOW.toISOString(),
    });
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toEqual([]);
    expect(run.skipped.find((s) => s.ref.includes("resume"))?.reason).toMatch(
      /paused this campaign myself/,
    );
  });

  it("a resume that would cross the owner's ceiling is refused, naming both figures", async () => {
    const b = await business();
    await b.campaign("520000004", "Big one", 20, 1_000, 4_000, 10); // €10/day → €300/month
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      b.profile_id,
      createField<{ amount_minor: number; currency: string }>({
        id: fieldId("marketing.monthly_ad_ceiling"),
        value: { amount_minor: 20_000, currency: "EUR" },
        status: "answered",
        confidence: confidence(0.8),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(run.created).toEqual([]);
    expect(run.skipped.find((s) => s.ref.includes("resume"))?.reason).toMatch(
      /300.*over your stated ceiling of .*200/,
    );
  });

  it("a 'no paid ads' limit makes the resume born blocked", async () => {
    const b = await business();
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      b.profile_id,
      createField<string>({
        id: fieldId("goals.owner_boundaries"),
        value: "We don't do paid ads.",
        status: "answered",
        confidence: confidence(0.8),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    await b.campaign("520000005", "Strong", 20, 1_000, 4_000, 10);
    const run = await proposeAdChanges(b.profile_id, { now: NOW, limitLlm: noPaidAds });
    expect(run.created.map((p) => p.status)).toEqual(["blocked"]);
  });
});
