// Reading a business's own products off its website (TASKS-TEDI 50).
//
// The address is typed by a person and the server does the fetching, so every
// request goes through the hardened fetcher (lib/site/fetch: each hop
// resolved once, private addresses refused, redirects vetted again, bytes
// capped). Beyond that: GET only, one site only, robots.txt obeyed (its
// product token "SYB"), a login or a till never opened, a cap on requests
// and one clock for the whole reading.
//
// Cheapest and surest first (./parse): the shop system's own public listing,
// then what the pages declare, then prices in plain sight, and only for a
// site with none of those, one Haiku call on the text already read.

import { looksBehindLogin, normalizePageUrl, pageAsksForLogin } from "../competitors/read";
import type { RobotsRules } from "../competitors/robots";
import { robotsAllows, robotsFromResponse } from "../competitors/robots";
import { logSafeError } from "../core/log-safe";
import type { FetchedPage, PageFetcher } from "../site/fetch";
import { SiteFetchError, createGuardedFetcher } from "../site/fetch";
import {
  declaredProducts,
  isProductSitemap,
  isProductUrl,
  isShopify,
  isWooCommerce,
  likelyProducts,
  mergeProducts,
  pageLinks,
  robotsSitemaps,
  shopifyCurrency,
  shopifyProducts,
  shownProducts,
  siteHost,
  sitemapUrls,
  visibleText,
  wooProducts,
} from "./parse";
import type { FoundProduct, ReadWhy } from "./types";
import { SITE_PRODUCT_LIMITS } from "./types";

export const PRODUCTS_USER_AGENT =
  "SYB-ProductList/1.0 (reads the site of a business at its owner's request; honours robots.txt)";

export const READ_LIMITS = {
  page_timeout_ms: 8_000,
  /** The whole reading, whatever the site does. */
  total_ms: 50_000,
  /** Every request, robots.txt and sitemaps among them. */
  requests: 100,
  at_once: 4,
  /** Pages tried for prices in plain sight, and for the model. */
  listings: 4,
  sitemaps: 5,
  /** Product pages opened before giving up on a site that declares nothing on them. */
  trial: 8,
} as const;

export const productFetcher: PageFetcher = createGuardedFetcher({
  userAgent: PRODUCTS_USER_AGENT,
  timeoutMs: READ_LIMITS.page_timeout_ms,
  gunzip: true, // sitemap.xml.gz
});

/** Reads the visible text of pages into products; called at most once a reading. */
export type ProductModel = (
  pages: readonly { url: string; text: string }[],
) => Promise<FoundProduct[]>;

export type SiteRead =
  | { why: ReadWhy }
  | {
      why: null;
      products: FoundProduct[];
      /** Products known to exist beyond those: a count the shop gives, or addresses past the limit. */
      beyond: number;
      /** What is left are pages that may be products: their number is not one of products. */
      unsure?: boolean;
      /** Product pages not opened yet, for "read the next". */
      rest: string[];
    };

/** One site, politely: every request passes here. */
function politeReader(
  fetcher: PageFetcher,
  clock: () => number,
  startedAt: number,
  /** The site's name (siteHost) when it is known; else the first page to land gives it. */
  site: string | null = null,
) {
  const rules = new Map<string, RobotsRules>();
  let requests = 0;
  let host = site;
  /** The last reason a page couldn't be had: what the person is told when nothing was read. */
  let why: ReadWhy | null = null;

  const fetchOne = async (url: string): Promise<FetchedPage | null> => {
    const left = READ_LIMITS.total_ms - (clock() - startedAt);
    if (left <= 0 || requests >= READ_LIMITS.requests) {
      why = "slow";
      return null;
    }
    requests += 1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fetcher(url),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new DOMException("out of time", "TimeoutError")), left);
        }),
      ]);
    } catch (error) {
      why =
        error instanceof SiteFetchError
          ? /private network|credentials|standard ports|only http/.test(error.message)
            ? "private"
            : "unreachable"
          : /abort|timeout/i.test(String((error as { name?: string })?.name))
            ? "slow"
            : "unreachable";
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  /** robots.txt for an address's origin; null when the site itself couldn't be reached. */
  const rulesFor = async (origin: string): Promise<RobotsRules | null> => {
    const held = rules.get(origin);
    if (held) return held;
    const res = await fetchOne(`${origin}/robots.txt`);
    if (res === null) return null;
    const read = robotsFromResponse(res.status, res.html);
    rules.set(origin, read);
    if (res.status >= 200 && res.status < 300) sitemaps.push(...robotsSitemaps(res.html));
    return read;
  };
  const sitemaps: string[] = [];

  return {
    sitemaps,
    why: () => why,
    /** A page of the site, or null with the reason in why(). */
    async get(raw: string): Promise<FetchedPage | null> {
      const url = new URL(raw);
      if (host !== null && siteHost(url) !== host) return null;
      if (looksBehindLogin(url)) {
        why = "password";
        return null;
      }
      const robots = await rulesFor(url.origin);
      if (robots === null) return null;
      if (!robotsAllows(robots, url)) {
        why = "refused";
        return null;
      }
      const page = await fetchOne(url.toString());
      if (page === null) return null;
      const landed = new URL(page.url);
      // Where the first address leads is the site: www, https, a new name.
      host ??= siteHost(landed);
      if (siteHost(landed) !== host) return null;
      if (landed.href !== url.href) {
        // A page is read by the rules of where it landed, not only of what was asked.
        if (looksBehindLogin(landed)) {
          why = "password";
          return null;
        }
        const there = landed.origin === url.origin ? robots : await rulesFor(landed.origin);
        if (there === null) return null;
        if (!robotsAllows(there, landed)) {
          why = "refused";
          return null;
        }
      }
      if (page.status >= 200 && page.status < 300) return page;
      why =
        page.status === 401
          ? "password"
          : page.status === 403 || page.status === 429 || page.status === 451
            ? "refused"
            : "unreachable";
      return null;
    },
  };
}
type Reader = ReturnType<typeof politeReader>;

/** A page that is only a way in: a shop's password page, a sign-in. */
function lockedPage(page: FetchedPage): boolean {
  if (/\/(?:password|login|signin)\/?$/i.test(new URL(page.url).pathname)) return true;
  // A sign-in box in a shop's header is not a locked page: there is more on it.
  return pageAsksForLogin(page.html) && visibleText(page.html).length < 600;
}

/** Shopify's public listing, up to the limit; null when the shop doesn't give one. */
async function readShopify(reader: Reader, home: FetchedPage) {
  const origin = new URL(home.url).origin;
  const meta = await reader.get(`${origin}/meta.json`);
  const currency = shopifyCurrency(home.html, meta?.html ?? null);
  const out: FoundProduct[] = [];
  const size = 50;
  for (let page = 1; out.length < SITE_PRODUCT_LIMITS.products; page += 1) {
    const res = await reader.get(`${origin}/products.json?limit=${size}&page=${page}`);
    const read = res && shopifyProducts(res.html, origin, currency);
    if (!read) break;
    out.push(...read);
    if (read.length < size) break;
  }
  return out.length === 0 ? null : { products: out, total: countIn(meta?.html ?? null) };
}

function countIn(meta: string | null): number {
  try {
    const n = (JSON.parse(meta ?? "{}") as { published_products_count?: unknown })
      .published_products_count;
    return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** WooCommerce's public store API, up to the limit; null when the shop doesn't give one. */
async function readWoo(reader: Reader, home: FetchedPage) {
  const origin = new URL(home.url).origin;
  const out: FoundProduct[] = [];
  let total = 0;
  const size = 50;
  for (let page = 1; out.length < SITE_PRODUCT_LIMITS.products; page += 1) {
    const res = await reader.get(
      `${origin}/wp-json/wc/store/v1/products?per_page=${size}&page=${page}`,
    );
    const read = res && wooProducts(res.html, origin);
    if (!read) break;
    const said = Number(res.headers["x-wp-total"]);
    if (Number.isSafeInteger(said) && said > 0) total = said;
    out.push(...read);
    if (read.length < size) break;
  }
  return out.length === 0 ? null : { products: out, total };
}

/** The product pages a site's sitemaps list, and the addresses in them that say nothing of what they are. */
async function fromSitemaps(
  reader: Reader,
  home: FetchedPage,
): Promise<{ products: string[]; others: string[] }> {
  const origin = new URL(home.url).origin;
  const queue = reader.sitemaps.length > 0 ? [...reader.sitemaps] : [`${origin}/sitemap.xml`];
  const out = new Set<string>();
  const others: string[] = [];
  for (let n = 0; n < READ_LIMITS.sitemaps && queue.length > 0; n += 1) {
    const at = queue.shift() as string;
    if (!URL.canParse(at)) continue;
    const res = await reader.get(at);
    if (res === null) continue;
    const { index, urls } = sitemapUrls(res.html, home.url);
    if (index) {
      // The ones named for products come first, and alone when there are any.
      const named = urls.filter(isProductSitemap);
      queue.unshift(...(named.length > 0 ? named : urls));
    } else {
      const all = isProductSitemap(at);
      for (const u of urls) {
        if (all ? new URL(u).pathname !== "/" : isProductUrl(u)) out.add(u);
        else others.push(u);
      }
    }
  }
  return { products: [...out], others };
}

/** Pages side by side, in order; `each` may end it early. */
async function readPages(
  reader: Reader,
  urls: readonly string[],
  each: (page: FetchedPage, n: number) => boolean,
): Promise<number> {
  for (let i = 0; i < urls.length; i += READ_LIMITS.at_once) {
    const pages = await Promise.all(
      urls.slice(i, i + READ_LIMITS.at_once).map((u) => reader.get(u)),
    );
    for (const [k, page] of pages.entries()) {
      if (page && !each(page, i + k + 1)) return i + READ_LIMITS.at_once;
    }
    if (reader.why() === "slow" && pages.every((p) => p === null)) return i;
  }
  return urls.length;
}

const isRooted = (url: string): boolean =>
  /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?|shop|store|webshop|index\.\w+)?\/?$/i.test(
    new URL(url).pathname,
  );

const done = (
  products: readonly FoundProduct[],
  total: number,
  rest: readonly string[] = [],
  unsure = false,
): SiteRead => {
  const merged = mergeProducts([products]);
  const kept = merged.slice(0, SITE_PRODUCT_LIMITS.products);
  return {
    why: null,
    products: kept,
    beyond:
      Math.max(merged.length - kept.length, total - products.length, 0) +
      Math.max(0, rest.length - SITE_PRODUCT_LIMITS.products),
    rest: rest.slice(0, SITE_PRODUCT_LIMITS.products),
    ...(unsure ? { unsure } : {}),
  };
};

/** Read a business's site. Never throws: what couldn't be read is said as a reason. */
export async function readSiteProducts(args: {
  website: string;
  /** The business's own currency: only ever used to tell which dollar a bare "$" is. */
  currency: string;
  model?: ProductModel;
  fetcher?: PageFetcher;
  clock?: () => number;
}): Promise<SiteRead> {
  const start = normalizePageUrl(args.website);
  if (start === null || !/\.[a-z0-9-]{2,}$/i.test(new URL(start).hostname)) {
    return { why: "no_address" };
  }
  const clock = args.clock ?? Date.now;
  const reader = politeReader(args.fetcher ?? productFetcher, clock, clock());
  const home = await reader.get(start);
  if (home === null) return { why: reader.why() ?? "unreachable" };
  if (lockedPage(home)) return { why: "password" };

  const listed =
    (isShopify(home.html) && (await readShopify(reader, home))) ||
    (isWooCommerce(home.html) && (await readWoo(reader, home))) ||
    null;
  if (listed) return done(listed.products, listed.total);

  // What the pages declare. An address deep inside a site (one shop on a
  // marketplace) stays on its own page: that site's map is not this shop's.
  const found: FoundProduct[][] = [declaredProducts(home.html, home.url)];
  const pages = [home];
  const links = pageLinks(home.html, home.url);
  const mapped = isRooted(home.url)
    ? await fromSitemaps(reader, home)
    : { products: [], others: [] };
  await readPages(reader, links.listings.slice(0, READ_LIMITS.listings), (page) => {
    pages.push(page);
    found.push(declaredProducts(page.html, page.url));
    links.products.push(...pageLinks(page.html, page.url).products);
    return true;
  });
  // Addresses that say they are products; then, when none of those declares
  // one, the sitemap's others, which many shops keep straight under their name.
  const named = mapped.products.length > 0 ? mapped.products : [...new Set(links.products)];
  let rest: string[] = [];
  let unsure = false;
  for (const candidates of [named, likelyProducts(mapped.others, READ_LIMITS.trial)]) {
    let declared = 0;
    const batch = candidates.slice(0, SITE_PRODUCT_LIMITS.pages);
    const read = await readPages(reader, batch, (page, n) => {
      const here = declaredProducts(page.html, page.url);
      declared += here.length;
      found.push(here);
      return declared > 0 || n < READ_LIMITS.trial;
    });
    if (declared === 0) continue;
    rest = candidates.slice(read);
    unsure = candidates !== named;
    break;
  }
  const products = mergeProducts(found);
  if (products.length > 0) return done(products, 0, rest, unsure);

  // Nothing declared: prices in plain sight, then the model on the same text.
  const shown = mergeProducts(pages.map((p) => shownProducts(p.html, p.url, args.currency)));
  if (shown.length > 0) return done(shown, 0);
  const texts = pages
    .map((p) => ({ url: p.url, text: visibleText(p.html) }))
    .filter((p) => p.text.length >= 120);
  if (args.model && texts.length > 0) {
    try {
      const modelled = await args.model(texts);
      if (modelled.length > 0) return done(modelled, 0);
    } catch (error) {
      // Declined, over the day's allowance or down: the site simply had no list to read.
      console.error(
        JSON.stringify({ event: "site_products_model_failed", ...logSafeError(error) }),
      );
    }
  }
  return { why: "none" };
}

/** "Read the next": the product pages an earlier reading had no room for. */
export async function readNextPages(args: {
  rest: readonly string[];
  fetcher?: PageFetcher;
  clock?: () => number;
}): Promise<{ products: FoundProduct[]; rest: string[] }> {
  const clock = args.clock ?? Date.now;
  // The addresses are one site's: a page that leads elsewhere can't make that the site.
  const first = args.rest[0];
  const host = first === undefined ? null : siteHost(new URL(first));
  const reader = politeReader(args.fetcher ?? productFetcher, clock, clock(), host);
  const found: FoundProduct[][] = [];
  const read = await readPages(reader, args.rest.slice(0, SITE_PRODUCT_LIMITS.pages), (page) => {
    found.push(declaredProducts(page.html, page.url));
    return true;
  });
  return { products: mergeProducts(found), rest: args.rest.slice(read) };
}
