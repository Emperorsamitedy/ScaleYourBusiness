// Shopify's sign-in, authorization code grant (specs/one-button-connect-v1.md,
// Shopify). Shopify wants an install begun on its own pages and never a shop's
// address typed into ours, so the button leads to the app's page there; Shopify
// then opens ScaleX with the shop's name, signed, and the sign-in follows at
// once. Every address Shopify sends the owner to us with is checked against
// that signature before any of it is used.

import { createHmac } from "node:crypto";
import { secretMatches } from "../../core/secret-compare";
import { ScopeViolationError, verifyGrantedScopes } from "../scopes";
import type { OneButtonConfig } from "./config";
import { OneButtonError } from "./errors";
import type { HeldAccess, Renewal } from "./held";
import { ONE_BUTTON_VIA } from "./held";
import { RENEW_ATTEMPTS, askToken, form, tokenIn } from "./http";

/** The least that measures a shop. Who a cart belongs to (read_customers) stays with the owner's own key. */
export const SHOPIFY_ONE_BUTTON_SCOPES = ["read_orders", "read_products"] as const;

/** Shopify's own pattern, anchored at both ends. */
const SHOP = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;
/** An address Shopify signed longer ago than this isn't taken. ScaleX's own limit; Shopify's library uses ninety seconds. */
export const SHOPIFY_FRESH_MS = 5 * 60 * 1000;

/**
 * The shop in an address Shopify signed, or null when the signature, the age
 * or the shop's name doesn't hold. Every parameter that came is signed over,
 * whatever it is: Shopify says the list may change.
 */
export function signedShop(
  query: URLSearchParams,
  clientSecret: string,
  now: Date = new Date(),
): string | null {
  const given = query.getAll("hmac");
  if (given.length !== 1 || query.getAll("shop").length !== 1) return null;
  const rest = [...query.entries()].filter(([key]) => key !== "hmac");
  rest.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const signed = new URLSearchParams(rest).toString().replace(/\+/g, "%20");
  const mac = createHmac("sha256", clientSecret).update(signed).digest("hex");
  if (!secretMatches(given[0] ?? "", mac)) return null;
  const at = Number(query.get("timestamp")) * 1000;
  if (!Number.isFinite(at) || Math.abs(now.getTime() - at) > SHOPIFY_FRESH_MS) return null;
  const shop = (query.get("shop") ?? "").toLowerCase();
  return SHOP.test(shop) ? shop : null;
}

export function shopifyAuthorizeUrl(config: OneButtonConfig, state: string, shop: string): string {
  if (config.app === null || !SHOP.test(shop)) throw new OneButtonError("unavailable");
  const url = new URL(`https://${shop}/admin/oauth/authorize`);
  url.searchParams.set("client_id", config.app.client_id);
  url.searchParams.set("scope", SHOPIFY_ONE_BUTTON_SCOPES.join(","));
  url.searchParams.set("redirect_uri", config.redirect_uri);
  url.searchParams.set("state", state);
  return url.toString();
}

const scopesIn = (value: unknown): string[] =>
  typeof value === "string" ? value.split(/[\s,]+/).filter((s) => s !== "") : [];

function heldFrom(body: Record<string, unknown>, shop: string, now: Date): HeldAccess | null {
  const access_token = tokenIn(body, "access_token");
  const refresh_token = tokenIn(body, "refresh_token");
  const seconds = body["expires_in"];
  if (access_token === null || refresh_token === null) return null;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return null;
  return {
    via: ONE_BUTTON_VIA,
    access_token,
    refresh_token,
    obtained_at: now.toISOString(),
    expires_at: new Date(now.getTime() + seconds * 1000).toISOString(),
    shop,
    scope: scopesIn(body["scope"]).join(","),
  };
}

/** Read-only and in the registry, one and all. */
function readsOnly(body: Record<string, unknown>): boolean {
  try {
    verifyGrantedScopes("shopify", scopesIn(body["scope"]));
    return true;
  } catch (error) {
    if (error instanceof ScopeViolationError) return false;
    throw error;
  }
}

function ask(
  config: OneButtonConfig,
  shop: string,
  values: Record<string, string>,
  attempts: number,
) {
  if (config.app === null || !SHOP.test(shop)) throw new OneButtonError("unavailable");
  return askToken(
    `https://${shop}/admin/oauth/access_token`,
    {
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: form({
        client_id: config.app.client_id,
        client_secret: config.app.client_secret,
        ...values,
      }),
    },
    attempts,
  );
}

export async function shopifyExchange(
  config: OneButtonConfig,
  code: string,
  shop: string,
  now: Date,
): Promise<HeldAccess> {
  const answer = await ask(config, shop, { code, expiring: "1" }, 1);
  if (answer.kind === "no_answer") throw new OneButtonError("busy");
  if (answer.status !== 200) throw new OneButtonError("refused");
  if (!readsOnly(answer.body)) throw new OneButtonError("too_much");
  const held = heldFrom(answer.body, shop, now);
  if (held === null) throw new OneButtonError("refused");
  return held;
}

export async function shopifyRenew(
  config: OneButtonConfig,
  held: HeldAccess,
  now: Date,
): Promise<Renewal> {
  const shop = held["shop"] ?? "";
  const answer = await ask(
    config,
    shop,
    { grant_type: "refresh_token", refresh_token: held.refresh_token },
    RENEW_ATTEMPTS,
  );
  if (answer.kind === "no_answer") return answer;
  if (answer.status !== 200) {
    return { kind: answer.body["error"] === "invalid_grant" ? "ended" : "refused" };
  }
  // An app that was widened since is no longer the one the owner allowed.
  if (!readsOnly(answer.body)) return { kind: "ended" };
  const next = heldFrom(answer.body, shop, now);
  return next === null ? { kind: "refused" } : { kind: "renewed", held: next };
}
