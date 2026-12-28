// POST /api/connections/show-lex (task 120) as real requests: who may ask, how
// often, and that nothing of the picture is written down. The model is stood in
// for; sessions and the daily count are the database's own.

import "dotenv/config";
import { like } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../../db";
import { rateLimits, users } from "../../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../../lib/auth/access";
import type { Role } from "../../../../lib/auth/roles";
import { openSession } from "../../../../lib/auth/service";
import type * as Shown from "../../../../lib/connectors/show-lex";
import { SHOW_LEX_MAX_BYTES, SHOW_LEX_PER_DAY } from "../../../../lib/connectors/show-lex-words";
import { bootstrapIntake } from "../../../../lib/intake/service";

const jar = vi.hoisted(() => new Map<string, string>());
const model = vi.hoisted(() => ({ asked: 0, answer: "", fails: null as Error | null }));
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
vi.mock("../../../../lib/connectors/show-lex", async (importOriginal) => ({
  ...(await importOriginal<typeof Shown>()),
  liveShowLexLlm: () => async () => {
    model.asked += 1;
    if (model.fails !== null) throw model.fails;
    return model.answer;
  },
}));

const { POST } = await import("./route");
const URL = "http://localhost:3000/api/connections/show-lex";
const SECRET = "written-in-the-picture";
const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(SECRET)]);
const logged: string[] = [];
const accounts: string[] = [];

beforeAll(() => {
  for (const k of ["log", "warn", "error"] as const) {
    vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logged.push(a.join(" ")));
  }
});
beforeEach(() => {
  vi.stubEnv("APP_URL", "http://localhost:3000");
  logged.length = 0;
  model.asked = 0;
  model.fails = null;
  model.answer = JSON.stringify({ where: "make_key", part: "do", private: false });
});
afterAll(async () => {
  for (const id of accounts) {
    await db.delete(rateLimits).where(like(rateLimits.key, `show-lex:${id}%`));
  }
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function signedInAs(role: Role) {
  const boot = await bootstrapIntake();
  accounts.push(boot.account_id);
  const add = async (r: Role) => {
    const [made] = await db
      .insert(users)
      .values({
        account_id: boot.account_id,
        email: `sl-${crypto.randomUUID()}@example.com`,
        display_name: "sl",
        role: r,
      })
      .returning();
    return made;
  };
  const owner = await add("owner");
  const user = role === "owner" ? owner : await add(role);
  if (!user) throw new Error("fixture user");
  jar.clear();
  jar.set(AUTH_COOKIE, (await openSession(user)).session_token);
  jar.set(INTAKE_COOKIE, signProfileCookie(boot.profile_id));
  return boot;
}

async function send(over: { id?: string; picture?: Uint8Array; site?: string } = {}) {
  const body = new FormData();
  body.set("id", over.id ?? "stripe");
  body.set("device", "windows");
  const bytes = Uint8Array.from(over.picture ?? PICTURE);
  body.set("picture", new Blob([bytes], { type: "image/jpeg" }), "x.jpg");
  const res = await POST(
    new NextRequest(URL, {
      method: "POST",
      headers: { "sec-fetch-site": over.site ?? "same-origin" },
      body,
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("showing Lex a screen", () => {
  it("answers an owner with the step, and logs the business and the step only", async () => {
    const { account_id } = await signedInAs("owner");
    const res = await send();
    expect(res).toEqual({
      status: 200,
      body: { where: { step: "make_key", part: { of: "do" } }, private: false },
    });
    const log = logged.join("\n");
    expect(log).toContain(account_id);
    expect(log).not.toContain(SECRET);
    expect(log).not.toContain(Buffer.from(PICTURE).toString("base64").slice(0, 16));
  });
  it("is an owner's to ask, from ScaleX's own page", async () => {
    jar.clear();
    expect((await send()).status).toBe(401);
    await signedInAs("viewer");
    expect((await send()).status).toBe(403);
    await signedInAs("owner");
    expect((await send({ site: "cross-site" })).status).toBe(403);
    expect(model.asked).toBe(0);
  });
  it("refuses what is no picture, too big, or for no connection, before any call", async () => {
    await signedInAs("owner");
    expect(await send({ picture: new TextEncoder().encode("hello") })).toEqual({
      status: 415,
      body: { reason: "picture" },
    });
    const big = new Uint8Array(SHOW_LEX_MAX_BYTES + 1);
    big.set(PICTURE);
    expect((await send({ picture: big })).body).toEqual({ reason: "too_big" });
    expect((await send({ id: "constructor" })).status).toBe(400);
    expect(model.asked).toBe(0);
  });
  it("stops at the day's number, for that business alone", async () => {
    await signedInAs("owner");
    for (let i = 0; i < SHOW_LEX_PER_DAY; i += 1) expect((await send()).status).toBe(200);
    expect(await send()).toEqual({ status: 429, body: { reason: "too_many" } });
    expect(model.asked).toBe(SHOW_LEX_PER_DAY);
    await signedInAs("owner");
    expect((await send()).status).toBe(200);
  });
  it("says it couldn't look when the call fails, and logs no more than what failed", async () => {
    await signedInAs("owner");
    model.fails = new TypeError(`sent ${SECRET}`);
    expect(await send()).toEqual({ status: 502, body: { reason: "unavailable" } });
    expect(logged.join("\n")).toContain("TypeError");
    expect(logged.join("\n")).not.toContain(SECRET);
  });
});
