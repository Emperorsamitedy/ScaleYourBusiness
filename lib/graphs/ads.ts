// Ad spend: what a day of ads brings back at each level of spend, and the
// level where the next unit of spend only just pays for itself.
//
// Each measured day is one point: everything spent that day against the sales
// the platforms say their ads made. Through them goes the usual curve of
// diminishing returns, back = a × (1 − e^(−spend ÷ k)), by least squares. A
// sale keeps its margin, so the next unit of spend must bring 1 ÷ margin; the
// curve's slope falls to that at spend = k × ln(a × margin ÷ k), the best
// spend. The days are then drawn again and again from themselves (a
// bootstrap), and the curve fitted each time: how far the answers spread is
// how well the best spend is known, and a sentence is only said when most of
// them agree with it.

import { minorUnitExponent, perUnit } from "../core/money";
import { pick, quantile, rng, seedOf, sorted, sum } from "./maths";

export const ADS_FIGURE = {
  /** Days looked back over, and how many of them must have been measured. */
  look_back_days: 120,
  min_days: 56,
  /** The newest days are still collecting sales: platforms add them for days after a click. */
  settle_days: 3,
  /** A level of spend is this many times the one below it, and was tried on at least this many days. */
  level_step: 1.2,
  level_days: 3,
  min_levels: 4,
  /** "You": the average of this many last days of ads, none older than off_after_days. */
  now_days: 7,
  off_after_days: 14,
  runs: 400,
  /** The range said and drawn: the middle four fifths of the runs. */
  range: [0.1, 0.9],
  /** A best spend no better known than this share of everything tried is no answer. */
  widest: 0.75,
  /** This close to the best spend is about right: moving would change next to nothing. */
  near: 0.1,
  /** Points on the drawn curve. */
  points: 60,
} as const;

export interface AdDay {
  date: string;
  spend_minor: number;
  value_minor: number;
}

export type AdsVariant = "less" | "more" | "atLeast" | "right" | "loses";

export interface AdsFigure {
  currency: string;
  /** Each day's spend and sales, minor units. */
  days: [number, number][];
  /** The curve: back = a × (1 − e^(−spend ÷ k)). */
  a: number;
  k: number;
  /** The range the curve lies in, at evenly spaced spends from 0 to `to_minor`. */
  band: { to_minor: number; low: number[]; high: number[] };
  /** What one unit of spend must bring to pay for itself: 1 ÷ margin. */
  need: number;
  /** The best spend and its range; null when no level pays. */
  best: { minor: number; low: number; high: number } | null;
  now_minor: number;
  tried_minor: number;
  variant: AdsVariant;
  /** "The next €1": the unit the lower panel counts in. */
  unit_minor: number;
  platforms: string[];
}

export type AdsShort =
  | { reason: "days"; have: number; need: number }
  | { reason: "levels"; have: number; need: number }
  | { reason: "off" }
  | { reason: "clear" };

/** Pure: how many clearly different levels of daily spend there were. */
export function levelsOf(spends: readonly number[]): number {
  let levels = 0;
  let start = 0;
  let days = 0;
  for (const s of sorted(spends)) {
    if (!(s > 0)) continue;
    if (start === 0 || s >= start * ADS_FIGURE.level_step) {
      start = s;
      days = 0;
    }
    days += 1;
    if (days === ADS_FIGURE.level_days) levels += 1;
  }
  return levels;
}

export const curveAt = (c: { a: number; k: number }, x: number): number =>
  c.a * (1 - Math.exp(-x / c.k));
/** What the next unit of spend brings at this level. */
export const slopeAt = (c: { a: number; k: number }, x: number): number =>
  (c.a / c.k) * Math.exp(-x / c.k);
/** Where the next unit brings exactly `need`; 0 when not even the first one does. */
export const bestOf = (c: { a: number; k: number }, need: number): number =>
  c.a / c.k <= need ? 0 : c.k * Math.log(c.a / c.k / need);

type Points = readonly (readonly [number, number])[];

/** The best `a` for one `k`, and how much it leaves unexplained (less the same constant for every k). */
function scaleFor(points: Points, k: number): { a: number; left: number } {
  let ey = 0;
  let ee = 0;
  for (const [x, y] of points) {
    const e = 1 - Math.exp(-x / k);
    ey += e * y;
    ee += e * e;
  }
  const a = ee > 0 ? Math.max(0, ey / ee) : 0;
  return { a, left: a * a * ee - 2 * a * ey };
}

/**
 * Least squares: for each bend k the best height is exact, so only k is
 * searched, from a curve flat after a tenth of the largest spend to one that
 * is as good as straight, then closer in round the best.
 */
export function fitCurve(points: Points, fine = true): { a: number; k: number } {
  const top = Math.max(...points.map(([x]) => x));
  let lo = Math.log(top / 10);
  let hi = Math.log(top * 20);
  let at = lo;
  for (let round = 0; round < (fine ? 4 : 2); round++) {
    const step = (hi - lo) / 24;
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i <= 24; i++) {
      const { left } = scaleFor(points, Math.exp(lo + step * i));
      if (left < least) {
        least = left;
        at = lo + step * i;
      }
    }
    lo = Math.max(Math.log(top / 10), at - step);
    hi = Math.min(Math.log(top * 20), at + step);
  }
  const k = Math.exp(at);
  return { a: scaleFor(points, k).a, k };
}

/** One, ten, a hundred … of the currency: the largest that is a small step beside a day's spend. */
export function stepUnit(day_minor: number, currency: string): number {
  let unit = 10 ** minorUnitExponent(currency);
  while (unit * 150 <= day_minor) unit *= 10;
  return unit;
}

/** Pure: the figure, or why it can't be told yet. `days` are whole days with spend, in one currency. */
export function adsFigure(
  days: readonly AdDay[],
  args: { currency: string; margin_bp: number; today: string; platforms: readonly string[] },
): AdsFigure | AdsShort {
  const F = ADS_FIGURE;
  const all = days.filter((d) => d.spend_minor > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  const ago = (d: AdDay) => (Date.parse(args.today) - Date.parse(d.date)) / 86_400_000;
  const settled = all.filter((d) => ago(d) > F.settle_days && ago(d) <= F.look_back_days);
  if (settled.length < F.min_days) {
    return { reason: "days", have: settled.length, need: F.min_days };
  }
  const recent = all.slice(-F.now_days);
  if (ago(all.at(-1)!) > F.off_after_days) return { reason: "off" };
  const points = settled.map((d): [number, number] => [d.spend_minor, d.value_minor]);
  const levels = levelsOf(points.map(([x]) => x));
  if (levels < F.min_levels) return { reason: "levels", have: levels, need: F.min_levels };

  const need = 10_000 / args.margin_bp;
  const now = perUnit(sum(recent.map((d) => d.spend_minor)), recent.length);
  const tried = Math.max(...points.map(([x]) => x));
  // Nothing is ever recommended past the most ever spent in a day.
  const limit = tried;
  const curve = fitCurve(points);
  const raw = bestOf(curve, need);
  const to = Math.max(limit, now) * 1.08;
  const at = Array.from({ length: F.points + 1 }, (_, i) => (to * i) / F.points);

  const r = rng(seedOf(`${args.currency}|${points.length}|${sum(points.map(([x, y]) => x + y))}`));
  const runs = Array.from({ length: F.runs }, () =>
    fitCurve(
      points.map(() => pick(points, r)),
      false,
    ),
  );
  const bests = sorted(runs.map((c) => Math.min(limit, bestOf(c, need))));
  const low = quantile(bests, F.range[0]);
  const high = quantile(bests, F.range[1]);
  const byPoint = at.map((x) => sorted(runs.map((c) => curveAt(c, x))));

  let variant: AdsVariant;
  if (raw === 0) {
    if (high > 0) return { reason: "clear" };
    variant = "loses";
  } else if (raw > limit && now < low) variant = "atLeast";
  else if (raw > limit || high - low > F.widest * tried) return { reason: "clear" };
  else if (Math.abs(now / raw - 1) <= F.near) variant = "right";
  else variant = now > high ? "less" : now < low ? "more" : "right";

  return {
    currency: args.currency,
    days: points,
    a: Math.round(curve.a),
    k: Math.round(curve.k),
    band: {
      to_minor: Math.round(to),
      low: byPoint.map((v) => Math.round(quantile(v, F.range[0]))),
      high: byPoint.map((v) => Math.round(quantile(v, F.range[1]))),
    },
    need,
    best:
      raw === 0
        ? null
        : {
            // Still paying at the most tried: at least the careful end of the range.
            minor: Math.round(variant === "atLeast" ? low : raw),
            low: Math.round(low),
            high: Math.round(high),
          },
    now_minor: now,
    tried_minor: tried,
    variant,
    unit_minor: stepUnit(now, args.currency),
    platforms: [...args.platforms],
  };
}
