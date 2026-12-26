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
// it was read whole and nothing even like it is there; the keyword lists
// know two languages, so they decide nothing here. In doubt, nothing is said.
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
import { fold, pageLinks, showsPrice, visibleText, type PageLink } from "../site/audit/links";
import type { FetchedPage, PageFetcher } from "../site/fetch";
import { SiteFetchError, createGuardedFetcher } from "../site/fetch";

export const SITE_SPEC = entryFile.site;

/** robots.txt groups that name "SYB" speak to this reader too. */
export const CHECK_USER_AGENT =
  "SYB-Check/1.0 (reads a website once, when it is typed into our free check; honours robots.txt)";

const liveFetcher: PageFetcher = createGuardedFetcher({
  userAgent: CHECK_USER_AGENT,
  timeoutMs: SITE_SPEC.hop_timeout_ms,
  maxBytes: READ_CAPS.max_bytes,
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
  | { status: "social"; platform: "Facebook" | "Instagram" | "TikTok" }
  | { status: "failed"; host: string; why: "slow" | "refused" | "built" | "unreachable" };

const PLATFORM = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" } as const;

/** Pure: a typed address as the one to open and the name to say, or null when it is no web address. */
export function siteAddress(raw: string): { url: string; host: string } | null {
  if (raw.length > 300) return null;
  const normal = normalizePageUrl(raw);
  if (normal === null) return null;
  const url = new URL(normal);
  const host = addressIn(domainToUnicode(url.hostname));
  if (host === null) return null;
  url.protocol = "https:";
  return { url: url.href, host };
}

/* ── what a page says ── */

const noComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, " ");

/** Pure: whether the front page, or its answer's headers, asks search engines to leave it out. */
export function asksNotToBeListed(html: string, headers: Record<string, string>): boolean {
  const hides = (v: string) => /(^|[\s,])(noindex|none)(?=$|[\s,])/i.test(v);
  for (const m of noComments(html).matchAll(/<meta\b[^>]*>/gi)) {
    if (!/\bname\s*=\s*["']?(robots|googlebot)["'\s/>]/i.test(m[0])) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[0]);
    if (content && hides(content[1] ?? content[2] ?? content[3] ?? "")) return true;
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
  const h = noComments(html);
  return /<\/head\s*>|<body\b/i.test(h) && !/<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i.test(h);
}

const GARBLED = "\uFFFD";

/** What a visitor could read on a page, pictures' own descriptions included. */
function readable(html: string): string {
  const alts = [...html.matchAll(/\b(?:alt|title)\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
  return `${visibleText(html.replace(/\s+/g, " "))}\n${alts.join("\n")}`;
}

/** Pure: whether everything on the page could be read: long enough, whole, in letters we know, nothing framed in. */
export function wholePage(html: string): boolean {
  const framed = [...noComments(html).matchAll(/<iframe\b[^>]*>/gi)].some(
    (m) => !/google\.[a-z.]+\/maps|maps\.google|youtube|vimeo/i.test(m[0]),
  );
  return (
    !framed &&
    !html.includes(GARBLED) &&
    /<\/html\s*>\s*(?:<!--[\s\S]*?-->\s*)*$/i.test(html) &&
    visibleText(html).length >= SITE_SPEC.min_page_chars
  );
}

const HOUR = String.raw`(?:[01]?\d|2[0-4])(?:[:.]\d{2})?`;
const HOURS_LIKE = [
  // "9-18", "9:00 – 18.00", "9 to 5", "8 órától 16-ig", "von 9 bis 18", "с 9 до 18"
  new RegExp(
    String.raw`(?<![\d.,/+-])${HOUR}\s*(?:h|uhr|óra|órá|час\p{L}*|am|pm|点|時)?\s*-?\s*(?:[-–—]|to|till?|until|bis|à|al?|hasta|jusqu'à|tól|től|órától|до|至|到)\s*${HOUR}(?!\d|[-/ ]\d{2})`,
    "iu",
  ),
  /(?<!\d)\d{1,2}:\d{2}(?!\d)/, // any clock time
  /(?<![\d.,])\d{1,2}\s*(?:h(?:\d{2})?|uhr|óra|órá|am|pm|a\.m|p\.m|点)(?!\p{L})/iu,
  /non-?\s?stop|24\s*\/\s*7|24 hours|24 óra/i,
  /openingHours/i,
];

/** Pure: whether anything on the page even resembles opening hours. */
export function hintsAtHours(html: string): boolean {
  const text = readable(html);
  return HOURS_LIKE.some((re) => re.test(text)) || /openingHours/i.test(html);
}

/**
 * Pure: lines that end in a figure with no currency, as many menus write
 * their prices ("Espresso 590", "Burger 12"). One is enough when it is
 * three digits or has decimals; a lone small one may be a house number.
 */
function bareFigures(text: string): boolean {
  let small = 0;
  for (const line of text.split("\n").map((l) => l.trim())) {
    if (/(?:\+|\b0)\d[\d\s/()-]{6,}$/.test(line)) continue; // a phone number
    const m = /(?:^|\s)(\d{1,3}(?:[ .,]\d{1,3})?|\d{4,5})$/.exec(line);
    if (!m || /^(?:19|20)\d{2}$/.test(m[1]!)) continue;
    if (m[1]!.length > 2) return true;
    small += 1;
  }
  return small > 1;
}

/** Pure: whether anything on the page even resembles a price, or could hold one. */
export function hintsAtPrices(html: string): boolean {
  const text = readable(html);
  return (
    showsPrice(text) ||
    /\d\s*(?:Ft|HUF|EUR|€|₽|руб|р\.|元|¥|lei|zł|Kč|kr)/iu.test(text) ||
    /[¥₽]\s*\d/.test(text) ||
    /\d[.,]\s?[-–—](?!\d)/.test(text) ||
    bareFigures(text) ||
    /itemprop\s*=\s*["']?(?:low)?price|"(?:low|high)?price"\s*:/i.test(html) ||
    /href\s*=\s*["'][^"']*\.pdf\b/i.test(html)
  );
}

/* ── which links ── */

type WordKey = "prices" | "menu" | "hours" | "contact";
const WORD_ORDER: readonly WordKey[] = ["prices", "menu", "hours", "contact"];

const WORDS = Object.fromEntries(
  WORD_ORDER.map((k) => [
    k,
    new RegExp(
      SITE_SPEC.page_words[k]
        .map((w) =>
          /\p{Script=Han}/u.test(w)
            ? w
            : `(?<![\\p{L}\\p{N}])${w}${w.length <= 3 ? "(?![\\p{L}\\p{N}])" : ""}`,
        )
        .join("|"),
      "iu",
    ),
  ]),
) as Record<WordKey, RegExp>;

function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** Pure: whether a link's address or words name this kind of page. */
export function linkSays(link: Pick<PageLink, "url" | "text">, key: WordKey): boolean {
  const label = fold(`${decoded(new URL(link.url).pathname)} ${link.text}`).toLowerCase();
  return WORDS[key].test(label);
}

const NOT_A_PAGE = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp[34]|ics|xml)$/i;
const openable = (l: PageLink): boolean =>
  l.same_origin &&
  l.never_follow === null &&
  l.role !== "cart" &&
  !NOT_A_PAGE.test(new URL(l.url).pathname);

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
    "deliver|shipping|postage|voucher|gift|discount|coupon|deposit|minimum|\\b(?:over|above|total|basket|cart|save|fee)\\b",
    "szallit|\\bposta|utalvany|ajandek|kedvezmeny|akcio|kupon|eloleg|kaucio|felett|folott|alatt|ingyen|osszesen|kosar|megtakarit",
    "versand|liefer|gutschein|rabatt|kaution|anzahlung|mindest|\\buber\\b|kostenlos|gratis|gesamt|\\bsumme|warenkorb|\\bsparen",
    "envio|entrega|cheque|tarjeta regalo|\\bvale\\b|descuento|minimo|mas de|superior|fianza|deposito|ahorr|cesta|carrito",
    "livraison|expedition|carte cadeau|bon cadeau|remise|reduction|plus de|achat|caution|acompte|gratuit|offert|panier|economis",
    "доставк|сертификат|скидк|купон|минимальн|свыше|залог|предоплат|бесплатн|итого|корзин|подар",
    "运费|配送|送货|快递|礼品卡|代金券|优惠|折扣|满|起送|押金|定金|免费|合计|购物车",
  ].join("|"),
  "iu",
);

/** Pure: the first few prices worth showing, each with the name beside it on the page. */
export function pricesToShow(offers: readonly SeenOffer[]): SitePrice[] {
  const seen = new Set<string>();
  const out: SitePrice[] = [];
  for (const o of offers) {
    if (seen.has(o.key) || o.name.length > 60 || o.name.includes(GARBLED)) continue;
    if (NOT_FOR_SALE.test(fold(o.name).toLowerCase())) continue;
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

/** Does this kind of business's customer look for it on the site (specs/customer-checks-v1.json)? */
function matters(sector: string, check: "opening_hours" | "prices"): boolean {
  const spec = checksSpec as unknown as { by_business_type: Record<string, string[]> };
  return spec.by_business_type[sector]?.includes(check) === true;
}

/** Read the site once. Never throws: every way it can end is a reading. */
export async function readSite(args: {
  address: string;
  sector: string;
  fetcher?: PageFetcher;
  now?: () => number;
}): Promise<SiteReading | null> {
  const at = siteAddress(args.address);
  if (at === null) return null;
  const { host } = at;
  const social = socialOf(host);
  if (social) return { status: "social", platform: PLATFORM[social] };

  const clock = args.now ?? Date.now;
  const deadline = clock() + SITE_SPEC.total_ms;
  const base = args.fetcher ?? liveFetcher;
  // The reader returns only text: what each address answered is kept here.
  const answers = new Map<string, FetchedPage>();
  const errors = new Map<string, unknown>();
  const fetcher: PageFetcher = async (url) => {
    try {
      const page = await base(url);
      answers.set(url, page);
      return page;
    } catch (error) {
      errors.set(url, error);
      throw error;
    }
  };
  const robotsCache = new Map<string, RobotsRules | { refused: string }>();
  const open = async (url: string): Promise<PageOutcome> =>
    (
      await readListedPages({
        urls: [url],
        fetcher,
        now: () => new Date(clock()),
        robotsCache,
        deadline,
        clock,
        allowLoginBox: true,
      })
    )[0]!;
  const answerOf = (o: PageOutcome): FetchedPage | null => answers.get(o.url) ?? null;
  /** What stopped an address: its own error, or robots.txt's. */
  const errorOf = (url: string): unknown =>
    errors.get(url) ?? errors.get(`${new URL(url).origin}/robots.txt`);

  let front = await open(at.url);
  let failed = front.outcome === "read" ? null : errorOf(front.url);
  if (failed && !(failed instanceof SiteFetchError)) {
    // https didn't answer: a site without it still opens the old way.
    front = await open(at.url.replace(/^https:/, "http:"));
    if (front.outcome === "read") failed = null;
    else failed = errorOf(front.url) ?? null;
  }
  const page = answerOf(front);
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
    return { status: "failed", host, why };
  }

  const links = pageLinks(page.html, page.url);
  const chosen = pagesToRead(links, page.url, SITE_SPEC.max_pages - 1);
  const others = links
    .filter((l) => openable(l) && l.url !== page.url && !chosen.includes(l) && l.text !== "")
    .slice(0, SITE_SPEC.max_links_tried);
  const [more, tried] = await Promise.all([
    Promise.all(chosen.map((l) => open(l.url))),
    Promise.all(others.map((l) => open(l.url))),
  ]);

  // A page counts as gone only when it says so twice.
  const gone = (o: PageOutcome) => [404, 410].includes(answerOf(o)?.status ?? 0);
  let dead: PageLink | null = null;
  for (const [i, o] of [...more, ...tried].entries()) {
    if (!gone(o)) continue;
    answers.delete(o.url);
    if (!gone(await open(o.url))) continue;
    dead = [...chosen, ...others][i]!;
    break;
  }

  const read = [front, ...more].filter((o) => o.outcome === "read");
  const htmls = read.map((o) => answerOf(o)!.html);
  const facts: SiteFact[] = [];
  const looked: SiteFactCode[] = ["noindex", "insecure"];
  if (asksNotToBeListed(page.html, page.headers)) facts.push({ code: "noindex", url: page.url });
  if (new URL(page.url).protocol === "http:") facts.push({ code: "insecure", url: page.url });
  if ([...more, ...tried].some((o) => answerOf(o) !== null)) looked.push("dead_link");
  if (dead) {
    const text =
      dead.text.includes(GARBLED) || dead.text === ""
        ? decoded(new URL(dead.url).pathname)
        : dead.text;
    facts.push({ code: "dead_link", url: dead.url, text });
  }
  if (/<\/head\s*>|<body\b/i.test(page.html)) looked.push("no_viewport");
  if (lacksPhoneSetting(page.html)) facts.push({ code: "no_viewport", url: page.url });

  // "We didn't see": only when every page that could hold it was read whole.
  const whole = read.length === 1 + chosen.length && htmls.every(wholePage);
  const unread = (keys: readonly WordKey[]) =>
    links.some(
      (l) => keys.some((k) => linkSays(l, k)) && l.url !== page.url && !chosen.includes(l),
    );
  const didntSee = (
    code: "hours" | "prices",
    check: "opening_hours" | "prices",
    hints: (html: string) => boolean,
    keys: readonly WordKey[],
  ) => {
    if (!matters(args.sector, check)) return;
    if (htmls.some(hints)) looked.push(code);
    else if (whole && !unread(keys)) facts.push({ code, url: page.url });
  };
  didntSee("hours", "opening_hours", hintsAtHours, ["hours", "contact"]);
  didntSee("prices", "prices", hintsAtPrices, ["prices", "menu"]);

  // A page that is drawn by its scripts has next to no words of its own.
  if (
    facts.length === 0 &&
    visibleText(page.html).length < SITE_SPEC.built_below_chars &&
    /<script\b/i.test(page.html)
  ) {
    return { status: "failed", host, why: "built" };
  }
  return {
    status: "read",
    host,
    pages: read.length,
    facts: facts.slice(0, SITE_SPEC.max_facts),
    looked,
    prices: pricesToShow(read.flatMap((o) => o.extract?.offers ?? [])),
  };
}
