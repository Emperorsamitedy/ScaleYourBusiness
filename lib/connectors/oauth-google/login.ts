// "Continue with Google" for Analytics and Search Console (task 120),
// mirroring the Google Business and Google Ads sign-ins.
//
// One sign-in asks for the two read-only permissions, together, and nothing
// else. Google sends the owner back with a code; the server trades it, checks
// what was allowed, and holds the grant while the owner says which website is
// theirs. Then each of the two that Google has for that website is connected
// through lib/connectors/service connect(): proven, scope-checked, encrypted.
//
// What protects each step:
//   · state: signed under a key derived from the server's secret, ten
//     minutes, bound to the account, the business and a nonce.
//   · single use: the nonce also sits in an httpOnly cookie the callback
//     clears whatever happens.
//   · PKCE (S256): the verifier is derived from the nonce and never leaves
//     the server.
//   · the refresh token: never sent to the browser. Until the pick it waits
//     encrypted in an httpOnly ten-minute cookie that names its own account
//     and business.
//   · the pick: looked up again in Google's own list for that grant.
//
// Reading only, so no word has to be typed first: the consent is Google's own
// screen, and both permissions are read-only (lib/connectors/scopes.ts).
// No line logs a token, a code, the client secret or a website's name.

import { createHash, createHmac, randomBytes } from "node:crypto";
import { derivedKey } from "../../core/derived-key";
import { logSafeError } from "../../core/log-safe";
import { secretMatches } from "../../core/secret-compare";
import type { GoogleDataEnv } from "../../env";
import { appUrl, googleDataEnv } from "../../env";
import { addressIn } from "../../presence/detect";
import { readCurrentField } from "../../profile/field-store";
import { decryptSecret, encryptSecret } from "../secrets";
import type { PublicConnection } from "../service";
import { ConnectorError, activeConnection, connect } from "../service";
import {
  GOOGLE_DATA_AUTHORIZE_URL,
  GoogleDataError,
  exchangeCode,
  listProperties,
  listSites,
  listWebAddresses,
  renewAccess,
} from "./client";
import type { GoogleDataProvider } from "./grant";
import {
  GOOGLE_DATA_PROVIDERS,
  GOOGLE_DATA_SCOPE,
  grantSecret,
  isGoogleDataProvider,
} from "./grant";
import type { GoogleDataReason } from "./reasons";
import { releaseGrant } from "./revoke";
import type { PropertySeen, Website } from "./websites";
import { hostOf, preselected, websitesFrom } from "./websites";

export const GOOGLE_DATA_TTL_MS = 10 * 60 * 1000;
const SKEW_MS = 60 * 1000;

export const GOOGLE_DATA_PATH = "/api/connections/google-data";
export const GOOGLE_DATA_CALLBACK_PATH = `${GOOGLE_DATA_PATH}/callback`;
export const GOOGLE_DATA_NONCE_COOKIE = "syb_google_data_nonce";
export const GOOGLE_DATA_PENDING_COOKIE = "syb_google_data_pending";

export class GoogleDataLoginError extends Error {
  readonly reason: GoogleDataReason;
  readonly status: number;
  constructor(reason: GoogleDataReason, status: number) {
    super(reason);
    this.name = "GoogleDataLoginError";
    this.reason = reason;
    this.status = status;
  }
}

/* ── configuration ── */

export interface GoogleDataConfig {
  client: Pick<GoogleDataEnv, "client_id" | "client_secret">;
  redirect_uri: string;
  app_origin: string;
}

/** Null while ScaleX's Google app isn't set up for this (lib/env googleDataEnv). */
export function googleDataConfig(
  requestOrigin: string,
  env: GoogleDataEnv | null = googleDataEnv(),
): GoogleDataConfig | null {
  if (env === null) return null;
  const app_origin = (env.app_url ?? requestOrigin).replace(/\/+$/, "");
  return {
    client: { client_id: env.client_id, client_secret: env.client_secret },
    redirect_uri: env.redirect_uri ?? `${app_origin}${GOOGLE_DATA_CALLBACK_PATH}`,
    app_origin,
  };
}

export function googleDataOrigin(config: GoogleDataConfig | null, requestOrigin: string): string {
  return config?.app_origin ?? (appUrl() ?? requestOrigin).replace(/\/+$/, "");
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function googleDataCookie(origin: string, maxAgeSeconds = GOOGLE_DATA_TTL_MS / 1000) {
  const host = new URL(origin).hostname;
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: !(LOCAL_HOSTS.has(host) || host.endsWith(".localhost")),
    path: GOOGLE_DATA_PATH,
    maxAge: maxAgeSeconds,
  };
}

/** /connections with the outcome as a closed code, opened at the card it started from. */
export function googleDataReturnUrl(
  origin: string,
  at: GoogleDataProvider,
  outcome: { kind: "pick" | "cancelled" } | { kind: "failed"; reason: GoogleDataReason },
): string {
  const url = new URL("/connections", origin);
  url.searchParams.set("google_data", outcome.kind === "failed" ? "error" : outcome.kind);
  url.searchParams.set("at", at);
  if (outcome.kind === "failed") url.searchParams.set("reason", outcome.reason);
  return url.toString();
}

/* ── state and PKCE ── */

export interface GoogleDataState {
  v: 1;
  account_id: string;
  profile_id: string;
  nonce: string;
  /** The card the owner pressed the button on. */
  at: GoogleDataProvider;
  issued_at: number;
}

function stateMac(body: string): string {
  return createHmac("sha256", derivedKey("syb-google-data-state-v1"))
    .update(`google-data-state:${body}`)
    .digest("base64url");
}

export function signGoogleDataState(state: GoogleDataState): string {
  const body = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${body}.${stateMac(body)}`;
}

export function codeVerifierFor(nonce: string): string {
  return createHmac("sha256", derivedKey("syb-google-data-pkce-v1"))
    .update(nonce)
    .digest("base64url");
}

const challengeFor = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");

/** Pure: a state this server signed, whatever its age or owner; null for any other text. */
function openState(token: string | null): GoogleDataState | null {
  const dot = token?.lastIndexOf(".") ?? -1;
  if (token === null || dot <= 0) return null;
  const body = token.slice(0, dot);
  if (!secretMatches(token.slice(dot + 1), stateMac(body))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
    const text = (k: string) => typeof s[k] === "string" && s[k] !== "";
    return s["v"] === 1 &&
      text("account_id") &&
      text("profile_id") &&
      text("nonce") &&
      isGoogleDataProvider(s["at"]) &&
      typeof s["issued_at"] === "number"
      ? (s as unknown as GoogleDataState)
      : null;
  } catch {
    return null;
  }
}

/** The card a returning sign-in belongs to: from its own state, so a made-up one opens the first. */
export function cardOf(state: string | null): GoogleDataProvider {
  return openState(state)?.at ?? "ga4";
}

/** Pure: signed here, under ten minutes old, its nonce the cookie's, this account's. */
export function verifyGoogleDataState(
  token: string | null,
  args: { nonceCookie: string | null; accountId: string; now?: Date },
): GoogleDataState {
  const state = openState(token);
  const now = (args.now ?? new Date()).getTime();
  if (
    state === null ||
    now - state.issued_at > GOOGLE_DATA_TTL_MS ||
    state.issued_at - now > SKEW_MS ||
    !args.nonceCookie ||
    !secretMatches(args.nonceCookie, state.nonce)
  ) {
    throw new GoogleDataLoginError("start_again", 400);
  }
  if (state.account_id !== args.accountId) throw new GoogleDataLoginError("foreign", 403);
  return state;
}

export function authorizeUrl(args: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(GOOGLE_DATA_AUTHORIZE_URL);
  const set = (key: string, value: string) => url.searchParams.set(key, value);
  set("client_id", args.clientId);
  set("redirect_uri", args.redirectUri);
  set("response_type", "code");
  set("scope", GOOGLE_DATA_PROVIDERS.map((p) => GOOGLE_DATA_SCOPE[p]).join(" "));
  // Lasting access for the daily read, asked for every time so it comes back.
  set("access_type", "offline");
  set("prompt", "consent");
  set("state", args.state);
  set("code_challenge", args.codeChallenge);
  set("code_challenge_method", "S256");
  return url.toString();
}

/** Pure: which of the two were allowed; refused when there is a third, or neither. */
export function allowedBy(scopes: readonly string[]): GoogleDataProvider[] {
  const known = new Set(Object.values(GOOGLE_DATA_SCOPE));
  if (scopes.some((s) => !known.has(s))) throw new GoogleDataLoginError("too_much", 422);
  const allowed = GOOGLE_DATA_PROVIDERS.filter((p) => scopes.includes(GOOGLE_DATA_SCOPE[p]));
  if (allowed.length === 0) throw new GoogleDataLoginError("nothing_allowed", 422);
  return allowed;
}

/* ── the grant while the owner picks ── */

export interface PendingGrant {
  v: 1;
  account_id: string;
  profile_id: string;
  refresh_token: string;
  allowed: GoogleDataProvider[];
  expires_at: number;
}

export function sealPending(p: PendingGrant): string {
  return Buffer.from(encryptSecret(JSON.stringify(p))).toString("base64url");
}

export function openPending(
  raw: string | null,
  args: { accountId: string; profileId: string; now?: Date },
): PendingGrant {
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(decryptSecret(Buffer.from(raw ?? "", "base64url").toString("utf8"))) as Record<
      string,
      unknown
    >;
  } catch {
    throw new GoogleDataLoginError("start_again", 409);
  }
  if (
    p["v"] !== 1 ||
    typeof p["refresh_token"] !== "string" ||
    !Array.isArray(p["allowed"]) ||
    !p["allowed"].every(isGoogleDataProvider) ||
    typeof p["expires_at"] !== "number" ||
    (args.now ?? new Date()).getTime() > p["expires_at"]
  ) {
    throw new GoogleDataLoginError("start_again", 409);
  }
  if (p["account_id"] !== args.accountId || p["profile_id"] !== args.profileId) {
    throw new GoogleDataLoginError("foreign", 403);
  }
  return p as unknown as PendingGrant;
}

function log(event: string, accountId: string | null, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ event, account_id: accountId, ...fields }));
}

/** Any failure's reason, from the closed set. */
export function reasonFor(error: unknown): GoogleDataReason {
  if (error instanceof GoogleDataLoginError) return error.reason;
  if (error instanceof GoogleDataError) {
    if (error.kind === "auth") return "google_auth";
    if (error.kind === "permission") return "google_permission";
    return error.kind === "busy" ? "google_busy" : "google_refused";
  }
  return "internal";
}

export function logUnexpected(event: string, accountId: string | null, error: unknown): void {
  console.error(JSON.stringify({ event, account_id: accountId, ...logSafeError(error) }));
}

/* ── the steps ── */

/** Which of the two this account already reads. */
export async function alreadyConnected(accountId: string): Promise<GoogleDataProvider[]> {
  const rows = await Promise.all(GOOGLE_DATA_PROVIDERS.map((p) => activeConnection(accountId, p)));
  return GOOGLE_DATA_PROVIDERS.filter((_, i) => rows[i] !== null);
}

/** Step 1: where to send the owner. Nothing has gone to Google yet. */
export async function startGoogleData(args: {
  accountId: string;
  profileId: string;
  at: GoogleDataProvider;
  config: GoogleDataConfig | null;
  now?: Date;
}): Promise<{ authorize_url: string; nonce: string }> {
  if (args.config === null) throw new GoogleDataLoginError("unavailable", 503);
  if ((await alreadyConnected(args.accountId)).includes(args.at)) {
    throw new GoogleDataLoginError("already_connected", 409);
  }
  const nonce = randomBytes(24).toString("base64url");
  const state = signGoogleDataState({
    v: 1,
    account_id: args.accountId,
    profile_id: args.profileId,
    nonce,
    at: args.at,
    issued_at: (args.now ?? new Date()).getTime(),
  });
  log("google_data_start", args.accountId, { at: args.at });
  return {
    authorize_url: authorizeUrl({
      clientId: args.config.client.client_id,
      redirectUri: args.config.redirect_uri,
      state,
      codeChallenge: challengeFor(codeVerifierFor(nonce)),
    }),
    nonce,
  };
}

export type GoogleDataOutcome =
  | { kind: "pick"; pending: string }
  | { kind: "cancelled" }
  | { kind: "failed"; reason: GoogleDataReason };

/** Step 2, Google's redirect back: the grant is checked, then waits for the pick. */
export async function completeGoogleData(args: {
  accountId: string | null;
  query: { code: string | null; state: string | null; error: string | null };
  nonceCookie: string | null;
  config: GoogleDataConfig | null;
  now?: Date;
}): Promise<GoogleDataOutcome> {
  const { accountId, config, query } = args;
  const done = (outcome: GoogleDataOutcome) => {
    log("google_data_callback", accountId, {
      outcome: outcome.kind,
      ...(outcome.kind === "failed" ? { reason: outcome.reason } : {}),
    });
    return outcome;
  };
  const failed = (reason: GoogleDataReason) => done({ kind: "failed", reason });
  if (query.error === "access_denied") return done({ kind: "cancelled" });
  if (query.error !== null) {
    return failed(query.error === "admin_policy_enforced" ? "admin_blocked" : "google_error");
  }
  if (config === null) return failed("unavailable");
  if (accountId === null) return failed("signed_out");
  try {
    const state = verifyGoogleDataState(query.state, {
      nonceCookie: args.nonceCookie,
      accountId,
      ...(args.now ? { now: args.now } : {}),
    });
    if (!query.code) return failed("start_again");
    const tokens = await exchangeCode(config.client, {
      code: query.code,
      redirectUri: config.redirect_uri,
      codeVerifier: codeVerifierFor(state.nonce),
    });
    // What was allowed, before anything is read with it. What ScaleX won't keep it gives back.
    let allowed: GoogleDataProvider[];
    try {
      allowed = allowedBy(tokens.scopes);
      if (tokens.refresh_token === null) throw new GoogleDataLoginError("no_refresh", 422);
    } catch (error) {
      await releaseGrant({ accountId, token: tokens.refresh_token ?? tokens.access_token });
      throw error;
    }
    return done({
      kind: "pick",
      pending: sealPending({
        v: 1,
        account_id: state.account_id,
        profile_id: state.profile_id,
        refresh_token: tokens.refresh_token,
        allowed,
        expires_at: (args.now ?? new Date()).getTime() + GOOGLE_DATA_TTL_MS,
      }),
    });
  } catch (error) {
    const reason = reasonFor(error);
    if (reason === "internal") logUnexpected("google_data_callback_failed", accountId, error);
    return failed(reason);
  }
}

/** Properties whose website is looked up; past this they are listed by name. */
export const ADDRESS_LOOKUPS = 60;
const AT_ONCE = 6;

async function seenProperties(token: string, own: string | null): Promise<PropertySeen[]> {
  const all = await listProperties(token);
  // Those named after the business's own site are looked up first.
  const likely = (name: string) => own !== null && name.toLowerCase().includes(own);
  const listed = [...all].sort((a, b) => Number(likely(b.name)) - Number(likely(a.name)));
  const out: PropertySeen[] = [];
  for (let i = 0; i < listed.length; i += AT_ONCE) {
    out.push(
      ...(await Promise.all(
        listed.slice(i, i + AT_ONCE).map(async (p, j): Promise<PropertySeen> => {
          if (i + j >= ADDRESS_LOOKUPS) return { ...p, addresses: null };
          try {
            return { ...p, addresses: await listWebAddresses(token, p.id) };
          } catch {
            // Its address isn't known; it can still be picked by its name.
            return { ...p, addresses: null };
          }
        }),
      )),
    );
  }
  return out;
}

export interface GoogleDataPick {
  websites: Website[];
  /** The one chosen already, or null when the owner has to say. */
  chosen: string | null;
  /** Not allowed on Google's page, and not read any other way. */
  left_out: GoogleDataProvider[];
  /** Allowed, but Google didn't give the list. */
  unread: GoogleDataProvider[];
}

/**
 * The websites a waiting sign-in can see, for what isn't read yet. Throws only
 * when Google gave no list at all.
 */
async function look(pending: PendingGrant, config: GoogleDataConfig): Promise<GoogleDataPick> {
  const already = await alreadyConnected(pending.account_id);
  const wanted = pending.allowed.filter((p) => !already.includes(p));
  if (wanted.length === 0) throw new GoogleDataLoginError("already_connected", 409);
  const { access_token } = await renewAccess(config.client, pending.refresh_token);
  const said = (await readCurrentField<unknown>(pending.profile_id, "presence.website_url"))?.value;
  const ownAddress = typeof said === "string" ? addressIn(said) : null;
  const wants = (p: GoogleDataProvider) => wanted.includes(p);
  const [ga, sc] = await Promise.allSettled([
    wants("ga4")
      ? seenProperties(access_token, ownAddress === null ? null : hostOf(ownAddress))
      : Promise.resolve([]),
    wants("search_console") ? listSites(access_token) : Promise.resolve([]),
  ]);
  const unread: GoogleDataProvider[] = [];
  if (ga.status === "rejected") unread.push("ga4");
  if (sc.status === "rejected") unread.push("search_console");
  if (unread.length > 0 && unread.length === wanted.length) {
    throw ga.status === "rejected" ? ga.reason : (sc as PromiseRejectedResult).reason;
  }
  const websites = websitesFrom({
    properties: ga.status === "fulfilled" ? ga.value : [],
    sites: sc.status === "fulfilled" ? sc.value : [],
    ownAddress,
  });
  return {
    websites,
    chosen: preselected(websites),
    left_out: GOOGLE_DATA_PROVIDERS.filter(
      (p) => !pending.allowed.includes(p) && !already.includes(p),
    ),
    unread,
  };
}

interface Waiting {
  accountId: string;
  profileId: string;
  pendingCookie: string | null;
  config: GoogleDataConfig | null;
  now?: Date;
}

/** "Which website is yours?", read from Google with the waiting grant. */
export async function waitingWebsites(args: Waiting): Promise<GoogleDataPick> {
  if (args.config === null) throw new GoogleDataLoginError("unavailable", 503);
  return look(openPending(args.pendingCookie, args), args.config);
}

export interface GoogleDataFinished {
  connected: PublicConnection[];
  /** Google had it for this website, and it didn't connect: why, in the server's English. */
  failed: { provider: GoogleDataProvider; error: string }[];
}

/** Step 3, the pick: found again in Google's own list, then each of the two connected. */
export async function finishGoogleData(
  args: Waiting & { website: unknown },
): Promise<GoogleDataFinished> {
  if (args.config === null) throw new GoogleDataLoginError("unavailable", 503);
  const pending = openPending(args.pendingCookie, args);
  const out: GoogleDataFinished = { connected: [], failed: [] };
  try {
    const { websites } = await look(pending, args.config);
    const website = websites.find((w) => w.id === args.website);
    if (website === undefined) throw new GoogleDataLoginError("start_again", 422);
    for (const provider of GOOGLE_DATA_PROVIDERS) {
      const ref = provider === "ga4" ? website.property_id : website.site_url;
      if (ref === null) continue;
      try {
        out.connected.push(
          await connect(
            args.accountId,
            provider,
            grantSecret(provider, ref, pending.refresh_token),
          ),
        );
      } catch (error) {
        if (!(error instanceof ConnectorError)) throw error;
        out.failed.push({ provider, error: error.message });
      }
    }
  } finally {
    // Nothing rests on it: it is given back.
    if (out.connected.length === 0) {
      await releaseGrant({ accountId: args.accountId, token: pending.refresh_token });
    }
  }
  log("google_data_finish", args.accountId, {
    connected: out.connected.map((c) => c.provider),
    failed: out.failed.map((f) => f.provider),
  });
  return out;
}

/** "Not now" at the pick: the waiting grant is given back. */
export async function forgetGoogleData(args: Waiting): Promise<void> {
  try {
    const pending = openPending(args.pendingCookie, args);
    await releaseGrant({ accountId: args.accountId, token: pending.refresh_token });
  } catch {
    // Expired or not theirs: there is nothing of this account's to give back.
  }
}
