// P3-54b — the unprompted "Run this ad". What must hold: it is suggested only
// where the business's own Meta ads returned 1.25 times its break-even or more
// over 28 days with 14 measured, and its margin is on record; one at a time (nothing within 14 days of another ad proposal);
// the newest item that can run as an ad is the one put forward; and every
// other gate is proposeAdRun's — here, an account with no ad consent stops
// there, naming it.

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  contentItems,
  fieldRecords,
  intakeEvents,
  metricObservations,
  modeDecisions,
  proposals,
} from "../../db/schema";
import { bootstrapIntake } from "../intake/service";
import type { LimitLlm } from "../proposals/hard-limits";
import { shiftDay } from "../trust/series";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import { adMarginOf } from "./break-even";
import type { CampaignSeries } from "./proposals";
import { SUGGEST, evidenceSentence, metaAdsEvidence, suggestAdRun } from "./suggest-ad";

const TODAY = "2026-11-29";
const NOW = new Date(`${TODAY}T08:00:00Z`);
const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });

function series(
  days: number,
  spend: number,
  value: number,
  over: Partial<CampaignSeries> = {},
): CampaignSeries {
  return {
    campaign_ref: "1",
    campaign_name: "One",
    currency: "EUR",
    days: Array.from({ length: days }, (_, i) => ({
      date: shiftDay(TODAY, -(i + 1)),
      spend_minor: spend,
      value_minor: value,
    })),
    ...over,
  };
}

/** A 40% margin: break-even at 2.50, more spend from 3.125. */
const M40 = adMarginOf({
  computed_pct: null,
  computed_formula: null,
  stated_pct: 40,
  stated_basis: null,
});

describe("P3-54b — the evidence", () => {
  it("needs the account's Meta campaigns, together, at 1.25 times break-even or more over 14 measured days", () => {
    expect(metaAdsEvidence([series(14, 1_000, 3_125)], TODAY, M40)).toMatchObject({
      currency: "EUR",
      measured_days: 14,
      spend_minor: 14_000,
      value_minor: 43_750,
    });
    expect(metaAdsEvidence([series(14, 1_000, 3_120)], TODAY, M40)).toBeNull();
    expect(metaAdsEvidence([series(14, 1_000, 9_000)], TODAY, null)).toBeNull();
    expect(metaAdsEvidence([series(13, 1_000, 9_000)], TODAY, M40)).toBeNull();
  });

  it("counts what a sale costs: 60% less 20% is the same line as 40%", () => {
    const m = adMarginOf({
      computed_pct: 60,
      computed_formula: null,
      stated_pct: null,
      stated_basis: null,
      sale_costs_pct: 20,
    });
    expect(metaAdsEvidence([series(14, 1_000, 3_125)], TODAY, m)).not.toBeNull();
    expect(metaAdsEvidence([series(14, 1_000, 3_120)], TODAY, m)).toBeNull();
  });

  it("sums campaigns, counts a day once, and leaves out Google and TikTok", () => {
    const a = series(10, 1_000, 2_000, { campaign_ref: "a" });
    const b = series(14, 1_000, 4_000, { campaign_ref: "b" });
    // 24,000 spent, 76,000 back: 3.17 over 14 distinct days.
    expect(metaAdsEvidence([a, b], TODAY, M40)).toMatchObject({
      measured_days: 14,
      spend_minor: 24_000,
    });
    const google = series(20, 1_000, 9_000, { campaign_ref: "g", platform: "google" });
    expect(metaAdsEvidence([google], TODAY, M40)).toBeNull();
  });

  it("never adds two currencies: the one with the most spend is judged alone (rule 1)", () => {
    const eur = series(14, 1_000, 4_000, { campaign_ref: "e" });
    const huf = series(14, 50, 0, { campaign_ref: "h", currency: "HUF" });
    expect(metaAdsEvidence([eur, huf], TODAY, M40)?.currency).toBe("EUR");
  });

  it("says why in figures, as the proposal's first assumption", () => {
    const e = metaAdsEvidence([series(14, 1_000, 3_500)], TODAY, M40)!;
    expect(evidenceSentence(e)).toMatch(
      /returned 3\.50 on ad spend over the last 28 days \(€140(\.00)? spent, €490(\.00)? in purchases Meta attributes, 14 days measured\)\. Break-even is 2\.50 at a 40% margin/,
    );
  });
});

/* ── against the database ── */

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
  await db.delete(contentItems).where(inArray(contentItems.profile_id, ids));
  await db.delete(proposals).where(inArray(proposals.profile_id, ids));
  await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
});

async function business(roasValue: number, marginPct: number | null = 40) {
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
    mode: "instant",
    watch_weeks: null,
    inputs: {},
    reasoning: "fixture",
    confidence: "0.800",
    review_at: new Date(NOW.getTime() + 30 * 86_400_000).toISOString(),
  });
  const [conn] = await db
    .insert(connections)
    .values({ account_id: s.account_id, provider: "meta_ads" })
    .returning({ id: connections.id });
  const rows = [];
  for (let i = 1; i <= 20; i++) {
    for (const [metric, v] of [
      ["ad_spend.campaign.daily", 1_000],
      ["ad_purchase_value.campaign.daily", roasValue],
    ] as const) {
      rows.push({
        connection_id: conn!.id,
        provider: "meta_ads",
        metric_key: metric,
        dimensions: { campaign_ref: "6200001", campaign_name: "Always on", currency: "EUR" },
        dimension_key: JSON.stringify({ campaign_ref: "6200001", currency: "EUR" }),
        period_date: shiftDay(TODAY, -i),
        value_minor: v,
        currency: "EUR",
        observed_at: NOW.toISOString(),
      });
    }
  }
  await db.insert(metricObservations).values(rows);
  const [plan] = await db
    .insert(proposals)
    .values({
      profile_id: s.profile_id,
      module: "content",
      action: { kind: "content_calendar", summary: "fixture", detail: {} },
      scenario: {},
      reversibility: { level: "easy" },
      // Only a parent for the items: its own state doesn't matter here.
      status: "pending",
      expires_at: NOW.toISOString(),
    })
    .returning({ id: proposals.id });
  const item = async (title: string, media: string | null, at: string) =>
    (
      await db
        .insert(contentItems)
        .values({
          profile_id: s.profile_id,
          proposal_id: plan!.id,
          kind: "post",
          channel_label: "instagram",
          title,
          body: "New glaze, out now.\n\nWritten with AI assistance.",
          disclosure: "Written with AI assistance.",
          provenance: {},
          media_path: media,
          created_at: at,
        })
        .returning({ id: contentItems.id })
    )[0]!.id;
  return { ...s, item };
}

describe("P3-54b — suggestAdRun", () => {
  it("no measured return, no suggestion: it says so", async () => {
    const b = await business(2_000); // ROAS 2.0
    const out = await suggestAdRun(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(out).toEqual({ skipped: expect.stringMatching(/haven't returned 3\.13 or more/) });
  });

  it("M-3: no margin on record, no suggestion, however good the return", async () => {
    const b = await business(9_000, null);
    const out = await suggestAdRun(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(out).toEqual({ skipped: expect.stringMatching(/your margin isn't on record/) });
  });

  it("puts forward the newest item that can run, and stops at proposeAdRun's own gates", async () => {
    const b = await business(4_000); // ROAS 4.0
    await b.item("Older, with media", "https://blob.example/renders/a.jpg", "2026-11-20T10:00:00Z");
    await b.item("Newest, no media", null, "2026-11-28T10:00:00Z");
    const out = await suggestAdRun(b.profile_id, { now: NOW, limitLlm: noLimits });
    // The fixture holds no meta_ads execute connection: proposeAdRun refuses, by name.
    expect(out).toEqual({ skipped: "connect Meta ad management on Connected platforms first" });
  });

  it("with nothing ready to run, says so", async () => {
    const b = await business(4_000);
    await b.item("No media yet", null, "2026-11-28T10:00:00Z");
    const out = await suggestAdRun(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(out).toEqual({ skipped: expect.stringMatching(/no post or video is ready/) });
  });

  it("one at a time: nothing within 14 days of another ad proposal", async () => {
    const b = await business(4_000);
    await b.item("Ready", "https://blob.example/renders/b.jpg", "2026-11-28T10:00:00Z");
    await db.insert(proposals).values({
      profile_id: b.profile_id,
      module: "ads",
      originating_finding: "ads:run:00000000-0000-0000-0000-000000000001",
      action: { kind: "paid_ads_start_or_increase", summary: "fixture", detail: {} },
      scenario: {},
      reversibility: { level: "hard" },
      status: "pending",
      expires_at: NOW.toISOString(),
      created_at: new Date(NOW.getTime() - (SUGGEST.gap_days - 1) * 86_400_000).toISOString(),
    });
    const out = await suggestAdRun(b.profile_id, { now: NOW, limitLlm: noLimits });
    expect(out).toEqual({ skipped: "an ad was proposed in the last 14 days" });
  });
});
