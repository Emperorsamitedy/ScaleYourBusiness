// The unprompted "Run this ad" — P3-54b (2026-11-29, the owner: "make all
// these automatic all the owner should do is just approve", then "build
// those"). P3-54 builds a whole paused Meta campaign from one post or video,
// but only when the owner presses "Run this ad". This proposes it for them,
// from measured facts only, and adds no gate of its own beyond the evidence:
// everything else — the watch, the ad consent, the Page, the owner's ceiling
// (no ceiling, no new spend), Meta's floor, the audience and special
// categories, the hard limits, suppression — is proposeAdRun's, unchanged.
//
//   the evidence  the business's own Meta campaigns, together, returned 1.25
//                 times its break-even or more over the last 28 days with 14
//                 of them measured (the raise line, lib/ads/break-even): paid
//                 reach pays here. No measured return, or no margin on
//                 record, no unprompted new spend
//   the item      the newest post or video that can run as an ad (its media
//                 still in storage, drafted or queued, not already proposed)
//   the pace      one suggestion at a time: nothing if any ad was proposed in
//                 the last 14 days
//
// No model call (the hard limits' parse aside, as everywhere). Going live is
// still the separate proposal P3-54 makes once the paused build is finished.

import { and, desc, eq, gte, inArray, like } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, contentItems, modeDecisions, proposals } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { format, money } from "../core/money";
import type { LimitLlm } from "../proposals/hard-limits";
import type { ProposalRow } from "../proposals/service";
import { shiftDay } from "../trust/series";
import { adReadiness, proposeAdRun } from "./adcreate";
import type { AdMargin } from "./break-even";
import {
  breakEvenReturn,
  earnsMoreSpend,
  loadAdMargins,
  marginPoints,
  raiseFrom,
} from "./break-even";
import type { CampaignSeries } from "./proposals";
import { ADS, ADS_MODULE, NO_MARGIN_NO_SPEND, loadCampaignSeries } from "./proposals";

export const SUGGEST = {
  window_days: ADS.raise_window_days,
  min_measured_days: ADS.min_measured_days,
  /** No suggestion when any ad was proposed this recently. */
  gap_days: 14,
  /** How many of the newest items are looked at for one that can run. */
  candidates: 10,
} as const;

export interface AccountEvidence {
  currency: string;
  /** Days in the window on which any Meta campaign spent. */
  measured_days: number;
  spend_minor: number;
  value_minor: number;
  roas: number;
  /** The margin it was held to. */
  margin: AdMargin;
}

/**
 * Pure: the account's Meta campaigns over the 28 days ending yesterday,
 * summed in one currency (rule 1: the currency with the most spend, never
 * converted), when they earned more spend at the business's margin — else null.
 */
export function metaAdsEvidence(
  campaigns: readonly CampaignSeries[],
  today: string,
  margin: AdMargin | null,
): AccountEvidence | null {
  const end = shiftDay(today, -1);
  const from = shiftDay(end, -(SUGGEST.window_days - 1));
  const byCurrency = new Map<string, { dates: Set<string>; spend: number; value: number }>();
  for (const c of campaigns) {
    if ((c.platform ?? "meta") !== "meta") continue;
    const cur = c.currency.toUpperCase();
    const acc = byCurrency.get(cur) ?? { dates: new Set<string>(), spend: 0, value: 0 };
    for (const d of c.days) {
      if (d.date < from || d.date > end || d.spend_minor <= 0) continue;
      acc.dates.add(d.date);
      acc.spend += d.spend_minor;
      acc.value += d.value_minor;
    }
    byCurrency.set(cur, acc);
  }
  const [currency, top] =
    [...byCurrency.entries()].sort((a, b) => b[1].spend - a[1].spend)[0] ?? [];
  if (!currency || !top || top.spend <= 0 || margin === null) return null;
  const returned = { spend_minor: top.spend, value_minor: top.value };
  if (top.dates.size < SUGGEST.min_measured_days || !earnsMoreSpend(returned, margin)) return null;
  return {
    currency,
    measured_days: top.dates.size,
    ...returned,
    roas: top.value / top.spend,
    margin,
  };
}

/** Pure: the evidence as the proposal's first assumption. */
export function evidenceSentence(e: AccountEvidence): string {
  const fmt = (m: number) => format(money(m, e.currency));
  const even = breakEvenReturn(e.margin.low_bp)?.toFixed(2) ?? "-";
  return `Your Meta ads returned ${e.roas.toFixed(2)} on ad spend over the last ${SUGGEST.window_days} days (${fmt(e.spend_minor)} spent, ${fmt(e.value_minor)} in purchases Meta attributes, ${e.measured_days} days measured). Break-even is ${even} at a ${marginPoints(e.margin.low_bp)}% margin, so paid reach has paid back here, and I suggest running your newest post as an ad.`;
}

export type SuggestOutcome = { created: ProposalRow } | { skipped: string };

/** One unprompted ad suggestion for a business, through every gate proposeAdRun has — or why not. */
export async function suggestAdRun(
  profileId: string,
  opts: { now?: Date; limitLlm?: LimitLlm } = {},
): Promise<SuggestOutcome> {
  const now = opts.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return { skipped: "no such business" };

  const series = await loadCampaignSeries(
    profile.account_id,
    shiftDay(today, -(SUGGEST.window_days + 1)),
    shiftDay(today, -1),
  );
  const margin = (await loadAdMargins(profileId)).business;
  if (margin === null) return { skipped: NO_MARGIN_NO_SPEND };
  const evidence = metaAdsEvidence(series, today, margin);
  if (!evidence) {
    const from = raiseFrom(margin);
    return {
      skipped:
        from === null
          ? "no return on ads breaks even at your margin: I won't suggest new ad spend"
          : `your Meta ads haven't returned ${from.toFixed(2)} or more over ${SUGGEST.window_days} days, ${SUGGEST.min_measured_days} of them measured: I won't suggest new ad spend`,
    };
  }

  const since = new Date(now.getTime() - SUGGEST.gap_days * 86_400_000).toISOString();
  const [recent] = await db
    .select({ id: proposals.id })
    .from(proposals)
    .where(
      and(
        eq(proposals.profile_id, profileId),
        eq(proposals.module, ADS_MODULE),
        like(proposals.originating_finding, "ads:run:%"),
        gte(proposals.created_at, since),
      ),
    )
    .limit(1);
  if (recent) return { skipped: `an ad was proposed in the last ${SUGGEST.gap_days} days` };

  const items = await db
    .select()
    .from(contentItems)
    .where(
      and(
        eq(contentItems.profile_id, profileId),
        inArray(contentItems.kind, ["post", "video"]),
        inArray(contentItems.status, ["drafted", "queued"]),
      ),
    )
    .orderBy(desc(contentItems.created_at))
    .limit(SUGGEST.candidates);
  const item = items.find((i) => adReadiness(i).ok);
  if (!item)
    return { skipped: "no post or video is ready to run as an ad (with its image or clip)" };

  return proposeAdRun(profileId, {
    item_id: item.id,
    now,
    evidence: evidenceSentence(evidence),
    ...(opts.limitLlm ? { limitLlm: opts.limitLlm } : {}),
  });
}

/** The weekly sweep, beside runAdProposals: every business in care, one failure never stopping the rest. */
export async function runAdSuggestions(
  now: Date = new Date(),
  opts: { limitLlm?: LimitLlm } = {},
): Promise<{ created: number; failed: number }> {
  const inCare = await db
    .selectDistinct({ profile_id: modeDecisions.profile_id })
    .from(modeDecisions);
  let created = 0;
  let failed = 0;
  for (const { profile_id } of inCare) {
    try {
      if ("created" in (await suggestAdRun(profile_id, { now, ...opts }))) created++;
    } catch (error) {
      failed++;
      console.error(
        JSON.stringify({ event: "ad_suggestion_failed", profile_id, ...logSafeError(error) }),
      );
    }
  }
  return { created, failed };
}
