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
}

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
  const state = {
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
  const id = (what: string) => `${what}_${(n += 1)}`;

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
      return last === "job_remove"
        ? answer(200, { id: last, status: state.removal })
        : answer(200, { id: last, status: state.takeDown });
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
    const row = account({
      platform: c.body["platform"] as FakeAccount["platform"],
      profileId: String(c.body["profileId"]),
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
