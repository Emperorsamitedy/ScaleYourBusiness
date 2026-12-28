// The one-button sign-in's own rules, without a database: the fence, exactly
// two permissions, the state, the waiting grant, and what a connection made
// this way reports and says when Google ends it (task 120).

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AccessEndedError } from "../oauth/errors";
import { ProviderError } from "../provider";
import { createGa4Provider } from "../providers/ga4";
import { createSearchConsoleProvider } from "../providers/search-console";
import { ScopeViolationError, verifyGrantedScopes } from "../scopes";
import { endpointOf } from "./client";
import type { FakeGoogleData } from "./fake";
import { fakeGoogleData } from "./fake";
import {
  GOOGLE_DATA_SCOPE,
  claimsGrant,
  grantSecret,
  refreshTokenIn,
  withoutSibling,
} from "./grant";
import type { GoogleDataState } from "./login";
import {
  GOOGLE_DATA_TTL_MS,
  GoogleDataLoginError,
  allowedBy,
  authorizeUrl,
  cardOf,
  googleDataConfig,
  googleDataReturnUrl,
  openPending,
  reasonFor,
  sealPending,
  signGoogleDataState,
  verifyGoogleDataState,
} from "./login";
import { GOOGLE_DATA_REASONS, returnFrom } from "./reasons";

const BOTH = [GOOGLE_DATA_SCOPE.ga4, GOOGLE_DATA_SCOPE.search_console];
const KEYS = {
  GOOGLE_DATA_CLIENT_ID: "test-client",
  GOOGLE_DATA_CLIENT_SECRET: "test-secret",
  GOOGLE_DATA_ACCESS: "testing",
};

beforeAll(() => {
  for (const [k, v] of Object.entries(KEYS)) vi.stubEnv(k, v);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const reasonOf = (f: () => unknown) => {
  try {
    f();
  } catch (error) {
    return reasonFor(error);
  }
  return null;
};

describe("the fence", () => {
  it("lets out the sign-in, giving it back, and three lists", () => {
    expect(endpointOf("POST", "https://oauth2.googleapis.com/token")).toBe("token");
    expect(endpointOf("POST", "https://oauth2.googleapis.com/revoke")).toBe("revoke");
    expect(endpointOf("GET", "https://www.googleapis.com/webmasters/v3/sites")).toBe("sites");
    expect(
      endpointOf(
        "GET",
        "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200",
      ),
    ).toBe("properties");
    expect(
      endpointOf("GET", "https://analyticsadmin.googleapis.com/v1beta/properties/1001/dataStreams"),
    ).toBe("streams");
  });

  it("lets out no change, no other address and no address in disguise", () => {
    for (const [method, url] of [
      ["PUT", "https://www.googleapis.com/webmasters/v3/sites"],
      ["DELETE", "https://www.googleapis.com/webmasters/v3/sites/x"],
      ["PATCH", "https://analyticsadmin.googleapis.com/v1beta/properties/1001"],
      ["POST", "https://analyticsadmin.googleapis.com/v1beta/properties/1001/dataStreams"],
      ["GET", "https://analyticsadmin.googleapis.com/v1beta/properties/../accounts/dataStreams"],
      ["POST", "https://oauth2.googleapis.com.evil.example/token"],
      ["POST", "https://oauth2.googleapis.com@evil.example/token"],
      ["GET", "not an address"],
    ] as const) {
      expect(endpointOf(method, url), `${method} ${url}`).toBeNull();
    }
  });
});

describe("exactly the two read-only permissions", () => {
  it("are what Google's screen is asked for, with nothing carried over from before", () => {
    const url = new URL(
      authorizeUrl({
        clientId: "c",
        redirectUri: "https://x.test/cb",
        state: "s",
        codeChallenge: "h",
      }),
    );
    expect(url.searchParams.get("scope")?.split(" ")).toEqual(BOTH);
    expect(url.searchParams.has("include_granted_scopes")).toBe(false);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
  });

  it("both, or one of them, may be allowed", () => {
    expect(allowedBy(BOTH)).toEqual(["ga4", "search_console"]);
    expect(allowedBy([BOTH[1] as string])).toEqual(["search_console"]);
  });

  it("one more is refused, and so is none", () => {
    expect(
      reasonOf(() => allowedBy([...BOTH, "https://www.googleapis.com/auth/analytics.edit"])),
    ).toBe("too_much");
    expect(reasonOf(() => allowedBy([]))).toBe("nothing_allowed");
  });

  it("a connection reports its own, and never hides a third", () => {
    const edit = "https://www.googleapis.com/auth/analytics.edit";
    expect(withoutSibling("ga4", BOTH)).toEqual([BOTH[0]]);
    expect(withoutSibling("search_console", BOTH)).toEqual([BOTH[1]]);
    expect(() => verifyGrantedScopes("ga4", withoutSibling("ga4", BOTH))).not.toThrow();
    expect(() => verifyGrantedScopes("ga4", withoutSibling("ga4", [...BOTH, edit]))).toThrow(
      ScopeViolationError,
    );
  });
});

describe("the state", () => {
  const now = new Date("2026-12-28T10:00:00Z");
  const good: GoogleDataState = {
    v: 1,
    account_id: "acc",
    profile_id: "pro",
    nonce: "nonce",
    at: "search_console",
    issued_at: now.getTime(),
  };
  const check = (token: string | null, over: { nonceCookie?: string | null; at?: Date } = {}) =>
    reasonOf(() =>
      verifyGoogleDataState(token, {
        nonceCookie: over.nonceCookie === undefined ? "nonce" : over.nonceCookie,
        accountId: "acc",
        now: over.at ?? now,
      }),
    );
  const later = (ms: number) => new Date(now.getTime() + ms);

  it("signed here, fresh, with its cookie, is good, and names its card", () => {
    const token = signGoogleDataState(good);
    expect(check(token)).toBeNull();
    expect(cardOf(token)).toBe("search_console");
  });

  it("changed, missing, old, without its cookie or from the future, is not", () => {
    const token = signGoogleDataState(good);
    const forged = `${Buffer.from(JSON.stringify({ ...good, at: "ga4" })).toString("base64url")}.${token.split(".")[1]}`;
    expect(check(forged)).toBe("start_again");
    expect(cardOf(forged)).toBe("ga4");
    expect(check(null)).toBe("start_again");
    expect(check(token, { nonceCookie: null })).toBe("start_again");
    expect(check(token, { nonceCookie: "another" })).toBe("start_again");
    expect(check(token, { at: later(GOOGLE_DATA_TTL_MS + 1) })).toBe("start_again");
    expect(check(token, { at: later(-120_000) })).toBe("start_again");
  });

  it("of another account is foreign", () => {
    expect(check(signGoogleDataState({ ...good, account_id: "other" }))).toBe("foreign");
  });
});

describe("the waiting grant", () => {
  const now = new Date("2026-12-28T10:00:00Z");
  const pending = {
    v: 1 as const,
    account_id: "acc",
    profile_id: "pro",
    refresh_token: "1//very-secret",
    allowed: ["ga4" as const],
    expires_at: now.getTime() + 1000,
  };
  const open = (raw: string | null, over: Partial<{ accountId: string; now: Date }> = {}) =>
    openPending(raw, { accountId: "acc", profileId: "pro", now, ...over });

  it("is sealed, and opens for its own business in time", () => {
    const sealed = sealPending(pending);
    expect(Buffer.from(sealed, "base64url").toString()).not.toContain("very-secret");
    expect(open(sealed).refresh_token).toBe("1//very-secret");
  });

  it("stays shut when late, foreign, changed or missing", () => {
    const sealed = sealPending(pending);
    expect(reasonOf(() => open(sealed, { now: new Date(now.getTime() + 2000) }))).toBe(
      "start_again",
    );
    expect(reasonOf(() => open(sealed, { accountId: "other" }))).toBe("foreign");
    expect(reasonOf(() => open(`${sealed.slice(0, -4)}AAAA`))).toBe("start_again");
    expect(reasonOf(() => open(null))).toBe("start_again");
  });
});

describe("the way back", () => {
  it("carries a code from the closed set, and no other text", () => {
    for (const reason of GOOGLE_DATA_REASONS) {
      const url = new URL(
        googleDataReturnUrl("https://x.test", "search_console", { kind: "failed", reason }),
      );
      expect(returnFrom(url.search)).toEqual({ kind: "error", at: "search_console", reason });
    }
    expect(returnFrom("?google_data=error&reason=<b>pay</b>&at=evil")).toEqual({
      kind: "error",
      at: "ga4",
      reason: null,
    });
    expect(returnFrom("?google=pick")).toBeNull();
  });

  it("is ScaleX's own address, and nothing is offered while Google isn't set up", () => {
    expect(googleDataConfig("https://x.test")?.redirect_uri).toMatch(
      /\/api\/connections\/google-data\/callback$/,
    );
    vi.stubEnv("GOOGLE_DATA_ACCESS", "");
    expect(googleDataConfig("https://x.test")).toBeNull();
    vi.stubEnv("GOOGLE_DATA_ACCESS", KEYS.GOOGLE_DATA_ACCESS);
    expect(new GoogleDataLoginError("internal", 500).message).toBe("internal");
  });
});

/* ── a connection made this way, read by the connectors ── */

describe("the daily read with a sign-in", () => {
  const SITE = "sc-domain:ember-oak.com";
  const google = (): { fake: FakeGoogleData; refresh: () => Promise<string> } => {
    const fake = fakeGoogleData({
      properties: [{ id: "1001", name: "Shop", web: ["https://ember-oak.com"] }],
      sites: [{ siteUrl: SITE }],
    });
    const refresh = async () => {
      const verifier = "v".repeat(43);
      const { createHash } = await import("node:crypto");
      const back = fake.allow(
        authorizeUrl({
          clientId: "test-client",
          redirectUri: "https://x.test/cb",
          state: "s",
          codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
        }),
      );
      const res = await fake.fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: back.searchParams.get("code") ?? "",
          redirect_uri: "https://x.test/cb",
          code_verifier: verifier,
          client_secret: "test-secret",
        }).toString(),
      });
      return ((await res.json()) as { refresh_token: string }).refresh_token;
    };
    return { fake, refresh };
  };
  const opts = (fake: FakeGoogleData) => ({
    fetch: (
      url: string,
      init: { method: string; headers: Record<string, string>; body?: string },
    ) => fake.fetch(url, init),
    sleep: async () => {},
  });

  it("renews its access, and reports only the permission it reads with", async () => {
    const { fake, refresh } = google();
    const token = await refresh();
    const ga = createGa4Provider(opts(fake));
    const sc = createSearchConsoleProvider(opts(fake));
    expect((await ga.connect(grantSecret("ga4", "1001", token))).granted_scopes).toEqual([BOTH[0]]);
    expect((await sc.connect(grantSecret("search_console", SITE, token))).granted_scopes).toEqual([
      BOTH[1],
    ]);
    await expect(
      ga.pull(grantSecret("ga4", "1001", token), null, new Date()),
    ).resolves.toBeTruthy();
  });

  it("ends at once when the person took it away, and says so without the token", async () => {
    const { fake, refresh } = google();
    const token = await refresh();
    fake.end();
    for (const [provider, secret] of [
      [createGa4Provider(opts(fake)), grantSecret("ga4", "1001", token)],
      [createSearchConsoleProvider(opts(fake)), grantSecret("search_console", SITE, token)],
    ] as const) {
      const error = await provider.connect(secret).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AccessEndedError);
      expect((error as Error).message).not.toContain(token);
    }
  });

  it("is only tried again later when ScaleX's own app is off", async () => {
    const { fake, refresh } = google();
    const token = await refresh();
    vi.stubEnv("GOOGLE_DATA_ACCESS", "");
    const error = await createGa4Provider(opts(fake))
      .connect(grantSecret("ga4", "1001", token))
      .catch((e: unknown) => e);
    vi.stubEnv("GOOGLE_DATA_ACCESS", KEYS.GOOGLE_DATA_ACCESS);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).not.toBeInstanceOf(AccessEndedError);
  });

  it("names the Google account, not a service account, when a property is out of reach", async () => {
    const { fake, refresh } = google();
    const token = await refresh();
    await expect(
      createGa4Provider(opts(fake)).connect(grantSecret("ga4", "9999", token)),
    ).rejects.toThrow("the Google account you signed in with can't read property 9999 any more");
  });
});

describe("what is stored", () => {
  it("tells a sign-in from a key file", () => {
    const secret = grantSecret("ga4", "1001", "1//r");
    expect(refreshTokenIn(secret)).toBe("1//r");
    expect(claimsGrant(secret)).toBe(true);
    expect(claimsGrant(`\uFEFF${secret}`)).toBe(true);
    const file = JSON.stringify({ property_id: "1001", service_account_json: "{}" });
    expect(refreshTokenIn(file)).toBeNull();
    expect(claimsGrant(file)).toBe(false);
    expect(claimsGrant("rk_live_x")).toBe(false);
  });
});
