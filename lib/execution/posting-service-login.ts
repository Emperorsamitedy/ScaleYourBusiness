// Signing in to Instagram, a Facebook Page and TikTok through the posting service —
// TASKS-TEDI 144, rule 13.
//
// Permission to post is its own consent, one per platform, in the store every
// other write consent is in (connectForExecution, the decision log). What is
// different is who holds the platform's token: the service does. ScaleX keeps ids.
//
//   1. start: the owner types the word on ScaleX's screen. The business's own
//      profile at the service is found or made, a sign-in is opened there for
//      one platform, and one press is written to connect_attempts. The state
//      that comes back names that press and is signed over the account, the
//      business, the person and the word, so none of them can be swapped.
//   2. callback: the press is spent the first time its state comes back,
//      whatever the answer. Nothing in the address is believed about what was
//      connected: the service is asked how the sign-in ended, and the account
//      has to be in this business's own profile, opened for what was asked
//      and nothing else. Posting and figures are needed; comments and messages
//      are the business's to give or to leave (TASKS-TEDI 189).
//      A return that connects nothing takes the account off the service again.
//      "Give more access" is the same sign-in on a connection that works: it
//      ends in the same connection with more on it, or changes nothing.
//      From the business's own sign-in to this one (TASKS-TEDI 191,
//      ./own-sign-in-switch) is the same press too, marked as such: only when
//      it has succeeded, and is the same account, does the own one end, in the
//      transaction that stores this one.
//   3. disconnect: the consent ends here at once; the account is then removed
//      at the service, and asked for again daily until it says so.
//   4. daily: every business that started a sign-in is looked at once more, and
//      an account at the service that no connection here holds is removed. The
//      service keeps its window open for hours, so one can end after ScaleX
//      stopped waiting for it.
//
// The platform's window is opened by the service, so the app named in it is the
// service's. The key, and who the team is there, never reach a screen or a log.

import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, eq, inArray, isNull, like, ne } from "drizzle-orm";
import type { DbTx } from "../../db";
import { db } from "../../db";
import {
  businessProfiles,
  connectAttempts,
  connections,
  decisionLog,
  socialAccounts,
} from "../../db/schema";
import { derivedKey } from "../core/derived-key";
import { logSafeError } from "../core/log-safe";
import { clearMark, marksUnder, setMark } from "../core/marks";
import { secretMatches } from "../core/secret-compare";
import type { PostingServiceEnv } from "../env";
import { appUrl, postingServiceEnv, postingServiceOpenToEveryone } from "../env";
import type { AppLocale } from "../i18n/locales";
import { accountHasTestStore } from "../ladder/test-store";
import { businessCountryIso } from "../phone/countries";
import type {
  PostingServiceClient,
  ServiceAccount,
  ServiceArea,
  ServiceConnection,
  ServicePlatform,
} from "../posting-service/client";
import {
  PORTFOLIO_AREA,
  POSTING_SERVICE_AREAS,
  POSTING_SERVICE_NEEDED,
  PostingServiceError,
  accountTrouble,
  postingServiceClient,
} from "../posting-service/client";
import { teamTroubleOver, tellTeam } from "../posting-service/team";
import type { Ask } from "../research/social-connected";
import type { SocialAccountRow } from "../social/accounts";
import {
  AccountHeldElsewhereError,
  dropSocialAccount,
  saveSocialAccount,
  socialAccountOf,
} from "../social/accounts";
import type { Areas } from "../social/areas";
import type { AccountReading } from "../social/reading";
import {
  areaOfScope,
  areasAfterSignIn,
  areasFor,
  linesForAreas,
  moreAreas,
  scopesForAreas,
  storedAreas,
} from "../social/areas";
import type { ExecutionConnectionRow, PublicExecutionConnection } from "./connections";
import {
  ExecutionConnectionError,
  activeExecutionConnection,
  connectForExecution,
  disconnectExecution,
  executionSecret,
  widenForExecution,
} from "./connections";
import { CONSENT_WORD, consentWordMatches } from "./consent-word";
import { NO_READBACK, lastReadbacks } from "./last-readbacks";
import { proposeWaiting } from "./instagram-login";
import { phraseHash } from "./meta-login";
import { resumeAfterReconnect } from "./pause";
import {
  SwitchRefused,
  endOwnSignIn,
  isSameAccount,
  ownSignInsOf,
  sameAccount,
} from "./own-sign-in-switch";
import type { PostingServiceProviderId } from "./posting-service-route";
import { SERVICE_PROVIDER } from "./posting-service-route";
import type { PostingServiceCredential } from "./providers/posting-service";
import { parsePostingServiceCredential, serviceTargetId } from "./providers/posting-service";
import { EXECUTION_SCOPE_REGISTRY } from "./scopes";

export const POSTING_SERVICE_PATH = "/api/connections/posting-service";
export const POSTING_SERVICE_START_PATH = `${POSTING_SERVICE_PATH}/start`;
export const POSTING_SERVICE_CALLBACK_PATH = `${POSTING_SERVICE_PATH}/callback`;
export const POSTING_SERVICE_NONCE_COOKIE = "scalex_posting_service_nonce";
/** The name the state comes back under. The service adds its own beside it. */
export const STATE_PARAM = "sx_state";
/** Long enough to find a password and pick a Page, no longer. */
export const POSTING_SERVICE_TTL_MS = 30 * 60 * 1000;

export const SERVICE_PLATFORMS: readonly ServicePlatform[] = ["instagram", "facebook", "tiktok"];

export function isServicePlatform(v: unknown): v is ServicePlatform {
  return v === "instagram" || v === "facebook" || v === "tiktok";
}

/** Why a sign-in came back without connecting: a closed set the address may carry. */
export const POSTING_SERVICE_REASONS = [
  /** Start from the button on Connected platforms. */
  "start_here",
  "signed_out",
  "owner_only",
  /** The word typed wasn't the one asked for. */
  "word",
  "already_connected",
  /** The business's own Meta, Instagram or TikTok sign-in already posts there. */
  "own_sign_in",
  /** Expired, used already, or another browser's. */
  "start_again",
  /** Begun by another account or another person. */
  "foreign",
  /** Closed before it was finished. */
  "not_finished",
  /** Facebook showed no Page this person can use. */
  "no_pages",
  /** Part of what posting needs was refused, or more was given than asked. */
  "permissions",
  /** Signed in again, but to another account than the one that is connected. */
  "other_account",
  /** Nothing says whether it is the account of the business's own sign-in. */
  "cant_tell",
  /** A post is going out through the business's own sign-in at this moment. */
  "posting_now",
  /** ScaleX's sign-in there isn't open to this business. */
  "not_open",
  /** The platform or the service didn't connect the account. */
  "refused",
  /** The service's plan, bill or key: only ScaleX's team can put it right. */
  "team",
  /** The service can't be reached, or can't take sign-ins now. */
  "later",
  "internal",
] as const;
export type PostingServiceReason = (typeof POSTING_SERVICE_REASONS)[number];

export class PostingServiceLoginError extends ExecutionConnectionError {
  readonly reason: PostingServiceReason;
  constructor(reason: PostingServiceReason, status = 422) {
    super(`posting service sign-in: ${reason}`, status);
    this.name = "PostingServiceLoginError";
    this.reason = reason;
  }
}

function log(event: string, accountId: string | null, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ event, account_id: accountId, ...fields }));
}

function logFailure(event: string, accountId: string | null, error: unknown): void {
  console.error(JSON.stringify({ event, account_id: accountId, ...logSafeError(error) }));
}

/* ── addresses and the cookie ──────────────────────────────────────── */

export function postingServiceOrigin(env: PostingServiceEnv | null, requestOrigin: string): string {
  return (env?.app_url ?? appUrl() ?? requestOrigin).replace(/\/+$/, "");
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function postingServiceCookieOptions(
  origin: string,
  maxAgeSeconds = POSTING_SERVICE_TTL_MS / 1000,
) {
  const host = new URL(origin).hostname;
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: !(LOCAL_HOSTS.has(host) || host.endsWith(".localhost")),
    path: POSTING_SERVICE_PATH,
    maxAge: maxAgeSeconds,
  };
}

export type PostingServiceOutcome =
  | {
      kind: "connected";
      platform: ServicePlatform;
      connection: PublicExecutionConnection;
      /** Waiting drafts that now have a publish proposal. */
      proposed: number;
    }
  | { kind: "cancelled"; platform: ServicePlatform }
  | {
      kind: "failed";
      platform: ServicePlatform | null;
      reason: PostingServiceReason;
      /** After "Give more access": see FailedMore. Absent where nobody knows, or nothing was there. */
      kept?: boolean;
      /** The platform has to be asked what is left of this business's access. */
      look_again?: { account_id: string; platform: ServicePlatform };
    };

/** /connections with how it ended, as closed codes: ?posting=…&platform=…&reason=…&kept=… */
export function postingServiceReturnUrl(
  origin: string,
  outcome:
    | { kind: "connected" | "cancelled"; platform: ServicePlatform }
    | {
        kind: "failed";
        platform: ServicePlatform | null;
        reason: PostingServiceReason;
        kept?: boolean;
      },
): string {
  const url = new URL("/connections", origin);
  url.searchParams.set("posting", outcome.kind === "failed" ? "error" : outcome.kind);
  if (outcome.platform !== null) url.searchParams.set("platform", outcome.platform);
  if (outcome.kind === "failed") {
    url.searchParams.set("reason", outcome.reason);
    if (outcome.kept !== undefined) url.searchParams.set("kept", outcome.kept ? "yes" : "no");
  }
  return url.toString();
}

/* ── one press ─────────────────────────────────────────────────────── */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type AttemptRow = typeof connectAttempts.$inferSelect;

/** Who pressed, for which business, on which word. Signed into the state. */
interface Press {
  profile_id: string;
  user_id: string;
  word: string;
}

/** The sign-in's ids at the service, on the attempt's row. */
interface Target {
  connection_id: string;
  profile_id: string;
  portfolio: boolean;
  /** Every part this sign-in asked for (areasFor). Nothing beyond it is taken. */
  areas: ServiceArea[];
  /** "Give more access" on a working connection: the same account, or nothing changes. */
  more: boolean;
  /** The account a paused connection held, when this is a new sign-in for it. */
  replaces: string | null;
  /**
   * The business's own sign-ins this one takes the place of, by their
   * connections as they were at the press. Empty for any other sign-in.
   */
  instead_of: string[];
}

/** A press whose state came back: whose it was, and what it opened at the service. */
interface SpentPress {
  account_id: string;
  platform: ServicePlatform;
  target: Target | null;
}

const nonceHash = (nonce: string): string => createHash("sha256").update(nonce).digest("hex");

function mac(row: Pick<AttemptRow, "id" | "account_id" | "provider" | "nonce_hash">, body: string) {
  return createHmac("sha256", derivedKey("scalex-posting-service-state-v1"))
    .update(JSON.stringify([row.id, row.account_id, row.provider, row.nonce_hash, body]))
    .digest("base64url");
}

export function signPress(
  row: Pick<AttemptRow, "id" | "account_id" | "provider" | "nonce_hash">,
  press: Press,
): string {
  const body = Buffer.from(JSON.stringify(press)).toString("base64url");
  return `${row.id}.${body}.${mac(row, body)}`;
}

function readTarget(value: string | null): Target | null {
  if (value === null) return null;
  try {
    const t = JSON.parse(value) as Partial<Target>;
    return typeof t.connection_id === "string" && typeof t.profile_id === "string"
      ? {
          connection_id: t.connection_id,
          profile_id: t.profile_id,
          portfolio: t.portfolio === true,
          // A press from before this was kept asked for these two.
          areas: Array.isArray(t.areas)
            ? POSTING_SERVICE_AREAS.filter((a) => (t.areas as unknown[]).includes(a))
            : [...POSTING_SERVICE_NEEDED],
          more: t.more === true,
          replaces: typeof t.replaces === "string" ? t.replaces : null,
          instead_of: Array.isArray(t.instead_of)
            ? t.instead_of.filter((id): id is string => typeof id === "string")
            : [],
        }
      : null;
  } catch {
    return null;
  }
}

/**
 * Take the press a state names, once. It is spent on the first return even
 * when the account, the person or the browser is the wrong one: a state seen
 * by someone else is burnt, not given back.
 */
async function claimPress(args: {
  state: string | null;
  accountId: string | null;
  userId: string | null;
  nonce: string | null | undefined;
  now: Date;
  /** False when the person who came back may not give this permission. */
  mayGrant: boolean;
  /** The press is spent from here on, also when what follows refuses it. */
  spent: (press: SpentPress) => void;
}): Promise<{ platform: ServicePlatform; press: Press; target: Target }> {
  const [id, body, sig, ...rest] = (args.state ?? "").split(".");
  if (!id || !body || !sig || rest.length > 0 || !UUID.test(id)) {
    throw new PostingServiceLoginError("start_again", 400);
  }
  const taken = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(connectAttempts)
      .where(and(eq(connectAttempts.id, id), isNull(connectAttempts.used_at)))
      .for("update");
    if (!row || !secretMatches(sig, mac(row, body))) return null;
    await tx
      .update(connectAttempts)
      .set({ used_at: args.now.toISOString() })
      .where(eq(connectAttempts.id, row.id));
    return row;
  });
  if (taken === null) throw new PostingServiceLoginError("start_again", 400);
  const platform = SERVICE_PLATFORMS.find((p) => SERVICE_PROVIDER[p] === taken.provider);
  if (platform === undefined) throw new PostingServiceLoginError("start_again", 400);
  const target = readTarget(taken.target);
  args.spent({ account_id: taken.account_id, platform, target });
  if (args.accountId === null) throw new PostingServiceLoginError("signed_out", 401);
  const press = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Press;
  if (taken.account_id !== args.accountId || press.user_id !== args.userId) {
    throw new PostingServiceLoginError("foreign", 403);
  }
  if (!args.mayGrant) throw new PostingServiceLoginError("owner_only", 403);
  if (!args.nonce || !secretMatches(nonceHash(args.nonce), taken.nonce_hash)) {
    throw new PostingServiceLoginError("start_again", 400);
  }
  if (Date.parse(taken.expires_at) <= args.now.getTime()) {
    throw new PostingServiceLoginError("start_again", 400);
  }
  if (press.word !== phraseHash(CONSENT_WORD)) throw new PostingServiceLoginError("word");
  if (target === null) throw new PostingServiceLoginError("start_again", 400);
  return { platform, press, target };
}

/* ── the business's profile at the service ─────────────────────────── */

/** ScaleX's account id is the profile's own id there: found again, never made twice. */
export async function serviceProfileFor(
  accountId: string,
  client: PostingServiceClient = postingServiceClient,
): Promise<string> {
  const found = await client.profileFind(accountId);
  if (found) return found.id;
  try {
    return (await client.profileCreate({ external_id: accountId, name: `scalex-${accountId}` })).id;
  } catch (error) {
    // Made by another press in the same moment: that one is this business's too.
    if (!(error instanceof PostingServiceError) || !error.code?.startsWith("profile_")) throw error;
    const again = await client.profileFind(accountId);
    if (again) return again.id;
    throw error;
  }
}

/** Pure: a failure of the service, or of the sign-in, as a reason the screen has words for. */
export function reasonFor(error: unknown): PostingServiceReason {
  if (error instanceof PostingServiceLoginError) return error.reason;
  if (error instanceof SwitchRefused) return error.reason;
  if (error instanceof AccountHeldElsewhereError) return "refused";
  if (error instanceof PostingServiceError) {
    if (error.kind === "team") return "team";
    return error.kind === "refused" || error.kind === "not_found" ? "refused" : "later";
  }
  return "internal";
}

/**
 * The business's own Meta, Instagram or TikTok sign-in posts there: it always
 * comes first, until the owner changes over to this one (`instead`).
 */
export async function hasOwnSignIn(accountId: string, platform: ServicePlatform): Promise<boolean> {
  const { instagramLoginAssets, metaAssets, tiktokAssets } = await import("../content/publish");
  if (platform === "tiktok") return (await tiktokAssets(accountId).catch(() => null)) !== null;
  const meta = await metaAssets(accountId).catch(() => null);
  if (platform === "facebook") return meta !== null;
  if (meta !== null && meta.ig_user_id !== null) return true;
  return (await instagramLoginAssets(accountId).catch(() => null)) !== null;
}

function heldIds(row: ExecutionConnectionRow | null): PostingServiceCredential | null {
  if (row === null) return null;
  try {
    return parsePostingServiceCredential(executionSecret(row));
  } catch {
    return null;
  }
}

/**
 * Whether this business may sign in through the service: the key is set, and it
 * is one of the team's test stores or the service is open to everyone
 * (POSTING_SERVICE_OPEN_TO). One that is connected already keeps its card, so
 * it can always disconnect.
 */
export async function postingServiceOpenFor(accountId: string): Promise<boolean> {
  if (postingServiceEnv() === null) return false;
  return postingServiceOpenToEveryone() || (await accountHasTestStore(accountId));
}

/** What a connection has of the four parts: its own row, else what it was opened for. */
async function areasOf(row: ExecutionConnectionRow): Promise<Areas> {
  const kept = await socialAccountOf(row.id);
  if (kept) return storedAreas(kept.areas);
  const opened = heldIds(row)?.areas ?? [];
  return areasAfterSignIn({
    asked: opened,
    opened: opened.filter((a) => row.granted_scopes.some((s) => areaOfScope(s) === a)),
    refused: [],
  });
}

/** What areasFor needs to know of a business. */
async function askingBusiness(
  accountId: string,
  profileId: string | null,
): Promise<{ country: string | null; testStore: boolean }> {
  return {
    country: profileId === null ? null : await businessCountryIso(profileId),
    testStore: await accountHasTestStore(accountId),
  };
}

/** A sign-in was opened for this business, and when: what the daily look for leftovers goes by. */
const STARTED = "posting_service_started:";

/** Step 1, before any redirect. Returns the address to send the browser to and its cookie. */
export async function startPostingServiceLogin(
  args: Parameters<typeof openSignIn>[0],
): Promise<{ url: string; nonce: string }> {
  try {
    return await openSignIn(args);
  } catch (error) {
    if (error instanceof PostingServiceError && error.kind === "team") {
      await tellTeam(args.accountId, error, args.now);
    }
    throw error;
  }
}

async function openSignIn(args: {
  accountId: string;
  profileId: string;
  userId: string;
  platform: ServicePlatform;
  confirmation: unknown;
  /** The Page is in a business portfolio at Meta: ask to see those Pages too. */
  portfolio?: boolean;
  /** "Give more access": on a connection that works, for what it doesn't have yet. */
  more?: boolean;
  /** In place of the business's own sign-in, which ends once this one has succeeded. */
  instead?: boolean;
  origin: string;
  client?: PostingServiceClient;
  now?: Date;
}): Promise<{ url: string; nonce: string }> {
  const { accountId, platform } = args;
  const provider = SERVICE_PROVIDER[platform];
  const client = args.client ?? postingServiceClient;
  const now = args.now ?? new Date();
  if (!(await postingServiceOpenFor(accountId))) {
    log("posting_service_start", accountId, { platform, outcome: "closed" });
    throw new PostingServiceLoginError("not_open", 403);
  }
  if (typeof args.confirmation !== "string" || !consentWordMatches(args.confirmation)) {
    log("posting_service_start", accountId, { platform, outcome: "word" });
    throw new PostingServiceLoginError("word");
  }
  const live = await activeExecutionConnection(accountId, provider);
  const working = live !== null && live.status !== "paused";
  const own = args.instead === true ? await ownSignInsOf(accountId, platform) : [];
  if (args.instead === true) {
    // No own sign-in any more, or the Page's holds its Instagram account too: that one goes first.
    if (own.length === 0 || (platform === "facebook" && own.some((o) => o.with_instagram))) {
      throw new PostingServiceLoginError("start_here", 409);
    }
    const { ownPostGoingOut } = await import("../content/posting-service-publish");
    if (await ownPostGoingOut(accountId, platform, now)) {
      throw new PostingServiceLoginError("posting_now", 409);
    }
  }
  // One the service still holds beside it is added to, never signed out first.
  const more = (args.more === true || own.length > 0) && working;
  if (working && !more) throw new PostingServiceLoginError("already_connected", 409);
  // Nothing to add to: connect first.
  if (args.more === true && live === null) throw new PostingServiceLoginError("start_here", 409);
  const held = heldIds(live);
  const who = await askingBusiness(accountId, args.profileId);
  const widest = areasFor(platform, { ...who, more: true });
  const nothingLeft = async () =>
    live === null || moreAreas(platform, who, await areasOf(live)).length === 0;
  if (more && (held === null || (own.length === 0 && (await nothingLeft())))) {
    throw new PostingServiceLoginError("already_connected", 409);
  }
  // A connection that is signed in again is asked for what it had as well.
  const firstAsked = areasFor(platform, { ...who, more: more || own.length > 0 });
  const areas = POSTING_SERVICE_AREAS.filter(
    (a) => firstAsked.includes(a) || (held?.areas.includes(a) === true && widest.includes(a)),
  );
  if (own.length === 0 && (await hasOwnSignIn(accountId, platform)))
    throw new PostingServiceLoginError("own_sign_in", 409);

  const serviceProfile = await serviceProfileFor(accountId, client);
  const nonce = randomBytes(24).toString("base64url");
  // Only the last press counts.
  await db
    .delete(connectAttempts)
    .where(and(eq(connectAttempts.account_id, accountId), eq(connectAttempts.provider, provider)));
  const [row] = await db
    .insert(connectAttempts)
    .values({
      account_id: accountId,
      provider,
      nonce_hash: nonceHash(nonce),
      created_at: now.toISOString(),
      expires_at: new Date(now.getTime() + POSTING_SERVICE_TTL_MS).toISOString(),
    })
    .returning();
  if (!row) throw new PostingServiceLoginError("internal", 500);
  const state = signPress(row, {
    profile_id: args.profileId,
    user_id: args.userId,
    word: phraseHash(args.confirmation),
  });
  const back = new URL(POSTING_SERVICE_CALLBACK_PATH, args.origin);
  back.searchParams.set(STATE_PARAM, state);

  const portfolio =
    platform === "facebook" &&
    (args.portfolio === true || (more && held?.areas.includes(PORTFOLIO_AREA) === true));
  const replaces = held?.account_id ?? null;
  const begin = (reconnect: string | null) =>
    client.connectionStart({
      platform,
      profile_id: serviceProfile,
      redirect_url: back.toString(),
      areas,
      portfolio,
      reconnect_account_id: reconnect,
    });
  let connection: ServiceConnection;
  try {
    // Before the window opens: whatever becomes of it, the daily job looks.
    await setMark(`${STARTED}${accountId}`, now);
    try {
      connection = await begin(replaces);
    } catch (error) {
      // The account it was is gone there: a new one is signed in instead.
      // Never for more access: that is for this account or for none.
      if (more || replaces === null || !(error instanceof PostingServiceError)) throw error;
      if (error.kind !== "not_found" && error.kind !== "refused") throw error;
      connection = await begin(null);
    }
    const target: Target = {
      connection_id: connection.id,
      profile_id: serviceProfile,
      portfolio,
      areas,
      more,
      replaces,
      instead_of: own.map((o) => o.connection_id),
    };
    await db
      .update(connectAttempts)
      .set({ target: JSON.stringify(target) })
      .where(eq(connectAttempts.id, row.id));
  } catch (error) {
    await db.delete(connectAttempts).where(eq(connectAttempts.id, row.id));
    throw error;
  }
  // It can connect at once, with no window, when the account is still signed in there.
  const url =
    connection.sign_in_url ?? (connection.status === "connected" ? back.toString() : null);
  if (url === null) {
    await db.delete(connectAttempts).where(eq(connectAttempts.id, row.id));
    throw new PostingServiceLoginError("later", 502);
  }
  log("posting_service_start", accountId, {
    platform,
    outcome: "redirected",
    areas,
    more,
    instead: own.length > 0,
  });
  return { url, nonce };
}

/* ── the return ────────────────────────────────────────────────────── */

/**
 * Pure: opened for what this sign-in asked and nothing beyond it (the
 * portfolio's Pages only when asked). Posting and figures have to be there;
 * comments and messages may be missing.
 */
export function areasMatch(
  areas: readonly string[] | null,
  asked: readonly ServiceArea[],
  portfolio: boolean,
): boolean {
  // Null = the service asked Meta for everything it can: more than was agreed.
  if (areas === null) return false;
  const allowed: readonly string[] = [...asked, ...(portfolio ? [PORTFOLIO_AREA] : [])];
  return (
    POSTING_SERVICE_NEEDED.every((a) => areas.includes(a)) &&
    areas.every((a) => allowed.includes(a))
  );
}

const refusedParts = (missing: string | null): string[] =>
  (missing ?? "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((w) => w !== "");

/** Pure: the service's list of what was refused names something posting needs. Comments, messages and ads aren't. */
export function neededRefused(missing: string | null): boolean {
  const refused = refusedParts(missing);
  return POSTING_SERVICE_NEEDED.some((a) => refused.includes(a));
}

/** The lines the owner read: only those of the parts this sign-in asked for. */
export function consentLines(platform: ServicePlatform, asked: readonly ServiceArea[]): string[] {
  return linesForAreas(platform, asked).map((l) => l.why);
}

function consentHash(p: {
  account_id: string;
  connection_id: string;
  provider: string;
  cred: PostingServiceCredential;
  asked: readonly ServiceArea[];
  granted_scopes: readonly string[];
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        kind: "consent",
        account_id: p.account_id,
        connection_id: p.connection_id,
        provider: p.provider,
        granted_scopes: [...p.granted_scopes].sort(),
        consent_lines: consentLines(p.cred.platform, p.asked),
        typed_confirmation: CONSENT_WORD,
        service: p.cred.service,
        service_account_id: p.cred.account_id,
        platform_user_id: p.cred.platform_user_id,
        areas: [...p.cred.areas].sort(),
      }),
    )
    .digest("hex");
}

/** What is known of a sign-in at the service once it didn't end well here. */
interface SignInSeen {
  /** The accounts it ended on there; empty when it connected none, null when nobody said. */
  ended: readonly string[] | null;
  /** All that posting needs was given: whatever failed after that took nothing away. */
  whole: boolean;
  /** The business's own sign-in it was to take the place of still posts. */
  own?: boolean;
}

/**
 * Pure: "Give more access" that didn't work. Signing in again renews the
 * account's access at the service at once, also where ScaleX then refuses the
 * answer. So what there was surely works on (`kept`) only when that sign-in
 * connected nothing, or another account, or had all that posting needs.
 * Otherwise the platform is asked what is left.
 */
function failedMore(
  press: SpentPress | null,
  seen: SignInSeen,
  accountId: string | null,
): Pick<Extract<PostingServiceOutcome, { kind: "failed" }>, "kept" | "look_again"> {
  const replaces = press?.target?.more === true ? press.target.replaces : null;
  // The business's own sign-in ends with the new one's success only: it still posts.
  if (press !== null && (press.target?.instead_of.length ?? 0) > 0) {
    const less = replaces !== null && !seen.whole && seen.ended?.includes(replaces) === true;
    return {
      ...(press.account_id === accountId && seen.own ? { kept: true } : {}),
      ...(less ? { look_again: { account_id: press.account_id, platform: press.platform } } : {}),
    };
  }
  if (press === null || replaces === null || (seen.ended === null && !seen.whole)) return {};
  const kept = seen.whole || seen.ended?.includes(replaces) !== true;
  return {
    // Said to the business it is about, and to no other.
    ...(press.account_id === accountId ? { kept } : {}),
    ...(kept ? {} : { look_again: { account_id: press.account_id, platform: press.platform } }),
  };
}

export async function completePostingServiceLogin(args: {
  accountId: string | null;
  userId: string | null;
  query: {
    state: string | null;
    error: string | null;
    missing_permissions: string | null;
    /** The platform's own word beside a refusal. It only picks the sentence. */
    platform_error?: string | null;
  };
  nonceCookie: string | null | undefined;
  /** False = this person may not give the permission: the press is spent and connects nothing. */
  mayGrant?: boolean;
  client?: PostingServiceClient;
  /** Asks the platform, with the business's own sign-in, what its account is called. */
  ask?: Ask;
  now?: Date;
}): Promise<PostingServiceOutcome> {
  const client = args.client ?? postingServiceClient;
  const now = args.now ?? new Date();
  let platform: ServicePlatform | null = null;
  const press = { spent: null as SpentPress | null };
  const seen: SignInSeen = { ended: null, whole: false };
  const done = (outcome: PostingServiceOutcome): PostingServiceOutcome => {
    log("posting_service_callback", args.accountId, {
      platform: outcome.platform,
      outcome: outcome.kind,
      ...(outcome.kind === "failed" ? { reason: outcome.reason, kept: outcome.kept } : {}),
    });
    return outcome;
  };
  try {
    const claimed = await claimPress({
      state: args.query.state,
      accountId: args.accountId,
      userId: args.userId,
      nonce: args.nonceCookie,
      now,
      mayGrant: args.mayGrant !== false,
      spent: (p) => {
        press.spent = p;
      },
    });
    platform = claimed.platform;
    const accountId = args.accountId as string;
    // The address may say it was cancelled; only the service says it was connected.
    const read = await client.connectionRead(claimed.target.connection_id);
    seen.ended = read.status === "connected" ? read.account_ids : [];
    if (read.status !== "connected") {
      const code = read.error_code ?? args.query.error;
      // TikTok turned the sign-in down without saying why: nobody cancelled, so "try again".
      if (
        platform === "tiktok" &&
        code === "oauth_denied" &&
        args.query.platform_error === "server_error"
      ) {
        throw new PostingServiceLoginError("later", 502);
      }
      if (code === "oauth_denied") return done({ kind: "cancelled", platform });
      // Something on TikTok's list was left unticked.
      if (code === "missing_tiktok_permissions") throw new PostingServiceLoginError("permissions");
      if (code === "no_facebook_pages") throw new PostingServiceLoginError("no_pages");
      if (code === "payment_required" || code === "usage_limit_reached") {
        await tellTeam(accountId, { status: 402, code, request: "connection_read" }, now);
        throw new PostingServiceLoginError("team");
      }
      // Its words for a sign-in that ended on another account than the one asked for.
      if (code === "reconnect_account_mismatch" || code === "account_mismatch") {
        throw new PostingServiceLoginError("other_account");
      }
      if (read.status === "expired") throw new PostingServiceLoginError("start_again");
      if (read.status === "failed") throw new PostingServiceLoginError("refused");
      throw new PostingServiceLoginError("not_finished");
    }
    const { connection, proposed } = await consentToPostingService({
      accountId,
      profileId: claimed.press.profile_id,
      userId: args.userId,
      platform,
      target: claimed.target,
      read,
      missing: args.query.missing_permissions,
      whole: () => {
        seen.whole = true;
      },
      client,
      ...(args.ask ? { ask: args.ask } : {}),
      now,
    });
    await teamTroubleOver().catch((error: unknown) =>
      logFailure("posting_service_team_mark_failed", accountId, error),
    );
    return done({ kind: "connected", platform, connection, proposed });
  } catch (error) {
    const reason = reasonFor(error);
    if (error instanceof PostingServiceError && error.kind === "team") {
      await tellTeam(args.accountId, error, now);
    }
    // Refused here, but it may be signed in there. The daily job is behind this one.
    if (press.spent !== null && reason !== "later" && reason !== "team") {
      seen.ended = (await removeSignedIn(press.spent, client)) ?? seen.ended;
    }
    if (press.spent !== null && press.spent.target?.instead_of.length) {
      seen.own = await hasOwnSignIn(press.spent.account_id, press.spent.platform);
    }
    if (reason === "internal" || reason === "later") {
      logFailure("posting_service_callback_failed", args.accountId, error);
    }
    return done({
      kind: "failed",
      platform,
      reason,
      ...failedMore(press.spent, seen, args.accountId),
    });
  }
}

async function consentToPostingService(args: {
  accountId: string;
  profileId: string;
  userId: string | null;
  platform: ServicePlatform;
  target: Target;
  read: ServiceConnection;
  /** The service's own list of what the platform said no to. */
  missing: string | null;
  /** Called once all that posting needs was found given. */
  whole: () => void;
  client: PostingServiceClient;
  ask?: Ask;
  now: Date;
}): Promise<{ connection: PublicExecutionConnection; proposed: number }> {
  const { accountId, platform, target, client } = args;
  const provider = SERVICE_PROVIDER[platform];
  const [profile] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(
      and(eq(businessProfiles.id, args.profileId), eq(businessProfiles.account_id, accountId)),
    );
  if (!profile) throw new PostingServiceLoginError("foreign", 403);

  // In this business's own profile, and the one this sign-in ended with.
  const accounts = (await client.accounts(target.profile_id, platform)).filter(
    (a) => a.profile_id === target.profile_id && args.read.account_ids.includes(a.id),
  );
  // Refused after the platform said yes: completePostingServiceLogin takes it off the service again.
  const account = accounts[0];
  if (!account || accounts.length !== 1 || args.read.account_ids.length !== 1) {
    throw new PostingServiceLoginError("refused");
  }
  // More access is for the account that is connected: signed in to another, nothing changes.
  if (target.more && account.id !== target.replaces) {
    throw new PostingServiceLoginError("other_account");
  }
  const own = target.instead_of.length > 0 ? await ownSignInsOf(accountId, platform) : [];
  if (target.instead_of.length > 0) {
    // Ended, or signed in anew, since the press: there is nothing left to take the place of.
    const now_there = own.map((o) => o.connection_id).sort();
    if (now_there.join() !== [...target.instead_of].sort().join()) {
      throw new PostingServiceLoginError("start_again");
    }
    for (const one of own) {
      const is = await isSameAccount(accountId, platform, one, account, args.ask);
      if (is !== "same") {
        throw new PostingServiceLoginError(is === "other" ? "other_account" : "cant_tell");
      }
    }
  }
  if (neededRefused(args.missing) || !areasMatch(account.areas, target.areas, target.portfolio)) {
    throw new PostingServiceLoginError("permissions");
  }
  if (accountTrouble(account) !== null) throw new PostingServiceLoginError("refused");
  args.whole();
  const before = await activeExecutionConnection(accountId, provider);
  const known = heldIds(before);
  const page =
    platform !== "facebook"
      ? undefined
      : (own[0]?.id ?? (known?.account_id === account.id ? known.meta_page_id : undefined));
  const cred: PostingServiceCredential = {
    ...credentialOf(account, platform, target.profile_id),
    ...(page === undefined ? {} : { meta_page_id: page }),
  };
  // The lines of what was asked, opened and not refused on the platform's own
  // screen: the account's own list says only what was asked of it.
  const refused = refusedParts(args.missing);
  const granted_scopes = scopesForAreas(
    platform,
    target.areas.filter((a) => cred.areas.includes(a) && !refused.includes(a)),
  );
  // In the connection's own transaction: no consent on record means no access,
  // and whatever worked before this sign-in works on.
  const stored = async (tx: DbTx, row: ExecutionConnectionRow): Promise<void> => {
    await saveSocialAccount(tx, {
      connectionId: row.id,
      accountId,
      profileId: profile.id,
      cred,
      asked: target.areas,
      refused,
      now: args.now,
    });
    await tx.insert(decisionLog).values({
      profile_id: profile.id,
      actor: "owner",
      kind: "consent",
      ref_id: row.id,
      payload_hash: consentHash({
        account_id: accountId,
        connection_id: row.id,
        provider,
        cred,
        asked: target.areas,
        granted_scopes,
      }),
      user_id: args.userId,
    });
    if (own.length === 0) return;
    const { moved, asked } = await endOwnSignIn(tx, {
      accountId,
      profileId: profile.id,
      userId: args.userId,
      platform,
      own: target.instead_of,
      connectionId: row.id,
      target: serviceTargetId(cred),
      now: args.now,
    });
    log("own_sign_in_replaced", accountId, {
      platform,
      providers: own.map((o) => o.provider),
      connection_id: row.id,
      posts_moved: moved.length,
      posts_asked_again: [...asked.values()].reduce((sum, n) => sum + n, 0),
    });
  };
  if (target.more) {
    // Disconnected in the meantime: there is nothing to add to.
    if (before === null) throw new PostingServiceLoginError("start_again");
    if (before.status === "connected") {
      const connection = await widenForExecution({
        accountId,
        provider,
        connectionId: before.id,
        secret: JSON.stringify(cred),
        granted_scopes,
        sameAccount: (secret) => parsePostingServiceCredential(secret).account_id === account.id,
        stored,
      });
      log("execution_consent", accountId, { provider, connection_id: connection.id, more: true });
      return { connection, proposed: own.length === 0 ? 0 : await offerAgain(accountId, provider) };
    }
  }
  const connection = await connectForExecution({
    accountId,
    provider,
    secret: JSON.stringify(cred),
    verify: async () => ({ granted_scopes }),
    stored,
  });
  log("execution_consent", accountId, { provider, connection_id: connection.id });
  if (target.replaces !== null && target.replaces !== account.id) {
    // On the retired row, so the daily job asks until the service confirms it.
    if (before !== null) await noteRemoval(before.id, target.replaces);
    await removeUnheld(accountId, [target.replaces], client);
  }
  try {
    // Another Page or account than before: what was approved for the old one is asked again.
    const { putBackForApproval } = await import("../content/posting-service-publish");
    await putBackForApproval({ accountId, platform, keep: serviceTargetId(cred) });
  } catch (error) {
    logFailure("posting_service_put_back_failed", accountId, error);
  }
  try {
    await resumeAfterReconnect({ accountId, provider, announce: true });
  } catch (error) {
    logFailure("consent_resume_failed", accountId, error);
  }
  return {
    connection,
    proposed:
      own.length === 0
        ? await proposeWaiting(profile.id, accountId, provider)
        : await offerAgain(accountId, provider),
  };
}

/** Changing over touched the drafts of every business of the account, so each is looked at. */
async function offerAgain(accountId: string, provider: PostingServiceProviderId): Promise<number> {
  const profiles = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId));
  let proposed = 0;
  for (const { id } of profiles) proposed += await proposeWaiting(id, accountId, provider);
  return proposed;
}

function credentialOf(
  a: ServiceAccount,
  platform: ServicePlatform,
  serviceProfile: string,
): PostingServiceCredential {
  return {
    v: 1,
    service: "zernio",
    platform,
    profile_id: serviceProfile,
    account_id: a.id,
    platform_user_id: a.platform_user_id,
    username: a.username,
    display_name: a.display_name,
    profile_url: a.profile_url,
    areas: a.areas ?? [],
  };
}

/* ── taking an account off the service ─────────────────────────────── */

/**
 * The accounts at the service that this business's connections hold, one that
 * waits for a new sign-in included. Null when a stored one can't be read:
 * then nobody can say what is in use, and nothing is removed.
 */
async function heldAccountIds(accountId: string): Promise<Set<string> | null> {
  const out = new Set<string>();
  for (const platform of SERVICE_PLATFORMS) {
    const row = await activeExecutionConnection(accountId, SERVICE_PROVIDER[platform]);
    if (row === null) continue;
    const held = heldIds(row);
    if (held === null) return null;
    out.add(held.account_id);
  }
  return out;
}

async function removeUnheld(
  accountId: string,
  ids: readonly string[],
  client: PostingServiceClient,
): Promise<void> {
  const held = await heldAccountIds(accountId);
  if (held === null) return;
  for (const id of ids) {
    if (held.has(id)) continue;
    try {
      // Another business's connection stands on it: not this one's to take off.
      const [other] = await db
        .select({ id: socialAccounts.id })
        .from(socialAccounts)
        .where(
          and(eq(socialAccounts.service_account_id, id), ne(socialAccounts.account_id, accountId)),
        );
      if (other) continue;
      // A key of its own each time: the same key again only answers with the earlier job.
      await client.accountRemove(id, `remove-${id}-${Date.now().toString(36)}`);
    } catch (error) {
      logFailure("posting_service_remove_failed", accountId, error);
    }
  }
}

/**
 * A return that connected nothing: what it signed in at the service, in this
 * business's own profile, is taken off it again. Never throws; what is missed
 * here the daily job removes (removeLeftovers). Answers the accounts that
 * sign-in ended on, one that stays in use included; null when nobody said.
 */
async function removeSignedIn(
  press: SpentPress,
  client: PostingServiceClient,
): Promise<readonly string[] | null> {
  const { account_id, platform, target } = press;
  if (target === null) return null;
  let ended: readonly string[] | null = null;
  try {
    const read = await client.connectionRead(target.connection_id);
    ended = read.status === "connected" ? read.account_ids : [];
    if (ended.length === 0) return ended;
    const mine = (await client.accounts(target.profile_id, platform)).filter(
      (a) => a.profile_id === target.profile_id && read.account_ids.includes(a.id),
    );
    await removeUnheld(
      account_id,
      mine.map((a) => a.id),
      client,
    );
  } catch (error) {
    logFailure("posting_service_remove_failed", account_id, error);
  }
  return ended;
}

/** On the disconnected row's cursor until the service says the account is gone. */
const REMOVE = "remove:";
const REMOVE_POLLS = 4;

async function noteRemoval(connectionId: string, serviceAccountId: string): Promise<void> {
  await db
    .update(connections)
    .set({ cursor: `${REMOVE}${serviceAccountId}` })
    .where(eq(connections.id, connectionId));
}

/** Ask the service to remove an account; true once it says it is gone. */
async function removeAtService(
  serviceAccountId: string,
  key: string,
  client: PostingServiceClient,
  sleep: (ms: number) => Promise<void>,
): Promise<boolean> {
  let job = await client.accountRemove(serviceAccountId, key);
  if (job === null) return true;
  for (let read = 1; read <= REMOVE_POLLS; read += 1) {
    if (job.status === "succeeded" || job.status === "failed") break;
    await sleep(1000 * read);
    job = await client.jobRead(job.id);
  }
  return job.status === "succeeded" && job.purged !== false;
}

/**
 * Disconnect: posting ends here at once, whatever the service answers. Then
 * the account is removed there; `removed` says whether that is confirmed, and
 * the daily job asks again until it is. Posts already up stay up.
 */
export async function disconnectPostingService(args: {
  accountId: string;
  connectionId: string;
  client?: PostingServiceClient;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{
  platform: ServicePlatform;
  connection: PublicExecutionConnection;
  removed: boolean;
  /** Posts approved for this sign-in that now wait to be approved again. */
  asked_again: number;
}> {
  const client = args.client ?? postingServiceClient;
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (const platform of SERVICE_PLATFORMS) {
    const row = await activeExecutionConnection(args.accountId, SERVICE_PROVIDER[platform]);
    if (!row || row.id !== args.connectionId) continue;
    const held = heldIds(row);
    // Written first: disconnecting wipes the ids, and what follows is network
    // calls. A run cut off there still leaves the daily job what to remove.
    if (held !== null) await noteRemoval(row.id, held.account_id);
    const connection = await disconnectExecution(args.accountId, row.id);
    // From here on nothing that comes in for that account is this business's.
    await dropSocialAccount(row.id);
    // A post still waiting there would go out on a consent that has ended.
    try {
      const { takeBackOnDisconnect } = await import("../content/posting-service-publish");
      const { createPostingServiceProvider } = await import("./providers/posting-service");
      await takeBackOnDisconnect(
        args.accountId,
        SERVICE_PROVIDER[platform],
        createPostingServiceProvider(platform, { client, sleep }),
      );
    } catch (error) {
      logFailure("posting_service_take_back_failed", args.accountId, error);
    }
    // The business posts through its own sign-in now: what waited for this one is asked again.
    let askedAgain = 0;
    try {
      if (await hasOwnSignIn(args.accountId, platform)) {
        const { askAgain } = await import("../content/posting-service-publish");
        askedAgain = await askAgain(args.accountId, platform);
      }
    } catch (error) {
      logFailure("posting_service_put_back_failed", args.accountId, error);
    }
    let removed = held === null;
    if (held !== null) {
      try {
        removed = await removeAtService(held.account_id, `remove-${row.id}`, client, sleep);
      } catch (error) {
        logFailure("posting_service_remove_failed", args.accountId, error);
      }
      if (removed) {
        await db.update(connections).set({ cursor: null }).where(eq(connections.id, row.id));
      }
    }
    log("execution_disconnected", args.accountId, {
      provider: row.provider,
      connection_id: row.id,
      removed_at_service: removed,
    });
    return { platform, connection, removed, asked_again: askedAgain };
  }
  throw new ExecutionConnectionError("connection not found", 404);
}

/** The daily job: ask again for every account whose removal the service hasn't confirmed. */
export async function finishServiceRemovals(
  opts: {
    client?: PostingServiceClient;
    sleep?: (ms: number) => Promise<void>;
    accountIds?: readonly string[];
    now?: Date;
  } = {},
): Promise<{ asked: number; removed: number }> {
  const client = opts.client ?? postingServiceClient;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const day = (opts.now ?? new Date()).toISOString().slice(0, 10);
  const conditions = [
    inArray(connections.provider, Object.values(SERVICE_PROVIDER)),
    eq(connections.purpose, "execute"),
    eq(connections.status, "disconnected"),
    like(connections.cursor, `${REMOVE}%`),
  ];
  if (opts.accountIds) conditions.push(inArray(connections.account_id, [...opts.accountIds]));
  const rows = await db
    .select({ id: connections.id, account_id: connections.account_id, cursor: connections.cursor })
    .from(connections)
    .where(and(...conditions));
  let removed = 0;
  for (const row of rows) {
    const id = (row.cursor ?? "").slice(REMOVE.length);
    try {
      // Signed in again since: the account is in use, and its removal is off.
      const held = await heldAccountIds(row.account_id);
      if (held === null) continue;
      const inUse = held.has(id);
      if (!inUse && !(await removeAtService(id, `remove-${row.id}-${day}`, client, sleep))) {
        continue;
      }
      if (!inUse) removed += 1;
      await db.update(connections).set({ cursor: null }).where(eq(connections.id, row.id));
    } catch (error) {
      logFailure("posting_service_remove_failed", row.account_id, error);
    }
  }
  return { asked: rows.length, removed };
}

/** The service keeps its sign-in window open this long, so a sign-in can end this late. */
export const SIGN_IN_OPEN_MS = 3 * 3_600_000;

/**
 * The daily job: accounts left at the service by a sign-in that connected
 * nothing here. It looks only in the profile of a business that started a
 * sign-in, never at every profile under the key, and not while one it started
 * can still end. An account held by a connection, also one that waits for a
 * new sign-in, stays. Once a business is clean it isn't looked at again until
 * its next sign-in.
 */
export async function removeLeftovers(
  opts: {
    client?: PostingServiceClient;
    sleep?: (ms: number) => Promise<void>;
    accountIds?: readonly string[];
    now?: Date;
  } = {},
): Promise<{ looked: number; removed: number }> {
  const client = opts.client ?? postingServiceClient;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? new Date();
  const day = now.toISOString().slice(0, 10);
  const started = (await marksUnder(STARTED))
    .map((m) => ({ ...m, account_id: m.name.slice(STARTED.length) }))
    .filter((m) => now.getTime() - m.at.getTime() > SIGN_IN_OPEN_MS)
    .filter((m) => opts.accountIds === undefined || opts.accountIds.includes(m.account_id));
  let removed = 0;
  for (const { name, at, account_id } of started) {
    try {
      const held = await heldAccountIds(account_id);
      if (held === null) continue;
      const profile = await client.profileFind(account_id);
      let clean = true;
      for (const platform of profile === null ? [] : SERVICE_PLATFORMS) {
        for (const a of await client.accounts(profile!.id, platform)) {
          if (a.profile_id !== profile!.id || held.has(a.id)) continue;
          // A sign-in begun, or ended, since this run read its list: its account isn't left over.
          const mark = (await marksUnder(name)).find((m) => m.name === name);
          const now_held = await heldAccountIds(account_id);
          if (mark?.at.getTime() !== at.getTime() || now_held === null || now_held.has(a.id)) {
            clean = false;
            continue;
          }
          if (await removeAtService(a.id, `remove-${a.id}-${day}`, client, sleep)) removed += 1;
          else clean = false;
        }
      }
      if (clean) await clearMark(name, at);
    } catch (error) {
      logFailure("posting_service_leftovers_failed", account_id, error);
    }
  }
  return { looked: started.length, removed };
}

/* ── what the screens read ─────────────────────────────────────────── */

const CARD_NAME = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" } as const;

/** One platform's card. Codes and data only: the screen has the words. */
export interface PostingCard {
  platform: ServicePlatform;
  /** The platform's own name, the same in every language. */
  name: "Instagram" | "Facebook" | "TikTok";
  /**
   * not_connected   nothing posts there yet
   * connected       posts can go out, by `route`
   * sign_in_again   the platform asked for a new sign-in; approved posts wait
   * not_working     signed in, but the service can't be used on this server: nothing
   *                 goes out and nobody can sign in, only disconnect
   */
  state: "not_connected" | "connected" | "sign_in_again" | "not_working";
  /**
   * The connection a post takes. "own" is the business's own Meta, Instagram
   * or TikTok sign-in, which always comes first; "service" is this one. Null = neither.
   */
  route: "own" | "service" | null;
  /** Whose account it is, as far as ScaleX was told. Null when nothing is connected. */
  as: { name: string | null; handle: string | null; url: string | null } | null;
  /** This route's connection, for disconnecting it. Null when it has none. */
  connection_id: string | null;
  connected_at: string | null;
  /** When its posts' figures were last read, and whether the newest read failed. */
  last_read?: string | null;
  last_read_failed?: boolean;
  /**
   * TASKS-TEDI 189: what the business gave of posting, figures, comments and
   * messages. Null when nothing is connected through the service.
   */
  areas?: Areas | null;
  /** When the platform's own answer to that was last read; null until then, when `areas` is only what was asked and not refused. */
  areas_read_at?: string | null;
  /** When the account itself was last read: its own posts, followers and figures. */
  last_read_at?: string | null;
  /**
   * "Give more access": what a new sign-in could add, and the lines it asks
   * for. Null when there is nothing to add or none can be made now. The form
   * posts `more` beside the platform and the word.
   */
  more?: { areas: ServiceArea[]; consent: { scope: string; why: string }[] } | null;
  /**
   * TASKS-TEDI 191, only beside the business's own sign-in: what signing in
   * through the service would add to it, and the lines that sign-in asks for.
   * The form posts `instead` beside the platform and the word. Null when it
   * adds nothing, or can't be made now. `first`: the same own sign-in posts to
   * that platform too, and it has to change over before this one.
   */
  instead?: {
    areas: ServiceArea[];
    consent: { scope: string; why: string }[];
    /** What the own one does now: it posts, or also reads how its posts do. */
    now: "posts" | "results";
    first: "instagram" | null;
  } | null;
  /**
   * TASKS-TEDI 191: every part ScaleX can ask this business for there today, the
   * measure of "Highest access given". Empty while nobody can sign in here.
   */
  can_ask?: ServiceArea[];
  /** How far it is read and how answers go out; null when nothing is connected through the service. */
  reading?: AccountReading | null;
  /** Why it asks for a new sign-in, in English, or null. */
  trouble: string | null;
  /** What to do next. "none" also when the business's own sign-in posts there. */
  next: "sign_in" | "sign_in_again" | "none";
  /** Whether ScaleX can ask for a post made this way to be taken down. */
  can_take_down: boolean;
  /** Beside the business's own sign-in: what disconnecting this one would end. */
  leftover?: {
    waiting: number;
    can_come_down: number;
    /** What people write there that is still read through it; null when none is. */
    reads: "comments" | "messages" | "both" | null;
  } | null;
  /** Why posts approved for it aren't sent today, in the reader's words; null when they go out. */
  held?: string | null;
  /**
   * The permission, line by line, from the consent registry: what a sign-in
   * asks for now, or what was given to the connection that works.
   */
  consent: { scope: string; why: string }[];
}

export interface PostingServiceView {
  cards: PostingCard[];
  /** The word to type, in English; consentWord(locale) has it in the reader's language. */
  confirm_word: string;
}

/**
 * What is connected, as whom, by which route, and what to do next. Null for a
 * business that has nothing connected there while the service isn't open to it,
 * or its key isn't set. A connection that is held always has its card, so it
 * can always be disconnected.
 */
export async function postingServiceView(
  accountId: string,
  /** The business on screen and its reader's language: without them no card says what holds its posts. */
  reader: { profileId: string; locale: AppLocale } | null = null,
): Promise<PostingServiceView | null> {
  // Without the key, or closed to this business, nobody can sign in here.
  const usable = postingServiceEnv() !== null && (await postingServiceOpenFor(accountId));
  if (!usable) {
    const held = await Promise.all(
      SERVICE_PLATFORMS.map((p) => activeExecutionConnection(accountId, SERVICE_PROVIDER[p])),
    );
    if (held.every((row) => row === null)) return null;
  }
  const cards: PostingCard[] = [];
  const who = await askingBusiness(accountId, reader?.profileId ?? null);
  for (const platform of SERVICE_PLATFORMS) {
    const provider = SERVICE_PROVIDER[platform];
    const row = await activeExecutionConnection(accountId, provider);
    // Nothing new is offered then: only what is held has a card, to disconnect it.
    if (!usable && row === null) continue;
    const own = await hasOwnSignIn(accountId, platform);
    const held = heldIds(row);
    const paused = row !== null && row.status !== "connected";
    const state = own
      ? "connected"
      : row === null
        ? "not_connected"
        : postingServiceEnv() === null || (paused && !usable)
          ? "not_working"
          : paused
            ? "sign_in_again"
            : "connected";
    const kept = row === null ? null : await socialAccountOf(row.id);
    const areas = row === null ? null : await areasOf(row);
    const working = state === "connected" && !own && areas !== null;
    const gain = working && usable ? moreAreas(platform, who, areas) : [];
    const asked = [
      ...areasFor(platform, { ...who, more: false }),
      // Signed in again, it is asked for what it had as well.
      ...areasFor(platform, { ...who, more: true }).filter((a) => held?.areas.includes(a)),
    ];
    const moreAsked = areasFor(platform, { ...who, more: true });
    const extra = moreAsked.filter((a) => a === "comments" || a === "messaging");
    const mine =
      own && usable && extra.length > 0
        ? await ownSignInsOf(accountId, platform).catch(() => [])
        : [];
    // Through another account at the service: that one is disconnected first.
    const clear =
      held === null || mine.every((o) => sameAccount(platform, o, asAccount(held)) === "same");
    cards.push({
      platform,
      name: CARD_NAME[platform],
      state,
      route: own ? "own" : state === "connected" ? "service" : null,
      as:
        held && !own
          ? { name: held.display_name, handle: held.username, url: held.profile_url }
          : own
            ? await ownName(accountId, platform)
            : null,
      connection_id: row?.id ?? null,
      connected_at: row?.created_at ?? null,
      ...(row === null ? NO_READBACK : await readOf(row.id)),
      areas,
      areas_read_at: kept?.areas_read_at ?? null,
      last_read_at: kept?.last_read_at ?? null,
      more: gain.length > 0 ? { areas: gain, consent: linesForAreas(platform, moreAsked) } : null,
      instead:
        mine.length > 0 && clear
          ? {
              areas: extra,
              consent: linesForAreas(platform, moreAsked),
              now: mine.every((o) => o.provider === "instagram_publish") ? "posts" : "results",
              first:
                platform === "facebook" && mine.some((o) => o.with_instagram) ? "instagram" : null,
            }
          : null,
      can_ask: usable ? moreAsked : [],
      reading: kept !== null && working ? await readingFor(kept) : null,
      // Where a new sign-in can't be made, none is asked for.
      trouble: state === "sign_in_again" && row !== null ? row.last_error : null,
      next:
        state === "sign_in_again"
          ? "sign_in_again"
          : state === "not_connected"
            ? "sign_in"
            : "none",
      can_take_down: EXECUTION_SCOPE_REGISTRY[provider].operations.every((o) => o.reversible),
      leftover:
        own && row !== null
          ? {
              ...(await leftoverPosts(accountId, platform)),
              // The hourly check goes by the connection, not by where posts go.
              reads:
                areas === null || paused || postingServiceEnv() === null
                  ? null
                  : writtenRead(areas),
            }
          : null,
      held:
        reader && state === "connected" && !own
          ? await heldWords(accountId, provider, reader)
          : null,
      consent: linesForAreas(
        platform,
        working ? POSTING_SERVICE_AREAS.filter((a) => areas[a] === "granted") : asked,
      ),
    });
  }
  return { cards, confirm_word: CONSENT_WORD };
}

const asAccount = (held: PostingServiceCredential) => ({
  platform_user_id: held.platform_user_id,
  username: held.username,
  profile_url: held.profile_url,
});

/** Pure: what of people's own words the given parts let ScaleX read. */
function writtenRead(areas: Areas): "comments" | "messages" | "both" | null {
  const comments = areas.comments === "granted";
  const messages = areas.messaging === "granted";
  return comments && messages ? "both" : comments ? "comments" : messages ? "messages" : null;
}

async function readingFor(kept: SocialAccountRow): Promise<AccountReading> {
  const { accountReading } = await import("../social/reading");
  return accountReading(kept);
}

const readOf = async (id: string) => (await lastReadbacks([id])).get(id) ?? NO_READBACK;
/** What holds this business's approved posts there today (TASKS-TEDI 182), or null. */
async function heldWords(
  accountId: string,
  provider: PostingServiceProviderId,
  reader: { profileId: string; locale: AppLocale },
): Promise<string | null> {
  const { postsHeld } = await import("./outlook");
  return postsHeld({ profileId: reader.profileId, accountId, capability: provider }, reader.locale);
}
async function leftoverPosts(
  accountId: string,
  platform: ServicePlatform,
): Promise<{ waiting: number; can_come_down: number }> {
  const { leftoverPostsOf } = await import("../content/posting-service-publish");
  return leftoverPostsOf(accountId, platform);
}

/** The own sign-in's name, where its credential holds one (Instagram's and TikTok's do). */
async function ownName(accountId: string, platform: ServicePlatform): Promise<PostingCard["as"]> {
  const nobody = { name: null, handle: null, url: null };
  if (platform === "tiktok") {
    const { TIKTOK_PROVIDER, parseTikTokCredential } = await import("./providers/tiktok");
    const row = await activeExecutionConnection(accountId, TIKTOK_PROVIDER);
    if (!row || row.status !== "connected") return nobody;
    try {
      const { nickname, username } = parseTikTokCredential(executionSecret(row));
      return { ...nobody, name: nickname, handle: username };
    } catch {
      return nobody;
    }
  }
  if (platform !== "instagram") return nobody;
  const { INSTAGRAM_PROVIDER, parseInstagramCredential } = await import("./providers/instagram");
  const row = await activeExecutionConnection(accountId, INSTAGRAM_PROVIDER);
  if (!row || row.status !== "connected") return nobody;
  try {
    return { ...nobody, handle: parseInstagramCredential(executionSecret(row)).username };
  } catch {
    return nobody;
  }
}
