// Lex's route with real requests: closed until it is switched on, for whom it
// is open, and what comes down the line. What it does is lib/clips/lex's tests.

import "dotenv/config";
import type * as NextServer from "next/server";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../../../../db";
import { clipRemovals } from "../../../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../../../lib/auth/access";
import { openSession } from "../../../../../lib/auth/service";
import type * as Model from "../../../../../lib/clips/lex/model";
import { answers, standIn } from "../../../../../lib/clips/lex/test-llm";
import { openProject } from "../../../../../lib/clips/projects";
import type { TestBusiness } from "../../../../../lib/clips/test-business";
import { removeBusiness, testBusiness } from "../../../../../lib/clips/test-business";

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
vi.mock("next/server", async (real) => ({
  ...(await real<typeof NextServer>()),
  after: () => undefined,
}));
const played = vi.hoisted(() => ({ llm: null as unknown }));
vi.mock("../../../../../lib/clips/lex/model", async (real) => ({
  ...(await real<typeof Model>()),
  get liveLexLlm() {
    return played.llm;
  },
}));
const { GET, POST } = await import("./route");

let mine: TestBusiness;
let id: string;
const tokens = new Map<string, string>();
const as = (who: "owner" | "viewer" | null) => {
  jar.clear();
  jar.set(INTAKE_COOKIE, signProfileCookie(mine.profile_id));
  if (who) jar.set(AUTH_COOKIE, tokens.get(mine[who].id)!);
};
const post = (body: unknown, site = "same-origin") =>
  POST(
    new NextRequest(`http://localhost:3000/api/clips/${id}/lex`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": site },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
const get = () =>
  GET(new NextRequest(`http://localhost:3000/api/clips/${id}/lex`), {
    params: Promise.resolve({ id }),
  });

beforeAll(async () => {
  mine = await testBusiness();
  for (const u of [mine.owner, mine.viewer]) tokens.set(u.id, (await openSession(u)).session_token);
  id = (await openProject({ profileId: mine.profile_id, userId: mine.owner.id })).id;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await removeBusiness(mine);
  await db.delete(clipRemovals);
});

describe("/api/clips/<id>/lex", () => {
  it.each(["", "off", "true", "ON"])("isn't there with CLIP_LEX at '%s'", async (v) => {
    vi.stubEnv("CLIP_LEX", v);
    as("owner");
    expect((await post({ say: "x", version: 1 })).status).toBe(404);
    expect((await get()).status).toBe(404);
  });

  it("is for somebody signed in who may edit, from our own page", async () => {
    vi.stubEnv("CLIP_LEX", "on");
    as(null);
    expect((await post({ say: "x", version: 1 })).status).toBe(401);
    as("viewer");
    expect((await post({ say: "x", version: 1 })).status).toBe(403);
    expect((await get()).status).toBe(200);
    as("owner");
    expect((await post({ say: "x", version: 1 }, "cross-site")).status).toBe(403);
  });

  it("answers in lines, a failure in the reader's words", async () => {
    vi.stubEnv("CLIP_LEX", "on");
    as("owner");
    played.llm = standIn([answers.done("Hello."), answers.ends("refusal")]);
    const res = await post({ say: "x", version: 1 });
    expect(res.headers.get("content-type")).toContain("x-ndjson");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const lines = async (r: Response) =>
      (await r.text())
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect((await lines(res)).slice(1)).toEqual([
      { t: "text", s: "Hello." },
      { t: "done", text: "Hello." },
    ]);
    const no = (await lines(await post({ say: "y", version: 1 }))).at(-1)!;
    expect(no).toMatchObject({ t: "fail", code: "lexDeclined" });
    expect(no.error).toMatch(/Lex can't help with this one/);
  });

  it("names the newer version to a page that has an older one", async () => {
    vi.stubEnv("CLIP_LEX", "on");
    as("owner");
    const res = await post({ say: "x", version: 7 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ version: 1 });
  });
});
