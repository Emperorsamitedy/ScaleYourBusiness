// Fake platforms for one-button connecting's tests: each platform's token
// address, answering as its documentation says (specs/one-button-connect-v1.md),
// and its reading side behind the real provider modules. No network.

import { createHmac } from "node:crypto";
import type { EnvSource } from "../../env";
import { createShopifyProvider } from "../providers/shopify";
import { fakeShopify } from "../providers/shopify-fake";
import type { SquareFetch } from "../providers/square";
import { createSquareProvider } from "../providers/square";
import { createStripeProvider } from "../providers/stripe";
import { fakeStripe } from "../providers/stripe-fake";
import { createWooCommerceProvider } from "../providers/woocommerce";
import { FAKE_WOO_CREDENTIAL, fakeWoo } from "../providers/woocommerce-fake";
import { overrideProviderForTests } from "../registry";
import type { TokenFetch, TokenRequest } from "./http";
import { overrideTokenFetchForTests } from "./http";

export const FAKE_ORIGIN = "https://app.scalex.test";
export const FAKE_SHOP = "fake-shop.myshopify.com";
export const FAKE_SITE = `https://${new URL(FAKE_WOO_CREDENTIAL.site_url).host}`;

/** Every platform set up on ScaleX's side, with made-up values. */
export const FAKE_ENV: EnvSource = {
  APP_URL: FAKE_ORIGIN,
  SQUARE_APP_ID: "sq0idp-fake",
  SQUARE_APP_SECRET: "fake-square-side",
  STRIPE_APP_CLIENT_ID: "ca_fake",
  STRIPE_APP_KEY: "fake-stripe-side",
  SHOPIFY_APP_CLIENT_ID: "fake-shopify-app",
  SHOPIFY_APP_CLIENT_SECRET: "fake-shopify-side",
  SHOPIFY_APP_INSTALL_URL: "https://apps.shopify.com/fake-scalex",
};

export interface TokenCall {
  url: string;
  init: TokenRequest;
  /** The body, whichever way it was written. */
  sent: Record<string, string>;
}

export interface FakePlatforms {
  tokenCalls: TokenCall[];
  /** The access the reading side accepts now: a renewal moves it on. */
  live: { square: string; stripe: string };
  restore: () => void;
}

export interface FakePlatformOptions {
  /** Answers in the token server's place; null lets it answer as documented. */
  token?: (call: TokenCall, n: number) => { status: number; body: unknown } | "silence" | null;
  squareScopes?: string[];
  shopifyScopes?: string[];
  /** What the token answer lists, when it isn't the same. */
  shopifyTokenScopes?: string[];
  now?: () => Date;
}

const SQUARE_READS = [
  "PAYMENTS_READ",
  "MERCHANT_PROFILE_READ",
  "APPOINTMENTS_READ",
  "APPOINTMENTS_ALL_READ",
  "ORDERS_READ",
];

export function fakePlatforms(options: FakePlatformOptions = {}): FakePlatforms {
  const tokenCalls: TokenCall[] = [];
  const now = options.now ?? (() => new Date());
  const live = { square: "square-access-token-first", stripe: "stripe-access-1" };
  const shopifyScopes = options.shopifyScopes ?? ["read_orders", "read_products"];

  const answer = (call: TokenCall): { status: number; body: unknown } => {
    const { hostname, pathname } = new URL(call.url);
    const renewing = call.sent["grant_type"] === "refresh_token";
    const good = renewing || call.sent["code"] === "good-code";
    if (hostname === "connect.squareup.com" && pathname === "/oauth2/token") {
      if (!good)
        return { status: 401, body: { message: "Not Authorized", type: "service.not_authorized" } };
      if (renewing) live.square = "square-access-token-second";
      return {
        status: 200,
        body: {
          access_token: live.square,
          token_type: "bearer",
          expires_at: new Date(now().getTime() + 30 * 86_400_000).toISOString(),
          merchant_id: "FAKE",
          refresh_token: "square-renewal",
        },
      };
    }
    if (hostname === "api.stripe.com" && pathname === "/v1/oauth/token") {
      if (!good) return { status: 400, body: { error: "invalid_grant" } };
      if (renewing) live.stripe = "stripe-access-2";
      return {
        status: 200,
        body: {
          access_token: live.stripe,
          refresh_token: renewing ? "stripe-renewal-2" : "stripe-renewal-1",
          scope: "stripe_apps",
          livemode: true,
          token_type: "bearer",
          stripe_user_id: "acct_fake",
        },
      };
    }
    if (hostname === FAKE_SHOP && pathname === "/admin/oauth/access_token") {
      if (!good) return { status: 401, body: { error: "invalid_grant" } };
      return {
        status: 200,
        body: {
          // The reading fake knows one token.
          access_token: "shpat_fakeAccessToken",
          scope: (options.shopifyTokenScopes ?? shopifyScopes).join(","),
          expires_in: 3600,
          refresh_token: renewing ? "shprt_second" : "shprt_first",
          refresh_token_expires_in: 7_776_000,
        },
      };
    }
    throw new Error(`the fake token server has no ${hostname}${pathname}`);
  };

  const tokenFetch: TokenFetch = async (url, init) => {
    const sent = init.body.startsWith("{")
      ? (JSON.parse(init.body) as Record<string, string>)
      : Object.fromEntries(new URLSearchParams(init.body));
    const call = { url, init, sent };
    tokenCalls.push(call);
    const forced = options.token?.(call, tokenCalls.length) ?? null;
    if (forced === "silence") throw new Error("socket hang up");
    const { status, body } = forced ?? answer(call);
    return { status, json: async () => body };
  };

  const squareFetch: SquareFetch = async (url, init) => {
    const path = new URL(url).pathname;
    if (init.headers["authorization"] !== `Bearer ${live.square}`) {
      return { status: 401, json: async () => ({ errors: [{ code: "UNAUTHORIZED" }] }) };
    }
    const bodies: Record<string, unknown> = {
      "/oauth2/token/status": { scopes: options.squareScopes ?? SQUARE_READS },
      "/v2/locations": {
        locations: [{ id: "L1", status: "ACTIVE", timezone: "UTC", currency: "EUR" }],
      },
      "/v2/payments": { payments: [] },
      "/v2/bookings": { bookings: [] },
      "/v2/orders/search": { order_entries: [], orders: [] },
    };
    return { status: 200, json: async () => bodies[path] ?? {} };
  };

  const restores = [
    overrideTokenFetchForTests(tokenFetch),
    overrideProviderForTests("square", createSquareProvider({ fetch: squareFetch })),
    overrideProviderForTests(
      "stripe",
      createStripeProvider({
        fetch: (url, init) => fakeStripe([], undefined, live.stripe).fetch(url, init),
      }),
    ),
    overrideProviderForTests(
      "shopify",
      createShopifyProvider({ fetch: fakeShopify({ scopes: shopifyScopes }).fetch }),
    ),
    overrideProviderForTests("woocommerce", createWooCommerceProvider({ fetch: fakeWoo().fetch })),
  ];
  return { tokenCalls, live, restore: () => restores.forEach((f) => f()) };
}

/** An address as Shopify signs it, with the fake app's secret. */
export function shopifySigned(
  values: Record<string, string>,
  at = new Date(),
  secret = FAKE_ENV["SHOPIFY_APP_CLIENT_SECRET"] as string,
): URLSearchParams {
  const all = { timestamp: String(Math.floor(at.getTime() / 1000)), ...values };
  const sorted = Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1));
  const text = new URLSearchParams(sorted).toString().replace(/\+/g, "%20");
  const hmac = createHmac("sha256", secret).update(text).digest("hex");
  return new URLSearchParams([...sorted, ["hmac", hmac]]);
}
