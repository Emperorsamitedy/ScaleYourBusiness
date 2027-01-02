// The fence round the posting service (TASKS-TEDI 144): a fixed list of
// requests, one module that knows the address, a key that stays out of every
// log, and a post that can't leave without its label.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { postingServiceEnv } from "../env";
import type { NewServicePost, ServiceFetch } from "./client";
import {
  POSTING_SERVICE_AREAS,
  POSTING_SERVICE_NEEDED,
  POSTING_SERVICE_REQUESTS,
  PostingServiceError,
  UnlabelledServicePostError,
  classifyServiceFailure,
  createPostingServiceClient,
  newPostBody,
  servicePostViolation,
  signInUrl,
} from "./client";
import { FAKE_KEY, fakePostingService } from "./fake";

const POST: NewServicePost = {
  platform: "instagram",
  account_id: "acc_1",
  caption: "The soup is back.\n\nAI-generated video. Not real footage.",
  media: { type: "video", url: "https://blob.test.invalid/r/a.mp4" },
  media_is_ai: true,
  external_id: "scalex-item-1",
};

const noSleep = async () => undefined;
const answering = (steps: { status: number; body?: unknown }[]) => {
  const seen: { url: string; headers: Record<string, string>; body?: string }[] = [];
  const fetch: ServiceFetch = async (url, init) => {
    seen.push({ url, headers: init.headers, ...(init.body ? { body: init.body } : {}) });
    const step = steps[Math.min(seen.length, steps.length) - 1] as {
      status: number;
      body?: unknown;
    };
    if (step.status === 0) throw new Error(`network down for ${FAKE_KEY}`);
    return {
      status: step.status,
      header: () => null,
      text: async () => JSON.stringify(step.body ?? {}),
    };
  };
  return {
    seen,
    client: createPostingServiceClient({ fetch, sleep: noSleep, key: () => FAKE_KEY }),
  };
};

afterEach(() => vi.restoreAllMocks());

/** Every source file under these folders, tests left out. */
function sources(dirs: readonly string[]): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
      const path = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(path);
      else if (/\.[cm]?[jt]sx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(path);
    }
  };
  dirs.forEach(walk);
  return files;
}

describe("the fence", () => {
  it("holds the whole list of requests: another one fails here first", () => {
    expect(
      Object.values(POSTING_SERVICE_REQUESTS)
        .map((r) => `${r.method} ${r.path}`)
        .sort(),
    ).toEqual(
      [
        "POST /v2/profiles",
        "GET /v2/profiles",
        "POST /v2/connections",
        "GET /v2/connections/{connection_id}",
        "GET /v2/accounts",
        "DELETE /v2/accounts/{account_id}",
        "GET /v2/accounts/{account_id}/publishing-limits",
        "POST /v2/posts",
        "GET /v2/posts",
        "GET /v2/posts/{post_id}",
        "DELETE /v2/posts/{post_id}",
        "POST /v2/posts/{post_id}/platform-deletions",
        "GET /v2/jobs/{job_id}",
        "GET /v2/metrics/posts",
        // TASKS-TEDI 189, 190: the account, its comments and its messages.
        "GET /v2/accounts/{account_id}/health",
        "POST /v2/accounts/{account_id}/health-checks",
        "POST /v2/accounts/{account_id}/external-posts/syncs",
        "GET /v2/metrics/accounts",
        "GET /v2/metrics/insights",
        "GET /v2/comments/posts",
        "GET /v2/comments",
        "POST /v2/comments/{comment_id}/replies",
        "PATCH /v2/comments/{comment_id}",
        "DELETE /v2/comments/{comment_id}",
        "GET /v2/conversations",
        "GET /v2/conversations/{conversation_id}/messages",
        "POST /v2/messages",
        "DELETE /v2/conversations/{conversation_id}",
        "DELETE /v2/contacts/{contact_id}",
      ].sort(),
    );
  });

  it("four areas can be asked for and two are needed; ads, reviews and money are in no request", () => {
    expect([...POSTING_SERVICE_AREAS]).toEqual(["posting", "analytics", "comments", "messaging"]);
    expect([...POSTING_SERVICE_NEEDED]).toEqual(["posting", "analytics"]);
    for (const r of Object.values(POSTING_SERVICE_REQUESTS)) {
      expect(r.path).not.toMatch(/\bads?\b|reviews|webhooks|billing|telephony|commerce/);
    }
  });

  it("a sign-in says what it asks for: left short or with another area it never leaves", async () => {
    const f = fakePostingService();
    const start = (areas: readonly string[]) =>
      f.client.connectionStart({
        platform: "instagram",
        profile_id: "prof_1",
        redirect_url: "https://app.test/back",
        areas: areas as never,
      });
    for (const areas of [[], ["posting"], ["posting", "analytics", "ads"]]) {
      await expect(start(areas)).rejects.toThrow();
    }
    expect(f.calls).toHaveLength(0);
    await start(["posting", "analytics", "comments"]);
    expect(f.calls[0]!.body).toMatchObject({ scopes: ["posting", "analytics", "comments"] });
  });

  it("is the only module that names the service's address", () => {
    const named = sources(["lib", "app", "components", "scripts"]).filter((f) =>
      /api\.zernio\.com/.test(readFileSync(join(process.cwd(), f), "utf8")),
    );
    expect(named).toEqual(["lib/posting-service/client.ts", "lib/posting-service/fake.ts"].sort());
  });

  it("the client has one way out, and nothing else in the app reads the key", () => {
    const client = readFileSync(join(process.cwd(), "lib/posting-service/client.ts"), "utf8");
    expect(client.match(/\bfetch\(url\b/g)).toHaveLength(1);
    expect(client.match(/\bfetch\(/g)).toHaveLength(1);
    expect(client.match(/\bsend\(/g)).toHaveLength(1);
    const readers = sources(["lib", "app", "components", "scripts"]).filter((f) =>
      /(process\.env|env|source)(\.|\[")ZERNIO_API_KEY/.test(
        readFileSync(join(process.cwd(), f), "utf8"),
      ),
    );
    expect(readers).toEqual(["lib/env.ts"]);
  });

  it("the key is read in one place, and only as a server name", () => {
    expect(postingServiceEnv({})).toBeNull();
    expect(postingServiceEnv({ ZERNIO_API_KEY: "  " })).toBeNull();
    expect(postingServiceEnv({ ZERNIO_API_KEY: "k" })?.api_key).toBe("k");
    expect(postingServiceEnv({ NEXT_PUBLIC_ZERNIO_API_KEY: "k" })).toBeNull();
  });

  it("without the key nothing is sent at all", async () => {
    const fetch = vi.fn();
    const client = createPostingServiceClient({ fetch, sleep: noSleep, key: () => null });
    await expect(client.postRead("post_1")).rejects.toMatchObject({ kind: "team" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("an id that isn't an id never reaches an address", async () => {
    const f = fakePostingService();
    expect(await f.client.postRead("../accounts/acc_1")).toBeNull();
    expect(f.calls).toHaveLength(0);
  });

  it("sends people only to the service's, Meta's or TikTok's own pages", () => {
    expect(signInUrl("https://zernio.com/connect/welcome?ticket=a")).not.toBeNull();
    expect(signInUrl("https://www.facebook.com/dialog/oauth")).not.toBeNull();
    expect(signInUrl("https://www.tiktok.com/v2/auth/authorize/")).not.toBeNull();
    expect(signInUrl("https://tiktok.com.example.org/v2/auth")).toBeNull();
    expect(signInUrl("http://www.tiktok.com/v2/auth")).toBeNull();
    expect(signInUrl("http://zernio.com/connect")).toBeNull();
    expect(signInUrl("https://zernio.com.example.org/connect")).toBeNull();
    expect(signInUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("what is logged", () => {
  it("never the key, on any failure", async () => {
    const lines: string[] = [];
    for (const m of ["log", "warn", "error"] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    }
    const { client } = answering([{ status: 0 }]);
    const error = await client.postRead("post_1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PostingServiceError);
    expect(lines.length).toBeGreaterThan(0);
    expect([...lines, String(error), JSON.stringify(error)].join("\n")).not.toContain(FAKE_KEY);
  });
});

describe("retries", () => {
  it("a create that got no answer is sent again under the same key and body, three times at most", async () => {
    const { client, seen } = answering([{ status: 0 }]);
    await expect(client.postCreate(POST, "k1")).rejects.toMatchObject({ unanswered: true });
    expect(seen).toHaveLength(3);
    expect(new Set(seen.map((s) => s.headers["idempotency-key"]))).toEqual(new Set(["k1"]));
    expect(new Set(seen.map((s) => s.body)).size).toBe(1);
  });

  it("a refusal after a lost answer still says the first may have gone through", async () => {
    const { client } = answering([
      { status: 0 },
      { status: 422, body: { error: { code: "bad" } } },
    ]);
    await expect(client.postCreate(POST, "k1")).rejects.toMatchObject({
      kind: "refused",
      unanswered: true,
    });
  });

  it("a plain refusal is final, and a sign-in is never opened twice", async () => {
    const refused = answering([{ status: 422, body: { error: { code: "bad" } } }]);
    await expect(refused.client.postCreate(POST, "k1")).rejects.toMatchObject({
      unanswered: false,
    });
    expect(refused.seen).toHaveLength(1);
    const lost = answering([{ status: 0 }]);
    await expect(
      lost.client.connectionStart({
        platform: "instagram",
        profile_id: "prof_1",
        redirect_url: "https://app.test/back",
        areas: POSTING_SERVICE_NEEDED,
      }),
    ).rejects.toBeInstanceOf(PostingServiceError);
    expect(lost.seen).toHaveLength(1);
  });

  it("reads whose problem a refusal is", () => {
    const kind = (s: number, c: string | null) => classifyServiceFailure(s, c, "post_create");
    expect(kind(401, "invalid_credentials")).toBe("team");
    expect(kind(402, "payment_required")).toBe("team");
    expect(kind(409, "account_reconnect_required")).toBe("reconnect");
    expect(kind(409, "duplicate_content")).toBe("duplicate");
    expect(kind(503, null)).toBe("unavailable");
    expect(classifyServiceFailure(409, "invalid_resource_state", "post_stop")).toBe("live");
    // The team's bill under a code that means something else elsewhere.
    expect(kind(402, "invalid_resource_state")).toBe("team");
    expect(kind(412, "account_scope_missing")).toBe("reconnect");
    expect(kind(403, "account_not_enabled_for_posting")).toBe("read_only");
    // The platform's own answer, passed on: never "no such post", never the team's key.
    expect(kind(404, "platform_api_error")).toBe("refused");
    expect(kind(401, "platform_api_error")).toBe("refused");
    expect(kind(502, "platform_api_error")).toBe("unavailable");
  });

  it("a stop counts as done only when the service says the post is gone", async () => {
    const stop = (status: number, body: unknown) =>
      answering([{ status, body }]).client.postStop("post_1");
    expect(await stop(200, { id: "post_1", deleted: true })).toBe("gone");
    expect(await stop(404, { error: { code: "post_not_found" } })).toBe("gone");
    expect(await stop(200, { id: "post_1", deleted: false })).toBe("live");
    await expect(stop(404, { error: { code: "platform_api_error" } })).rejects.toMatchObject({
      kind: "refused",
    });
  });
});

describe("what a post carries", () => {
  it("the approved words, one account, now, and the AI label in the platform's own field", () => {
    expect(newPostBody(POST)).toEqual({
      content: POST.caption,
      mediaItems: [{ type: "video", url: "https://blob.test.invalid/r/a.mp4" }],
      platforms: [
        {
          platform: "instagram",
          accountId: "acc_1",
          platformOptions: { isAiGenerated: true },
        },
      ],
      publishNow: true,
      externalId: "scalex-item-1",
    });
    expect(servicePostViolation(newPostBody(POST))).toBeNull();
  });

  it("refuses a post without its label, for two accounts, or with another field", async () => {
    const body = newPostBody(POST);
    expect(servicePostViolation({ ...body, content: "The soup is back." })).toMatch(/label/);
    expect(
      servicePostViolation({
        ...body,
        platforms: [...(body["platforms"] as unknown[]), ...(body["platforms"] as unknown[])],
      }),
    ).toMatch(/one account/);
    expect(servicePostViolation({ ...body, firstComment: "hi" })).toMatch(/firstComment/);
    const f = fakePostingService();
    await expect(f.client.postCreate({ ...POST, caption: "No label" }, "k")).rejects.toBeInstanceOf(
      UnlabelledServicePostError,
    );
    expect(f.calls).toHaveLength(0);
  });
});

describe("what a TikTok post carries", () => {
  const TIKTOK: NewServicePost = {
    ...POST,
    platform: "tiktok",
    tiktok: { allow_comment: true, allow_duet: false, allow_stitch: false, brand_organic: true },
  };
  const options = (p: NewServicePost) =>
    (newPostBody(p)["platforms"] as { platformOptions: Record<string, unknown> }[])[0]!
      .platformOptions;
  const withOptions = (over: Record<string, unknown>) => {
    const body = newPostBody(TIKTOK);
    const [target] = body["platforms"] as Record<string, unknown>[];
    return {
      ...body,
      platforms: [{ ...target, platformOptions: { ...options(TIKTOK), ...over } }],
    };
  };

  it("public, every setting said, the AI label and the brand in TikTok's own fields", () => {
    expect(options(TIKTOK)).toEqual({
      privacyLevel: "PUBLIC_TO_EVERYONE",
      allowComment: true,
      allowDuet: false,
      allowStitch: false,
      contentPreviewConfirmed: true,
      expressConsentGiven: true,
      videoMadeWithAi: true,
      commercialContentType: "brand_organic",
    });
    expect(servicePostViolation(newPostBody(TIKTOK))).toBeNull();
    const own = {
      ...TIKTOK,
      media_is_ai: false,
      tiktok: { ...TIKTOK.tiktok!, brand_organic: false },
    };
    expect(options(own)).toMatchObject({ videoMadeWithAi: false, commercialContentType: "none" });
    expect(servicePostViolation(newPostBody(own))).toBeNull();
  });

  it("refuses one that isn't public, leaves a setting out, adds one, or isn't one video", async () => {
    expect(servicePostViolation(withOptions({ privacyLevel: "SELF_ONLY" }))).toMatch(/public/);
    expect(servicePostViolation(withOptions({ allowDuet: undefined }))).toMatch(/duet/);
    expect(servicePostViolation(withOptions({ videoMadeWithAi: undefined }))).toMatch(/AI/);
    expect(servicePostViolation(withOptions({ expressConsentGiven: false }))).toMatch(/agreed/);
    expect(servicePostViolation(withOptions({ commercialContentType: undefined }))).toMatch(
      /promotes/,
    );
    expect(servicePostViolation(withOptions({ draft: true }))).toMatch(/another option/);
    const body = newPostBody(TIKTOK);
    expect(servicePostViolation({ ...body, mediaItems: undefined })).toMatch(/one video/);
    expect(
      servicePostViolation({
        ...body,
        mediaItems: [{ type: "image", url: "https://a.test/a.jpg" }],
      }),
    ).toMatch(/one video/);
    // Without its settings it never leaves.
    const f = fakePostingService();
    await expect(f.client.postCreate({ ...POST, platform: "tiktok" }, "k")).rejects.toThrow();
    expect(f.calls).toHaveLength(0);
  });

  it("reads what the account has turned off, and that a post waits for room", async () => {
    const f = fakePostingService();
    const a = f.account({ platform: "tiktok", profileId: "prof_1" });
    f.state.limits = { allow_comment: true, allow_duet: false, allow_stitch: true };
    expect(await f.client.tiktokLimits(a.id)).toEqual({
      nickname: "Corner shop",
      comment_disabled: false,
      duet_disabled: true,
      stitch_disabled: false,
      max_video_duration_sec: 600,
    });
    f.state.legs = [{ status: "pending", deferral: "tiktok_daily_cap" }, { status: "published" }];
    const post = await f.client.postCreate({ ...TIKTOK, account_id: a.id }, "k");
    expect(post.legs[0]).toMatchObject({ status: "pending", deferral: "tiktok_daily_cap" });
    const read = (await f.client.postRead(post.id))!.legs[0]!;
    expect(read.deferral).toBeNull();
    expect(read.unconfirmed).toBe(false);
  });
});

describe("the account, its comments and its messages (TASKS-TEDI 189, 190)", () => {
  const comment = (account: string, n = 1) => `${account}:post_9:c_${n}`;
  const shop = () => {
    const f = fakePostingService();
    const mine = f.account({ platform: "instagram", profileId: "prof_a" });
    const other = f.account({ platform: "instagram", profileId: "prof_b" });
    for (const a of [mine, other]) {
      f.comments.push({
        id: comment(a.id),
        accountId: a.id,
        postId: "post_9",
        parentId: null,
        message: "Are you open on Sunday?",
        createdTime: "2027-01-01T08:00:00.000Z",
        from: { id: "p1", name: "A visitor" },
        isHidden: false,
      });
      f.conversations.push({
        id: `talk_${a.id}`,
        accountId: a.id,
        participantId: "p1",
        participantName: "A visitor",
        updatedAt: "2027-01-01T08:00:00.000Z",
        messages: [
          {
            id: `m_${a.id}`,
            direction: "incoming",
            message: "Hello",
            sentAt: "2027-01-01T08:00:00.000Z",
          },
        ],
      });
    }
    return { f, mine, other };
  };

  it("an answer that got no answer is never sent again, and says it may be up", async () => {
    const { f, mine } = shop();
    f.state.answers = ["lost", "lost"];
    await expect(
      f.client.commentReply({
        account_id: mine.id,
        comment_id: comment(mine.id),
        text: "Yes, from nine.",
        key: "k1",
      }),
    ).rejects.toMatchObject({ unanswered: true });
    expect(f.sent("POST", /\/replies$/)).toHaveLength(1);
    const { conversation } = await f.client.conversationMessages({
      account_id: mine.id,
      conversation_id: `talk_${mine.id}`,
    });
    await expect(
      f.client.messageSend({ conversation, text: "Hello!", key: "k2" }),
    ).rejects.toMatchObject({ unanswered: true });
    expect(f.calls.filter((c) => c.method === "POST" && c.path === "/v2/messages")).toHaveLength(1);
  });

  it("a page that isn't the service's answer is an unknown end, never a success", async () => {
    const { f, mine } = shop();
    const page: ServiceFetch = async (url, init) =>
      init.method === "POST"
        ? { status: 200, header: () => null, text: async () => "<html>Hello</html>" }
        : f.fetch(url, init);
    const client = createPostingServiceClient({ fetch: page, sleep: noSleep, key: () => FAKE_KEY });
    await expect(
      client.commentReply({
        account_id: mine.id,
        comment_id: comment(mine.id),
        text: "Yes",
        key: "k",
      }),
    ).rejects.toMatchObject({ unanswered: true });
    const { conversation } = await client.conversationMessages({
      account_id: mine.id,
      conversation_id: `talk_${mine.id}`,
    });
    await expect(client.messageSend({ conversation, text: "Yes", key: "k" })).rejects.toMatchObject(
      {
        unanswered: true,
      },
    );
  });

  it("hiding sends only that, and the words of an answer are all a send carries", async () => {
    const { f, mine } = shop();
    await f.client.commentHide({ account_id: mine.id, comment_id: comment(mine.id), hidden: true });
    expect(f.calls.at(-1)).toMatchObject({ method: "PATCH", body: { hidden: true } });
    expect(Object.keys(f.calls.at(-1)!.body!)).toEqual(["hidden"]);
    await f.client.commentReply({
      account_id: mine.id,
      comment_id: comment(mine.id),
      text: "Yes",
      key: "k",
    });
    expect(f.calls.at(-1)!.body).toEqual({ text: "Yes" });
    const { conversation } = await f.client.conversationMessages({
      account_id: mine.id,
      conversation_id: `talk_${mine.id}`,
    });
    await f.client.messageSend({ conversation, text: "Yes", key: "k" });
    expect(f.calls.at(-1)!.body).toEqual({
      conversationId: `talk_${mine.id}`,
      message: "Yes",
    });
  });

  it("a comment id that isn't one never leaves", async () => {
    const { f, mine } = shop();
    for (const comment_id of ["c_1", "../posts/post_1", `${mine.id}:post_9`, `${mine.id}:a:b:c`]) {
      await expect(
        f.client.commentReply({ account_id: mine.id, comment_id, text: "x", key: "k" }),
      ).rejects.toBeInstanceOf(PostingServiceError);
      await expect(
        f.client.commentRemoveOwn({ account_id: mine.id, comment_id }),
      ).rejects.toBeInstanceOf(PostingServiceError);
    }
    expect(f.calls).toHaveLength(0);
  });

  it("two businesses under one key: one's account with the other's comment or conversation is refused", async () => {
    const { f, mine, other } = shop();
    const theirs = { account_id: mine.id, comment_id: comment(other.id) };
    await expect(f.client.commentReply({ ...theirs, text: "x", key: "k" })).rejects.toThrow();
    await expect(f.client.commentHide({ ...theirs, hidden: true })).rejects.toThrow();
    await expect(f.client.commentRemoveOwn(theirs)).rejects.toThrow();
    await expect(
      f.client.postComments({
        account_id: mine.id,
        platform_post_id: "post_9",
        parent_comment_id: comment(other.id),
      }),
    ).rejects.toThrow();
    expect(f.calls).toHaveLength(0);
    const talk = { account_id: mine.id, conversation_id: `talk_${other.id}` };
    await expect(f.client.conversationMessages(talk)).rejects.toMatchObject({ kind: "not_found" });
    // Erasing one that isn't this account's erases nothing.
    await f.client.conversationErase(talk);
    expect(f.conversations).toHaveLength(2);
    // A conversation nobody has read under an account can't be written to.
    await expect(
      f.client.messageSend({ conversation: { ...talk }, text: "x", key: "k" }),
    ).rejects.toThrow();
    expect(f.calls.some((c) => c.path === "/v2/messages")).toBe(false);
  });

  it("more answers than came along: by the service's word, else by its own count", async () => {
    const read = async (over: Record<string, unknown>) => {
      const { client } = answering([
        {
          status: 200,
          body: {
            data: [
              {
                id: "acc_mine:post_9:c_1",
                message: "x",
                from: {},
                replies: [1, 2, 3].map((n) => ({ id: `acc_mine:post_9:r_${n}`, message: "y" })),
                ...over,
              },
            ],
            meta: { accountId: "acc_mine" },
          },
        },
      ]);
      const page = await client.postComments({
        account_id: "acc_mine",
        platform_post_id: "post_9",
      });
      return page.comments[0]?.more_replies;
    };
    // TikTok brings three and doesn't say there are five more.
    expect(await read({ replyCount: 8 })).toBe(true);
    expect(await read({ replyCount: 3 })).toBe(false);
    expect(await read({})).toBe(false);
    expect(await read({ replyCount: 3, repliesHasMore: true })).toBe(true);
    expect(await read({ replyCount: 8, repliesHasMore: false })).toBe(false);
  });

  it("an answer that names another account is thrown away", async () => {
    const other = "acc_other";
    const row = { accountId: other, id: "x", postId: "p", conversationId: "talk_1" };
    const from = { account_id: "acc_mine", from: "2026-12-01", to: "2026-12-31" };
    const reads: ((c: ReturnType<typeof createPostingServiceClient>) => Promise<unknown>)[] = [
      (c) => c.accountHealth({ account_id: "acc_mine", ask_platform: false }),
      (c) => c.accountPosts(from),
      (c) => c.accountFollowers(from),
      (c) => c.accountInsights({ ...from, metrics: ["reach"] }),
      (c) => c.followerGroups({ account_id: "acc_mine", breakdowns: ["country"] }),
      (c) => c.commentedPosts({ account_id: "acc_mine" }),
      (c) => c.postComments({ account_id: "acc_mine", platform_post_id: "post_9" }),
      (c) => c.conversations({ account_id: "acc_mine" }),
      (c) => c.conversationMessages({ account_id: "acc_mine", conversation_id: "talk_1" }),
    ];
    for (const read of reads) {
      const { client } = answering([
        { status: 200, body: { id: other, data: [row], meta: { accountId: other } } },
      ]);
      await expect(read(client)).rejects.toMatchObject({ code: "other_account" });
    }
  });

  it("no answer carries a person's words into an error or a log line", async () => {
    const lines: string[] = [];
    for (const m of ["log", "warn", "error"] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    }
    const { f, mine } = shop();
    f.state.answers = [{ status: 403, code: "not_thread_owner" }];
    const error = await f.client
      .commentReply({
        account_id: mine.id,
        comment_id: comment(mine.id),
        text: "private words",
        key: "k",
      })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: "other_app", unanswered: false });
    const all = [...lines, String(error), JSON.stringify(error)].join("\n");
    expect(all).not.toMatch(/private words|c_1|said by the fake/);
  });

  it("too few followers is its own answer, and what the service doesn't know isn't given", async () => {
    const { f, mine } = shop();
    await expect(
      f.client.followerGroups({ account_id: mine.id, breakdowns: ["country"] }),
    ).rejects.toMatchObject({ kind: "too_few" });
    mine.granted = null;
    expect(
      (await f.client.accountHealth({ account_id: mine.id, ask_platform: false })).areas,
    ).toBeNull();
    mine.granted = { posting: "granted", analytics: "granted", comments: "missing" };
    expect(
      (await f.client.accountHealth({ account_id: mine.id, ask_platform: true })).areas,
    ).toEqual({
      posting: "granted",
      analytics: "granted",
      comments: "missing",
      messaging: "unknown",
    });
  });

  it("signed out at the platform is said by the stored state and by the live check alike", async () => {
    const { f, mine } = shop();
    for (const out of [false, true]) {
      mine.needsReconnection = out;
      for (const ask_platform of [false, true]) {
        const health = await f.client.accountHealth({ account_id: mine.id, ask_platform });
        expect(health.needs_reconnection, String(ask_platform)).toBe(out);
      }
    }
  });

  it("whose problem each new refusal is", () => {
    const kind = (s: number, c: string, r: Parameters<typeof classifyServiceFailure>[2]) =>
      classifyServiceFailure(s, c, r);
    expect(kind(402, "message_allowance_exceeded", "message_send")).toBe("team");
    expect(kind(403, "not_thread_owner", "message_send")).toBe("other_app");
    expect(kind(400, "platform_limitation", "comment_hide")).toBe("not_possible");
    expect(kind(400, "tiktok_insufficient_followers", "account_insights")).toBe("too_few");
    // The same code ends a post's sign-in, and only says "not given" of a comment.
    expect(kind(412, "account_scope_missing", "post_create")).toBe("reconnect");
    expect(kind(412, "account_scope_missing", "comment_reply")).toBe("no_access");
  });
});
