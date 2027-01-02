// A posting service in memory, for tests — TASKS-TEDI 144. It answers in the
// shapes the documentation gives (specs/posting-service-v1.md) and refuses
// anything outside the fixed list, so a test that passes here made only the
// calls ScaleX is allowed.
//
// No network, no key. Nothing in the app imports it.

import type { ServiceFetch, ServicePlatform, ServiceRequestInit, ServiceResponse } from "./client";
import { createPostingServiceClient } from "./client";

export const FAKE_KEY = "zk-test-not-a-real-key";

type Json = Record<string, unknown>;

/** How one try of a create goes. "lost" = done there, but the answer never comes. */
export type CreateStep = "ok" | "lost" | "dropped" | { status: number; code: string | null };

export interface FakeLeg {
  status: string;
  category?: string;
  hold?: string;
  /** TikTok's room is used up: it waits at the service. */
  deferral?: string;
  /** Published, and the platform has given no link yet. */
  noUrl?: boolean;
  retries?: number;
}

export interface FakePost {
  id: string;
  externalId: string;
  body: Json;
  leg: FakeLeg;
  /** What the next reads answer, one each; the last one stays. */
  next: FakeLeg[];
  gone: boolean;
  down: boolean;
}

export interface FakeAccount {
  id: string;
  platform: ServicePlatform;
  profileId: string;
  platformUserId: string;
  username: string;
  areas: string[] | null;
  needsReconnection: boolean;
  platformStatus: string;
  /** What the person really gave, per area; left out = what was asked. Null = the service doesn't say. */
  granted?: Record<string, string> | null;
}

/** A post of the account as the service lists it, made there or by hand. */
export interface FakeAccountPost {
  accountId: string;
  /** The service's own id: only for a post made through it. */
  postId?: string | null;
  externalPostId?: string | null;
  platformPostId: string | null;
  publishedAt: string;
  lastSyncedAt?: string | null;
  isAd?: boolean;
  /** Left out = the service doesn't say. */
  isOwner?: boolean | null;
  metrics?: Json;
  /** The `post` object: content, mediaType, mediaItems, videoDurationSeconds. */
  post?: Json;
}

export interface FakeComment {
  id: string;
  accountId: string;
  postId: string;
  parentId: string | null;
  message: string;
  createdTime: string;
  from: { id?: string; name?: string; username?: string; isOwner?: boolean };
  isHidden: boolean;
}

export interface FakeMessage {
  id: string;
  direction: "incoming" | "outgoing";
  message: string | null;
  sentAt: string;
  sentVia?: string;
  senderId?: string;
  senderName?: string;
  attachments?: Json[];
  isDeleted?: boolean;
}

export interface FakeConversation {
  id: string;
  accountId: string;
  participantId: string;
  participantName: string | null;
  updatedAt: string;
  threadControl?: string;
  messages: FakeMessage[];
}

/** How one try of an answer goes. "lost" = it is up, but the service's answer never comes. */
export type AnswerStep = "ok" | "lost" | { status: number; code: string | null };

export interface FakeCall {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  body: Json | null;
}

export function fakePostingService() {
  const profiles: { id: string; externalId: string }[] = [];
  const accounts: FakeAccount[] = [];
  const connections = new Map<
    string,
    { id: string; status: string; body: Json; accountIds: string[]; error: string | null }
  >();
  const posts: FakePost[] = [];
  const byKey = new Map<string, FakePost>();
  const figures = new Map<string, Json>();
  const calls: FakeCall[] = [];
  const accountPosts: FakeAccountPost[] = [];
  /** accountId → one row a day, as /metrics/accounts and /metrics/insights answer. */
  const followers = new Map<string, { date: string; followers: number | null }[]>();
  const insights = new Map<string, { date: string; metrics: Json }[]>();
  const groups = new Map<string, { breakdown: string; dimension: string; value: number }[]>();
  const comments: FakeComment[] = [];
  const conversations: FakeConversation[] = [];
  const contacts: string[] = [];
  const state = {
    /** One step per reply or message, then "ok". */
    answers: [] as AnswerStep[],
    /** One path answers this instead: to fail a single kind of call. */
    downAt: null as { at: RegExp; status: number; code: string | null } | null,
    /** Accounts every call about answers this instead: one account broken, the others well. */
    downFor: new Map<string, { status: number; code: string | null }>(),
    /** Accounts a list can't read just now. */
    failedAccounts: [] as string[],
    /** Rows a page holds, whatever was asked for: to test pages with few rows. */
    page: 100,
    /** Where the next reading of conversations starts. */
    nextUpdatedSince: "2027-01-01T00:00:00.000Z",
    /** What a fetch of the newest posts ends as. */
    sync: "succeeded" as "succeeded" | "running" | "failed",
    demographicUnit: "count" as "count" | "share" | "percent",
    /** One step per create try, then "ok". */
    creates: [] as CreateStep[],
    /** How a new post moves: the answer to the create, then to each read. */
    legs: [{ status: "published" }] as FakeLeg[],
    /** Everything answers this instead, when set. */
    down: null as { status: number; code: string | null } | null,
    takeDown: "succeeded" as "succeeded" | "failed",
    /** What TikTok lets the account do with a video. */
    limits: { allow_comment: true, allow_duet: true, allow_stitch: true } as Record<
      string,
      boolean
    >,
    /** What an account removal's job says. */
    removal: "succeeded" as "succeeded" | "running",
  };
  let n = 0;
  // The service never gives two businesses the same id, and neither do two fakes on one database.
  const own = crypto.randomUUID().slice(0, 8);
  const id = (what: string) => `${what}_${own}_${(n += 1)}`;

  const answer = (status: number, body: unknown): ServiceResponse => ({
    status,
    header: () => null,
    text: async () => JSON.stringify(body),
  });
  const refuse = (status: number, code: string | null, details: Json = {}) =>
    answer(status, { error: { ...(code ? { code } : {}), message: "said by the fake", details } });

  const accountRow = (a: FakeAccount): Json => ({
    id: a.id,
    platform: a.platform,
    profileId: a.profileId,
    platformUserId: a.platformUserId,
    username: a.username,
    displayName: `The ${a.platform} of a test`,
    profileUrl: `https://www.${a.platform}.com/${a.username}`,
    status: a.needsReconnection ? "disconnected" : "connected",
    isActive: !a.needsReconnection,
    isEnabled: true,
    needsReconnection: a.needsReconnection,
    platformStatus: a.platformStatus,
    requestedScopeAreas: a.areas,
  });

  const postRow = (p: FakePost): Json => {
    const target = (p.body["platforms"] as Json[])[0] as Json;
    const live = p.leg.status === "published";
    return {
      id: p.id,
      status: p.leg.status,
      externalId: p.externalId,
      platforms: [
        {
          accountId: target["accountId"],
          platform: target["platform"],
          status: p.down ? "cancelled" : p.leg.status,
          platformPostId: live ? `live-${p.id}` : null,
          platformPostUrl:
            live && !p.leg.noUrl ? `https://www.${String(target["platform"])}.com/p/${p.id}` : null,
          publishRetries: p.leg.retries ?? 0,
          ...(p.leg.category ? { error: { category: p.leg.category } } : {}),
          ...(p.leg.noUrl ? { publicPostUnconfirmed: true } : {}),
          deferral: p.leg.deferral ? { reason: p.leg.deferral, queuePosition: 1 } : null,
          ...(p.leg.hold ? { hold: { reason: p.leg.hold } } : {}),
        },
      ],
    };
  };

  const fetch: ServiceFetch = async (url: string, init: ServiceRequestInit) => {
    const u = new URL(url);
    if (u.origin !== "https://api.zernio.com") throw new Error(`not the service: ${u.origin}`);
    const body = init.body === undefined ? null : (JSON.parse(init.body) as Json);
    calls.push({
      method: init.method,
      path: u.pathname,
      query: u.searchParams,
      headers: init.headers,
      body,
    });
    if (state.down) return refuse(state.down.status, state.down.code);
    const broken = state.downFor.get(u.searchParams.get("accountId") ?? "");
    if (broken) return refuse(broken.status, broken.code);
    if (state.downAt?.at.test(u.pathname)) return refuse(state.downAt.status, state.downAt.code);
    const key = init.headers["idempotency-key"];
    const at = `${init.method} ${u.pathname.replace(/^\/v2/, "")}`;
    const last = u.pathname.split("/").at(-1) as string;

    if (at === "GET /profiles") {
      const want = u.searchParams.get("externalId");
      return answer(200, { data: profiles.filter((p) => p.externalId === want) });
    }
    if (at === "POST /profiles") {
      const profile = { id: id("prof"), externalId: String(body?.["externalId"]) };
      profiles.push(profile);
      return answer(201, profile);
    }
    if (at === "POST /connections") {
      const c = {
        id: id("conn"),
        status: "awaiting_authorization",
        body: body as Json,
        accountIds: [] as string[],
        error: null as string | null,
      };
      connections.set(c.id, c);
      return answer(201, {
        id: c.id,
        platform: body?.["platform"],
        profileId: body?.["profileId"],
        status: c.status,
        accountIds: [],
        authUrl: `https://zernio.com/connect/welcome?ticket=${c.id}`,
      });
    }
    if (/^GET \/connections\/[^/]+$/.test(at)) {
      const c = connections.get(last);
      if (!c) return refuse(404, "resource_not_found");
      return answer(200, {
        id: c.id,
        platform: c.body["platform"],
        profileId: c.body["profileId"],
        status: c.status,
        accountIds: c.accountIds,
        error: c.error ? { code: c.error } : null,
      });
    }
    if (at === "GET /accounts") {
      return answer(200, {
        data: accounts
          .filter(
            (a) =>
              a.profileId === u.searchParams.get("profileId") &&
              a.platform === u.searchParams.get("platform"),
          )
          .map(accountRow),
      });
    }
    if (/^DELETE \/accounts\/[^/]+$/.test(at)) {
      const i = accounts.findIndex((a) => a.id === last);
      if (i === -1) return refuse(404, "resource_not_found");
      if (state.removal === "succeeded") accounts.splice(i, 1);
      return answer(202, {
        id: "job_remove",
        type: "account_disconnect",
        status: state.removal,
        ...(state.removal === "succeeded" ? { result: { purged: true } } : {}),
      });
    }
    if (/^GET \/accounts\/[^/]+\/publishing-limits$/.test(at)) {
      const a = accounts.find((x) => x.id === u.pathname.split("/").at(-2));
      if (!a) return refuse(404, "resource_not_found");
      if (a.platform !== "tiktok") return refuse(400, "invalid_request");
      return answer(200, {
        platform: "tiktok",
        canPostMore: true,
        creator: { nickname: "Corner shop", avatarUrl: null, isVerified: false },
        privacyLevels: [{ value: "PUBLIC_TO_EVERYONE", label: "Everyone" }],
        postingLimits: {
          maxVideoDurationSec: 600,
          interactionSettings: Object.fromEntries(
            Object.entries(state.limits).map(([k, enabled]) => [k, { enabled }]),
          ),
        },
      });
    }
    if (at === "POST /posts") {
      const held = key === undefined ? undefined : byKey.get(key);
      const step = state.creates.shift() ?? "ok";
      if (step === "dropped") throw new Error("socket hang up");
      if (typeof step === "object") return refuse(step.status, step.code);
      const post: FakePost = held ?? {
        id: id("post"),
        externalId: String(body?.["externalId"]),
        body: body as Json,
        leg: state.legs[0] as FakeLeg,
        next: state.legs.slice(1),
        gone: false,
        down: false,
      };
      if (!held) {
        posts.push(post);
        if (key !== undefined) byKey.set(key, post);
      }
      if (step === "lost") throw new Error("socket hang up");
      return answer(201, postRow(post));
    }
    if (at === "GET /posts") {
      const want = u.searchParams.get("externalId");
      return answer(200, {
        data: posts.filter((p) => p.externalId === want && !p.gone).map(postRow),
      });
    }
    if (/^POST \/posts\/[^/]+\/platform-deletions$/.test(at)) {
      const post = posts.find((p) => p.id === u.pathname.split("/").at(-2));
      if (!post) return refuse(404, "resource_not_found");
      if (body?.["platform"] !== "facebook") return refuse(400, "invalid_request");
      if (state.takeDown === "succeeded") post.down = true;
      return answer(202, { id: "job_down", type: "platform_deletion", status: state.takeDown });
    }
    if (/^(GET|DELETE) \/posts\/[^/]+$/.test(at)) {
      const post = posts.find((p) => p.id === last && !p.gone);
      if (!post) return refuse(404, "resource_not_found");
      if (init.method === "GET") {
        const next = post.next.shift();
        if (next) post.leg = next;
        return answer(200, postRow(post));
      }
      if (post.leg.status === "published") return refuse(409, "invalid_resource_state");
      post.gone = true;
      return answer(200, { deleted: true });
    }
    if (/^GET \/jobs\/[^/]+$/.test(at)) {
      if (last === "job_sync") return answer(200, { id: last, status: state.sync });
      return last === "job_remove"
        ? answer(200, { id: last, status: state.removal })
        : answer(200, { id: last, status: state.takeDown });
    }
    if (/^(GET \/accounts\/[^/]+\/health|POST \/accounts\/[^/]+\/health-checks)$/.test(at)) {
      const a = accounts.find((x) => x.id === u.pathname.split("/").at(-2));
      if (!a) return refuse(404, "account_not_found");
      const asked = a.areas;
      const scopeAreas =
        a.granted !== undefined
          ? a.granted
          : asked === null
            ? null
            : Object.fromEntries(
                ["posting", "analytics", "comments", "messaging", "ads"].map((x) => [
                  x,
                  asked.includes(x) ? "granted" : "not_requested",
                ]),
              );
      return answer(200, {
        id: a.id,
        platform: a.platform,
        status: a.needsReconnection ? "error" : "healthy",
        ...(init.method === "GET"
          ? { scopeAreas, needsReconnect: a.needsReconnection }
          : {
              tokenStatus: { valid: !a.needsReconnection },
              permissions: { canPost: !a.needsReconnection, scopeAreas },
            }),
        issues: [],
      });
    }
    if (/^POST \/accounts\/[^/]+\/external-posts\/syncs$/.test(at)) {
      if (!accounts.some((x) => x.id === u.pathname.split("/").at(-3))) {
        return refuse(404, "account_not_found");
      }
      return answer(202, { id: "job_sync", type: "external_posts_sync", status: "queued" });
    }
    /** Rows of a list, one page at a time; the cursor is only the place to go on. */
    const paged = (rows: readonly Json[], more: Json = {}) => {
      const from = Number((u.searchParams.get("cursor") ?? "at-0").replace("at-", ""));
      const size = Math.min(Number(u.searchParams.get("limit") ?? "50"), state.page);
      const next = from + size < rows.length ? `at-${from + size}` : null;
      return answer(200, {
        data: rows.slice(from, from + size),
        pagination: { nextCursor: next, hasMore: next !== null },
        meta: { failedAccounts: state.failedAccounts.map((accountId) => ({ accountId })) },
        ...more,
      });
    };
    const of = u.searchParams.get("accountId");
    const within = (day: string) =>
      day.slice(0, 10) >= (u.searchParams.get("fromDate") ?? "0000") &&
      day.slice(0, 10) <= (u.searchParams.get("toDate") ?? "9999");
    if (at === "GET /metrics/posts" && of !== null) {
      return paged(
        accountPosts
          .filter((p) => p.accountId === of && within(p.publishedAt))
          .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
          .map((p) => ({
            postId: p.postId ?? null,
            externalPostId: p.externalPostId ?? null,
            accountId: p.accountId,
            platformPostId: p.platformPostId,
            platformPostUrl: p.platformPostId ? `https://posts.test/${p.platformPostId}` : null,
            publishedAt: p.publishedAt,
            lastSyncedAt: p.lastSyncedAt === undefined ? p.publishedAt : p.lastSyncedAt,
            syncStatus: p.lastSyncedAt === null ? "pending" : "synced",
            isAd: p.isAd ?? false,
            isOwner: p.isOwner ?? null,
            metrics: p.metrics ?? {},
            post: p.post ?? { content: "Made by hand", mediaType: "image", mediaItems: [] },
          })),
      );
    }
    if (at === "GET /metrics/accounts") {
      return paged(
        (followers.get(of ?? "") ?? [])
          .filter((r) => within(r.date))
          .map((r) => ({ date: r.date, accountId: of, metrics: { followers: r.followers } })),
      );
    }
    if (at === "GET /metrics/insights") {
      const platform = accounts.find((a) => a.id === of)?.platform;
      if (u.searchParams.get("groupBy") === "demographic") {
        const asked = (u.searchParams.get("breakdown") ?? "").split(",");
        const rows = groups.get(of ?? "");
        if (!rows) return refuse(400, `${platform}_insufficient_followers`);
        return answer(200, {
          data: rows
            .filter((r) => asked.includes(r.breakdown))
            .map((r) => ({
              date: "2027-01-01",
              breakdown: r.breakdown,
              dimension: r.dimension,
              metrics: { follower_demographics: r.value },
            })),
          meta: { accountId: of, units: { follower_demographics: state.demographicUnit } },
        });
      }
      const asked = (u.searchParams.get("metrics") ?? "").split(",");
      return answer(200, {
        data: (insights.get(of ?? "") ?? [])
          .filter((r) => within(r.date))
          .map((r) => ({
            date: r.date,
            metrics: Object.fromEntries(
              Object.entries(r.metrics).filter(([name]) => asked.includes(name)),
            ),
          })),
        meta: { accountId: of },
      });
    }
    const commentRow = (c: FakeComment): Json => {
      const answers = comments.filter((x) => x.parentId === c.id);
      return {
        id: c.id,
        platformCommentId: c.id.split(":").at(-1),
        message: c.message,
        createdTime: c.createdTime,
        from: c.from,
        isHidden: c.isHidden,
        canReply: true,
        canHide: true,
        parentId: c.parentId,
        replies: answers.map(commentRow),
        repliesHasMore: false,
      };
    };
    if (at === "GET /comments/posts") {
      const own = comments.filter((c) => c.accountId === of);
      return paged(
        [...new Set(own.map((c) => c.postId))].map((post) => ({
          id: post,
          accountId: of,
          content: "A post with comments",
          createdTime: "2026-12-30T10:00:00.000Z",
          permalink: `https://posts.test/${post}`,
          commentCount: own.filter((c) => c.postId === post && c.parentId === null).length,
        })),
      );
    }
    if (at === "GET /comments") {
      const post = u.searchParams.get("postId");
      const parent = u.searchParams.get("parentCommentId");
      return paged(
        comments
          .filter((c) => c.accountId === of && c.postId === post && c.parentId === parent)
          .map(commentRow),
        { meta: { lastUpdated: "2027-01-01T09:55:00.000Z" } },
      );
    }
    if (/^POST \/comments\/[^/]+\/replies$/.test(at)) {
      const parent = decodeURIComponent(u.pathname.split("/").at(-2) as string);
      const to = comments.find((c) => c.id === parent);
      if (!to) return refuse(404, "comment_not_found");
      const step = state.answers.shift() ?? "ok";
      if (typeof step === "object") return refuse(step.status, step.code);
      const made = {
        ...to,
        id: `${to.accountId}:${to.postId}:${id("reply")}`,
        parentId: to.id,
        message: String(body?.["text"]),
        createdTime: new Date().toISOString(),
        from: { isOwner: true },
        isHidden: false,
      };
      comments.push(made);
      if (step === "lost") throw new Error("socket hang up");
      return answer(201, { id: made.id, platformCommentId: made.id.split(":").at(-1) });
    }
    if (/^(PATCH|DELETE) \/comments\/[^/]+$/.test(at)) {
      const i = comments.findIndex((c) => c.id === decodeURIComponent(last));
      const c = comments[i];
      if (!c) return refuse(404, "comment_not_found");
      if (init.method === "DELETE") comments.splice(i, 1);
      else c.isHidden = body?.["hidden"] === true;
      return answer(200, { id: c.id });
    }
    if (at === "GET /conversations") {
      const since = u.searchParams.get("updatedSince");
      return paged(
        conversations
          .filter((c) => c.accountId === of && (since === null || c.updatedAt >= since))
          .sort((a, b) =>
            since === null
              ? b.updatedAt.localeCompare(a.updatedAt)
              : a.updatedAt.localeCompare(b.updatedAt),
          )
          .map((c) => ({
            id: c.id,
            accountId: c.accountId,
            participantId: c.participantId,
            participantName: c.participantName,
            lastMessage: c.messages.at(-1)?.message ?? null,
            updatedAt: c.updatedAt,
            updatedTime: c.updatedAt,
            ...(c.threadControl ? { threadControl: c.threadControl } : {}),
          })),
        since === null ? {} : { sync: { nextUpdatedSince: state.nextUpdatedSince } },
      );
    }
    if (/^GET \/conversations\/[^/]+\/messages$/.test(at)) {
      const c = conversations.find(
        (x) => x.id === u.pathname.split("/").at(-2) && (of === null || x.accountId === of),
      );
      if (!c) return refuse(404, "conversation_not_found");
      return paged(
        [...c.messages]
          .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
          .map((m) => ({ ...m, conversationId: c.id, accountId: c.accountId })),
      );
    }
    if (at === "POST /messages") {
      const c = conversations.find((x) => x.id === body?.["conversationId"]);
      if (!c) return refuse(404, "conversation_not_found");
      const step = state.answers.shift() ?? "ok";
      if (typeof step === "object") return refuse(step.status, step.code);
      const made: FakeMessage = {
        id: id("mid"),
        direction: "outgoing",
        message: String(body?.["message"]),
        sentAt: new Date().toISOString(),
        sentVia: "api",
      };
      c.messages.push(made);
      c.updatedAt = made.sentAt;
      if (step === "lost") throw new Error("socket hang up");
      return answer(200, { conversationId: c.id, messageId: made.id });
    }
    if (/^DELETE \/conversations\/[^/]+$/.test(at)) {
      const i = conversations.findIndex((c) => c.id === last && c.accountId === of);
      if (i === -1) return refuse(404, "conversation_not_found");
      const [gone] = conversations.splice(i, 1);
      return answer(200, { id: last, deleted: true, deletedMessages: gone?.messages.length });
    }
    if (/^DELETE \/contacts\/[^/]+$/.test(at)) {
      const i = contacts.indexOf(last);
      if (i === -1) return refuse(404, "resource_not_found");
      contacts.splice(i, 1);
      return answer(200, { id: last, deleted: true });
    }
    if (at === "GET /metrics/posts") {
      const ids = (u.searchParams.get("postId") ?? "").split(",");
      return answer(200, {
        data: ids.flatMap((i) => figures.get(i) ?? []),
        meta: { missingIds: [] },
      });
    }
    throw new Error(`the fake has no such request: ${at}`);
  };

  /** Make an account at the service, as a finished sign-in does. */
  function account(over: Partial<FakeAccount> & Pick<FakeAccount, "platform" | "profileId">) {
    const row: FakeAccount = {
      id: id("acc"),
      platformUserId: {
        instagram: "17841400000000001",
        facebook: "100000000000001",
        tiktok: "open-id-of-a-test",
      }[over.platform],
      username: "corner_shop",
      areas: ["posting", "analytics"],
      needsReconnection: false,
      platformStatus: "active",
      ...over,
    };
    accounts.push(row);
    return row;
  }

  /** The person finished the sign-in window: the newest connection ends `connected`. */
  function finishSignIn(over: Partial<FakeAccount> = {}) {
    const c = [...connections.values()].at(-1);
    if (!c) throw new Error("no sign-in was started");
    // Signing in to the account that asked for it again keeps its id there; another one is new.
    const again = accounts.find(
      (a) =>
        a.id === c.body["reconnectAccountId"] &&
        (over.platformUserId === undefined || over.platformUserId === a.platformUserId),
    );
    const areas = (c.body["scopes"] as string[]) ?? null;
    const row = again
      ? Object.assign(again, { areas, needsReconnection: false }, over)
      : account({
          platform: c.body["platform"] as FakeAccount["platform"],
          profileId: String(c.body["profileId"]),
          areas,
          ...over,
        });
    c.status = "connected";
    c.accountIds = [row.id];
    return row;
  }

  /** The person closed the window, or the platform refused. */
  function endSignIn(status: "failed" | "expired", error: string | null) {
    const c = [...connections.values()].at(-1);
    if (!c) throw new Error("no sign-in was started");
    c.status = status;
    c.error = error;
  }

  return {
    fetch,
    client: createPostingServiceClient({
      fetch,
      sleep: async () => undefined,
      key: () => FAKE_KEY,
    }),
    calls,
    profiles,
    accounts,
    connections,
    posts,
    figures,
    accountPosts,
    followers,
    insights,
    groups,
    comments,
    conversations,
    contacts,
    state,
    account,
    finishSignIn,
    endSignIn,
    /** Requests of one kind, by method and the start of the path. */
    sent: (method: string, path: string | RegExp) =>
      calls.filter(
        (c) =>
          c.method === method &&
          (typeof path === "string" ? c.path === `/v2${path}` : path.test(c.path)),
      ),
  };
}

export type FakePostingService = ReturnType<typeof fakePostingService>;
