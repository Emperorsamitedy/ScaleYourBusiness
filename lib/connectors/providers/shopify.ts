// The Shopify connector — Phase 2 Session C (P2-14..16).
//
// HOW AN OWNER CONNECTS (2026). Shopify stopped allowing new admin-created
// custom apps on 2026-01-01, so the plan's "custom app token" no longer
// exists for a new store. The replacement is an app the owner creates in
// Shopify's Dev Dashboard and installs on their own store. We store its
// store address, client ID and client secret, encrypted (rule 10), and swap
// them for a 24-hour access token with the client credentials grant. That
// grant works only when the app and the store belong to the same Shopify
// organization, which is exactly the owner-created case.
//
// READ-ONLY, PROVEN. Unlike Stripe, Shopify reports the exact scopes a
// token carries, so rule 9 is a real check here (scopeVerification:
// "reported"). The installation's scopes are read back at connect time; a
// write scope, or anything outside the registry, refuses the connection;
// and the required reads must be present. Shopify's Admin API is GraphQL,
// which sends even reads as a request body, so the guard is not "GET
// only". It is this: the only documents this module can send are the fixed
// read queries in SHOPIFY_QUERIES, the only other request is the token
// exchange, and shopify.test.ts fails the build if either changes.
//
// Requests only ever go to a *.myshopify.com address: the owner types the
// store address, and it is validated before anything is sent, so this
// server cannot be pointed somewhere else.
//
// HISTORY. Orders older than 60 days need the read_all_orders scope, which
// Shopify gives only to an app that applied for it. It is never asked for
// (TASKS-TEDI 91): the backfill reads 60 days, and a year when an app
// happens to have it. The connections screen says which.
//
// REFUSALS. Shopify names why it won't give a token (specs/
// shopify-admin-api-v1.md, "Connecting"); each reason has its own sentence
// saying what to do. Shopify's own text is never repeated: it can hold the
// client ID that was sent.
//
// THE ARITHMETIC. Revenue for a day is the total of the orders created that
// day minus what has been refunded on them, including tax and shipping as
// Stripe's charges do, excluding cancelled and test orders. A refund
// changes an order after it was counted, so every sync re-reads the last
// 30 days; a refund issued more than 30 days after its order is not
// reflected. Units per product are line items' current quantity, keyed by
// Shopify's product id (product_ref), which P2-15 maps to the owner's offers.
//
// STOCK (feature 34). Once per sync, a snapshot of every product's stock:
// the sum of its tracked variants' sellable quantity, valued at each
// variant's price and at its inventory item's unit cost. Both live under
// read_products, which the connector already holds: Shopify's docs (read
// 2026-10-22) say ProductVariant "Requires read_products access scope" and
// InventoryItem "Requires read_inventory access scope or read_products
// access scope", so no scope was added. A product with no tracked variant
// is counted, not guessed; a stocked variant without a unit cost makes the
// product's cash tied up unknown, never a partial sum. The read is all or
// nothing (the stock screens judge only the latest snapshot, so half a shop
// would make the other half vanish), and it takes as many products a page as
// Shopify's query cost allows: Shopify's page on limits (read 2026-12-31)
// caps one query at 1,000 points and gives the bucket's level and refill
// rate with every answer, so a page that costs too much is asked for again
// smaller, and an empty bucket is waited for instead of failing the read.
//
// ORDERS, PROVEN. A token can hold read_orders and still be refused every
// order: they are protected customer data, asked for in the app's own
// settings. So connecting reads one order (or none, in a new shop) before it
// says the shop is connected.
//
// BASKETS (idea 48). Each page also hands back, per counted order, the set
// of product ids its lines still hold, so bundles can be mined. They come
// from the product ids the Orders query already reads: no field, query or
// scope was added.
//
// ABANDONED CARTS (idea 47). Once per sync, the checkouts started in the
// last 60 days, finished or not, through abandonedCheckouts. Shopify's docs
// (read 2026-10-29, Admin GraphQL 2026-10): the query and AbandonedCheckout
// "Requires read_orders access scope", which the connector already holds,
// so no scope was added. Fields read: id, createdAt, updatedAt,
// completedAt, totalPriceSet, and per line title, quantity,
// originalUnitPriceSet and product { id } (Product sits under
// read_products, also held).
//
// THE SHOPPER (I-47b, owner decision 2026-10-30: "go ahead with I-47b").
// The checkout has no email field of its own; the address is on its
// customer (defaultEmailAddress.emailAddress), and the Customer type
// "Requires read_customers access scope", now an optional fourth scope,
// like read_all_orders. With it the read uses a second fixed document,
// abandoned_checkouts_shoppers, which adds exactly
// customer { defaultEmailAddress { emailAddress marketingState
// marketingUpdatedAt marketingOptInLevel } } and nothing else of the
// customer: no name, phone or address. The email is hashed by the store on
// the way in and never kept on the cart (lib/carts/store.ts);
// marketingState SUBSCRIBED becomes accepts_marketing, and
// lib/carts/consent.ts turns it into a contact's recorded consent (I-47a,
// owner 2026-10-30), keeping the address on that contact only. Without the
// scope the plain document is sent.
//
// THE RE-CHECK (review 2026-11-01). Carts are read for 60 days, so a
// contact made from a checkout would stop following Shopify once its cart
// aged out. customer_marketing reads, for up to 200 such addresses a sync
// (ten per query, quoted exact matches joined by OR, Shopify's search
// syntax read 2026-11-01), the same four fields of defaultEmailAddress and
// nothing else, under the same read_customers.
// Email is protected customer data, level 2, which Shopify's page (read
// 2026-10-30) lists as "Always available" to custom apps. If Shopify
// withholds it anyway (ACCESS_DENIED, or "not approved to access the
// Customer object"), the read falls back to the plain document once and
// reports shopper "refused", so carts are still counted and the screen
// says why none is matched.

import { basketOf } from "../baskets";
import { addDays, advanceCursor, dayString, isoSeconds, oneNewDay, planWindow } from "../days";
import { DecimalError, decimalToMinor } from "../decimal";
import { HourlyBuckets } from "../hourly";
import type {
  BasketWindow,
  CartRead,
  ExternalCart,
  ExternalProduct,
  MarketingState,
  MarketingStatesRead,
  Observation,
  PricedItem,
  Provider,
  PullPage,
  StockRead,
} from "../provider";
import { ProviderError, TooManyCartsError, TooManyProductsError } from "../provider";
import { AccessEndedError } from "../oauth/errors";
import { heldAccess } from "../oauth/held";
import { SCOPE_REGISTRY } from "../scopes";

/** Pinned to the latest stable version (supported for at least 12 months). */
export const SHOPIFY_API_VERSION = "2026-07";

export const SHOPIFY_REQUIRED_SCOPES = ["read_orders", "read_products"] as const;
export const SHOPIFY_ALL_ORDERS_SCOPE = "read_all_orders";
/** Optional (I-47b): a cart's shopper, so it can be matched to a contact. */
export const SHOPIFY_CUSTOMERS_SCOPE = "read_customers";
export const SHOPIFY_FULL_HISTORY_DAYS = 365;
/** What Shopify lets a token see without read_all_orders. */
export const SHOPIFY_DEFAULT_HISTORY_DAYS = 60;
export const SHOPIFY_WINDOW_DAYS = 30;
export const SHOPIFY_REREAD_DAYS = 30;
/** Orders per page × line items per order: the largest first, and smaller when Shopify says it costs too much. */
export const SHOPIFY_ORDERS_PAGE = 50;
export const SHOPIFY_LINE_ITEMS_PAGE = 15;
export const SHOPIFY_MAX_PAGES_PER_WINDOW = 100;
export const SHOPIFY_MAX_LINE_ITEM_PAGES = 20;
export const SHOPIFY_MAX_PRODUCT_PAGES = 40;
export const SHOPIFY_MAX_ATTEMPTS = 3;
/** Products per stock page: the largest first, and smaller when Shopify says it costs too much. */
export const SHOPIFY_STOCK_PAGE = 50;
export const SHOPIFY_STOCK_VARIANTS = 50;
/** 20,000 products at the full page; fewer in a shop whose pages have to be smaller. */
export const SHOPIFY_MAX_STOCK_PAGES = 400;
/** The page sizes tried in turn when a query costs too much. */
const SMALLER_PAGES = [20, 10, 5, 2] as const;
/** The longest wait for Shopify's bucket to refill between two tries. */
export const SHOPIFY_MAX_THROTTLE_WAIT_MS = 20_000;
/** Carts per page × lines per cart stays under the 1,000-point query cost cap. */
export const SHOPIFY_CARTS_PAGE = 50;
export const SHOPIFY_CART_LINES = 15;
export const SHOPIFY_MAX_CART_PAGES = 40;
/** Review 2026-11-01: addresses per re-check query, and per sync at most. */
export const SHOPIFY_MARKETING_BATCH = 10;
export const SHOPIFY_MAX_MARKETING = 200;

/**
 * Every document this module can send. All are read queries; the source
 * scan in shopify.test.ts holds that true.
 */
export const SHOPIFY_QUERIES = {
  access_scopes: `query AccessScopes {
  currentAppInstallation {
    accessScopes {
      handle
    }
  }
}`,
  orders: `query Orders($first: Int!, $lineItems: Int!, $after: String, $search: String!) {
  shop {
    createdAt
  }
  orders(first: $first, after: $after, sortKey: CREATED_AT, query: $search) {
    nodes {
      id
      createdAt
      cancelledAt
      test
      totalPriceSet {
        shopMoney {
          amount
          currencyCode
        }
      }
      totalRefundedSet {
        shopMoney {
          amount
          currencyCode
        }
      }
      lineItems(first: $lineItems) {
        nodes {
          currentQuantity
          product {
            id
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`,
  order_line_items: `query OrderLineItems($id: ID!, $after: String) {
  order(id: $id) {
    lineItems(first: 250, after: $after) {
      nodes {
        currentQuantity
        product {
          id
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
}`,
  products: `query Products($after: String) {
  products(first: 250, after: $after) {
    nodes {
      id
      title
      status
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`,
  /** Fifty at a time: each product's price range is three more objects against the query's cost. */
  priced_products: `query PricedProducts($after: String) {
  products(first: 50, after: $after) {
    nodes {
      id
      title
      status
      priceRangeV2 {
        minVariantPrice {
          amount
          currencyCode
        }
        maxVariantPrice {
          amount
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`,
  stock: `query Stock($first: Int!, $variants: Int!, $after: String) {
  shop {
    currencyCode
  }
  products(first: $first, after: $after) {
    nodes {
      id
      title
      variants(first: $variants) {
        nodes {
          inventoryQuantity
          price
          inventoryItem {
            tracked
            unitCost {
              amount
              currencyCode
            }
          }
        }
        pageInfo {
          hasNextPage
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`,
  abandoned_checkouts: `query AbandonedCheckouts($first: Int!, $lineItems: Int!, $after: String, $search: String!) {
  abandonedCheckouts(first: $first, after: $after, sortKey: CREATED_AT, query: $search) {
    nodes {
      id
      createdAt
      updatedAt
      completedAt
      totalPriceSet {
        shopMoney {
          amount
          currencyCode
        }
      }
      lineItems(first: $lineItems) {
        nodes {
          title
          quantity
          originalUnitPriceSet {
            shopMoney {
              amount
              currencyCode
            }
          }
          product {
            id
          }
        }
        pageInfo {
          hasNextPage
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`,
  abandoned_checkouts_shoppers: `query AbandonedCheckoutsShoppers($first: Int!, $lineItems: Int!, $after: String, $search: String!) {
  abandonedCheckouts(first: $first, after: $after, sortKey: CREATED_AT, query: $search) {
    nodes {
      id
      createdAt
      updatedAt
      completedAt
      customer {
        defaultEmailAddress {
          emailAddress
          marketingState
          marketingUpdatedAt
          marketingOptInLevel
        }
      }
      totalPriceSet {
        shopMoney {
          amount
          currencyCode
        }
      }
      lineItems(first: $lineItems) {
        nodes {
          title
          quantity
          originalUnitPriceSet {
            shopMoney {
              amount
              currencyCode
            }
          }
          product {
            id
          }
        }
        pageInfo {
          hasNextPage
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`,
  customer_marketing: `query CustomerMarketing($first: Int!, $search: String!) {
  customers(first: $first, query: $search) {
    nodes {
      defaultEmailAddress {
        emailAddress
        marketingState
        marketingUpdatedAt
        marketingOptInLevel
      }
    }
  }
}`,
} as const;

export type ShopifyQueryName = keyof typeof SHOPIFY_QUERIES;

export interface ShopifyRequestInit {
  method: "POST";
  headers: Record<string, string>;
  body: string;
}

export interface ShopifyResponse {
  status: number;
  json(): Promise<unknown>;
  /** The raw body, for a refusal Shopify may send as a page instead of JSON. Read one or the other. */
  text?(): Promise<string>;
}

export type ShopifyFetch = (url: string, init: ShopifyRequestInit) => Promise<ShopifyResponse>;

export interface ShopifyProviderOptions {
  fetch?: ShopifyFetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface ShopifyCredential {
  shop: string;
  client_id: string;
  client_secret: string;
  /** One-button access (specs/one-button-connect-v1.md): used as it is, renewed by lib/connectors/oauth. */
  held?: { token: string; scopes: string[] };
}

const SHOP_RE = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;

/**
 * Pure: the *.myshopify.com host in whatever a person typed: the bare name,
 * the address with or without https://, a page of the store, or the admin's
 * own address (admin.shopify.com/store/<name>). A custom domain comes back as
 * it is, and SHOP_RE refuses it: only Shopify knows which store it belongs to.
 */
export function shopHost(typed: string): string {
  const address = typed
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "");
  const admin = /^admin\.shopify\.com\/store\/([a-z0-9-]+)/.exec(address)?.[1];
  if (admin !== undefined) return `${admin}.myshopify.com`;
  const host = address
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "")
    .replace(/^www\./, "");
  if (/^[a-z0-9][a-z0-9-]*$/.test(host)) return `${host}.myshopify.com`;
  return host.endsWith(".myshopify") ? `${host}.com` : host;
}

/**
 * Parse the stored credential. The store address is normalised and must be
 * a *.myshopify.com host: this is the guard that keeps every request on
 * Shopify.
 */
export function parseShopifyCredential(secret: string): ShopifyCredential {
  let raw: unknown;
  try {
    raw = JSON.parse(secret);
  } catch {
    throw new ProviderError(
      "shopify: the store address, client ID and client secret are all needed",
    );
  }
  const c = (raw ?? {}) as Partial<Record<keyof ShopifyCredential, unknown>>;
  const shop = typeof c.shop === "string" ? shopHost(c.shop) : "";
  if (!SHOP_RE.test(shop)) {
    throw new ProviderError(
      "shopify: enter the store address that ends in .myshopify.com. In Shopify, it's under Settings, then Domains",
    );
  }
  const held = heldAccess(secret);
  if (held !== null) {
    return {
      shop,
      client_id: "",
      client_secret: "",
      held: { token: held.access_token, scopes: splitScopes(held["scope"]) },
    };
  }
  const client_id = typeof c.client_id === "string" ? c.client_id.trim() : "";
  const client_secret = typeof c.client_secret === "string" ? c.client_secret.trim() : "";
  if (client_id === "" || client_secret === "") {
    throw new ProviderError("shopify: both the client ID and the client secret are needed");
  }
  return { shop, client_id, client_secret };
}

interface Token {
  value: string;
  scopes: string[];
  expiresAt: number;
}

interface Context {
  fetch: ShopifyFetch;
  sleep: (ms: number) => Promise<void>;
  tokens: Map<string, Token>;
}

function backoffMs(attempt: number): number {
  return 1000 * attempt + Math.floor(Math.random() * 250);
}

function splitScopes(scope: unknown): string[] {
  return typeof scope === "string"
    ? scope
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter((s) => s !== "")
    : [];
}

/** Why Shopify gave no token, by the code it names, and what to do about it. */
const TOKEN_REFUSALS: readonly (readonly [code: string, sentence: string])[] = [
  [
    "app_not_installed",
    "shopify: the app isn't installed on this store. Open it in the Dev Dashboard, choose Install app and pick this store",
  ],
  [
    "shop_not_permitted",
    "shopify: the app and the store are in different Shopify organizations. Create the app in the organization your store is in",
  ],
  [
    "application_cannot_be_found",
    "shopify: no app has this client ID. Copy the Client ID again from the app's Settings in the Dev Dashboard",
  ],
];

const CREDENTIALS_REFUSED =
  "shopify: the client ID or client secret wasn't accepted. Copy both again from the app's Settings in the Dev Dashboard";

const PERMISSION_MISSING =
  "shopify: the app is missing a permission. In its Versions, add read_orders and read_products under Scopes, choose Release, then accept the change in Shopify";

/**
 * The app holds read_orders, but orders are protected customer data and the
 * app hasn't asked for them (Settings, Access requests in the Dev Dashboard).
 */
const ORDERS_PROTECTED =
  "shopify: the app isn't allowed to read orders yet. In its Settings, choose Manage beside the protected customer data, then Request access";

/**
 * Pure: Shopify withheld protected data other than a customer's: "This app is
 * not approved to access the Order object. See …/protected-customer-data". A
 * refused customer keeps its own handling (customerDataRefused).
 */
export function ordersProtected(message: string): boolean {
  return (
    /not approved to access|protected[ -]customer[ -]data/i.test(message) &&
    !/(?:not approved to access the|access denied for) customers?\b/i.test(message)
  );
}

/** The sentence for a refused token request. A code may come as JSON or inside a page. */
async function tokenRefusal(response: ShopifyResponse): Promise<string> {
  const body = await (
    response.text ? response.text() : response.json().then((b) => JSON.stringify(b))
  ).catch(() => "");
  const known = TOKEN_REFUSALS.find(([code]) => body.includes(code));
  if (known) return known[1];
  if (response.status === 404) {
    return "shopify: there's no store at this address. In Shopify, copy the one ending in .myshopify.com from Settings, then Domains";
  }
  if (response.status === 429 || response.status >= 500) {
    return `shopify: request failed with status ${response.status}`;
  }
  return CREDENTIALS_REFUSED;
}

/**
 * Pure: the refusal for an app that holds scopes beyond the registry's reads:
 * while it is being connected, or later on a connection that stands.
 */
export function shopifyExtraScopes(scopes: readonly string[], standing = false): string {
  const extra = scopes.join(", ");
  return standing
    ? `shopify: the app may do more than ScaleX allows. In its Versions, remove ${extra} from Scopes, choose Release, then press Read now`
    : `shopify: the app may do more than ScaleX allows. In its Versions, remove ${extra} from Scopes, choose Release, then connect again`;
}

/** One query cost more than Shopify runs at once: the same one, with a smaller page, is within it. */
class QueryTooBigError extends ProviderError {}

/** Pure: how long until the bucket holds what this query costs, from the figures Shopify sends with the refusal. */
export function throttleWaitMs(extensions: unknown): number | null {
  const cost = (
    extensions as {
      cost?: {
        requestedQueryCost?: unknown;
        throttleStatus?: { currentlyAvailable?: unknown; restoreRate?: unknown };
      };
    } | null
  )?.cost;
  const asked = cost?.requestedQueryCost;
  const left = cost?.throttleStatus?.currentlyAvailable;
  const rate = cost?.throttleStatus?.restoreRate;
  if (typeof asked !== "number" || typeof left !== "number" || typeof rate !== "number") {
    return null;
  }
  if (rate <= 0) return null;
  const ms = Math.ceil((Math.max(0, asked - left) / rate) * 1000);
  return Math.min(ms, SHOPIFY_MAX_THROTTLE_WAIT_MS);
}

const tokenKey = (cred: ShopifyCredential) => `${cred.shop}|${cred.client_id}`;

/** A 24-hour token from the client credentials grant, cached until shortly before it expires. */
async function accessToken(ctx: Context, cred: ShopifyCredential, fresh = false): Promise<Token> {
  if (cred.held) return { value: cred.held.token, scopes: cred.held.scopes, expiresAt: Infinity };
  const cacheKey = tokenKey(cred);
  const cached = ctx.tokens.get(cacheKey);
  if (!fresh && cached && cached.expiresAt - 60_000 > Date.now()) return cached;

  const url = `https://${cred.shop}/admin/oauth/access_token`;
  for (let attempt = 1; ; attempt += 1) {
    let response: ShopifyResponse;
    try {
      response = await ctx.fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: cred.client_id,
          client_secret: cred.client_secret,
        }).toString(),
      });
    } catch {
      if (attempt >= SHOPIFY_MAX_ATTEMPTS) {
        throw new ProviderError(`shopify: network failure after ${attempt} attempts`);
      }
      await ctx.sleep(backoffMs(attempt));
      continue;
    }
    if ((response.status === 429 || response.status >= 500) && attempt < SHOPIFY_MAX_ATTEMPTS) {
      await ctx.sleep(backoffMs(attempt));
      continue;
    }
    if (response.status !== 200) {
      throw new ProviderError(await tokenRefusal(response));
    }
    const body = (await response.json().catch(() => null)) as {
      access_token?: unknown;
      scope?: unknown;
      expires_in?: unknown;
    } | null;
    if (typeof body?.access_token !== "string" || body.access_token === "") {
      throw new ProviderError("shopify: the token response had no access token");
    }
    const seconds = typeof body.expires_in === "number" ? body.expires_in : 3600;
    const token: Token = {
      value: body.access_token,
      scopes: splitScopes(body.scope),
      expiresAt: Date.now() + seconds * 1000,
    };
    ctx.tokens.set(cacheKey, token);
    return token;
  }
}

/** One read query. Throttling, expired tokens and server errors retry to the cap. */
async function graphql(
  ctx: Context,
  cred: ShopifyCredential,
  name: ShopifyQueryName,
  variables: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const url = `https://${cred.shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;
  let fresh = false;

  for (let attempt = 1; ; attempt += 1) {
    const token = await accessToken(ctx, cred, fresh);
    fresh = false;
    let response: ShopifyResponse;
    try {
      response = await ctx.fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "x-shopify-access-token": token.value,
        },
        body: JSON.stringify({ query: SHOPIFY_QUERIES[name], variables }),
      });
    } catch {
      if (attempt >= SHOPIFY_MAX_ATTEMPTS) {
        throw new ProviderError(`shopify: network failure after ${attempt} attempts`);
      }
      await ctx.sleep(backoffMs(attempt));
      continue;
    }

    // One-button access was renewed before this read, so a refusal is the shop's own.
    if (response.status === 401 && cred.held) throw new AccessEndedError("shopify");
    if (response.status === 401 && attempt < SHOPIFY_MAX_ATTEMPTS) {
      fresh = true; // the token expired or was revoked: exchange again once
      continue;
    }
    if (response.status === 401) {
      throw new ProviderError(
        "shopify: the store no longer accepts the app. Install it again from the Dev Dashboard, then connect again",
      );
    }
    if (response.status === 403) {
      const said = (await response.text?.().catch(() => "")) ?? "";
      throw new ProviderError(ordersProtected(said) ? ORDERS_PROTECTED : PERMISSION_MISSING);
    }
    if ((response.status === 429 || response.status >= 500) && attempt < SHOPIFY_MAX_ATTEMPTS) {
      await ctx.sleep(backoffMs(attempt));
      continue;
    }
    if (response.status !== 200) {
      throw new ProviderError(`shopify: request failed with status ${response.status}`);
    }

    const body = (await response.json().catch(() => null)) as {
      data?: unknown;
      errors?: { message?: unknown; extensions?: { code?: unknown } }[];
      extensions?: unknown;
    } | null;
    const errors = Array.isArray(body?.errors) ? body.errors : [];
    if (errors.some((e) => e?.extensions?.code === "THROTTLED")) {
      if (attempt < SHOPIFY_MAX_ATTEMPTS) {
        await ctx.sleep(Math.max(backoffMs(attempt), throttleWaitMs(body?.extensions) ?? 0));
        continue;
      }
      throw new ProviderError(`shopify: still throttled after ${attempt} attempts`);
    }
    if (errors.length > 0) {
      const message = errors
        .map((e) => (typeof e?.message === "string" ? e.message : "unknown error"))
        .join("; ");
      if (errors.some((e) => e?.extensions?.code === "MAX_COST_EXCEEDED")) {
        throw new QueryTooBigError(`shopify: ${message}`);
      }
      if (ordersProtected(message)) throw new ProviderError(ORDERS_PROTECTED);
      // A scope taken off after connecting. Customer data keeps its own handling (customerDataRefused).
      if (/required access/i.test(message) && !/customer/i.test(message)) {
        throw new ProviderError(PERMISSION_MISSING);
      }
      throw new ProviderError(`shopify: ${message}`);
    }
    if (body?.data === null || typeof body?.data !== "object") {
      throw new ProviderError("shopify: unexpected response shape");
    }
    return body.data as Record<string, unknown>;
  }
}

/**
 * A paged query at the largest page Shopify will run: one that costs too much
 * is sent again smaller, and what follows stays at that size.
 */
function fittingPages(ctx: Context, cred: ShopifyCredential, name: ShopifyQueryName, size: number) {
  const smaller = SMALLER_PAGES.filter((n) => n < size);
  let first = size;
  return async (variables: Record<string, unknown>): Promise<Record<string, unknown>> => {
    for (;;) {
      try {
        return await graphql(ctx, cred, name, { ...variables, first });
      } catch (error) {
        const next = smaller.shift();
        if (!(error instanceof QueryTooBigError) || next === undefined) throw error;
        first = next;
      }
    }
  };
}

/* ── parsing ── */

interface Connection<T> {
  nodes: T[];
  hasNextPage: boolean;
  endCursor: string | null;
}

function parseConnection(value: unknown, what: string): Connection<unknown> {
  const c = value as { nodes?: unknown; pageInfo?: { hasNextPage?: unknown; endCursor?: unknown } };
  if (!c || !Array.isArray(c.nodes) || typeof c.pageInfo?.hasNextPage !== "boolean") {
    throw new ProviderError(`shopify: unexpected ${what} response shape`);
  }
  return {
    nodes: c.nodes,
    hasNextPage: c.pageInfo.hasNextPage,
    endCursor: typeof c.pageInfo.endCursor === "string" ? c.pageInfo.endCursor : null,
  };
}

export interface ShopifyLine {
  quantity: number;
  productRef: string | null;
}

export interface ShopifyOrder {
  id: string;
  createdAt: string;
  cancelledAt: string | null;
  test: boolean;
  total: string;
  refunded: string;
  currency: string;
  lines: ShopifyLine[];
}

function parseLine(value: unknown): ShopifyLine {
  const l = value as { currentQuantity?: unknown; product?: { id?: unknown } | null };
  if (!l || !Number.isSafeInteger(l.currentQuantity)) {
    throw new ProviderError("shopify: a line item is missing its quantity");
  }
  return {
    quantity: l.currentQuantity as number,
    // A custom line item has no product; it counts toward revenue, not units.
    productRef: typeof l.product?.id === "string" ? l.product.id : null,
  };
}

function money(value: unknown): { amount: string; currencyCode: string } | null {
  const m = (value as { shopMoney?: { amount?: unknown; currencyCode?: unknown } } | null)
    ?.shopMoney;
  return typeof m?.amount === "string" && typeof m.currencyCode === "string"
    ? { amount: m.amount, currencyCode: m.currencyCode }
    : null;
}

function parseOrder(value: unknown): { order: ShopifyOrder; moreLines: string | null } {
  const o = value as {
    id?: unknown;
    createdAt?: unknown;
    cancelledAt?: unknown;
    test?: unknown;
    totalPriceSet?: unknown;
    totalRefundedSet?: unknown;
    lineItems?: unknown;
  };
  const total = money(o?.totalPriceSet);
  const refunded = money(o?.totalRefundedSet);
  if (
    !o ||
    typeof o.id !== "string" ||
    typeof o.createdAt !== "string" ||
    (o.cancelledAt !== null && typeof o.cancelledAt !== "string") ||
    typeof o.test !== "boolean" ||
    total === null ||
    refunded === null
  ) {
    throw new ProviderError("shopify: an order is missing a field the connector relies on");
  }
  const lines = parseConnection(o.lineItems, "line items");
  return {
    order: {
      id: o.id,
      createdAt: o.createdAt,
      cancelledAt: o.cancelledAt as string | null,
      test: o.test,
      total: total.amount,
      refunded: refunded.amount,
      currency: total.currencyCode,
      lines: lines.nodes.map(parseLine),
    },
    moreLines: lines.hasNextPage ? lines.endCursor : null,
  };
}

async function remainingLines(
  ctx: Context,
  cred: ShopifyCredential,
  orderId: string,
  cursor: string,
): Promise<ShopifyLine[]> {
  const out: ShopifyLine[] = [];
  let after: string | null = cursor;
  for (let page = 0; page < SHOPIFY_MAX_LINE_ITEM_PAGES && after !== null; page += 1) {
    const data = await graphql(ctx, cred, "order_line_items", { id: orderId, after });
    const order = data["order"] as { lineItems?: unknown } | null;
    const lines = parseConnection(order?.lineItems, "line items");
    out.push(...lines.nodes.map(parseLine));
    after = lines.hasNextPage ? lines.endCursor : null;
  }
  if (after !== null) {
    throw new ProviderError(`shopify: order ${orderId} has more line items than one sync reads`);
  }
  return out;
}

/** One order of the last 60 days, asked for and thrown away: only whether Shopify lets the app read them. */
async function proveOrders(ctx: Context, cred: ShopifyCredential): Promise<void> {
  const since = addDays(new Date(), -SHOPIFY_DEFAULT_HISTORY_DAYS);
  const data = await graphql(ctx, cred, "orders", {
    first: 1,
    lineItems: 1,
    after: null,
    search: `created_at:>='${isoSeconds(since)}'`,
  });
  parseConnection(data["orders"], "orders");
}

/** Audit S3: the day the shop was created, read beside the orders; null when not given. */
export function shopOpenedAt(shop: unknown): Date | null {
  if (shop === null || typeof shop !== "object") return null;
  const raw = (shop as { createdAt?: unknown }).createdAt;
  if (typeof raw !== "string") return null;
  const at = new Date(raw);
  return Number.isFinite(at.getTime()) ? at : null;
}

async function fetchOrders(
  ctx: Context,
  cred: ShopifyCredential,
  start: Date,
  end: Date,
  opened?: { at: Date | null },
): Promise<ShopifyOrder[] | "too_many"> {
  const search = `created_at:>='${isoSeconds(start)}' created_at:<'${isoSeconds(addDays(end, 1))}'`;
  const out: ShopifyOrder[] = [];
  const next = fittingPages(ctx, cred, "orders", SHOPIFY_ORDERS_PAGE);
  let after: string | null = null;
  for (let page = 0; page < SHOPIFY_MAX_PAGES_PER_WINDOW; page += 1) {
    const data = await next({
      lineItems: SHOPIFY_LINE_ITEMS_PAGE,
      after,
      search,
    });
    if (opened && page === 0) opened.at = shopOpenedAt(data["shop"]);
    const orders = parseConnection(data["orders"], "orders");
    for (const node of orders.nodes) {
      const { order, moreLines } = parseOrder(node);
      if (moreLines !== null)
        order.lines.push(...(await remainingLines(ctx, cred, order.id, moreLines)));
      out.push(order);
    }
    if (!orders.hasNextPage) return out;
    if (orders.endCursor === null) {
      throw new ProviderError("shopify: hasNextPage without a cursor to continue from");
    }
    after = orders.endCursor;
  }
  return "too_many";
}

/* ── arithmetic ── */

/**
 * Daily observations for every day in [start, end]: revenue per currency
 * (zero days included), order count (zero days included), and units per
 * product for products that sold. A day before the shop existed is not a
 * day of zero sales but a day nothing could sell (audit S3): with
 * `openedAt` given, those days get no observation at all — a gap, which
 * the monthly figure then counts as unread rather than as zero.
 */
export function aggregateOrders(
  orders: readonly ShopifyOrder[],
  start: Date,
  end: Date,
  observedAt: string,
  openedAt: Date | null = null,
): Observation[] {
  const openedDay = openedAt === null ? null : dayString(openedAt);
  const revenue = new Map<string, Map<string, number>>();
  const counts = new Map<string, number>();
  const units = new Map<string, Map<string, number>>();
  const currencies = new Set<string>();
  const hourly = new HourlyBuckets(); // P2-27
  const from = start.getTime();
  const until = addDays(end, 1).getTime();

  for (const o of orders) {
    if (o.test || o.cancelledAt !== null) continue;
    const at = Date.parse(o.createdAt);
    if (!Number.isFinite(at) || at < from || at >= until) continue;
    const day = dayString(new Date(at));
    const currency = o.currency.toUpperCase();
    let net: number;
    try {
      net = decimalToMinor(o.total, currency) - decimalToMinor(o.refunded, currency);
    } catch (error) {
      if (error instanceof DecimalError) {
        throw new ProviderError(`shopify: order ${o.id}: ${error.message}`);
      }
      throw error;
    }
    currencies.add(currency);
    const byCurrency = revenue.get(day) ?? new Map<string, number>();
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + net);
    revenue.set(day, byCurrency);
    counts.set(day, (counts.get(day) ?? 0) + 1);
    hourly.addRevenue(at, currency, net);
    hourly.addOrder(at);

    for (const line of o.lines) {
      if (line.productRef === null || line.quantity <= 0) continue;
      const byProduct = units.get(day) ?? new Map<string, number>();
      byProduct.set(line.productRef, (byProduct.get(line.productRef) ?? 0) + line.quantity);
      units.set(day, byProduct);
    }
  }

  const sortedCurrencies = [...currencies].sort();
  const out: Observation[] = [];
  for (let d = start; d.getTime() <= end.getTime(); d = addDays(d, 1)) {
    const day = dayString(d);
    if (openedDay !== null && day < openedDay) continue;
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
      for (const [productRef, quantity] of [...byProduct.entries()].sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      )) {
        out.push({
          metric_key: "units.daily",
          period_date: day,
          dimensions: { product_ref: productRef },
          value_num: quantity,
          observed_at: observedAt,
        });
      }
    }
  }
  out.push(...hourly.observations(observedAt));
  return out;
}

/**
 * Idea 48: one basket per counted order created in [start, end] — the
 * same orders aggregateOrders counts (no test or cancelled order), on the
 * same UTC day, with the products still in it.
 */
export function basketsOfOrders(
  orders: readonly ShopifyOrder[],
  start: Date,
  end: Date,
): BasketWindow {
  const from = start.getTime();
  const until = addDays(end, 1).getTime();
  const out: BasketWindow = { from: dayString(start), to: dayString(end), orders: [] };
  for (const o of orders) {
    if (o.test || o.cancelledAt !== null) continue;
    const at = Date.parse(o.createdAt);
    if (!Number.isFinite(at) || at < from || at >= until) continue;
    const basket = basketOf(o.id, dayString(new Date(at)), o.lines);
    if (basket) out.orders.push(basket);
  }
  return out;
}

/* ── stock (feature 34) ── */

export interface ShopifyStockVariant {
  quantity: number | null;
  price: string;
  tracked: boolean;
  unitCost: { amount: string; currencyCode: string } | null;
}

export interface ShopifyStockProduct {
  id: string;
  title: string;
  variants: ShopifyStockVariant[];
  /** More variants than one page reads: the product is counted, not summed short. */
  truncated: boolean;
}

/** Pure: one product with its price range; a price that isn't clear is left out (TASKS-TEDI 50). */
export function parsePricedProduct(value: unknown): PricedItem {
  const p = value as {
    id?: unknown;
    title?: unknown;
    status?: unknown;
    priceRangeV2?: {
      minVariantPrice?: { amount?: unknown; currencyCode?: unknown };
      maxVariantPrice?: { amount?: unknown };
    } | null;
  } | null;
  if (!p || typeof p.id !== "string" || typeof p.title !== "string") {
    throw new ProviderError("shopify: a product is missing its id or title");
  }
  const min = p.priceRangeV2?.minVariantPrice;
  const max = p.priceRangeV2?.maxVariantPrice?.amount;
  let price: PricedItem["price"] = null;
  if (typeof min?.amount === "string" && typeof min.currencyCode === "string") {
    try {
      const minor = decimalToMinor(min.amount, min.currencyCode);
      if (minor > 0) price = { amount_minor: minor, currency: min.currencyCode };
    } catch (error) {
      if (!(error instanceof DecimalError)) throw error;
    }
  }
  return {
    ref: p.id,
    title: p.title,
    status: typeof p.status === "string" ? p.status : null,
    price,
    from: price !== null && typeof max === "string" && Number(max) !== Number(min?.amount),
  };
}

export function parseStockProduct(value: unknown): ShopifyStockProduct {
  const p = value as { id?: unknown; title?: unknown; variants?: unknown } | null;
  if (!p || typeof p.id !== "string" || typeof p.title !== "string") {
    throw new ProviderError("shopify: a product is missing its id or title");
  }
  const v = p.variants as { nodes?: unknown; pageInfo?: { hasNextPage?: unknown } } | null;
  if (!v || !Array.isArray(v.nodes)) {
    throw new ProviderError("shopify: unexpected variants response shape");
  }
  const variants = v.nodes.map((node): ShopifyStockVariant => {
    const n = node as {
      inventoryQuantity?: unknown;
      price?: unknown;
      inventoryItem?: { tracked?: unknown; unitCost?: unknown } | null;
    } | null;
    if (!n || typeof n.price !== "string") {
      throw new ProviderError("shopify: a variant is missing its price");
    }
    const cost = n.inventoryItem?.unitCost as { amount?: unknown; currencyCode?: unknown } | null;
    return {
      quantity: Number.isSafeInteger(n.inventoryQuantity) ? (n.inventoryQuantity as number) : null,
      price: n.price,
      tracked: n.inventoryItem?.tracked === true,
      unitCost:
        cost && typeof cost.amount === "string" && typeof cost.currencyCode === "string"
          ? { amount: cost.amount, currencyCode: cost.currencyCode }
          : null,
    };
  });
  return { id: p.id, title: p.title, variants, truncated: v.pageInfo?.hasNextPage === true };
}

/** Pure: a variant's own unit cost in minor units of the shop's currency, or null (none, another currency, unreadable). */
function unitMinor(v: ShopifyStockProduct["variants"][number], code: string): number | null {
  if (!v.unitCost || v.unitCost.currencyCode.toUpperCase() !== code) return null;
  try {
    return decimalToMinor(v.unitCost.amount, code);
  } catch {
    return null;
  }
}

/**
 * Pure: one snapshot day's observations from the store's products. Per
 * product: units on hand (tracked variants, an oversold negative counting
 * as none), their value at price, and at cost when every stocked variant
 * has a cost in the shop's currency; and the unit cost itself when every
 * tracked variant has the same one (P6-04: a purchase order's price).
 */
export function aggregateStock(
  products: readonly ShopifyStockProduct[],
  currency: string,
  day: string,
  observedAt: string,
): StockRead {
  const out: Observation[] = [];
  let untracked = 0;
  let costUnknown = 0;
  const code = currency.toUpperCase();
  for (const p of products) {
    const tracked = p.variants.filter((v) => v.tracked && v.quantity !== null);
    if (p.truncated || tracked.length === 0) {
      untracked += 1;
      continue;
    }
    let onHand = 0;
    let atPrice = 0;
    let atCost: number | null = 0;
    // P6-04 decision 4: the one unit cost every tracked variant shares, sold
    // out or not; undefined until a variant is seen, null once two differ or
    // one has none. Never an average.
    let unit: number | null | undefined;
    try {
      for (const v of tracked) {
        const q = Math.max(0, v.quantity ?? 0);
        onHand += q;
        atPrice += q * decimalToMinor(v.price, code);
        const own = unitMinor(v, code);
        unit = unit === undefined || unit === own ? own : null;
        if (q === 0 || atCost === null) continue;
        atCost =
          v.unitCost && v.unitCost.currencyCode.toUpperCase() === code
            ? atCost + q * decimalToMinor(v.unitCost.amount, code)
            : null;
      }
    } catch (error) {
      if (error instanceof DecimalError) {
        throw new ProviderError(`shopify: product ${p.id}: ${error.message}`);
      }
      throw error;
    }
    const dims = { product_ref: p.id, item_name: p.title };
    out.push({
      metric_key: "stock.on_hand",
      period_date: day,
      dimensions: dims,
      value_num: onHand,
      observed_at: observedAt,
    });
    out.push({
      metric_key: "stock.value_at_price",
      period_date: day,
      dimensions: { ...dims, currency: code },
      value_minor: atPrice,
      observed_at: observedAt,
    });
    if (atCost === null) {
      costUnknown += 1;
    } else {
      out.push({
        metric_key: "stock.value_at_cost",
        period_date: day,
        dimensions: { ...dims, currency: code },
        value_minor: atCost,
        observed_at: observedAt,
      });
    }
    if (typeof unit === "number") {
      out.push({
        metric_key: "stock.unit_cost",
        period_date: day,
        dimensions: { ...dims, currency: code },
        value_minor: unit,
        observed_at: observedAt,
      });
    }
  }
  return { observations: out, untracked, cost_unknown: costUnknown };
}

/* ── abandoned carts (idea 47) ── */

/**
 * Pure: one cart from the AbandonedCheckouts response, amounts in minor
 * units of the shop's currency. With `withShopper` (the shoppers document)
 * the customer's email and marketing tick are read too; a checkout with no
 * customer (a draft order, an app) or no email has none. Without it the
 * shopper is never part of it: the document didn't ask.
 */
export function parseCart(value: unknown, withShopper = false): ExternalCart {
  const c = value as {
    id?: unknown;
    customer?: Shopper | null;
    createdAt?: unknown;
    updatedAt?: unknown;
    completedAt?: unknown;
    totalPriceSet?: unknown;
    lineItems?: { nodes?: unknown; pageInfo?: { hasNextPage?: unknown } } | null;
  } | null;
  const total = money(c?.totalPriceSet);
  if (
    !c ||
    typeof c.id !== "string" ||
    typeof c.createdAt !== "string" ||
    typeof c.updatedAt !== "string" ||
    (c.completedAt !== null && typeof c.completedAt !== "string") ||
    total === null ||
    !Array.isArray(c.lineItems?.nodes)
  ) {
    throw new ProviderError("shopify: a checkout is missing a field the connector relies on");
  }
  const id = c.id;
  const currency = total.currencyCode.toUpperCase();
  try {
    const lines = (c.lineItems.nodes as unknown[]).map((node) => {
      const l = node as {
        title?: unknown;
        quantity?: unknown;
        originalUnitPriceSet?: unknown;
        product?: { id?: unknown } | null;
      } | null;
      const price = money(l?.originalUnitPriceSet);
      if (!l || !Number.isSafeInteger(l.quantity) || price === null) {
        throw new ProviderError(`shopify: checkout ${id} has a line without its quantity or price`);
      }
      if (price.currencyCode.toUpperCase() !== currency) {
        throw new ProviderError(`shopify: checkout ${id} mixes currencies`);
      }
      return {
        product_ref: typeof l.product?.id === "string" ? l.product.id : null,
        title: typeof l.title === "string" ? l.title : null,
        quantity: l.quantity as number,
        unit_price_minor: decimalToMinor(price.amount, currency),
      };
    });
    return {
      ref: id,
      started_at: c.createdAt,
      updated_at: c.updatedAt,
      completed_at: c.completedAt as string | null,
      total_minor: decimalToMinor(total.amount, currency),
      currency,
      lines,
      lines_truncated: c.lineItems.pageInfo?.hasNextPage === true,
      ...(withShopper ? shopperOf(c.customer) : { email: null, accepts_marketing: null }),
    };
  } catch (error) {
    if (error instanceof DecimalError) {
      throw new ProviderError(`shopify: checkout ${id}: ${error.message}`);
    }
    throw error;
  }
}

interface Shopper {
  defaultEmailAddress?: {
    emailAddress?: unknown;
    marketingState?: unknown;
    marketingUpdatedAt?: unknown;
    marketingOptInLevel?: unknown;
  } | null;
}

const MARKETING_STATES = new Set([
  "INVALID",
  "NOT_SUBSCRIBED",
  "PENDING",
  "SUBSCRIBED",
  "UNSUBSCRIBED",
]);

/** Pure: a checkout customer's email and Shopify's own tick (never consent, I-47a). */
function shopperOf(
  customer: Shopper | null | undefined,
): Pick<
  ExternalCart,
  | "email"
  | "accepts_marketing"
  | "marketing_state"
  | "marketing_updated_at"
  | "marketing_opt_in_level"
> {
  const address = customer?.defaultEmailAddress;
  const email =
    typeof address?.emailAddress === "string" && address.emailAddress.trim() !== ""
      ? address.emailAddress
      : null;
  if (email === null) return { email: null, accepts_marketing: null };
  const raw = typeof address?.marketingState === "string" ? address.marketingState : null;
  const state = raw !== null && MARKETING_STATES.has(raw) ? raw : null;
  const updated = address?.marketingUpdatedAt;
  const level = address?.marketingOptInLevel;
  return {
    email,
    accepts_marketing: state === null ? null : state === "SUBSCRIBED",
    marketing_state: state,
    marketing_updated_at:
      typeof updated === "string" && Number.isFinite(Date.parse(updated)) ? updated : null,
    marketing_opt_in_level: typeof level === "string" ? level : null,
  };
}

/**
 * Pure: the search for these addresses' customers, as exact (quoted)
 * matches joined by OR. An address holding a quote or backslash can't be
 * quoted safely and is left out.
 */
export function marketingSearch(emails: readonly string[]): string {
  return emails
    .filter((e) => !/["\\]/.test(e))
    .map((e) => `email:"${e}"`)
    .join(" OR ");
}

/** Pure: one customer node of CustomerMarketing as a setting; null without an address. */
export function parseMarketingState(node: unknown): MarketingState | null {
  const shopper = shopperOf(node as Shopper);
  if (shopper.email === null) return null;
  return {
    email: shopper.email,
    state: shopper.marketing_state ?? null,
    updated_at: shopper.marketing_updated_at ?? null,
    opt_in_level: shopper.marketing_opt_in_level ?? null,
  };
}

/** Pure: Shopify withheld customer data from a token that holds read_customers. */
export function customerDataRefused(error: unknown): boolean {
  return (
    error instanceof ProviderError &&
    /access denied for customer|not approved to access the customer|read_customers/i.test(
      error.message,
    )
  );
}

/* ── the provider ── */

export function historyDaysFor(scopes: readonly string[]): number {
  return scopes.includes(SHOPIFY_ALL_ORDERS_SCOPE)
    ? SHOPIFY_FULL_HISTORY_DAYS
    : SHOPIFY_DEFAULT_HISTORY_DAYS;
}

/** A Shopify call that stalls must not hang the sync cron (review 2026-10-23, #24). */
export const SHOPIFY_FETCH_TIMEOUT_MS = 20_000;

/** The live fetch, with its timeout. Exported for its test. */
export const shopifyLiveFetch: ShopifyFetch = async (url, init) => {
  const response = await fetch(url, {
    method: init.method,
    headers: init.headers,
    body: init.body,
    cache: "no-store",
    signal: AbortSignal.timeout(SHOPIFY_FETCH_TIMEOUT_MS),
  });
  return {
    status: response.status,
    json: () => response.json() as Promise<unknown>,
    text: () => response.text(),
  };
};

const defaultFetch: ShopifyFetch = shopifyLiveFetch;

export function createShopifyProvider(options: ShopifyProviderOptions = {}): Provider {
  const ctx: Context = {
    fetch: options.fetch ?? defaultFetch,
    sleep: options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    tokens: new Map(),
  };

  return {
    id: "shopify",
    label: "Shopify",
    scopeVerification: "reported",

    async connect(secret) {
      const cred = parseShopifyCredential(secret);
      const token = await accessToken(ctx, cred, true);
      const data = await graphql(ctx, cred, "access_scopes", {});
      const installation = data["currentAppInstallation"] as {
        accessScopes?: { handle?: unknown }[];
      } | null;
      if (!Array.isArray(installation?.accessScopes)) {
        throw new ProviderError("shopify: could not read the app's granted scopes");
      }
      const installed = installation.accessScopes
        .map((s) => (typeof s?.handle === "string" ? s.handle : ""))
        .filter((s) => s !== "");
      // The token's own readback and the installation both count: a scope
      // either one reports is a scope the credential has.
      const granted = [...new Set([...installed, ...token.scopes])].sort();

      const missing = SHOPIFY_REQUIRED_SCOPES.filter((s) => !granted.includes(s));
      if (missing.length > 0) {
        throw new ProviderError(
          `shopify: the app needs ${missing.join(", ")}. In its Versions, add it under Scopes, choose Release, accept the change in Shopify, then connect again`,
        );
      }
      // An app that may do more than read is refused by the caller (rule 9): nothing is read with it.
      const allowed: readonly string[] = SCOPE_REGISTRY.shopify;
      if (granted.some((s) => !allowed.includes(s))) return { granted_scopes: granted };
      try {
        await proveOrders(ctx, cred);
      } catch (error) {
        // A sign-in can't be handed in twice, so it is kept, with what it still waits for.
        if (cred.held && error instanceof ProviderError && error.message === ORDERS_PROTECTED) {
          return { granted_scopes: granted, waiting: error.message };
        }
        throw error;
      }
      return { granted_scopes: granted };
    },

    async scopesHeld(secret) {
      // A new token, not the day-old one: its scopes are what the app may do now.
      return (await accessToken(ctx, parseShopifyCredential(secret), true)).scopes;
    },

    async pull(secret, cursor, now): Promise<PullPage> {
      const cred = parseShopifyCredential(secret);
      const token = await accessToken(ctx, cred);
      const plan = planWindow({
        cursor,
        now,
        historyDays: historyDaysFor(token.scopes),
        rereadDays: SHOPIFY_REREAD_DAYS,
        windowDays: SHOPIFY_WINDOW_DAYS,
        provider: "shopify",
      });
      if (plan === null) return { observations: [], cursor, done: true };

      let { start, end } = plan;
      const opened: { at: Date | null } = { at: null };
      let orders = await fetchOrders(ctx, cred, start, end, opened);
      if (orders === "too_many") {
        const day = oneNewDay(plan);
        if (day === null) return { observations: [], cursor, done: true };
        start = day;
        end = day;
        orders = await fetchOrders(ctx, cred, start, end, opened);
        if (orders === "too_many") {
          throw new ProviderError(
            `shopify: more than ${SHOPIFY_ORDERS_PAGE * SHOPIFY_MAX_PAGES_PER_WINDOW} orders on ${dayString(start)}, which one sync cannot read yet`,
          );
        }
      }

      return {
        observations: aggregateOrders(orders, start, end, now.toISOString(), opened.at),
        baskets: basketsOfOrders(orders, start, end),
        cursor: advanceCursor(cursor, end),
        done: end.getTime() === plan.yesterday.getTime(),
      };
    },

    async listProducts(secret): Promise<ExternalProduct[]> {
      const cred = parseShopifyCredential(secret);
      const out: ExternalProduct[] = [];
      let after: string | null = null;
      for (let page = 0; page < SHOPIFY_MAX_PRODUCT_PAGES; page += 1) {
        const data = await graphql(ctx, cred, "products", { after });
        const products = parseConnection(data["products"], "products");
        for (const node of products.nodes) {
          const p = node as { id?: unknown; title?: unknown; status?: unknown };
          if (typeof p?.id !== "string" || typeof p.title !== "string") {
            throw new ProviderError("shopify: a product is missing its id or title");
          }
          out.push({
            ref: p.id,
            title: p.title,
            status: typeof p.status === "string" ? p.status : null,
          });
        }
        if (!products.hasNextPage) return out;
        after = products.endCursor;
      }
      throw new ProviderError("shopify: more products than one listing reads");
    },

    async listPriced(secret, _hint, max): Promise<PricedItem[]> {
      const cred = parseShopifyCredential(secret);
      const out: PricedItem[] = [];
      let after: string | null = null;
      while (out.length < max) {
        const data = await graphql(ctx, cred, "priced_products", { after });
        const products = parseConnection(data["products"], "products");
        out.push(...products.nodes.map(parsePricedProduct));
        if (!products.hasNextPage || products.nodes.length === 0) break;
        after = products.endCursor;
      }
      return out.slice(0, max);
    },

    async readStock(secret, now): Promise<StockRead> {
      const cred = parseShopifyCredential(secret);
      const products: ShopifyStockProduct[] = [];
      const next = fittingPages(ctx, cred, "stock", SHOPIFY_STOCK_PAGE);
      let after: string | null = null;
      for (let page = 0; page < SHOPIFY_MAX_STOCK_PAGES; page += 1) {
        const data = await next({ variants: SHOPIFY_STOCK_VARIANTS, after });
        const shop = data["shop"] as { currencyCode?: unknown } | null;
        if (typeof shop?.currencyCode !== "string") {
          throw new ProviderError("shopify: the shop's currency is missing");
        }
        const listed = parseConnection(data["products"], "products");
        products.push(...listed.nodes.map(parseStockProduct));
        if (!listed.hasNextPage) {
          return aggregateStock(products, shop.currencyCode, dayString(now), now.toISOString());
        }
        after = listed.endCursor;
      }
      throw new TooManyProductsError("shopify: more products than one stock read reads");
    },

    async readAbandonedCheckouts(secret, now, days): Promise<CartRead> {
      const cred = parseShopifyCredential(secret);
      const token = await accessToken(ctx, cred);
      const search = `created_at:>='${isoSeconds(addDays(now, -days))}'`;
      const read = async (withShopper: boolean): Promise<ExternalCart[]> => {
        const carts: ExternalCart[] = [];
        let after: string | null = null;
        for (let page = 0; page < SHOPIFY_MAX_CART_PAGES; page += 1) {
          const data = await graphql(
            ctx,
            cred,
            withShopper ? "abandoned_checkouts_shoppers" : "abandoned_checkouts",
            { first: SHOPIFY_CARTS_PAGE, lineItems: SHOPIFY_CART_LINES, after, search },
          );
          const listed = parseConnection(data["abandonedCheckouts"], "abandoned checkouts");
          carts.push(...listed.nodes.map((n) => parseCart(n, withShopper)));
          if (!listed.hasNextPage) return carts;
          if (listed.endCursor === null) {
            throw new ProviderError("shopify: hasNextPage without a cursor to continue from");
          }
          after = listed.endCursor;
        }
        // Never a partial count: a short read would understate what was left.
        throw new TooManyCartsError(
          `shopify: more than ${SHOPIFY_CARTS_PAGE * SHOPIFY_MAX_CART_PAGES} checkouts in ${days} days, which one sync cannot read yet`,
        );
      };
      if (!token.scopes.includes(SHOPIFY_CUSTOMERS_SCOPE)) {
        return { carts: await read(false), shopper: "not_granted" };
      }
      try {
        return { carts: await read(true), shopper: "read" };
      } catch (error) {
        if (!customerDataRefused(error)) throw error;
        return { carts: await read(false), shopper: "refused" };
      }
    },

    async readMarketingStates(secret, emails): Promise<MarketingStatesRead> {
      const cred = parseShopifyCredential(secret);
      const token = await accessToken(ctx, cred);
      if (!token.scopes.includes(SHOPIFY_CUSTOMERS_SCOPE)) return { kind: "not_granted" };
      const wanted = new Set(emails.slice(0, SHOPIFY_MAX_MARKETING).map((e) => e.toLowerCase()));
      const list = [...wanted];
      const states: MarketingState[] = [];
      for (let i = 0; i < list.length; i += SHOPIFY_MARKETING_BATCH) {
        const search = marketingSearch(list.slice(i, i + SHOPIFY_MARKETING_BATCH));
        if (search === "") continue;
        let data: Record<string, unknown>;
        try {
          data = await graphql(ctx, cred, "customer_marketing", {
            first: SHOPIFY_MARKETING_BATCH * 2,
            search,
          });
        } catch (error) {
          if (customerDataRefused(error)) return { kind: "refused" };
          throw error;
        }
        const nodes = (data["customers"] as { nodes?: unknown } | null)?.nodes;
        if (!Array.isArray(nodes)) {
          throw new ProviderError("shopify: unexpected customers response shape");
        }
        for (const node of nodes) {
          const s = parseMarketingState(node);
          // Only the addresses asked about: a partial match is never applied.
          if (s && wanted.has(s.email.toLowerCase())) states.push(s);
        }
      }
      return { kind: "read", states };
    },

    forget(secret) {
      const cred = parseShopifyCredential(secret);
      if (!cred.held) ctx.tokens.delete(tokenKey(cred));
    },
  };
}

export const shopifyProvider = createShopifyProvider();
