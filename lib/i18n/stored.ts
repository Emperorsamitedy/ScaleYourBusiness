// Stored English, read back in the reader's language — L-4a of
// TASKS-LANGUAGES.md.
//
// Some sentences SYB writes are kept as they were written: a watch-log
// line, a proposal's own "what approving sends", a refusal inside a
// stored report. Rules 4 and 7 keep them as they are, so they are
// translated at presentation only: the stored text is matched against
// the English catalogue messages it was written from (each message's
// placeholders become capture groups), and the match is formatted again
// with the reader's translator and the captured values. Anything that
// doesn't match — older wording, text from a model, a name — prints as
// it was stored. Nothing here writes.
//
// Pure and safe in the browser: the English catalogue is the one source, and
// a module that reads back brings its part of it there (./english).

import type { MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { isArgumentElement, isLiteralElement, parse } from "@formatjs/icu-messageformat-parser";
import { englishAt } from "./english";
import { dayMonth, intlMoney } from "./format";
import type { AppLocale } from "./locales";
import { intlTag } from "./locales";
import { missingWord } from "./missing";
import type { Words } from "./page-words";
import type { Tr } from "./tr";

type Tree = Words;

export interface StoredMatch {
  /** The message's key, relative to the namespace searched. */
  key: string;
  /** Each placeholder's captured text. */
  values: Record<string, string>;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Pure: a whole-text pattern for an English message whose only ICU parts
 * are plain `{arguments}` — null for one with a plural, select or tag (those
 * aren't read back). A placeholder used twice must capture the same text.
 * `shapes` narrows what a placeholder may capture (a regex source), where
 * two neighbours could split the text two ways ("Google Analytics traffic").
 */
export type Shapes = Readonly<Record<string, string>>;

export function storedPattern(message: string, shapes: Shapes = {}): RegExp | null {
  let ast: MessageFormatElement[];
  try {
    ast = parse(message);
  } catch {
    return null;
  }
  const seen = new Set<string>();
  let source = "";
  for (const el of ast) {
    if (isLiteralElement(el)) source += escape(el.value);
    else if (isArgumentElement(el)) {
      if (seen.has(el.value)) source += `\\k<${el.value}>`;
      else {
        seen.add(el.value);
        source += `(?<${el.value}>${shapes[el.value] ?? ".+?"})`;
      }
    } else return null;
  }
  return new RegExp(`^${source}$`, "su");
}

const flatCache = new Map<string, [string, string, RegExp][]>();

/** The English messages under a dotted namespace ("watchWords.log"), each with its pattern. */
export function englishPatterns(
  namespace: string,
  shapes: Shapes = {},
): [string, string, RegExp][] {
  const id = `${namespace}|${JSON.stringify(shapes)}`;
  let list = flatCache.get(id);
  if (list) return list;
  const node = englishAt(namespace);
  if (node === undefined) missingWord(new Error(`No English here for ${namespace}`));
  list = [];
  const walk = (tree: Tree, prefix: string) => {
    for (const [k, v] of Object.entries(tree)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v === "string") {
        const re = storedPattern(v, shapes);
        if (re) list!.push([key, v, re]);
      } else walk(v, key);
    }
  };
  if (typeof node === "object") walk(node, "");
  // The most specific first: more literal text before less.
  list.sort((a, b) => literalLength(b[1]) - literalLength(a[1]));
  flatCache.set(id, list);
  return list;
}

const literalLength = (m: string) => m.replace(/\{[^{}]*\}/g, "").length;

/** Pure: which English message under `namespace` a stored text was written from, and its values. */
export function matchStored(
  text: string,
  namespace: string,
  shapes: Shapes = {},
): StoredMatch | null {
  for (const [key, , re] of englishPatterns(namespace, shapes)) {
    const m = re.exec(text);
    if (m) return { key, values: { ...(m.groups ?? {}) } };
  }
  return null;
}

/** A captured whole number as a number (so a plural can count it); anything else as it was. */
export const plainValue = (_: string, raw: string): string | number =>
  /^\d{1,15}$/.test(raw) ? Number(raw) : raw;

const SYMBOL_CODE: Readonly<Record<string, string>> = { "€": "EUR", $: "USD", "£": "GBP" };
const AMOUNT =
  /^(\u2212|-)?(?:([€$£])|([A-Z]{3}))?(\d{1,3}(?:[, ]\d{3})+|\d+)(?:\.(\d+))?(?: ([A-Z]{3}))?$/;

/**
 * Pure: an amount as the English sentences print it ("€1,234.50", "9,000 HUF",
 * "1 234.50 EUR"), said the reader's way at the same decimals. An amount
 * printed in its home form ("35 413 Ft") or not an amount: as it was.
 */
export function moneyAgain(raw: string, locale: AppLocale): string {
  const m = AMOUNT.exec(raw);
  if (!m || locale === "en") return raw;
  const [, minus, symbol, before, whole, fraction, after] = m;
  const codes = [symbol && SYMBOL_CODE[symbol], before, after].filter((c) => c !== undefined);
  const code = codes[0];
  if (codes.length !== 1 || !code) return raw;
  // The digits go to Intl as written: no float touches the amount.
  const exact = `${minus ? "-" : ""}${whole!.replace(/[, ]/g, "")}${fraction ? `.${fraction}` : ""}`;
  return intlMoney(exact as unknown as number, code, fraction?.length ?? 0, locale);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Pure: "16 Nov" or "23 October", said the reader's way, short or long as it was; not a day: as it was. */
export function dayAgain(raw: string, locale: AppLocale): string {
  const m = /^(\d{1,2}) ([A-Z][a-z]{2})([a-z]*)$/.exec(raw);
  const month = m ? MONTHS.indexOf(m[2]!) : -1;
  if (!m || month < 0 || locale === "en") return raw;
  // The year isn't said; a leap year holds every day of the calendar.
  const day = new Date(Date.UTC(2024, month, Number(m[1])));
  if (m[3] === "" || m[3] === "t") return dayMonth(day.toISOString(), locale);
  return new Intl.DateTimeFormat(intlTag(locale), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(day);
}

/**
 * Pure: a stored English sentence in the reader's language — the matched
 * message through `tr` (a translator over the same namespace), each value
 * passed through `value` first (a date, a noun, a count). The stored text
 * itself when nothing matches.
 */
export function readStored(
  text: string,
  namespace: string,
  tr: Tr,
  value: (name: string, raw: string) => string | number = plainValue,
  shapes: Shapes = {},
): string {
  // The page was "Connections" until 2026-12-25; what was stored then still says so.
  const now = text.replace(/\bon Connections\b/g, "on Connected platforms");
  const m = matchStored(now, namespace, shapes);
  if (!m) return text;
  const values: Record<string, string | number> = {};
  for (const [name, raw] of Object.entries(m.values)) values[name] = value(name, raw);
  return tr(m.key, values);
}
