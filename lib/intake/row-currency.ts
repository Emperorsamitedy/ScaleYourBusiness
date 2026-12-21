// The currency a table row's amount is in — rule 1, audit 2026-12-20 S5.
//
// A row's amount box used to print the profile's reporting currency and
// send no currency at all, so the amount was always read in it: a Shopify
// plan billed in EUR on a USD profile could not be entered, and the owner
// left it out of fixed costs. Each amount now carries a currency the
// person picks, the reporting currency first. Pure, so the form and the
// tests share it.

import { isIsoCurrency } from "../core/money";
import type { TypedAmount } from "./amount-input";
import { readTypedAmount } from "./amount-input";

/** Currencies small businesses on ScaleX are billed in, after the reporting one. */
export const ROW_CURRENCIES = [
  "EUR",
  "USD",
  "GBP",
  "HUF",
  "PLN",
  "CZK",
  "RON",
  "CHF",
  "SEK",
  "DKK",
  "NOK",
  "CAD",
  "AUD",
] as const;

/** Digits and their separators; a percent sign after a plain number. */
const PLAIN_FIGURE = /^[\s\d.,'’-]+$/;

/**
 * What a typed figure says. The shared reader skips letters and signs, so
 * "450k" would read as 450 and "€500" would lose its currency: here such a
 * figure is unreadable, and the person types it out.
 */
export function readFigure(type: string, raw: string): TypedAmount {
  const text = type === "number" ? raw.trim().replace(/\s*%$/, "") : raw.trim();
  if (text !== "" && !PLAIN_FIGURE.test(text)) return { kind: "unreadable" };
  return readTypedAmount(text);
}

/**
 * One typed cell of a saved row as the wire the server reads, or null when
 * a figure can't be read yet: unreadable, or it reads two ways and neither
 * was picked (L-2: never guessed).
 */
export function fillWire(
  type: string,
  raw: string,
  picked: { reading?: string | null; currency?: string | null },
  reporting: string,
): unknown {
  if (type === "boolean") return raw === "true";
  if (type !== "number" && type !== "money") return raw;
  const read = readFigure(type, raw);
  const decimal =
    read.kind === "value"
      ? read.decimal
      : read.kind === "ambiguous" &&
          (picked.reading === read.grouped || picked.reading === read.decimal)
        ? picked.reading
        : null;
  if (decimal === null) return null;
  return type === "number" ? Number(decimal) : amountWire(decimal, picked.currency, reporting);
}

/** The choices for one amount: the reporting currency first, each once. */
export function rowCurrencyChoices(reporting: string): string[] {
  const first = reporting.trim().toUpperCase();
  return [first, ...ROW_CURRENCIES.filter((c) => c !== first)];
}

/**
 * An amount's wire with the currency picked for it. No pick, or the
 * reporting currency, sends none: the server reads it in the reporting
 * currency as before. An unrecognised code is not sent either.
 */
export function amountWire(
  amountMajor: number | string,
  picked: string | null | undefined,
  reporting: string,
): { amount_major: number | string; currency?: string } {
  const code = (picked ?? "").trim().toUpperCase();
  if (code === "" || code === reporting.trim().toUpperCase() || !isIsoCurrency(code)) {
    return { amount_major: amountMajor };
  }
  return { amount_major: amountMajor, currency: code };
}
