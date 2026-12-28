// When it runs out: one product's stock so far, and the many ways its next
// weeks could go.
//
// The Stock screen (lib/stock/cover.ts) already works out the item's rate of
// sale as a range, any busy stretch ahead, the days it could run out and the
// supplier's delivery time. This adds no assumption to it: the days in red and
// the last day to order are that screen's own. Each run takes one rate from
// that range and spreads it over the days as this item's own days have been
// spread; the runs show how the stock gets there.

import type { StockItem } from "../stock/assess";
import type { CoverAssessment } from "../stock/cover";
import {
  addDays,
  daysApart,
  mean,
  normal,
  pick,
  quantile,
  rng,
  seedOf,
  sorted,
  weekdayOf,
} from "./maths";

export const STOCK_FIGURE = {
  runs: 600,
  /** Runs drawn as hairlines. */
  shown: 24,
  /** The edges of the bands, and the middle. */
  quantiles: [0.05, 0.2, 0.38, 0.5, 0.62, 0.8, 0.95],
  /** Whole weeks the weekday pattern and the spread are read over. */
  shape_weeks: 26,
  /** Days drawn ahead: no fewer, and no more. Stock lasting past the most is "no hurry". */
  min_ahead: 14,
  max_ahead: 90,
  /** A last day to order nearer than this is never "no hurry", however long the stock lasts. */
  order_soon: 28,
  /** Days drawn for such an item, with a delivery of months: at most this many. */
  max_ahead_slow: 200,
  /** Days of history drawn: at most this many, and no more than the days ahead (or two weeks). */
  past: 42,
  min_past: 14,
  /** Two counts more than a day apart are joined when the sales between explain them this closely. */
  explained: 0.1,
} as const;

/**
 *   by      order by a day still ahead
 *   today   today is the last day
 *   late    even the slow end runs out before a delivery could arrive
 *   easy    lasts past everything drawn, and the last day to order is weeks off
 *   no_lead no delivery time on file, so there is no day to order by
 */
export type StockCase = "by" | "today" | "late" | "easy" | "no_lead";

export interface StockFigure {
  item: string;
  ref: string;
  case: StockCase;
  today: string;
  /** The day of the count the runs start from, and the count. */
  from: string;
  on_hand: number;
  /** Counts and, where the sales explain them, the days between: each list is one joined line. */
  past: { day: string; units: number }[][];
  /** The last day drawn, in days from `from`. */
  ahead: number;
  /** One list per STOCK_FIGURE.quantiles, a value a day from `from`. */
  bands: number[][];
  paths: number[][];
  /** The first and last day it could run out, as the Stock screen has them; null past the drawing. */
  out: { first: string; last: string | null } | null;
  /** Whole months it lasts at least, when there is no hurry. */
  months: number;
  lead: { days: number; supplier: string | null; order_by: string; arrives: string } | null;
  /** Units a day: the middle of the range. */
  per_day: number;
  source: string;
}

export interface StockInputs {
  item: Pick<StockItem, "name" | "ref" | "as_of" | "on_hand" | "sales">;
  cover: CoverAssessment;
  today: string;
  source: string;
  /** Every count of this item on record, any order. */
  counts: readonly { day: string; units: number }[];
}

/** Pure: how an item's sales fall over Monday to Sunday (mean 1), and how far single days stray. */
export function shapeOf(
  daily: ReadonlyMap<string, number>,
  today: string,
  covered: number,
): { week: number[]; noise: number[] } {
  const by: number[][] = Array.from({ length: 7 }, () => []);
  const weeks = Math.min(STOCK_FIGURE.shape_weeks, Math.floor(covered / 7));
  for (let k = 0; k < weeks; k++) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, -(k * 7 + i + 1)));
    const level = mean(days.map((d) => daily.get(d) ?? 0));
    if (level <= 0) continue;
    for (const d of days) by[weekdayOf(d)]!.push((daily.get(d) ?? 0) / level);
  }
  const means = by.map(mean);
  const all = mean(means);
  if (!(all > 0)) return { week: new Array<number>(7).fill(1), noise: [] };
  const noise = by.flatMap((xs, i) => (means[i]! > 0 ? xs.map((x) => x / means[i]!) : []));
  return { week: means.map((m) => m / all), noise };
}

/** Pure: the counts as lines. A gap the sales don't explain (a delivery on an unknown day) is left open. */
export function pastOf(
  counts: readonly { day: string; units: number }[],
  sales: StockItem["sales"],
  from: string,
  back: number = STOCK_FIGURE.past,
): { day: string; units: number }[][] {
  const seen = [...new Map(counts.map((c) => [c.day, c])).values()]
    .filter((c) => c.day <= from && daysApart(c.day, from) <= back)
    .sort((a, b) => (a.day < b.day ? -1 : 1));
  const out: { day: string; units: number }[][] = [];
  for (const c of seen) {
    const line = out.at(-1);
    const last = line?.at(-1);
    if (!line || !last) {
      out.push([c]);
      continue;
    }
    const gap = daysApart(last.day, c.day);
    if (gap === 1) {
      line.push(c);
      continue;
    }
    if (sales.kind === "series") {
      const between: { day: string; units: number }[] = [];
      let left = last.units;
      for (let i = 1; i < gap; i++) {
        const day = addDays(last.day, i);
        left -= sales.daily.get(day) ?? 0;
        between.push({ day, units: left });
      }
      left -= sales.daily.get(c.day) ?? 0;
      const near = Math.max(2, STOCK_FIGURE.explained * Math.max(last.units, c.units));
      // The count's own day may or may not hold its sales yet; either reading is an explanation.
      const off = Math.min(
        Math.abs(left - c.units),
        Math.abs(left + (sales.daily.get(c.day) ?? 0) - c.units),
      );
      if (off <= near && between.every((b) => b.units >= 0)) {
        line.push(...between, c);
        continue;
      }
    }
    out.push([c]);
  }
  return out;
}

/** Pure: the figure for one item the Stock screen has judged; null when it has no rate or nothing on hand. */
export function stockFigure(x: StockInputs): StockFigure | null {
  const { item, cover, today } = x;
  if (cover.status !== "ready" || !cover.rate || !cover.cover || !cover.runs_out) return null;
  if (item.on_hand <= 0) return null;
  const { rate, boost, lead } = cover;
  const S = STOCK_FIGURE;
  const elapsed = Math.max(0, daysApart(item.as_of, today));
  const { low, high } = cover.cover;
  const stated = lead.basis === "stated";
  const slack = low - lead.days;
  const easy = low > S.max_ahead && (!stated || slack >= S.order_soon);
  const which: StockCase = easy
    ? "easy"
    : !stated
      ? "no_lead"
      : cover.warning?.level === "before_restock"
        ? "late"
        : slack < 1
          ? "today"
          : "by";

  const wants = Math.max(
    S.min_ahead,
    (high ?? low * 1.5) * 1.15 + 2,
    stated ? Math.max(0, slack) + lead.days + 3 : 0,
  );
  const ahead =
    elapsed +
    Math.ceil(Math.min(!easy && low > S.max_ahead ? S.max_ahead_slow : S.max_ahead, wants));

  const series = item.sales.kind === "series" ? item.sales : null;
  const { week, noise } = series
    ? shapeOf(series.daily, today, series.covered_days)
    : { week: new Array<number>(7).fill(1), noise: [] };
  const r = rng(seedOf(`${item.ref}|${item.as_of}|${item.on_hand}`));
  const m = boost?.multiple ?? { low: 1, mid: 1, high: 1 };
  const boosted = (d: number) =>
    boost !== null && d >= boost.from_day + elapsed && d < boost.to_day + elapsed;
  const runs: number[][] = [];
  for (let n = 0; n < S.runs; n++) {
    // One standard deviation up is the screen's fast end, one down its slow end.
    const z = normal(r);
    const pace = Math.max(
      0,
      rate.per_day + z * (z > 0 ? rate.high - rate.per_day : rate.per_day - rate.low),
    );
    const times = Math.max(1, m.mid + z * (z > 0 ? m.high - m.mid : m.mid - m.low));
    const run = [item.on_hand];
    let left = item.on_hand;
    for (let d = 0; d < ahead; d++) {
      const due = pace * week[weekdayOf(addDays(item.as_of, d))]! * (boosted(d) ? times : 1);
      // No daily sales to draw from (a stock file): counts stray by about their own square root.
      const sold =
        noise.length > 0 ? due * pick(noise, r) : Math.max(0, due + Math.sqrt(due) * normal(r));
      left = Math.max(0, left - sold);
      run.push(left);
    }
    runs.push(run);
  }
  const byDay = Array.from({ length: ahead + 1 }, (_, d) => sorted(runs.map((p) => p[d]!)));
  const tidy = (v: number) => Math.round(v * 10) / 10;
  const lastDay = addDays(item.as_of, ahead);
  const { earliest, latest } = cover.runs_out;
  return {
    item: item.name,
    ref: item.ref,
    case: which,
    today,
    from: item.as_of,
    on_hand: item.on_hand,
    past: pastOf(
      x.counts.some((c) => c.day === item.as_of)
        ? x.counts
        : [...x.counts, { day: item.as_of, units: item.on_hand }],
      item.sales,
      item.as_of,
      Math.min(S.past, Math.max(S.min_past, ahead)),
    ),
    ahead,
    bands: S.quantiles.map((q) => byDay.map((v) => tidy(quantile(v, q)))),
    paths: Array.from({ length: S.shown }, (_, i) =>
      runs[Math.floor((i * S.runs) / S.shown)]!.map(tidy),
    ),
    out:
      easy || earliest > lastDay
        ? null
        : { first: earliest, last: latest === null || latest > lastDay ? null : latest },
    months: Math.floor(low / 30),
    lead:
      stated && !easy
        ? {
            days: lead.days,
            supplier: lead.supplier?.name ?? null,
            order_by: addDays(today, Math.max(0, Math.floor(slack))),
            arrives: addDays(today, Math.max(0, Math.floor(slack)) + Math.ceil(lead.days)),
          }
        : null,
    per_day: rate.per_day,
    source: x.source,
  };
}

/** Pure: which item to show. The one asked for, else the one that must be ordered soonest. */
export function pickItem<
  T extends { name: string; item: Pick<StockItem, "ref" | "on_hand">; cover: CoverAssessment },
>(rows: readonly T[], warned: readonly T[], subject?: string | null): T | null {
  const wanted = subject?.trim().toLowerCase();
  const usable = (t: T) => t.cover.status === "ready" && t.item.on_hand > 0;
  if (wanted) {
    const hit =
      rows.find((t) => t.item.ref.toLowerCase() === wanted) ??
      rows.find((t) => t.name.toLowerCase() === wanted);
    if (hit) return hit;
  }
  const slack = (t: T) => (t.cover.cover?.low ?? Infinity) - t.cover.lead.days;
  return warned.find(usable) ?? rows.filter(usable).sort((a, b) => slack(a) - slack(b))[0] ?? null;
}
