// The posting service's one client — TASKS-TEDI 144 (specs/posting-service-v1.md).
//
// Zernio posts to Instagram, Facebook Pages and TikTok through its own apps,
// which it says already hold the platforms' permissions, so a business signs in
// on the platform's own screen and needs no developer account. ScaleX's engine stays in front of every call: this file
// only speaks to the service. It decides nothing about approvals.
//
// The fence: POSTING_SERVICE_REQUESTS is every request ScaleX makes to it.
// client.test.ts pins the list and scans the repository, so another request,
// or another file that names the service's address, fails the build. Not here
// on purpose: ads, reviews, billing, the webhook's settings, edits of a live
// post, the service's own retry call, and of a comment everything but hiding
// it and showing it again. Comments and messages are here since TASKS-TEDI
// 189 and 190: read, answered and erased, each answer only after a recorded
// yes, which lib/execution holds and this file does not. The calls that take
// something away (post_stop, post_take_down, comment_remove_own) are given
// only ids ScaleX stored from its own work; account_remove only an account
// this business connected here.
//
// ONE KEY SERVES EVERY BUSINESS. So each call about an account names it, a
// comment's id must start with it, and an answer about another account is
// thrown away as a failure: see `held` and `commentId`. A message is the one
// thing the service sends without being told the account, so messageSend takes
// only a conversation this client has just read under that account.
//
// The team's one key is read from the environment, sent in one header and
// never logged, returned or put in an error. Errors are decided on `code`,
// never on the service's own sentence, which isn't passed on.

import { isDisclosed } from "../content/disclosure";
import { postingServiceEnv } from "../env";

export const POSTING_SERVICE_ORIGIN = "https://api.zernio.com";
/** The page a person is sent to for the sign-in is on this host or a subdomain of these. */
export const SIGN_IN_HOSTS = ["zernio.com", "facebook.com", "instagram.com", "tiktok.com"] as const;
export const POSTING_SERVICE_TIMEOUT_MS = 20_000;
/** Tries of one repeatable request, the first included. */
export const POSTING_SERVICE_MAX_ATTEMPTS = 3;
/** The longest wait inside one request; a longer one goes back to the caller. */
export const POSTING_SERVICE_MAX_WAIT_MS = 15_000;

/** All ScaleX ever asks for. Which of them a sign-in asks: areasFor (lib/execution/posting-service-login). Never ads. */
export const POSTING_SERVICE_AREAS = ["posting", "analytics", "comments", "messaging"] as const;
/** Without these two there is no connection. The other two can be refused. */
export const POSTING_SERVICE_NEEDED = ["posting", "analytics"] as const;
export type ServiceArea = (typeof POSTING_SERVICE_AREAS)[number];
/** What the business really gave. "unknown" = the service didn't say, which is never read as given. */
export type AreaState = "granted" | "missing" | "not_requested" | "unknown";
/** Facebook only, and only when the owner's Page sits in a business portfolio: lists those Pages too. */
export const PORTFOLIO_AREA = "portfolio";

export type ServicePlatform = "instagram" | "facebook" | "tiktok";

/**
 * Every request ScaleX makes to the posting service. `keyed` = the service
 * requires an Idempotency-Key, so the same request sent again answers with
 * the first result. `repeatable` = it may be sent again after no answer.
 */
export const POSTING_SERVICE_REQUESTS = {
  profile_create: { method: "POST", path: "/v2/profiles", keyed: true, repeatable: true },
  profile_find: { method: "GET", path: "/v2/profiles", keyed: false, repeatable: true },
  connection_start: { method: "POST", path: "/v2/connections", keyed: false, repeatable: false },
  connection_read: {
    method: "GET",
    path: "/v2/connections/{connection_id}",
    keyed: false,
    repeatable: true,
  },
  accounts: { method: "GET", path: "/v2/accounts", keyed: false, repeatable: true },
  /** TikTok only: whose account it is, and what its owner turned off there. */
  publishing_limits: {
    method: "GET",
    path: "/v2/accounts/{account_id}/publishing-limits",
    keyed: false,
    repeatable: true,
  },
  post_create: { method: "POST", path: "/v2/posts", keyed: true, repeatable: true },
  post_read: { method: "GET", path: "/v2/posts/{post_id}", keyed: false, repeatable: true },
  post_find: { method: "GET", path: "/v2/posts", keyed: false, repeatable: true },
  post_stop: { method: "DELETE", path: "/v2/posts/{post_id}", keyed: false, repeatable: true },
  post_take_down: {
    method: "POST",
    path: "/v2/posts/{post_id}/platform-deletions",
    keyed: true,
    repeatable: true,
  },
  job_read: { method: "GET", path: "/v2/jobs/{job_id}", keyed: false, repeatable: true },
  post_figures: { method: "GET", path: "/v2/metrics/posts", keyed: false, repeatable: true },
  account_remove: {
    method: "DELETE",
    path: "/v2/accounts/{account_id}",
    keyed: true,
    repeatable: true,
  },
  /** What the service last knew of the account: its areas, and whether it is signed in. */
  account_health: {
    method: "GET",
    path: "/v2/accounts/{account_id}/health",
    keyed: false,
    repeatable: true,
  },
  /** The same, asked of the platform now. */
  account_check: {
    method: "POST",
    path: "/v2/accounts/{account_id}/health-checks",
    keyed: false,
    repeatable: true,
  },
  /** Fetch the account's newest posts now; answers a job. */
  external_sync: {
    method: "POST",
    path: "/v2/accounts/{account_id}/external-posts/syncs",
    keyed: true,
    repeatable: true,
  },
  account_figures: { method: "GET", path: "/v2/metrics/accounts", keyed: false, repeatable: true },
  account_insights: { method: "GET", path: "/v2/metrics/insights", keyed: false, repeatable: true },
  commented_posts: { method: "GET", path: "/v2/comments/posts", keyed: false, repeatable: true },
  post_comments: { method: "GET", path: "/v2/comments", keyed: false, repeatable: true },
  /** Never sent twice: after no answer it may be up already. */
  comment_reply: {
    method: "POST",
    path: "/v2/comments/{comment_id}/replies",
    keyed: true,
    repeatable: false,
  },
  /** `{hidden}` and nothing else. */
  comment_hide: {
    method: "PATCH",
    path: "/v2/comments/{comment_id}",
    keyed: false,
    repeatable: true,
  },
  /** Only an id that commentReply gave back. */
  comment_remove_own: {
    method: "DELETE",
    path: "/v2/comments/{comment_id}",
    keyed: false,
    repeatable: true,
  },
  conversations: { method: "GET", path: "/v2/conversations", keyed: false, repeatable: true },
  conversation_messages: {
    method: "GET",
    path: "/v2/conversations/{conversation_id}/messages",
    keyed: false,
    repeatable: true,
  },
  /** Never sent twice: the service itself can't say whether a lost one went. */
  message_send: { method: "POST", path: "/v2/messages", keyed: true, repeatable: false },
  /** The service's own copy, not the platform's. */
  conversation_erase: {
    method: "DELETE",
    path: "/v2/conversations/{conversation_id}",
    keyed: false,
    repeatable: true,
  },
  contact_erase: {
    method: "DELETE",
    path: "/v2/contacts/{contact_id}",
    keyed: false,
    repeatable: true,
  },
} as const satisfies Record<
  string,
  {
    method: "GET" | "POST" | "PATCH" | "DELETE";
    path: string;
    keyed: boolean;
    repeatable: boolean;
  }
>;

export type PostingServiceRequest = keyof typeof POSTING_SERVICE_REQUESTS;

/* ── transport ─────────────────────────────────────────────────────── */

export interface ServiceRequestInit {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  headers: Record<string, string>;
  body?: string;
}

export interface ServiceResponse {
  status: number;
  /** One response header, or null. Only `retry-after` is read. */
  header(name: string): string | null;
  text(): Promise<string>;
}

export type ServiceFetch = (url: string, init: ServiceRequestInit) => Promise<ServiceResponse>;

const defaultFetch: ServiceFetch = async (url, init) => {
  const response = await fetch(url, {
    method: init.method,
    headers: init.headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
    signal: AbortSignal.timeout(POSTING_SERVICE_TIMEOUT_MS),
    redirect: "error",
    cache: "no-store",
  });
  return {
    status: response.status,
    header: (name) => response.headers.get(name),
    text: () => response.text(),
  };
};

/* ── failures ──────────────────────────────────────────────────────── */

/**
 * What a refusal means for the caller:
 *   no_answer     nothing usable came back; the request may have been done
 *   unavailable   the service is down or failed inside
 *   rate_limited  asked to wait
 *   team          the team's key, plan or bill: no customer can put it right
 *   reconnect     this account has to be signed in again
 *   read_only     the service holds the account without posting to it
 *   restricted    the platform itself limits the account
 *   duplicate     the same words are already up or on their way
 *   busy          the same request is still being worked on
 *   not_found     no such thing there
 *   live          the post is already up, so it can't be stopped
 *   no_access     the business didn't give this part: posting goes on as before
 *   other_app     another app holds this conversation now
 *   not_possible  this platform can't do it, whoever asks
 *   too_few       not a failure: under 100 followers nobody is told who they are
 *   refused       anything else: the request as sent isn't taken
 */
export type ServiceFailureKind =
  | "no_answer"
  | "unavailable"
  | "rate_limited"
  | "team"
  | "reconnect"
  | "read_only"
  | "restricted"
  | "duplicate"
  | "busy"
  | "not_found"
  | "live"
  | "no_access"
  | "other_app"
  | "not_possible"
  | "too_few"
  | "refused";

/** Requests that need more than posting: a part not given there says nothing about the sign-in. */
const EXTRA_REQUESTS: readonly PostingServiceRequest[] = [
  "account_figures",
  "account_insights",
  "commented_posts",
  "post_comments",
  "comment_reply",
  "comment_hide",
  "comment_remove_own",
  "conversations",
  "conversation_messages",
  "message_send",
];

/** Pure: a status and the service's own code → what it means. */
export function classifyServiceFailure(
  status: number,
  code: string | null,
  which: PostingServiceRequest,
): ServiceFailureKind {
  switch (code) {
    case "account_reconnect_required":
    case "reconnect_required":
    case "account_disconnected":
    case "token_refresh_failed":
      return "reconnect";
    case "account_scope_missing":
      return EXTRA_REQUESTS.includes(which) ? "no_access" : "reconnect";
    case "missing_scope":
    case "tiktok_insights_scope_missing":
    case "tiktok_stats_scope_missing":
      return "no_access";
    case "not_thread_owner":
      return "other_app";
    case "platform_limitation":
      return "not_possible";
    case "instagram_insufficient_followers":
    case "tiktok_insufficient_followers":
      return "too_few";
    case "account_parked":
    case "account_read_only":
    case "creator_account_read_only":
    case "account_not_enabled_for_posting":
      return "read_only";
    case "account_restricted":
      return "restricted";
    case "duplicate_content":
      return "duplicate";
    case "idempotency_conflict":
      return "busy";
    case "invalid_credentials":
    case "insufficient_permissions":
    case "payment_required":
    case "usage_limit_reached":
    case "message_allowance_exceeded":
    case "account_deletion_scheduled":
    case "workspace_deletion_scheduled":
      return "team";
    case "rate_limited":
      return "rate_limited";
    case "resource_not_found":
      return "not_found";
    case "invalid_resource_state":
      // With 402 it is the team's bill (create-post, details.paymentReason).
      if (status === 402) return "team";
      return which === "post_stop" ? "live" : "refused";
    case "platform_api_error":
      // The platform's own answer passed on under its own status: its 404 isn't
      // "the service has no such post", and its 401 isn't about the team's key.
      if (status >= 500) return "unavailable";
      return status === 429 ? "rate_limited" : "refused";
  }
  if (status === 0) return "no_answer";
  if (status >= 500) return "unavailable";
  if (status === 429) return "rate_limited";
  if (status === 404) return "not_found";
  // A bare 401/402/403 is about who is asking: the team's key, plan or bill.
  if (status === 401 || status === 402 || status === 403) return "team";
  return "refused";
}

/** A refusal, or no answer. Its message names the request and the code: never the key, never their text. */
export class PostingServiceError extends Error {
  readonly kind: ServiceFailureKind;
  readonly request: PostingServiceRequest;
  readonly status: number;
  readonly code: string | null;
  readonly retry_after_ms: number | null;
  /** This try or an earlier one got no usable answer, so the work may be done. */
  readonly unanswered: boolean;
  /** Ids the service names beside a refusal (existingProfileId, existingPostId), nothing else. */
  readonly ids: Readonly<Record<string, string>>;
  constructor(args: {
    request: PostingServiceRequest;
    status: number;
    code: string | null;
    retry_after_ms?: number | null;
    ids?: Record<string, string>;
    unanswered?: boolean;
  }) {
    super(
      `posting service: ${args.request} ${args.status === 0 ? "got no answer" : `answered ${args.status}`}${args.code ? ` (${args.code})` : ""}`,
    );
    this.name = "PostingServiceError";
    this.request = args.request;
    this.status = args.status;
    this.code = args.code;
    this.kind = classifyServiceFailure(args.status, args.code, args.request);
    this.retry_after_ms = args.retry_after_ms ?? null;
    this.unanswered =
      args.unanswered === true || ["no_answer", "unavailable", "busy"].includes(this.kind);
    this.ids = args.ids ?? {};
  }
}

/** Rule 17 at the choke point: a post without its label, or without the AI field, is never sent. */
export class UnlabelledServicePostError extends Error {
  readonly retryable = false;
  constructor(why: string) {
    super(`posting service: refusing to send a post (${why}): nothing was sent`);
    this.name = "UnlabelledServicePostError";
  }
}

/* ── reading answers ───────────────────────────────────────────────── */

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const listOf = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);
const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const https = (v: unknown): string | null => {
  const s = text(v);
  if (s === null) return null;
  try {
    return new URL(s).protocol === "https:" ? s : null;
  } catch {
    return null;
  }
};

export interface ServiceAccount {
  id: string;
  platform: string;
  profile_id: string | null;
  platform_user_id: string | null;
  username: string | null;
  display_name: string | null;
  profile_url: string | null;
  /** connected | disconnected | parked, in the service's words; null when it didn't say. */
  status: string | null;
  /** active | restricted: what the platform itself says. */
  platform_status: string | null;
  active: boolean;
  needs_reconnection: boolean;
  enabled: boolean;
  /** The areas asked for at sign-in. Null = the service asked for everything it can. */
  areas: string[] | null;
}

function accountOf(row: Json): ServiceAccount | null {
  const id = text(row["id"]);
  const platform = text(row["platform"]);
  if (id === null || platform === null) return null;
  const areas = row["requestedScopeAreas"];
  return {
    id,
    platform,
    profile_id: text(row["profileId"]),
    platform_user_id: text(row["platformUserId"]),
    username: text(row["username"]),
    display_name: text(row["displayName"]),
    profile_url: https(row["profileUrl"]),
    status: text(row["status"]),
    platform_status: text(row["platformStatus"]),
    active: row["isActive"] !== false,
    needs_reconnection: row["needsReconnection"] === true,
    enabled: row["isEnabled"] !== false,
    areas: Array.isArray(areas) ? areas.filter((a): a is string => typeof a === "string") : null,
  };
}

/** Pure: can this account take a post now, and if not, is it waiting for a new sign-in? */
export function accountTrouble(a: ServiceAccount): "reconnect" | "read_only" | "restricted" | null {
  if (a.needs_reconnection || a.status === "disconnected" || !a.active) return "reconnect";
  if (a.status === "parked" || !a.enabled) return "read_only";
  if (a.platform_status === "restricted") return "restricted";
  return null;
}

export interface ServiceConnection {
  id: string;
  /** awaiting_authorization | awaiting_selection | connected | failed | expired. */
  status: string;
  account_ids: string[];
  profile_id: string | null;
  platform: string | null;
  sign_in_url: string | null;
  error_code: string | null;
}

function connectionOf(body: Json, which: PostingServiceRequest): ServiceConnection {
  const id = text(body["id"]);
  const status = text(body["status"]);
  if (id === null || status === null) {
    throw new PostingServiceError({ request: which, status: 200, code: "unreadable_answer" });
  }
  const ids = body["accountIds"];
  const error = isObject(body["error"]) ? body["error"] : null;
  return {
    id,
    status,
    account_ids: Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [],
    profile_id: text(body["profileId"]),
    platform: text(body["platform"]),
    sign_in_url: signInUrl(body["authUrl"]),
    error_code: error ? text(error["code"]) : null,
  };
}

/** Pure: the sign-in address, only when it is https on the service's, Meta's or TikTok's own hosts. */
export function signInUrl(value: unknown): string | null {
  const s = https(value);
  if (s === null) return null;
  const host = new URL(s).hostname.toLowerCase();
  return SIGN_IN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? s : null;
}

export interface ServiceLeg {
  account_id: string | null;
  platform: string | null;
  /** pending | processing | uploading | published | failed | cancelled. */
  status: string;
  platform_post_id: string | null;
  url: string | null;
  /** TikTok took it and has given no public id yet: nobody has seen it there. */
  unconfirmed: boolean;
  published_at: string | null;
  /** auth_expired | user_content | platform_error | …, and null without an error. */
  error_category: string | null;
  /** The service's own later tries of an Instagram post that failed in passing. */
  retries: number;
  /** account_inactive | account_parked: held at the service until the account is back. */
  hold: string | null;
  /** tiktok_daily_cap | tiktok_minute_cap: it waits for room there and goes out by itself. */
  deferral: string | null;
  removed_at: string | null;
}

export interface ServicePost {
  id: string;
  /** draft | pending_approval | scheduled | publishing | published | partial | failed | cancelled. */
  status: string;
  external_id: string | null;
  legs: ServiceLeg[];
}

function postOf(row: Json): ServicePost | null {
  const id = text(row["id"]);
  if (id === null) return null;
  return {
    id,
    status: text(row["status"]) ?? "unknown",
    external_id: text(row["externalId"]),
    legs: listOf(row["platforms"]).map((leg) => {
      const error = isObject(leg["error"]) ? leg["error"] : null;
      const hold = isObject(leg["hold"]) ? text(leg["hold"]["reason"]) : null;
      const deferral = isObject(leg["deferral"]) ? text(leg["deferral"]["reason"]) : null;
      return {
        account_id: text(leg["accountId"]),
        platform: text(leg["platform"]),
        status: text(leg["status"]) ?? "pending",
        platform_post_id: text(leg["platformPostId"]),
        url: https(leg["platformPostUrl"]),
        unconfirmed: leg["publicPostUnconfirmed"] === true,
        published_at: text(leg["publishedAt"]),
        error_category: error ? (text(error["category"]) ?? "unknown") : null,
        retries: count(leg["publishRetries"]) ?? 0,
        hold,
        deferral,
        removed_at: text(leg["removedFromPlatformAt"]),
      };
    }),
  };
}

export interface ServiceJob {
  id: string;
  type: string | null;
  /** queued | running | succeeded | failed. */
  status: string;
  error_codes: string[];
  /** account_disconnect only: the connection is removed there, not only signed out. */
  purged: boolean | null;
}

function jobOf(body: Json, which: PostingServiceRequest): ServiceJob {
  const id = text(body["id"]);
  if (id === null) {
    throw new PostingServiceError({ request: which, status: 200, code: "unreadable_answer" });
  }
  const result = isObject(body["result"]) ? body["result"] : null;
  return {
    id,
    type: text(body["type"]),
    status: text(body["status"]) ?? "queued",
    error_codes: listOf(body["errors"]).map((e) => text(e["code"]) ?? "unknown"),
    purged: result && typeof result["purged"] === "boolean" ? result["purged"] : null,
  };
}

export interface ServicePostFigures {
  post_id: string | null;
  platform_post_id: string | null;
  url: string | null;
  /** When the service last read them from the platform; null = not yet. */
  read_at: string | null;
  /** synced | pending | unavailable. */
  sync_status: string | null;
  figures: Readonly<Record<string, number>>;
}

function figuresOf(row: Json): ServicePostFigures {
  const raw = isObject(row["metrics"]) ? row["metrics"] : {};
  const figures: Record<string, number> = {};
  for (const [name, value] of Object.entries(raw)) {
    const n = count(value);
    // A figure the service doesn't have is left out, never shown as 0.
    if (n !== null) figures[name] = n;
  }
  return {
    post_id: text(row["postId"]),
    platform_post_id: text(row["platformPostId"]),
    url: https(row["platformPostUrl"]),
    read_at: text(row["lastSyncedAt"]),
    sync_status: text(row["syncStatus"]),
    figures,
  };
}

/* ── the account itself (TASKS-TEDI 189) ───────────────────────────── */

export interface ServiceHealth {
  /** Null when the service doesn't know what was given (specs/posting-service-v1.md): never "all". */
  areas: Record<ServiceArea, AreaState> | null;
  needs_reconnection: boolean;
}

/** Pure: the service's word for one area. Anything it hasn't documented is "unknown". */
export function areaState(value: unknown): AreaState {
  return value === "granted" || value === "missing" || value === "not_requested"
    ? value
    : "unknown";
}

function healthOf(body: Json): ServiceHealth {
  const permissions = isObject(body["permissions"]) ? body["permissions"] : {};
  const areas = body["scopeAreas"] ?? permissions["scopeAreas"];
  // The stored state says needsReconnect; the live check says the sign-in itself is dead.
  const signIn = isObject(body["tokenStatus"]) ? body["tokenStatus"] : {};
  return {
    areas: isObject(areas)
      ? (Object.fromEntries(POSTING_SERVICE_AREAS.map((a) => [a, areaState(areas[a])])) as Record<
          ServiceArea,
          AreaState
        >)
      : null,
    needs_reconnection:
      body["needsReconnect"] === true ||
      body["needsReconnection"] === true ||
      signIn["valid"] === false,
  };
}

/** One post of the account, whoever made it. */
export interface ServiceAccountPost extends ServicePostFigures {
  /** The service's id for a post made outside it. */
  external_post_id: string | null;
  published_at: string | null;
  is_ad: boolean;
  /** False: on the account, but another one's post. Null when the service doesn't say. */
  by_owner: boolean | null;
  words: string | null;
  media_kind: "image" | "video" | "carousel" | "text" | null;
  video_seconds: number | null;
}

/** Pure: what kind of post it is, from what the service says of its media. Null when it doesn't say. */
export function mediaKind(post: Json): ServiceAccountPost["media_kind"] {
  const items = listOf(post["mediaItems"]);
  if (items.length > 1) return "carousel";
  const type = (text(post["mediaType"]) ?? text(items[0]?.["type"]) ?? "").toLowerCase();
  if (/carousel|album/.test(type)) return "carousel";
  if (/video|reel/.test(type)) return "video";
  if (/image|photo/.test(type)) return "image";
  if (/text|status|link/.test(type)) return "text";
  return Array.isArray(post["mediaItems"]) && items.length === 0 && type === "" ? "text" : null;
}

function accountPostOf(row: Json): ServiceAccountPost {
  const post = isObject(row["post"]) ? row["post"] : {};
  return {
    ...figuresOf(row),
    external_post_id: text(row["externalPostId"]),
    published_at: text(row["publishedAt"]),
    is_ad: row["isAd"] === true,
    by_owner: typeof row["isOwner"] === "boolean" ? row["isOwner"] : null,
    words: text(post["content"]),
    media_kind: isObject(row["post"]) ? mediaKind(post) : null,
    video_seconds: count(post["videoDurationSeconds"]),
  };
}

/** One day's figures of the account. A figure the platform didn't give is left out, never 0. */
export interface ServiceAccountDay {
  date: string;
  figures: Readonly<Record<string, number>>;
}

function daysOf(rows: readonly Json[]): ServiceAccountDay[] {
  return rows.flatMap((row) => {
    const date = text(row["date"]);
    if (date === null || !/^\d{4}-\d{2}-\d{2}/.test(date)) return [];
    return [{ date: date.slice(0, 10), figures: figuresOf(row).figures }];
  });
}

/** One group of followers. Totals only: nobody is named. */
export interface ServiceFollowerGroup {
  breakdown: string;
  bucket: string;
  value: number;
  /** count of followers, share (0 to 1) or percent, as the service says; null when it doesn't. */
  unit: "count" | "share" | "percent" | null;
}

/* ── comments and messages (TASKS-TEDI 190) ────────────────────────── */

/** Somebody else's name and id: content, and erasable. Never logged, never in an error. */
export interface ServicePerson {
  id: string | null;
  name: string | null;
  handle: string | null;
}

export interface ServiceCommentedPost {
  platform_post_id: string;
  words: string | null;
  url: string | null;
  published_at: string | null;
  /** On a Page it counts only the top comments. */
  comments: number;
  is_ad: boolean;
}

export interface ServiceComment {
  /** `{account}:{post}:{comment}`, checked against the account it was asked for. */
  id: string;
  /** The service's id of the comment this one answers, when it says so. */
  parent_id: string | null;
  words: string | null;
  sent_at: string | null;
  person: ServicePerson;
  /** Written by the business itself. */
  by_owner: boolean;
  hidden: boolean;
  can_reply: boolean;
  can_hide: boolean;
  url: string | null;
  replies: ServiceComment[];
  /** There are more answers than these: read them with parent_comment_id. */
  more_replies: boolean;
}

export interface ServiceConversationRow {
  id: string;
  person: ServicePerson;
  last_words: string | null;
  updated_at: string | null;
  /** Another app holds it now, so an answer from here would be refused. */
  other_app: boolean;
  url: string | null;
}

export interface ServiceMessage {
  id: string;
  direction: "in" | "out";
  words: string | null;
  sent_at: string | null;
  person: ServicePerson;
  has_attachment: boolean;
  /** Sent through the service, not typed in the platform's own app. */
  sent_via_api: boolean;
  edited_at: string | null;
  deleted: boolean;
}

/**
 * A conversation this client has read under one account. Only
 * conversationMessages makes one, and messageSend takes nothing else.
 */
export interface HeldConversation {
  readonly account_id: string;
  readonly conversation_id: string;
}

function commentOf(row: Json, accountId: string): ServiceComment | null {
  const id = text(row["id"]);
  if (id === null || !COMMENT_ID.test(id) || !id.startsWith(`${accountId}:`)) return null;
  const from = isObject(row["from"]) ? row["from"] : {};
  const replies = listOf(row["replies"]);
  const more = row["repliesHasMore"];
  return {
    id,
    parent_id: text(row["parentId"]),
    words: text(row["message"]),
    sent_at: text(row["createdTime"]),
    person: {
      id: text(from["id"]),
      name: text(from["name"]),
      handle: text(from["username"]),
    },
    by_owner: from["isOwner"] === true,
    hidden: row["isHidden"] === true,
    can_reply: row["canReply"] !== false,
    can_hide: row["canHide"] !== false,
    url: https(row["url"]),
    replies: replies.flatMap((r) => commentOf(r, accountId) ?? []),
    // TikTok brings at most three and doesn't say there are more: its own count does.
    more_replies:
      typeof more === "boolean" ? more : (count(row["replyCount"]) ?? 0) > replies.length,
  };
}

function messageOf(row: Json): ServiceMessage | null {
  const id = text(row["id"]);
  const direction = row["direction"];
  if (id === null || (direction !== "incoming" && direction !== "outgoing")) return null;
  return {
    id,
    direction: direction === "incoming" ? "in" : "out",
    words: text(row["message"]),
    sent_at: text(row["sentAt"]) ?? text(row["createdAt"]),
    person: { id: text(row["senderId"]), name: text(row["senderName"]), handle: null },
    has_attachment: listOf(row["attachments"]).length > 0,
    sent_via_api: row["sentVia"] === "api",
    edited_at: text(row["editedAt"]),
    deleted: row["isDeleted"] === true,
  };
}

/** What a TikTok account can do with a video now, as its owner set it in the TikTok app. */
export interface ServiceTikTokLimits {
  nickname: string | null;
  comment_disabled: boolean;
  duet_disabled: boolean;
  stitch_disabled: boolean;
  max_video_duration_sec: number | null;
}

function limitsOf(body: Json): ServiceTikTokLimits {
  const creator = isObject(body["creator"]) ? body["creator"] : {};
  const limits = isObject(body["postingLimits"]) ? body["postingLimits"] : {};
  const toggles = isObject(limits["interactionSettings"]) ? limits["interactionSettings"] : {};
  const off = (name: string): boolean => {
    const t = toggles[name];
    return isObject(t) && t["enabled"] === false;
  };
  return {
    nickname: text(creator["nickname"]),
    comment_disabled: off("allow_comment"),
    duet_disabled: off("allow_duet"),
    stitch_disabled: off("allow_stitch"),
    max_video_duration_sec: count(limits["maxVideoDurationSec"]),
  };
}

/* ── what is sent ──────────────────────────────────────────────────── */

/** A TikTok post's own settings, as approved. Who can see it isn't one: on this route everyone can. */
export interface ServiceTikTokSettings {
  allow_comment: boolean;
  allow_duet: boolean;
  allow_stitch: boolean;
  /** "Your brand": the post promotes the business itself. */
  brand_organic: boolean;
}

export interface NewServicePost {
  platform: ServicePlatform;
  account_id: string;
  /** The caption exactly as approved, its label included. */
  caption: string;
  media: { type: "image" | "video"; url: string } | null;
  /** The media is made with AI: labelled through the platform's own field. */
  media_is_ai: boolean;
  /** TikTok only, and always there for it. */
  tiktok?: ServiceTikTokSettings;
  /** ScaleX's own id for this post, to find it again. */
  external_id: string;
}

/**
 * TikTok's options. Each is said, none left to the service's default: a toggle
 * left out is sent as allowed, and an AI label left out as "not AI". The two
 * confirmations say what the recorded approval is: the owner saw it and agreed.
 * That holds because every card that takes the yes shows the settings, the piece
 * and TikTok's music terms (components/proposals/TikTokSeen.tsx), and a yes that
 * doesn't name what it showed is refused (lib/proposals/service).
 */
function tiktokOptions(p: NewServicePost): Json {
  const s = p.tiktok;
  if (s === undefined) return {};
  return {
    privacyLevel: "PUBLIC_TO_EVERYONE",
    allowComment: s.allow_comment,
    allowDuet: s.allow_duet,
    allowStitch: s.allow_stitch,
    contentPreviewConfirmed: true,
    expressConsentGiven: true,
    videoMadeWithAi: p.media_is_ai,
    commercialContentType: s.brand_organic ? "brand_organic" : "none",
  };
}

/** Pure: the exact body of a post. Only fields the service documents: another one is refused there. */
export function newPostBody(p: NewServicePost): Json {
  return {
    content: p.caption,
    ...(p.media ? { mediaItems: [{ type: p.media.type, url: p.media.url }] } : {}),
    platforms: [
      {
        platform: p.platform,
        accountId: p.account_id,
        platformOptions:
          p.platform === "tiktok" ? tiktokOptions(p) : { isAiGenerated: p.media_is_ai },
      },
    ],
    publishNow: true,
    externalId: p.external_id,
  };
}

const TIKTOK_SWITCHES = ["allowComment", "allowDuet", "allowStitch"] as const;
const TIKTOK_OPTIONS: readonly string[] = [
  "privacyLevel",
  ...TIKTOK_SWITCHES,
  "contentPreviewConfirmed",
  "expressConsentGiven",
  "videoMadeWithAi",
  "commercialContentType",
];

/** Pure: why TikTok's options may not go, or null. One video, public, every setting said. */
function tiktokViolation(body: Json, options: Json): string | null {
  const media = body["mediaItems"];
  if (!Array.isArray(media) || media.length !== 1 || listOf(media)[0]?.["type"] !== "video") {
    return "a TikTok post is one video";
  }
  if (typeof options["videoMadeWithAi"] !== "boolean") {
    return "it doesn't say whether the media is made with AI";
  }
  if (options["privacyLevel"] !== "PUBLIC_TO_EVERYONE") return "it isn't public";
  if (TIKTOK_SWITCHES.some((k) => typeof options[k] !== "boolean")) {
    return "it doesn't say who may comment, duet or stitch";
  }
  if (options["contentPreviewConfirmed"] !== true || options["expressConsentGiven"] !== true) {
    return "it doesn't say the owner saw it and agreed";
  }
  if (!["none", "brand_organic"].includes(String(options["commercialContentType"]))) {
    return "it doesn't say whether it promotes the business";
  }
  return Object.keys(options).every((k) => TIKTOK_OPTIONS.includes(k))
    ? null
    : "it carries another option";
}

/** Pure: why a post body may not go, or null (rule 17, one post to one account, no other field). */
export function servicePostViolation(body: unknown): string | null {
  if (!isObject(body)) return "it has no body";
  if (typeof body["content"] !== "string" || !isDisclosed(body["content"])) {
    return "the caption doesn't end with its label";
  }
  const allowed = ["content", "mediaItems", "platforms", "publishNow", "externalId"];
  const extra = Object.keys(body).find((k) => !allowed.includes(k));
  if (extra !== undefined) return `it carries "${extra}"`;
  const targets = body["platforms"];
  if (!Array.isArray(targets) || targets.length !== 1 || !isObject(targets[0])) {
    return "it doesn't name exactly one account";
  }
  const target = targets[0];
  const platform = target["platform"];
  if (platform !== "instagram" && platform !== "facebook" && platform !== "tiktok") {
    return "it names another platform";
  }
  const options = target["platformOptions"];
  if (platform === "tiktok") {
    const wrong = tiktokViolation(body, isObject(options) ? options : {});
    if (wrong !== null) return wrong;
    return text(body["externalId"]) === null ? "it has no id of ours" : null;
  }
  if (!isObject(options) || typeof options["isAiGenerated"] !== "boolean") {
    return "it doesn't say whether the media is made with AI";
  }
  if (Object.keys(options).length !== 1) return "it carries another option";
  return text(body["externalId"]) === null ? "it has no id of ours" : null;
}

/* ── the client ────────────────────────────────────────────────────── */

export interface PostingServiceClient {
  profileCreate(args: { external_id: string; name: string }): Promise<{ id: string }>;
  profileFind(externalId: string): Promise<{ id: string } | null>;
  connectionStart(args: {
    platform: ServicePlatform;
    profile_id: string;
    redirect_url: string;
    /** What this sign-in asks for: areasFor decides, never this file. */
    areas: readonly ServiceArea[];
    portfolio?: boolean;
    /** The account at the service that asked for a new sign-in. */
    reconnect_account_id?: string | null;
  }): Promise<ServiceConnection>;
  connectionRead(connectionId: string): Promise<ServiceConnection>;
  accounts(profileId: string, platform: ServicePlatform): Promise<ServiceAccount[]>;
  /** A TikTok account only. Read live from TikTok by the service. */
  tiktokLimits(accountId: string): Promise<ServiceTikTokLimits>;
  /** The same key and body again answers with the first post, never a second one. */
  postCreate(post: NewServicePost, key: string): Promise<ServicePost>;
  /** Null when there is no such post. */
  postRead(postId: string): Promise<ServicePost | null>;
  postFind(externalId: string): Promise<ServicePost | null>;
  /** Stop a post that isn't live. "gone" also when it is no longer there; "live" when it is up. */
  postStop(postId: string): Promise<"gone" | "live">;
  postTakeDown(args: {
    post_id: string;
    platform: ServicePlatform;
    account_id: string;
    key: string;
  }): Promise<ServiceJob>;
  jobRead(jobId: string): Promise<ServiceJob>;
  figures(postIds: readonly string[]): Promise<ServicePostFigures[]>;
  /** Null when the account is already gone there. */
  accountRemove(accountId: string, key: string): Promise<ServiceJob | null>;

  /** What the service last knew (`ask_platform` false), or what the platform says now. */
  accountHealth(args: { account_id: string; ask_platform: boolean }): Promise<ServiceHealth>;
  /** Fetch the newest posts now. The job is read with jobRead. */
  externalSync(args: { account_id: string; key: string }): Promise<ServiceJob>;
  /** One page of every post of the account, newest first, with figures and words. Days inclusive, 366 at most. */
  accountPosts(args: {
    account_id: string;
    from: string;
    to: string;
    cursor?: string | null;
  }): Promise<{ posts: ServiceAccountPost[]; next_cursor: string | null }>;
  /** Followers by day, from the service's own daily count. */
  accountFollowers(args: {
    account_id: string;
    from: string;
    to: string;
  }): Promise<{ date: string; followers: number }[]>;
  /** The account's own figures by day, asked of the platform live. */
  accountInsights(args: {
    account_id: string;
    metrics: readonly string[];
    from: string;
    to: string;
  }): Promise<ServiceAccountDay[]>;
  /** Who follows, in groups. Throws `too_few` under the platform's 100 followers. */
  followerGroups(args: {
    account_id: string;
    breakdowns: readonly string[];
  }): Promise<ServiceFollowerGroup[]>;

  /** Posts with comments. `failed` = the service couldn't read the account just now, so nothing is known. */
  commentedPosts(args: { account_id: string; cursor?: string | null }): Promise<{
    posts: ServiceCommentedPost[];
    next_cursor: string | null;
    failed: boolean;
  }>;
  /** One post's comments, or one comment's answers with parent_comment_id. */
  postComments(args: {
    account_id: string;
    platform_post_id: string;
    parent_comment_id?: string | null;
    cursor?: string | null;
  }): Promise<{ comments: ServiceComment[]; next_cursor: string | null; read_at: string | null }>;
  /**
   * Sent once. An error with `unanswered` means it may be up: the caller says
   * so and never tries again. The id that comes back is the only one
   * commentRemoveOwn may be given.
   */
  commentReply(args: {
    account_id: string;
    comment_id: string;
    text: string;
    key: string;
  }): Promise<{ id: string }>;
  commentHide(args: { account_id: string; comment_id: string; hidden: boolean }): Promise<void>;
  /** "gone" also when it is no longer there. */
  commentRemoveOwn(args: { account_id: string; comment_id: string }): Promise<"gone">;
  /** What changed since the service's own last starting point; without one, newest first. */
  conversations(args: {
    account_id: string;
    updated_since?: string | null;
    cursor?: string | null;
  }): Promise<{
    conversations: ServiceConversationRow[];
    next_cursor: string | null;
    next_updated_since: string | null;
    failed: boolean;
  }>;
  /** One page of a conversation of this account, newest first. Another account's answers not_found. */
  conversationMessages(args: {
    account_id: string;
    conversation_id: string;
    cursor?: string | null;
  }): Promise<{
    conversation: HeldConversation;
    messages: ServiceMessage[];
    next_cursor: string | null;
  }>;
  /** Sent once, as commentReply. */
  messageSend(args: {
    conversation: HeldConversation;
    text: string;
    key: string;
  }): Promise<{ message_id: string | null }>;
  /** The service's copy only. "gone" also when it is no longer there. */
  conversationErase(args: { account_id: string; conversation_id: string }): Promise<"gone">;
  /** A contact can't be tied to an account there: only an id ScaleX stored from this account's own events. */
  contactErase(contactId: string): Promise<"gone">;
}

export interface PostingServiceOptions {
  fetch?: ServiceFetch;
  sleep?: (ms: number) => Promise<void>;
  /** Default: ZERNIO_API_KEY. */
  key?: () => string | null;
}

/** The most ids one figures request takes. */
export const FIGURES_BATCH = 100;

const ID = /^[A-Za-z0-9_-]{1,128}$/;
/** `{account}:{post}:{comment}`; encoded whole before it goes into an address. */
const COMMENT_ID = /^[A-Za-z0-9_.-]{1,128}:[A-Za-z0-9_.-]{1,160}:[A-Za-z0-9_.-]{1,160}$/;
/** A post's id on the platform: only ever sent as a query. */
const PLATFORM_POST_ID = /^[A-Za-z0-9_.-]{1,160}$/;

/** Rows a page of posts, comments or messages holds at most, as the service allows. */
export const SERVICE_PAGE = 100;

function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** (attempt - 1), POSTING_SERVICE_MAX_WAIT_MS);
}

function retryAfter(response: ServiceResponse): number | null {
  const raw = response.header("retry-after");
  if (raw === null) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

function idsIn(details: unknown): Record<string, string> {
  if (!isObject(details)) return {};
  const out: Record<string, string> = {};
  for (const name of ["existingProfileId", "existingPostId"]) {
    const v = text(details[name]);
    if (v !== null) out[name] = v;
  }
  return out;
}

interface CallArgs {
  path?: Record<string, string>;
  query?: Record<string, string>;
  json?: Json;
  key?: string;
}

export function createPostingServiceClient(
  options: PostingServiceOptions = {},
): PostingServiceClient {
  const send = options.fetch ?? defaultFetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const teamKey = options.key ?? (() => postingServiceEnv()?.api_key ?? null);

  async function call(which: PostingServiceRequest, args: CallArgs = {}): Promise<Json> {
    const spec = POSTING_SERVICE_REQUESTS[which];
    const bearer = teamKey();
    if (bearer === null) {
      throw new PostingServiceError({ request: which, status: 401, code: "invalid_credentials" });
    }
    if (which === "post_create") {
      const violation = servicePostViolation(args.json);
      if (violation !== null) throw new UnlabelledServicePostError(violation);
    }
    if (spec.keyed && !args.key) throw new Error(`posting service: ${which} needs its own key`);
    let path: string = spec.path;
    for (const [name, value] of Object.entries(args.path ?? {})) {
      if (!(name === "comment_id" ? COMMENT_ID : ID).test(value)) {
        throw new PostingServiceError({ request: which, status: 404, code: "resource_not_found" });
      }
      path = path.replace(`{${name}}`, encodeURIComponent(value));
    }
    const query = args.query ? `?${new URLSearchParams(args.query).toString()}` : "";
    const url = `${POSTING_SERVICE_ORIGIN}${path}${query}`;
    const init: ServiceRequestInit = {
      method: spec.method,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${bearer}`,
        ...(args.json !== undefined ? { "content-type": "application/json" } : {}),
        ...(args.key ? { "idempotency-key": args.key } : {}),
      },
      ...(args.json !== undefined ? { body: JSON.stringify(args.json) } : {}),
    };
    let unanswered = false;
    for (let attempt = 1; ; attempt += 1) {
      let failure: PostingServiceError;
      try {
        const response = await send(url, init);
        let body: unknown = null;
        try {
          body = JSON.parse(await response.text());
        } catch {
          body = null;
        }
        if (response.status >= 200 && response.status < 300) {
          if (isObject(body)) return body;
          // A 2xx we can't read: the work may be done, so it counts as no answer.
          failure = new PostingServiceError({ request: which, status: 0, code: null });
        } else {
          const error = isObject(body) && isObject(body["error"]) ? body["error"] : {};
          failure = new PostingServiceError({
            request: which,
            status: response.status,
            code: text(error["code"]),
            retry_after_ms: retryAfter(response),
            ids: idsIn(error["details"]),
            unanswered,
          });
        }
      } catch (error) {
        if (error instanceof PostingServiceError) failure = error;
        else failure = new PostingServiceError({ request: which, status: 0, code: null });
      }
      unanswered = unanswered || failure.unanswered;
      const again =
        failure.kind === "no_answer" ||
        failure.kind === "unavailable" ||
        failure.kind === "rate_limited" ||
        failure.kind === "busy";
      const wait = failure.retry_after_ms ?? backoffMs(attempt);
      console.warn(
        JSON.stringify({
          event: "posting_service_refused",
          request: which,
          attempt,
          http_status: failure.status,
          code: failure.code,
          kind: failure.kind,
        }),
      );
      if (
        !again ||
        !spec.repeatable ||
        attempt >= POSTING_SERVICE_MAX_ATTEMPTS ||
        wait > POSTING_SERVICE_MAX_WAIT_MS
      ) {
        throw failure;
      }
      await sleep(wait);
    }
  }

  const firstOf = async (
    which: "profile_find" | "post_find",
    externalId: string,
  ): Promise<Json | null> => {
    const body = await call(which, { query: { externalId } });
    // The filter is theirs; the check is ours: a row that isn't ours is never taken for it.
    return listOf(body["data"]).find((r) => r["externalId"] === externalId) ?? null;
  };

  /** Conversations read here, under their account: what messageSend takes. */
  const read = new WeakSet<HeldConversation>();

  /** Nothing there under this account: no call goes out with it. */
  const refuseId = (which: PostingServiceRequest) =>
    new PostingServiceError({ request: which, status: 404, code: "resource_not_found" });

  /** One key serves every business: an answer about another account is no answer to this question. */
  const held = (which: PostingServiceRequest, rows: readonly Json[], accountId: string): void => {
    if (rows.some((r) => r["accountId"] !== accountId)) {
      throw new PostingServiceError({ request: which, status: 200, code: "other_account" });
    }
  };

  /** A list's rows. A 2xx without a list is not "nothing there": it is a failure. */
  const rowsOf = (which: PostingServiceRequest, body: Json): Json[] => {
    if (!Array.isArray(body["data"])) {
      throw new PostingServiceError({ request: which, status: 200, code: "unreadable_answer" });
    }
    return listOf(body["data"]);
  };

  const nextCursor = (body: Json): string | null => {
    const p = isObject(body["pagination"]) ? body["pagination"] : {};
    return p["hasMore"] === false ? null : text(p["nextCursor"]);
  };

  const accountFailed = (body: Json, accountId: string): boolean => {
    const meta = isObject(body["meta"]) ? body["meta"] : {};
    return listOf(meta["failedAccounts"]).some((a) => (a["accountId"] ?? a["id"]) === accountId);
  };

  const commentId = (which: PostingServiceRequest, accountId: string, id: string): string => {
    if (!COMMENT_ID.test(id) || !id.startsWith(`${accountId}:`)) throw refuseId(which);
    return id;
  };

  const accountQuery = (which: PostingServiceRequest, accountId: string) => {
    if (!ID.test(accountId)) throw refuseId(which);
    return { accountId };
  };

  const page = (cursor: string | null | undefined): Record<string, string> => ({
    limit: String(SERVICE_PAGE),
    ...(cursor ? { cursor } : {}),
  });

  /** An erasing of something already gone is done. */
  const goneWhenMissing = async (work: Promise<Json>): Promise<"gone"> => {
    try {
      await work;
      return "gone";
    } catch (error) {
      if (error instanceof PostingServiceError && error.kind === "not_found") return "gone";
      throw error;
    }
  };

  return {
    async profileCreate({ external_id, name }) {
      const body = await call("profile_create", {
        json: { name, externalId: external_id },
        key: `profile-${external_id}`,
      });
      const id = text(body["id"]);
      if (id === null) {
        throw new PostingServiceError({ request: "profile_create", status: 0, code: null });
      }
      return { id };
    },

    async profileFind(externalId) {
      const row = await firstOf("profile_find", externalId);
      const id = row ? text(row["id"]) : null;
      return id === null ? null : { id };
    },

    async connectionStart(args) {
      const wrong =
        POSTING_SERVICE_NEEDED.some((a) => !args.areas.includes(a)) ||
        args.areas.some((a) => !POSTING_SERVICE_AREAS.includes(a));
      // Leaving the list out, or short, would ask for everything there is, ads too.
      if (wrong)
        throw new Error("posting service: a sign-in asks for posting and figures at least");
      const scopes = [
        ...args.areas,
        ...(args.platform === "facebook" && args.portfolio === true ? [PORTFOLIO_AREA] : []),
      ];
      const body = await call("connection_start", {
        json: {
          platform: args.platform,
          profileId: args.profile_id,
          redirectUrl: args.redirect_url,
          scopes,
          // One Page per business: the service's own page asks which, and takes one.
          ...(args.platform === "facebook" ? { hostedSelection: true, singleSelection: true } : {}),
          ...(args.reconnect_account_id ? { reconnectAccountId: args.reconnect_account_id } : {}),
        },
      });
      return connectionOf(body, "connection_start");
    },

    async connectionRead(connectionId) {
      return connectionOf(
        await call("connection_read", { path: { connection_id: connectionId } }),
        "connection_read",
      );
    },

    async accounts(profileId, platform) {
      const body = await call("accounts", { query: { profileId, platform, limit: "100" } });
      return listOf(body["data"])
        .map(accountOf)
        .filter((a): a is ServiceAccount => a !== null && a.platform === platform)
        .filter((a) => a.profile_id === null || a.profile_id === profileId);
    },

    async tiktokLimits(accountId) {
      return limitsOf(
        await call("publishing_limits", {
          path: { account_id: accountId },
          query: { mediaType: "video" },
        }),
      );
    },

    async postCreate(post, key) {
      const made = postOf(await call("post_create", { json: newPostBody(post), key }));
      if (made === null) {
        throw new PostingServiceError({ request: "post_create", status: 0, code: null });
      }
      return made;
    },

    async postRead(postId) {
      try {
        const post = postOf(await call("post_read", { path: { post_id: postId } }));
        if (post === null) {
          throw new PostingServiceError({ request: "post_read", status: 0, code: null });
        }
        return post;
      } catch (error) {
        if (error instanceof PostingServiceError && error.kind === "not_found") return null;
        throw error;
      }
    },

    async postFind(externalId) {
      const row = await firstOf("post_find", externalId);
      return row ? postOf(row) : null;
    },

    async postStop(postId) {
      try {
        const body = await call("post_stop", { path: { post_id: postId } });
        return body["deleted"] === false ? "live" : "gone";
      } catch (error) {
        if (error instanceof PostingServiceError && error.kind === "not_found") return "gone";
        if (error instanceof PostingServiceError && error.kind === "live") return "live";
        throw error;
      }
    },

    async postTakeDown(args) {
      return jobOf(
        await call("post_take_down", {
          path: { post_id: args.post_id },
          json: { platform: args.platform, accountId: args.account_id },
          key: args.key,
        }),
        "post_take_down",
      );
    },

    async jobRead(jobId) {
      return jobOf(await call("job_read", { path: { job_id: jobId } }), "job_read");
    },

    async figures(postIds) {
      const out: ServicePostFigures[] = [];
      for (let i = 0; i < postIds.length; i += FIGURES_BATCH) {
        const ids = postIds.slice(i, i + FIGURES_BATCH).filter((id) => ID.test(id));
        if (ids.length === 0) continue;
        const body = await call("post_figures", {
          query: { postId: ids.join(","), limit: String(FIGURES_BATCH) },
        });
        out.push(...listOf(body["data"]).map(figuresOf));
      }
      return out;
    },

    async accountRemove(accountId, key) {
      try {
        return jobOf(
          await call("account_remove", {
            path: { account_id: accountId },
            query: { purge: "true" },
            key,
          }),
          "account_remove",
        );
      } catch (error) {
        if (error instanceof PostingServiceError && error.kind === "not_found") return null;
        throw error;
      }
    },

    async accountHealth({ account_id, ask_platform }) {
      const which = ask_platform ? "account_check" : "account_health";
      const body = await call(which, { path: { account_id } });
      if (body["id"] !== account_id) {
        throw new PostingServiceError({ request: which, status: 200, code: "other_account" });
      }
      return healthOf(body);
    },

    async externalSync({ account_id, key }) {
      return jobOf(
        await call("external_sync", { path: { account_id }, json: {}, key }),
        "external_sync",
      );
    },

    async accountPosts({ account_id, from, to, cursor }) {
      const body = await call("post_figures", {
        query: {
          ...accountQuery("post_figures", account_id),
          origin: "all",
          include: "post",
          fromDate: from,
          toDate: to,
          ...page(cursor),
        },
      });
      const rows = rowsOf("post_figures", body);
      held("post_figures", rows, account_id);
      return { posts: rows.map(accountPostOf), next_cursor: nextCursor(body) };
    },

    async accountFollowers({ account_id, from, to }) {
      const body = await call("account_figures", {
        query: {
          ...accountQuery("account_figures", account_id),
          metrics: "followers",
          granularity: "day",
          fromDate: from,
          toDate: to,
          ...page(null),
        },
      });
      const rows = rowsOf("account_figures", body);
      held("account_figures", rows, account_id);
      return daysOf(rows).flatMap((d) =>
        d.figures["followers"] === undefined
          ? []
          : [{ date: d.date, followers: d.figures["followers"] }],
      );
    },

    async accountInsights({ account_id, metrics, from, to }) {
      const body = await call("account_insights", {
        query: {
          ...accountQuery("account_insights", account_id),
          metrics: metrics.join(","),
          granularity: "day",
          fromDate: from,
          toDate: to,
        },
      });
      const meta = isObject(body["meta"]) ? body["meta"] : {};
      if (text(meta["accountId"]) !== null) held("account_insights", [meta], account_id);
      return daysOf(rowsOf("account_insights", body));
    },

    async followerGroups({ account_id, breakdowns }) {
      const body = await call("account_insights", {
        query: {
          ...accountQuery("account_insights", account_id),
          groupBy: "demographic",
          breakdown: breakdowns.join(","),
        },
      });
      const meta = isObject(body["meta"]) ? body["meta"] : {};
      if (text(meta["accountId"]) !== null) held("account_insights", [meta], account_id);
      const units = isObject(meta["units"]) ? meta["units"] : {};
      return rowsOf("account_insights", body).flatMap((row) => {
        const breakdown = text(row["breakdown"]);
        const bucket = text(row["dimension"]);
        const { figures } = figuresOf(row);
        const names = Object.keys(figures);
        // Followers, never "who reacted": with several figures only the named one is taken.
        const name = names.includes("follower_demographics")
          ? "follower_demographics"
          : names.length === 1
            ? names[0]
            : undefined;
        if (breakdown === null || bucket === null || name === undefined) return [];
        const unit = units[name];
        return [
          {
            breakdown,
            bucket,
            value: figures[name] as number,
            unit: unit === "count" || unit === "share" || unit === "percent" ? unit : null,
          },
        ];
      });
    },

    async commentedPosts({ account_id, cursor }) {
      const body = await call("commented_posts", {
        query: { ...accountQuery("commented_posts", account_id), ...page(cursor) },
      });
      const rows = rowsOf("commented_posts", body);
      held("commented_posts", rows, account_id);
      return {
        posts: rows.flatMap((row) => {
          const id = text(row["id"]);
          if (id === null || !PLATFORM_POST_ID.test(id)) return [];
          return [
            {
              platform_post_id: id,
              words: text(row["content"]),
              url: https(row["permalink"]),
              published_at: text(row["createdTime"]),
              comments: count(row["commentCount"]) ?? 0,
              is_ad: row["isAd"] === true,
            },
          ];
        }),
        next_cursor: nextCursor(body),
        failed: accountFailed(body, account_id),
      };
    },

    async postComments({ account_id, platform_post_id, parent_comment_id, cursor }) {
      if (!PLATFORM_POST_ID.test(platform_post_id)) throw refuseId("post_comments");
      const body = await call("post_comments", {
        query: {
          ...accountQuery("post_comments", account_id),
          postId: platform_post_id,
          ...(parent_comment_id
            ? { parentCommentId: commentId("post_comments", account_id, parent_comment_id) }
            : {}),
          ...page(cursor),
        },
      });
      const rows = rowsOf("post_comments", body);
      // A comment's id begins with the account it belongs to.
      if (rows.some((r) => !String(r["id"]).startsWith(`${account_id}:`))) {
        throw new PostingServiceError({
          request: "post_comments",
          status: 200,
          code: "other_account",
        });
      }
      const meta = isObject(body["meta"]) ? body["meta"] : {};
      return {
        comments: rows.flatMap((r) => commentOf(r, account_id) ?? []),
        next_cursor: nextCursor(body),
        read_at: text(meta["lastUpdated"]),
      };
    },

    async commentReply({ account_id, comment_id, text: words, key }) {
      const body = await call("comment_reply", {
        path: { comment_id: commentId("comment_reply", account_id, comment_id) },
        json: { text: words },
        key,
      });
      const id = text(body["id"]);
      // Taken, but not in a way ScaleX can read: an unknown end, never a success.
      if (id === null || !COMMENT_ID.test(id) || !id.startsWith(`${account_id}:`)) {
        throw new PostingServiceError({ request: "comment_reply", status: 0, code: null });
      }
      return { id };
    },

    async commentHide({ account_id, comment_id, hidden }) {
      await call("comment_hide", {
        path: { comment_id: commentId("comment_hide", account_id, comment_id) },
        json: { hidden },
      });
    },

    async commentRemoveOwn({ account_id, comment_id }) {
      const path = { comment_id: commentId("comment_remove_own", account_id, comment_id) };
      return goneWhenMissing(call("comment_remove_own", { path }));
    },

    async conversations({ account_id, updated_since, cursor }) {
      const body = await call("conversations", {
        query: {
          ...accountQuery("conversations", account_id),
          ...(updated_since ? { updatedSince: updated_since } : {}),
          ...page(cursor),
        },
      });
      const rows = rowsOf("conversations", body);
      held("conversations", rows, account_id);
      const sync = isObject(body["sync"]) ? body["sync"] : {};
      return {
        conversations: rows.flatMap((row) => {
          const id = text(row["id"]);
          if (id === null || !ID.test(id)) return [];
          const control = text(row["threadControl"]);
          return [
            {
              id,
              person: {
                id: text(row["participantId"]),
                name: text(row["participantName"]),
                handle: text(row["participantUsername"]),
              },
              last_words: text(row["lastMessage"]),
              updated_at: text(row["updatedAt"]) ?? text(row["updatedTime"]),
              other_app: control !== null && control !== "app",
              url: https(row["url"]),
            },
          ];
        }),
        next_cursor: nextCursor(body),
        next_updated_since: text(sync["nextUpdatedSince"]),
        failed: accountFailed(body, account_id),
      };
    },

    async conversationMessages({ account_id, conversation_id, cursor }) {
      const body = await call("conversation_messages", {
        path: { conversation_id },
        query: {
          ...accountQuery("conversation_messages", account_id),
          sort: "sent-desc",
          ...page(cursor),
        },
      });
      const rows = rowsOf("conversation_messages", body);
      held("conversation_messages", rows, account_id);
      if (rows.some((r) => r["conversationId"] !== conversation_id)) {
        throw new PostingServiceError({
          request: "conversation_messages",
          status: 200,
          code: "other_conversation",
        });
      }
      const conversation: HeldConversation = Object.freeze({ account_id, conversation_id });
      read.add(conversation);
      return {
        conversation,
        messages: rows.flatMap((r) => messageOf(r) ?? []),
        next_cursor: nextCursor(body),
      };
    },

    async messageSend({ conversation, text: words, key }) {
      if (!read.has(conversation)) throw refuseId("message_send");
      const body = await call("message_send", {
        json: { conversationId: conversation.conversation_id, message: words },
        key,
      });
      if (body["conversationId"] !== conversation.conversation_id) {
        throw new PostingServiceError({ request: "message_send", status: 0, code: null });
      }
      return { message_id: text(body["messageId"]) };
    },

    async conversationErase({ account_id, conversation_id }) {
      return goneWhenMissing(
        call("conversation_erase", {
          path: { conversation_id },
          query: accountQuery("conversation_erase", account_id),
        }),
      );
    },

    async contactErase(contactId) {
      return goneWhenMissing(call("contact_erase", { path: { contact_id: contactId } }));
    },
  };
}

export const postingServiceClient = createPostingServiceClient();
