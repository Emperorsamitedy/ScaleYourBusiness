// The best price of one product, from the prices it really had. Months at one
// price are a straight line's points: sales = a − d × price, fitted by least
// squares. What it keeps before the bills, sales × (price − costs), is then a
// hill, and its top is the best price:
//   best = a ÷ 2d + cost ÷ 2(1 − share taken).
// The bills are the same at any price, so they can't move the top and are left
// out. The line is only trusted where prices were tried: a top beyond them is
// said as "at least" or "at most" the last price tried, and a change is only
// advised when even the careful end of its gain is a gain.

import { roundMinorTo } from "../core/money";
import { mean, sum } from "./maths";
import { keepAt } from "./product";
import type { PriceMonth } from "./prices";

export const PRICE_FIGURE = {
  min_prices: 3,
  min_months: 8,
  /** Two prices closer than this are one price. */
  same_price: 0.01,
  /** How far past the prices tried the best one may lie. */
  beyond: 0.05,
  /** The ranges are 80% ranges: this share lies above each low end. */
  sure: 0.9,
  /** A falling line has to be this sure to be called falling. */
  slope_sure: 0.95,
} as const;

/** sales = a − d × price; the spread of a and d; and Student's t for the ranges. */
export interface Demand {
  a: number;
  d: number;
  va: number;
  vd: number;
  vad: number;
  t: number;
}

export type PriceVerdict = "raise" | "lower" | "stay" | "right";

export interface PriceFigure {
  name: string;
  currency: string;
  fee: number;
  unit_minor: number;
  now_minor: number;
  best_minor: number;
  verdict: PriceVerdict;
  /** The top of the hill lies past the prices tried. */
  edge: "at_least" | "at_most" | null;
  /** More kept a month at the best price than now: the middle and the 80% range. */
  gain: { mid: number; low: number; high: number };
  demand: Demand;
  tried: { min_minor: number; max_minor: number; prices: number };
  months: PriceMonth[];
}

export interface PriceInput {
  name: string;
  currency: string;
  price_minor: number;
  fee: number;
  unit_minor: number;
  step_minor: number;
  months: readonly PriceMonth[];
}
export type PriceAnswer =
  | { ok: true; figure: PriceFigure }
  | { ok: false; reason: "prices" | "months"; have: number; need: number }
  | { ok: false; reason: "slope" | "fresh" | "under" };

const Z: Record<number, number> = { 0.9: 1.281552, 0.95: 1.644854 };
/** Student's t at `share` with `n` degrees of freedom (Cornish and Fisher's series; right to 0.01 from six up). */
export function student(share: 0.9 | 0.95, n: number): number {
  const z = Z[share]!;
  return z + (z ** 3 + z) / (4 * n) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * n * n);
}

/** How many prices were really different ones. */
export function pricesTried(months: readonly PriceMonth[]): number {
  let n = 0;
  let last = Number.NEGATIVE_INFINITY;
  for (const p of months.map((m) => m.price_minor).sort((x, y) => x - y)) {
    if (p > last * (1 + PRICE_FIGURE.same_price)) {
      n += 1;
      last = p;
    }
  }
  return n;
}

export function fitDemand(months: readonly PriceMonth[]): Demand & { falling: boolean } {
  const n = months.length;
  const px = mean(months.map((m) => m.price_minor));
  const qx = mean(months.map((m) => m.units));
  const sxx = sum(months.map((m) => (m.price_minor - px) ** 2));
  const d = -sum(months.map((m) => (m.price_minor - px) * (m.units - qx))) / sxx; // not money: sales lost per step of price
  const a = qx + d * px;
  const s2 = sum(months.map((m) => (m.units - a + d * m.price_minor) ** 2)) / (n - 2); // not money: scatter of counted sales
  const vd = s2 / sxx;
  return {
    a,
    d,
    va: s2 / n + px * px * vd,
    vd,
    vad: px * vd,
    t: student(PRICE_FIGURE.sure, n - 2),
    falling: d > 0 && d > student(PRICE_FIGURE.slope_sure, n - 2) * Math.sqrt(vd),
  };
}

/** Sales a month at a price: the line, and how far its range reaches each way. */
export const soldAt = (m: Demand, p: number): number => Math.max(0, m.a - m.d * p);
export const soldRange = (m: Demand, p: number): number =>
  m.t * Math.sqrt(Math.max(0, m.va + p * p * m.vd - 2 * p * m.vad));
/** What the product keeps in a month at a price, before the bills. */
export const keptAt = (f: Pick<PriceFigure, "demand" | "fee" | "unit_minor">, p: number): number =>
  soldAt(f.demand, p) * keepAt(p, f.fee, f.unit_minor);

export function priceFigure(x: PriceInput): PriceAnswer {
  const { min_prices, min_months, beyond } = PRICE_FIGURE;
  const prices = pricesTried(x.months);
  if (prices < min_prices) return { ok: false, reason: "prices", have: prices, need: min_prices };
  if (x.months.length < min_months)
    return { ok: false, reason: "months", have: x.months.length, need: min_months };
  const { falling, ...demand } = fitDemand(x.months);
  if (!falling) return { ok: false, reason: "slope" };

  const all = x.months.map((m) => m.price_minor);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const top = demand.a / (2 * demand.d) + x.unit_minor / (2 * (1 - x.fee)); // not money: the hill's top, rounded to a price step below
  const edge = top > max * (1 + beyond) ? "at_least" : top < min * (1 - beyond) ? "at_most" : null;
  const now = x.price_minor;
  // A price now outside everything tried has no counted sales to compare with.
  if (now > max * (1 + beyond) || now < min * (1 - beyond)) return { ok: false, reason: "fresh" };
  // Every price tried is under what a sale costs: a "best" one would only lose less.
  if (keepAt(max, x.fee, x.unit_minor) <= 0) return { ok: false, reason: "under" };
  // Where the line runs under zero nothing is sold, and nothing is kept or lost.
  const sells = (p: number) => (demand.a - demand.d * p > 0 ? 1 : 0);
  const at = (best: number) => {
    // The gain is a straight sum of a and d, so its range is exact for this line.
    const kb = sells(best) * keepAt(best, x.fee, x.unit_minor);
    const kn = sells(now) * keepAt(now, x.fee, x.unit_minor);
    const ga = kb - kn;
    const gd = -(best * kb - now * kn);
    const mid = ga * demand.a + gd * demand.d;
    const spread =
      demand.t *
      Math.sqrt(Math.max(0, ga * ga * demand.va + gd * gd * demand.vd + 2 * ga * gd * demand.vad));
    return {
      mid: Math.round(mid),
      low: Math.round(mid - spread),
      high: Math.round(mid + spread),
    };
  };
  const found =
    edge === "at_least"
      ? max
      : edge === "at_most"
        ? min
        : roundMinorTo(Math.round(top), x.step_minor);
  const near = Math.abs(found - now);
  // One step away with nothing sure to gain is the same price.
  const right = near < x.step_minor || (near === x.step_minor && at(found).low <= 0);
  const best = right ? now : found;
  const gain = at(best);
  const verdict: PriceVerdict = right
    ? "right"
    : gain.low <= 0
      ? "stay"
      : best > now
        ? "raise"
        : "lower";
  return {
    ok: true,
    figure: {
      name: x.name,
      currency: x.currency,
      fee: x.fee,
      unit_minor: x.unit_minor,
      now_minor: now,
      best_minor: best,
      verdict,
      edge: right ? null : edge,
      gain,
      demand,
      tried: { min_minor: min, max_minor: max, prices },
      months: [...x.months],
    },
  };
}
