// Euro amounts of the free check, shown in the money its reader thinks in:
// forints in Hungarian (ux-spec §3, the entrance screens). Pure, and safe in
// the browser. For reading only: the bands, the answers and the stored result
// stay in euro cents, and nothing is ever worked out from a shown amount.
// Without a rate, and in every other language, the euro amount is shown.

import { currencyRow } from "../core/currency-table";
import type { FxRate } from "../core/fx";
import { roundMinorTo, scaleMinorBy } from "../core/money";
import { presentMoney } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";

/** The rate an amount is shown at, as the server hands it to the page. */
export type ShownRate = Pick<FxRate, "currency" | "date" | "per_eur">;

const SHOWN_IN: Partial<Record<AppLocale, string>> = { "hu-HU": "HUF" };

/** The currency a reader's euro amounts are shown in, when it is not the euro. */
export const shownCurrency = (locale: AppLocale): string | null => SHOWN_IN[locale] ?? null;

/** Euro cents at a rate, rounded to `digits` leading figures: €4,167 at 384.52 is 1 600 000 Ft. */
export function eurShownAs(
  eur_minor: number,
  rate: ShownRate,
  digits = 2,
): { amount_minor: number; currency: string } {
  const [whole = "", frac = ""] = rate.per_eur.split(".");
  const unit = 10 ** currencyRow(rate.currency).minor_units;
  const amount = scaleMinorBy(
    eur_minor,
    Number(`${whole}${frac}`) * unit,
    10 ** (frac.length + currencyRow("EUR").minor_units),
  );
  const length = String(Math.abs(amount)).length;
  const step = Math.max(unit, 10 ** Math.max(0, length - digits));
  return { amount_minor: roundMinorTo(amount, step), currency: rate.currency };
}

/** A euro amount as this reader sees it: at the rate when there is one, else in euros. */
export function eurText(
  eur_minor: number,
  locale: AppLocale,
  rate: ShownRate | null,
  digits?: number,
): string {
  const m =
    rate && rate.currency === shownCurrency(locale)
      ? eurShownAs(eur_minor, rate, digits)
      : { amount_minor: eur_minor, currency: "EUR" };
  return presentMoney(m, locale, { whole: true });
}
