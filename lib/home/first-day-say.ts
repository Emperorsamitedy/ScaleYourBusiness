// Prints a FirstDayText in the reader's language. The one place its values
// become words, so an amount on the first day reads as it does anywhere else
// on Home. Pure, and safe in the browser: the screen passes its own
// translator over `home.firstDay` (components/sheet/useTr).

import { whole } from "../../components/home/format";
import { moneyText } from "../../components/sheet/num";
import { percentText } from "../charts/words";
import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";
import type { Tr } from "../i18n/tr";
import type { FirstDayText, FirstDayValue } from "./first-day";

/** The catalogue namespace every FirstDayText key lives under. */
export const FIRST_DAY_WORDS = "home.firstDay";

/** A worked-out amount kept to its first three figures, in whole units of the currency. */
function roughly(minor: number): number {
  const step = 10 ** Math.max(0, String(Math.abs(Math.round(minor))).length - 3);
  return Math.round(minor / step) * step;
}

function print(v: FirstDayValue, tr: Tr, locale: AppLocale): string | number {
  if (typeof v !== "object") return v;
  if ("money" in v) {
    const { amount_minor, currency } = v.money;
    return v.about
      ? whole(roughly(amount_minor), currency, locale)
      : moneyText(amount_minor, currency, locale);
  }
  if ("percent" in v) return percentText(v.percent, locale);
  if ("list" in v)
    return new Intl.ListFormat(intlTag(locale), { type: "conjunction" }).format(v.list);
  if ("country" in v)
    return new Intl.DisplayNames([intlTag(locale)], { type: "region" }).of(v.country) ?? v.country;
  return tr(v.word);
}

/** Pure: the finished words. `tr` is a translator over FIRST_DAY_WORDS. */
export function sayFirstDay(said: FirstDayText, w: { tr: Tr; locale: AppLocale }): string {
  const values = said.values
    ? Object.fromEntries(Object.entries(said.values).map(([k, v]) => [k, print(v, w.tr, w.locale)]))
    : undefined;
  return w.tr(said.key, values);
}
