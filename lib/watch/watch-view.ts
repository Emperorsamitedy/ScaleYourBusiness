// The watching screen's arithmetic (the owner's Watching design,
// 2026-10-17) — pure, no database, so the screen's every figure is
// pinned by a test. The loader beside it (./signals) reads; this decides.
//
//   watch days   which day of the watch today is, out of how many — the
//                same count the menu prints ("day 19 / 28")
//   a signal     one business-wide daily series the anomaly layer judges
//                (lib/anomaly/detect): its days read since the watch
//                began, its first watch week against its last seven
//                days, and its status, read from the same rules —
//                    DRIFTING     an open anomaly (a notice)
//                    INTERRUPTED  an open anomaly past an interrupt rule
//                    THIN         too little history for a usual range
//                    STEADY       otherwise

import { MIN_BASELINE_DAYS, computeBaseline, shiftDay } from "../anomaly/baseline";

const DAY_MS = 86_400_000;

/** A Postgres timestamp ("2026-10-27 00:00:00+00") or ISO string, as epoch ms. */
export function parseInstant(at: string): number {
  return Date.parse(at.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
}

export interface WatchDays {
  /** Today's calendar day of the watch, 1-based and capped at `of`. */
  day: number;
  of: number;
  /** YYYY-MM-DD — day 1. */
  start: string;
  /** YYYY-MM-DD — the review date, when the watch ends. */
  end: string;
  days_remaining: number;
}

/** The watch's day count from the latest decision; null when no watch runs. */
export function watchDays(
  decision: { mode: string; watch_weeks: number | null; review_at: string } | null,
  now: Date,
): WatchDays | null {
  if (!decision || decision.mode !== "watching" || !decision.watch_weeks) return null;
  const of = decision.watch_weeks * 7;
  const reviewMs = parseInstant(decision.review_at);
  if (Number.isNaN(reviewMs)) return null;
  // Calendar days, so a log entry's day and today's day are counted alike:
  // day `of` is the review date itself, day 1 the `of - 1` days before it.
  const end = new Date(reviewMs).toISOString().slice(0, 10);
  const start = shiftDay(end, -(of - 1));
  const today = now.toISOString().slice(0, 10);
  const elapsed = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS,
  );
  return {
    day: Math.min(of, Math.max(1, elapsed + 1)),
    of,
    start,
    end,
    days_remaining: Math.max(0, Math.ceil((reviewMs - now.getTime()) / DAY_MS)),
  };
}

/** The series the watch reads — business-wide only, as the anomaly layer reads them. */
export const WATCHED_METRICS = [
  "revenue.daily",
  "orders.daily",
  "sessions.daily",
  "ad_spend.daily",
  "ad_purchases.daily",
  // Bookings (specs/bookings.md §4): watched like orders and revenue.
  "appointments_completed.daily",
  "booking_revenue.daily",
] as const;
export type WatchedMetric = (typeof WATCHED_METRICS)[number];

export const SIGNAL_NOUN: Readonly<Record<WatchedMetric, string>> = {
  "revenue.daily": "Revenue",
  "orders.daily": "Orders",
  "sessions.daily": "Website visits",
  "ad_spend.daily": "Ad spend",
  "ad_purchases.daily": "Ad purchases",
  "appointments_completed.daily": "Completed appointments",
  "booking_revenue.daily": "Booking revenue",
};

export type SignalStatus = "steady" | "drifting" | "interrupted" | "thin";

export interface WatchSignal {
  key: string;
  metric_key: WatchedMetric;
  noun: string;
  /** ISO 4217 for money series; null for counts. */
  currency: string | null;
  /** The connector's own name ("Stripe"). */
  read_from: string;
  /** Days on record since the watch began. */
  readings: number;
  /** Mean per day over the watch's first seven days; null until a second week exists. */
  first_week: number | null;
  /** Mean per day over the last seven days on record. */
  last_week: number | null;
  status: SignalStatus;
  /** For an open anomaly: which way, and since when. */
  direction: "drop" | "spike" | null;
  since: string | null;
  /** Every day since the watch began, oldest first; money stays integer minor units. */
  series?: SeriesPoint[];
}

/** One day of a signal; `value` is null where no reading is on record. */
export interface SeriesPoint {
  date: string;
  value: number | null;
}

/** The most days a signal's series carries to the screen. */
export const SERIES_MAX_DAYS = 42;

/**
 * Pure: a signal's days from the watch's first day to its last reading, in
 * date order, a missing day as null so the axis stays true to time. Only
 * the last `max` days are kept.
 */
export function watchSeries(
  values: ReadonlyMap<string, number>,
  watchStart: string,
  max = SERIES_MAX_DAYS,
): SeriesPoint[] {
  let end: string | null = null;
  for (const d of values.keys()) if (end === null || d > end) end = d;
  if (end === null || end < watchStart) return [];
  const capped = shiftDay(end, -(max - 1));
  const out: SeriesPoint[] = [];
  for (let d = capped > watchStart ? capped : watchStart; d <= end; d = shiftDay(d, 1)) {
    out.push({ date: d, value: values.get(d) ?? null });
  }
  return out;
}

export interface OpenAnomaly {
  severity: "notice" | "interrupt";
  direction: "drop" | "spike";
  first_date: string;
}

function meanBetween(values: ReadonlyMap<string, number>, from: string, to: string): number | null {
  let sum = 0;
  let n = 0;
  for (let d = from; d <= to; d = shiftDay(d, 1)) {
    const v = values.get(d);
    if (v !== undefined) {
      sum += v;
      n += 1;
    }
  }
  return n > 0 ? sum / n : null;
}

/** Pure: one series' row in "What I'm watching". */
export function summariseSeries(args: {
  values: ReadonlyMap<string, number>;
  watchStart: string;
  open: OpenAnomaly | null;
}): Pick<
  WatchSignal,
  "readings" | "first_week" | "last_week" | "status" | "direction" | "since"
> & { series: SeriesPoint[] } {
  const { values, watchStart, open } = args;
  const dates = [...values.keys()].sort();
  const end = dates.at(-1) ?? null;
  const readings = dates.filter((d) => d >= watchStart).length;
  const lastWeek = end ? meanBetween(values, shiftDay(end, -6), end) : null;
  // A first week only means something once the last seven days are a different seven.
  const firstWeek =
    end && end >= shiftDay(watchStart, 13)
      ? meanBetween(values, watchStart, shiftDay(watchStart, 6))
      : null;

  let status: SignalStatus;
  if (open) status = open.severity === "interrupt" ? "interrupted" : "drifting";
  else if (end === null || computeBaseline(values, end) === null) status = "thin";
  else status = "steady";

  return {
    readings,
    first_week: firstWeek,
    last_week: lastWeek,
    status,
    direction: open?.direction ?? null,
    since: open?.first_date ?? null,
    series: watchSeries(values, watchStart),
  };
}

/** The tinted run of an open anomaly: [index of `since`, last index]; null when it isn't in the series. */
export function anomalySpan(
  series: readonly SeriesPoint[],
  since: string | null,
): [number, number] | null {
  if (since === null) return null;
  const from = series.findIndex((p) => p.date >= since);
  return from < 0 ? null : [from, series.length - 1];
}

export const THIN_RULE = `fewer than ${MIN_BASELINE_DAYS} of the last 28 days on record`;

/** "6 steady · 2 drifting · 1 thin" — only the counts that exist. */
export function statusTally(signals: readonly Pick<WatchSignal, "status">[]): string {
  const order: SignalStatus[] = ["steady", "drifting", "interrupted", "thin"];
  return order
    .map((s) => [s, signals.filter((x) => x.status === s).length] as const)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${s}`)
    .join(" · ");
}

/** P5-02: the watch-log kind of a stock-out warning (lib/stock/warnings writes it). */
export const STOCK_WARNING_KIND = "stock_warning";

/** Idea 45: the watch-log kind of a review worth knowing (lib/reviews/alert writes it). */
export const REVIEW_ALERT_KIND = "review_alert";

/** Watch-log kinds that are something noticed, rather than routine work. */
export const NOTED_KINDS: ReadonlySet<string> = new Set([
  "anomaly_detected",
  "watch_interrupted",
  "anomaly_cleared",
  "hours_findings",
  "goal_alert",
  "competitor_change", // feature 35: a competitor's price, offer or rating moved
  STOCK_WARNING_KIND, // P5-02: an item's cover falls below its supplier's delivery time
  "cash_warning", // P5-08: the cash forecast's first tight week, or its clearing
  REVIEW_ALERT_KIND, // idea 45: a review of 3 stars or fewer, or flagged words with no stars
  "season_warning", // W-6: a busy or quiet stretch of last year starts two to three weeks out
]);

/** The watch day a log entry fell on; null when it predates the watch. */
export function dayOfWatch(at: string, start: string, of: number): number | null {
  const ms = parseInstant(at);
  if (Number.isNaN(ms)) return null;
  const day = new Date(ms).toISOString().slice(0, 10);
  const n = Math.round(
    (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS,
  );
  if (Number.isNaN(n) || n < 0) return null;
  return Math.min(of, n + 1);
}

/**
 * I-45b (decided 2026-11-03, owner: "Yes, show them"): the noticed lines the
 * Watching screen lists, newest first. While a watch runs, those that fell
 * on one of its days. With no watch running (instant mode, or no decision
 * yet), every noticed line in the log, review alerts among them, each dated
 * by its own day rather than numbered by a watch that isn't there.
 */
export function notedLines<E extends { at: string; kind: string }>(
  log: readonly E[],
  w: Pick<WatchDays, "start" | "of"> | null,
  limit = 6,
): E[] {
  return log
    .filter(
      (e) => NOTED_KINDS.has(e.kind) && (w === null || dayOfWatch(e.at, w.start, w.of) !== null),
    )
    .slice(0, limit);
}
