// "Sync now" for a signed-in platform (TASKS-TEDI 159), as real requests
// through the real door: a manager may, a viewer may not; only the three
// platforms it reads; and only the account's own connection, never another's.

import "dotenv/config";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../../../db";
import { connections, users } from "../../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../../lib/auth/access";
import type { Role } from "../../../../lib/auth/roles";
import { openSession } from "../../../../lib/auth/service";
import { overrideExecuteReadSourceForTests } from "../../../../lib/connectors/execute-reads";
import {
  connectForExecution,
  expectedExecutionScopes,
} from "../../../../lib/execution/connections";
import { MAX_CONSECUTIVE_FAILURES } from "../../../../lib/connectors/sync";
import { fakeTikTok } from "../../../../lib/tiktok/fake";
import { createTikTokAdsReadSource } from "../../../../lib/tiktok/read";
import { bootstrapIntake } from "../../../../lib/intake/service";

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

const tiktok = fakeTikTok();
let restore = () => undefined as void;
beforeAll(() => {
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in tests")));
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  restore = overrideExecuteReadSourceForTests(
    "tiktok_ads",
    createTikTokAdsReadSource({ fetch: tiktok.fetch, sleep: async () => undefined }),
  );
});
afterAll(() => {
  restore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function member(role: Role) {
  const boot = await bootstrapIntake();
  // An account always keeps an owner: the owner first, then the person signed in.
  const add = async (r: Role) => {
    const [u] = await db
      .insert(users)
      .values({
        account_id: boot.account_id,
        email: `read-${r}-${crypto.randomUUID().slice(0, 8)}@example.com`,
        display_name: "read",
        role: r,
      })
      .returning();
    if (!u) throw new Error("fixture user");
    return u;
  };
  const owner = await add("owner");
  const u = role === "owner" ? owner : await add(role);
  const s = await openSession(u);
  jar.clear();
  jar.set(AUTH_COOKIE, s.session_token);
  jar.set(INTAKE_COOKIE, signProfileCookie(boot.profile_id));
  return boot;
}

const ask = async (provider: unknown) =>
  POST(
    new NextRequest("http://localhost:3000/api/connections/read", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ provider }),
    }),
  );

const connect = (accountId: string, token: string) =>
  connectForExecution({
    accountId,
    provider: "tiktok_ads",
    secret: JSON.stringify({
      v: 1,
      access_token: token,
      advertiser_ids: ["7000000000001"],
      scope_ids: [100, 200, 201, 44],
    }),
    verify: async () => ({ granted_scopes: expectedExecutionScopes("tiktok_ads") }),
  });

const rowOf = async (id: string) =>
  (await db.select().from(connections).where(eq(connections.id, id)))[0];

describe("POST /api/connections/read", () => {
  it("reads the account's own connection now, for a manager too", async () => {
    const boot = await member("manager");
    const { id } = await connect(boot.account_id, "tt-fake-long-term-token");
    const res = await ask("tiktok_ads");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: "read" });
    expect((await rowOf(id))?.last_sync_at).not.toBeNull();
  });

  it("says a read failed, and one the platform refused needs fixing at once", async () => {
    const boot = await member("owner");
    const { id } = await connect(boot.account_id, "taken-back");
    expect(await (await ask("tiktok_ads")).json()).toEqual({ state: "failed" });
    expect((await rowOf(id))?.status).toBe("failed");
    // Stopped: there is nothing to read until it is signed in to again.
    expect(await (await ask("tiktok_ads")).json()).toEqual({ state: "not_connected" });
  });

  it("keeps the connection however often a pressed read fails: only the daily run counts", async () => {
    const boot = await member("owner");
    const { id } = await connect(boot.account_id, "tt-fake-long-term-token");
    const down = overrideExecuteReadSourceForTests("tiktok_ads", {
      id: "tiktok_ads",
      label: "TikTok Ads",
      pull: () => Promise.reject(new Error("TikTok is down")),
    });
    for (let i = 0; i < MAX_CONSECUTIVE_FAILURES + 1; i += 1) {
      expect(await (await ask("tiktok_ads")).json()).toEqual({ state: "failed" });
    }
    down();
    restore = overrideExecuteReadSourceForTests(
      "tiktok_ads",
      createTikTokAdsReadSource({ fetch: tiktok.fetch, sleep: async () => undefined }),
    );
    expect(await rowOf(id)).toMatchObject({ status: "connected", failure_count: 0 });
    expect(await (await ask("tiktok_ads")).json()).toEqual({ state: "read" });
  });

  it("never reads another account's connection", async () => {
    const theirs = await member("owner");
    const { id } = await connect(theirs.account_id, "tt-fake-long-term-token");
    await member("owner");
    expect(await (await ask("tiktok_ads")).json()).toEqual({ state: "not_connected" });
    expect((await rowOf(id))?.last_sync_at).toBeNull();
  });

  it("refuses a viewer, nobody signed in, and any platform it doesn't read", async () => {
    await member("owner");
    for (const p of ["meta_ads", "tiktok_publish", "stripe", null]) {
      expect((await ask(p)).status, String(p)).toBe(422);
    }
    await member("viewer");
    expect((await ask("tiktok_ads")).status).toBe(403);
    jar.clear();
    expect((await ask("tiktok_ads")).status).toBe(401);
  });
});
