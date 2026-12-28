// Whether an ad's result could easily be chance. Pure: no database.
//
// What an ad brought is a count of orders times what an order is worth, and a
// small count jumps about on its own: two orders where three would have paid
// for the ad say nothing about the ad. So before an ad is called a winner or a
// loser to act on, its orders are held against the count that would exactly
// have paid for it, at the same average order. If a campaign that only just
// pays for itself would show a count this good (or this bad) more often than
// AD_CHANCE.at_most, nothing is called. The orders are taken as a Poisson
// count, the usual one for rare independent events.

import { WHOLE_BP } from "./margin";

export const AD_CHANCE = {
  /** A result a break-even campaign would show more often than this share of the time is chance, not news. */
  at_most: 0.1,
} as const;

/** The natural log of Γ(x) for x > 0 (Lanczos). */
export function lnGamma(x: number): number {
  const c = [
    76.180091729471, -86.505320329417, 24.014098240831, -1.23173957245, 0.001208650973866,
    -0.000005395239385,
  ];
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  const s = c.reduce((a, v, i) => a + v / (x + 1 + i), 1.000000000190015);
  return -t + Math.log((2.506628274631 * s) / x);
}

/** The chance of `n` orders or fewer where `expected` were to be expected. */
export function atMost(n: number, expected: number): number {
  if (n < 0) return 0;
  if (!(expected > 0)) return 1;
  let sum = 0;
  for (let k = 0; k <= n; k++) {
    sum += Math.exp(k * Math.log(expected) - expected - lnGamma(k + 1));
  }
  return Math.min(1, sum);
}

export interface Sold {
  spend_minor: number;
  value_minor: number;
  /** Null when the orders behind the value were not measured on every day. */
  orders: number | null;
}

/**
 * The orders that would exactly have paid for the ad at this margin; null when
 * that can't be told. A campaign with no order of its own takes the average
 * order given (its own earlier one, or the account's).
 */
export function ordersToPay(
  w: Sold,
  margin_bp: number,
  order_value_minor: number | null = null,
): number | null {
  if (w.orders === null) return null;
  const order =
    w.orders > 0 && w.value_minor > 0
      ? w.value_minor / w.orders // not money: feeds a count of orders
      : w.orders === 0 && w.value_minor === 0
        ? order_value_minor
        : null;
  if (order === null || !(order > 0) || margin_bp <= 0) return null;
  return (w.spend_minor * WHOLE_BP) / (order * margin_bp); // not money: orders that pay the spend back
}

/**
 * Whether the result could easily be chance. False too when the orders aren't
 * known: then the money alone decides, as it did before orders were measured.
 */
export function couldBeChance(
  w: Sold,
  side: "wins" | "loses",
  margin_bp: number,
  order_value_minor: number | null = null,
): boolean {
  const pays = ordersToPay(w, margin_bp, order_value_minor);
  if (pays === null || w.orders === null) return false;
  const share = side === "loses" ? atMost(w.orders, pays) : 1 - atMost(w.orders - 1, pays);
  return share > AD_CHANCE.at_most;
}
