// The WooCommerce connector — Phase 2 Session C (P2-17).
//
// The same contract as Shopify, on a very different platform: a REST API on
// the owner's own WordPress site, HTTP basic auth, page-numbered lists. If
// the provider interface carries both without special cases, it will carry
// the ad platforms too; that is what this task proves.
//
// READ-ONLY, AS FAR AS CAN BE PROVEN. WooCommerce keys are created with
// Read, Write or Read/Write access, and nothing in its REST API reports
// which, so this is the Stripe situation (scopeVerification: "probed").
// Every read the connector needs is proven at connect time; this module
// can only issue GET requests, to paths in WOO_READ_ENDPOINTS, guarded at
// the type level, at runtime, and by a source scan in woocommerce.test.ts;
// and the connect screen asks the owner to create a Read key.
//
// THE ADDRESS IS OWNER-TYPED, so it is validated before any request: https
// only, no credentials in it, a real public hostname, never an IP literal,
// localhost or an internal name. This server must not be pointed at
// itself. A hostname that resolves to a private address is not caught here;
// the platform's network egress rules are the layer for that.
//
// THE ARITHMETIC. Revenue for a day is the total of orders created that day
// plus their refunds (WooCommerce refund totals are negative), counting
// processing, completed, on-hold and refunded orders. Pending, failed,
// cancelled and draft orders are not sales. Every sync re-reads the last 30
// days, because refunds change past orders. Units are line item quantities
// by product id.
//
// STOCK (feature 34). The product list the connector already reads carries
// manage_stock, stock_quantity and price, so a stock snapshot needs no new
// path and no new permission. A product whose stock WooCommerce doesn't
// manage (or a variable product managed per variation, which lives on a
// path this module doesn't call) is counted as untracked, not guessed.
// WooCommerce core has no unit cost on that list, so cash tied up comes
// from the owner's own cost for the matched offer, or stays unknown; and
// the list carries no currency, so prices are valued in the currency the
// store's own orders report (the sync passes it as a hint), or not at all.
//
// BASKETS (idea 48). Each page also hands back, per counted order, the set
// of product ids in its line items, for bundles: the same order list, the
// same fields, no new path.

import { Agent, fetch as undiciFetch } from "undici";
import type { VettedAddress } from "../../site/fetch";
import { pinnedLookup, vetAddresses } from "../../site/fetch";
import { basketOf } from "../baskets";
import { addDays, advanceCursor, dayString, oneNewDay, planWindow } from "../days";
import { DecimalError, decimalToMinor } from "../decimal";
import { isForbiddenHost, shopAddress } from "../oauth/shop-address";
import type {
  BasketWindow,
  ExternalProduct,
  Observation,
  PricedItem,
  Provider,
  PullPage,
  StockRead,
} from "../provider";
import { PassingError, ProviderError, TooManyProductsError } from "../provider";

export { isForbiddenHost };

/** Every path this module may call, keyed by the registry capability it proves. */
export const WOO_READ_ENDPOINTS = {
  read_orders: "/wp-json/wc/v3/orders",
  read_products: "/wp-json/wc/v3/products",
} as const;

export const WOO_BACKFILL_DAYS = 365;
export const WOO_WINDOW_DAYS = 30;
export const WOO_REREAD_DAYS = 30;
export const WOO_PAGE_SIZE = 100;
export const WOO_MAX_PAGES_PER_WINDOW = 50;
export const WOO_MAX_PRODUCT_PAGES = 100;
export const WOO_MAX_ATTEMPTS = 3;

/** Order statuses that are sales. */
export const WOO_COUNTED_STATUSES: ReadonlySet<string> = new Set([
  "processing",
  "completed",
  "on-hold",
  "refunded",
]);

export interface WooRequestInit {
  /** The only verb the type admits. */
  method: "GET";
  headers: Record<string, string>;
}

export interface WooResponse {
  status: number;
  json(): Promise<unknown>;
  header(name: string): string | null;
}

export type WooFetch = (url: string, init: WooRequestInit) => Promise<WooResponse>;

export interface WooProviderOptions {
  fetch?: WooFetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface WooCredential {
  /** https origin plus any WordPress sub-path, without a trailing slash. */
  base: string;
  consumer_key: string;
  consumer_secret: string;
}

export function parseWooCredential(secret: string): WooCredential {
  let raw: unknown;
  try {
    raw = JSON.parse(secret);
  } catch {
    throw new ProviderError(
      "woocommerce: the store address, consumer key and consumer secret are all needed",
    );
  }
  const c = (raw ?? {}) as Record<string, unknown>;
  const site = typeof c["site_url"] === "string" ? c["site_url"].trim() : "";
  let url: URL;
  try {
    url = new URL(site);
  } catch {
    throw new ProviderError(
      "woocommerce: the store address must be a full address, like https://your-store.com",
    );
  }
  if (url.protocol !== "https:") {
    throw new ProviderError("woocommerce: the store address must start with https://");
  }
  if (url.username !== "" || url.password !== "") {
    throw new ProviderError(
      "woocommerce: the store address must not contain a username or password",
    );
  }
  if (isForbiddenHost(url.hostname)) {
    throw new ProviderError(
      "woocommerce: the store address must be your store's public web address",
    );
  }
  const consumer_key = typeof c["consumer_key"] === "string" ? c["consumer_key"].trim() : "";
  const consumer_secret =
    typeof c["consumer_secret"] === "string" ? c["consumer_secret"].trim() : "";
  if (!consumer_key.startsWith("ck_") || !consumer_secret.startsWith("cs_")) {
    throw new ProviderError(
      "woocommerce: the consumer key starts with ck_ and the consumer secret with cs_",
    );
  }
  return {
    base: `${url.origin}${url.pathname.replace(/\/+$/, "")}`,
    consumer_key,
    consumer_secret,
  };
}

const NO_API =
  "woocommerce: the WooCommerce REST API wasn't found at this address. Check the store address";
/** A maintenance page, a security check or plain permalinks: the shop's own page, not its answer. */
const WEB_PAGE =
  "woocommerce: the store answered with a web page, not with orders. Check the address and that the site is open. In WordPress, under Settings, then Permalinks, choose anything but Plain";

/** The API may be under another address: connecting tries the next one. */
const mayBeElsewhere = (error: unknown): boolean =>
  error instanceof ProviderError && (error.message === NO_API || error.message === WEB_PAGE);

/**
 * Pure: what was pasted, with the store's address made whole, in the order to
 * try. An address that can't be a public website stays as typed, so the owner
 * hears what is wrong with it.
 */
function wholeSecrets(secret: string): string[] {
  let raw: unknown;
  try {
    raw = JSON.parse(secret);
  } catch {
    return [secret];
  }
  if (typeof raw !== "object" || raw === null) return [secret];
  const typed = (raw as Record<string, unknown>)["site_url"];
  const asTyped = shopAddress(typed, true);
  if (asTyped === null) return [secret];
  const without = shopAddress(typed) ?? asTyped;
  return [...new Set([asTyped, without])].map((site_url) => JSON.stringify({ ...raw, site_url }));
}

/**
 * Where a store sends ScaleX instead: its public address, with the folder
 * WordPress lives in when there is one, or null when that says nothing.
 */
function sentTo(location: string | null, from: string): string | null {
  if (location === null) return null;
  try {
    const to = new URL(location, from);
    if (to.protocol !== "https:" || to.origin === new URL(from).origin) return null;
    if (isForbiddenHost(to.hostname)) return null;
    const api = to.pathname.indexOf("/wp-json");
    return `${to.origin}${api > 0 ? to.pathname.slice(0, api) : ""}`;
  } catch {
    return null;
  }
}

interface Context {
  fetch: WooFetch;
  sleep: (ms: number) => Promise<void>;
}

const READ_PATHS: readonly string[] = Object.values(WOO_READ_ENDPOINTS);

function backoffMs(attempt: number): number {
  return 500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
}

async function wooGet(
  ctx: Context,
  cred: WooCredential,
  path: string,
  params: Record<string, string>,
): Promise<{ body: unknown; totalPages: number | null }> {
  if (!READ_PATHS.includes(path)) {
    throw new ProviderError(
      `woocommerce: refusing to call ${path}, which is not a registered read`,
    );
  }
  const url = `${cred.base}${path}?${new URLSearchParams(params).toString()}`;
  const auth = Buffer.from(`${cred.consumer_key}:${cred.consumer_secret}`).toString("base64");

  for (let attempt = 1; ; attempt += 1) {
    let response: WooResponse;
    try {
      response = await ctx.fetch(url, {
        method: "GET",
        headers: { authorization: `Basic ${auth}`, accept: "application/json" },
      });
    } catch (error) {
      // An address ScaleX won't call is an answer: asking again changes nothing.
      if (error instanceof ProviderError) throw error;
      if (attempt >= WOO_MAX_ATTEMPTS) {
        throw new ProviderError(`woocommerce: network failure after ${attempt} attempts`);
      }
      await ctx.sleep(backoffMs(attempt));
      continue;
    }

    if (response.status === 200) {
      const pages = Number(response.header("x-wp-totalpages"));
      return {
        body: await response.json().catch(() => {
          throw new PassingError(WEB_PAGE);
        }),
        totalPages: Number.isSafeInteger(pages) && pages >= 0 ? pages : null,
      };
    }
    // Never followed: the request carries the store's key, and only this address was checked.
    if (response.status >= 300 && response.status < 400) {
      const to = sentTo(response.header("location"), url);
      throw to === null
        ? new PassingError(WEB_PAGE)
        : new ProviderError(
            `woocommerce: the store sends ScaleX on to ${to}. Enter that as the store address`,
          );
    }
    const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
    const message = typeof body?.message === "string" ? body.message : null;
    if (response.status === 401) {
      throw new ProviderError(
        "woocommerce: that key was not accepted. It may be mistyped or revoked",
      );
    }
    if (response.status === 403) {
      throw new ProviderError(
        `woocommerce: the key is missing a read permission${message ? `. The store says: ${message}` : ""}`,
      );
    }
    if (response.status === 404) {
      throw new ProviderError(NO_API);
    }
    if ((response.status === 429 || response.status >= 500) && attempt < WOO_MAX_ATTEMPTS) {
      await ctx.sleep(backoffMs(attempt));
      continue;
    }
    throw new ProviderError(
      `woocommerce: request failed with status ${response.status}${message ? `. ${message}` : ""}`,
    );
  }
}

/* ── parsing ── */

export interface WooOrder {
  id: number;
  status: string;
  currency: string;
  total: string;
  /** "YYYY-MM-DDTHH:MM:SS", in GMT. */
  dateCreatedGmt: string;
  refunds: string[];
  lines: { productId: number; quantity: number }[];
}

function parseOrder(value: unknown): WooOrder {
  const o = value as {
    id?: unknown;
    status?: unknown;
    currency?: unknown;
    total?: unknown;
    date_created_gmt?: unknown;
    refunds?: unknown;
    line_items?: unknown;
  } | null;
  if (
    !o ||
    typeof o.id !== "number" ||
    typeof o.status !== "string" ||
    typeof o.currency !== "string" ||
    typeof o.total !== "string" ||
    typeof o.date_created_gmt !== "string"
  ) {
    throw new ProviderError("woocommerce: an order is missing a field the connector relies on");
  }
  const refunds = Array.isArray(o.refunds)
    ? o.refunds.map((r) => {
        const total = (r as { total?: unknown } | null)?.total;
        if (typeof total !== "string")
          throw new ProviderError("woocommerce: a refund has no total");
        return total;
      })
    : [];
  const lines = Array.isArray(o.line_items)
    ? o.line_items.map((l) => {
        const line = l as { product_id?: unknown; quantity?: unknown } | null;
        if (!line || typeof line.product_id !== "number" || !Number.isSafeInteger(line.quantity)) {
          throw new ProviderError("woocommerce: a line item is missing its product or quantity");
        }
        return { productId: line.product_id, quantity: line.quantity as number };
      })
    : [];
  return {
    id: o.id,
    status: o.status,
    currency: o.currency,
    total: o.total,
    dateCreatedGmt: o.date_created_gmt,
    refunds,
    lines,
  };
}

const gmt = (d: Date): string => d.toISOString().slice(0, 19);

async function fetchOrders(
  ctx: Context,
  cred: WooCredential,
  start: Date,
  end: Date,
): Promise<WooOrder[] | "too_many"> {
  const out: WooOrder[] = [];
  for (let page = 1; page <= WOO_MAX_PAGES_PER_WINDOW; page += 1) {
    const { body, totalPages } = await wooGet(ctx, cred, WOO_READ_ENDPOINTS.read_orders, {
      per_page: String(WOO_PAGE_SIZE),
      page: String(page),
      // "after" is exclusive: one second earlier makes the start inclusive.
      after: gmt(new Date(start.getTime() - 1000)),
      before: gmt(addDays(end, 1)),
      dates_are_gmt: "true",
      orderby: "date",
      order: "asc",
    });
    if (!Array.isArray(body))
      throw new ProviderError("woocommerce: unexpected orders response shape");
    out.push(...body.map(parseOrder));
    const lastPage = totalPages === null ? body.length < WOO_PAGE_SIZE : page >= totalPages;
    if (lastPage || body.length === 0) return out;
  }
  return "too_many";
}

/* ── arithmetic ── */

export function aggregateWooOrders(
  orders: readonly WooOrder[],
  start: Date,
  end: Date,
  observedAt: string,
): Observation[] {
  const revenue = new Map<string, Map<string, number>>();
  const counts = new Map<string, number>();
  const units = new Map<string, Map<string, number>>();
  const currencies = new Set<string>();
  const from = start.getTime();
  const until = addDays(end, 1).getTime();

  for (const o of orders) {
    if (!WOO_COUNTED_STATUSES.has(o.status)) continue;
    const at = Date.parse(`${o.dateCreatedGmt}Z`);
    if (!Number.isFinite(at) || at < from || at >= until) continue;
    const day = dayString(new Date(at));
    const currency = o.currency.toUpperCase();
    let net: number;
    try {
      net = decimalToMinor(o.total, currency);
      for (const refund of o.refunds) net += decimalToMinor(refund, currency);
    } catch (error) {
      if (error instanceof DecimalError) {
        throw new ProviderError(`woocommerce: order ${o.id}: ${error.message}`);
      }
      throw error;
    }
    currencies.add(currency);
    const byCurrency = revenue.get(day) ?? new Map<string, number>();
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + net);
    revenue.set(day, byCurrency);
    counts.set(day, (counts.get(day) ?? 0) + 1);

    for (const line of o.lines) {
      if (line.productId <= 0 || line.quantity <= 0) continue;
      const ref = String(line.productId);
      const byProduct = units.get(day) ?? new Map<string, number>();
      byProduct.set(ref, (byProduct.get(ref) ?? 0) + line.quantity);
      units.set(day, byProduct);
    }
  }

  const sortedCurrencies = [...currencies].sort();
  const out: Observation[] = [];
  for (let d = start; d.getTime() <= end.getTime(); d = addDays(d, 1)) {
    const day = dayString(d);
    for (const currency of sortedCurrencies) {
      out.push({
        metric_key: "revenue.daily",
        period_date: day,
        dimensions: { currency },
        value_minor: revenue.get(day)?.get(currency) ?? 0,
        observed_at: observedAt,
      });
    }
    out.push({
      metric_key: "orders.daily",
      period_date: day,
      dimensions: {},
      value_num: counts.get(day) ?? 0,
      observed_at: observedAt,
    });
    const byProduct = units.get(day);
    if (byProduct) {
      for (const [ref, quantity] of [...byProduct.entries()].sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      )) {
        out.push({
          metric_key: "units.daily",
          period_date: day,
          dimensions: { product_ref: ref },
          value_num: quantity,
          observed_at: observedAt,
        });
      }
    }
  }
  return out;
}

/**
 * Idea 48: one basket per counted order created in [start, end] — the
 * same statuses and the same GMT day aggregateWooOrders uses.
 */
export function basketsOfWooOrders(
  orders: readonly WooOrder[],
  start: Date,
  end: Date,
): BasketWindow {
  const from = start.getTime();
  const until = addDays(end, 1).getTime();
  const out: BasketWindow = { from: dayString(start), to: dayString(end), orders: [] };
  for (const o of orders) {
    if (!WOO_COUNTED_STATUSES.has(o.status)) continue;
    const at = Date.parse(`${o.dateCreatedGmt}Z`);
    if (!Number.isFinite(at) || at < from || at >= until) continue;
    const lines = o.lines.map((l) => ({
      productRef: l.productId > 0 ? String(l.productId) : null,
      quantity: l.quantity,
    }));
    const basket = basketOf(String(o.id), dayString(new Date(at)), lines);
    if (basket) out.orders.push(basket);
  }
  return out;
}

/* ── stock (feature 34) ── */

export interface WooStockProduct {
  id: number;
  name: string;
  manageStock: boolean;
  quantity: number | null;
  price: string | null;
}

export function parseWooStockProduct(value: unknown): WooStockProduct {
  const p = value as {
    id?: unknown;
    name?: unknown;
    manage_stock?: unknown;
    stock_quantity?: unknown;
    price?: unknown;
  } | null;
  if (!p || typeof p.id !== "number" || typeof p.name !== "string") {
    throw new ProviderError("woocommerce: a product is missing its id or name");
  }
  return {
    id: p.id,
    name: p.name,
    manageStock: p.manage_stock === true,
    quantity: Number.isSafeInteger(p.stock_quantity) ? (p.stock_quantity as number) : null,
    price: typeof p.price === "string" && p.price.trim() !== "" ? p.price.trim() : null,
  };
}

/** Pure: a product's price in the shop's currency; null when either isn't clear (TASKS-TEDI 50). */
export function wooPrice(price: string | null, currency: string | null): PricedItem["price"] {
  if (price === null || currency === null) return null;
  try {
    const minor = decimalToMinor(price, currency);
    return minor > 0 ? { amount_minor: minor, currency } : null;
  } catch (error) {
    if (error instanceof DecimalError) return null;
    throw error;
  }
}

/** Pure: one snapshot day's observations from the store's products. */
export function aggregateWooStock(
  products: readonly WooStockProduct[],
  currency: string | null,
  day: string,
  observedAt: string,
): StockRead {
  const out: Observation[] = [];
  let untracked = 0;
  let costUnknown = 0;
  const code = currency?.toUpperCase() ?? null;
  for (const p of products) {
    if (!p.manageStock || p.quantity === null) {
      untracked += 1;
      continue;
    }
    const onHand = Math.max(0, p.quantity);
    const dims = { product_ref: String(p.id), item_name: p.name };
    out.push({
      metric_key: "stock.on_hand",
      period_date: day,
      dimensions: dims,
      value_num: onHand,
      observed_at: observedAt,
    });
    if (code !== null && p.price !== null) {
      let unit: number;
      try {
        unit = decimalToMinor(p.price, code);
      } catch (error) {
        if (error instanceof DecimalError) {
          throw new ProviderError(`woocommerce: product ${p.id}: ${error.message}`);
        }
        throw error;
      }
      out.push({
        metric_key: "stock.value_at_price",
        period_date: day,
        dimensions: { ...dims, currency: code },
        value_minor: onHand * unit,
        observed_at: observedAt,
      });
    }
    if (onHand > 0) costUnknown += 1; // no unit cost in WooCommerce core's product list
  }
  return { observations: out, untracked, cost_unknown: costUnknown };
}

/* ── the provider ── */

/** A store sync that stalls must not hang the sync cron. */
export const WOO_FETCH_TIMEOUT_MS = 20_000;

/**
 * The live fetch every WooCommerce read goes through — orders, products and
 * the stock read alike. The owner typed this address: it is resolved ONCE,
 * every address vetted (private, loopback and link-local refused, the
 * security review of 2026-10-17), and the connection PINNED to exactly the
 * vetted addresses, so no second, unvetted resolution can happen between
 * the check and the request carrying the store's key (review 2026-10-23,
 * #24). TLS still validates against the hostname. Exported for its tests.
 */
export const wooLiveFetch: WooFetch = async (url, init) => {
  let vetted: VettedAddress[];
  try {
    vetted = await vetAddresses(new URL(url));
  } catch (error) {
    // The name server didn't answer: that passes, so it is asked again.
    const why = (error as { cause?: { code?: unknown } | null }).cause?.code;
    if (typeof why === "string" && why !== "ENOTFOUND")
      throw new Error("name lookup failed", { cause: error });
    throw new ProviderError("woocommerce: that store address doesn't resolve to a public server");
  }
  const agent = new Agent({ connect: { lookup: pinnedLookup(vetted) } });
  try {
    const response = await undiciFetch(url, {
      dispatcher: agent,
      method: init.method,
      headers: init.headers,
      redirect: "manual",
      signal: AbortSignal.timeout(WOO_FETCH_TIMEOUT_MS),
    });
    // Read the body before the pinned agent closes; the caller parses it.
    const text = await response.text();
    const headers = response.headers;
    return {
      status: response.status,
      json: async () => JSON.parse(text) as unknown,
      header: (name) => headers.get(name),
    };
  } finally {
    await agent.close();
  }
};

const defaultFetch: WooFetch = wooLiveFetch;

export function createWooCommerceProvider(options: WooProviderOptions = {}): Provider {
  const ctx: Context = {
    fetch: options.fetch ?? defaultFetch,
    sleep: options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  };

  return {
    id: "woocommerce",
    label: "WooCommerce",
    scopeVerification: "probed",

    async connect(secret) {
      const forms = wholeSecrets(secret);
      for (const [i, form] of forms.entries()) {
        const cred = parseWooCredential(form);
        try {
          // Prove each read we need. per_page=1: a credential check, not a sync.
          for (const path of READ_PATHS) {
            const { body } = await wooGet(ctx, cred, path, { per_page: "1" });
            if (!Array.isArray(body)) {
              throw new ProviderError("woocommerce: unexpected response shape");
            }
          }
          return { granted_scopes: Object.keys(WOO_READ_ENDPOINTS), secret: form };
        } catch (error) {
          if (i === forms.length - 1 || !mayBeElsewhere(error)) throw error;
        }
      }
      throw new ProviderError(NO_API);
    },

    async pull(secret, cursor, now): Promise<PullPage> {
      const cred = parseWooCredential(secret);
      const plan = planWindow({
        cursor,
        now,
        historyDays: WOO_BACKFILL_DAYS,
        rereadDays: WOO_REREAD_DAYS,
        windowDays: WOO_WINDOW_DAYS,
        provider: "woocommerce",
      });
      if (plan === null) return { observations: [], cursor, done: true };

      let { start, end } = plan;
      let orders = await fetchOrders(ctx, cred, start, end);
      if (orders === "too_many") {
        const day = oneNewDay(plan);
        if (day === null) return { observations: [], cursor, done: true };
        start = day;
        end = day;
        orders = await fetchOrders(ctx, cred, start, end);
        if (orders === "too_many") {
          throw new ProviderError(
            `woocommerce: more than ${WOO_PAGE_SIZE * WOO_MAX_PAGES_PER_WINDOW} orders on ${dayString(start)}, which one sync cannot read yet`,
          );
        }
      }
      return {
        observations: aggregateWooOrders(orders, start, end, now.toISOString()),
        baskets: basketsOfWooOrders(orders, start, end),
        cursor: advanceCursor(cursor, end),
        done: end.getTime() === plan.yesterday.getTime(),
      };
    },

    async listProducts(secret): Promise<ExternalProduct[]> {
      const cred = parseWooCredential(secret);
      const out: ExternalProduct[] = [];
      for (let page = 1; page <= WOO_MAX_PRODUCT_PAGES; page += 1) {
        const { body, totalPages } = await wooGet(ctx, cred, WOO_READ_ENDPOINTS.read_products, {
          per_page: String(WOO_PAGE_SIZE),
          page: String(page),
        });
        if (!Array.isArray(body)) {
          throw new ProviderError("woocommerce: unexpected products response shape");
        }
        for (const item of body) {
          const p = item as { id?: unknown; name?: unknown; status?: unknown } | null;
          if (!p || typeof p.id !== "number" || typeof p.name !== "string") {
            throw new ProviderError("woocommerce: a product is missing its id or name");
          }
          out.push({
            ref: String(p.id),
            title: p.name,
            status: typeof p.status === "string" ? p.status : null,
          });
        }
        const lastPage = totalPages === null ? body.length < WOO_PAGE_SIZE : page >= totalPages;
        if (lastPage || body.length === 0) return out;
      }
      throw new ProviderError("woocommerce: more products than one listing reads");
    },

    async listPriced(secret, hint, max): Promise<PricedItem[]> {
      const cred = parseWooCredential(secret);
      const out: PricedItem[] = [];
      for (let page = 1; out.length < max; page += 1) {
        const { body, totalPages } = await wooGet(ctx, cred, WOO_READ_ENDPOINTS.read_products, {
          per_page: String(WOO_PAGE_SIZE),
          page: String(page),
        });
        if (!Array.isArray(body)) {
          throw new ProviderError("woocommerce: unexpected products response shape");
        }
        for (const item of body) {
          const p = parseWooStockProduct(item);
          const { status, type } = item as { status?: unknown; type?: unknown };
          out.push({
            ref: String(p.id),
            title: p.name,
            status: typeof status === "string" ? status : null,
            price: wooPrice(p.price, hint.currency),
            // WooCommerce gives a variable product its lowest variation's price.
            from: type === "variable",
          });
        }
        if (
          body.length === 0 ||
          (totalPages === null ? body.length < WOO_PAGE_SIZE : page >= totalPages)
        )
          break;
      }
      return out.slice(0, max);
    },

    async readStock(secret, now, hint): Promise<StockRead> {
      const cred = parseWooCredential(secret);
      const products: WooStockProduct[] = [];
      for (let page = 1; page <= WOO_MAX_PRODUCT_PAGES; page += 1) {
        const { body, totalPages } = await wooGet(ctx, cred, WOO_READ_ENDPOINTS.read_products, {
          per_page: String(WOO_PAGE_SIZE),
          page: String(page),
        });
        if (!Array.isArray(body)) {
          throw new ProviderError("woocommerce: unexpected products response shape");
        }
        products.push(...body.map(parseWooStockProduct));
        const lastPage = totalPages === null ? body.length < WOO_PAGE_SIZE : page >= totalPages;
        if (lastPage || body.length === 0) {
          return aggregateWooStock(products, hint.currency, dayString(now), now.toISOString());
        }
      }
      throw new TooManyProductsError("woocommerce: more products than one stock read reads");
    },
  };
}

export const woocommerceProvider = createWooCommerceProvider();
