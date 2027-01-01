// A person who signed up a moment ago and did nothing else (TASKS-TEDI 182):
// no interview, no report, no plan, not a test store. With the service open to
// everyone the sign-in opens for each platform. Opening it loosens nothing:
// what ScaleX may do there is still held by the business's first month.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../../db";
import {
  accounts,
  authSessions,
  businessProfiles,
  connectAttempts,
  executionHalts,
  intakeEvents,
  rateLimits,
  users,
} from "../../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../../lib/auth/access";
import { signInWithEmail } from "../../../../lib/auth/sign-in";
import { SERVICE_PROVIDER } from "../../../../lib/execution/posting-service-route";
import { authorize } from "../../../../lib/ladder/ladder";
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
const start = await import("./start/route");

const ORIGIN = "https://app.test";
const PLATFORMS = ["instagram", "facebook", "tiktok"] as const;
const NAMES = ["ZERNIO_API_KEY", "POSTING_SERVICE_OPEN_TO", "APP_URL", "STRIPE_SECRET_KEY"];
const saved = NAMES.map((n) => [n, process.env[n]] as const);
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
let service: FakePostingService;
const made: { account_id: string; profile_id: string }[] = [];

beforeEach(() => {
  service = fakePostingService();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await service.fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
  put("ZERNIO_API_KEY", FAKE_KEY);
  put("APP_URL", ORIGIN);
  // Payments are on, and this business has paid nothing.
  put("STRIPE_SECRET_KEY", "sk_test_not_a_key");
  jar.clear();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  saved.forEach(([n, v]) => put(n, v));
  for (const { account_id, profile_id } of made) {
    await db.delete(executionHalts).where(eq(executionHalts.account_id, account_id));
    await db.delete(connectAttempts).where(eq(connectAttempts.account_id, account_id));
    await db
      .delete(rateLimits)
      .where(eq(rateLimits.key, `mark:posting_service_started:${account_id}`));
    await db.delete(authSessions).where(eq(authSessions.account_id, account_id));
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, profile_id));
    await db.update(accounts).set({ owner_user_id: null }).where(eq(accounts.id, account_id));
    await db.delete(users).where(eq(users.account_id, account_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, profile_id));
    await db.delete(accounts).where(eq(accounts.id, account_id));
  }
});

/** Signed up with an email nobody used before, the way every first visit ends. */
async function newPerson() {
  const s = await signInWithEmail(`new-${crypto.randomUUID()}@test.local`, null);
  const [profile] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, s.account_id));
  const b = { account_id: s.account_id, profile_id: profile!.id };
  made.push(b);
  jar.set(AUTH_COOKIE, s.session_token);
  jar.set(INTAKE_COOKIE, signProfileCookie(b.profile_id));
  return b;
}
const press = (platform: string) =>
  start.POST(
    new NextRequest(`${ORIGIN}/api/connections/posting-service/start`, {
      method: "POST",
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ platform, confirmation: "allow" }).toString(),
    }),
  );

describe("a business that signed up a moment ago", () => {
  it.each(PLATFORMS)("open to everyone: the sign-in for %s opens", async (platform) => {
    put("POSTING_SERVICE_OPEN_TO", "everyone");
    await newPerson();
    const gone = await press(platform);
    expect(gone.status).toBe(200);
    expect(await gone.text()).toContain("https://zernio.com/connect/");
    expect(service.sent("POST", "/connections").at(-1)!.body).toMatchObject({ platform });
  });

  it.each(PLATFORMS)(
    "test stores only: %s goes back with the reason, and nothing is asked",
    async (platform) => {
      put("POSTING_SERVICE_OPEN_TO", undefined);
      await newPerson();
      const sent = await press(platform);
      expect(sent.status).toBe(303);
      expect(sent.headers.get("location")).toContain("reason=not_open");
      expect(service.calls).toHaveLength(0);
    },
  );

  it("the stop holds posting, not connecting", async () => {
    put("POSTING_SERVICE_OPEN_TO", "everyone");
    const b = await newPerson();
    await db.insert(executionHalts).values({ account_id: b.account_id });
    expect((await press("instagram")).status).toBe(200);
  });

  it("opening it to everyone leaves the first month as it is: nothing acts there yet", async () => {
    put("POSTING_SERVICE_OPEN_TO", "everyone");
    const b = await newPerson();
    for (const platform of PLATFORMS) {
      expect((await authorize(b.profile_id, SERVICE_PROVIDER[platform])).state).toBe("SHADOW");
    }
  });
});
