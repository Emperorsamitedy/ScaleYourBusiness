// Cash ahead: a thousand ways the next thirteen weeks could go.
//
// It adds no assumption to the Cash flow screen's own forecast (lib/cash/
// model.ts), which gives each week's sales as a range, the bills by date, the
// costs that rise with sales and the days a payment takes. Each run draws every
// week from that range, spreads it over the days as this business's own weeks
// have been spread, and pays the bills on their days. The chance of running
// short is the share of runs that go under the owner's line in a week.

import type { CashReady } from "../cash/model";
import type { FigureResult } from "./model";
import {
  addDays,
  density,
  mean,
  normal,
  pick,
  quantile,
  rng,
  seedOf,
  sorted,
  sum,
  weekdayOf,
} from "./maths";

export const CASH_FIGURE = {
  runs: 1000,
  /** Runs drawn as hairlines. */
  shown: 40,
  /** The edges of the bands, and the middle. */
  quantiles: [0.05, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.95],
  /** How alike a run's weeks are: a slow business is slow for more than a week. */
  carry: 0.5,
  /** A week's range is its middle half: this many spreads wide. */
  middle_half: 1.349,
  /** Under this, "short" is not the news. */
  worth_saying: 0.05,
} as const;

export interface CashFigure {
  currency: string;
  /** The first day drawn: today, at the balance the forecast starts from. */
  from: string;
  start_minor: number;
  line: { minor: number; kind: "buffer" | "zero" };
  /** One list per CASH_FIGURE.quantiles, a value a day. */
  bands: number[][];
  paths: number[][];
  /** The chance of being under the line on each day. */
  under: number[];
  /** Where the runs end: a smooth outline, its peak 1. */
  ends: { at: number[]; k: number[] };
  /** The week most likely to run short, and how likely. */
  worst: { week: string; share: number; day: number };
  /** The share of runs that never go under the line. */
  clear: number;
  runs: number;
  source: string;
}

/**
 * Pure: the week this figure says money could run short, for the headline of
 * the page it stands on; null when it says the money stays above the line. The
 * forecast looks at the end of each week, so it can miss a dip inside one.
 */
export function shortAhead(figures: readonly FigureResult[] | null): string | null {
  const f = figures?.find((x) => x.key === "cash");
  if (f?.status !== "ready" || f.key !== "cash") return null;
  return f.worst.share >= CASH_FIGURE.worth_saying ? f.worst.week : null;
}

/** Pure: the runs, from a forecast that is ready and the daily sales it read. */
export function cashFigure(
  f: CashReady,
  daily: ReadonlyMap<string, number>,
  seed = seedOf(`${f.today}|${f.start.amount_minor}|${f.currency}`),
): CashFigure {
  const N = CASH_FIGURE.runs;
  const days = f.weeks.length * 7;
  const { shares, noise } = shapeOf(daily, f.today);
  const due = new Array<number>(days).fill(0);
  for (const w of f.weeks) {
    for (const d of w.due) {
      const at = Math.min(
        days - 1,
        Math.max(0, Math.round((Date.parse(d.on) - Date.parse(f.today)) / 864e5)),
      );
      due[at]! += d.amount_minor;
    }
  }
  // The days before today whose money is still on its way, newest first.
  const past = Array.from({ length: f.payout.days.high + 1 }, (_, n) =>
    n === 0 ? 0 : (daily.get(addDays(f.today, -n)) ?? 0),
  );
  const usual = f.weeks.map((w) =>
    Array.from({ length: 7 }, (_, i) => shares[weekdayOf(addDays(w.start, i))]!),
  );
  const r = rng(seed);
  const runs: Float64Array[] = [];
  const { low, high } = f.payout.days;
  for (let n = 0; n < N; n++) {
    const same = normal(r);
    const lag = low + Math.floor(r() * (high - low + 1));
    const sold = new Float64Array(days);
    f.weeks.forEach((w, k) => {
      const mid = (w.sales.low + w.sales.high) / 2;
      const sd = (w.sales.high - w.sales.low) / CASH_FIGURE.middle_half;
      const z = Math.sqrt(CASH_FIGURE.carry) * same + Math.sqrt(1 - CASH_FIGURE.carry) * normal(r);
      const week = Math.max(0, mid + sd * z);
      const parts = Array.from({ length: 7 }, (_, i) =>
        Math.max(0, usual[k]![i]! * pick(noise, r)),
      );
      const all = sum(parts);
      for (let i = 0; i < 7; i++) sold[k * 7 + i] = all > 0 ? (week * parts[i]!) / all : week / 7;
    });
    const run = new Float64Array(days + 1);
    run[0] = f.start.amount_minor;
    for (let d = 0; d < days; d++) {
      const came = d - lag >= 0 ? sold[d - lag]! : past[lag - d]!;
      run[d + 1] = run[d]! + came - sold[d]! * f.variable.ratio - due[d]!;
    }
    runs.push(run);
  }

  const byDay = Array.from({ length: days + 1 }, (_, d) => sorted(runs.map((x) => x[d]!)));
  const bands = CASH_FIGURE.quantiles.map((q) => byDay.map((x) => Math.round(quantile(x, q))));
  const line = f.line.amount_minor;
  const under = byDay.map((x) => x.filter((v) => v < line).length / N);
  const weeks = f.weeks.map((w, k) => ({
    week: w.start,
    from: k * 7 + 1,
    share: runs.filter((x) => x.subarray(k * 7 + 1, k * 7 + 8).some((v) => v < line)).length / N,
  }));
  const low10 = bands[1]!;
  // The likeliest week to run short; with none, the one that comes closest to the line.
  const worst = weeks.reduce((a, b) =>
    b.share > a.share || (a.share === 0 && b.share === 0 && dip(low10, b.from) < dip(low10, a.from))
      ? b
      : a,
  );
  const last = byDay[days]!;
  const lo = Math.min(...bands[0]!);
  const hi = Math.max(...bands.at(-1)!);
  const at = Array.from({ length: 61 }, (_, i) => Math.round(lo + ((hi - lo) * i) / 60));
  return {
    currency: f.currency,
    from: f.today,
    start_minor: f.start.amount_minor,
    line: { minor: line, kind: f.line.kind },
    bands,
    paths: Array.from({ length: CASH_FIGURE.shown }, (_, i) =>
      Array.from(runs[Math.floor((i * N) / CASH_FIGURE.shown)]!, (v) => Math.round(v)),
    ),
    under,
    ends: {
      at,
      k: density(last, at, Math.max(1, (quantile(last, 0.75) - quantile(last, 0.25)) / 3)),
    },
    worst: { week: worst.week, share: worst.share, day: lowestAt(low10, worst.from) },
    clear: runs.filter((x) => x.every((v, d) => d === 0 || v >= line)).length / N,
    runs: N,
    source: f.series.source,
  };
}

const lowestAt = (xs: readonly number[], from: number): number => {
  let at = from;
  for (let d = from; d < Math.min(xs.length, from + 7); d++) if (xs[d]! < xs[at]!) at = d;
  return at;
};
const dip = (xs: readonly number[], from: number): number => xs[lowestAt(xs, from)]!;

/** How a week's sales are spread over Monday to Sunday, and how far single days stray from that. */
function shapeOf(
  daily: ReadonlyMap<string, number>,
  today: string,
): { shares: number[]; noise: number[] } {
  const by: number[][] = Array.from({ length: 7 }, () => []);
  const all: [number, number][] = [];
  for (let i = 1; i <= 182; i++) {
    const day = addDays(today, -i);
    const v = daily.get(day);
    if (v === undefined) continue;
    const wd = weekdayOf(day);
    by[wd]!.push(v);
    all.push([wd, v]);
  }
  const means = by.map(mean);
  const total = sum(means);
  if (!(total > 0)) return { shares: new Array<number>(7).fill(1 / 7), noise: [1] };
  return {
    shares: means.map((m) => m / total),
    noise: all.map(([wd, v]) => (means[wd]! > 0 ? Math.max(0, v) / means[wd]! : 1)),
  };
}
