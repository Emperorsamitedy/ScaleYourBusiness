// Reading products off a business's own public pages (TASKS-TEDI 50). Pure:
// text in, products out. In the order the reader tries them:
//   1. the shop system's own public listing (Shopify's products.json,
//      WooCommerce's store API);
//   2. what a page declares about itself: schema.org JSON-LD, microdata, the
//      OpenGraph product tags;
//   3. visible "name … price" lines (lib/competitors/extract).
// A price is taken only when it reads one way. "1.200" in a machine field
// may be twelve hundred or one point two, so it stays empty, never guessed;
// so does a price with no currency, or one whose currency is in doubt.
//
// A page is a stranger's and up to 1.5 MB, and a pattern can't be stopped
// half-way: every one here reads a page once, whatever is on it (closedPart).

import { fromPatterns, jsonLdBlocks, parseAmount } from "../competitors/extract";
import { isIsoCurrency, minorUnitExponent } from "../core/money";
import { closedPart, stripHtml } from "../site/html-text";
import type { FoundProduct } from "./types";
import { SITE_PRODUCT_LIMITS, nameKey } from "./types";

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : typeof v === "number" ? String(v) : null;

/** Entities as text: a name in a shop's data is often written for a page. */
export function plainText(raw: string): string {
  const decoded = raw
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h: string) => codePoint(Number.parseInt(h, 16)) ?? m)
    .replace(/&#(\d{1,7});/g, (m, d: string) => codePoint(Number(d)) ?? m);
  return stripHtml(decoded).replace(/\s+/g, " ").trim();
}
const codePoint = (n: number): string | null =>
  n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : null;

function nameOf(raw: unknown): string | null {
  const s = str(raw);
  if (s === null) return null;
  const name = plainText(s).slice(0, SITE_PRODUCT_LIMITS.name_chars).trim();
  return nameKey(name) === "" ? null : name;
}

const codeOf = (raw: unknown): string | null => {
  const c = str(raw)?.toUpperCase() ?? "";
  return isIsoCurrency(c) ? c : null;
};

/**
 * Pure: a machine field's price in minor units, or null when it is not one
 * clear positive amount.
 */
export function exactPrice(raw: unknown, currency: string): number | null {
  const s = (str(raw) ?? "").replace(/[\u00a0\u202f\u2009 '’]/g, "");
  const places = minorUnitExponent(currency);
  let whole: string;
  let fraction: string;
  const one = /^(\d+)(?:[.,](\d+))?$/.exec(s);
  const grouped = /^(\d{1,3}(?:([.,])\d{3})+)(?:([.,])(\d{1,2}))?$/.exec(s);
  if (one) {
    whole = one[1] as string;
    fraction = one[2] ?? "";
    // Three digits after the mark: thousands to one writer, a decimal to the next.
    if (fraction.length === 3 && places !== 3) return null;
  } else if (grouped && grouped[2] !== grouped[3]) {
    whole = (grouped[1] as string).replace(/[.,]/g, "");
    fraction = grouped[4] ?? "";
  } else {
    return null;
  }
  if (!/^0*$/.test(fraction.slice(places))) return null;
  const minor =
    Number(whole) * 10 ** places + Number(fraction.slice(0, places).padEnd(places, "0"));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** Pure: the lowest of a product's prices; no price when their currencies differ. */
function lowest(
  prices: readonly { minor: number; currency: string }[],
  from = false,
): Pick<FoundProduct, "price" | "from"> {
  const first = prices[0];
  if (!first || prices.some((p) => p.currency !== first.currency))
    return { price: null, from: false };
  const min = Math.min(...prices.map((p) => p.minor));
  return {
    price: { amount_minor: min, currency: first.currency },
    from: from || prices.some((p) => p.minor !== min),
  };
}

/** Pure: an address on the page as a full one, only on the page's own site. */
export function onSite(href: string | null, page: string): string | null {
  if (href === null || href.length > 2_000) return null;
  try {
    const u = new URL(href, page);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (siteHost(u) !== siteHost(new URL(page))) return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

/** The site an address belongs to: www or not, it is the same one. */
export const siteHost = (u: URL): string => u.hostname.toLowerCase().replace(/^www\./, "");

/* ── 1 · the shop system's own listing ── */

export const isShopify = (html: string): boolean =>
  /cdn\.shopify\.com|\bShopify\.(?:shop|theme|currency)\b/.test(html);
export const isWooCommerce = (html: string): boolean =>
  /\/plugins\/woocommerce\/|\bwoocommerce(?:-page|-no-js|_params)\b|content=["']WooCommerce /i.test(
    html,
  );

/**
 * Pure: the currency a Shopify shop's prices are in. Its pages say which
 * currency this visitor is shown and at what rate; a rate other than one
 * means the figures may be converted, and then no currency is certain.
 */
export function shopifyCurrency(html: string, metaBody: string | null): string | null {
  let meta: string | null = null;
  try {
    meta = metaBody === null ? null : codeOf((JSON.parse(metaBody) as Json).currency);
  } catch {
    /* no meta file: the page alone says */
  }
  const shown = /Shopify\.currency\s*=\s*(\{[^}]{0,200}\})/.exec(html)?.[1];
  if (shown === undefined) return meta;
  try {
    const c = JSON.parse(shown) as Json;
    const active = codeOf(c.active);
    if (active === null || Number(c.rate) !== 1) return null;
    return meta === null || meta === active ? active : null;
  } catch {
    return null;
  }
}

/** Pure: one page of a Shopify shop's products.json; null when it isn't one. */
export function shopifyProducts(
  body: string,
  origin: string,
  currency: string | null,
): FoundProduct[] | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isObj(data) || !Array.isArray(data.products)) return null;
  return data.products.filter(isObj).flatMap((p) => {
    const name = nameOf(p.title);
    if (name === null) return [];
    const handle = str(p.handle);
    const minors = listOf(p.variants)
      .filter(isObj)
      .map((v) => (currency === null ? null : exactPrice(v.price, currency)))
      .filter((m): m is number => m !== null);
    return [
      {
        name,
        url: handle === null ? origin : `${origin}/products/${encodeURIComponent(handle)}`,
        ...lowest(minors.map((minor) => ({ minor, currency: currency as string }))),
      },
    ];
  });
}

/** Pure: one page of WooCommerce's public store API; null when it isn't one. */
export function wooProducts(body: string, origin: string): FoundProduct[] | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  return data.filter(isObj).flatMap((p) => {
    const name = nameOf(p.name);
    if (name === null) return [];
    const prices = isObj(p.prices) ? p.prices : {};
    const currency = codeOf(prices.currency_code);
    const range = isObj(prices.price_range) ? prices.price_range : null;
    // The store API gives whole minor units with the shop's own number of
    // decimals, which need not be the currency's ("1290", 0 for forints).
    const places = prices.currency_minor_unit;
    const minor = (raw: unknown): number | null => {
      const s = str(raw);
      if (currency === null || s === null || !/^\d{1,15}$/.test(s)) return null;
      if (typeof places !== "number" || !Number.isInteger(places) || places < 0 || places > 4) {
        return null;
      }
      const digits = s.padStart(places + 1, "0");
      const cut = digits.length - places;
      return exactPrice(
        places === 0 ? digits : `${digits.slice(0, cut)}.${digits.slice(cut)}`,
        currency,
      );
    };
    const prices2 = (
      range ? [minor(range.min_amount), minor(range.max_amount)] : [minor(prices.price)]
    )
      .filter((m): m is number => m !== null)
      .map((m) => ({ minor: m, currency: currency as string }));
    return [{ name, url: onSite(str(p.permalink), origin) ?? origin, ...lowest(prices2) }];
  });
}

/* ── 2 · what a page declares about itself ── */

const PRODUCT_TYPES = new Set([
  "Product",
  "IndividualProduct",
  "ProductModel",
  "ProductGroup",
  "Vehicle",
  "Service",
  "MenuItem",
]);
const typesOf = (n: Json): string[] =>
  listOf(n["@type"])
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.replace(/^(?:https?:)?\/\/(?:www\.)?schema\.org\//, ""));

/** Not what is sold: the strike-through price beside the real one. */
const LIST_PRICE = /ListPrice|Strikethrough|MSRP|SRP|InvoicePrice/i;

function offerPrices(
  offers: unknown,
  depth = 0,
): {
  prices: { minor: number; currency: string }[];
  from: boolean;
} {
  const prices: { minor: number; currency: string }[] = [];
  let from = false;
  for (const o of listOf(offers).filter(isObj)) {
    const spec = listOf(o.priceSpecification)
      .filter(isObj)
      .find((s) => !LIST_PRICE.test(str(s.priceType) ?? ""));
    const low = str(o.price) === null ? str(o.lowPrice) : null;
    const currency = codeOf(o.priceCurrency) ?? codeOf(spec?.priceCurrency);
    if (currency !== null) {
      const minor = exactPrice(str(o.price) ?? low ?? str(spec?.price), currency);
      if (minor !== null) {
        prices.push({ minor, currency });
        if (low !== null && str(o.highPrice) !== low) from = true;
        continue;
      }
    }
    // A group of offers with no price of its own: its members' prices.
    if (o.offers !== undefined && depth < 4) {
      prices.push(...offerPrices(o.offers, depth + 1).prices);
    }
  }
  return { prices, from };
}

/** Pure: the products a page declares in JSON-LD. */
export function fromJsonLd(html: string, page: string): FoundProduct[] {
  const out: FoundProduct[] = [];
  let nodes = 0;
  const walk = (v: unknown, depth: number): void => {
    if (depth > 12 || nodes > 6000) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (!isObj(v)) return;
    nodes += 1;
    const isProduct = typesOf(v).some((t) => PRODUCT_TYPES.has(t));
    if (isProduct) {
      const name = nameOf(v.name);
      const variants = listOf(v.hasVariant).filter(isObj);
      const own = offerPrices(v.offers);
      const all = [...own.prices, ...variants.flatMap((x) => offerPrices(x.offers).prices)];
      if (name !== null) {
        const url = onSite(str(v.url) ?? str(v["@id"]), page) ?? page;
        out.push({ name, url, ...lowest(all, own.from) });
      }
    }
    for (const [k, child] of Object.entries(v)) {
      // A review's, a variant's or a brand's inside is not another product.
      if (k === "@context" || k === "review" || k === "brand" || k === "isVariantOf") continue;
      if (isProduct && (k === "hasVariant" || k === "offers")) continue;
      walk(child, depth + 1);
    }
  };
  for (const block of jsonLdBlocks(html)) walk(block, 0);
  return out;
}

const ATTRS = new Map<string, RegExp>();
const attr = (tag: string, name: string): string | null => {
  let re = ATTRS.get(name);
  if (!re) {
    re = new RegExp(`(?<![\\w-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
    ATTRS.set(name, re);
  }
  const m = re.exec(tag);
  return m ? (m[1] ?? m[2] ?? "") : null;
};

/** One itemscope: its type, and the first value of each of its own properties. */
interface Scope {
  type: string;
  props: Map<string, string>;
  /** The offers inside it, whose price is its own; a brand's or a review's inside is not. */
  offers: Scope[];
  /** The element that opened it, and how many more of that name are open in it. */
  tag: string;
  open: number;
}

const NO_CONTENT = new Set(["meta", "link", "img", "input", "br", "hr", "source"]);
/** Products read from one page's markup, and how deep one may lie in another. */
const MARKED = 300;
const NESTED = 40;

/** Pure: the products a page marks up in place (itemtype=".../Product"). */
export function fromMicrodata(html: string, page: string): FoundProduct[] {
  const body = closedPart(html)[0];
  const products: Scope[] = [];
  const around: Scope[] = [];
  for (const m of body.matchAll(/<(\/?)([a-z][a-z0-9:-]*)([^>]*)>/gi)) {
    const [, closing, rawTag, rest] = m as unknown as [string, string, string, string];
    const tag = rawTag.toLowerCase();
    const here = around[around.length - 1];
    if (closing) {
      if (here?.tag === tag && here.open-- === 0) around.pop();
      continue;
    }
    if (here?.tag === tag && !rest.endsWith("/")) here.open += 1;
    if (!/\sitem(?:prop|scope|type)/i.test(rest)) continue;
    const prop = attr(rest, "itemprop")?.toLowerCase() ?? null;
    if (/\sitem(?:scope|type)/i.test(rest) && !NO_CONTENT.has(tag)) {
      const type = attr(rest, "itemtype") ?? "";
      const scope: Scope = { type, props: new Map(), offers: [], tag, open: 0 };
      if (/^\s*(?:https?:)?\/\/(?:www\.)?schema\.org\/Product\s*$/i.test(type)) {
        if (products.length === MARKED) break;
        products.push(scope);
      } else if (here && (prop === "offers" || /Offer$|PriceSpecification$/i.test(type.trim()))) {
        here.offers.push(scope);
      }
      if (around.length < NESTED) {
        // It closes by itself, not as one more of its parent's.
        if (here?.tag === tag) here.open -= 1;
        around.push(scope);
      }
      continue;
    }
    if (prop === null || !here || here.props.has(prop)) continue;
    const from = m.index + m[0].length;
    const end = body
      .slice(from, from + 600)
      .toLowerCase()
      .indexOf(`</${tag}`);
    const said =
      attr(rest, "content") ??
      (prop === "url" ? attr(rest, "href") : null) ??
      (end === -1 || NO_CONTENT.has(tag) ? null : body.slice(from, from + end));
    if (said !== null) here.props.set(prop, said);
  }
  const first = (scopes: readonly Scope[], prop: string, depth = 0): string | null => {
    for (const s of scopes) {
      const said = s.props.get(prop) ?? (depth < 4 ? first(s.offers, prop, depth + 1) : null);
      if (said !== null) return said;
    }
    return null;
  };
  return products.flatMap((p) => {
    const name = nameOf(p.props.get("name"));
    if (name === null) return [];
    const currency = codeOf(first([p], "pricecurrency"));
    const minor = currency === null ? null : exactPrice(first([p], "price"), currency);
    return [
      {
        name,
        url: onSite(p.props.get("url") ?? null, page) ?? page,
        ...lowest(minor === null ? [] : [{ minor, currency: currency as string }]),
      },
    ];
  });
}

/** Pure: the one product a page declares in its OpenGraph tags. */
export function fromOpenGraph(html: string, page: string): FoundProduct[] {
  const meta = new Map<string, string>();
  for (const m of closedPart(html)[0].matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attr(m[0], "property") ?? attr(m[0], "name"))?.toLowerCase();
    const content = attr(m[0], "content");
    if (key && content !== null && !meta.has(key)) meta.set(key, content);
  }
  const amount = meta.get("product:price:amount") ?? meta.get("og:price:amount");
  if (amount === undefined && meta.get("og:type")?.toLowerCase() !== "product") return [];
  let name = nameOf(meta.get("og:title"));
  const site = nameOf(meta.get("og:site_name"));
  if (name === null) return [];
  // "Speckled Mug – Fernhill Ceramics": the shop's name is not the product's.
  if (site !== null && name.length > site.length && name.endsWith(site)) {
    name = name.slice(0, -site.length).replace(/[\s|–—:·-]+$/, "") || name;
  }
  const currency = codeOf(meta.get("product:price:currency") ?? meta.get("og:price:currency"));
  const minor = currency === null ? null : exactPrice(amount, currency);
  return [{ name, url: page, ...lowest(minor === null ? [] : [{ minor, currency: currency! }]) }];
}

/** Pure: everything one page declares; OpenGraph only when nothing better does. */
export function declaredProducts(html: string, page: string): FoundProduct[] {
  const declared = [...fromJsonLd(html, page), ...fromMicrodata(html, page)];
  return declared.length > 0 ? declared : fromOpenGraph(html, page);
}

/* ── 3 · what a page shows ── */

/** "A Light in the ..." on a link whose title says the whole name: the whole name. */
function wholeNames(html: string): string {
  const [body, rest] = closedPart(html);
  let out = "";
  let at = 0;
  for (const m of body.matchAll(/<a\b[^>]*>/gi)) {
    const from = m.index + m[0].length;
    const end = body.indexOf("<", from);
    if (end === -1) break;
    const shown = body.slice(from, Math.min(end, from + 200)).trim();
    const cut = /^(.*?)\s*(?:\.{3}|…|&hellip;)$/.exec(shown)?.[1];
    if (cut === undefined || body.slice(end, end + 4).toLowerCase() !== "</a>") continue;
    const title = attr(m[0], "title");
    if (title === null || title.length > 160 || title.includes("<")) continue;
    if (!title.toLowerCase().startsWith(cut.toLowerCase())) continue;
    out += body.slice(at, from) + title;
    at = end;
  }
  return out + body.slice(at) + rest;
}

/** Visible text with its lines, as the competitor reader breaks it. */
export const visibleText = (html: string): string =>
  stripHtml(
    wholeNames(html.replace(/\s+/g, " "))
      .replace(/&euro;|&#0*8364;|&#x0*20ac;/gi, "€")
      .replace(/&pound;|&#0*163;|&#x0*a3;/gi, "£"),
  );

/** Currencies written with a bare "$"; only the business's own can settle which. */
const DOLLARS = new Set(["USD", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN"]);

/** Pure: the currency behind a "$" on the business's own page, or null when nothing says. */
export function dollarOf(text: string, reporting: string): string | null {
  const named = [...text.matchAll(/\b(USD|CAD|AUD|NZD|SGD|HKD|MXN)\b/g)].map((m) => m[1] as string);
  const once = new Set(named);
  if (once.size === 1) return named[0] as string;
  return once.size === 0 && DOLLARS.has(reporting) ? reporting : null;
}

const MARK = String.raw`(?:€|£|\$|(?:EUR|GBP|USD|HUF|PLN|CZK|RON|CHF|Ft|zł|Kč|lei)(?!\p{L}))`;
const AMOUNT = String.raw`\d[\d.,\u00a0\u202f ]*?`;
/** "25 000 - 45 000 Ft": two figures, one currency after them. */
const OPEN_RANGE = new RegExp(
  String.raw`(?<![\d.,])(${AMOUNT})\s?[-–—]\s?(${AMOUNT})\s?(${MARK})`,
  "iu",
);
const A_PRICE = new RegExp(String.raw`\d\s?${MARK}|[€£$]\s?\d`, "iu");
/** "1000 Ft felett", "100 € alatt": the price is a limit, not what something costs. */
const A_LIMIT = new RegExp(
  String.raw`${MARK}[-\s]*(?:ig(?!\p{L})|felett|fölött|alatt)|minim\p{L}* rendel|rendelési érték|bestellwert`,
  "iu",
);
/** Savings, delivery and discounts, as lib/competitors/extract knows them in English. */
const NOT_SOLD =
  /(?<!\p{L})(?:megtakar|spórol|kedvezm|szállítás|kiszállít|házhozszáll|ersparnis|sie sparen|rabatt|versand(?:kost|\b)|lieferkost|livraison|remise|économi|envío|ahorr|descuento|доставк|скидк|эконом|运费|优惠|节省)/iu;
/** A menu's price filter with its figure taken out: "Gifts up to", "Ajándékok -ig". */
const FILTER_END =
  /(?:[-–]\s?ig|(?<!\p{L})(?:bis|unter|über|up to|under|over|jusqu['’]à|moins de|plus de|hasta|menos de|más de|до))$/iu;
/** What stands beside a price in place of a name. */
const LABELS = new Set(
  [
    "only, now, was, price, regular price, sale price, special price, unit price, new, each, per, pcs, in stock",
    "csak, most, ár, ára, akció, akciós ár, eredeti ár, régi ár, új ár, bruttó, nettó, bruttó ár, nettó ár, egységár, db, darab, összesen, végösszeg, raktáron, készleten",
    "nur, jetzt, statt, preis, uvp, einzelpreis, grundpreis, stück, gesamt, summe, auf lager",
    "seulement, maintenant, prix, au lieu de, pièce, la pièce, en stock",
    "solo, sólo, ahora, antes, precio, unidad",
    "только, сейчас, цена, старая цена, всего, итого, шт, в наличии",
    "仅, 现价, 原价, 价格",
  ].flatMap((words) => words.split(", ").map(nameKey)),
);

/** Pure: whether what is left of a line once its price is out is no product's name. */
export function notAName(name: string, line: string): boolean {
  return (
    LABELS.has(nameKey(name)) ||
    /^\//.test(name) ||
    /\d{3,}\s?[-–]\s?(?:\d{3,}|$)/.test(name) ||
    A_PRICE.test(name) ||
    FILTER_END.test(name) ||
    A_LIMIT.test(line) ||
    NOT_SOLD.test(`${name} ${line}`)
  );
}

/**
 * Pure: a line whose one currency follows two figures. Written as money
 * ("25 000 - 45 000 Ft") they are a range, and its low end is the price;
 * "Nike 270 - 1 500 Ft" may be a range or a name with a number, so no price.
 */
function rangeIn(line: string): { line: string; unclear: boolean } {
  const m = OPEN_RANGE.exec(line);
  const [low, high, mark] = [m?.[1] ?? "", m?.[2] ?? "", m?.[3] ?? ""];
  const a = parseAmount(low, "EUR");
  const b = parseAmount(high, "EUR");
  if (!m || a === null || b === null || a * 10 < b) return { line, unclear: false };
  if (a >= b || !/\D\d{3}$|[.,]\d{2}$/.test(low.trim())) return { line, unclear: true };
  const both = `${low.trim()} ${mark} - ${high.trim()} ${mark}`;
  return {
    line: line.slice(0, m.index) + both + line.slice(m.index + m[0].length),
    unclear: false,
  };
}

/** Of a page's text, and of one line: more is no price list, and costs time. */
const SHOWN_CHARS = 200_000;
const LINE_CHARS = 160;

/**
 * Pure: "name … price" lines, only when they account for most of the prices
 * a page shows; a page they can't make sense of gives none. What isn't a
 * product's own line (a price filter in the menu, a saving, a second price, a
 * label that repeats over different prices) is left out, and a page with a
 * third of its lines like that isn't a price list at all.
 */
export function shownProducts(html: string, page: string, reporting: string): FoundProduct[] {
  const text = visibleText(html).slice(0, SHOWN_CHARS);
  const dollar = dollarOf(text, reporting);
  const seen: { product: FoundProduct; bad: boolean }[] = [];
  let tokens = 0;
  /** The line above, when it has no price: it may be the name. */
  let above = "";
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    if (raw.length > LINE_CHARS) {
      for (let i = 0; i < raw.length; i += LINE_CHARS) {
        tokens += fromPatterns(raw.slice(i, i + LINE_CHARS)).tokens;
      }
      above = "";
      continue;
    }
    const { line, unclear } = rangeIn(raw);
    const read = fromPatterns(above === "" ? line : `${above}\n${line}`);
    tokens += read.tokens === 2 && line !== raw ? 1 : read.tokens;
    above = read.tokens === 0 ? line : "";
    for (const o of read.offers) {
      const name = nameOf(o.name);
      if (name === null) continue;
      const currency = o.price.currency === "USD" ? dollar : o.price.currency;
      const price =
        currency === null || unclear ? null : { amount_minor: o.price.amount_minor, currency };
      seen.push({
        product: { name, url: page, price, from: price !== null && o.from },
        bad: notAName(o.name, raw),
      });
    }
  }
  const pricesOf = new Map<string, Set<number | undefined>>();
  for (const { product: p } of seen) {
    const key = nameKey(p.name);
    pricesOf.set(key, (pricesOf.get(key) ?? new Set()).add(p.price?.amount_minor));
  }
  const kept = seen.filter((s) => !s.bad && pricesOf.get(nameKey(s.product.name))?.size === 1);
  if (seen.length * 2 < tokens || kept.length < 2) return [];
  if ((seen.length - kept.length) * 3 >= seen.length) return [];
  return kept.map((s) => s.product);
}

/* ── one list ── */

/** Pure: each product once, by its name; the first price read for it is kept. */
export function mergeProducts(lists: readonly (readonly FoundProduct[])[]): FoundProduct[] {
  const out = new Map<string, FoundProduct>();
  for (const p of lists.flat()) {
    const key = nameKey(p.name);
    const had = out.get(key);
    if (!had) out.set(key, p);
    else if (had.price === null && p.price !== null) out.set(key, p);
  }
  return [...out.values()];
}

/* ── which pages ── */

const PRODUCT_PATH =
  /\/(?:products?|produkte?|produkty?|productos?|produits?|termek(?:ek)?|tovary?|items?|artikel|p|shop|store)\/[^/]+/i;
const NOT_A_PRODUCT =
  /\/(?:category|categories|kategoria|kategorie|product-category|product-tag|tags?|page|search|cart|checkout|account|wishlist|compare|feed)(?:\/|$)/i;
const LISTING_PATH =
  /\/(?:shop|webshop|store|products?|produkte?|produkty?|productos?|produits?|termekek|tovary|collections?|catalog(?:ue)?|katalog|menu|carta|etlap|pric(?:es?|ing)|arak|arlista|preise|preisliste|tarifs?|precios|services?|szolgaltatasok|leistungen|servicios|uslugi|boutique|tienda)(?:[/.-]|$)/i;

/** Pure: whether an address looks like one product's own page. */
export const isProductUrl = (url: string): boolean => {
  const path = new URL(url).pathname;
  return PRODUCT_PATH.test(path) && !NOT_A_PRODUCT.test(path);
};

/** Links looked at on one page, and addresses in one sitemap. */
const LINKS = 5_000;
const ADDRESSES = 20_000;

/** Pure: the site's own links on a page, each once: product pages, and pages that list them. */
export function pageLinks(html: string, page: string): { products: string[]; listings: string[] } {
  const products = new Set<string>();
  const listings = new Set<string>();
  let n = 0;
  for (const m of closedPart(html)[0].matchAll(/<a\b[^>]*>/gi)) {
    if ((n += 1) > LINKS) break;
    const url = onSite(attr(m[0], "href")?.replace(/&amp;/g, "&") ?? null, page);
    if (url === null || url === page) continue;
    if (isProductUrl(url)) products.add(url.split("?")[0] as string);
    else if (LISTING_PATH.test(new URL(url).pathname) && !url.includes("?")) listings.add(url);
  }
  return { products: [...products], listings: [...listings] };
}

/** Pure: the sitemaps a robots.txt names. */
export const robotsSitemaps = (body: string): string[] =>
  body.split(/\r?\n/).flatMap((line) => {
    const said = /^sitemap\s*:\s*(\S+)/i.exec(line.trim())?.[1];
    return said === undefined ? [] : [said];
  });

/** Pure: a sitemap's addresses on this site, and whether it lists other sitemaps. */
export function sitemapUrls(xml: string, page: string): { index: boolean; urls: string[] } {
  const urls = new Set<string>();
  let n = 0;
  for (const m of xml.matchAll(/<loc>([^<]*)(?:<!\[CDATA\[([^<\]]*))?/gi)) {
    if ((n += 1) > ADDRESSES) break;
    const said = (m[2] ?? m[1] ?? "").trim().replace(/&amp;/g, "&");
    const url = said === "" ? null : onSite(said, page);
    if (url !== null) urls.add(url);
  }
  return { index: /<sitemapindex\b/i.test(xml), urls: [...urls] };
}

/**
 * Pure: the addresses most likely to be products in a sitemap that names none
 * as such: many shops keep every product straight under the site's name. The
 * depth most of them lie at, with a few from all along it first, so the first
 * pages opened tell whether the rest are worth opening.
 */
export function likelyProducts(urls: readonly string[], sample: number): string[] {
  const byDepth = new Map<number, string[]>();
  for (const url of urls) {
    const u = new URL(url);
    const depth = u.pathname.split("/").filter((p) => p !== "").length;
    if (depth === 0 || u.search !== "" || NOT_A_PRODUCT.test(u.pathname)) continue;
    const there = byDepth.get(depth);
    if (there) there.push(url);
    else byDepth.set(depth, [url]);
  }
  const most = [...byDepth.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const step = most.length / sample;
  const first = new Set(
    Array.from({ length: Math.min(sample, most.length) }, (_, i) =>
      Math.floor((i + 0.5) * Math.max(1, step)),
    ),
  );
  return [...most.filter((_, i) => first.has(i)), ...most.filter((_, i) => !first.has(i))];
}

/** A sitemap whose own name says it lists products. */
export const isProductSitemap = (url: string): boolean =>
  /product|produkt|producto|produit|termek|tovar/i.test(url) && !/categor|tag|kategor/i.test(url);
