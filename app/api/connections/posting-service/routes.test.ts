// Signing in through the posting service by its real routes (TASKS-TEDI 144):
// a real session, a fake of the service behind the global fetch. Who may
// press, from where, what the browser is handed, and that the team's key is
// in no answer and no line.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../../db";
import { authSessions, connections, users } from "../../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../../lib/auth/access";
import type { Role } from "../../../../lib/auth/roles";
import { openSession } from "../../../../lib/auth/service";
import type { ServiceBusiness } from "../../../../lib/content/posting-service-fixture";
import {
  cleanUpServiceBusinesses,
  serviceBusiness,
} from "../../../../lib/content/posting-service-fixture";
import { STATE_PARAM } from "../../../../lib/execution/posting-service-login";
import type { FakePostingService } from "../../../../lib/posting-service/fake";
import { FAKE_KEY, fakePostingService } from "../../../../lib/posting-service/fake";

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

const base = await import("./route");
const start = await import("./start/route");
const callback = await import("./callback/route");
const execute = await import("../execute/route");

const ORIGIN = "https://app.test";
const saved = {
  key: process.env.ZERNIO_API_KEY,
  url: process.env.APP_URL,
  open: process.env.POSTING_SERVICE_OPEN_TO,
};
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
let service: FakePostingService = fakePostingService();
const lines: string[] = [];
const accountsMade: string[] = [];

beforeAll(() => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await service.fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
  }
});
beforeEach(() => {
  service = fakePostingService();
  put("ZERNIO_API_KEY", FAKE_KEY);
  put("POSTING_SERVICE_OPEN_TO", "everyone");
  put("APP_URL", ORIGIN);
  jar.clear();
  lines.length = 0;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  put("ZERNIO_API_KEY", saved.key);
  put("POSTING_SERVICE_OPEN_TO", saved.open);
  put("APP_URL", saved.url);
  for (const id of accountsMade) {
    await db.delete(authSessions).where(eq(authSessions.account_id, id));
  }
  await cleanUpServiceBusinesses();
});

/** Signed in to a business of their own, as its owner or as someone with less. */
async function signIn(b: ServiceBusiness, role: Role = "owner"): Promise<void> {
  accountsMade.push(b.account_id);
  const [added] =
    role === "owner"
      ? await db.select().from(users).where(eq(users.id, b.user_id))
      : await db
          .insert(users)
          .values({
            account_id: b.account_id,
            email: `ps-${role}-${crypto.randomUUID()}@test.local`,
            display_name: role,
            role,
          })
          .returning();
  jar.set(AUTH_COOKIE, (await openSession(added!)).session_token);
  jar.set(INTAKE_COOKIE, signProfileCookie(b.profile_id));
}

const at = (path: string) => `${ORIGIN}/api/connections/posting-service${path}`;
const press = (fields: Record<string, string>, site = "same-origin") =>
  start.POST(
    new NextRequest(at("/start"), {
      method: "POST",
      headers: {
        "sec-fetch-site": site,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(fields).toString(),
    }),
  );
const remove = (handler: typeof base.DELETE, id: string, site = "same-origin") =>
  handler(
    new NextRequest(at(""), {
      method: "DELETE",
      headers: { "sec-fetch-site": site, "content-type": "application/json" },
      body: JSON.stringify({ id }),
    }),
  );
const reasonOf = (r: Response) =>
  new URL(r.headers.get("location") as string).searchParams.get("reason");
const statusOf = async (id: string) =>
  (await db.select().from(connections).where(eq(connections.id, id)))[0]!.status;

const GOOD = { platform: "instagram", confirmation: "allow" };

describe("the press", () => {
  it("only the owner, only from our own page, only with the word", async () => {
    const b = await serviceBusiness(service);
    expect(reasonOf(await press(GOOD))).toBe("signed_out");
    await signIn(b, "manager");
    expect(reasonOf(await press(GOOD))).toBe("owner_only");
    await signIn(b);
    expect(reasonOf(await press(GOOD, "cross-site"))).toBe("start_here");
    expect(reasonOf(await press({ ...GOOD, confirmation: "yes" }))).toBe("word");
    expect(reasonOf(await press({ ...GOOD, platform: "x" }))).toBe("start_here");
    expect(service.calls).toHaveLength(0);
  });

  it("goes there and back: connected, with the key in no answer, header or line", async () => {
    const b = await serviceBusiness(service);
    await signIn(b);
    const gone = await press(GOOD);
    expect(gone.status).toBe(200);
    const page = await gone.text();
    expect(page).toContain("https://zernio.com/connect/welcome");
    const cookie = gone.headers.getSetCookie().join("\n");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    const [pair = ""] = cookie.split(";");
    jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));

    const account = service.finishSignIn();
    const sent = service.sent("POST", "/connections")[0]!.body as { redirectUrl: string };
    const state = new URL(sent.redirectUrl).searchParams.get(STATE_PARAM)!;
    const back = () => callback.GET(new NextRequest(`${at("/callback")}?${STATE_PARAM}=${state}`));
    const done = await back();
    expect(done.headers.get("location")).toBe(
      `${ORIGIN}/connections?posting=connected&platform=instagram`,
    );
    // The same address again connects nothing.
    expect(reasonOf(await back())).toBe("start_again");

    const view = await (await base.GET()).text();
    expect(JSON.parse(view)).toMatchObject({
      cards: [{ state: "connected", route: "service" }, {}, {}],
    });
    const seen = [
      page,
      cookie,
      done.headers.get("location"),
      view,
      sent.redirectUrl,
      ...lines,
    ].join("\n");
    expect(seen).not.toContain(FAKE_KEY);
    expect(view).not.toContain(account.id);
  });
});

describe("coming back as someone who may not give the permission", () => {
  it("connects nothing, takes the account off again, and the press is spent", async () => {
    const b = await serviceBusiness(service);
    await signIn(b);
    const gone = await press(GOOD);
    const [pair = ""] = gone.headers.getSetCookie().join("\n").split(";");
    service.finishSignIn();
    const sent = service.sent("POST", "/connections")[0]!.body as { redirectUrl: string };
    const state = new URL(sent.redirectUrl).searchParams.get(STATE_PARAM)!;
    const back = () => {
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
      return callback.GET(new NextRequest(`${at("/callback")}?${STATE_PARAM}=${state}`));
    };
    await signIn(b, "manager");
    expect(["owner_only", "foreign"]).toContain(reasonOf(await back()));
    expect(service.accounts).toHaveLength(0);
    await signIn(b);
    expect(reasonOf(await back())).toBe("start_again");
  });
});

describe("without the key", () => {
  it("what is held is still shown and can be disconnected; nothing else is there", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const none = await serviceBusiness(service);
    put("ZERNIO_API_KEY", undefined);
    await signIn(none);
    expect((await base.GET()).status).toBe(404);
    expect((await press(GOOD)).status).toBe(404);
    await signIn(b);
    expect(await (await base.GET()).json()).toMatchObject({ cards: [{ state: "not_working" }] });
    const id = b.connected.instagram!.connection_id;
    // Posting ends here at once; the service is asked when the key is back.
    expect(await (await remove(base.DELETE, id)).json()).toMatchObject({ removed: false });
    expect(await statusOf(id)).toBe("disconnected");
  });
});

describe("a business the service isn't open to", () => {
  it("is sent back with the reason, and nothing is asked of the service", async () => {
    put("POSTING_SERVICE_OPEN_TO", undefined);
    await signIn(await serviceBusiness(service));
    const sent = await press(GOOD);
    expect(sent.status).toBe(303);
    expect(new URL(sent.headers.get("location")!).searchParams.get("reason")).toBe("not_open");
    expect((await base.GET()).status).toBe(404);
    expect(service.sent("POST", "/connections")).toHaveLength(0);
  });
});

describe("disconnecting", () => {
  it("only the owner's, only from our own page, and only their own", async () => {
    const mine = await serviceBusiness(service, { connect: ["instagram"] });
    const other = await serviceBusiness(service);
    const id = mine.connected.instagram!.connection_id;
    expect((await remove(base.DELETE, id)).status).toBe(401);
    await signIn(mine, "manager");
    expect((await remove(base.DELETE, id)).status).toBe(403);
    await signIn(mine);
    expect((await remove(base.DELETE, id, "cross-site")).status).toBe(403);
    await signIn(other);
    expect((await remove(base.DELETE, id)).status).toBe(404);
    expect(await statusOf(id)).toBe("connected");
    await signIn(mine);
    expect(await (await remove(base.DELETE, id)).json()).toMatchObject({ removed: true });
    expect(await statusOf(id)).toBe("disconnected");
  });

  it("the older disconnect takes the account off the service too, and never takes a pasted one", async () => {
    const b = await serviceBusiness(service, { connect: ["facebook"] });
    await signIn(b);
    const pasted = await execute.POST(
      new NextRequest(`${ORIGIN}/api/connections/execute`, {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body: JSON.stringify({
          provider: "instagram_service",
          secret: JSON.stringify({
            v: 1,
            service: "zernio",
            platform: "instagram",
            profile_id: "someone-elses",
            account_id: "someone-elses",
          }),
          confirmation: "allow",
        }),
      }),
    );
    expect(pasted.status).toBe(422);
    const { connection_id, account } = b.connected.facebook!;
    expect((await remove(execute.DELETE, connection_id)).status).toBe(200);
    expect(service.sent("DELETE", `/accounts/${account.id}`)).toHaveLength(1);
    expect(service.accounts).toHaveLength(0);
  });
});
