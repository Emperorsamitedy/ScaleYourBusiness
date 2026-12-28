// Two ads, one winner: how sure it is that one ad brings more orders for its
// money than the other.
//
// Orders are a count, so what each ad really brings for its money is known
// only as a range. Before its own orders are looked at, each ad is taken to
// have brought one order at the rate of the two together: a weak start, the
// same for both, that a handful of real orders outweighs. With its own orders
// added that range is a gamma curve, and the chance that one ad's true rate is
// above the other's has an exact sum (a binomial tail); nothing is drawn at
// random.

import { lnGamma } from "../ads/chance";
import { minorUnitExponent } from "../core/money";
import { addDays, weekdayOf } from "./maths";

export const DUEL_FIGURE = {
  look_back_days: 119,
  /** Days both ads ran in the same weeks, each with its orders counted. */
  min_days: 14,
  /** Orders of the two together. */
  min_orders: 10,
  /** The orders each ad is given before its own are counted. */
  start_orders: 1,
  /** From here one ad clearly wins; from `leaning` it is ahead; under that it is too close to call. */
  clear: 0.9,
  leaning: 0.7,
  /** Above this the chance is said as "over", never as certain. */
  over: 0.99,
} as const;

export interface DuelCampaign {
  /** The platform's name; only ads one platform counts are compared. */
  platform: string;
  name: string;
  currency: string;
  days: readonly { date: string; spend_minor: number; orders: number | null }[];
}

export interface DuelSide {
  name: string;
  orders: number;
  spend_minor: number;
  /** The gamma curve of its orders per unit of spend. */
  shape: number;
  rate: number;
}

export type DuelVariant = "over" | "clear" | "leaning" | "close";

export interface DuelFigure {
  currency: string;
  /** The ad more likely to be the better one, and the other. */
  a: DuelSide;
  b: DuelSide;
  /** Orders are counted per this much spend. */
  unit_minor: number;
  /** The chance that `a` brings more orders for its money. */
  chance: number;
  variant: DuelVariant;
  /** Days with both ads' figures in them, first and last. */
  from: string;
  to: string;
  platform: string;
}

export type DuelShort =
  | { reason: "one_ad" }
  | { reason: "measure"; have: number; need: number }
  | { reason: "orders"; have: number; need: number };

/** A gamma curve on its own scale: 1 at its peak. */
export function gammaCurve(s: { shape: number; rate: number }): (x: number) => number {
  const p = s.shape - 1;
  const top = p > 0 ? p * Math.log(p / s.rate) - p : 0;
  return (x) =>
    x < 0 || (x === 0 && p > 0) ? 0 : Math.exp((p > 0 ? p * Math.log(x) : 0) - s.rate * x - top);
}
/** The values with a tenth of the curve under them, and a tenth over them: where it probably lies. */
export function likelyRange(s: { shape: number; rate: number }): [number, number] {
  const f = gammaCurve(s);
  const to = (s.shape + 9 * Math.sqrt(s.shape)) / s.rate;
  const n = 2_000;
  const at = (i: number) => ((i + 0.5) * to) / n;
  const all = Array.from({ length: n }, (_, i) => f(at(i)));
  const total = all.reduce((x, y) => x + y, 0);
  const where = (share: number) => {
    let run = 0;
    return at(
      Math.max(
        0,
        all.findIndex((v) => (run += v) >= share * total),
      ),
    );
  };
  return [where(0.1), where(0.9)];
}
/** The likeliest value: the curve's peak. */
export const peakOf = (s: { shape: number; rate: number }): number =>
  Math.max(0, (s.shape - 1) / s.rate);

/**
 * The chance that a's true rate is above b's, for whole-numbered shapes:
 * P(a > b) = P(at least b.shape successes in a.shape + b.shape − 1 tries, each
 * with chance b.rate ÷ (a.rate + b.rate)).
 */
export function chanceAbove(
  a: { shape: number; rate: number },
  b: { shape: number; rate: number },
): number {
  const n = a.shape + b.shape - 1;
  const p = b.rate / (a.rate + b.rate);
  let sum = 0;
  for (let i = b.shape; i <= n; i++) {
    sum += Math.exp(
      lnGamma(n + 1) -
        lnGamma(i + 1) -
        lnGamma(n - i + 1) +
        i * Math.log(p) +
        (n - i) * Math.log(1 - p),
    );
  }
  return Math.min(1, sum);
}

/** A hundred of the currency, or ten times it as often as needed for the two to bring about an order each. */
export function perUnitOf(orders: number, spend_minor: number, currency: string): number {
  let unit = 100 * 10 ** minorUnitExponent(currency);
  while (orders * unit * 2 < spend_minor) unit *= 10;
  return unit;
}

const weekOf = (day: string) => addDays(day, -weekdayOf(day));

/** Pure: the two ads with the most orders in the weeks they both ran, or why there are none yet. */
export function duelFigure(campaigns: readonly DuelCampaign[]): DuelFigure | DuelShort {
  const F = DUEL_FIGURE;
  const ran = campaigns.map((c) => ({ ...c, days: c.days.filter((d) => d.spend_minor > 0) }));
  type Pair = { a: DuelCampaign; b: DuelCampaign; weeks: Set<string>; days: number };
  const together = (counted: boolean): Pair[] =>
    ran.flatMap((a, i) =>
      ran.slice(i + 1).flatMap((b) => {
        if (a.platform !== b.platform || a.currency !== b.currency) return [];
        const use = (c: DuelCampaign) => c.days.filter((d) => !counted || d.orders !== null);
        const weeks = new Set(use(b).map((d) => weekOf(d.date)));
        const both = new Set(
          use(a).flatMap((d) => (weeks.has(weekOf(d.date)) ? [weekOf(d.date)] : [])),
        );
        const inBoth = (c: DuelCampaign) => use(c).filter((d) => both.has(weekOf(d.date))).length;
        return both.size === 0 ? [] : [{ a, b, weeks: both, days: Math.min(inBoth(a), inBoth(b)) }];
      }),
    );
  if (!together(false).some((p) => p.days >= F.min_days)) return { reason: "one_ad" };
  const pairs = together(true);
  const enough = pairs.filter((p) => p.days >= F.min_days);
  if (enough.length === 0) {
    return { reason: "measure", have: Math.max(0, ...pairs.map((p) => p.days)), need: F.min_days };
  }

  const read = enough.map((p) => {
    const side = (c: DuelCampaign) => {
      const days = c.days.filter((d) => d.orders !== null && p.weeks.has(weekOf(d.date)));
      return {
        name: c.name,
        orders: days.reduce((n, d) => n + d.orders!, 0),
        spend_minor: days.reduce((n, d) => n + d.spend_minor, 0),
        dates: days.map((d) => d.date),
      };
    };
    const sides = [side(p.a), side(p.b)] as const;
    return { sides, platform: p.a.platform, currency: p.a.currency };
  });
  const all = (r: (typeof read)[number]) => r.sides[0].orders + r.sides[1].orders;
  const top = read.reduce((m, r) => (all(r) > all(m) ? r : m));
  const orders = all(top);
  if (orders < F.min_orders) return { reason: "orders", have: orders, need: F.min_orders };

  const spend = top.sides[0].spend_minor + top.sides[1].spend_minor;
  const unit = perUnitOf(orders, spend, top.currency);
  const start = (F.start_orders * spend) / orders;
  const [x, y] = top.sides.map((s): DuelSide => ({
    name: s.name,
    orders: s.orders,
    spend_minor: s.spend_minor,
    shape: s.orders + F.start_orders,
    rate: (s.spend_minor + start) / unit, // not money: how many units of spend
  })) as [DuelSide, DuelSide];
  const over = chanceAbove(x, y);
  const [a, b] = over >= 0.5 ? [x, y] : [y, x];
  const chance = over >= 0.5 ? over : chanceAbove(y, x);
  const dates = top.sides.flatMap((s) => s.dates).sort();
  return {
    currency: top.currency,
    a,
    b,
    unit_minor: unit,
    chance,
    variant:
      chance > F.over
        ? "over"
        : chance >= F.clear
          ? "clear"
          : chance >= F.leaning
            ? "leaning"
            : "close",
    from: dates[0]!,
    to: dates.at(-1)!,
    platform: top.platform,
  };
}
