// "Continue with Google" for Analytics and Search Console (task 120), as real
// requests through the real routes, against a stand-in Google. Only
// next/headers' cookie jar is stood in; it keeps what the routes set, so a
// sign-in here goes there and back as a browser's does.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { NextRequest, type NextResponse } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../../db";
import { connections, connectorSyncs, metricObservations, users } from "../../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../../lib/auth/access";
import type { Role } from "../../../../lib/auth/roles";
import { openSession } from "../../../../lib/auth/service";
import type {
  FakeGoogleData,
  FakeGoogleDataOptions,
} from "../../../../lib/connectors/oauth-google/fake";
import { fakeGoogleData } from "../../../../lib/connectors/oauth-google/fake";
import { GOOGLE_DATA_SCOPE } from "../../../../lib/connectors/oauth-google/grant";
import type {
  GoogleDataFinished,
  GoogleDataPick,
} from "../../../../lib/connectors/oauth-google/login";
import {
  GOOGLE_DATA_NONCE_COOKIE as NONCE,
  GOOGLE_DATA_PENDING_COOKIE as PENDING,
  GOOGLE_DATA_TTL_MS,
} from "../../../../lib/connectors/oauth-google/login";
import { syncConnection } from "../../../../lib/connectors/sync";
import { bootstrapIntake } from "../../../../lib/intake/service";
import { createField } from "../../../../lib/core/field";
import { fieldId } from "../../../../lib/core/ids";
import { isoDateTime } from "../../../../lib/core/iso";
import { writeField } from "../../../../lib/profile/field-store";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) as string } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => jar.has(name),
    set: () => undefined,
    delete: () => undefined,
  }),
  headers: async () => new Headers(),
}));

const routes = {
  view: (await import("./route")).GET,
  forget: (await import("./route")).DELETE,
  startLink: (await import("./start/route")).GET,
  start: (await import("./start/route")).POST,
  callback: (await import("./callback/route")).GET,
  finish: (await import("./finish/route")).POST,
  paste: (await import("../route")).POST,
  disconnect: (await import("../route")).DELETE,
};

const HOME = "http://localhost:3000";
const PATH = `${HOME}/api/connections/google-data`;
const { ga4: ANALYTICS, search_console: SEARCH } = GOOGLE_DATA_SCOPE;
const SITE = "sc-domain:ember-oak.com";
const OAK: FakeGoogleDataOptions = {
  properties: [
    { id: "1001", name: "Old shop", web: ["https://elsewhere.example"] },
    { id: "1002", name: "Ember & Oak", web: ["https://www.ember-oak.com"] },
    { id: "1003", name: "The app" },
  ],
  sites: [
    { siteUrl: SITE },
    { siteUrl: "https://unread.example/", permissionLevel: "siteUnverifiedUser" },
  ],
};

let google: FakeGoogleData;
const logged: string[] = [];
const accounts: string[] = [];

function setUp(options: FakeGoogleDataOptions = OAK) {
  google = fakeGoogleData(options);
  vi.stubGlobal("fetch", google.fetch);
}

beforeAll(() => {
  for (const k of ["log", "warn", "error"] as const) {
    vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logged.push(a.join(" ")));
  }
});
beforeEach(() => {
  vi.stubEnv("APP_URL", HOME);
  vi.stubEnv("GOOGLE_DATA_CLIENT_ID", "test-client");
  vi.stubEnv("GOOGLE_DATA_CLIENT_SECRET", "test-secret");
  vi.stubEnv("GOOGLE_DATA_ACCESS", "testing");
  vi.stubEnv("GOOGLE_DATA_REDIRECT_URI", "");
  logged.length = 0;
  setUp();
});
afterEach(() => {
  // Nothing a sign-in carries is ever written down.
  expect(logged.join("\n")).not.toMatch(/fake-refresh|ya29\.|4\/fake|test-secret|ember-oak/);
  vi.useRealTimers();
});
afterAll(async () => {
  const made = db
    .select({ id: connections.id })
    .from(connections)
    .where(inArray(connections.account_id, accounts));
  await db.delete(connectorSyncs).where(inArray(connectorSyncs.connection_id, made));
  await db.delete(metricObservations).where(inArray(metricObservations.connection_id, made));
  await db.delete(connections).where(inArray(connections.account_id, accounts));
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A business with an owner, signed in as `role`. */
async function member(role: Role = "owner", email = `gd-${crypto.randomUUID()}@example.com`) {
  const boot = await bootstrapIntake();
  accounts.push(boot.account_id);
  const add = async (r: Role, address: string) => {
    const [u] = await db
      .insert(users)
      .values({ account_id: boot.account_id, email: address, display_name: "gd", role: r })
      .returning();
    if (!u) throw new Error("fixture user");
    return u;
  };
  const owner = await add("owner", email);
  const who = role === "owner" ? owner : await add(role, `gd-${crypto.randomUUID()}@example.com`);
  jar.clear();
  jar.set(AUTH_COOKIE, (await openSession(who)).session_token);
  jar.set(INTAKE_COOKIE, signProfileCookie(boot.profile_id));
  return { ...boot, email };
}

/** What a browser does with an answer's cookies. */
function keep(res: NextResponse): NextResponse {
  for (const c of res.cookies.getAll()) {
    if (c.value === "") jar.delete(c.name);
    else jar.set(c.name, c.value);
  }
  return res;
}

const req = (path: string, method = "GET", body?: unknown, site = "same-origin") =>
  new NextRequest(path.startsWith("http") ? path : `${PATH}${path}`, {
    method,
    headers: { "content-type": "application/json", "sec-fetch-site": site },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function start(at = "ga4", site = "same-origin"): Promise<string> {
  const res = keep(
    await routes.start(
      new NextRequest(`${PATH}/start`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "sec-fetch-site": site,
        },
        body: new URLSearchParams({ at }).toString(),
      }),
    ),
  );
  expect(res.status).toBe(303);
  return res.headers.get("location") ?? "";
}
const back = async (url: URL | string) =>
  keep(await routes.callback(new NextRequest(String(url)))).headers.get("location") ?? "";
const at = (query: string) => `${HOME}/connections?google_data=${query}`;
const view = async () =>
  (await (await routes.view(req(""))).json()) as {
    configured: boolean;
    pick: GoogleDataPick | null;
    reason: string | null;
  };
const finish = async (website: unknown) => {
  const res = keep(await routes.finish(req("/finish", "POST", { website })));
  return {
    status: res.status,
    body: (await res.json()) as GoogleDataFinished & { reason?: string },
  };
};
const live = (accountId: string) =>
  db
    .select()
    .from(connections)
    .where(eq(connections.account_id, accountId))
    .then((rows) => rows.filter((r) => r.status !== "disconnected"));

/** From the button to both connected. */
async function connectBoth() {
  await back(google.allow(await start()));
  const { pick } = await view();
  return finish(pick?.chosen);
}

describe("allowed", () => {
  it("one sign-in, one question, both connected", async () => {
    const me = await member();
    const now = isoDateTime(new Date().toISOString());
    await writeField(
      me.profile_id,
      createField<unknown>({
        id: fieldId("presence.website_url"),
        value: "https://www.ember-oak.com/hu",
        status: "answered",
        confidence: 0.75,
        source: { kind: "owner_input" },
        observed_at: now,
        recorded_at: now,
      }),
    );
    const url = await start("search_console");
    expect(new URL(url).searchParams.get("scope")).toBe(`${ANALYTICS} ${SEARCH}`);
    expect(await back(google.allow(url))).toBe(at("pick&at=search_console"));
    // The grant waits where the page can't read it, and not in words.
    expect(jar.get(PENDING)).not.toContain("fake-refresh");

    const { pick } = await view();
    expect(pick?.websites.map((w) => [w.name, w.own])).toEqual([
      ["ember-oak.com", true],
      ["elsewhere.example", false],
    ]);
    expect(pick?.chosen).toBe(`1002|${SITE}`);
    expect(JSON.stringify(pick)).not.toContain("fake-refresh");

    const done = await finish(pick?.chosen);
    expect(done.status).toBe(201);
    expect(done.body.connected.map((c) => c.provider)).toEqual(["ga4", "search_console"]);
    expect(done.body.failed).toEqual([]);
    expect(JSON.stringify(done.body)).not.toMatch(/fake-refresh|secret/);
    expect(jar.has(PENDING)).toBe(false);

    const rows = await live(me.account_id);
    expect(rows.map((r) => [r.provider, r.purpose, r.granted_scopes]).sort()).toEqual([
      ["ga4", "measure", [ANALYTICS]],
      ["search_console", "measure", [SEARCH]],
    ]);
    for (const r of rows) expect(r.encrypted_secret).not.toContain("fake-refresh");
    expect(google.revoked).toEqual([]);
  });

  it("the same website may have only one of the two", async () => {
    const me = await member();
    setUp({ properties: OAK.properties?.slice(1, 2) ?? [], sites: [] });
    const done = await connectBoth();
    expect(done.body.connected.map((c) => c.provider)).toEqual(["ga4"]);
    expect(await live(me.account_id)).toHaveLength(1);
  });

  it("one that is connected already is left as it is", async () => {
    const me = await member();
    await db.insert(connections).values({
      account_id: me.account_id,
      provider: "ga4",
      purpose: "measure",
      status: "connected",
      encrypted_secret: "a key file",
      granted_scopes: [ANALYTICS],
    });
    expect(await start("ga4")).toBe(at("error&at=ga4&reason=already_connected"));
    await back(google.allow(await start("search_console")));
    const { pick } = await view();
    // Only what isn't read yet is offered, and nothing is said to be left out.
    expect(pick?.websites.map((w) => [w.name, w.property_id])).toEqual([["ember-oak.com", null]]);
    expect(pick?.left_out).toEqual([]);
    const done = await finish(pick?.chosen);
    expect(done.body.connected.map((c) => c.provider)).toEqual(["search_console"]);
    const [ga] = (await live(me.account_id)).filter((r) => r.provider === "ga4");
    expect(ga?.encrypted_secret).toBe("a key file");
  });
});

describe("not allowed", () => {
  it("declined at Google: nothing waits, nothing is connected", async () => {
    const me = await member();
    const url = google.allow(await start("search_console"));
    url.searchParams.delete("code");
    url.searchParams.set("error", "access_denied");
    expect(await back(url)).toBe(at("cancelled&at=search_console"));
    expect(jar.has(PENDING)).toBe(false);
    expect(jar.has(NONCE)).toBe(false);
    expect(await live(me.account_id)).toEqual([]);
  });

  it("a Workspace administrator's block is said as one", async () => {
    await member();
    const url = google.allow(await start());
    url.searchParams.set("error", "admin_policy_enforced");
    expect(await back(url)).toContain("reason=admin_blocked");
  });

  it("only one of the two ticked: that one connects, and the screen can say which is missing", async () => {
    const me = await member();
    await back(google.allow(await start(), [SEARCH]));
    const { pick } = await view();
    expect(pick?.left_out).toEqual(["ga4"]);
    expect(pick?.websites.map((w) => [w.name, w.property_id])).toEqual([["ember-oak.com", null]]);
    const done = await finish(pick?.chosen);
    expect(done.body.connected.map((c) => c.provider)).toEqual(["search_console"]);
    expect((await live(me.account_id)).map((r) => r.provider)).toEqual(["search_console"]);
    // Analytics was never asked for anything.
    expect(google.requests.some((r) => r.url.includes("analyticsadmin"))).toBe(false);
  });

  it("one more than the two is refused and given back", async () => {
    const me = await member();
    const extra = "https://www.googleapis.com/auth/analytics.edit";
    expect(await back(google.allow(await start(), [ANALYTICS, SEARCH, extra]))).toBe(
      at("error&at=ga4&reason=too_much"),
    );
    expect(jar.has(PENDING)).toBe(false);
    expect(google.revoked).toHaveLength(1);
    expect(await live(me.account_id)).toEqual([]);
  });

  it("no lasting access is refused", async () => {
    await member();
    setUp({ ...OAK, lasting: false });
    expect(await back(google.allow(await start()))).toContain("reason=no_refresh");
  });
});

describe("nothing to choose", () => {
  it("an account with no website says so with an empty list, and forgetting gives it back", async () => {
    await member();
    setUp({ properties: [{ id: "1003", name: "The app" }], sites: [] });
    await back(google.allow(await start()));
    const { pick, reason } = await view();
    expect(pick?.websites).toEqual([]);
    expect(reason).toBeNull();
    keep(await routes.forget(req("", "DELETE")));
    expect(jar.has(PENDING)).toBe(false);
    expect(google.revoked).toHaveLength(1);
    expect((await view()).pick).toBeNull();
  });

  it("one list Google won't give leaves the other to choose from", async () => {
    await member();
    setUp({ ...OAK, fail: { accountSummaries: 403 } });
    await back(google.allow(await start()));
    const { pick } = await view();
    expect(pick?.unread).toEqual(["ga4"]);
    expect(pick?.websites).toHaveLength(1);
  });

  it("neither list is a reason, not an empty list", async () => {
    await member();
    setUp({ ...OAK, fail: { accountSummaries: 503, sites: 503 } });
    await back(google.allow(await start()));
    expect(await view()).toMatchObject({ pick: null, reason: "google_busy" });
  });

  it("a website that isn't in Google's list is not connected", async () => {
    const me = await member();
    await back(google.allow(await start()));
    const done = await finish("9999|sc-domain:someone-else.com");
    expect(done).toMatchObject({ status: 422, body: { reason: "start_again" } });
    expect(await live(me.account_id)).toEqual([]);
    expect(google.revoked).toHaveLength(1);
  });

  it("one of the two that fails is named, and the other stays", async () => {
    const me = await member();
    setUp({ ...OAK, fail: { query: 403 } });
    await back(google.allow(await start()));
    const { pick } = await view();
    const done = await finish(pick?.websites.find((w) => w.site_url !== null)?.id);
    expect(done.body.connected.map((c) => c.provider)).toEqual(["ga4"]);
    expect(done.body.failed.map((f) => f.provider)).toEqual(["search_console"]);
    expect((await live(me.account_id)).map((r) => r.provider)).toEqual(["ga4"]);
    expect(google.revoked).toEqual([]);
  });
});

describe("an address that isn't this sign-in's", () => {
  it("a wrong or missing state is refused before Google is asked", async () => {
    await member();
    const url = google.allow(await start());
    url.searchParams.set("state", `${url.searchParams.get("state")}x`);
    expect(await back(url)).toContain("reason=start_again");
    url.searchParams.delete("state");
    expect(await back(url)).toContain("reason=start_again");
    expect(google.requests).toEqual([]);
  });

  it("the same address twice works once", async () => {
    await member();
    const url = google.allow(await start());
    expect(await back(url)).toBe(at("pick&at=ga4"));
    expect(await back(url)).toContain("reason=start_again");
  });

  it("another person's sign-in is refused", async () => {
    await member();
    const url = google.allow(await start());
    const nonce = jar.get(NONCE) as string;
    await member();
    jar.set(NONCE, nonce);
    expect(await back(url)).toContain("reason=foreign");
  });

  it("after ten minutes it is over, at Google's screen and at the pick", async () => {
    await member();
    const late = google.allow(await start());
    const wait = () => vi.setSystemTime(Date.now() + GOOGLE_DATA_TTL_MS + 1000);
    vi.useFakeTimers({ toFake: ["Date"] });
    wait();
    expect(await back(late)).toContain("reason=start_again");
    await back(google.allow(await start()));
    wait();
    expect((await view()).reason).toBe("start_again");
    expect((await finish("1002|")).body.reason).toBe("start_again");
  });
});

describe("who, and from where", () => {
  it("a manager or a viewer can't connect, and nothing goes to Google", async () => {
    for (const role of ["manager", "viewer"] as const) {
      await member(role);
      expect(await start()).toContain("reason=owner_only");
      expect(await back(`${PATH}/callback?code=c&state=s`)).toContain("reason=owner_only");
      expect((await routes.finish(req("/finish", "POST", { website: "x" }))).status).toBe(403);
      expect((await routes.forget(req("", "DELETE"))).status).toBe(403);
    }
    expect(google.requests).toEqual([]);
  });

  it("signed out, nothing starts", async () => {
    jar.clear();
    expect(await start()).toContain("reason=signed_out");
    expect((await routes.view(req(""))).status).toBe(401);
    expect((await routes.finish(req("/finish", "POST", {}))).status).toBe(401);
  });

  it("a link or another site can't start it", async () => {
    await member();
    expect((await routes.startLink(req("/start"))).headers.get("location")).toContain(
      "reason=start_here",
    );
    expect(await start("ga4", "cross-site")).toContain("reason=start_here");
  });

  it("where Google isn't set up it isn't offered, and the key file still is", async () => {
    await member();
    vi.stubEnv("GOOGLE_DATA_ACCESS", "");
    expect(await view()).toEqual({ configured: false, pick: null, reason: null });
    expect(await start()).toContain("reason=unavailable");
  });

  it("the paste box takes no sign-in", async () => {
    const me = await member();
    const secret = JSON.stringify({ property_id: "1002", google: { v: 1, refresh_token: "1//x" } });
    const res = await routes.paste(
      req(`${HOME}/api/connections`, "POST", { provider: "ga4", secret }),
    );
    expect(res.status).toBe(422);
    expect(await live(me.account_id)).toEqual([]);
  });
});

describe("afterwards", () => {
  const disconnect = (id: string) =>
    routes.disconnect(req(`${HOME}/api/connections`, "DELETE", { id }));

  it("disconnecting gives it back to Google once nothing else rests on it", async () => {
    const me = await member();
    await back(google.allow(await start()));
    const { pick } = await view();
    await finish(pick?.websites.find((w) => w.site_url !== null)?.id);
    const [first, second] = await live(me.account_id);
    expect((await disconnect(first?.id ?? "")).status).toBe(200);
    expect(google.revoked).toEqual([]);
    expect((await disconnect(second?.id ?? "")).status).toBe(200);
    expect(google.revoked).toHaveLength(1);
    const rows = await db
      .select()
      .from(connections)
      .where(eq(connections.account_id, me.account_id));
    expect(rows.map((r) => r.encrypted_secret)).toEqual([null, null]);
  });

  it("the same owner's other business keeps reading", async () => {
    setUp({ properties: OAK.properties?.slice(1, 2) ?? [], sites: [] });
    const one = await member();
    await connectBoth();
    const two = await member("owner", one.email);
    await connectBoth();
    const [mine] = await live(two.account_id);
    await disconnect(mine?.id ?? "");
    expect(google.revoked).toEqual([]);
  });

  it("a Google Ads or Business Profile sign-in is spared, whichever client it came through", async () => {
    vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "another-client-of-the-project");
    for (const provider of ["google_ads", "google_business_reviews"] as const) {
      setUp({ properties: OAK.properties?.slice(1, 2) ?? [], sites: [] });
      const me = await member();
      await connectBoth();
      await db.insert(connections).values({
        account_id: me.account_id,
        provider,
        purpose: "execute",
        status: "connected",
        encrypted_secret: "not read here",
        granted_scopes: [],
      });
      const mine = (await live(me.account_id)).find((r) => r.provider === "ga4");
      expect((await disconnect(mine?.id ?? "")).status).toBe(200);
      expect(google.revoked, provider).toEqual([]);
    }
  });

  it("disconnects here even when Google doesn't answer", async () => {
    setUp({ properties: OAK.properties?.slice(1, 2) ?? [], sites: [] });
    const me = await member();
    await connectBoth();
    vi.stubGlobal("fetch", () => Promise.reject(new Error("no network")));
    const [mine] = await live(me.account_id);
    expect((await disconnect(mine?.id ?? "")).status).toBe(200);
    expect(await live(me.account_id)).toEqual([]);
  });

  it("access taken away at Google stops the reading at the next read", async () => {
    setUp({ properties: OAK.properties?.slice(1, 2) ?? [], sites: [] });
    const me = await member();
    await connectBoth();
    google.end();
    const [mine] = await live(me.account_id);
    // Another month: the access kept in memory has run out by then.
    await syncConnection(mine?.id ?? "", new Date());
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 3_600_000 });
    await syncConnection(mine?.id ?? "", new Date());
    const [after] = await live(me.account_id);
    expect(after?.status).toBe("failed");
    expect(after?.last_error).toMatch(/permission you gave ScaleX has ended/);
    expect(after?.last_error).not.toContain("fake-refresh");
  });
});
