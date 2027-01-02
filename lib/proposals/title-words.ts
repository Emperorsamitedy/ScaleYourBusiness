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

import { planSentence } from "../content/plan-lines";
import { UNNAMED_OFFER, platformName } from "../content/shown-words";
import { sayer } from "../crm/say";
import { dayMonthYear, intlNumber } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";
import { oneStopTr } from "../i18n/punctuation";
import { trFor } from "../i18n/server-tr";
import type { Tr } from "../i18n/tr";
import type { StoredMatch } from "../i18n/stored";
import { dayAgain, matchStored, moneyAgain, plainValue, readStored } from "../i18n/stored";
import { englishStock } from "../stock/words";
import { knowledgeSummaryWords } from "../support-desk/words";
import { clockIn, logWords, weekdayList } from "../watch/words";

/** Placeholders a title could split two ways, held to what the writers put there. */
const SHAPES = {
  cost: "prices to be confirmed by the supplier|(?:(?!, ).)+? at the prices on file(?: for .+)?",
  count: "\\d+",
  days: "\\d+",
  weeks: "\\d+",
  quantity: "\\d+",
  date: "\\d{4}-\\d{2}-\\d{2}",
  from: "\\d{4}-\\d{2}-\\d{2}",
  to: "\\d{4}-\\d{2}-\\d{2}",
} as const;

const words = (locale: AppLocale, namespace: string) => oneStopTr(trFor(locale, namespace));

/** What a supplier with no name on file is called in a stored title (lib/stock/cover-load). */
const UNNAMED_SUPPLIER = englishStock().tr("lead.yourSupplier");

const campaigns = sayer("customersWords", [
  "campaign.fallback",
  "campaign.summary.winback",
  "campaign.summary.winbackEarlier",
  "campaign.summary.vip",
  "campaign.summary.cart",
]);
const siteChanges = sayer("siteWords", ["change.summary"], {
  // The page's own words, now and after: exactly as they stand, even a bare number or a day.
  format: (name, raw) => (name === "find" || name === "replace" ? raw : undefined),
});

/** "3 lines", "40 × Blue Mug", "€120.00 at the prices on file": a purchase order's parts. */
function part(raw: string, locale: AppLocale): string {
  const tr = words(locale, "queueWords");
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

/** "Your main offer" inside a sentence. */
const midSentence = (said: string) => said.charAt(0).toLowerCase() + said.slice(1);

function value(
  name: string,
  raw: string,
  locale: AppLocale,
  names: readonly string[],
): string | number {
  const watch = { tr: words(locale, "watchWords"), locale };
  switch (name) {
    case "money":
      return moneyList(raw, locale);
    case "roas":
    case "points": {
      const m = /^-?\d+(?:\.(\d+))?$/.exec(raw);
      return m ? intlNumber(Number(raw), m[1]?.length ?? 0, locale) : raw;
    }
    case "date":
    case "from":
    case "to":
      return dayMonthYear(raw, locale);
    case "day":
      return dayAgain(raw, locale);
    case "time":
      return clockIn(raw, watch);
    case "weekdays":
      return weekdayList(raw, locale);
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
    case "who":
    case "supplier":
    case "number":
    case "platform":
    case "zone":
      return raw;
    case "offer":
      return raw === UNNAMED_OFFER ? midSentence(words(locale, "queueWords")("plan.offer")) : raw;
    case "channel":
      return platformName(raw) ?? raw;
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

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * A title cut to fit a request (lib/assistant/proposal), in full again when
 * the proposal keeps the whole of it.
 */
function wholeTitle(summary: string, detail: Record<string, unknown>): string {
  const whole = detail.requested_change;
  return summary.endsWith("…") &&
    typeof whole === "string" &&
    whole.startsWith(summary.slice(0, -1))
    ? whole
    : summary;
}

/**
 * The title's parts, where its words alone could be split two ways: an item
 * called "Honey from Tihany" is not honey from a supplier Tihany. The names
 * the proposal keeps settle it; null when they don't, and nothing is guessed.
 */
function settled(m: StoredMatch, detail: Record<string, unknown>): StoredMatch | null {
  const { name = "", supplier } = m.values;
  if (m.key === "reorder" || m.key === "reorderFrom") {
    const said = supplier === undefined ? name : `${name} from ${supplier}`;
    const item = record(detail.stock).name;
    const bare = { ...m, key: "reorder", values: { quantity: m.values.quantity!, name: said } };
    if (item === said || !said.includes(" from ")) return bare;
    if (typeof item !== "string" || !said.startsWith(`${item} from `)) return null;
    const who = said.slice(`${item} from `.length);
    const values = { ...bare.values, name: item };
    // A supplier with no name on file adds nothing to the note.
    return who === UNNAMED_SUPPLIER
      ? { key: "reorder", values }
      : { key: "reorderFrom", values: { ...values, supplier: who } };
  }
  if (m.key === "itemRename" && name.includes("” to “")) {
    const { from, to } = record(detail.calendar_edit);
    const known = typeof from === "string" && typeof to === "string";
    return known && `${from}” to “${to}` === `${m.values.title}” to “${name}`
      ? { ...m, values: { title: from, name: to } }
      : null;
  }
  return m;
}

/** What a website change says of itself (lib/site/change), held to its catalogue. */
const siteLines = sayer("siteWords", [
  "change.rationale.manual",
  "change.rationale.engine",
  "change.assumption.platform",
  "change.assumption.baseline",
  "change.case.base",
  "change.case.downside",
  "change.case.upside",
  "change.case.breakeven",
  "change.reverse.manual",
  "change.reverse.engine",
]);

/** What a win-back says of its outcomes (lib/crm/segment-proposals); the last is how it was worded once. */
const campaignCases = sayer("customersWords", [
  "campaign.case.winbackBase",
  "campaign.case.downside",
  "campaign.case.winbackUpside",
  "campaign.case.winbackUpsideUnknown",
  "campaign.case.winbackUpsideEarlier",
]);

/** `node` with the named texts said again, wherever they sit in it; the rest is the same object. */
function sayNamed(node: unknown, names: ReadonlySet<string>, say: (s: string) => string): unknown {
  if (Array.isArray(node)) return node.map((x) => sayNamed(x, names, say));
  if (typeof node !== "object" || node === null) return node;
  return Object.fromEntries(
    Object.entries(node).map(([k, v]) => [
      k,
      typeof v === "string" ? (names.has(k) ? say(v) : v) : sayNamed(v, names, say),
    ]),
  );
}
/**
 * A website change's stored sentence in the plain words a screen shows
 * ("change.shown"): what is stored, and what an email or the engine reads,
 * stays as written. Null when it is not one of ScaleX's own.
 */
function shownSiteLine(line: string, tr: Tr): string {
  const said = siteLines.parse(line);
  return said ? tr(said.key.replace(/^change\./, "change.shown."), said.values) : line;
}

/**
 * The short title of a website change: which page's text changes. The words
 * now and after stay whole in its detail, and every screen shows them beside
 * the answer. Null when the proposal does not keep both.
 */
function shownSiteTitle(detail: unknown, tr: Tr): string | null {
  const { url, find, replace } = record(detail);
  if (typeof url !== "string" || typeof find !== "string" || typeof replace !== "string")
    return null;
  try {
    const { pathname } = new URL(url);
    const page = pathname === "/" ? tr("change.shown.home") : decodeURI(pathname);
    return tr("change.shown.summary", { page });
  } catch {
    return null;
  }
}
const CASE_LINES: ReadonlySet<string> = new Set(["statement", "breakeven_condition"]);
const WAY_BACK: ReadonlySet<string> = new Set(["if_you_change_your_mind"]);

interface Said {
  module?: string;
  /** Stored as JSON, so read as anything; one with no title is left as it is. */
  action: unknown;
  scenario?: unknown;
  reversibility?: unknown;
}

/**
 * A proposal as a screen reads it: its title in `locale`, and for a website
 * change, a win-back email or a content plan the sentences ScaleX wrote about it. Everything else, and any words
 * of a person's or a model's, as stored. For the read routes only: nothing
 * said here is ever written back.
 */
export function proposalIn<P extends Said>(proposal: P, locale: AppLocale): P {
  const action = record(proposal.action);
  const title = titleIn(action, locale);
  if (title === null) return proposal;
  if (proposal.module !== "site") {
    const other = { ...proposal, action: { ...action, summary: title } as P["action"] };
    if (proposal.module === "crm" && proposal.scenario !== undefined) {
      const crm = words(locale, "customersWords");
      const say = (line: string) => campaignCases.say(line, crm, locale);
      other.scenario = sayNamed(proposal.scenario, CASE_LINES, say) as P["scenario"];
    }
    if (proposal.module === "content") {
      // Also in English: what a plan before 2027 said of itself is said in today's words.
      const queue = words(locale, "queueWords");
      const say = (line: string) => planSentence(line, queue);
      const detail = record(action.detail);
      if (typeof detail.rationale === "string") {
        other.action = {
          ...action,
          summary: title,
          detail: { ...detail, rationale: say(detail.rationale) },
        } as P["action"];
      }
      if (proposal.scenario !== undefined)
        other.scenario = sayNamed(proposal.scenario, CASE_LINES, say) as P["scenario"];
      if (proposal.reversibility !== undefined)
        other.reversibility = sayNamed(proposal.reversibility, WAY_BACK, say) as P["reversibility"];
    }
    return other;
  }
  const tr = words(locale, "siteWords");
  // Only a title ScaleX wrote is shortened: a person's own stays as written.
  const own = siteChanges.parse(String(action.summary).trim()) !== null;
  const read = {
    ...action,
    summary: (own ? shownSiteTitle(action.detail, tr) : null) ?? title,
  };
  const said = { ...proposal, action: read as P["action"] };
  const say = (line: string) => shownSiteLine(line, tr);
  const { rationale } = record(action.detail);
  if (typeof rationale === "string") {
    said.action = {
      ...read,
      detail: { ...record(action.detail), rationale: say(rationale) },
    } as P["action"];
  }
  said.scenario = sayNamed(proposal.scenario, CASE_LINES, say) as P["scenario"];
  said.reversibility = sayNamed(proposal.reversibility, WAY_BACK, say) as P["reversibility"];
  return said;
}

/**
 * A proposal's own title in `locale`: ScaleX's said again, anyone else's as
 * written; null when it has none (the email then says "A proposal").
 */
export function titleIn(
  action: { summary?: unknown; detail?: unknown } | null,
  locale: AppLocale,
): string | null {
  const stored = typeof action?.summary === "string" ? action.summary.trim() : "";
  if (stored === "") return null;
  const detail = record(action?.detail);
  const whole = wholeTitle(stored, detail);
  // How a win-back was worded once: said in today's words, in English too.
  const once = campaigns.parse(whole);
  const summary =
    once?.key === "campaign.summary.winbackEarlier"
      ? words("en", "customersWords")("campaign.summary.winback", {
          count: Number(once.values.n),
          n: String(once.values.n),
        })
      : whole;
  // A platform is stored by its code ("cut for instagram"): said by its name.
  if (locale === "en") {
    return summary
      .replace(/(, cut for )([a-z][a-z_ ]*)$/, (_, cut: string, channel: string) =>
        cut.concat(platformName(channel) ?? channel),
      )
      .replace(
        /^(A shot list for )the flagship(?=: )/,
        (_, lead: string) => lead + midSentence(words("en", "queueWords")("plan.offer")),
      );
  }
  for (const said of [
    campaigns.say(summary, words(locale, "customersWords"), locale),
    knowledgeSummaryWords(summary, words(locale, "supportWords"), locale),
    siteChanges.say(summary, words(locale, "siteWords"), locale),
  ]) {
    if (said !== summary) return said;
  }
  const read = matchStored(summary, "queueWords.title", SHAPES);
  const m = read && settled(read, detail);
  if (!m) return summary;
  const names = stockNames(action?.detail);
  const values = Object.fromEntries(
    Object.entries(m.values).map(([name, raw]) => [name, value(name, raw, locale, names)]),
  );
  // A watch line that can't be said again keeps the whole title as written.
  if (m.key === "investigate" && values.line === m.values.line) return summary;
  return words(locale, "queueWords")(`title.${m.key}`, values);
}
