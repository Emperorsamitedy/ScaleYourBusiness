// The punctuation code adds between and after translated sentences — L-4b.
// A screen that joins a list of fragments, or ends a fragment it was sent,
// does it in the reader's language: Chinese takes full-width marks (the
// register chosen in L-1), every other language the ASCII ones, so
// English is exactly what it always was. Pure and safe in the browser.

import type { AppLocale } from "./locales";
import type { Tr } from "./tr";

const QUOTES: Readonly<Record<AppLocale, readonly [string, string]>> = {
  en: ["“", "”"],
  "hu-HU": ["„", "”"],
  "de-DE": ["„", "“"],
  "es-ES": ["«", "»"],
  "fr-FR": ["«\u00a0", "\u00a0»"],
  "ru-RU": ["«", "»"],
  "zh-Hans": ["“", "”"],
};

/** The quotation marks of a language, as its catalogue writes them. */
export const quoteMarks = (locale: AppLocale = "en"): readonly [string, string] => QUOTES[locale];

/** "; " between list items — "；" in Chinese. */
export function listSep(locale: AppLocale = "en"): string {
  return locale === "zh-Hans" ? "；" : "; ";
}

/** The full stop after a fragment — "。" in Chinese. */
export function fullStop(locale: AppLocale = "en"): string {
  return locale === "zh-Hans" ? "。" : ".";
}

/**
 * A sentence whose last placeholder already ends in a full stop — a short
 * date such as German "20. Dez." or French "20 déc." — would end "Dez..".
 * Outside English (whose dates carry no dot) the doubled stop is one.
 */
export function oneStop(text: string, locale: AppLocale = "en"): string {
  return locale === "en" ? text : text.replace(/(?<!\.)\.\.(?!\.)/g, ".");
}

/** Marks where a value that ends in a full stop ended; never left in the text. */
const ENDED = "\uE002";

/**
 * A translator that keeps one stop where a value that already ends in one (a
 * date such as "2026. dec. 20.") meets the message's own. Unlike oneStop it
 * looks only at that join: two stops inside a value are somebody's words, or
 * a name, and stay as they are.
 */
export function oneStopTr(tr: Tr): Tr {
  return (key, values) => {
    if (!values) return tr(key);
    const marked = Object.fromEntries(
      Object.entries(values).map(([name, v]) => [
        name,
        typeof v === "string" && /(?<!\.)\.$/.test(v) ? v + ENDED : v,
      ]),
    );
    return tr(key, marked)
      .replace(/\uE002\.(?!\.)/g, "")
      .replaceAll(ENDED, "");
  };
}
