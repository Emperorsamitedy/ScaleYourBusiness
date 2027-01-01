// How often a cost is paid, for everything that adds costs up (TASKS-TEDI 185).
//
// The answer is an option of the list ("monthly") or the owner's own words
// ("twice a year", "every 6 weeks"). Words are read by plain code alone
// (readInterval), never by a model and never as the nearest option: "every 6
// weeks" taken as monthly would add a third to the cost. Words it can't read
// for certain stay uncounted, and every screen says so by their real reason.
//
// A year is 12 months and 52 weeks here, as in the cash forecast. Amounts are
// scaled by a ratio of whole numbers and rounded once (hard rule 1). Pure.

import { enumCode, ownWordsIn } from "../core/enum-value";
import type { Interval, IntervalReading } from "../core/interval";
import { readInterval, timesPerYear } from "../core/interval";
import { scaleMinorBy } from "../core/money";

/** Why words that say how often couldn't be counted. */
export type Unread = Extract<IntervalReading, { ok: false }>["reason"];

export type HowOften =
  /** With each sale: an amount per piece or per order. */
  | { is: "per_sale"; per: "per_unit" | "per_job" }
  /** By the calendar; `words` when the owner wrote it and it was read from them. */
  | { is: "dated"; interval: Interval; words: string | null }
  | { is: "unread"; words: string; reason: Unread }
  /** Not answered. */
  | { is: "none" };

export type Dated = Extract<HowOften, { is: "dated" }>;

/** The list's own options that are by the calendar. */
const LISTED: Readonly<Record<string, Interval>> = {
  monthly: { times: 1, every: 1, unit: "month", approx: false },
  quarterly: { times: 1, every: 3, unit: "month", approx: false },
  annual: { times: 1, every: 1, unit: "year", approx: false },
};

/** Pure: a stored answer to "how often?" (an option, or the owner's own words). */
export function howOften(value: unknown): HowOften {
  const words = ownWordsIn(value);
  if (words !== null) {
    const read = readInterval(words);
    return read.ok
      ? { is: "dated", interval: read.interval, words }
      : { is: "unread", words, reason: read.reason };
  }
  const code = enumCode(value);
  if (code === "per_unit" || code === "per_job") return { is: "per_sale", per: code };
  return code !== null && Object.hasOwn(LISTED, code)
    ? { is: "dated", interval: LISTED[code]!, words: null }
    : { is: "none" };
}

export interface Ratio {
  num: number;
  den: number;
}

/** Times a year, for every single unit: a whole number. */
const aYear = (i: Interval): number => timesPerYear({ times: i.times, every: 1, unit: i.unit });

/** Pure: how many times a month that is, as two whole numbers ("every 6 weeks" = 52 / 72). */
export const aMonth = (i: Interval): Ratio => ({ num: aYear(i), den: i.every * 12 });

/** Pure: how many times a week; a week has 7 days and a year 52 weeks. */
export const aWeek = (i: Interval): Ratio =>
  i.unit === "day" ? { num: i.times * 7, den: i.every } : { num: aYear(i), den: i.every * 52 };

/** Pure: what an amount paid that often comes to in a month, rounded once. */
export function monthlyMinor(amountMinor: number, i: Interval): number {
  const { num, den } = aMonth(i);
  return scaleMinorBy(amountMinor, num, den);
}

/** Pure: the list's option that means exactly the same ("once a year" is annual); null for any other. */
export function sameAsListed(i: Interval): "monthly" | "quarterly" | "annual" | null {
  if (i.times !== 1 || (i.unit !== "month" && i.unit !== "year")) return null;
  const months = i.unit === "year" ? i.every * 12 : i.every;
  return months === 1 ? "monthly" : months === 3 ? "quarterly" : months === 12 ? "annual" : null;
}

/**
 * Pure: the sum a reading of the owner's words rests on, in figures alone so
 * it reads the same in every language: "300 EUR × 2 ÷ 12 = 50 EUR".
 */
export function monthlySum(amount: string, i: Interval, result: string): string {
  const over = i.every === 1 ? "" : ` ÷ ${i.every}`;
  return `${amount} × ${aYear(i)}${over} ÷ 12 = ${result}`;
}

/** Pure: how often a cost line is paid: what was read from the owner's words, else its option. */
export const oftenOf = (c: { cadence: string | null; often?: HowOften | undefined }): HowOften =>
  c.often ?? howOften(c.cadence);

/** Pure: what a cost is called when it has no name of its own: the owner's words for its kind, else null. */
export function costNameOf(label: unknown, category: unknown): string | null {
  return typeof label === "string" && label.trim() !== "" ? label.trim() : ownWordsIn(category);
}
