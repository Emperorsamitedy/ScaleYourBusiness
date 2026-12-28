// One-button connecting, start to finish — TASKS-TEDI 120. The connection is
// made by lib/connectors/service.ts connect(), the same door as a pasted key:
// the access is proven by reading with it, its permissions are held to the
// read-only registry, and only then is it encrypted and stored.

import { logSafeError } from "../../core/log-safe";
import { ConnectorError, activeConnection, connect } from "../service";
import type { PublicConnection } from "../service";
import { beginAttempt, claimAttempt, leaveHandoff, spendAttempt } from "./attempts";
import type { OneButtonConfig } from "./config";
import { OneButtonError } from "./errors";
import type { OneButtonPlatform, OneButtonReason } from "./platforms";
import { shopifyAuthorizeUrl, shopifyExchange, signedShop } from "./shopify";
import { squareAuthorizeUrl, squareExchange } from "./square";
import { stripeAuthorizeUrl, stripeExchange } from "./stripe";
import { readWooKeys, shopAddress, wooAuthorizeUrl } from "./woocommerce";

function log(event: string, accountId: string | null, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, account_id: accountId, ...fields }));
}

/** The code for whatever went wrong; what nobody expected is logged by its name. */
export function reasonFor(error: unknown, accountId: string | null): OneButtonReason {
  if (error instanceof OneButtonError) return error.reason;
  if (error instanceof ConnectorError) {
    if (error.status === 409) return "already_connected";
    if (error.status === 422) return "too_much";
    if (error.status === 400) return "not_readable";
  }
  console.error(
    JSON.stringify({
      event: "one_button_failed",
      account_id: accountId,
      ...logSafeError(error),
    }),
  );
  return "internal";
}

export interface Begun {
  url: string;
  /** For this browser's cookie; null when the platform calls back first (Shopify). */
  nonce: string | null;
}

/** The button was pressed: where the owner goes, and what their browser keeps. */
export async function beginOneButton(args: {
  accountId: string;
  config: OneButtonConfig;
  /** WooCommerce: the shop's address as typed. */
  address?: unknown;
  now?: Date;
}): Promise<Begun> {
  const { accountId, config } = args;
  const { platform } = config;
  if (await activeConnection(accountId, platform)) throw new OneButtonError("already_connected");
  const begin = (target: string | null = null) =>
    beginAttempt({ accountId, platform, target, ...(args.now ? { now: args.now } : {}) });
  log("one_button_start", accountId, { provider: platform });
  switch (platform) {
    case "square": {
      const { state, nonce } = await begin();
      return { url: squareAuthorizeUrl(config, state), nonce };
    }
    case "stripe": {
      const { state, nonce } = await begin();
      return { url: stripeAuthorizeUrl(config, state), nonce };
    }
    case "woocommerce": {
      const site = shopAddress(args.address);
      if (site === null) throw new OneButtonError("address");
      const { state, nonce } = await begin(site);
      return { url: wooAuthorizeUrl(config, state, site), nonce };
    }
    case "shopify":
      if (config.install_url === null) throw new OneButtonError("unavailable");
      return { url: config.install_url, nonce: null };
  }
}

export type ShopifyOpened =
  | { kind: "authorize"; url: string; nonce: string | null }
  /** The shop is connected already: the owner opened ScaleX from their Shopify. */
  | { kind: "home" };

/**
 * Shopify opened ScaleX: after an install, or any later day from the shop's
 * own list of apps. The sign-in follows at once, signed in to ScaleX or not
 * (Shopify's rule); without a ScaleX account there is no attempt to come back
 * to, so nothing is taken and the screen asks them to sign in.
 */
export async function openFromShopify(args: {
  accountId: string | null;
  config: OneButtonConfig;
  query: URLSearchParams;
  now?: Date;
}): Promise<ShopifyOpened> {
  const { config, accountId } = args;
  if (config.app === null) throw new OneButtonError("unavailable");
  const shop = signedShop(args.query, config.app.client_secret, args.now);
  if (shop === null) throw new OneButtonError("start_here");
  if (accountId === null) {
    return { kind: "authorize", url: shopifyAuthorizeUrl(config, "signed-out", shop), nonce: null };
  }
  if (await activeConnection(accountId, "shopify")) return { kind: "home" };
  const { state, nonce } = await beginAttempt({
    accountId,
    platform: "shopify",
    target: shop,
    ...(args.now ? { now: args.now } : {}),
  });
  return { kind: "authorize", url: shopifyAuthorizeUrl(config, state, shop), nonce };
}

/** The shop's server leaves its key for the owner's return. False: refused, and the shop deletes it. */
export async function takeWooKeys(body: unknown, now = new Date()): Promise<boolean> {
  const keys = readWooKeys(body);
  if (keys === null || keys === "too_much") {
    log("one_button_keys", null, { provider: "woocommerce", kept: false, why: keys ?? "shape" });
    return false;
  }
  const kept = await leaveHandoff({
    state: keys.state,
    platform: "woocommerce",
    handoff: JSON.stringify({
      consumer_key: keys.consumer_key,
      consumer_secret: keys.consumer_secret,
    }),
    now,
  });
  log("one_button_keys", kept?.account_id ?? null, {
    provider: "woocommerce",
    kept: kept !== null,
  });
  return kept !== null;
}

/** The owner is back: did they allow it, refuse it, or bring nothing? */
function answerOf(
  platform: OneButtonPlatform,
  query: URLSearchParams,
): { state: string | null; code: string | null; said: "yes" | "no" | "error" } {
  if (platform === "woocommerce") {
    const success = query.get("success");
    return {
      state: query.get("user_id"),
      code: null,
      said: success === "1" ? "yes" : success === "0" ? "no" : "error",
    };
  }
  const error = query.get("error");
  const code = query.get("code");
  return {
    state: query.get("state"),
    code,
    said: error === "access_denied" ? "no" : error !== null || !code ? "error" : "yes",
  };
}

/** Whoever came back may not connect: the press is over, and a waiting key goes with it. */
export async function dropOneButton(
  platform: OneButtonPlatform,
  query: URLSearchParams,
): Promise<void> {
  await spendAttempt(answerOf(platform, query).state, platform);
}

export type OneButtonOutcome =
  | { kind: "connected"; connection: PublicConnection }
  | { kind: "cancelled" }
  | { kind: "failed"; reason: OneButtonReason };

export async function finishOneButton(args: {
  /** The account signed in to ScaleX now; null when nobody is. */
  accountId: string | null;
  config: OneButtonConfig;
  query: URLSearchParams;
  nonce: string | null | undefined;
  now?: Date;
}): Promise<OneButtonOutcome> {
  const { accountId, config, query } = args;
  const { platform } = config;
  const now = args.now ?? new Date();
  const done = (outcome: OneButtonOutcome): OneButtonOutcome => {
    log("one_button_return", accountId, {
      provider: platform,
      outcome: outcome.kind,
      ...(outcome.kind === "failed" ? { reason: outcome.reason } : {}),
      ...(outcome.kind === "connected" ? { connection_id: outcome.connection.id } : {}),
    });
    return outcome;
  };
  const answer = answerOf(platform, query);
  if (accountId === null) {
    await spendAttempt(answer.state, platform);
    return done({ kind: "failed", reason: "signed_out" });
  }
  try {
    const claim = () =>
      claimAttempt({ state: answer.state, platform, accountId, nonce: args.nonce, now });
    if (answer.said === "no") {
      // Spent all the same; a refusal needs no valid state to be a refusal.
      await claim().catch(() => null);
      return done({ kind: "cancelled" });
    }
    // Shopify signs what it sends back; nothing of it is used before that holds.
    const shop =
      platform === "shopify" && config.app !== null
        ? signedShop(query, config.app.client_secret, now)
        : null;
    if (platform === "shopify" && shop === null) throw new OneButtonError("start_again");
    const attempt = await claim();
    if (platform === "shopify" && attempt.target !== shop) throw new OneButtonError("start_again");
    if (answer.said === "error") throw new OneButtonError("unfinished");
    const code = answer.code ?? "";
    let secret: string;
    switch (platform) {
      case "square":
        secret = JSON.stringify(await squareExchange(config, code, now));
        break;
      case "stripe":
        secret = JSON.stringify(await stripeExchange(config, code, now));
        break;
      case "shopify":
        secret = JSON.stringify(await shopifyExchange(config, code, attempt.target ?? "", now));
        break;
      case "woocommerce":
        // The shop sends the key before it sends the owner back.
        if (attempt.handoff === null || attempt.target === null) {
          throw new OneButtonError("unfinished");
        }
        secret = JSON.stringify({
          site_url: attempt.target,
          ...(JSON.parse(attempt.handoff) as Record<string, string>),
        });
        break;
    }
    return done({ kind: "connected", connection: await connect(accountId, platform, secret) });
  } catch (error) {
    return done({ kind: "failed", reason: reasonFor(error, accountId) });
  }
}
