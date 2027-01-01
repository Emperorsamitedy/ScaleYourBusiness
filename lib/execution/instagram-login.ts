// Instagram's own sign-in — the owner, 2026-12-15 ("we gotta login thru
// password tho not thru facebook", then "Yes, build it"). Rule 13.
//
// Write access is its own consent: an execute connection holding EXACTLY
// the registry's instagram_publish scopes, through connectForExecution's
// door, its token AES-256-GCM-encrypted under CONNECTOR_KEY like every
// other. The password is typed on instagram.com, never here.
//
// The flow mirrors TikTok posting's:
//   1. start: the owner types the phrase on ScaleX's screen; only then a 303
//      to Instagram's own sign-in, asking for exactly those scopes, with a
//      signed, ten-minute, single-use `state` bound to the account, the
//      business, a nonce (also an httpOnly cookie) and the phrase's hash.
//   2. callback: the cookie cleared whatever happens; a cancel is a plain
//      sentence; otherwise the state verified, the code exchanged
//      server-side, the granted scopes matched exactly, the token swapped
//      for a 60-day one, /me read to name the account, and the consent
//      written to the decision log. If the log row can't be written, the
//      connection is disconnected again.
//   3. disconnect: the token wiped here at once (the row kept for
//      provenance). Instagram has no revoke call for apps, so the screen
//      says where to remove ScaleX in Instagram's settings.
//
// One account per sign-in, so there is no picker. No line logs a token, a
// code or the app secret.

import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, contentItems, decisionLog } from "../../db/schema";
import { derivedKey } from "../core/derived-key";
import { logSafeError } from "../core/log-safe";
import { secretMatches } from "../core/secret-compare";
import type { InstagramLoginEnv } from "../env";
import { appUrl } from "../env";
import type { PublicExecutionConnection } from "./connections";
import {
  ExecutionConnectionError,
  activeExecutionConnection,
  canSignInAgain,
  connectForExecution,
  disconnectExecution,
  expectedExecutionScopes,
  verifyExecutionScopes,
} from "./connections";
import { CONSENT_WORD, consentWordMatches } from "./consent-word";
import { phraseHash } from "./meta-login";
import { resumeAfterReconnect } from "./pause";
import type { InstagramCalls } from "./providers/instagram";
import {
  INSTAGRAM_AUTHORIZE_URL,
  INSTAGRAM_PROVIDER,
  InstagramRequestError,
  credentialFromGrant,
  parseInstagramCredential,
} from "./providers/instagram";
import type { ExecutionProviderId } from "./scopes";
import { EXECUTION_SCOPE_REGISTRY } from "./scopes";

export const INSTAGRAM_PHRASE = CONSENT_WORD;
export const INSTAGRAM_LOGIN_TTL_MS = 10 * 60 * 1000;
const SKEW_MS = 60 * 1000;
export const INSTAGRAM_COOKIE_PATH = "/api/connections/instagram";
export const INSTAGRAM_CALLBACK_PATH = "/api/connections/instagram/callback";
export const INSTAGRAM_NONCE_COOKIE = "syb_instagram_login_nonce";

export function instagramPhraseMatches(typed: string): boolean {
  return consentWordMatches(typed);
}

/** The consent lines, verbatim from the registry, in the order the screen shows them. */
export function instagramConsentLines(): string[] {
  return EXECUTION_SCOPE_REGISTRY[INSTAGRAM_PROVIDER].consent.map((c) => c.why);
}

/* ── the card's plain words ─────────────────────────────────────────── */

/** What must be in place before it works. */
export const INSTAGRAM_NEEDS: readonly string[] = [
  "The Instagram account is a professional account (Business or Creator). No Facebook Page is needed.",
  "While ScaleX's Meta app is in testing, the account is added to it as an Instagram tester and accepts the invite in Instagram's settings.",
  "You sign in on Instagram's own page with that account's username and password. ScaleX never sees the password.",
];

export const INSTAGRAM_NOT_SET_UP =
  "Not set up yet: ScaleX's Instagram app keys aren't in place. Until then, nothing can be posted this way.";

export const INSTAGRAM_REVOKE_NOTE =
  "Disconnecting deletes ScaleX's access here at once. Posts already on Instagram stay there. Instagram has no way for ScaleX to withdraw the permission itself: to remove it on Instagram's side, open Settings, then Apps and websites, and remove ScaleX.";

/** Which way to connect: both routes are shown, and this one is stated as the trade it is. */
export const INSTAGRAM_VS_FACEBOOK =
  "Signing in with Instagram needs no Facebook Page, but Instagram doesn't let ScaleX delete a post made this way. Through your own Facebook sign-in with Meta, ScaleX can take a post down again.";

/* ── configuration ─────────────────────────────────────────────────── */

export interface InstagramLoginConfig {
  redirect_uri: string;
  app_origin: string;
  app_id: string;
}

export function instagramLoginConfig(
  env: InstagramLoginEnv | null,
  requestOrigin: string,
): InstagramLoginConfig | null {
  if (env === null) return null;
  const app_origin = (env.app_url ?? requestOrigin).replace(/\/+$/, "");
  return {
    app_id: env.app_id,
    redirect_uri: env.redirect_uri ?? `${app_origin}${INSTAGRAM_CALLBACK_PATH}`,
    app_origin,
  };
}

export function instagramFlowOrigin(
  config: InstagramLoginConfig | null,
  requestOrigin: string,
): string {
  return config?.app_origin ?? (appUrl() ?? requestOrigin).replace(/\/+$/, "");
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function instagramCookieOptions(
  origin: string,
  maxAgeSeconds = INSTAGRAM_LOGIN_TTL_MS / 1000,
) {
  const host = new URL(origin).hostname;
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: !(LOCAL_HOSTS.has(host) || host.endsWith(".localhost")),
    path: INSTAGRAM_COOKIE_PATH,
    maxAge: maxAgeSeconds,
  };
}

/** Why an Instagram sign-in came back without connecting: a closed set the URL may carry. */
export const INSTAGRAM_REASONS = [
  "start_here",
  "signed_out",
  "owner_only",
  "unavailable",
  "phrase",
  "already_connected",
  "start_again",
  "foreign",
  "instagram_error",
  "scope",
  "not_professional",
  "instagram_refused",
  "internal",
] as const;
export type InstagramReason = (typeof INSTAGRAM_REASONS)[number];

export function isInstagramReason(v: unknown): v is InstagramReason {
  return typeof v === "string" && (INSTAGRAM_REASONS as readonly string[]).includes(v);
}

/** /connections with the flow's outcome as a closed code. */
export function instagramReturnUrl(
  origin: string,
  outcome: { kind: "connected" | "cancelled" } | { kind: "failed"; reason: InstagramReason },
): string {
  const url = new URL("/connections", origin);
  url.searchParams.set("instagram", outcome.kind === "failed" ? "error" : outcome.kind);
  if (outcome.kind === "failed") url.searchParams.set("reason", outcome.reason);
  return url.toString();
}

export class InstagramLoginError extends ExecutionConnectionError {
  readonly reason: InstagramReason;
  constructor(reason: InstagramReason, message: string, status: number) {
    super(message, status);
    this.name = "InstagramLoginError";
    this.reason = reason;
  }
}

const START_AGAIN =
  "That Instagram sign-in expired or was already used. Start again from Connected platforms.";

/* ── state ─────────────────────────────────────────────────────────── */

export interface InstagramLoginState {
  v: 1;
  account_id: string;
  profile_id: string;
  nonce: string;
  phrase_hash: string;
  issued_at: number;
}

function stateMac(body: string): string {
  return createHmac("sha256", derivedKey("syb-instagram-login-state-v1"))
    .update(`instagram-login-state:${body}`)
    .digest("base64url");
}

export function signInstagramState(state: InstagramLoginState): string {
  const body = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${body}.${stateMac(body)}`;
}

/** Pure: signed by us, under ten minutes old, its nonce the cookie's, this account's, this phrase's. */
export function verifyInstagramState(
  token: string | null | undefined,
  args: { nonceCookie: string | null | undefined; accountId: string; now?: Date },
): InstagramLoginState {
  if (!token) throw new InstagramLoginError("start_again", START_AGAIN, 400);
  const dot = token.lastIndexOf(".");
  if (dot <= 0) throw new InstagramLoginError("start_again", START_AGAIN, 400);
  const body = token.slice(0, dot);
  if (!secretMatches(token.slice(dot + 1), stateMac(body))) {
    throw new InstagramLoginError("start_again", START_AGAIN, 400);
  }
  let s: Record<string, unknown>;
  try {
    s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new InstagramLoginError("start_again", START_AGAIN, 400);
  }
  const str = (k: string) => typeof s[k] === "string" && s[k] !== "";
  if (
    s["v"] !== 1 ||
    !str("account_id") ||
    !str("profile_id") ||
    !str("nonce") ||
    !str("phrase_hash") ||
    typeof s["issued_at"] !== "number"
  ) {
    throw new InstagramLoginError("start_again", START_AGAIN, 400);
  }
  const state = s as unknown as InstagramLoginState;
  const now = (args.now ?? new Date()).getTime();
  if (now - state.issued_at > INSTAGRAM_LOGIN_TTL_MS || state.issued_at - now > SKEW_MS) {
    throw new InstagramLoginError("start_again", START_AGAIN, 400);
  }
  if (!args.nonceCookie || !secretMatches(args.nonceCookie, state.nonce)) {
    throw new InstagramLoginError("start_again", START_AGAIN, 400);
  }
  if (state.account_id !== args.accountId) {
    throw new InstagramLoginError(
      "foreign",
      "That Instagram sign-in was started from a different ScaleX account.",
      403,
    );
  }
  if (state.phrase_hash !== phraseHash(INSTAGRAM_PHRASE)) {
    throw new InstagramLoginError("phrase", "The confirmation word didn't match.", 422);
  }
  return state;
}

/** EXACTLY the registry's scopes, comma-separated as Instagram takes them; refused by name otherwise. */
export function instagramScopeParam(
  scopes: readonly string[] = expectedExecutionScopes(INSTAGRAM_PROVIDER),
): string {
  verifyExecutionScopes(INSTAGRAM_PROVIDER, scopes);
  return [...scopes].sort().join(",");
}

export function buildInstagramAuthorizeUrl(args: {
  appId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(INSTAGRAM_AUTHORIZE_URL);
  url.searchParams.set("client_id", args.appId);
  url.searchParams.set("redirect_uri", args.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", instagramScopeParam());
  url.searchParams.set("state", args.state);
  // No force_reauth: on 2026-12-19 it sent PackSlim's owner from Instagram's
  // sign-in straight back to it, again and again. Without it Instagram uses
  // the session already signed in, and its consent screen names the account.
  // This route is for signing in with Instagram itself, not Facebook.
  url.searchParams.set("enable_fb_login", "false");
  return url.toString();
}

function log(event: string, accountId: string | null, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ event, account_id: accountId, ...fields }));
}

export function reasonForInstagramFailure(error: unknown): InstagramReason {
  if (error instanceof InstagramLoginError) return error.reason;
  if (error instanceof InstagramRequestError) return "instagram_refused";
  if (error instanceof ExecutionConnectionError && error.status === 422) return "scope";
  return "internal";
}

async function defaultCalls(): Promise<InstagramCalls> {
  const { instagramCalls } = await import("./providers/instagram");
  return instagramCalls;
}

/* ── the steps ─────────────────────────────────────────────────────── */

/** Step 1, before any redirect: configured, the phrase typed, nothing live already. */
export async function startInstagramLogin(args: {
  accountId: string;
  profileId: string;
  confirmation: unknown;
  config: InstagramLoginConfig | null;
  now?: Date;
}): Promise<{ authorize_url: string; nonce: string }> {
  if (args.config === null) {
    throw new InstagramLoginError("unavailable", "Instagram sign-in isn't set up yet.", 503);
  }
  const typed = typeof args.confirmation === "string" ? args.confirmation : "";
  if (!instagramPhraseMatches(typed)) {
    log("instagram_login_start", args.accountId, { outcome: "phrase_mismatch" });
    throw new InstagramLoginError(
      "phrase",
      `Type "${INSTAGRAM_PHRASE}" to confirm. Nothing was sent to Instagram.`,
      422,
    );
  }
  const live = await activeExecutionConnection(args.accountId, INSTAGRAM_PROVIDER);
  // One that stopped is reconnected through this same door (connectForExecution).
  if (!canSignInAgain(live)) {
    throw new InstagramLoginError(
      "already_connected",
      "Instagram is already signed in. Disconnect it first.",
      409,
    );
  }
  const nonce = randomBytes(24).toString("base64url");
  const state = signInstagramState({
    v: 1,
    account_id: args.accountId,
    profile_id: args.profileId,
    nonce,
    phrase_hash: phraseHash(typed),
    issued_at: (args.now ?? new Date()).getTime(),
  });
  log("instagram_login_start", args.accountId, { outcome: "redirected" });
  return {
    authorize_url: buildInstagramAuthorizeUrl({
      appId: args.config.app_id,
      redirectUri: args.config.redirect_uri,
      state,
    }),
    nonce,
  };
}

export function hashInstagramConsent(p: {
  account_id: string;
  connection_id: string;
  granted_scopes: readonly string[];
  consent_lines: readonly string[];
  typed_confirmation: string;
  ig_user_id: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        kind: "consent",
        account_id: p.account_id,
        connection_id: p.connection_id,
        provider: INSTAGRAM_PROVIDER,
        granted_scopes: [...p.granted_scopes].sort(),
        consent_lines: [...p.consent_lines],
        typed_confirmation: p.typed_confirmation,
        ig_user_id: p.ig_user_id,
        // What the card said about the trade when the owner consented.
        trade_words: INSTAGRAM_VS_FACEBOOK,
      }),
    )
    .digest("hex");
}

export type InstagramCallbackOutcome =
  | { kind: "connected"; connection: PublicExecutionConnection; proposed: number }
  | { kind: "cancelled" }
  | { kind: "failed"; reason: InstagramReason };

/**
 * Step 2, Instagram's redirect back: state verified against the nonce cookie
 * and the signed-in account; the code exchanged; exactly the consent's
 * scopes; a 60-day token; /me naming the account; the consent on record.
 */
export async function completeInstagramCallback(args: {
  accountId: string | null;
  userId: string | null;
  query: { code: string | null; state: string | null; error: string | null };
  nonceCookie: string | null | undefined;
  config: InstagramLoginConfig | null;
  calls?: InstagramCalls;
  now?: Date;
}): Promise<InstagramCallbackOutcome> {
  const done = (outcome: InstagramCallbackOutcome, extra: Record<string, unknown> = {}) => {
    log("instagram_login_callback", args.accountId, {
      outcome: outcome.kind,
      ...(outcome.kind === "failed" ? { reason: outcome.reason } : {}),
      ...extra,
    });
    return outcome;
  };
  if (args.query.error !== null) {
    return done(
      args.query.error === "access_denied"
        ? { kind: "cancelled" }
        : { kind: "failed", reason: "instagram_error" },
    );
  }
  if (args.config === null) return done({ kind: "failed", reason: "unavailable" });
  if (args.accountId === null) return done({ kind: "failed", reason: "signed_out" });
  const now = args.now ?? new Date();
  try {
    const state = verifyInstagramState(args.query.state, {
      nonceCookie: args.nonceCookie,
      accountId: args.accountId,
      now,
    });
    if (!args.query.code) return done({ kind: "failed", reason: "start_again" });
    const calls = args.calls ?? (await defaultCalls());
    const short = await calls.exchangeCode(args.query.code, args.config.redirect_uri);
    // Exactly the consent's scopes, before anything is read with them.
    verifyExecutionScopes(INSTAGRAM_PROVIDER, short.permissions);
    const { connection, proposed } = await consentToInstagramPosting({
      accountId: state.account_id,
      profileId: state.profile_id,
      userId: args.userId,
      confirmation: INSTAGRAM_PHRASE,
      shortToken: short.access_token,
      permissions: short.permissions,
      calls,
      now,
    });
    return done({ kind: "connected", connection, proposed }, { connection_id: connection.id });
  } catch (error) {
    const reason = reasonForInstagramFailure(error);
    if (reason === "internal") {
      console.error(
        JSON.stringify({
          event: "instagram_login_callback_failed",
          account_id: args.accountId,
          ...logSafeError(error),
        }),
      );
    }
    return done({ kind: "failed", reason });
  }
}

/**
 * The consent itself: refused, with nothing stored, unless the phrase
 * matches and the business is this account's; then the 60-day token, the
 * account read from /me (a personal account is refused), scope-matched
 * exactly, encrypted, stored and logged.
 */
export async function consentToInstagramPosting(args: {
  accountId: string;
  profileId: string;
  userId: string | null;
  confirmation: string;
  shortToken: string;
  permissions: readonly string[];
  calls: InstagramCalls;
  now?: Date;
}): Promise<{ connection: PublicExecutionConnection; consent_hash: string; proposed: number }> {
  if (!instagramPhraseMatches(args.confirmation)) {
    throw new ExecutionConnectionError(
      `type "${INSTAGRAM_PHRASE}" to confirm: nothing was connected`,
      422,
    );
  }
  const [profile] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(
      and(eq(businessProfiles.id, args.profileId), eq(businessProfiles.account_id, args.accountId)),
    );
  if (!profile) throw new ExecutionConnectionError("no such business on this account", 404);

  const now = args.now ?? new Date();
  const long = await args.calls.longLived(args.shortToken, now);
  const me = await args.calls.me(long.access_token);
  if (me.account_type !== null && !/^(BUSINESS|MEDIA_CREATOR|CREATOR)$/i.test(me.account_type)) {
    throw new InstagramLoginError(
      "not_professional",
      "That Instagram account is a personal account. Switch it to a professional account in Instagram, then sign in again.",
      422,
    );
  }
  const cred = credentialFromGrant({
    access_token: long.access_token,
    expires_at: long.expires_at,
    ig_user_id: me.ig_user_id,
    username: me.username,
    permissions: args.permissions,
    now,
  });
  const connection = await connectForExecution({
    accountId: args.accountId,
    provider: INSTAGRAM_PROVIDER,
    secret: JSON.stringify(cred),
    // Proven above: the code exchange names the scopes, /me names the account.
    verify: async (plain) => ({ granted_scopes: parseInstagramCredential(plain).scopes }),
  });
  const consent_hash = hashInstagramConsent({
    account_id: args.accountId,
    connection_id: connection.id,
    granted_scopes: connection.granted_scopes,
    consent_lines: instagramConsentLines(),
    typed_confirmation: INSTAGRAM_PHRASE,
    ig_user_id: cred.ig_user_id,
  });
  try {
    await db.insert(decisionLog).values({
      profile_id: profile.id,
      actor: "owner",
      kind: "consent",
      ref_id: connection.id,
      payload_hash: consent_hash,
      user_id: args.userId,
    });
  } catch (error) {
    // No consent on record means no access at rest.
    await disconnectExecution(args.accountId, connection.id);
    throw error;
  }
  log("execution_consent", args.accountId, {
    provider: INSTAGRAM_PROVIDER,
    connection_id: connection.id,
  });
  // A reconnect after a pause: held posts go back in the queue (lib/execution/pause.ts).
  try {
    await resumeAfterReconnect({
      accountId: args.accountId,
      provider: INSTAGRAM_PROVIDER,
      announce: true,
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "consent_resume_failed",
        account_id: args.accountId,
        provider: INSTAGRAM_PROVIDER,
        ...logSafeError(error),
      }),
    );
  }
  return {
    connection,
    consent_hash,
    proposed: await proposeWaiting(profile.id, args.accountId, INSTAGRAM_PROVIDER),
  };
}

/** After the consent: offer every waiting draft for publishing. Logged, never thrown. */
export async function proposeWaiting(
  profileId: string,
  accountId: string,
  provider: ExecutionProviderId,
): Promise<number> {
  try {
    const waiting = await db
      .select({ id: contentItems.id })
      .from(contentItems)
      .where(
        and(
          eq(contentItems.profile_id, profileId),
          eq(contentItems.status, "drafted"),
          isNull(contentItems.publish_proposal_id),
        ),
      )
      .orderBy(asc(contentItems.created_at));
    const { proposePublishing } = await import("../content/publish");
    const run = await proposePublishing(
      profileId,
      waiting.map((w) => w.id),
    );
    return run.created.length;
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "consent_publish_proposals_failed",
        account_id: accountId,
        provider,
        ...logSafeError(error),
      }),
    );
    return 0;
  }
}

/** Disconnect: the token deleted here at once (the row stays, its secret wiped). */
export async function disconnectInstagramLogin(
  accountId: string,
  connectionId: string,
): Promise<{ connection: PublicExecutionConnection }> {
  const row = await activeExecutionConnection(accountId, INSTAGRAM_PROVIDER);
  if (!row || row.id !== connectionId) {
    throw new ExecutionConnectionError("connection not found", 404);
  }
  const connection = await disconnectExecution(accountId, connectionId);
  log("execution_disconnected", accountId, {
    provider: INSTAGRAM_PROVIDER,
    connection_id: connection.id,
  });
  return { connection };
}
