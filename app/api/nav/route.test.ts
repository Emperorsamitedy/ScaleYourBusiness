// GET /api/nav's bell list and POST /api/nav/reminders through the real door
// (only next/headers' cookie jar is stood in): the first few open questions,
// dated only when asked, the reminders for whoever may connect, and one put
// away for good by an owner alone (TASKS-TEDI items 25, 26, 56).

import "dotenv/config";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import {
  accountModules,
  connections,
  fieldRecords,
  intakeEvents,
  proposals,
  users,
} from "../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../lib/auth/access";
import type { Role } from "../../../lib/auth/roles";
import { openSession } from "../../../lib/auth/service";
import { loadBank } from "../../../lib/bank/loader";
import { bootstrapIntake } from "../../../lib/intake/service";
import { finishRun, startRun } from "../../../lib/report/runs";
import type { NavCounts } from "./route";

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

const { GET } = await import("./route");
const { POST } = await import("./reminders/route");

const SHOWN = "2026-12-03T10:00:00.000Z";
const tokens: Partial<Record<Role, string>> = {};
let profileId: string;
let accountId: string;

function signInAs(role: Role) {
  jar.clear();
  jar.set(AUTH_COOKIE, tokens[role]!);
  jar.set(INTAKE_COOKIE, signProfileCookie(profileId));
}

const read = async () => (await (await GET()).json()) as NavCounts;

const putAway = (platform: unknown, site = "same-origin") =>
  POST(
    new NextRequest("http://localhost:3000/api/nav/reminders", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": site },
      body: JSON.stringify({ platform }),
    }),
  );

beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
  const boot = await bootstrapIntake();
  ({ profile_id: profileId, account_id: accountId } = boot);
  for (const role of ["owner", "manager"] as const) {
    const [u] = await db
      .insert(users)
      .values({
        account_id: accountId,
        email: `nav-${crypto.randomUUID().slice(0, 8)}@example.com`,
        display_name: "nav",
        role,
      })
      .returning();
    tokens[role] = (await openSession(u!)).session_token;
  }
  await db.insert(fieldRecords).values({
    profile_id: profileId,
    section: "revenue",
    field_key: "revenue.payment.provider",
    value: { code: "stripe" },
    status: "answered",
    confidence: "0.750",
    source: { kind: "owner_input" },
    observed_at: SHOWN,
    recorded_at: SHOWN,
  });
});

describe("the bell's open questions", () => {
  it("names a handful of them all, the asked one first with its date and the rest with none", async () => {
    signInAs("owner");
    const before = await read();
    expect(before.open_questions).toBeGreaterThan(5);
    expect(before.open_first).toHaveLength(5);
    expect(before.open_first!.every((q) => q.asked_at === null)).toBe(true);

    const last = before.open_first![4]!;
    await db
      .insert(intakeEvents)
      .values({ profile_id: profileId, question_id: last.id, kind: "question_shown", at: SHOWN });
    const after = await read();
    expect(after.open_questions).toBe(before.open_questions); // shown is not answered
    expect(after.open_first![0]).toEqual({ ...last, asked_at: SHOWN });
    expect(after.open_first!.slice(1).every((q) => q.asked_at === null)).toBe(true);
  });
});

// Levi's list of 30 December, points 1 and 14.
describe("the decisions and the report being written", () => {
  it("names the newest decisions by their own sentence, and says how far the report is", async () => {
    signInAs("owner");
    expect(await read()).toMatchObject({ pending: 0, pending_first: [], report_running: null });
    for (let n = 1; n <= 6; n++) {
      await db.insert(proposals).values({
        profile_id: profileId,
        module: "content",
        action: { summary: `Decision ${n}` },
        scenario: {},
        reversibility: {},
        created_at: `2026-12-0${n}T10:00:00.000Z`,
        expires_at: "2027-12-01T10:00:00.000Z",
      });
    }
    const run = await startRun(profileId);
    const nav = await read();
    expect(nav.pending).toBe(6);
    expect(nav.pending_first!.map((p) => p.title)).toEqual(
      [6, 5, 4, 3, 2].map((n) => `Decision ${n}`),
    );
    expect(nav.report_running).toMatchObject({ id: run, step: "reading" });
    await finishRun(run!, "failed");
    expect((await read()).report_running).toBeNull();
  });
});

describe("the count beside Connected platforms", () => {
  it("is the page's own: each platform once, no file brought in, what stopped said apart", async () => {
    signInAs("owner");
    expect(await read()).toMatchObject({ connections: 0, reading: 0, needs_reconnect: 0 });
    const held = (provider: string, over: Partial<typeof connections.$inferInsert> = {}) => ({
      account_id: accountId,
      provider,
      status: "connected" as const,
      ...over,
    });
    await db
      .insert(connections)
      .values([
        held("shopify"),
        held("shopify_write", { purpose: "execute" }),
        held("tiktok_publish", { purpose: "execute" }),
        held("google_ads", { purpose: "execute" }),
        held("bookings_import", { purpose: "import" }),
        held("square", { status: "failed" }),
        held("ga4", { status: "paused" }),
        held("woocommerce", { status: "disconnected" }),
      ]);
    // Shopify, TikTok and Google Ads; TikTok only posts, so two of them read.
    expect(await read()).toMatchObject({ connections: 3, reading: 2, needs_reconnect: 2 });
    await db.delete(connections).where(eq(connections.account_id, accountId));
  });
});

describe("the reminders to connect", () => {
  it("are shown to an owner, who may connect, and not to a manager, who may not", async () => {
    signInAs("owner");
    expect((await read()).to_connect).toEqual([
      { platform: "stripe", name: "Stripe", href: "/connections?tab=read&focus=cn-src-stripe" },
    ]);
    signInAs("manager");
    expect((await read()).to_connect).toEqual([]);
  });

  it("are put away by an owner from ScaleX only, and then stay away", async () => {
    signInAs("manager");
    expect((await putAway("stripe")).status).toBe(403);
    signInAs("owner");
    expect((await putAway("stripe", "cross-site")).status).toBe(403);
    expect((await putAway("etsy")).status).toBe(422);
    expect(
      await db.select().from(accountModules).where(eq(accountModules.account_id, accountId)),
    ).toEqual([]);

    expect((await putAway("stripe")).status).toBe(200);
    expect((await read()).to_connect).toEqual([]);
  });
});
