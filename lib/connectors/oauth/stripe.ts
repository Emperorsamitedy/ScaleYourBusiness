// Stripe's sign-in for a Stripe App (specs/one-button-connect-v1.md, Stripe).
// Connect's read-only sign-in is closed to a platform like ours, and its
// read_write one would hand over the whole account, so neither is ever asked
// for. A Stripe App carries only the permissions of its own manifest, shown to
// the owner before they press Install.

import type { OneButtonConfig } from "./config";
import { OneButtonError } from "./errors";
import type { HeldAccess, Renewal } from "./held";
import { ONE_BUTTON_VIA } from "./held";
import { RENEW_ATTEMPTS, askToken, form, tokenIn } from "./http";

export const STRIPE_INSTALL_URL = "https://marketplace.stripe.com/oauth/v2/authorize";
export const STRIPE_TOKEN_URL = "https://api.stripe.com/v1/oauth/token";
/** The only kind of access taken: an app's. Connect answers "read_write" here. */
export const STRIPE_APP_SCOPE = "stripe_apps";
/** Stripe's answer doesn't say when the access ends; its documentation does. */
export const STRIPE_ACCESS_MS = 60 * 60 * 1000;

export function stripeAuthorizeUrl(config: OneButtonConfig, state: string): string {
  if (config.app === null) throw new OneButtonError("unavailable");
  const url = new URL(config.install_url ?? STRIPE_INSTALL_URL);
  url.searchParams.set("client_id", config.app.client_id);
  url.searchParams.set("redirect_uri", config.redirect_uri);
  url.searchParams.set("state", state);
  return url.toString();
}

function heldFrom(body: Record<string, unknown>, now: Date): HeldAccess | null {
  const access_token = tokenIn(body, "access_token");
  const refresh_token = tokenIn(body, "refresh_token");
  if (access_token === null || refresh_token === null) return null;
  return {
    via: ONE_BUTTON_VIA,
    access_token,
    refresh_token,
    obtained_at: now.toISOString(),
    expires_at: new Date(now.getTime() + STRIPE_ACCESS_MS).toISOString(),
    scope: STRIPE_APP_SCOPE,
  };
}

function ask(config: OneButtonConfig, values: Record<string, string>, attempts: number) {
  if (config.app === null) throw new OneButtonError("unavailable");
  const basic = Buffer.from(`${config.app.client_secret}:`).toString("base64");
  return askToken(
    STRIPE_TOKEN_URL,
    {
      headers: {
        authorization: `Basic ${basic}`,
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: form(values),
    },
    attempts,
  );
}

export async function stripeExchange(
  config: OneButtonConfig,
  code: string,
  now: Date,
  /** A sandbox's payments are made up, so only development takes one. */
  sandbox = process.env.NODE_ENV !== "production",
): Promise<HeldAccess> {
  const answer = await ask(config, { grant_type: "authorization_code", code }, 1);
  if (answer.kind === "no_answer") throw new OneButtonError("busy");
  if (answer.status !== 200) throw new OneButtonError("refused");
  if (answer.body["scope"] !== STRIPE_APP_SCOPE) throw new OneButtonError("too_much");
  if (answer.body["livemode"] === false && !sandbox) throw new OneButtonError("sandbox");
  const held = heldFrom(answer.body, now);
  if (held === null) throw new OneButtonError("refused");
  return held;
}

export async function stripeRenew(
  config: OneButtonConfig,
  held: HeldAccess,
  now: Date,
): Promise<Renewal> {
  const answer = await ask(
    config,
    { grant_type: "refresh_token", refresh_token: held.refresh_token },
    RENEW_ATTEMPTS,
  );
  if (answer.kind === "no_answer") return answer;
  if (answer.status !== 200) {
    return { kind: answer.body["error"] === "invalid_grant" ? "ended" : "refused" };
  }
  if (answer.body["scope"] !== STRIPE_APP_SCOPE) return { kind: "ended" };
  const next = heldFrom(answer.body, now);
  return next === null ? { kind: "refused" } : { kind: "renewed", held: next };
}
