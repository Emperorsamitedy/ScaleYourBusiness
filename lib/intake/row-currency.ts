// The currency a table row's amount is in — rule 1, audit 2026-12-20 S5.
//
// A row's amount box used to print the profile's reporting currency and
// send no currency at all, so the amount was always read in it: a Shopify
// plan billed in EUR on a USD profile could not be entered, and the owner
// left it out of fixed costs. Each amount now carries a currency the
// person picks, the reporting currency first. Pure, so the form and the
// tests share it.

import { isIsoCurrency } from "../core/money";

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
