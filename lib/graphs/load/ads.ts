// Reads what every ad platform measured per campaign per day, and the margin
// the ad proposals judge ads by (lib/ads/break-even). Read-only.

import { loadAdMargins } from "../../ads/break-even";
import {
  PLATFORM_WORDS,
  loadCampaignSeries,
  platformOfSeries,
  type AdPlatform,
} from "../../ads/proposals";
import { ADS_FIGURE, type AdDay, adsFigure } from "../ads";
import { addDays } from "../maths";
import type { Loader } from "../model";

/** Question 5.3a: what is left of a hundred after paying for what was sold. */
const MARGIN_ASK = "/intake?ask=5.3a";
/** Question 5.2: what each sale costs besides the product. */
const COSTS_ASK = "/intake?ask=5.2";
/** Ads count as running with a day of spend this recent: past it the sum itself says they are off. */
const RUNNING_DAYS = 14;

export const loadAds: Loader<"ads"> = async ({ account_id, profile_id, today }) => {
  const [all, margins] = await Promise.all([
    loadCampaignSeries(account_id, addDays(today, -ADS_FIGURE.look_back_days), addDays(today, -1)),
    loadAdMargins(profile_id),
  ]);
  // One currency, the one most days of ads were paid in (rule 1).
  const days = new Map<string, number>();
  for (const c of all) days.set(c.currency, (days.get(c.currency) ?? 0) + c.days.length);
  const [currency] = [...days].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (currency === undefined) return { status: "none" };
  const paid = all.filter((c) => c.currency === currency && c.days.length > 0);
  // One platform: two can both claim the same sale, so what they say is never
  // added up. The one the most is spent on, of those still running.
  const spent = new Map<AdPlatform, { recent: number; all: number }>();
  for (const c of paid) {
    const at = spent.get(platformOfSeries(c)) ?? { recent: 0, all: 0 };
    for (const d of c.days) {
      at.all += d.spend_minor;
      if (d.date >= addDays(today, -RUNNING_DAYS)) at.recent += d.spend_minor;
    }
    spent.set(platformOfSeries(c), at);
  }
  const [platform] = [...spent].sort(
    ([, a], [, b]) => Number(b.recent > 0) - Number(a.recent > 0) || b.all - a.all,
  )[0]!;
  const series = paid.filter((c) => platformOfSeries(c) === platform);

  const margin = margins.business;
  if (margin === null) return { status: "not_yet", reason: "margin", href: MARGIN_ASK };
  if (margin.low_bp <= 0) return { status: "not_yet", reason: "noMargin", href: MARGIN_ASK };

  // Short of a cost of each sale, a best spend would come out too high.
  if (margin.uncounted !== undefined) {
    return { status: "not_yet", reason: "saleCosts", href: COSTS_ASK };
  }

  const byDate = new Map<string, AdDay>();
  for (const d of series.flatMap((c) => c.days)) {
    const day = byDate.get(d.date) ?? { date: d.date, spend_minor: 0, value_minor: 0 };
    day.spend_minor += d.spend_minor;
    day.value_minor += d.value_minor;
    byDate.set(d.date, day);
  }
  const f = adsFigure([...byDate.values()], {
    currency,
    // With two margins on record, the careful one: a best spend is never said too high.
    margin_bp: margin.low_bp,
    today,
    platforms: [PLATFORM_WORDS[platform].name],
  });
  return "reason" in f ? { status: "not_yet", ...f } : { status: "ready", ...f };
};
