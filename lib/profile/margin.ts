// A product's margin given in money instead of % (TASKS-TEDI 59). What is
// stored keeps one meaning: `margin_stated` is always a percentage of the
// price (data-model §5.3). An amount is turned into that percentage only
// when the price is known and in the same currency; otherwise what is
// missing is said, never guessed. Pure, so the fact sheet's table and the
// server share it.

import type { Money } from "../core/money";
import { ratioOf, toDecimalString } from "../core/money";
import { readCell } from "../intake/basis";

export const MARGIN_FIELD = "margin_stated";
/** The amount as the owner gave it, beside the percentage worked out from it (rules 2 and 6). */
export const MARGIN_AMOUNT_FIELD = "margin_amount_stated";

export type MarginProblem = "no_price" | "other_currency" | "over_price" | "under_minimum";
export type MarginReading = { ok: true; percent: number } | { ok: false; problem: MarginProblem };

/**
 * Pure: whether what a box sent is a margin given as an amount. A rough one
 * ("about 40") travels in a wrapper that says so (readCell), so what it
 * carries is looked at, never the wrapper itself.
 */
export function marginIsAmount(fieldKey: string, sent: unknown): boolean {
  const { wire } = readCell(sent);
  return fieldKey === MARGIN_FIELD && typeof wire === "object" && wire !== null;
}

/**
 * Pure: a margin per sale as a percentage of the price, to two decimals. Its
 * bounds are the bank's for the field, -100 to 100: the price itself, held
 * against the amounts, since the rounded percentage would let a little more in.
 */
export function marginPercent(margin: Money, price: Money | null): MarginReading {
  if (price === null || price.amount_minor <= 0) return { ok: false, problem: "no_price" };
  if (margin.currency !== price.currency) return { ok: false, problem: "other_currency" };
  if (margin.amount_minor > price.amount_minor) return { ok: false, problem: "over_price" };
  if (margin.amount_minor < -price.amount_minor) return { ok: false, problem: "under_minimum" };
  return { ok: true, percent: ratioOf(margin, price) / 100 };
}

/** The formula the stored percentage carries (rule 6), with the figures it used. */
export function marginMethod(margin: Money, price: Money): string {
  const say = (m: Money) => `${toDecimalString(m)} ${m.currency}`;
  return `margin = ${say(margin)} margin per sale ÷ ${say(price)} price × 100`;
}
