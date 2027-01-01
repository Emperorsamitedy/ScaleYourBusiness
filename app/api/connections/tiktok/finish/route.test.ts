// The owner's pick of TikTok ad accounts, through the real door (TASKS-TEDI
// 159): an owner's alone, only where ScaleX has its TikTok app, and only while
// a sign-in waits. Nothing here reaches TikTok.

import "dotenv/config";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../../../../db";
import { users } from "../../../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../../../lib/auth/access";
import { openSession } from "../../../../../lib/auth/service";
import { bootstrapIntake } from "../../../../../lib/intake/service";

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

const { POST } = await import("./route");

const fetched = vi.fn(() => Promise.reject(new Error("no network in tests")));
beforeAll(() => {
  vi.stubGlobal("fetch", fetched);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => {
  expect(fetched).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function app(on: boolean) {
  vi.stubEnv("TIKTOK_ADS_APP_ID", on ? "7300000000000000001" : "");
  vi.stubEnv("TIKTOK_ADS_SECRET", on ? "app-secret" : "");
  vi.stubEnv(
    "TIKTOK_ADS_REDIRECT_URI",
    on ? "https://syb.test/api/connections/tiktok/callback" : "",
  );
}

async function signedIn(role: "owner" | "manager") {
  const boot = await bootstrapIntake();
  // An account always keeps an owner: the owner first.
  const add = async (r: "owner" | "manager") => {
    const [u] = await db
      .insert(users)
      .values({
        account_id: boot.account_id,
        email: `pick-${r}-${crypto.randomUUID().slice(0, 8)}@example.com`,
        display_name: "pick",
        role: r,
      })
      .returning();
    if (!u) throw new Error("fixture user");
    return u;
  };
  const owner = await add("owner");
  const s = await openSession(role === "owner" ? owner : await add(role));
  jar.clear();
  jar.set(AUTH_COOKIE, s.session_token);
  jar.set(INTAKE_COOKIE, signProfileCookie(boot.profile_id));
}

const pick = () =>
  POST(
    new NextRequest("https://syb.test/api/connections/tiktok/finish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ advertiser_ids: ["7000000000001"] }),
    }),
  );

describe("POST /api/connections/tiktok/finish", () => {
  it("is the owner's alone", async () => {
    app(true);
    await signedIn("manager");
    expect((await pick()).status).toBe(403);
    jar.clear();
    expect((await pick()).status).toBe(401);
  });

  it("says why nothing was connected: no TikTok app here, or no sign-in waiting", async () => {
    await signedIn("owner");
    app(false);
    const without = await pick();
    expect(without.status).toBe(503);
    expect(await without.json()).toEqual({ reason: "unavailable" });
    app(true);
    const none = await pick();
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({ reason: "start_again" });
  });
});
