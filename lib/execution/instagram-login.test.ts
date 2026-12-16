// Instagram's own sign-in (2026-12-15, specs/instagram-login-api-v1.md).
// No database and no network: the pure pieces of the flow, the provider's
// parsing, the Graph fence for graph.instagram.com, and the publish
// provider's refusals. Each rule has a passing and a failing case.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

// The pure pieces only: the module's database is never reached here.
vi.mock("../../db", () => ({ db: {} }));
import {
  INSTAGRAM_PHRASE,
  INSTAGRAM_LOGIN_TTL_MS,
  buildInstagramAuthorizeUrl,
  instagramPhraseMatches,
  instagramReturnUrl,
  instagramScopeParam,
  signInstagramState,
  verifyInstagramState,
} from "./instagram-login";
import type { InstagramLoginState, InstagramLoginError } from "./instagram-login";
import {
  INSTAGRAM_GRAPH_ORIGIN,
  INSTAGRAM_LOGIN_NO_UNDO,
  INSTAGRAM_LOGIN_REQUESTS,
  createInstagramLoginPublish,
  originFor,
} from "./providers/meta";
import {
  INSTAGRAM_AUTHORIZE_URL,
  INSTAGRAM_LOGIN_CALLS,
  cleanCode,
  createInstagramCalls,
  credentialFromGrant,
  parseCodeExchange,
  permissionList,
  refreshDue,
} from "./providers/instagram";
import type { InstagramFetch } from "./providers/instagram";
import { phraseHash } from "./meta-login";
import { EXECUTION_SCOPE_REGISTRY } from "./scopes";

beforeAll(() => {
  process.env.COOKIE_SECRET ??= "test-cookie-secret-for-instagram-login-tests-0123456789";
});

const ACCOUNT = "acct-1";
const NOW = new Date("2026-12-15T12:00:00Z");

/** A state as startInstagramLogin signs it, with the real phrase hash. */
function goodState(over: Partial<InstagramLoginState> = {}): InstagramLoginState {
  return {
    v: 1,
    account_id: ACCOUNT,
    profile_id: "profile-1",
    nonce: "nonce-abc",
    phrase_hash: realPhraseHash,
    issued_at: NOW.getTime(),
    ...over,
  };
}

const realPhraseHash = phraseHash(INSTAGRAM_PHRASE);

describe("the consent phrase", () => {
  it("matches typed as shown, ignoring case and surrounding space; anything else doesn't", () => {
    expect(instagramPhraseMatches("allow instagram posting")).toBe(true);
    expect(instagramPhraseMatches("  Allow Instagram Posting ")).toBe(true);
    expect(instagramPhraseMatches("allow publishing")).toBe(false);
    expect(instagramPhraseMatches("")).toBe(false);
  });
});

describe("the signed state", () => {
  it("round-trips for this account, its nonce, inside ten minutes", () => {
    const token = signInstagramState(goodState());
    const state = verifyInstagramState(token, {
      nonceCookie: "nonce-abc",
      accountId: ACCOUNT,
      now: NOW,
    });
    expect(state.profile_id).toBe("profile-1");
  });

  it("refuses a tampered body, a wrong nonce, an old state, another account", () => {
    const token = signInstagramState(goodState());
    const [body, mac] = token.split(".");
    const forged = `${Buffer.from(JSON.stringify({ ...goodState(), account_id: "other" })).toString("base64url")}.${mac}`;
    const reasonOf = (fn: () => unknown) => {
      try {
        fn();
        return "passed";
      } catch (error) {
        return (error as InstagramLoginError).reason;
      }
    };
    expect(body).toBeTruthy();
    expect(
      reasonOf(() =>
        verifyInstagramState(forged, { nonceCookie: "nonce-abc", accountId: ACCOUNT, now: NOW }),
      ),
    ).toBe("start_again");
    expect(
      reasonOf(() =>
        verifyInstagramState(token, { nonceCookie: "other", accountId: ACCOUNT, now: NOW }),
      ),
    ).toBe("start_again");
    expect(
      reasonOf(() =>
        verifyInstagramState(token, {
          nonceCookie: "nonce-abc",
          accountId: ACCOUNT,
          now: new Date(NOW.getTime() + INSTAGRAM_LOGIN_TTL_MS + 1000),
        }),
      ),
    ).toBe("start_again");
    expect(
      reasonOf(() =>
        verifyInstagramState(token, { nonceCookie: "nonce-abc", accountId: "acct-2", now: NOW }),
      ),
    ).toBe("foreign");
    expect(
      reasonOf(() => verifyInstagramState(null, { nonceCookie: "x", accountId: ACCOUNT })),
    ).toBe("start_again");
  });
});

describe("the authorize URL", () => {
  it("asks Instagram itself for exactly the registry's two scopes, its own sign-in forced, no Facebook", () => {
    const url = new URL(
      buildInstagramAuthorizeUrl({
        appId: "123",
        redirectUri: "https://syb-kappa.vercel.app/api/connections/instagram/callback",
        state: "s.t",
      }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(INSTAGRAM_AUTHORIZE_URL);
    expect(url.searchParams.get("scope")).toBe(
      "instagram_business_basic,instagram_business_content_publish",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("force_reauth")).toBe("true");
    expect(url.searchParams.get("enable_fb_login")).toBe("false");
    expect(url.searchParams.get("client_id")).toBe("123");
  });

  it("refuses a scope list that isn't exactly the registry's", () => {
    expect(() => instagramScopeParam(["instagram_business_basic"])).toThrow();
    expect(() =>
      instagramScopeParam([
        "instagram_business_basic",
        "instagram_business_content_publish",
        "instagram_business_manage_messages",
      ]),
    ).toThrow();
  });

  it("returns to Connections with a closed set of outcomes", () => {
    const url = new URL(instagramReturnUrl("https://x.test", { kind: "connected" }));
    expect(url.pathname).toBe("/connections");
    expect(url.searchParams.get("instagram")).toBe("connected");
    const failed = new URL(
      instagramReturnUrl("https://x.test", { kind: "failed", reason: "not_professional" }),
    );
    expect(failed.searchParams.get("instagram")).toBe("error");
    expect(failed.searchParams.get("reason")).toBe("not_professional");
  });
});

describe("the provider's parsing", () => {
  it("reads the code exchange wrapped in data[] or not; refuses a missing token", () => {
    const wrapped = parseCodeExchange({
      data: [
        {
          access_token: "tok",
          user_id: 17841400000,
          permissions: "instagram_business_content_publish,instagram_business_basic",
        },
      ],
    });
    expect(wrapped).toEqual({
      access_token: "tok",
      user_id: "17841400000",
      permissions: ["instagram_business_basic", "instagram_business_content_publish"],
    });
    expect(parseCodeExchange({ access_token: "t2", user_id: "9", permissions: [] }).user_id).toBe(
      "9",
    );
    expect(() => parseCodeExchange({ data: [{ user_id: 1 }] })).toThrow();
    expect(() => parseCodeExchange({ access_token: "has space" })).toThrow();
  });

  it("strips the #_ Instagram appends to the code; leaves a clean code alone", () => {
    expect(cleanCode("abc#_")).toBe("abc");
    expect(cleanCode("abc")).toBe("abc");
  });

  it("dedupes and sorts permissions from a string or an array", () => {
    expect(permissionList("b, a,a")).toEqual(["a", "b"]);
    expect(permissionList(["b", 3, "a"])).toEqual(["a", "b"]);
    expect(permissionList(undefined)).toEqual([]);
  });

  it("refreshes only after a day and with under 45 days left", () => {
    const day = 86_400_000;
    const t = NOW.getTime();
    expect(refreshDue({ issued_at: t - 20 * day, expires_at: t + 40 * day }, NOW)).toBe(true);
    expect(refreshDue({ issued_at: t - 2 * 3_600_000, expires_at: t + 40 * day }, NOW)).toBe(false);
    expect(refreshDue({ issued_at: t - 2 * day, expires_at: t + 58 * day }, NOW)).toBe(false);
  });

  it("stores a grant only when its scopes are exactly the consent's", () => {
    const base = { access_token: "t", expires_at: 1, ig_user_id: "1", username: "shop", now: NOW };
    expect(
      credentialFromGrant({
        ...base,
        permissions: ["instagram_business_content_publish", "instagram_business_basic"],
      }).scopes,
    ).toEqual(["instagram_business_basic", "instagram_business_content_publish"]);
    expect(() =>
      credentialFromGrant({ ...base, permissions: ["instagram_business_basic"] }),
    ).toThrow();
  });

  it("names a refused token as an auth refusal, and never echoes the token", async () => {
    const fetch: InstagramFetch = async () => ({
      status: 400,
      json: async () => ({
        error: { type: "OAuthException", code: 190, message: "bad tok-secret" },
      }),
    });
    const calls = createInstagramCalls({ app: () => ({ app_id: "1", app_secret: "s" }), fetch });
    const error = await calls.me("tok-secret").catch((e: unknown) => e);
    expect((error as { auth?: boolean }).auth).toBe(true);
    expect(String((error as Error).message)).not.toContain("tok-secret");
  });

  it("sends nothing when the app keys aren't set", async () => {
    let sent = 0;
    const calls = createInstagramCalls({
      app: () => null,
      fetch: async () => {
        sent += 1;
        return { status: 200, json: async () => ({}) };
      },
    });
    await expect(calls.exchangeCode("c", "https://x.test/cb")).rejects.toThrow(/isn't set up/);
    expect(sent).toBe(0);
  });
});

describe("the fence on graph.instagram.com", () => {
  const ig = { graphOrigin: INSTAGRAM_GRAPH_ORIGIN };

  it("sends the Instagram publish path and its reads there", () => {
    for (const which of INSTAGRAM_LOGIN_REQUESTS) {
      expect(originFor(ig, which)).toBe(INSTAGRAM_GRAPH_ORIGIN);
    }
    expect(originFor({}, "ig_publish")).toBe("https://graph.facebook.com");
  });

  it("never sends a delete, a Page post, an ad or an upload through Instagram's sign-in", () => {
    expect(() => originFor(ig, "ig_media_delete")).toThrow(/never sent/);
    expect(() => originFor(ig, "page_feed")).toThrow(/never sent/);
    expect(INSTAGRAM_LOGIN_REQUESTS.has("ig_media_delete")).toBe(false);
  });

  it("the provider source talks only to Instagram's own hosts", () => {
    const src = readFileSync(join(__dirname, "providers", "instagram.ts"), "utf8");
    const hosts = new Set([...src.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]));
    const allowed = ["api.instagram.com", "graph.instagram.com", "www.instagram.com"];
    expect([...hosts].filter((h) => !allowed.includes(h ?? ""))).toEqual([]);
    for (const call of Object.values(INSTAGRAM_LOGIN_CALLS)) {
      expect(allowed).toContain(new URL(call.url).host);
    }
  });
});

describe("the publish provider for Instagram's sign-in", () => {
  const provider = createInstagramLoginPublish({
    fetch: async () => {
      throw new Error("no network in this test");
    },
    backend: new Proxy(
      {},
      {
        // Not thenable (it is awaited), and any other use fails the test.
        get: (_t, key) =>
          key === "then"
            ? undefined
            : () => {
                throw new Error("backend not used in this test");
              },
      },
    ) as never,
  });
  const ctx = { profile_id: "p", account_id: ACCOUNT } as never;

  it("is its own provider, not Meta's", () => {
    expect(provider.id).toBe("instagram_publish");
    expect(EXECUTION_SCOPE_REGISTRY.instagram_publish.operations).toEqual([
      expect.objectContaining({ op: "publish_ig_media", reversible: false }),
    ]);
  });

  it("refuses a Facebook item before anything is read or sent", async () => {
    const refusal = await provider.preflight?.(
      "publish_ig_media",
      { item_id: "i", platform: "facebook", target: { page_id: "1" } },
      ctx,
    );
    expect(refusal?.code).toBe("refused");
  });

  it("captures no undo, and undo says why", async () => {
    expect(
      await provider.captureUndo?.(
        "publish_ig_media",
        { item_id: "i", platform: "instagram", target: { ig_user_id: "1" } },
        ctx,
      ),
    ).toBeNull();
    await expect(provider.undo?.("publish_ig_media", {}, ctx)).rejects.toThrow(
      INSTAGRAM_LOGIN_NO_UNDO,
    );
  });
});
