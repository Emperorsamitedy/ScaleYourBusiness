// The free check's third block: what a website says to anyone who opens it
// (TASKS-TEDI 7). At most four pages, once, and a few of the front page's
// links; plain code, no model.
//
// Reading follows the competitor reader (lib/competitors/read): every hop
// through the guarded fetcher (lib/site/fetch: resolved once, private
// addresses refused, redirects vetted again, bytes and time capped), GET
// only, robots.txt read first and obeyed. A page that signs in, a cart and
// a checkout are never opened (rule 30, lib/site/audit/links).
//
// What is said is of two kinds. A certain fact is on the page or in its
// answer: "noindex", no https, a link to a page that is gone, no phone
// setting. A "we didn't see" is said only when everything that could hold
// it was read whole and nothing even like it is there. In doubt, nothing is
// said: a page that is only a robot check, a forward or a script's empty
// shell is not the page people see, so nothing is said of it at all.
//
// The address is anyone's, so the page may be made to hurt: every page goes
// through tidyHtml (lib/site/tidy) before any pattern reads it.
//
// Nothing is kept: no address, no page, no name reaches a row or a log. An
// address that is private, unknown or mistyped gets one and the same answer,
// so the box can't be used to look around a network.

import { domainToUnicode } from "node:url";
import entryFile from "../../specs/entry-v2.json";
import checksSpec from "../../specs/customer-checks-v1.json";
import type { SeenOffer } from "../competitors/extract";
import type { PageOutcome } from "../competitors/read";
import { READ_CAPS, normalizePageUrl, readListedPages } from "../competitors/read";
import type { RobotsRules } from "../competitors/robots";
import { addressIn, socialOf } from "../presence/detect";
import {
  fold,
  pageKey,
  pageLinks,
  safeDecode,
  visibleText,
  type PageLink,
} from "../site/audit/links";
import type { FetchedPage, PageFetcher } from "../site/fetch";
import { SiteFetchError, createGuardedFetcher } from "../site/fetch";
import { tidyHtml } from "../site/tidy";

export const SITE_SPEC = entryFile.site;

/** robots.txt groups that name "SYB" speak to this reader too. */
export const CHECK_USER_AGENT =
  "SYB-Check/1.0 (reads a website once, when it is typed into our free check; honours robots.txt)";

type Platform = "Facebook" | "Instagram" | "TikTok";
const PLATFORM = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" } as const;

function platformOf(url: URL): Platform | null {
  const kind = socialOf(url.hostname);
  return kind && PLATFORM[kind];
}

/** The site forwards to its page on a social platform, which is not opened. */
export class LeadsToSocial extends Error {
  constructor(readonly platform: Platform) {
    super("it leads to a social page");
    this.name = "LeadsToSocial";
  }
}

/** Stops a redirect before a social page is opened. */
export function refuseSocial(next: URL): void {
  const platform = platformOf(next);
  if (platform) throw new LeadsToSocial(platform);
}

const liveFetcher: PageFetcher = createGuardedFetcher({
  userAgent: CHECK_USER_AGENT,
  timeoutMs: SITE_SPEC.hop_timeout_ms,
  maxBytes: READ_CAPS.max_bytes,
  onRedirect: refuseSocial,
});

export type SiteFactCode =
  "noindex" | "insecure" | "dead_link" | "no_viewport" | "hours" | "prices";

export interface SiteFact {
  code: SiteFactCode;
  /** The page it was seen on; for a dead link, where the link leads. */
  url: string;
  /** A dead link's own words. */
  text?: string;
}

export interface SitePrice {
  name: string;
  amount_minor: number;
  currency: string;
  from: boolean;
}

export type SiteReading =
  | {
      status: "read";
      host: string;
      pages: number;
      facts: SiteFact[];
      /** What was looked for and could be judged: named when nothing is wrong. */
      looked: SiteFactCode[];
      prices: SitePrice[];
    }
  | { status: "social"; platform: Platform }
  | { status: "failed"; host: string; why: "slow" | "refused" | "built" | "unreachable" };

/** Pure: the name an address is said by: no www, its own letters. */
const hostOf = (url: URL): string | null => addressIn(domainToUnicode(url.hostname));

/** Pure: a typed address as the one to open and the name to say, or null when it is no web address. */
export function siteAddress(raw: string): { url: string; host: string } | null {
  if (raw.length > 300) return null;
  const normal = normalizePageUrl(raw);
  if (normal === null) return null;
  const url = new URL(normal);
  const host = hostOf(url);
  if (host === null) return null;
  url.protocol = "https:";
  return { url: url.href, host };
}

/* ── what a page says ── */
// Everything here takes a page as tidyHtml leaves it.

const GARBLED = "\uFFFD";
/** Letters lost in decoding, or a code nobody would write on a page. */
const UNREADABLE = /\uFFFD|&#?\w+;/;

const folded = (s: string): string => fold(s).toLowerCase();

/** One attribute of one tag. */
function attr(tag: string, name: string): string | null {
  const m = new RegExp(`[\\s"'/]${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
}

const metas = (html: string): string[] => html.match(/<meta\b[^>]*>/gi) ?? [];

/** Pure: whether the front page, or its answer's headers, asks search engines to leave it out. */
export function asksNotToBeListed(html: string, headers: Record<string, string>): boolean {
  // Rule by rule: "max-image-preview: none" is about pictures, not about being listed.
  const hides = (rule: string) => /^\s*(?:noindex|none)\s*$/i.test(rule);
  for (const tag of metas(html)) {
    if (!/^(?:robots|googlebot)$/i.test(attr(tag, "name")?.trim() ?? "")) continue;
    if ((attr(tag, "content") ?? "").split(",").some(hides)) return true;
  }
  // "X-Robots-Tag: otherbot: noindex" speaks to that robot alone.
  let agent: string | null = null;
  for (const part of (headers["x-robots-tag"] ?? "").split(",")) {
    const named = /^\s*([a-z0-9_-]+)\s*:\s*(.*)$/i.exec(part);
    const isAgent = named !== null && !/^(unavailable_after|max-)/i.test(named[1]!);
    if (isAgent) agent = named[1]!.toLowerCase();
    if ((agent === null || agent === "googlebot") && hides(isAgent ? named[2]! : part)) return true;
  }
  return false;
}

/** Pure: whether the page's head was read whole and sets no width for phones. */
export function lacksPhoneSetting(html: string): boolean {
  return (
    /<\/head\s*>|<body\b/i.test(html) &&
    !metas(html).some((tag) => attr(tag, "name")?.trim().toLowerCase() === "viewport")
  );
}

/** A longer wait is a page that reloads or a slide show, not a forward. */
const FORWARD_SECONDS = 10;

/** Pure: the other page this one sends its visitors to by itself (a meta refresh), or null. */
export function forwardsTo(html: string, pageUrl: string): URL | null {
  for (const tag of metas(html)) {
    if (attr(tag, "http-equiv")?.trim().toLowerCase() !== "refresh") continue;
    const m = /^\s*([\d.]+)\s*[;,]\s*(?:url\s*=)?\s*["']?([^"']+)/i.exec(
      (attr(tag, "content") ?? "").replace(/&amp;/g, "&").replace(/&#39;|&quot;/g, "'"),
    );
    if (!m || Number(m[1]) > FORWARD_SECONDS || !URL.canParse(m[2]!.trim(), pageUrl)) continue;
    const to = new URL(m[2]!.trim(), pageUrl);
    if (/^https?:$/.test(to.protocol) && pageKey(to) !== pageKey(new URL(pageUrl))) return to;
  }
  return null;
}

/** What a visitor could read on a page, pictures' own descriptions included. */
function readable(html: string): string {
  const said = html.matchAll(/\b(?:alt|title)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi);
  const alts = [...said].map((m) => m[1] ?? m[2]);
  return `${visibleText(html)}\n${alts.join("\n")}`.replace(/[^\S\n]+/g, " ");
}

/** What the patterns below read: wide letters and digits ("￥３０") made plain, small letters, no accents. */
const plainText = (html: string): string =>
  folded(readable(html).normalize("NFKC")).replace(NEITHER, " ");

/** A link and its words, when nothing is inside but words. */
const LINK = /<a\b[^>]*>[^<]*<\/a>/gi;
/** The same without the page's links: "Árlista" in a menu is not a price list. */
const besideLinks = (html: string): string => plainText(html.replace(LINK, " "));

/** Pure: whether everything on the page could be read: long enough, whole, in letters we know, nothing framed in. */
export function wholePage(html: string): boolean {
  const framed = (html.match(/<iframe\b[^>]*>/gi) ?? []).some(
    (tag) => !/google\.[a-z.]+\/maps|maps\.google|youtube|vimeo/i.test(tag),
  );
  return (
    !framed &&
    !html.includes(GARBLED) &&
    /<\/html\s*>\s*$/i.test(html) &&
    visibleText(html).length >= SITE_SPEC.min_page_chars
  );
}

/**
 * How sure it is that a page shows something. "there" is enough to say so;
 * "maybe" is enough to say nothing; only "none" lets "we didn't see" be said.
 */
export type Evidence = "there" | "maybe" | "none";

/** Any of these words, each whole; "word*" is the start of one. All matched on folded text. */
const words = (list: string): string =>
  `(?<!\\p{L})(?:${folded(list)
    .trim()
    .split(/\s*\|\s*/)
    .map((w) => (w.endsWith("*") ? w.slice(0, -1) : `${w}(?!\\p{L})`))
    .join("|")})`;

const TIME = String.raw`(?<![\d.,/+])(?:[01]?\d|2[0-4])(?:\s?[:.h]?\s?[0-5]\d)?(?!\d)`;
const TIME_UNIT = String.raw`(?:h|uhr|ora\p{L}*|am|pm|a\.\s?m\.?|p\.\s?m\.?|heures?|horas?|час\p{L}*|утра|вечера)(?!\p{L})`;
const UNTIL = String.raw`\s?-?\s?(?:[-–—−‐‑―]|(?:to|till?|until|bis|a|al|hasta|jusqu.?a|tol|до)(?!\p{L})|[至到])\s?(?:下午|晚上)?`;
const RANGE = `(?:${TIME}\\s?oratol\\s?|${TIME}\\s?(?:-?${TIME_UNIT}|[点點时時])?${UNTIL})${TIME}`;
const HOURS_WORD = words(
  [
    "nyitva* | nyitunk | nyit | nyitas* | zarva* | zarunk | zar | zaras* | open | opens | opening | openings | hours | closed | closes",
    "geoffnet | offnen | offnungs* | oeffnungs* | geschlossen | schliess* | abierto | abrimos | abre | cerrado | cerramos | cierra | horario* | apertura*",
    "ouvert* | ouvr* | ferme* | horaire* | открыт* | открыва* | закрыт* | закрыва* | работаем | работает | часы работы | режим | график",
  ].join(" | "),
);
const DAY_WORD = words(
  [
    "hetf* | kedd* | szerda* | szerdan | csutort* | pentek* | szombat* | vasarnap* | hetveg* | naponta | minden nap* | hetkoznap* | munkanap* | egesz evben",
    "montag* | dienstag* | mittwoch* | donnerstag* | freitag* | samstag* | sonntag* | wochenend* | taglich | jeden tag | werktag* | ganzjahrig",
    "monday* | tuesday* | wednesday* | thursday* | friday* | saturday* | sunday* | weekend* | daily | every day | 7 days | weekday* | all year",
    "lunes | martes | miercoles | jueves | viernes | sabado* | domingo* | fin de semana | todos los dias | cada dia | a diario | todo el ano",
    "lundi* | mardi* | mercredi* | jeudi* | vendredi* | samedi* | dimanche* | week-end* | tous les jours | chaque jour | toute l.annee",
    "понедельник* | вторник* | сред* | четверг* | пятниц* | суббот* | воскресен* | выходн* | ежедневно | каждый день | будн* | круглый год",
  ].join(" | "),
);
/** Short days are words of their own too ("mi" is "we"), so they count in pairs: "H-P", "Mo bis Fr". */
const SHORT_DAY =
  "(?:mo|di|mi|do|fr|sa|so|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun|h|k|sze|cs|p|szo?|v|l|m|x|j|s|d|lun|mar|mie|mer|jue|jeu|vie|ven|sab|sam|dom|dim|пн|вт|ср|чт|пт|сб|вс)";
const DAY_PAIR = `(?<!\\p{L})${SHORT_DAY}\\.?\\s?(?:[-–—+,/&]|bis|und|to|and|a|au|y|et|до|и)\\s?${SHORT_DAY}(?!\\p{L})`;
const DAY_HAN = "周[一二三四五六日天]|星期[一二三四五六日天]?|每天|每日|工作日|营业(?:时间)?";
const DAYPART = words(
  "reggel* | este* | delig | delutan* | ejfel* | hajnal* | morgens | abends | mittags | noon | midnight | morning | evening | mediodia | manana | tarde | noche | midi | soir | matin | minuit | утра | вечера | полуноч* | полудня",
);
/** For folded text only: small letters, no accents. */
const re = (source: string) => new RegExp(source, "u");

const MONEY = String.raw`(?:[€£$₽¥元]|(?:ft|forint\p{L}*|huf|eur|euros?|gbp|usd|chf|franken|zł|pln|kč|kc|czk|руб\p{L}*|lei|kr)(?!\p{L}))`;

/** Always open, said without a figure. */
const ALWAYS = words(
  [
    "ejjel-nappal* | ejjel nappal* | egesz nap* | all day | all-day | around the clock | round the clock | day and night",
    "ganztag* | tag und nacht | durchgehend | todo el dia | dia y noche | toute la journee | jour et nuit | en continu | sans interruption",
    "весь день | целый день | день и ночь | круглые сутки | круглосуточн*",
  ].join(" | "),
);
const WHEN = `(?:${HOURS_WORD}|${DAY_WORD}|${DAY_PAIR}|${DAY_HAN})`;

/**
 * Hours, said as hours, in two ways. Right beside a day or an opening word,
 * any range that nothing follows, so that "szombaton 10-12 évesek" are not
 * hours; near one, a range written as times ("9:00-18:00", "9 bis 18 Uhr").
 */
const HOURS_THERE = (() => {
  const clock = String.raw`(?<![\d.,/+])(?:[01]?\d|2[0-4])(?:\s?:\s?[0-5]\d|\s?h\s?[0-5]\d|\s00)(?!\d)`;
  const unit = `\\s?(?:-?${TIME_UNIT}|[点點时時])`;
  const asTimes = [
    `${clock}(?:${unit})?${UNTIL}${TIME}`,
    `${TIME}(?:${unit})?${UNTIL}${clock}`,
    String.raw`${TIME}(?:${unit})?${UNTIL}${TIME}\s?(?:uhr|am|pm|a\.\s?m\.?|p\.\s?m\.?|утра|вечера)(?!\p{L})`,
    `${TIME}(?:\\s?oratol\\s?|${unit}${UNTIL})${TIME}${unit}`,
  ].join("|");
  const hour = String.raw`(?<![\d.,/+])(?:[01]?\d|2[0-4])(?:\s?[:.h]\s?[0-5]\d|\s[0-5]\d)?(?!\d)`;
  const range = `${hour}(?:${unit})?${UNTIL}${hour}`;
  const more = String.raw`(?:[\s,;/]{1,3}(?:(?:es|und|and|y|et|и)\s)?${range})*`;
  const ends = String.raw`(?!\s?(?:${MONEY}|%))(?=(?:${unit})?\s?(?:-ig|$|\n|[^\p{L}\d\s.%-]|\.(?!\s?[\p{L}\d])|(?=\p{L}{2})${SHORT_DAY}(?!\p{L})|${WHEN}))`;
  const beside = String.raw`${WHEN}\p{L}*\.?[^\p{L}\d]{0,6}(?:(?:von|from|de|du|с)\s)?`;
  return [
    `(${beside})${range}${more}${ends}`,
    `(${WHEN}[^]{0,60}?)(?:${asTimes})(?!\\s?(?:${MONEY}|%))`,
  ].map((source) => new RegExp(source, "gu"));
})();
const HOURS_MAYBE = [
  re(`${WHEN}[^]{0,60}?${RANGE}`),
  re(ALWAYS),
  /全天|全年无休|昼夜/,
  re(`${WHEN}[^\\n]{0,40}?(?:${HOURS_WORD}|${DAYPART}|开门|关门|开放)`),
  re(
    `(?:${HOURS_WORD}|${DAYPART}|开门|关门|开放)[^\\n]{0,40}?(?:${DAY_WORD}|${DAY_PAIR}|${DAY_HAN})`,
  ),
  /(?<!\d)\d{1,2}:\d{2}(?!\d)/, // any clock time
  re(`(?<![\\d.,])\\d{1,2}(?:\\s?h\\s?\\d{2}(?!\\d)|\\s?-?${TIME_UNIT}|\\s?[点點时時])`),
  /non-?\s?stop|24\s?\/\s?7|\b0\s?[-–]\s?24|24 hours|круглосуточно|rund um die uhr|24小时/i,
  re(`(?:${HOURS_WORD}|营业)(?:[^]{0,60}?\\d|[^\\n]{0,25}?${DAYPART})`),
  re(`(?:\\d[^]{0,60}?|${DAYPART}[^\\n]{0,25}?)(?:${HOURS_WORD}|营业)`),
  re(`${TIME}[^\\d\\n]{1,25}${TIME}`), // two that could be hours, close together
];

const OTHER_MONEY = words(
  "euro* | pounds* | font | dollar* | sfr | fr | franc* | frank | zl | zlot* | koron* | korun* | ron | sek | dkk | nok | rub* | р | rmb | лв | лев* | lv | bgn | lev* | kn | hrk | rsd | din | грн | tl",
);
/** An amount with its money: "1 800 Ft", "3500,- Ft", "€ 4.50". */
const AMOUNT = re(
  `\\d[.,]?[-–—]{0,2}\\s?${MONEY}|(?:[€£$¥]|(?<!\\p{L})(?:eur|huf|chf|gbp|usd))\\s?\\d`,
);
const PRICES_MAYBE = [
  re(`\\d[^\\d\\n]{0,10}?(?:${MONEY}|${OTHER_MONEY}|[块₴₺円])`),
  re(`(?:${MONEY}|${OTHER_MONEY})\\s?\\d`),
  /\d[.,]\s?[-–—](?!\d)/, // "1800,-"
  re(words("forint* | euro | euros | рубл*")), // "ötszáz forint"
];
/** A figure its own words make a price: "ab 45", "45-től", "5 ezer". */
const FIGURE_PRICED = re(
  [
    `${words("ab | from | desde | des | a partir de | от | csak | csupan | mindossze | nur | solo | only | just | seulement | только")}\\s\\d`,
    "\\d\\s?-?(?:tol|ert)(?!\\p{L})",
    "\\d\\s?(?:ezer|tausend|tsd|mil(?!\\p{L})|mille(?!\\p{L})|тыс|[千万])",
  ].join("|"),
);

/** A phone number, a date or a registration number is neither hours nor a price. */
const NEITHER = new RegExp(
  [
    String.raw`\+\d{1,3}(?:[ /().-]{0,2}\d){7,9}`,
    String.raw`(?<!\d)0\d([ .-])\d{2}(?:\1\d{2}){3}(?!\d)`,
    String.raw`(?<!\d)(?:\d{8}-\d-\d{2}|\d{2}-\d{2}-\d{6})(?!\d)`, // Hungarian tax and company numbers
    String.raw`(?<!\d)06[ /-]?\(?\d{1,2}\)?[ /-]\d{3}[ -]?\d{3,4}`,
    String.raw`(?<!\d)(?:19|20)\d{2}[./-]\s?\d{1,2}[./-]\s?\d{1,2}`,
    String.raw`(?<!\d)\d{1,2}[./-]\s?\d{1,2}[./-]\s?(?:19|20)\d{2}(?!\d)`,
  ].join("|"),
  "g",
);
const AMOUNTS = new RegExp(`\\d[\\d\\s.,]{0,12}[-–—]?\\s?${MONEY}|\\d+\\s?%`, "gu");

const HOURS_WORDS = new RegExp(`${HOURS_WORD}\\p{L}*`, "gu");

/** An opening word inside a sentence ("Nyitva kilenctől hatig"), not alone as a heading or a link. */
function opensInWords(text: string): boolean {
  return text.split(/[\n|•·]/).some((part) => {
    const left = part.replace(HOURS_WORDS, " ");
    return left !== part && (left.match(/\p{L}{2,}/gu)?.length ?? 0) > 1;
  });
}

/** Opening hours for machines, filled in: a mark-up name on an empty box is only a hint. */
const HOURS_IN_DATA =
  /\bitemprop\s*=\s*["']?openingHours|"openingHours(?:Specification)?"\s*:\s*(?:"[^"]|\{|\[\s*(?:"[^"]|\{))/i;

/** Pure: how sure it is that the page shows opening hours. */
export function hoursOn(html: string): Evidence {
  const text = plainText(html);
  if (HOURS_IN_DATA.test(html) || HOURS_THERE.some((p) => text.search(p) !== -1)) return "there";
  const rest = text.replace(AMOUNTS, " ");
  const maybe =
    /openingHours/i.test(html) ||
    HOURS_MAYBE.some((p) => p.test(rest)) ||
    opensInWords(besideLinks(html));
  return maybe ? "maybe" : "none";
}

/** Figures that are no price, beside NEITHER: times, shares, and years that say they are years. */
const NOT_PRICES = new RegExp(
  [
    String.raw`(?<!\d)(?:[01]?\d|2[0-4])(?:\s?:\s?\d{2}|\s?h\s?\d{2}|\s?-?${TIME_UNIT}|\s?[点點时時])(?!\d)`,
    String.raw`\d+\s?%`,
    String.raw`(?:©|\(c\)|copyright)\s*(?:19|20)\d{2}(?:\s?[-–]\s?(?:19|20)\d{2})?(?!\d)`,
    String.raw`(?<!\d)(?:19|20)\d{2}(?:\s?©|-?(?:ban|ben)(?!\p{L})|\s?年)`,
  ].join("|"),
  "gu",
);
const FIGURE = /(?<!\d)\d{1,3}(?:[ .,]\d{3})+(?!\d)|\d+(?:[.,]\d{1,2}(?!\d))?/g;

/** A line that reads as an address: a postcode, or a street's own word. Its last figure is a house number. */
const ADDRESS_LINE = re(
  `(?<!\\d)\\d{4,6}(?!\\d)|${words("utca* | utja | ut | ter | tere | korut* | setany | koz | krt | u | street | st | road | rd | avenue | ave | lane | square | platz | allee | weg | rue | place | bd | boulevard | calle | c/ | avenida | avda | plaza | paseo | ул | улица | пр | проспект | пер | наб | д | дом")}|(?:stra(?:ss|ß)e|str\\.?|gasse|platz|weg)\\s\\d|[路街号號]`,
);

/**
 * Pure: figures with no currency, as many menus write their prices. At the
 * end of a line ("Espresso 590", "Espresso 4", "Hajvágás 6000-9000") one is
 * enough, unless the line is an address and the figure a house number.
 * Within a line it takes two of a size: a postcode and a house number are
 * one of each.
 */
function bareFigures(text: string): boolean {
  const short = new Set<string>();
  const long = new Set<string>();
  for (const line of text.split("\n")) {
    const end = line.slice(-60).replace(/[\s.,;)*!]+$/, "");
    const m = /(?:^|[^\p{L}\d]|\p{Script=Han})(\d{1,3}(?:[ .,]\d{1,3})?|\d{4,5})$/u.exec(end);
    if (m) {
      const led = /(?:[:_·•=]|\.\.|\s[-–—])\s?$/.test(end.slice(0, -m[1]!.length));
      if (led || m[1]!.length > 2 || !ADDRESS_LINE.test(line)) return true;
    }
    for (const [figure] of line.matchAll(FIGURE)) {
      if (/[.,]\d{2}$/.test(figure)) return true;
      const digits = figure.replace(/\D/g, "").length;
      if (digits < 3) short.add(figure);
      else if (digits < 7) long.add(figure);
    }
  }
  return short.size > 1 || long.size > 1;
}

/** Pure: how sure it is that the page shows prices, or could hold one. */
export function pricesOn(html: string): Evidence {
  const text = plainText(html);
  // What delivery costs is an amount, not a price of something sold.
  if (text.split("\n").some((l) => AMOUNT.test(l) && !NOT_FOR_SALE.test(l))) return "there";
  // Opening hours are no prices: a range beside a day is taken out, its day stays.
  const rest = HOURS_THERE.reduce((t, p) => t.replace(p, "$1 "), text).replace(NOT_PRICES, " ");
  const maybe =
    PRICES_MAYBE.some((p) => p.test(text)) ||
    FIGURE_PRICED.test(rest) ||
    bareFigures(rest) ||
    PRICE_WORD_NEAR.test(rest) ||
    // "Árlista" as a heading, not as a link, and any figure at all.
    (/\d/.test(rest) && PRICE_WORD.test(besideLinks(html))) ||
    /(?:itemprop\s*=\s*["']?|product:|\bdata-)(?:low)?price/i.test(html) ||
    PRICE_IN_DATA.test(html) ||
    /\bhref\s*=\s*(?:"[^"]*|'[^']*|[^\s"'>]*)\.pdf\b/i.test(html);
  return maybe ? "maybe" : "none";
}

const PRICE_IN_DATA = /"(?:low|high)?price"\s*:/i;

/* ── which links ── */

type WordKey = "prices" | "menu" | "hours" | "contact" | "offer";
const WORD_ORDER: readonly WordKey[] = ["prices", "menu", "hours", "contact", "offer"];

/** A kind of page's words: at the start of a word, or, `anywhere`, inside one too. */
const pageWords = (key: WordKey, anywhere = false): string =>
  SITE_SPEC.page_words[key]
    .map(folded)
    .map((w) =>
      /\p{Script=Han}/u.test(w) || (anywhere && w.length > 4)
        ? w
        : `(?<![\\p{L}\\p{N}])${w}${w.length <= 3 ? "(?![\\p{L}\\p{N}])" : ""}`,
    )
    .join("|");

const byKey = (anywhere: boolean) =>
  Object.fromEntries(WORD_ORDER.map((k) => [k, re(pageWords(k, anywhere))])) as Record<
    WordKey,
    RegExp
  >;
const WORDS = byKey(false);
const WORDS_ANYWHERE = byKey(true);
const PRICE_WORD = re(pageWords("prices"));
const PRICE_WORD_NEAR = re(`(?:${pageWords("prices")})[^]{0,60}?\\d`);

/** Pure: whether a link's address or words name this kind of page. */
export function linkSays(
  link: Pick<PageLink, "url" | "text">,
  key: WordKey,
  anywhere = false,
): boolean {
  const label = folded(`${safeDecode(new URL(link.url).pathname)} ${link.text}`);
  return (anywhere ? WORDS_ANYWHERE : WORDS)[key].test(label);
}

const NOT_A_PAGE = /\.(txt|pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp[34]|ics|xml)$/i;
/** Cloudflare's own addresses: a hidden email's link works in a browser and is a 404 to a program. */
const NOT_THEIRS = /^\/cdn-cgi\//i;
const openable = (l: PageLink): boolean => {
  const { pathname } = new URL(l.url);
  return (
    l.same_origin &&
    l.never_follow === null &&
    l.role !== "cart" &&
    !NOT_A_PAGE.test(pathname) &&
    !NOT_THEIRS.test(pathname)
  );
};

/** Pure: up to `max` of the front page's own links worth reading, one of each kind first. */
export function pagesToRead(links: readonly PageLink[], front: string, max: number): PageLink[] {
  const own = links.filter((l) => openable(l) && l.url !== front);
  const out: PageLink[] = [];
  for (const key of WORD_ORDER) {
    const hit = own.find((l) => !out.includes(l) && linkSays(l, key));
    if (hit && out.length < max) out.push(hit);
  }
  return out;
}

/* ── prices ── */

/**
 * Lines that carry an amount but sell nothing: delivery, vouchers,
 * discounts, "over X", deposits, totals. In all seven languages, since the
 * competitor reader's own list is English. Matched without accents.
 */
const NOT_FOR_SALE = new RegExp(
  [
    "deliver|shipping|postage|voucher|gift|discount|coupon|deposit|minimum|courier|handling|surcharge|share capital|\\b(?:over|above|total|basket|cart|save|fee|dhl|dpd|gls|ups|fedex)\\b",
    "szallit|\\bposta|utalvany|ajandek|kedvezmeny|akcio|kupon|eloleg|kaucio|felett|folott|alatt|ingyen|osszesen|kosar|megtakarit|futar|hazhoz|csomag(?:automata|pont|olas)|foxpost|packeta|\\bmpl\\b|utanvet|minimal|\\bmin\\.? rendeles|rendelesi (?:dij|ertek)|torzstoke|jegyzett toke",
    "versand|liefer|gutschein|rabatt|kaution|anzahlung|mindest|\\buber\\b|kostenlos|gratis|gesamt|\\bsumme|warenkorb|\\bsparen|\\bporto\\b|nachnahme|bestellwert|stammkapital",
    "envio|entrega|cheque|tarjeta regalo|\\bvale\\b|descuento|minimo|mas de|superior|fianza|deposito|ahorr|cesta|carrito|gastos de|contra ?reembolso|mensajeria|\\bcorreos\\b|pedido|capital social",
    "livraison|expedition|carte cadeau|bon cadeau|remise|reduction|plus de|achat|caution|acompte|gratuit|offert|panier|economis|frais de|colissimo|chronopost|mondial relay|point relais|contre.remboursement|commande",
    "доставк|сертификат|скидк|купон|минимальн|свыше|залог|предоплат|бесплатн|итого|корзин|подар|курьер|почт|самовывоз|пункт выдачи|наложенн|заказ от|уставн",
    "运费|配送|送货|快递|礼品卡|代金券|优惠|折扣|满|起送|押金|定金|免费|合计|购物车|邮费|包邮|货到付款|最低消费|注册资本",
  ].join("|"),
  "iu",
);

/** Pure: the first few prices worth showing, each with the name beside it on the page. */
export function pricesToShow(offers: readonly SeenOffer[]): SitePrice[] {
  const seen = new Set<string>();
  const out: SitePrice[] = [];
  for (const o of offers) {
    if (seen.has(o.key) || o.name.length > 60 || UNREADABLE.test(o.name)) continue;
    if (NOT_FOR_SALE.test(folded(o.name))) continue;
    seen.add(o.key);
    out.push({
      name: o.name,
      amount_minor: o.price.amount_minor,
      currency: o.price.currency,
      from: o.from,
    });
    if (out.length === SITE_SPEC.max_prices) break;
  }
  return out;
}

/* ── the reading ── */

const isTimeout = (e: unknown): boolean => {
  const err = e as { name?: string; message?: string; cause?: { name?: string; code?: string } };
  return /abort|timeout/i.test(
    `${err?.name} ${err?.message} ${err?.cause?.name} ${err?.cause?.code}`,
  );
};

/**
 * Whether nothing answers there at all: the connection was refused or cut
 * off. A slow answer, or a certificate only programs refuse, is not that.
 */
function nothingThere(e: unknown): boolean {
  const cause = (e as { cause?: { code?: string; errors?: { code?: string }[] } })?.cause;
  const tries = cause?.errors?.length ? cause.errors : [cause];
  return tries.every((t) => /^(?:ECONNREFUSED|ECONNRESET|UND_ERR_SOCKET)$/.test(t?.code ?? ""));
}

/** A robot check's own marks, in the page's source. */
const ROBOT_CHECK =
  /_incapsula_|sgcaptcha|cf[-_]chl[-_]|captcha-delivery|ddos-guard|checking your browser/i;

/** Does this kind of business's customer look for it on the site (specs/customer-checks-v1.json)? */
function matters(sector: string, check: "opening_hours" | "prices"): boolean {
  const spec = checksSpec as unknown as { by_business_type: Record<string, string[]> };
  return spec.by_business_type[sector]?.includes(check) === true;
}

interface ReadArgs {
  address: string;
  sector: string;
  fetcher?: PageFetcher;
  now?: () => number;
}

/** Read the site once. Never throws: every way it can end is a reading. */
export async function readSite(args: ReadArgs): Promise<SiteReading | null> {
  const at = siteAddress(args.address);
  if (at === null) return null;
  const social = platformOf(new URL(at.url));
  if (social) return { status: "social", platform: social };
  try {
    return await readAt(at, args);
  } catch (error) {
    // A page no rule here foresaw: said plainly, not left out. The log names no address.
    const { name } = error as Error;
    console.error(JSON.stringify({ event: "entry_site_unread", account_id: null, error: name }));
    return { status: "failed", host: at.host, why: "built" };
  }
}

async function readAt(at: { url: string; host: string }, args: ReadArgs): Promise<SiteReading> {
  const clock = args.now ?? Date.now;
  const deadline = clock() + SITE_SPEC.total_ms;
  const base = args.fetcher ?? liveFetcher;
  // The reader returns only text: what each address answered is kept here, tidied.
  const answers = new Map<string, FetchedPage>();
  const errors = new Map<string, unknown>();
  /** What a page's own source gives away and its tidied form no longer holds. */
  const robotChecks = new Set<string>();
  const inScripts = { hours: false, prices: false };
  const via =
    (keep: boolean): PageFetcher =>
    async (url) => {
      try {
        const page = await base(url);
        if (new URL(url).pathname === "/robots.txt") return page;
        const html = keep ? tidyHtml(page.html, SITE_SPEC.max_page_chars) : "";
        if (keep) {
          if (ROBOT_CHECK.test(page.html) && visibleText(html).length < SITE_SPEC.min_page_chars) {
            robotChecks.add(url);
          }
          inScripts.hours ||= /openingHours/i.test(page.html);
          inScripts.prices ||= PRICE_IN_DATA.test(page.html);
        }
        const tidied = { ...page, html };
        answers.set(url, tidied);
        return tidied;
      } catch (error) {
        errors.set(url, error);
        throw error;
      }
    };
  const robotsCache = new Map<string, RobotsRules | { refused: string }>();
  const opener = (fetcher: PageFetcher) => async (url: string) =>
    (
      await readListedPages({
        // robots.txt is read as rules, untidied, so it is never opened as a page.
        urls: [new URL(url).pathname === "/robots.txt" ? new URL("/", url).href : url],
        fetcher,
        now: () => new Date(clock()),
        robotsCache,
        deadline,
        clock,
        allowLoginBox: true,
      })
    )[0]!;
  const open = opener(via(true));
  /** Only whether it is there: what the page says is not read. */
  const tryLink = opener(via(false));
  const answerOf = (o: PageOutcome): FetchedPage | null => answers.get(o.url) ?? null;
  /** What stopped an address: its own error, or robots.txt's. */
  const errorOf = (o: PageOutcome): unknown =>
    o.outcome === "read"
      ? null
      : (errors.get(o.url) ?? errors.get(`${new URL(o.url).origin}/robots.txt`) ?? null);
  /** The page people see: a 200 that isn't a robot check. */
  const real = (o: PageOutcome): boolean =>
    o.outcome === "read" && answerOf(o)?.status === 200 && !robotChecks.has(o.url);
  /** The social platform a page is on, or was about to forward to. */
  const socialAt = (o: PageOutcome): Platform | null => {
    const stop = errorOf(o);
    if (stop instanceof LeadsToSocial) return stop.platform;
    const page = answerOf(o);
    return page && platformOf(new URL(page.url));
  };

  let front = await open(at.url);
  let failed = errorOf(front);
  // Whether "it opens without https" can be known: https answered, or nothing is there.
  let httpsKnown = true;
  if (failed && !(failed instanceof SiteFetchError) && !(failed instanceof LeadsToSocial)) {
    // https didn't answer: a site without it still opens the old way.
    httpsKnown = nothingThere(failed);
    front = await open(at.url.replace(/^https:/, "http:"));
    failed = errorOf(front);
  }
  let platform = socialAt(front);
  if (platform) return { status: "social", platform };

  let page = answerOf(front);
  // It may have led to another site: what is said is said of that one.
  let host = (page && hostOf(new URL(page.url))) ?? at.host;
  if (front.outcome !== "read" || !page) {
    const status = page?.status ?? 0;
    const why =
      failed instanceof SiteFetchError
        ? "unreachable"
        : failed
          ? isTimeout(failed)
            ? "slow"
            : "unreachable"
          : clock() >= deadline
            ? "slow"
            : front.outcome === "refused"
              ? "refused"
              : status >= 200 && status < 300
                ? "built"
                : "unreachable";
    return { status: "failed", host: why === "unreachable" ? at.host : host, why };
  }

  // A front page that only forwards to another one: that one is judged, once.
  const onward = real(front) ? forwardsTo(page.html, page.url) : null;
  if (onward) {
    platform = platformOf(onward);
    if (!platform) {
      front = await open(onward.href);
      platform = socialAt(front);
      page = answerOf(front) ?? page;
      host = hostOf(new URL(page.url)) ?? host;
    }
    if (platform) return { status: "social", platform };
  }
  // A robot check, a page still forwarding or one its scripts draw is not what people see.
  if (
    !real(front) ||
    (onward && forwardsTo(page.html, page.url)) ||
    visibleText(page.html).length < SITE_SPEC.built_below_chars
  ) {
    return { status: "failed", host, why: "built" };
  }

  const shown = page;
  const links = pageLinks(shown.html, shown.url);
  const chosen = pagesToRead(links, shown.url, SITE_SPEC.max_pages - 1);
  const others = links
    .filter((l) => openable(l) && l.url !== shown.url && !chosen.includes(l) && l.text !== "")
    .slice(0, SITE_SPEC.max_links_tried);
  const [more, tried] = await Promise.all([
    Promise.all(chosen.map((l) => open(l.url))),
    Promise.all(others.map((l) => tryLink(l.url))),
  ]);

  // A page counts as gone only when it says so twice.
  const gone = (o: PageOutcome) => [404, 410].includes(answerOf(o)?.status ?? 0);
  let dead: PageLink | null = null;
  for (const [i, o] of [...more, ...tried].entries()) {
    if (!gone(o)) continue;
    answers.delete(o.url);
    if (!gone(await tryLink(o.url))) continue;
    dead = [...chosen, ...others][i]!;
    break;
  }

  const read = [front, ...more].filter(real);
  const htmls = read.map((o) => answerOf(o)!.html);
  const facts: SiteFact[] = [];
  const looked: SiteFactCode[] = ["noindex"];
  if (asksNotToBeListed(shown.html, shown.headers)) facts.push({ code: "noindex", url: shown.url });
  const plain = new URL(shown.url).protocol === "http:";
  if (!plain || httpsKnown) looked.push("insecure");
  if (plain && httpsKnown) facts.push({ code: "insecure", url: shown.url });
  if ([...more, ...tried].some((o) => answerOf(o) !== null)) looked.push("dead_link");
  if (dead) {
    const text =
      UNREADABLE.test(dead.text) || dead.text === ""
        ? safeDecode(new URL(dead.url).pathname)
        : dead.text;
    facts.push({ code: "dead_link", url: dead.url, text });
  }
  if (/<\/head\s*>|<body\b/i.test(shown.html)) looked.push("no_viewport");
  if (lacksPhoneSetting(shown.html)) facts.push({ code: "no_viewport", url: shown.url });

  // ScaleX's own front page shows a made-up shop's figures: none of them is a price.
  const sample = /^(?:www\.)?scalex\.hu$/i.test(new URL(shown.url).hostname);

  // "We didn't see": only when every page that could hold it was read whole.
  const whole = read.length === 1 + chosen.length && htmls.every(wholePage);
  const unread = (keys: readonly WordKey[]) =>
    links.some(
      (l) => keys.some((k) => linkSays(l, k, true)) && l.url !== shown.url && !chosen.includes(l),
    );
  const didntSee = (
    code: "hours" | "prices",
    check: "opening_hours" | "prices",
    on: (html: string) => Evidence,
    keys: readonly WordKey[],
  ) => {
    if (!matters(args.sector, check) || (sample && code === "prices")) return;
    const seen = htmls.map(on);
    if (seen.includes("there")) looked.push(code);
    else if (whole && !unread(keys) && !inScripts[code] && !seen.includes("maybe")) {
      facts.push({ code, url: shown.url });
    }
  };
  didntSee("hours", "opening_hours", hoursOn, ["hours", "contact"]);
  didntSee("prices", "prices", pricesOn, ["prices", "menu", "offer"]);

  return {
    status: "read",
    host,
    pages: read.length,
    facts: facts.slice(0, SITE_SPEC.max_facts),
    looked,
    prices: sample ? [] : pricesToShow(read.flatMap((o) => o.extract?.offers ?? [])),
  };
}
