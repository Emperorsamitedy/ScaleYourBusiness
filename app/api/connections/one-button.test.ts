// One-button connecting through its real routes, for all four platforms —
// TASKS-TEDI 120, specs/one-button-connect-v1.md. Fake platforms stand behind
// the token addresses and the reading side (lib/connectors/oauth/platforms-fake);
// everything between the button and the stored connection is the real thing.

import "dotenv/config";
import { NextRequest } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import {
  accounts,
  authSessions,
  businessProfiles,
  connectAttempts,
  connections,
  fieldRecords,
  users,
} from "../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../lib/auth/access";
import type { Role } from "../../../lib/auth/roles";
import { openSession } from "../../../lib/auth/service";
import type {
  FakePlatformOptions,
  FakePlatforms,
} from "../../../lib/connectors/oauth/platforms-fake";
import {
  FAKE_ENV,
  FAKE_ORIGIN,
  FAKE_SHOP,
  FAKE_SITE,
  fakePlatforms,
  shopifySigned,
} from "../../../lib/connectors/oauth/platforms-fake";
import type { OneButtonPlatform } from "../../../lib/connectors/oauth/platforms";
import { ONE_BUTTON_PLATFORMS } from "../../../lib/connectors/oauth/platforms";
import { FAKE_WOO_CREDENTIAL } from "../../../lib/connectors/providers/woocommerce-fake";
import { decryptSecret } from "../../../lib/connectors/secrets";
import { bootstrapIntake } from "../../../lib/intake/service";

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
  square: {
    start: await import("./square/start/route"),
    back: await import("./square/callback/route"),
  },
  stripe: {
    start: await import("./stripe/start/route"),
    back: await import("./stripe/callback/route"),
  },
  shopify: {
    start: await import("./shopify/start/route"),
    back: await import("./shopify/callback/route"),
  },
  woocommerce: {
    start: await import("./woocommerce/start/route"),
    back: await import("./woocommerce/callback/route"),
  },
};
const { GET: shopifyOpen } = await import("./shopify/open/route");
const { POST: wooKeys } = await import("./woocommerce/keys/route");
const { GET: list, POST: paste } = await import("./route");

const saved = { ...process.env };
let fake: FakePlatforms;
const logs: string[] = [];
const made: { account_id: string; profile_id: string }[] = [];

beforeAll(() => {
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in tests")));
  for (const to of ["log", "warn", "error"] as const) {
    vi.spyOn(console, to).mockImplementation((...line: unknown[]) => {
      logs.push(line.map(String).join(" "));
    });
  }
});
beforeEach(() => {
  Object.assign(process.env, FAKE_ENV);
  logs.length = 0;
  jar.clear();
  fake = fakePlatforms();
});
afterEach(() => fake.restore());
afterAll(async () => {
  for (const k of Object.keys(FAKE_ENV)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.unstubAllGlobals();
  for (const s of made) {
    await db.delete(connections).where(eq(connections.account_id, s.account_id));
    await db.delete(connectAttempts).where(eq(connectAttempts.account_id, s.account_id));
    await db.delete(authSessions).where(eq(authSessions.account_id, s.account_id));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(users).where(eq(users.account_id, s.account_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

function again(options: FakePlatformOptions): void {
  fake.restore();
  fake = fakePlatforms(options);
}

/** Someone signed in to a business of their own; returns its account. */
async function signIn(role: Role = "owner"): Promise<string> {
  const boot = await bootstrapIntake();
  made.push(boot);
  const add = async (r: Role) => {
    const [u] = await db
      .insert(users)
      .values({
        account_id: boot.account_id,
        email: `one-${r}-${crypto.randomUUID().slice(0, 8)}@example.com`,
        display_name: "one",
        role: r,
      })
      .returning();
    return u!;
  };
  const owner = await add("owner");
  const person = role === "owner" ? owner : await add(role);
  jar.clear();
  jar.set(AUTH_COOKIE, (await openSession(person)).session_token);
  jar.set(INTAKE_COOKIE, signProfileCookie(boot.profile_id));
  return boot.account_id;
}

const at = (path: string) => `${FAKE_ORIGIN}/api/connections/${path}`;

/** The browser keeps what an answer set, as a real one does. */
function keep(response: Response): Response {
  for (const line of response.headers.getSetCookie()) {
    const [pair = ""] = line.split(";");
    const cut = pair.indexOf("=");
    const [name, value] = [pair.slice(0, cut), pair.slice(cut + 1)];
    if (value === "" || /max-age=0/i.test(line)) jar.delete(name);
    else jar.set(name, value);
  }
  return response;
}

const where = (response: Response) => new URL(response.headers.get("location") as string);

/** Where the button's page leads: never a redirect, which Chrome stops for a submitted form. */
async function leaves(response: Response): Promise<URL> {
  expect(response.status).toBe(200);
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("cache-control")).toContain("no-store");
  const html = await response.text();
  const to = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(html)?.[1] ?? "";
  expect(html).toContain(`href="${to}"`);
  return new URL(to.replaceAll("&amp;", "&"));
}

function press(
  platform: OneButtonPlatform,
  fields: Record<string, string> = {},
  site = "same-origin",
) {
  return routes[platform].start
    .POST(
      new NextRequest(at(`${platform}/start`), {
        method: "POST",
        headers: { "sec-fetch-site": site, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(
          platform === "woocommerce" ? { address: "shop.example.com", ...fields } : fields,
        ).toString(),
      }),
    )
    .then(keep);
}

/** The shop's server handing its key over: no cookies of anybody's. */
function shopSends(state: string, over: Record<string, unknown> = {}) {
  return wooKeys(
    new NextRequest(at("woocommerce/keys"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        key_id: 1,
        user_id: state,
        consumer_key: FAKE_WOO_CREDENTIAL.consumer_key,
        consumer_secret: FAKE_WOO_CREDENTIAL.consumer_secret,
        key_permissions: "read",
        ...over,
      }),
    }),
  );
}

/** From the button to the platform's page: the state it carries. */
async function toPlatform(platform: OneButtonPlatform): Promise<string> {
  const out = await leaves(await press(platform));
  if (platform === "woocommerce") return out.searchParams.get("user_id") as string;
  if (platform !== "shopify") return out.searchParams.get("state") as string;
  expect(out.href).toBe(FAKE_ENV["SHOPIFY_APP_INSTALL_URL"]);
  const opened = await shopifyOpen(
    new NextRequest(`${at("shopify/open")}?${shopifySigned({ shop: FAKE_SHOP })}`),
  ).then(keep);
  return where(opened).searchParams.get("state") as string;
}

type Answer = "yes" | "no" | "bad-code";

function returned(platform: OneButtonPlatform, state: string, said: Answer = "yes") {
  let query: URLSearchParams;
  if (platform === "woocommerce") {
    query = new URLSearchParams({ success: said === "no" ? "0" : "1", user_id: state });
  } else if (said === "no") {
    query = new URLSearchParams({
      error: "access_denied",
      error_description: "user_denied",
      state,
    });
  } else {
    const code = said === "yes" ? "good-code" : "spent-code";
    query =
      platform === "shopify"
        ? shopifySigned({ shop: FAKE_SHOP, code, state })
        : new URLSearchParams({ code, response_type: "code", state });
  }
  return routes[platform].back
    .GET(new NextRequest(`${at(`${platform}/callback`)}?${query}`))
    .then(keep);
}

const said = (response: Response) => Object.fromEntries(where(response).searchParams);
const live = (accountId: string) =>
  db
    .select()
    .from(connections)
    .where(and(eq(connections.account_id, accountId), ne(connections.status, "disconnected")));

describe.each(ONE_BUTTON_PLATFORMS)("%s", (platform) => {
  const failed = (reason: string) => ({ onebutton: "failed", platform, reason });

  it("allowed: connected, read-only, encrypted, and the press is spent", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    if (platform === "woocommerce") expect((await shopSends(state)).status).toBe(200);
    const back = await returned(platform, state);
    expect(where(back).pathname).toBe("/connections");
    expect(said(back)).toEqual({ onebutton: "connected", platform });

    const [row, ...more] = await live(account);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ provider: platform, status: "connected" });
    for (const scope of row?.granted_scopes ?? []) expect(scope).toMatch(/read/i);
    // At rest: not readable as it lies, and all there with the key.
    const secret = decryptSecret(row?.encrypted_secret as string);
    expect(row?.encrypted_secret).not.toContain("access");
    expect(Object.keys(JSON.parse(secret) as object)).toContain(
      platform === "woocommerce" ? "consumer_secret" : "refresh_token",
    );
    const [attempt] = await db
      .select()
      .from(connectAttempts)
      .where(eq(connectAttempts.account_id, account));
    expect(attempt?.used_at).not.toBeNull();
    expect(attempt?.encrypted_handoff).toBeNull();
    // The browser's half is gone, and no log line held a secret.
    expect([...jar.keys()].filter((k) => k.startsWith("scalex_connect"))).toEqual([]);
    const held = Object.entries(JSON.parse(secret) as Record<string, string>)
      .filter(([k]) => /token|consumer/.test(k))
      .map(([, v]) => v);
    for (const value of [...held, "good-code", state]) expect(logs.join("\n")).not.toContain(value);
  });

  it("refused by the owner: said so, nothing connected, and the press can't be used after", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    expect(said(await returned(platform, state, "no"))).toEqual({
      onebutton: "cancelled",
      platform,
    });
    expect(await live(account)).toEqual([]);
    if (platform === "woocommerce") expect((await shopSends(state)).status).toBe(422);
    expect(said(await returned(platform, state))).toEqual(failed("start_again"));
    expect(fake.tokenCalls).toEqual([]);
  });

  it("a wrong state is refused before the platform is asked anything", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    for (const wrong of [
      "",
      "nonsense",
      `${state}x`,
      `${crypto.randomUUID()}.${state.split(".")[1]}`,
    ]) {
      expect(said(await returned(platform, wrong))).toEqual(failed("start_again"));
    }
    expect(fake.tokenCalls).toEqual([]);
    expect(await live(account)).toEqual([]);
  });

  it("a state from another browser is refused, and burnt", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    if (platform === "woocommerce") await shopSends(state);
    const name = `scalex_connect_${platform}`;
    const mine = jar.get(name) as string;
    jar.set(name, "another-browser");
    expect(said(await returned(platform, state))).toEqual(failed("start_again"));
    jar.set(name, mine);
    expect(said(await returned(platform, state))).toEqual(failed("start_again"));
    expect(await live(account)).toEqual([]);
  });

  it("a replayed state is refused", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    const nonce = jar.get(`scalex_connect_${platform}`) as string;
    if (platform === "woocommerce") await shopSends(state);
    await returned(platform, state);
    await db.delete(connections).where(eq(connections.account_id, account));
    jar.set(`scalex_connect_${platform}`, nonce);
    const calls = fake.tokenCalls.length;
    expect(said(await returned(platform, state))).toEqual(failed("start_again"));
    expect(fake.tokenCalls).toHaveLength(calls);
    expect(await live(account)).toEqual([]);
  });

  it("another account's state connects neither account, and is burnt", async () => {
    const first = await signIn();
    const state = await toPlatform(platform);
    const nonce = jar.get(`scalex_connect_${platform}`) as string;
    if (platform === "woocommerce") await shopSends(state);
    const second = await signIn();
    jar.set(`scalex_connect_${platform}`, nonce);
    expect(said(await returned(platform, state))).toEqual(failed("foreign"));
    expect(await live(first)).toEqual([]);
    expect(await live(second)).toEqual([]);
    const [attempt] = await db
      .select()
      .from(connectAttempts)
      .where(eq(connectAttempts.account_id, first));
    expect(attempt).toMatchObject({ encrypted_handoff: null });
    expect(attempt?.used_at).not.toBeNull();
  });

  it("an old press is refused", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    await db
      .update(connectAttempts)
      .set({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .where(eq(connectAttempts.account_id, account));
    if (platform === "woocommerce") expect((await shopSends(state)).status).toBe(422);
    expect(said(await returned(platform, state))).toEqual(failed("start_again"));
    expect(await live(account)).toEqual([]);
  });

  it("one permission too many is refused, and nothing is kept", async () => {
    const account = await signIn();
    again({
      squareScopes: ["PAYMENTS_READ", "MERCHANT_PROFILE_READ", "PAYMENTS_WRITE"],
      shopifyScopes: ["read_orders", "read_products", "write_products"],
      token: (call) =>
        call.url.includes("stripe.com")
          ? { status: 200, body: { access_token: "a", refresh_token: "r", scope: "read_write" } }
          : null,
    });
    const state = await toPlatform(platform);
    if (platform === "woocommerce") {
      expect((await shopSends(state, { key_permissions: "read_write" })).status).toBe(422);
      expect(said(await returned(platform, state))).toEqual(failed("unfinished"));
    } else {
      expect(said(await returned(platform, state))).toEqual(failed("too_much"));
    }
    expect(await live(account)).toEqual([]);
  });

  it("signed out of ScaleX on the way back: nothing is taken, and the press is over", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    if (platform === "woocommerce") await shopSends(state);
    const signedIn = new Map(jar);
    jar.delete(AUTH_COOKIE);
    jar.delete(INTAKE_COOKIE);
    expect(said(await returned(platform, state))).toEqual(failed("signed_out"));
    for (const [k, v] of signedIn) jar.set(k, v);
    expect(said(await returned(platform, state))).toEqual(failed("start_again"));
    expect(fake.tokenCalls).toEqual([]);
    expect(await live(account)).toEqual([]);
  });

  it("someone who may only look comes back with it: nothing is connected, and the press is over", async () => {
    const account = await signIn();
    const state = await toPlatform(platform);
    if (platform === "woocommerce") await shopSends(state);
    const [person] = await db.select().from(users).where(eq(users.account_id, account));
    await db.insert(users).values({
      account_id: account,
      email: `one-second-${crypto.randomUUID().slice(0, 8)}@example.com`,
      display_name: "two",
      role: "owner",
    });
    await db.update(users).set({ role: "viewer" }).where(eq(users.id, person!.id));
    expect(said(await returned(platform, state))).toEqual(failed("owner_only"));
    expect(await live(account)).toEqual([]);
    expect(
      await db.select().from(connectAttempts).where(eq(connectAttempts.account_id, account)),
    ).toEqual([]);
  });

  it("the button: only from our own page, only by an owner, only when set up, and once", async () => {
    await signIn();
    expect(said(await press(platform, {}, "cross-site"))).toEqual(failed("start_here"));
    expect(
      said(await routes[platform].start.GET(new NextRequest(at(`${platform}/start`)))),
    ).toEqual(failed("start_here"));
    await signIn("manager");
    expect(said(await press(platform))).toEqual(failed("owner_only"));
    jar.clear();
    expect(said(await press(platform))).toEqual(failed("signed_out"));

    await signIn();
    const state = await toPlatform(platform);
    if (platform === "woocommerce") await shopSends(state);
    await returned(platform, state);
    expect(said(await press(platform))).toEqual(failed("already_connected"));

    process.env.APP_URL = "http://not-secure.example";
    expect(where(await press(platform)).searchParams.get("reason")).toBe("unavailable");
    expect((await returned(platform, state)).status).toBe(303);
  });
});

describe.each(["square", "stripe", "shopify"] as const)("%s's token address", (platform) => {
  it("a spent code, and no answer, each end in a plain word and are asked once", async () => {
    const account = await signIn();
    expect(said(await returned(platform, await toPlatform(platform), "bad-code"))).toMatchObject({
      reason: "refused",
    });
    expect(fake.tokenCalls).toHaveLength(1);
    again({ token: () => "silence" });
    expect(said(await returned(platform, await toPlatform(platform)))).toMatchObject({
      reason: "busy",
    });
    expect(fake.tokenCalls).toHaveLength(1);
    expect(await live(account)).toEqual([]);
  });
});

describe("what each platform is asked for", () => {
  it("Square: the registry's read permissions, our own address, a fresh sign-in", async () => {
    await signIn();
    const url = await leaves(await press("square"));
    expect(url.origin + url.pathname).toBe("https://connect.squareup.com/oauth2/authorize");
    expect(url.searchParams.get("scope")).toBe(
      "PAYMENTS_READ MERCHANT_PROFILE_READ APPOINTMENTS_READ APPOINTMENTS_ALL_READ ORDERS_READ",
    );
    expect(url.searchParams.get("session")).toBe("false");
    expect(url.searchParams.get("redirect_uri")).toBe(at("square/callback"));
  });

  it("Stripe: the app's own page, never Connect's", async () => {
    await signIn();
    const url = await leaves(await press("stripe"));
    expect(url.origin + url.pathname).toBe("https://marketplace.stripe.com/oauth/v2/authorize");
    expect(url.searchParams.has("scope")).toBe(false);
  });

  it("WooCommerce: a read key, named ScaleX, sent to our server", async () => {
    await signIn();
    const url = await leaves(await press("woocommerce"));
    expect(url.origin + url.pathname).toBe(`${FAKE_SITE}/wc-auth/v1/authorize`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      app_name: "ScaleX",
      scope: "read",
      return_url: at("woocommerce/callback"),
      callback_url: at("woocommerce/keys"),
    });
  });

  it("WooCommerce: an address that isn't a public website is refused", async () => {
    await signIn();
    for (const address of [
      "",
      "my shop",
      "http://127.0.0.1",
      "localhost",
      "ftp://a.example",
      "https://a:b@c.example",
    ]) {
      expect(said(await press("woocommerce", { address }))).toMatchObject({ reason: "address" });
    }
  });
});

describe("the page that leaves for the platform", () => {
  it("can't be written into by the address somebody typed", async () => {
    await signIn();
    const typed = `shop.example.com/a"><script>x</script>'&b`;
    const html = await (await press("woocommerce", { address: typed })).text();
    expect(html).not.toContain("<script");
    expect(html.match(/"/g)!.length % 2).toBe(0);
  });
});

describe("WooCommerce's key", () => {
  it("is taken once: a second one is refused, so the shop deletes it", async () => {
    await signIn();
    const state = await toPlatform("woocommerce");
    expect((await shopSends(state)).status).toBe(200);
    expect((await shopSends(state)).status).toBe(422);
  });

  it("is refused with a made-up state, a broken body or a long one", async () => {
    await signIn();
    const state = await toPlatform("woocommerce");
    expect((await shopSends(`${state}x`)).status).toBe(422);
    expect((await shopSends(state, { consumer_key: "sk_something" })).status).toBe(422);
    expect((await shopSends(state, { extra: "x".repeat(5000) })).status).toBe(413);
    const post = (body: string) =>
      wooKeys(new NextRequest(at("woocommerce/keys"), { method: "POST", body }));
    expect((await post("not json")).status).toBe(422);
  });

  it("said yes, but no key ever came: unfinished", async () => {
    await signIn();
    const state = await toPlatform("woocommerce");
    expect(said(await returned("woocommerce", state))).toMatchObject({ reason: "unfinished" });
  });
});

describe("Shopify opening ScaleX", () => {
  const open = (query: URLSearchParams) =>
    shopifyOpen(new NextRequest(`${at("shopify/open")}?${query}`)).then(keep);

  it("asks the shop in the signed address for the two read permissions", async () => {
    await signIn();
    const url = where(
      await open(shopifySigned({ shop: FAKE_SHOP, host: "YWRtaW4", session: "s" })),
    );
    expect(url.origin + url.pathname).toBe(`https://${FAKE_SHOP}/admin/oauth/authorize`);
    expect(url.searchParams.get("scope")).toBe("read_orders,read_products");
    expect(url.searchParams.get("redirect_uri")).toBe(at("shopify/callback"));
  });

  it("refuses an address that isn't signed, is signed by someone else, is old, or names no shop", async () => {
    await signIn();
    const tampered = shopifySigned({ shop: FAKE_SHOP });
    tampered.set("shop", "other-shop.myshopify.com");
    for (const query of [
      new URLSearchParams({ shop: FAKE_SHOP }),
      tampered,
      shopifySigned({ shop: FAKE_SHOP }, new Date(), "someone-else"),
      shopifySigned({ shop: FAKE_SHOP }, new Date(Date.now() - 10 * 60_000)),
      shopifySigned({ shop: "evil.example" }),
      shopifySigned({ shop: "x.myshopify.com.evil.example" }),
    ]) {
      expect(said(await open(query))).toMatchObject({ reason: "start_here" });
    }
  });

  it("a return for another shop than the one opened is refused", async () => {
    const account = await signIn();
    const state = await toPlatform("shopify");
    const query = shopifySigned({ shop: "other-shop.myshopify.com", code: "good-code", state });
    const back = await routes.shopify.back.GET(
      new NextRequest(`${at("shopify/callback")}?${query}`),
    );
    expect(said(back)).toMatchObject({ reason: "start_again" });
    expect(await live(account)).toEqual([]);
  });

  it("signed out: the sign-in still follows at once, and nothing is taken", async () => {
    const url = where(await open(shopifySigned({ shop: FAKE_SHOP })));
    expect(url.pathname).toBe("/admin/oauth/authorize");
    expect(url.searchParams.get("state")).toBe("signed-out");
    expect(said(await returned("shopify", "signed-out"))).toMatchObject({ reason: "signed_out" });
    expect(fake.tokenCalls).toEqual([]);
  });

  it("connected already: the connections screen", async () => {
    await signIn();
    await returned("shopify", await toPlatform("shopify"));
    expect(where(await open(shopifySigned({ shop: FAKE_SHOP }))).href).toBe(
      `${FAKE_ORIGIN}/connections`,
    );
  });
});

describe("the list and the paste box", () => {
  const offers = async () => {
    const body = (await (await list()).json()) as {
      providers: { id: string; one_button: { start: string } | null }[];
    };
    return body.providers.filter((p) => p.one_button !== null).map((p) => p.id);
  };

  it("offers the button only where ScaleX's side is set up", async () => {
    await signIn();
    expect((await offers()).sort()).toEqual([...ONE_BUTTON_PLATFORMS].sort());
    delete process.env.STRIPE_APP_KEY;
    delete process.env.SHOPIFY_APP_INSTALL_URL;
    expect((await offers()).sort()).toEqual(["square", "woocommerce"]);
  });

  it("the paste box takes no sign-in: only a platform's return makes one", async () => {
    const account = await signIn();
    const answer = await paste(
      new NextRequest(at(""), {
        method: "POST",
        body: JSON.stringify({
          provider: "stripe",
          secret: JSON.stringify({
            via: "one_button",
            access_token: "stripe-access-1",
            refresh_token: "r",
            obtained_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 1e6).toISOString(),
            scope: "stripe_apps",
          }),
        }),
      }),
    );
    expect(answer.status).toBe(422);
    expect(await live(account)).toEqual([]);
  });
});
