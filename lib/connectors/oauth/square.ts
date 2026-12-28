// Square's sign-in, code flow (specs/one-button-connect-v1.md, Square). The
// permissions asked for are the registry's read-only ones and no other; what
// was really granted is read back from Square by the provider's own connect.

import { SCOPE_REGISTRY } from "../scopes";
import { SQUARE_HOSTS, SQUARE_VERSION } from "../providers/square";
import type { OneButtonConfig } from "./config";
import { OneButtonError } from "./errors";
import type { HeldAccess, Renewal } from "./held";
import { ONE_BUTTON_VIA } from "./held";
import { RENEW_ATTEMPTS, askToken, tokenIn } from "./http";

/** A sandbox application's id says so itself. */
export function squareEnvironment(clientId: string): keyof typeof SQUARE_HOSTS {
  return clientId.startsWith("sandbox-") ? "sandbox" : "production";
}

function appOf(config: OneButtonConfig) {
  if (config.app === null) throw new OneButtonError("unavailable");
  return { ...config.app, environment: squareEnvironment(config.app.client_id) };
}

export function squareAuthorizeUrl(config: OneButtonConfig, state: string): string {
  const app = appOf(config);
  const url = new URL(`${SQUARE_HOSTS[app.environment]}/oauth2/authorize`);
  url.searchParams.set("client_id", app.client_id);
  url.searchParams.set("scope", SCOPE_REGISTRY.square.join(" "));
  // A seller with several accounts signs in to the one meant. The sandbox doesn't know it.
  if (app.environment === "production") url.searchParams.set("session", "false");
  url.searchParams.set("redirect_uri", config.redirect_uri);
  url.searchParams.set("state", state);
  return url.toString();
}

function heldFrom(
  body: Record<string, unknown>,
  environment: string,
  now: Date,
  before: string | null,
): HeldAccess | null {
  const access_token = tokenIn(body, "access_token");
  // In this flow the renewal token stays the same and never ends.
  const refresh_token = tokenIn(body, "refresh_token") ?? before;
  const ends = typeof body["expires_at"] === "string" ? Date.parse(body["expires_at"]) : NaN;
  if (access_token === null || refresh_token === null || !Number.isFinite(ends)) return null;
  return {
    via: ONE_BUTTON_VIA,
    access_token,
    refresh_token,
    obtained_at: now.toISOString(),
    expires_at: new Date(ends).toISOString(),
    environment,
  };
}

function ask(config: OneButtonConfig, values: Record<string, string>, attempts: number) {
  const app = appOf(config);
  return askToken(
    `${SQUARE_HOSTS[app.environment]}/oauth2/token`,
    {
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "square-version": SQUARE_VERSION,
      },
      body: JSON.stringify({
        client_id: app.client_id,
        client_secret: app.client_secret,
        ...values,
      }),
    },
    attempts,
  );
}

export async function squareExchange(
  config: OneButtonConfig,
  code: string,
  now: Date,
): Promise<HeldAccess> {
  const answer = await ask(
    config,
    { grant_type: "authorization_code", code, redirect_uri: config.redirect_uri },
    1,
  );
  if (answer.kind === "no_answer") throw new OneButtonError("busy");
  if (answer.status !== 200) throw new OneButtonError("refused");
  const held = heldFrom(answer.body, appOf(config).environment, now, null);
  if (held === null) throw new OneButtonError("refused");
  return held;
}

export async function squareRenew(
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
  // Square gives one code for a taken-back permission and for a wrong secret of ours.
  if (answer.status !== 200) return { kind: "refused" };
  const next = heldFrom(answer.body, held["environment"] ?? "production", now, held.refresh_token);
  return next === null ? { kind: "refused" } : { kind: "renewed", held: next };
}
