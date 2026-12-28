// Sales, taken apart: a day's sales are growth, the weekly rhythm and what is
// left, and the three add up to the day exactly.
//
// growth    a smooth line through the days with the weekday taken out: local
//           straight lines weighted by nearness (loess), where a day far from
//           the line counts for little or nothing, so one odd day can't bend it
// rhythm    how far each weekday's middle day (its median) sits from that line,
//           as a share of it, so the rhythm grows when the business grows
// surprises what is left. The usual band is the one alerts use (MAD_K times
//           the usual surprise), so a day ringed here is a day outside it
//
// The growth in the headline is the line's last point against its first, with
// the margin those two points carry. Inside the margin nothing grew or fell.

import { MAD_K, MAD_TO_SIGMA } from "../anomaly/baseline";
import { addDays, daysApart, mean, median, sum, weekdayOf } from "./maths";

export const PARTS_FIGURE = {
  /** The most days read: half a year. */
  window_days: 182,
  /** Full weeks needed to take a week's rhythm out at all… */
  min_weeks: 8,
  /** …and to say anything about growth. */
  growth_weeks: 12,
  /** A week counts with this many of its days measured. */
  week_days: 4,
  /** Sales on at least this share of the days, or there is no level to follow. */
  selling_share: 0.5,
  /** The last measured day may be this old. */
  fresh_days: 14,
  /** Days each point of the line leans on: a share of all, and never fewer than this. */
  span_share: 0.4,
  span_days: 42,
  /** A surprise is never measured finer than this share of the line. */
  least_noise: 0.01,
  /** What the line and the seven weekdays use up of the days they are fitted to. */
  fitted: 13,
  /** A margin wider than this and "held steady" would be saying too much. */
  steady_within: 0.15,
} as const;

export type PartsVerdict = "grew" | "fell" | "steady" | "unclear" | "early";

export interface PartsFigure {
  source: string;
  /** Set when the source is an import whose name is ours to translate. */
  source_key?: "bookings";
  currency: string;
  from: string;
  /** One entry a day from `from`; null where the day was not measured. */
  sales: (number | null)[];
  growth: number[];
  /** The growth line's margin on each day, either side. */
  margin: number[];
  /** By day, like the rest: growth × the weekday's share. */
  rhythm: (number | null)[];
  surprise: (number | null)[];
  /** The usual band on each day, either side of nothing. */
  band: number[];
  /** Days outside the band: their places in the lists. */
  odd: number[];
  days: number;
  verdict: PartsVerdict;
  /** Last point against first, and where it lies 19 times in 20; null when too early to say. */
  change: { share: number; low: number; high: number } | null;
}

export type PartsResult =
  | { status: "ready"; figure: Omit<PartsFigure, "source" | "source_key" | "currency"> }
  | { status: "not_yet"; reason: "weeks" | "sparse" | "stale"; have?: number; need?: number };

/** Pure: a business's daily sales (integer minor units), up to yesterday, taken apart. */
export function partsFigure(daily: ReadonlyMap<string, number>, today: string): PartsResult {
  const P = PARTS_FIGURE;
  const known = [...daily.keys()].filter((d) => d < today).sort();
  const last = known.at(-1);
  if (last === undefined) return { status: "not_yet", reason: "weeks", have: 0, need: P.min_weeks };
  if (daysApart(last, today) > P.fresh_days) return { status: "not_yet", reason: "stale" };
  const floor = addDays(last, -(P.window_days - 1));
  // Days before the first sale are days before the business sold, not bad days.
  const from = known.find((d) => d >= floor && daily.get(d)! > 0);
  if (from === undefined) return { status: "not_yet", reason: "weeks", have: 0, need: P.min_weeks };
  const n = daysApart(from, last) + 1;
  const sales = Array.from({ length: n }, (_, i) => daily.get(addDays(from, i)) ?? null);
  let weeks = 0;
  for (let end = n; end >= 7; end -= 7)
    if (sales.slice(end - 7, end).filter((v) => v !== null).length >= P.week_days) weeks++;
  if (weeks < P.min_weeks)
    return { status: "not_yet", reason: "weeks", have: weeks, need: P.min_weeks };
  const measured = sales.filter((v): v is number => v !== null);
  const selling = measured.filter((v) => v > 0).length;
  const enough = Math.ceil(measured.length * P.selling_share);
  if (selling < enough) return { status: "not_yet", reason: "sparse", have: selling, need: enough };

  const wd = Array.from({ length: n }, (_, i) => weekdayOf(addDays(from, i)));
  const level = median(measured.filter((v) => v > 0));
  const least = level * 0.02;
  let factor: (number | null)[] = Array.from({ length: 7 }, (_, d) =>
    sales.some((v, i) => v !== null && wd[i] === d) ? 1 : null,
  );
  let fit = smooth([], n);
  for (let round = 0; round < 5; round++) {
    const pts: [number, number][] = [];
    sales.forEach((v, i) => {
      const f = factor[wd[i]!] ?? 0;
      // A day the business is shut says nothing about the level.
      if (v !== null && f > 0.05) pts.push([i, v / f]);
    });
    fit = smooth(pts, n);
    if (round === 4) break;
    const by = factor.map((f, d) =>
      f === null
        ? null
        : Math.max(
            0,
            median(
              sales.flatMap((v, i) =>
                v === null || wd[i] !== d ? [] : [v / Math.max(least, fit.line[i]!)],
              ),
            ),
          ),
    );
    const m = mean(by.filter((f): f is number => f !== null));
    if (!(m > 0)) break;
    // Kept to an average of one, so the line is the average day's sales.
    factor = by.map((f) => (f === null ? null : f / m));
  }

  const growth = fit.line.map((v) => Math.max(0, Math.round(v)));
  const rhythm = sales.map((v, i) =>
    v === null ? null : Math.round(growth[i]! * (factor[wd[i]!]! - 1)) || 0,
  );
  const surprise = sales.map((v, i) => (v === null ? null : v - growth[i]! - rhythm[i]!));
  const rel = surprise.map((v, i) =>
    v === null || factor[wd[i]!]! <= 0.05 ? null : v / Math.max(least, growth[i]!),
  );
  const open = rel.filter((v): v is number => v !== null);
  // The line and the weekdays were fitted to these days, so what is left is a little too small.
  const fitted = open.length / Math.max(1, open.length - PARTS_FIGURE.fitted);
  const spread = Math.max(
    P.least_noise,
    fitted * MAD_TO_SIGMA * median(open.map((v) => Math.abs(v - median(open)))),
  );
  const band = growth.map((g) => Math.round(MAD_K * spread * Math.max(least, g)));
  const odd = surprise.flatMap((v, i) => (v !== null && Math.abs(v) > band[i]! ? [i] : []));

  // The margin: how far the line itself could be out, days alike to their
  // neighbours counting for less than days that are not.
  const near: [number, number][] = [];
  rel.forEach((v, i) => {
    const w = rel[i + 1];
    if (v !== null && w !== undefined && w !== null) near.push([clip(v, spread), clip(w, spread)]);
  });
  const own = sum(near.map(([a]) => a * a));
  const alike = own > 0 ? Math.min(0.8, Math.max(0, sum(near.map(([a, b]) => a * b)) / own)) : 0;
  // Wide swings the middle day doesn't show still move the line.
  const swing = Math.max(spread, fitted * Math.sqrt(mean(open.map((v) => clip(v, spread) ** 2))));
  const out = swing * Math.sqrt((1 + alike) / (1 - alike));
  const share = fit.weight.map((w) => 1.96 * out * w);
  const margin = growth.map((g, i) => Math.round(share[i]! * g));

  let change: PartsFigure["change"] = null;
  let verdict: PartsVerdict = "early";
  if (weeks >= P.growth_weeks && growth[0]! > 0) {
    const ratio = growth[n - 1]! / growth[0]!;
    // Two points of one line, too far apart to lean on the same days.
    const give = Math.hypot(share[0]!, share[n - 1]!);
    change = {
      share: ratio - 1,
      low: ratio * Math.exp(-give) - 1,
      high: ratio * Math.exp(give) - 1,
    };
    const whole = Math.round(change.share * 100) !== 0;
    if (change.low > 0 && whole) verdict = "grew";
    else if (change.high < 0 && whole) verdict = "fell";
    else verdict = give <= P.steady_within ? "steady" : "unclear";
  }
  return {
    status: "ready",
    figure: {
      from,
      sales,
      growth,
      margin,
      rhythm,
      surprise,
      band,
      odd,
      days: measured.length,
      verdict,
      change,
    },
  };
}

const clip = (v: number, s: number) => Math.min(3 * s, Math.max(-3 * s, v));

/**
 * The line on days 0..n-1 through the points (day, value): at each day a
 * straight line through the nearest points, near ones counting most, and three
 * passes in which points far from the line lose their say. `weight` is each
 * day's √Σl², how much of one day's noise is left in the line there.
 */
export function smooth(
  pts: readonly (readonly [number, number])[],
  n: number,
): { line: number[]; weight: number[] } {
  const line = new Array<number>(n).fill(0);
  const weight = new Array<number>(n).fill(1);
  if (pts.length === 0) return { line, weight };
  const q = Math.min(
    pts.length,
    Math.max(PARTS_FIGURE.span_days, Math.round(pts.length * PARTS_FIGURE.span_share)),
  );
  // The q nearest points of each day stand side by side: where they begin.
  const near: number[] = [];
  for (let d = 0, a = 0; d < n; d++) {
    while (a + q < pts.length && pts[a + q]![0] - d < d - pts[a]![0]) a++;
    near.push(a);
  }
  let say = pts.map(() => 1);
  for (let pass = 0; pass < 4; pass++) {
    for (let d = 0; d < n; d++) {
      const mine = pts.slice(near[d]!, near[d]! + q);
      const reach = Math.max(Math.abs(mine[0]![0] - d), Math.abs(mine[q - 1]![0] - d)) + 1;
      const w = mine.map(
        ([x], i) => (1 - (Math.abs(x - d) / reach) ** 3) ** 3 * say[near[d]! + i]!,
      );
      const s0 = sum(w);
      if (!(s0 > 0)) continue;
      const mx = sum(w.map((v, i) => v * (mine[i]![0] - d))) / s0;
      const sxx = sum(w.map((v, i) => v * (mine[i]![0] - d - mx) ** 2));
      // The line's value at d itself: each point's share of it.
      const l = w.map((v, i) => v / s0 - (sxx > 0 ? (mx * v * (mine[i]![0] - d - mx)) / sxx : 0));
      line[d] = sum(l.map((v, i) => v * mine[i]![1]));
      weight[d] = Math.sqrt(sum(l.map((v) => v * v)));
    }
    if (pass === 3) break;
    const gap = pts.map(([x, y]) => Math.abs(y - line[x]!));
    const s = 6 * median(gap);
    if (!(s > 0)) break;
    say = gap.map((g) => (g >= s ? 0 : (1 - (g / s) ** 2) ** 2));
  }
  return { line, weight };
}
