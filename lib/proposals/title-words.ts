// A proposal's title in the language of the person who gets the email.
//
// `action.summary` is written in English when the proposal is made and is
// never rewritten. Where ScaleX's own code wrote it, it is read back
// through the catalogue it is held to ("queueWords.title", or the
// module's own words for campaigns, answers and website changes) and said
// again, its amounts and dates in the reader's formats. A title a person
// or a model wrote matches none of them and stays exactly as written:
// nothing here calls a model.
//
// What each writer writes is pinned to the catalogue's English in
// title-words.test.ts. Server only: it holds every catalogue.

import { sayer } from "../crm/say";
import { dayMonthYear, intlNumber } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";
import { oneStop } from "../i18n/punctuation";
import { trFor } from "../i18n/server-tr";
import { dayAgain, matchStored, moneyAgain, plainValue, readStored } from "../i18n/stored";
import { knowledgeSummaryWords } from "../support-desk/words";
import { supplierIn } from "../watch/line";
import { clockIn, logWords, weekdayList } from "../watch/words";

/** Placeholders a title could split two ways, held to what the writers put there. */
const SHAPES = {
  cost: "prices to be confirmed by the supplier|(?:(?!, ).)+? at the prices on file(?: for .+)?",
  count: "\\d+",
  days: "\\d+",
  weeks: "\\d+",
  quantity: "\\d+",
  date: "\\d{4}-\\d{2}-\\d{2}",
} as const;

const campaigns = sayer("customersWords", [
  "campaign.fallback",
  "campaign.summary.winback",
  "campaign.summary.vip",
  "campaign.summary.cart",
]);
const siteChanges = sayer("siteWords", ["change.summary"]);

/** "3 lines", "40 × Blue Mug", "€120.00 at the prices on file": a purchase order's parts. */
function part(raw: string, locale: AppLocale): string {
  const tr = trFor(locale, "queueWords");
  return readStored(
    raw,
    "queueWords.titlePart",
    (k, v) => tr(`titlePart.${k}`, v),
    (name, v) =>
      name === "money"
        ? moneyList(v, locale)
        : name === "count"
          ? plainValue(name, v)
          : part(v, locale),
    { count: "\\d+" },
  );
}

/** One amount, or one per currency ("€120.00 + $40.00"). */
const moneyList = (raw: string, locale: AppLocale) =>
  raw
    .split(" + ")
    .map((m) => moneyAgain(m, locale))
    .join(" + ");

function value(
  name: string,
  raw: string,
  locale: AppLocale,
  names: readonly string[],
): string | number {
  const watch = { tr: trFor(locale, "watchWords"), locale };
  switch (name) {
    case "money":
      return moneyList(raw, locale);
    case "roas":
    case "points": {
      const m = /^-?\d+(?:\.(\d+))?$/.exec(raw);
      return m ? intlNumber(Number(raw), m[1]?.length ?? 0, locale) : raw;
    }
    case "date":
      return dayMonthYear(raw, locale);
    case "day":
      return dayAgain(raw, locale);
    case "time":
      return clockIn(raw, watch);
    case "weekdays":
      return weekdayList(raw, locale);
    case "supplier":
      return supplierIn(raw, locale);
    case "stage": {
      const key = matchStored(raw, "pipeline.stageInline")?.key;
      return key ? trFor(locale, "pipeline")(`stageInline.${key}`) : raw;
    }
    case "items":
    case "cost":
      return part(raw, locale);
    case "names":
      // The names are split only when they are known: one may hold a comma or an "and".
      return names.length > 1 && `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` === raw
        ? new Intl.ListFormat(intlTag(locale), { type: "conjunction" }).format(names)
        : raw;
    case "line":
      return logWords(raw, watch);
    // Names, titles and numbers written as words: exactly as they are.
    case "name":
    case "first":
    case "second":
    case "title":
    case "photo":
    case "hook":
    case "offer":
    case "channel":
    case "who":
    case "number":
    case "platform":
    case "zone":
      return raw;
    default:
      return plainValue(name, raw);
  }
}

/** The names of the items a stock email shows, when the proposal keeps them. */
function stockNames(detail: unknown): string[] {
  const stock = (detail as { stock?: unknown } | null | undefined)?.stock;
  if (!Array.isArray(stock)) return [];
  return stock.flatMap((s) => {
    const name = (s as { name?: unknown } | null)?.name;
    return typeof name === "string" ? [name] : [];
  });
}

/**
 * A proposal's own title in `locale`: ScaleX's said again, anyone else's as
 * written; null when it has none (the email then says "A proposal").
 */
export function titleIn(
  action: { summary?: unknown; detail?: unknown } | null,
  locale: AppLocale,
): string | null {
  const summary = typeof action?.summary === "string" ? action.summary.trim() : "";
  if (summary === "") return null;
  if (locale === "en") return summary;
  for (const said of [
    campaigns.say(summary, trFor(locale, "customersWords"), locale),
    knowledgeSummaryWords(summary, trFor(locale, "supportWords"), locale),
    siteChanges.say(summary, trFor(locale, "siteWords"), locale),
  ]) {
    if (said !== summary) return oneStop(said, locale);
  }
  const m = matchStored(summary, "queueWords.title", SHAPES);
  if (!m) return summary;
  const names = stockNames(action?.detail);
  const values = Object.fromEntries(
    Object.entries(m.values).map(([name, raw]) => [name, value(name, raw, locale, names)]),
  );
  // A watch line that can't be said again keeps the whole title as written.
  if (m.key === "investigate" && values.line === m.values.line) return summary;
  return oneStop(trFor(locale, "queueWords")(`title.${m.key}`, values), locale);
}
