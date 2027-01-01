// The arithmetic of an ad against the business's own margin (TASKS-MARKETING
// M-3). Pure, with no database: the ad proposals (lib/ads/break-even.ts), the
// charts (lib/charts) and the screens all judge an ad by these lines, so a
// chart can never praise an ad the queue would pause.
//
// Every comparison is a cross-product of integers (hard rule 1).

import { ratioBp, scaleMinorBy } from "../core/money";

/** ScaleX's own line: more ad spend is suggested from this share of break-even (125 = 1.25 times). */
export const RAISE_OVER_BREAK_EVEN_PCT = 125;

/** The whole, in basis points. */
export const WHOLE_BP = 10_000;

export interface AdMargin {
  /** Basis points of the price (2500 = 25%). The same figure twice when only one is on record. */
  low_bp: number;
  high_bp: number;
  /** The offer's name when the margin is that of what the ad sells; null for the business's. */
  offer: string | null;
  /** What each sale costs besides the product (card fees, packing), as a share of the price. Already off low and high. */
  sale_costs_bp: number;
  /** Both, when two different margins are on record; before the costs of a sale. */
  stated_bp: number | null;
  computed_bp: number | null;
  /**
   * Costs of each sale that couldn't be counted, by name ("" when they have
   * none). The true margin is lower, so a loss is still a loss, and no ad is
   * said to earn enough.
   */
  uncounted?: string;
}

/** Pure: the return at which a margin pays for the ad; null when no return does. */
export const breakEvenReturn = (margin_bp: number): number | null =>
  margin_bp > 0 ? WHOLE_BP / margin_bp : null;

/** Pure: the return more spend is suggested from; null when the margin allows none, or isn't known. */
export function raiseFrom(margin: AdMargin | null): number | null {
  const even =
    margin === null || margin.uncounted !== undefined ? null : breakEvenReturn(margin.low_bp);
  return even === null ? null : (even * RAISE_OVER_BREAK_EVEN_PCT) / 100;
}

export interface Returned {
  spend_minor: number;
  value_minor: number;
}

/** Pure: value × margin against spend × share, exactly. */
const keptMinusSpend = (w: Returned, margin_bp: number, share_pct: number): bigint =>
  BigInt(w.value_minor) * BigInt(margin_bp) * 100n -
  BigInt(w.spend_minor) * BigInt(WHOLE_BP) * BigInt(share_pct);

/** Pure: spent more than it earned back. With no margin known, only what loses at any margin. */
export function losesMoney(w: Returned, margin: AdMargin | null): boolean {
  return w.spend_minor > 0 && keptMinusSpend(w, margin?.high_bp ?? WHOLE_BP, 100) < 0n;
}

/** Pure: returned enough to suggest more spend. Never with no margin known, or a cost of a sale uncounted. */
export function earnsMoreSpend(w: Returned, margin: AdMargin | null): boolean {
  return (
    margin !== null &&
    margin.uncounted === undefined &&
    w.spend_minor > 0 &&
    keptMinusSpend(w, margin.low_bp, RAISE_OVER_BREAK_EVEN_PCT) >= 0n
  );
}

/** Pure: what the ad earned beyond its cost, as basis points of the spend (0 is break-even). */
export function earnedBp(w: Returned, margin_bp: number): number {
  return ratioBp(scaleMinorBy(w.value_minor, margin_bp, WHOLE_BP) - w.spend_minor, w.spend_minor);
}

/** Pure: basis points as the percentage people say ("25", "32.5"). */
export const marginPoints = (bp: number): string => String(bp / 100);

/** Pure: what the business kept of the sales an ad brought, less what the ad cost. Negative is a loss. */
export const earnedMinor = (w: Returned, margin_bp: number): number =>
  scaleMinorBy(w.value_minor, margin_bp, WHOLE_BP) - w.spend_minor;

/** What to do about an ad, by the lines the proposals use. */
export type AdCall = "pause" | "more" | "leave";

/** Pure: the one word for an ad. With no margin known only a sure loss is called. */
export function adCall(w: Returned, margin: AdMargin | null): AdCall {
  if (losesMoney(w, margin)) return "pause";
  return earnsMoreSpend(w, margin) ? "more" : "leave";
}
