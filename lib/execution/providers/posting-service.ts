// Instagram, Facebook and TikTok through the posting service — TASKS-TEDI 144.
//
// Three providers over one client (lib/posting-service/client.ts), one per
// consent: instagram_service, facebook_service and tiktok_service. The engine stands in front
// of each exactly as it stands in front of Meta's own route: the recorded
// approval, the stop, SESSION_D_REAL_WRITES, watching mode, the ladder,
// ComplianceGate and the ledger have all passed before a call below is made.
//
// One post, in order:
//   preflight   reads only: the words and the media are the ones approved, the
//               media fits the platform, the account is this approval's and can
//               take a post now
//   claim       the item becomes `publishing`, carrying the exact request and
//               one key for it (ScaleX's own id for the post at the service)
//   sent_at     written down before the one call that can make anything public
//   create      the same request under the same key, three times at most. The
//               service answers a repeat with the first post, never a second
//   read        the service posts in its own time: the state is read, capped,
//               until there is a link, a refusal, or the next run takes over
//
// A create with no answer is looked up by ScaleX's own id and never sent
// again under another key. A create the service refused is a definite answer:
// nothing went out, and where the cause is a sign-in or the service itself
// the item goes back in the queue and waits.
//
// Reading back needs no connection: the ids are on the item. Taking a Facebook
// post down does, and only a post whose id ScaleX stored is ever named.
//
// No database here: lib/content/posting-service-publish.ts remembers.

import type {
  NewServicePost,
  PostingServiceClient,
  ServiceAccount,
  ServiceLeg,
  ServicePlatform,
  ServicePost,
} from "../../posting-service/client";
import {
  PostingServiceError,
  UnlabelledServicePostError,
  accountTrouble,
  postingServiceClient,
} from "../../posting-service/client";
import { PAUSED_WORK_SENTENCE } from "../meta-errors";
import type { PostingServiceProviderId } from "../posting-service-route";
import { POSTING_SERVICE_ROUTE, SERVICE_PROVIDER } from "../posting-service-route";
import { stalePublish } from "../stale";
import { ExecutionConnectionError } from "../verify";
import type { ExecutionContext, ExecutionProvider, HeldFor, PreflightRefusal } from "./fixture";
import type { PublishAttempt, PublishItem, PublishedPost, ReconcileOutcome } from "./meta";
import {
  IG_CAPTION_MAX,
  NOT_AS_APPROVED,
  PublishError,
  STOPPED_BEFORE_PUBLISH,
  StopError,
  approvedPublishHash,
  captionHash,
  mediaKindOf,
  publishCaption,
  publishOpFor,
} from "./meta";

import type { TikTokPostSettings } from "./tiktok";
import {
  TIKTOK_MAY_HAVE_POSTED,
  TIKTOK_NOT_AS_APPROVED,
  TIKTOK_NO_SETTINGS,
  TIKTOK_NO_UNDO,
  TIKTOK_TITLE_MAX,
  approvedTikTokHash,
} from "./tiktok";

/** Facebook's limit for a post's words, as the service documents it. */
export const FB_CAPTION_MAX = 63_206;
/** Reads of a post's state after it was sent, with backoff to 15 s: under two minutes. */
export const SERVICE_POLL_MAX = 10;
/** Reads of a take-down's state. */
export const TAKE_DOWN_POLL_MAX = 8;
/** A post the service doesn't know this long after it was sent was never taken. */
export const SERVICE_LOOKUP_GRACE_MS = 10 * 60_000;
/** The service tries an Instagram post that failed in passing three more times, over about nine hours. */
export const SERVICE_RETRY_WINDOW_MS = 10 * 3_600_000;
export const SERVICE_RETRIES_MAX = 3;
/** When the service can't take a post for a reason of its own, the next try waits this long. */
export const SERVICE_WAIT_MS = 60 * 60_000;

const NAME: Readonly<Record<ServicePlatform, string>> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};
const WHERE: Readonly<Record<Exclude<ServicePlatform, "tiktok">, string>> = {
  instagram: "the Instagram account",
  facebook: "the Page",
};
/** Where an approval keeps the account or Page it was given for. */
export const SERVICE_TARGET_KEY: Readonly<
  Record<ServicePlatform, "ig_user_id" | "page_id" | "open_id">
> = { instagram: "ig_user_id", facebook: "page_id", tiktok: "open_id" };

const NOTHING_SENT = "Nothing was sent.";
export const SERVICE_NEVER_SENT =
  "The run stopped before anything was sent. Nothing was published.";
export const serviceMayHavePosted = (p: ServicePlatform): string =>
  p === "tiktok"
    ? TIKTOK_MAY_HAVE_POSTED
    : `I may have posted this: check ${WHERE[p]}. The posting service didn't confirm it, and I won't post it again.`;
export const serviceStillGoing = (p: ServicePlatform): string =>
  `${NAME[p]} is still working on this post. ScaleX reads it again on its next run and doesn't post it twice.`;
/** TikTok's room for the day is used up: the service holds the post and sends it by itself. */
export const TIKTOK_DAY_FULL =
  "This account has reached TikTok's limit of videos for one day. This one goes out by itself when there is room.";
/** The settings say fewer people than this route can do: never widened behind the approval. */
export const TIKTOK_PUBLIC_ONLY =
  "TikTok posts made this way can be seen by everyone, and this one was set to fewer people. Nothing was sent. Choose again on Content, then approve it.";
export const serviceSignInEnded = (p: ServicePlatform): string =>
  `${NAME[p]} asks for a new sign-in, and nothing is posted there until then. Sign in again on Connected platforms.`;
export const SERVICE_BUSY =
  "The posting service isn't taking posts right now. Nothing was sent; it goes out on a later run.";
/** The service's plan, bill or key: nothing the owner can do, so it says who does. */
export const SERVICE_TEAM =
  "This post is waiting. ScaleX has to fix something on its side first. We've been told, and it goes out after that.";
export const serviceTakenBack = (p: ServicePlatform): string =>
  `ScaleX took this back before it went out, because you pressed stop or disconnected ${NAME[p]}. It isn't on ${NAME[p]}. To post it, plan it again.`;
const OTHER_ACCOUNT = (p: ServicePlatform): string =>
  `You approved this for a different ${NAME[p]} account than the one connected now. ${NOTHING_SENT} It needs approving again.`;
const RESTRICTED = (p: ServicePlatform): string =>
  `${NAME[p]} has limited this account, so it takes no posts from any app. Open ${NAME[p]} to see why, then plan this again. ${NOTHING_SENT}`;
const DUPLICATE = (p: ServicePlatform): string =>
  `The same words are already on ${NAME[p]}, or on their way there, so this wasn't sent. Change the words and approve it again.`;
const NOT_TAKEN = (p: ServicePlatform): string =>
  `${NAME[p]}'s posting service didn't take this post as it stands. ${NOTHING_SENT} Change the picture, the video or the words, then approve it again.`;

/** What the service says went wrong at the platform, as a sentence for the owner. */
export function failedSentence(p: ServicePlatform, category: string | null): string {
  switch (category) {
    case "user_content":
      return `${NAME[p]} didn't take the picture, the video or the words as they are. It isn't posted. Change them, then approve it again.`;
    case "user_abuse":
      return `${NAME[p]} turned this post down under its own rules. It isn't posted.`;
    case "platform_rejected":
      return `${NAME[p]} turned this post down. It isn't posted. Change the picture, the video or the words, then approve it again.`;
    case "account_issue":
      return `${NAME[p]} says something about the account has to be put right first. It isn't posted. Open ${NAME[p]} to see what it asks, then plan this again.`;
    case "platform_rate_limit":
    case "quota_exhausted":
      return `${NAME[p]} takes no more posts from this account for now. It isn't posted. Plan it for another day.`;
    default:
      return `${NAME[p]} didn't answer the posting service in time. It isn't posted. Plan it again.`;
  }
}

/* ── the credential: ids only ──────────────────────────────────────── */

/** What the encrypted secret of a connection through the service holds. No key, no Meta token. */
export interface PostingServiceCredential {
  v: 1;
  service: "zernio";
  platform: ServicePlatform;
  /** The business's profile at the service, and the account inside it. */
  profile_id: string;
  account_id: string;
  /** The platform's own id of the account or Page, when the service says it. */
  platform_user_id: string | null;
  username: string | null;
  display_name: string | null;
  profile_url: string | null;
  /** The areas the sign-in asked Meta for. */
  areas: string[];
  /**
   * The Page's number at Meta, where the business's own sign-in to the same
   * Page proved it (TASKS-TEDI 191). An ad runs as the Page by that number.
   */
  meta_page_id?: string;
}

export function parsePostingServiceCredential(secret: string): PostingServiceCredential {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(secret) as Record<string, unknown>;
  } catch {
    throw new ExecutionConnectionError("the stored connection can't be read: sign in again", 422);
  }
  const str = (k: string) => (typeof v[k] === "string" && v[k] !== "" ? (v[k] as string) : null);
  const page = str("meta_page_id");
  const platform = v["platform"];
  const profile_id = str("profile_id");
  const account_id = str("account_id");
  if (
    v["v"] !== 1 ||
    v["service"] !== "zernio" ||
    (platform !== "instagram" && platform !== "facebook" && platform !== "tiktok") ||
    profile_id === null ||
    account_id === null
  ) {
    throw new ExecutionConnectionError("the stored connection can't be read: sign in again", 422);
  }
  return {
    v: 1,
    service: "zernio",
    platform,
    profile_id,
    account_id,
    platform_user_id: str("platform_user_id"),
    username: str("username"),
    display_name: str("display_name"),
    profile_url: str("profile_url"),
    areas: Array.isArray(v["areas"])
      ? v["areas"].filter((a): a is string => typeof a === "string")
      : [],
    ...(page === null ? {} : { meta_page_id: page }),
  };
}

/** The id an approval names: the platform's own, so signing in to the same account again keeps it. */
export function serviceTargetId(
  c: Pick<PostingServiceCredential, "platform_user_id" | "account_id">,
): string {
  return c.platform_user_id ?? c.account_id;
}

/* ── what the database side does ───────────────────────────────────── */

/** publish_attempt for a post through the service: what was sent, under which key, and its id there. */
export interface ServicePublishAttempt extends PublishAttempt {
  /** ScaleX's own id for this post at the service, and the key of the create. */
  service_key?: string;
  /** The exact request, so a repeat is the same request. */
  request?: NewServicePost;
  service_post_id?: string;
}

export interface ServicePublishItem extends PublishItem {
  publish_attempt: ServicePublishAttempt | null;
  /** The picture or video is made with AI, or ScaleX doesn't know that it isn't. */
  media_is_ai: boolean;
  /** What was approved for a TikTok post beside its words and video. Null elsewhere. */
  tiktok_settings?: TikTokPostSettings | null;
}

export interface ServiceBackend {
  item(itemId: string, profileId: string): Promise<ServicePublishItem | null>;
  /** The live connection's ids, or the sentence saying why there is none. */
  credential(
    accountId: string,
    platform: ServicePlatform,
  ): Promise<PostingServiceCredential | { refused: string }>;
  claim(
    itemId: string,
    executionId: string | null,
    platform: ServicePlatform,
    attempt: ServicePublishAttempt,
  ): Promise<boolean>;
  note(itemId: string, attempt: ServicePublishAttempt): Promise<void>;
  published(item: ServicePublishItem, post: PublishedPost, accountId: string): Promise<void>;
  failed(itemId: string, sentence: string): Promise<void>;
  uncertain(itemId: string, sentence: string): Promise<void>;
  deferred(itemId: string, sentence: string): Promise<void>;
  /** publishing → queued while nothing was sent. */
  unclaim(itemId: string, sentence: string): Promise<void>;
  /** publishing → queued after the service said no, or took it back: nothing is or will be up. */
  recalled(itemId: string, sentence: string): Promise<void>;
  lapsed(itemId: string, sentence: string, accountId: string): Promise<void>;
  withdrawn(item: ServicePublishItem, platform: ServicePlatform, accountId: string): Promise<void>;
  /** The account needs a new sign-in: the connection pauses and its queued posts wait. */
  paused(accountId: string, platform: ServicePlatform, sentence: string): Promise<void>;
  /** The service refused for its plan, its bill or the key: kept, so ScaleX's team sees it. */
  team(accountId: string, error: PostingServiceError): Promise<void>;
}

/** A run that waits instead of ending (the engine: failed + held_for). */
export class ServiceHold extends Error {
  readonly retryable = false;
  readonly held_for: HeldFor;
  readonly retry_after_ms: number | null;
  constructor(held: HeldFor, message: string, retryAfterMs: number | null = null) {
    super(message);
    this.name = "ServiceHold";
    this.held_for = held;
    this.retry_after_ms = retryAfterMs;
  }
}

/* ── reading a post's state ────────────────────────────────────────── */

export type ServiceReading =
  | { kind: "live"; platform_post_id: string | null; url: string | null }
  /** `stoppable`: not handed to the platform yet, so taking it back is certain. */
  | { kind: "going"; stoppable: boolean; day_full?: true }
  | { kind: "held" }
  | { kind: "failed"; category: string | null; sign_in: boolean }
  | { kind: "cancelled" };

/** Pure: which of a post's destinations is the one this post was made for. */
function legOf(post: ServicePost, accountId: string | null): ServiceLeg | null {
  return post.legs.find((l) => l.account_id === accountId) ?? post.legs[0] ?? null;
}

/** Pure: what the service says about a post, in the few words that matter here. */
export function readService(
  post: ServicePost,
  args: { platform: ServicePlatform; account_id: string | null; sent_at: string; now: Date },
): ServiceReading {
  const leg = legOf(post, args.account_id);
  const status = leg?.status ?? post.status;
  if (status === "published") {
    // No link until TikTok has confirmed it: the daily read looks again.
    return {
      kind: "live",
      platform_post_id: leg?.platform_post_id ?? null,
      url: leg?.unconfirmed ? null : (leg?.url ?? null),
    };
  }
  if (status === "cancelled") return { kind: "cancelled" };
  if (leg?.hold) return { kind: "held" };
  // TikTok's room is used up for now: waiting, not failed, and it can still be taken back.
  if (leg?.deferral && status !== "failed") {
    return {
      kind: "going",
      stoppable: true,
      ...(leg.deferral === "tiktok_daily_cap" ? { day_full: true as const } : {}),
    };
  }
  if (status === "failed") {
    const category = leg?.error_category ?? null;
    // Instagram only: a failure in passing is tried again by the service itself.
    const passing =
      args.platform === "instagram" &&
      (category === null ||
        ["platform_error", "platform_rate_limit", "system_error", "unknown"].includes(category));
    const age = args.now.getTime() - Date.parse(args.sent_at);
    if (passing && (leg?.retries ?? 0) < SERVICE_RETRIES_MAX && age < SERVICE_RETRY_WINDOW_MS) {
      return { kind: "going", stoppable: true };
    }
    return { kind: "failed", category, sign_in: category === "auth_expired" };
  }
  return { kind: "going", stoppable: status !== "processing" && status !== "uploading" };
}

const itemIsVideo = (item: ServicePublishItem): boolean =>
  item.media_path !== null && mediaKindOf(item.media_path) === "video";

/** Pure: why this item doesn't fit the platform through this route, or null. */
export function serviceMisfit(platform: ServicePlatform, item: ServicePublishItem): string | null {
  const caption = publishCaption(item);
  if (platform === "tiktok") {
    if (!itemIsVideo(item)) return `TikTok needs a video, and this item has none. ${NOTHING_SENT}`;
    if (caption.length > TIKTOK_TITLE_MAX) {
      return `TikTok captions stop at ${TIKTOK_TITLE_MAX} characters, and this one is longer. ${NOTHING_SENT}`;
    }
    const settings = item.tiktok_settings ?? null;
    if (settings === null) return TIKTOK_NO_SETTINGS;
    if (settings.privacy_level !== "PUBLIC_TO_EVERYONE") return TIKTOK_PUBLIC_ONLY;
    return null;
  }
  if (platform === "instagram") {
    if (item.media_path === null) {
      return `Instagram needs a picture or a video, and this item has none. ${NOTHING_SENT}`;
    }
    if (caption.length > IG_CAPTION_MAX) {
      return `Instagram captions stop at ${IG_CAPTION_MAX} characters, and this one is longer. ${NOTHING_SENT}`;
    }
  } else if (caption.length > FB_CAPTION_MAX) {
    return `Facebook posts stop at ${FB_CAPTION_MAX} characters, and this one is longer. ${NOTHING_SENT}`;
  }
  if (item.media_path !== null && mediaKindOf(item.media_path) === null) {
    return `${NAME[platform]} doesn't take this kind of file. ${NOTHING_SENT}`;
  }
  // There is no separate field for a link through this route: it has to be in the words.
  if (item.media_path === null && item.link !== null && !caption.includes(item.link)) {
    return `The link for this post isn't in its words, and it can't be sent beside them this way. ${NOTHING_SENT} Put the link in the words and approve it again.`;
  }
  return null;
}

/* ── the provider ──────────────────────────────────────────────────── */

/** How a post stands after ScaleX looked, with the item already written to match. */
type Settled =
  | { kind: "found"; post: PublishedPost }
  | { kind: "uncertain"; sentence: string }
  | { kind: "not_sent"; sentence: string }
  | { kind: "waits"; held_for: "reconnect"; sentence: string };

export interface PostingServicePublishProvider extends ExecutionProvider {
  /** Read a `publishing` item back and record what is found. Never posts. */
  reconcile(params: Record<string, unknown>, ctx: ExecutionContext): Promise<ReconcileOutcome>;
}

export interface PostingServiceProviderOptions {
  client?: PostingServiceClient;
  backend?: ServiceBackend;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

interface PublishParams {
  item_id: string;
  target_id: string;
}

function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** (attempt - 1), 15_000);
}

export function createPostingServiceProvider(
  platform: ServicePlatform,
  options: PostingServiceProviderOptions = {},
): PostingServicePublishProvider {
  const client = options.client ?? postingServiceClient;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = options.now ?? (() => new Date());
  const loadBackend = async (): Promise<ServiceBackend> => {
    if (options.backend) return options.backend;
    // Loaded on first use, so the provider map stays importable without a database.
    const { dbPostingServiceBackend } = await import("../../content/posting-service-publish");
    return dbPostingServiceBackend();
  };
  const targetKey = SERVICE_TARGET_KEY[platform];

  function log(ctx: ExecutionContext, itemId: string, phase: string, outcome: string): void {
    console.log(
      JSON.stringify({
        event: "content_publish",
        route: POSTING_SERVICE_ROUTE,
        account_id: ctx.account_id,
        platform,
        item_id: itemId,
        execution_id: ctx.execution_id ?? null,
        attempt: ctx.attempt ?? null,
        phase,
        outcome,
      }),
    );
  }

  function publishParams(params: Record<string, unknown>): PublishParams {
    const itemId = params["item_id"];
    const target = params["target"] as Record<string, unknown> | null | undefined;
    const id = target?.[targetKey];
    if (typeof itemId !== "string" || params["platform"] !== platform) {
      throw new PublishError(`the publish plan isn't for ${NAME[platform]}: nothing was sent`);
    }
    if (typeof id !== "string" || id === "") {
      throw new PublishError("the publish plan names no Page or account: nothing was sent");
    }
    return { item_id: itemId, target_id: id };
  }

  async function liveCredential(
    b: ServiceBackend,
    accountId: string,
    targetId: string,
  ): Promise<PostingServiceCredential> {
    const cred = await b.credential(accountId, platform);
    if ("refused" in cred) throw new PublishError(cred.refused);
    if (cred.platform !== platform || serviceTargetId(cred) !== targetId) {
      throw new PublishError(OTHER_ACCOUNT(platform));
    }
    return cred;
  }

  /** The account as the service sees it now. Missing there = signed in again needed. */
  async function accountNow(cred: PostingServiceCredential): Promise<ServiceAccount | null> {
    const accounts = await client.accounts(cred.profile_id, platform);
    return accounts.find((a) => a.id === cred.account_id) ?? null;
  }

  /** Pure: the one op this item can go out as here, or null. */
  function opFor(item: ServicePublishItem): string | null {
    if (platform === "tiktok") return itemIsVideo(item) ? "publish_tiktok_video" : null;
    return publishOpFor(platform, item.media_path);
  }

  function expectOp(op: string, item: ServicePublishItem): string {
    const want = opFor(item);
    if (want === null || want !== op) {
      throw new PublishError(
        `This item can't go out as "${op}" on ${NAME[platform]}. ${NOTHING_SENT}`,
      );
    }
    return want;
  }

  /** Pure: what goes out is what was approved, TikTok's settings included. */
  function asApproved(item: ServicePublishItem): boolean {
    const now_would_go =
      platform === "tiktok"
        ? approvedTikTokHash({ ...item, tiktok_settings: item.tiktok_settings ?? null })
        : approvedPublishHash(item);
    return item.publish_approved_sha256 !== null && item.publish_approved_sha256 === now_would_go;
  }
  const notAsApproved = platform === "tiktok" ? TIKTOK_NOT_AS_APPROVED : NOT_AS_APPROVED;

  const misfit = (item: ServicePublishItem): string | null => serviceMisfit(platform, item);

  function mediaFor(item: ServicePublishItem): NewServicePost["media"] {
    if (item.media_path === null) return null;
    return {
      type: mediaKindOf(item.media_path) === "video" ? "video" : "image",
      url: item.media_path,
    };
  }

  /**
   * Take a post back that isn't on the platform. True = it is certain nothing
   * goes out; false = it is live, or the service didn't say.
   */
  async function takeBack(postId: string): Promise<boolean> {
    try {
      return (await client.postStop(postId)) === "gone";
    } catch {
      return false;
    }
  }

  /** Read a sent post and write down what it is. Never posts. */
  async function settle(
    b: ServiceBackend,
    item: ServicePublishItem,
    ctx: ExecutionContext,
    known: ServicePost | null = null,
  ): Promise<Settled> {
    const attempt = item.publish_attempt;
    const uncertain = async (sentence: string): Promise<Settled> => {
      await b.uncertain(item.id, sentence);
      return { kind: "uncertain", sentence };
    };
    const notSent = async (sentence: string): Promise<Settled> => {
      await b.failed(item.id, sentence);
      return { kind: "not_sent", sentence };
    };
    if (!attempt?.sent_at) return notSent(SERVICE_NEVER_SENT);

    let post = known;
    if (post === null) {
      try {
        if (attempt.service_post_id) post = await client.postRead(attempt.service_post_id);
        else if (attempt.service_key) post = await client.postFind(attempt.service_key);
      } catch {
        return uncertain(serviceMayHavePosted(platform));
      }
      if (post === null) {
        const age = now().getTime() - Date.parse(attempt.sent_at);
        // It was never given an id and the service doesn't know ScaleX's own:
        // the create didn't arrive. A post that had an id and is gone is unknown.
        return !attempt.service_post_id && age > SERVICE_LOOKUP_GRACE_MS
          ? notSent(`The post never reached the posting service. Nothing was published.`)
          : uncertain(serviceMayHavePosted(platform));
      }
    }
    if (attempt.service_post_id !== post.id) {
      attempt.service_post_id = post.id;
      await b.note(item.id, attempt);
    }

    const seen = {
      platform,
      account_id: attempt.request?.account_id ?? null,
      sent_at: attempt.sent_at,
      now: now(),
    };
    const reading = readService(post, seen);
    if (reading.kind === "live") {
      const found: PublishedPost = {
        platform,
        // The platform's own id can come later; the daily figures fill it in.
        platform_post_id: reading.platform_post_id ?? post.id,
        url: reading.url,
      };
      await b.published(item, found, ctx.account_id);
      return { kind: "found", post: found };
    }
    if (reading.kind === "cancelled") {
      return notSent(`This was taken back before it went out. It isn't on ${NAME[platform]}.`);
    }
    if (reading.kind === "going") {
      if (reading.stoppable && ctx.halted && (await ctx.halted())) {
        // Deleting a post already on its way doesn't stop it, and its link is
        // lost with it: read it once more, and leave one that has moved on.
        const latest = await client.postRead(post.id).catch(() => null);
        const still = latest === null ? null : readService(latest, seen);
        if (
          still === null ||
          !(still.kind === "held" || (still.kind === "going" && still.stoppable))
        )
          return uncertain(serviceStillGoing(platform));
        return (await takeBack(post.id))
          ? notSent(serviceTakenBack(platform))
          : uncertain(serviceMayHavePosted(platform));
      }
      return uncertain(reading.day_full ? TIKTOK_DAY_FULL : serviceStillGoing(platform));
    }
    // Held for the account, or refused by the platform: it is taken off the
    // service first, so nothing goes out later behind the owner's back.
    if (!(await takeBack(post.id))) return uncertain(serviceMayHavePosted(platform));
    if (reading.kind === "held" || reading.sign_in) {
      const sentence = serviceSignInEnded(platform);
      await b.recalled(item.id, sentence);
      await b.paused(ctx.account_id, platform, sentence);
      return { kind: "waits", held_for: "reconnect", sentence: PAUSED_WORK_SENTENCE.publish };
    }
    return notSent(failedSentence(platform, reading.category));
  }

  /** A settled post as the engine wants it: the post, or the error that says how the run ended. */
  function finish(settled: Settled, ctx: ExecutionContext, itemId: string): PublishedPost {
    log(ctx, itemId, "publish", settled.kind);
    if (settled.kind === "found") return settled.post;
    if (settled.kind === "waits") throw new ServiceHold(settled.held_for, settled.sentence);
    throw new PublishError(settled.sentence, settled.kind === "uncertain");
  }

  return {
    id: SERVICE_PROVIDER[platform],
    external: true,

    async staleApproval(_op, params, ctx, approval) {
      const sentence = stalePublish(approval, approval.now);
      if (sentence === null) return null;
      let p: PublishParams;
      try {
        p = publishParams(params);
      } catch {
        return null; // the pre-flight refuses a malformed plan by name
      }
      const item = await (await loadBackend()).item(p.item_id, ctx.profile_id);
      // In flight or done: a post that may be up is read back, never forgotten.
      if (!item || (item.status !== "drafted" && item.status !== "queued")) return null;
      return sentence;
    },

    async lapsed(_op, params, ctx, sentence) {
      const p = publishParams(params);
      await (await loadBackend()).lapsed(p.item_id, sentence, ctx.account_id);
      log(ctx, p.item_id, "stale", "lapsed");
    },

    async preflight(op, params, ctx): Promise<PreflightRefusal | null> {
      const b = await loadBackend();
      let p: PublishParams;
      try {
        p = publishParams(params);
      } catch (error) {
        return { code: "refused", message: (error as Error).message };
      }
      const item = await b.item(p.item_id, ctx.profile_id);
      if (!item)
        return { code: "refused", message: "the item to publish is gone: nothing was sent" };
      // Mid-flight or done: execute settles it (read back, or the stored result).
      if (item.status === "publishing" || item.status === "published") return null;
      if (item.status !== "drafted" && item.status !== "queued") {
        return {
          code: "refused",
          message: `it is ${item.status}, so it isn't published: nothing was sent`,
        };
      }
      const refuse = async (refusal: PreflightRefusal): Promise<PreflightRefusal> => {
        await b.deferred(item.id, refusal.message);
        log(ctx, item.id, "preflight", refusal.code);
        return refusal;
      };
      try {
        expectOp(op, item);
        if (!asApproved(item)) return refuse({ code: "refused", message: notAsApproved });
        const bad = misfit(item);
        if (bad !== null) return refuse({ code: "refused", message: bad });
        const cred = await liveCredential(b, ctx.account_id, p.target_id);
        const account = await accountNow(cred);
        // The same id there, and another account behind it: not the one approved.
        const behind = account?.platform_user_id ?? null;
        if (behind !== null && cred.platform_user_id !== null && behind !== p.target_id) {
          return refuse({ code: "refused", message: OTHER_ACCOUNT(platform) });
        }
        const trouble = account === null ? "reconnect" : accountTrouble(account);
        if (trouble === "reconnect") {
          await b.paused(ctx.account_id, platform, serviceSignInEnded(platform));
          log(ctx, item.id, "preflight", "paused");
          return { code: "refused", message: PAUSED_WORK_SENTENCE.publish };
        }
        if (trouble === "restricted") {
          return refuse({ code: "refused", message: RESTRICTED(platform) });
        }
        if (trouble === "read_only") return refuse({ code: "deferred", message: SERVICE_BUSY });
        return null;
      } catch (error) {
        if (error instanceof PostingServiceError) {
          if (error.kind === "team") await b.team(ctx.account_id, error);
          if (error.kind === "reconnect") {
            await b.paused(ctx.account_id, platform, serviceSignInEnded(platform));
            return { code: "refused", message: PAUSED_WORK_SENTENCE.publish };
          }
          return refuse({
            code: "deferred",
            message: error.kind === "team" ? SERVICE_TEAM : SERVICE_BUSY,
          });
        }
        if (error instanceof PublishError || error instanceof ExecutionConnectionError) {
          return refuse({ code: "refused", message: error.message });
        }
        throw error;
      }
    },

    async captureUndo(_op, params, ctx) {
      // Instagram and TikTok have no delete through the service: labelled so before approval.
      if (platform !== "facebook") return null;
      const p = publishParams(params);
      const item = await (await loadBackend()).item(p.item_id, ctx.profile_id);
      if (!item) throw new PublishError("the item to publish is gone: nothing was sent");
      return { platform, item_id: item.id, target: { [targetKey]: p.target_id } };
    },

    async execute(op, params, ctx) {
      const b = await loadBackend();
      const p = publishParams(params);
      const item = await b.item(p.item_id, ctx.profile_id);
      if (!item) throw new PublishError("the item to publish is gone: nothing was sent");
      if (item.status === "published" && item.platform_post_id !== null) {
        return {
          platform,
          platform_post_id: item.platform_post_id,
          url: item.platform_url,
        } satisfies PublishedPost;
      }
      // In flight from an earlier attempt or a run that died: read back, never send again.
      if (item.status === "publishing") return finish(await settle(b, item, ctx), ctx, item.id);
      if (item.status !== "drafted" && item.status !== "queued") {
        throw new PublishError(`it is ${item.status}, so it isn't published: nothing was sent`);
      }
      expectOp(op, item);
      if (!asApproved(item)) throw new PublishError(notAsApproved);
      const bad = misfit(item);
      if (bad !== null) throw new PublishError(bad);
      const cred = await liveCredential(b, ctx.account_id, p.target_id);

      const started = now();
      const key = `scalex-${item.id}-${started.getTime().toString(36)}`;
      const request: NewServicePost = {
        platform,
        account_id: cred.account_id,
        caption: publishCaption(item),
        media: mediaFor(item),
        media_is_ai: item.media_path !== null && item.media_is_ai,
        ...(platform === "tiktok" && item.tiktok_settings
          ? {
              tiktok: {
                allow_comment: item.tiktok_settings.allow_comment,
                allow_duet: item.tiktok_settings.allow_duet,
                allow_stitch: item.tiktok_settings.allow_stitch,
                brand_organic: item.tiktok_settings.brand_organic,
              },
            }
          : {}),
        external_id: key,
      };
      const attempt: ServicePublishAttempt = {
        started_at: started.toISOString(),
        caption_sha256: captionHash(request.caption),
        service_key: key,
        request,
      };
      if (!(await b.claim(item.id, ctx.execution_id ?? null, platform, attempt))) {
        throw new PublishError("the item changed before it could be sent: nothing was sent");
      }
      const sending: ServicePublishItem = {
        ...item,
        status: "publishing",
        publish_attempt: attempt,
      };
      if (ctx.halted && (await ctx.halted())) {
        await b.unclaim(item.id, STOPPED_BEFORE_PUBLISH);
        log(ctx, item.id, "publish", "halted");
        throw new StopError(STOPPED_BEFORE_PUBLISH);
      }
      attempt.sent_at = now().toISOString();
      await b.note(item.id, attempt);

      /** The service said no: nothing is up. The item goes back in the queue and the run waits. */
      const wait = async (held: HeldFor, sentence: string, ms: number | null = null) => {
        await b.recalled(item.id, sentence);
        log(ctx, item.id, "publish", `waits_${held}`);
        return new ServiceHold(held, sentence, ms);
      };
      const end = async (sentence: string) => {
        await b.failed(item.id, sentence);
        log(ctx, item.id, "publish", "refused");
        return new PublishError(sentence, false);
      };

      let post: ServicePost;
      try {
        post = await client.postCreate(request, key);
      } catch (error) {
        if (error instanceof UnlabelledServicePostError) throw await end(error.message);
        if (!(error instanceof PostingServiceError)) throw error;
        // An earlier try of this same request got no answer, so this one's
        // refusal doesn't say whether the first went through: look, never resend.
        if (error.unanswered) return finish(await settle(b, sending, ctx), ctx, item.id);
        switch (error.kind) {
          case "reconnect":
          case "not_found": {
            const held = await wait("reconnect", serviceSignInEnded(platform));
            await b.paused(ctx.account_id, platform, serviceSignInEnded(platform));
            throw new ServiceHold(held.held_for, PAUSED_WORK_SENTENCE.publish);
          }
          case "team":
            await b.team(ctx.account_id, error);
            throw await wait("remaining", SERVICE_TEAM, SERVICE_WAIT_MS);
          case "rate_limited":
          case "read_only":
            throw await wait("remaining", SERVICE_BUSY, error.retry_after_ms ?? SERVICE_WAIT_MS);
          case "restricted":
            throw await end(RESTRICTED(platform));
          case "duplicate": {
            // Only ScaleX's own post of this very item is taken as this post.
            const id = error.ids["existingPostId"];
            const existing = id ? await client.postRead(id).catch(() => null) : null;
            if (existing?.external_id?.startsWith(`scalex-${item.id}-`)) {
              post = existing;
              break;
            }
            throw await end(DUPLICATE(platform));
          }
          default:
            throw await end(NOT_TAKEN(platform));
        }
      }
      attempt.service_post_id = post.id;
      await b.note(item.id, attempt);

      // The service posts in its own time: read, capped. Never sent again.
      for (let read = 1; read <= SERVICE_POLL_MAX; read += 1) {
        const reading = readService(post, {
          platform,
          account_id: cred.account_id,
          sent_at: attempt.sent_at,
          now: now(),
        });
        // Waiting for tomorrow's room: reading it again in this run tells nothing new.
        if (reading.kind !== "going" || reading.day_full) break;
        if (reading.stoppable && ctx.halted && (await ctx.halted())) break;
        await sleep(backoffMs(read));
        try {
          post = (await client.postRead(post.id)) ?? post;
        } catch {
          // Not read this time; the next read, or the next run, says.
        }
      }
      return finish(await settle(b, sending, ctx, post), ctx, item.id);
    },

    async undo(_op, undoPayload, ctx) {
      if (platform === "tiktok") throw new PublishError(TIKTOK_NO_UNDO);
      if (platform === "instagram") {
        throw new PublishError(
          "Instagram doesn't let ScaleX delete a post made this way: delete it in the Instagram app.",
        );
      }
      const u = (undoPayload ?? {}) as {
        platform?: unknown;
        item_id?: unknown;
        target?: Record<string, unknown>;
      };
      const targetId = u.target?.[targetKey];
      if (
        u.platform !== platform ||
        typeof u.item_id !== "string" ||
        typeof targetId !== "string"
      ) {
        throw new PublishError("the stored undo names no post: nothing was deleted");
      }
      const b = await loadBackend();
      const item = await b.item(u.item_id, ctx.profile_id);
      if (!item) throw new PublishError("the item is gone: nothing was deleted");
      if (item.status === "withdrawn") return { withdrawn: item.platform_post_id, platform };
      if (item.status !== "published") {
        throw new PublishError(
          `only a published post can be withdrawn: this one is ${item.status}`,
        );
      }
      const byHand = `Delete it on the Page.`;
      const postId = item.publish_attempt?.service_post_id;
      const accountId = item.publish_attempt?.request?.account_id;
      if (!postId || !accountId) {
        throw new PublishError(`ScaleX has no id for this post at the posting service. ${byHand}`);
      }
      await liveCredential(b, ctx.account_id, targetId);
      const done = async () => {
        await b.withdrawn(item, platform, ctx.account_id);
        log(ctx, item.id, "undo", "withdrawn");
        return { withdrawn: item.platform_post_id, platform };
      };
      const isDown = (post: ServicePost | null): boolean => {
        const leg = post ? legOf(post, accountId) : null;
        return leg !== null && (leg.status === "cancelled" || leg.removed_at !== null);
      };
      try {
        const post = await client.postRead(postId);
        if (post === null) {
          throw new PublishError(`The posting service no longer has this post. ${byHand}`);
        }
        if (isDown(post)) return await done();
        let job = await client.postTakeDown({
          post_id: postId,
          platform,
          account_id: accountId,
          // One key per press: a press after a refusal asks Facebook again.
          key: `down-${item.id}-${now().getTime().toString(36)}`,
        });
        for (let read = 1; read <= TAKE_DOWN_POLL_MAX; read += 1) {
          if (job.status === "succeeded" || job.status === "failed") break;
          await sleep(backoffMs(read));
          job = await client.jobRead(job.id);
        }
        if (job.status === "succeeded" || isDown(await client.postRead(postId)))
          return await done();
        throw new PublishError(
          job.status === "failed"
            ? `Facebook didn't take this post down. ${byHand}`
            : "Facebook hasn't said yet whether the post is down. Press Withdraw again to see.",
        );
      } catch (error) {
        if (!(error instanceof PostingServiceError)) throw error;
        if (error.kind === "team") await b.team(ctx.account_id, error);
        throw new PublishError(
          error.kind === "refused" || error.kind === "reconnect" || error.kind === "not_found"
            ? `Facebook didn't take this post down. ${byHand}`
            : `The posting service didn't answer, so the post is still up. Press Withdraw again, or delete it on the Page.`,
        );
      }
    },

    async reconcile(params, ctx) {
      const b = await loadBackend();
      const p = publishParams(params);
      const item = await b.item(p.item_id, ctx.profile_id);
      if (!item) return { kind: "not_sent", sentence: "the item is gone" };
      if (item.status === "published" && item.platform_post_id !== null) {
        return {
          kind: "found",
          post: { platform, platform_post_id: item.platform_post_id, url: item.platform_url },
        };
      }
      if (item.status !== "publishing") {
        return { kind: "not_sent", sentence: `it is ${item.status}` };
      }
      const settled = await settle(b, item, ctx);
      log(ctx, item.id, "reconcile", settled.kind);
      return settled.kind === "waits"
        ? { kind: "not_sent", sentence: settled.sentence, held_for: settled.held_for }
        : settled;
    },
  };
}

export const instagramServiceExecutor = createPostingServiceProvider("instagram");
export const facebookServiceExecutor = createPostingServiceProvider("facebook");
export const tiktokServiceExecutor = createPostingServiceProvider("tiktok");

export const SERVICE_EXECUTORS: Readonly<
  Record<PostingServiceProviderId, PostingServicePublishProvider>
> = {
  instagram_service: instagramServiceExecutor,
  facebook_service: facebookServiceExecutor,
  tiktok_service: tiktokServiceExecutor,
};
