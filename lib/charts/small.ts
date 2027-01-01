// The smaller charts beside the market chart — pure. Each exists only
// where there is a data story; with nothing to tell, the builder returns
// null and the screen draws nothing (no empty frame).
//
//   bookings   completed appointments against no-shows and late
//              cancellations, week by week, with the revenue those missed
//              slots were worth (the same no-show and late-cancellation
//              components the market chart adds up)
//   ads        each campaign's spend against the purchase value Meta
//              attributes to it, over the window; those returning less
//              than they cost are marked LOSING

import { listSep } from "../i18n/punctuation";
import { moneyText, num } from "../../components/sheet/num";
import { weekStart } from "../care/chart-view";
import type { AdCall, AdMargin } from "../ads/margin";
import { adCall, breakEvenReturn, earnedMinor } from "../ads/margin";
import { NO_VALUE } from "../i18n/range";
import type { MarketChartModel } from "./model";
import { shortDate } from "./model";
import type {
  BookingsInput,
  CampaignPlatform,
  CampaignWindow,
  PricedComponent,
  Window,
} from "./opportunity";
import {
  OPPORTUNITY,
  campaignPlatforms,
  daysInclusive,
  lateCancellations,
  noShows,
  rangeWhole,
} from "./opportunity";
import type { Words } from "./words";
import { englishChartWords } from "./words";

export interface BookingsWeek {
  /** The Monday. */
  start: string;
  days: number;
  completed: number;
  no_show: number;
  late: number | null;
  /** What that week's no-shows and late cancellations were worth; null without prices. */
  lost_low_minor: number | null;
  lost_high_minor: number | null;
}

export interface BookingsChartModel {
  source: string;
  currency: string | null;
  window: { from: string; to: string; days: number };
  late_separated: boolean;
  weeks: BookingsWeek[];
  /** The price arithmetic and what the band means; or why there is no band. */
  lost_note: string;
  totals: { completed: number; no_show: number; late: number | null };
  summary: string;
}

export function buildBookingsChart(
  b: BookingsInput | null,
  _market: MarketChartModel,
  w: Window,
  words: Words = englishChartWords(),
): BookingsChartModel | null {
  const { tr, locale } = words;
  if (b === null) return null;
  const days = b.days.filter((d) => d.date >= w.from && d.date <= w.to);
  if (days.length === 0) return null;
  const ns = noShows(b, w, words);
  const lc = lateCancellations(b, w, words);
  const priced = [ns, lc].filter((c): c is PricedComponent => c.status === "priced");
  const lostBy = new Map<string, { lo: number; hi: number }>();
  for (const c of priced) {
    for (const d of c.daily) {
      const k = weekStart(d.date);
      const acc = lostBy.get(k) ?? { lo: 0, hi: 0 };
      acc.lo += d.low_minor;
      acc.hi += d.high_minor;
      lostBy.set(k, acc);
    }
  }
  const weeks = new Map<string, BookingsWeek>();
  for (const d of days) {
    const k = weekStart(d.date);
    const wk = weeks.get(k) ?? {
      start: k,
      days: 0,
      completed: 0,
      no_show: 0,
      late: b.late_separated ? 0 : null,
      lost_low_minor: priced.length > 0 ? 0 : null,
      lost_high_minor: priced.length > 0 ? 0 : null,
    };
    wk.days += 1;
    wk.completed += d.completed;
    wk.no_show += d.no_show;
    if (wk.late !== null) wk.late += d.late ?? 0;
    weeks.set(k, wk);
  }
  for (const wk of weeks.values()) {
    const lost = lostBy.get(wk.start);
    if (lost && wk.lost_low_minor !== null) {
      wk.lost_low_minor = lost.lo;
      wk.lost_high_minor = lost.hi;
    }
  }
  const list = [...weeks.values()].sort((a, b2) => a.start.localeCompare(b2.start));
  const totals = {
    completed: list.reduce((n, x) => n + x.completed, 0),
    no_show: list.reduce((n, x) => n + x.no_show, 0),
    late: b.late_separated ? list.reduce((n, x) => n + (x.late ?? 0), 0) : null,
  };
  const lostTotal = priced.reduce(
    (acc, c) => ({ lo: acc.lo + c.total.low_minor, hi: acc.hi + c.total.high_minor }),
    { lo: 0, hi: 0 },
  );
  const lostNote =
    priced.length === 0
      ? ns.status === "absent"
        ? tr("small.noBandBecause", { reason: ns.reason })
        : tr("small.noBand")
      : priced.map((c) => tr("small.sentence", { text: c.formula })).join(" ");
  const worth = priced.length > 0 && b.currency !== null;
  const summaryKey =
    totals.late !== null
      ? worth
        ? "small.bookingsLateWorth"
        : "small.bookingsLate"
      : worth
        ? "small.bookingsWorth"
        : "small.bookings";
  const summary = tr(summaryKey, {
    source: b.source,
    from: shortDate(list[0]!.start, locale),
    to: shortDate(w.to, locale),
    completed: totals.completed,
    noShows: totals.no_show,
    late: totals.late ?? 0,
    range:
      worth && b.currency !== null
        ? rangeWhole(
            { low_minor: lostTotal.lo, high_minor: lostTotal.hi, currency: b.currency },
            locale,
          )
        : "",
  });
  return {
    source: b.source,
    currency: priced.length > 0 ? b.currency : null,
    window: { from: w.from, to: w.to, days: daysInclusive(w.from, w.to) },
    late_separated: b.late_separated,
    weeks: list,
    lost_note: lostNote,
    totals,
    summary,
  };
}

/** Measured days before an ad is judged by anything but a sure loss: the proposals' own line. */
export const ADS_JUDGED_DAYS = 14;

export interface AdRow extends CampaignWindow {
  /** The return it breaks even at; null when its margin or a cost of its sales isn't known, or no return pays. */
  even: number | null;
  /** What was kept of its sales less what it cost; null when not known, or when two margins disagree on which side it is. */
  earned_minor: number | null;
  call: AdCall | "early" | "unknown" | "uncounted";
}

export interface AdsChartModel {
  window: { from: string; to: string; days: number };
  campaigns: AdRow[];
  /** The ad platforms the campaigns come from, Meta first (the header and key follow them). */
  platforms: CampaignPlatform[];
  losing: number;
  /** The business's own margin, as the ads read it. */
  margin: AdMargin | null;
  /** All of them together, when every one is known and in one currency. */
  total: { earned_minor: number; currency: string } | null;
  summary: string;
}

/** Pure: one ad against its own break-even, by the proposals' rule. */
export function adRow(c: CampaignWindow): AdRow {
  const margin = c.margin ?? null;
  // Two margins on record: a loss is counted at the kinder one and a profit at
  // the careful one, so neither is ever said too big.
  const best = margin === null ? null : earnedMinor(c, margin.high_bp);
  // A cost of each sale isn't counted: a loss is at least that, and a profit can't be told.
  const careful =
    margin === null || margin.uncounted !== undefined ? null : earnedMinor(c, margin.low_bp);
  const call = adCall(c, margin);
  const uncounted = margin?.uncounted !== undefined && call !== "pause";
  return {
    ...c,
    // With a cost missing the true line is further on: none is drawn, except past an ad that loses anyway.
    even:
      margin === null || uncounted
        ? null
        : breakEvenReturn(call === "pause" ? margin.high_bp : margin.low_bp),
    earned_minor:
      best === null ? null : best < 0 ? best : careful !== null && careful >= 0 ? careful : null,
    call:
      call !== "pause" && (margin === null || uncounted)
        ? margin === null
          ? "unknown"
          : "uncounted"
        : c.measured_days < ADS_JUDGED_DAYS
          ? "early"
          : call,
  };
}

const CAMPAIGN_KEY: Readonly<Record<CampaignPlatform, string>> = {
  meta: "small.adsCampaign",
  google: "small.adsCampaignGoogle",
  tiktok: "small.adsCampaignTikTok",
};

export function buildAdsChart(
  campaigns: readonly CampaignWindow[],
  w: Window,
  words: Words = englishChartWords(),
  margin: AdMargin | null = null,
): AdsChartModel | null {
  const { tr, locale } = words;
  const spent = campaigns.filter((c) => c.spend_minor > 0).map(adRow);
  if (spent.length === 0) return null;
  const losing = spent.filter((c) => c.losing);
  const roas = (c: CampaignWindow) =>
    c.roas === null ? tr("small.noReturn") : tr("small.return", { roas: num(c.roas, 2, locale) });
  const platforms = campaignPlatforms(spent);
  const only = platforms.length === 1 ? platforms[0] : null;
  const metaGoogle =
    platforms.length === 2 && platforms.includes("meta") && platforms.includes("google");
  const even = margin === null ? OPPORTUNITY.losing_roas_below : breakEvenReturn(margin.high_bp);
  const summary = tr(
    even === null
      ? "small.adsNever"
      : only === "meta"
        ? "small.ads"
        : metaGoogle
          ? "small.adsPlatforms"
          : "small.adsPlatformsEach",
    {
      from: shortDate(w.from, locale),
      to: shortDate(w.to, locale),
      campaigns: spent
        .map((c) =>
          tr(`${CAMPAIGN_KEY[c.platform ?? "meta"]}${c.losing ? "Losing" : ""}`, {
            campaign: c.campaign_name,
            spent: moneyText(c.spend_minor, c.currency, locale),
            value: moneyText(c.value_minor, c.currency, locale),
            roas: roas(c),
          }),
        )
        .join(listSep(locale)),
      even: even === null ? NO_VALUE : num(even, margin === null ? 1 : 2, locale),
    },
  );
  const currency = spent[0]!.currency;
  const whole = spent.every((c) => c.earned_minor !== null && c.currency === currency);
  return {
    window: { from: w.from, to: w.to, days: daysInclusive(w.from, w.to) },
    campaigns: spent,
    platforms,
    losing: losing.length,
    margin,
    total: whole
      ? { earned_minor: spent.reduce((n, c) => n + c.earned_minor!, 0), currency }
      : null,
    summary,
  };
}
