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
        "POST /v2/posts",
        "GET /v2/posts",
        "GET /v2/posts/{post_id}",
        "DELETE /v2/posts/{post_id}",
        "POST /v2/posts/{post_id}/platform-deletions",
        "GET /v2/jobs/{job_id}",
        "GET /v2/metrics/posts",
      ].sort(),
    );
  });

  it("asks for posting and figures, never messages, comments or ads", () => {
    expect([...POSTING_SERVICE_AREAS]).toEqual(["posting", "analytics"]);
    for (const r of Object.values(POSTING_SERVICE_REQUESTS)) {
      expect(r.path).not.toMatch(/message|inbox|comment|ads?\b|review|webhook/);
    }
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

  it("sends people only to the service's or Meta's own pages", () => {
    expect(signInUrl("https://zernio.com/connect/welcome?ticket=a")).not.toBeNull();
    expect(signInUrl("https://www.facebook.com/dialog/oauth")).not.toBeNull();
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
