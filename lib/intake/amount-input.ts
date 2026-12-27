// Reading a figure the person typed into the intake — L-2 of
// TASKS-LANGUAGES.md. Pure, so the browser and the tests share it.
//
// People write numbers their own way: "1.234,56" in German, "1 234,56" in
// French (an ordinary, a no-break or a narrow no-break space between the
// thousands), "1,234.56" in English. Every unambiguous way is accepted,
// whatever the screen's language, through the one reader every import
// already uses (lib/core/money readAmount) — no float anywhere until the
// screen needs a number.
//
// What is NOT guessed: a lone "." or "," before exactly three digits
// ("1.200", "12,000") is a thousands mark in one convention and a decimal
// in the other. The person's language makes one reading likelier, never
// certain, so the screen asks which they meant — the same question the
// imports ask (settleDecimalStyle) — and records only their answer.
//
// "Free" and "none yet" are the figure 0 (TASKS-TEDI 44, ./said-words).
// Other letters are never skipped over: "450k" is not 450 and "about 500"
// is not a stated 500, so both are unreadable here and go to the parser
// (lib/parser/read-typed), which shows what it read before it is saved.

import { readAmount } from "../core/money";
import type { AppLocale } from "../i18n/locales";
import { saysZero } from "./said-words";

export type TypedAmount =
  | { kind: "empty" }
  /** One reading only: a canonical decimal ("1234.56", "-3", "0.5"). */
  | { kind: "value"; decimal: string }
  /** Two readings: thousands-grouped first ("1200"), then decimal ("1.2"). */
  | { kind: "ambiguous"; grouped: string; decimal: string }
  | { kind: "unreadable" };

function canonical(negative: boolean, whole: string, fraction: string): string {
  const w = whole.replace(/^0+(?=\d)/, "");
  const f = fraction.replace(/0+$/, "");
  const body = f === "" ? w : `${w}.${f}`;
  return negative && /[1-9]/.test(body) ? `-${body}` : body;
}

/** Currency marks and codes people write beside a figure; the box itself says the currency. */
const CURRENCY_MARK =
  /(?<!\p{L})(?:eur|euros?|usd|gbp|huf|pln|czk|ron|chf|sek|dkk|nok|cad|aud|ft|zł|kč|lei|fr|kr)(?!\p{L})\.?|[€$£¥₽]/giu;

/** Pure: what a typed figure says — one value, two possible values, or nothing readable. */
export function readTypedAmount(raw: string): TypedAmount {
  if (raw.trim() === "") return { kind: "empty" };
  if (saysZero(raw)) return { kind: "value", decimal: "0" };
  if (/\p{L}/u.test(raw.replace(CURRENCY_MARK, ""))) return { kind: "unreadable" };
  const read = readAmount(raw, null);
  if (read.ok)
    return { kind: "value", decimal: canonical(read.negative, read.whole, read.fraction) };
  if (read.reason !== "ambiguous") return { kind: "unreadable" };
  // "1.200": read it both ways; each style settles it one way.
  const asGrouped = readAmount(raw, raw.includes(".") ? "comma_decimal" : "dot_decimal");
  const asDecimal = readAmount(raw, raw.includes(".") ? "dot_decimal" : "comma_decimal");
  if (!asGrouped.ok || !asDecimal.ok) return { kind: "unreadable" };
  return {
    kind: "ambiguous",
    grouped: canonical(asGrouped.negative, asGrouped.whole, asGrouped.fraction),
    decimal: canonical(asDecimal.negative, asDecimal.whole, asDecimal.fraction),
  };
}

/** The marks of one currency as people write them: "€", "Ft", "HUF". */
function marksOf(currency: string, locale: AppLocale): string[] {
  const marks = [currency];
  for (const currencyDisplay of ["narrowSymbol", "symbol"] as const) {
    try {
      const part = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay })
        .formatToParts(0)
        .find((p) => p.type === "currency");
      if (part) marks.push(part.value);
    } catch {
      // Not a currency Intl knows: its code is mark enough.
    }
  }
  return marks.map((m) => m.toLowerCase()).sort((a, b) => b.length - a.length);
}

/**
 * Pure: a figure typed into one of the interview's boxes. `currency` is the
 * box's own for an amount and null for a plain number: an amount written in
 * another currency ("$500" in a HUF box) is unreadable here, never recorded
 * in the box's.
 */
export function readBoxFigure(
  raw: string,
  currency: string | null,
  locale: AppLocale,
): TypedAmount {
  let text = raw.trim();
  if (text === "") return { kind: "empty" };
  if (saysZero(text)) return { kind: "value", decimal: "0" };
  if (currency === null) text = text.replace(/\s*%$/, "");
  else {
    const low = text.toLowerCase();
    const mark = marksOf(currency, locale).find((m) => low.startsWith(m) || low.endsWith(m));
    if (mark !== undefined) {
      text = low.startsWith(mark) ? text.slice(mark.length) : text.slice(0, -mark.length);
      text = text.trim();
    }
  }
  if (!/^[\s\d.,'’\u2212-]+$/.test(text)) return { kind: "unreadable" };
  return readTypedAmount(text.replace("\u2212", "-"));
}

/**
 * Pure: the same for the form's boxes. In English a lone comma or point
 * before three digits reads the English way there, as it always has;
 * elsewhere the box asks which was meant (AmountChoice).
 */
export function readFormFigure(
  raw: string,
  currency: string | null,
  locale: AppLocale,
): TypedAmount {
  const read = readBoxFigure(raw, currency, locale);
  if (read.kind !== "ambiguous" || locale !== "en") return read;
  return { kind: "value", decimal: raw.includes(",") ? read.grouped : read.decimal };
}

/**
 * Pure: a canonical decimal as this reader takes it back: the language's own
 * decimal mark, no thousands, and never the "1.200" shape that reads two ways.
 */
export function typedDecimal(decimal: string, locale: AppLocale): string {
  const [whole = "0", fraction = ""] = decimal.split(".");
  // "4990.00": nobody writes the zeros.
  if (/^0*$/.test(fraction)) return whole;
  const mark =
    new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === "decimal")?.value ??
    ".";
  return `${whole}${mark}${fraction.length === 3 ? `${fraction}0` : fraction}`;
}

/** Pure: how many decimals a canonical decimal carries ("1.25" → 2). */
export const decimalsOf = (decimal: string): number => decimal.split(".")[1]?.length ?? 0;
