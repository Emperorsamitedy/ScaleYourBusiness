// The marketing plan against a real database (TASKS-MARKETING M-1): drawn up
// from the owner's own facts, one draft and one approved plan at a time, every
// step in the decision log, nothing proposed or carried out, and closed to a
// viewer, to another business and to an idea. No network, no model.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import {
  businessProfiles,
  channels,
  connections,
  customerSegments,
  decisionLog,
  goals,
  marketingPlans,
  metricObservations,
  offers,
  proposals,
  users,
} from "../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../lib/auth/access";
import type { Role } from "../../../lib/auth/roles";
import { openSession } from "../../../lib/auth/service";
import { createField } from "../../../lib/core/field";
import { fieldId } from "../../../lib/core/ids";
import { isoDateTime } from "../../../lib/core/iso";
import { money } from "../../../lib/core/money";
import { bootstrapIntake } from "../../../lib/intake/service";
import { readTest, runPlanDay } from "../../../lib/marketing/plan-day";
import {
  approve,
  approvedPlan,
  currentPlan,
  drawUp,
  planWaiting,
  readByOwner,
} from "../../../lib/marketing/plan-service";
import { testDays } from "../../../lib/marketing/result";
import type { FunnelView } from "../../../lib/marketing/funnel";
import type { MarketingPlanView } from "../../../lib/marketing/types";
import { writeField } from "../../../lib/profile/field-store";
import { shiftDay } from "../../../lib/trust/series";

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
const { GET, POST } = await import("./route");

beforeEach(() => {
  vi.stubGlobal("fetch", async () => {
    throw new Error("no real network in tests");
  });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

async function say(profileId: string, key: string, value: unknown, status = "answered") {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: status as "answered",
      confidence: 0.8,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: null,
    }),
  );
}

async function person(accountId: string, role: Role) {
  const [u] = await db
    .insert(users)
    .values({
      account_id: accountId,
      email: `plan-${crypto.randomUUID().slice(0, 8)}@example.com`,
      display_name: "plan",
      role,
    })
    .returning();
  return { id: u!.id, token: (await openSession(u!)).session_token };
}

/** A salon that sells one treatment, found on Instagram, with a cost and a goal. */
async function business() {
  const boot = await bootstrapIntake();
  const id = boot.profile_id;
  const [offer] = await db
    .insert(offers)
    .values({ profile_id: id, kind: "service" })
    .returning({ id: offers.id });
  const [goal] = await db.insert(goals).values({ profile_id: id }).returning({ id: goals.id });
  const [group] = await db
    .insert(customerSegments)
    .values({ profile_id: id })
    .returning({ id: customerSegments.id });
  const [channel] = await db
    .insert(channels)
    .values({ profile_id: id })
    .returning({ id: channels.id });
  await say(id, `offers.${offer!.id}.name`, "Facial");
  await say(id, `offers.${offer!.id}.price`, money(5_000, "EUR"));
  await say(id, `offers.${offer!.id}.cost_to_deliver`, money(3_000, "EUR"));
  await say(id, `goals.${goal!.id}.statement`, "Fill the quiet weekdays");
  await say(id, `goals.${goal!.id}.area`, { code: "increase_revenue" });
  await say(id, `customers.${group!.id}.name`, "Office workers nearby");
  await say(id, `channels.${channel!.id}.type`, { code: "social_organic" });
  await say(id, `channels.${channel!.id}.platform`, { code: "instagram" });
  await say(id, "customers.discovery_path", "On Instagram");
  await say(id, "presence.customers_visit", true);
  return { ...boot, offer: offer!.id, goal: goal!.id, channel: channel!.id };
}

function signIn(token: string | null, profileId: string) {
  jar.clear();
  if (token) jar.set(AUTH_COOKIE, token);
  jar.set(INTAKE_COOKIE, signProfileCookie(profileId));
}
async function post(body: unknown) {
  const res = await POST(
    new NextRequest("http://localhost:3000/api/marketing-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return {
    status: res.status,
    body: (await res.json()) as { plan: MarketingPlanView; funnel: FunnelView | null },
  };
}
const logged = async (profileId: string) =>
  (
    await db
      .select()
      .from(decisionLog)
      .where(eq(decisionLog.profile_id, profileId))
      .orderBy(decisionLog.at)
  )
    .filter((d) => d.kind.startsWith("marketing_plan"))
    .map((d) => [d.kind, d.user_id]);

describe("the marketing plan's route", () => {
  it("draws up, approves and ends a plan from the owner's facts, and carries nothing out", async () => {
    const b = await business();
    const owner = await person(b.account_id, "owner");
    signIn(owner.token, b.profile_id);
    expect(await (await GET()).json()).toEqual({
      plan: null,
      can_decide: true,
      funnel: null,
    });

    const drawn = await post({ action: "draw_up" });
    expect(drawn.status).toBe(200);
    const { plan } = drawn.body;
    expect(plan).toMatchObject({ status: "draft", outdated: false, approved_at: null });
    expect(plan.body.missing).toEqual([]);
    // M-8: its stages come with it, nothing counted yet and nothing made up.
    expect(drawn.body.funnel?.stages.map((x) => [x.planned, x.out, x.count])).toEqual(
      (["get_noticed", "build_trust", "ask_for_the_sale"] as const).map((j) => [
        plan.body.jobs[j],
        0,
        null,
      ]),
    );
    expect(plan.body.goal?.value.field_key).toBe(`goals.${b.goal}.statement`);
    expect(plan.body.audience?.value.text).toBe("Office workers nearby");
    expect(plan.body.offer?.value).toEqual({
      offer_id: b.offer,
      name: "Facial",
      way: "first_visit",
    });
    expect(plan.body.channels?.value.main).toEqual({
      channel: b.channel,
      name: "Instagram",
      per_week: 2,
    });
    expect(plan.body.money?.value.test_budget).toEqual(money(10_000, "EUR"));

    const yes = await post({ action: "approve", id: plan.id });
    expect(yes.body.plan).toMatchObject({ id: plan.id, status: "approved" });
    expect(yes.body.plan.approved_at).not.toBeNull();
    expect((await approvedPlan(b.profile_id))?.id).toBe(plan.id);
    expect((await post({ action: "approve", id: plan.id })).status).toBe(409);

    expect((await post({ action: "end", id: plan.id })).body.plan.status).toBe("ended");
    expect(await approvedPlan(b.profile_id)).toBeNull();
    expect((await post({ action: "end", id: plan.id })).status).toBe(409);

    expect((await logged(b.profile_id)).sort()).toEqual([
      ["marketing_plan", owner.id],
      ["marketing_plan_approval", owner.id],
      ["marketing_plan_end", owner.id],
    ]);
    expect(await db.select().from(proposals).where(eq(proposals.profile_id, b.profile_id))).toEqual(
      [],
    );
  });

  it("keeps one draft and one approved plan: the older ones are put aside", async () => {
    const b = await business();
    const owner = await person(b.account_id, "owner");
    signIn(owner.token, b.profile_id);
    const first = (await post({ action: "draw_up" })).body.plan;
    const second = (await post({ action: "draw_up" })).body.plan;
    expect((await post({ action: "approve", id: first.id })).status).toBe(409);
    await post({ action: "approve", id: second.id });
    const third = (await post({ action: "draw_up" })).body.plan;
    // The running plan stays until the new one gets its yes.
    expect((await approvedPlan(b.profile_id))?.id).toBe(second.id);
    expect((await currentPlan(b.profile_id))?.id).toBe(third.id);
    await post({ action: "approve", id: third.id });
    const rows = await db
      .select()
      .from(marketingPlans)
      .where(eq(marketingPlans.profile_id, b.profile_id));
    const status = Object.fromEntries(rows.map((r) => [r.id, r.status]));
    expect(status).toEqual({
      [first.id]: "replaced",
      [second.id]: "replaced",
      [third.id]: "approved",
    });
  });

  it("says a draft is outdated once a fact it rests on changes, and won't approve it", async () => {
    const b = await business();
    const owner = await person(b.account_id, "owner");
    signIn(owner.token, b.profile_id);
    const plan = (await post({ action: "draw_up" })).body.plan;
    await say(b.profile_id, `offers.${b.offer}.cost_to_deliver`, money(4_000, "EUR"));
    expect((await currentPlan(b.profile_id))?.outdated).toBe(true);
    expect((await post({ action: "approve", id: plan.id })).status).toBe(409);
    expect((await currentPlan(b.profile_id))?.status).toBe("draft");
  });

  it("holds the ad back while nothing is posted, and posts going out never unsettle the running plan (M-8)", async () => {
    const b = await business();
    const owner = await person(b.account_id, "owner");
    await say(b.profile_id, "marketing.creates_content", false);
    const drawn = await drawUp(b.profile_id);
    expect(drawn.body.funnel).toMatchObject({ account: "empty", ad: "held" });
    expect(drawn.body.money?.value.test_budget).toBeNull();
    await approve(drawn.id, b.profile_id, owner.id);
    await say(b.profile_id, "marketing.creates_content", true);
    expect((await currentPlan(b.profile_id))?.outdated).toBe(false);
    // A draft is still weighed again.
    const draft = await drawUp(b.profile_id);
    expect(draft.body.funnel).toMatchObject({ account: "running", ad: "planned" });
    await say(b.profile_id, "marketing.creates_content", false);
    expect((await currentPlan(b.profile_id))?.outdated).toBe(true);
  });

  it("asks for the cost instead of guessing one", async () => {
    const b = await business();
    await say(b.profile_id, `offers.${b.offer}.cost_to_deliver`, null, "unknown");
    const plan = await drawUp(b.profile_id);
    expect(plan.body.money).toBeNull();
    expect(plan.body.missing).toContainEqual({
      part: "money",
      question_id: "3.1",
      field_key: `offers.${b.offer}.cost_to_deliver`,
    });
  });

  it("lets a viewer read and nothing more, and nobody unsigned approve", async () => {
    const open = await business();
    signIn(null, open.profile_id);
    const drawn = (await post({ action: "draw_up" })).body.plan;
    expect(await (await GET()).json()).toMatchObject({ can_decide: false });
    expect((await post({ action: "approve", id: drawn.id })).status).toBe(401);

    await person(open.account_id, "owner"); // a business always keeps an owner
    const viewer = await person(open.account_id, "viewer");
    signIn(viewer.token, open.profile_id);
    expect(await (await GET()).json()).toMatchObject({
      plan: { id: drawn.id },
      can_decide: false,
    });
    for (const body of [
      { action: "draw_up" },
      { action: "approve", id: drawn.id },
      { action: "end", id: drawn.id },
    ]) {
      expect((await post(body)).status, body.action).toBe(403);
    }
    const manager = await person(open.account_id, "manager");
    signIn(manager.token, open.profile_id);
    expect((await post({ action: "approve", id: drawn.id })).status).toBe(200);
  });

  it("never touches another business's plan, and refuses a request it can't read", async () => {
    const [a, b] = [await business(), await business()];
    const theirs = await drawUp(b.profile_id);
    const owner = await person(a.account_id, "owner");
    signIn(owner.token, a.profile_id);
    expect((await post({ action: "approve", id: theirs.id })).status).toBe(404);
    expect((await post({ action: "end", id: theirs.id })).status).toBe(404);
    expect((await currentPlan(b.profile_id))?.status).toBe("draft");
    expect((await post({ action: "publish" })).status).toBe(422);
    expect((await post({ action: "approve" })).status).toBe(422);
    jar.clear();
    expect((await GET()).status).toBe(401);
  });

  it("keeps an idea out, in the service and in the database", async () => {
    const idea = await bootstrapIntake({ kind: "idea" });
    await expect(drawUp(idea.profile_id)).rejects.toMatchObject({ status: 409 });
    const [row] = await db
      .select({ kind: businessProfiles.kind })
      .from(businessProfiles)
      .where(eq(businessProfiles.id, idea.profile_id));
    expect(row?.kind).toBe("idea");
    const real = await drawUp((await business()).profile_id);
    await expect(
      db.insert(marketingPlans).values({
        account_id: idea.account_id,
        profile_id: idea.profile_id,
        body: real.body,
        basis: {},
      }),
    ).rejects.toThrow();
  });

  it("reads the test on its day, from the accounts or the owner, and plans on from it", async () => {
    const b = await business();
    const owner = await person(b.account_id, "owner");
    const start = new Date();
    const plan = await approve((await drawUp(b.profile_id)).id, b.profile_id, owner.id);
    const test = plan.body.test!.value;
    const at = (day: string) => new Date(`${day}T05:00:00Z`);
    expect(await planWaiting(b.profile_id, start)).toBe(0);
    await expect(readByOwner(plan.id, b.profile_id, 9, owner.id, start)).rejects.toMatchObject({
      status: 409,
    });

    // Nothing is connected, so nothing is guessed and the owner is asked.
    expect(await runPlanDay(at(test.read_on), b.profile_id)).toEqual({
      read: 0,
      drawn_up: 0,
      failed: 0,
    });
    expect(await planWaiting(b.profile_id, at(test.read_on))).toBe(1);
    const read = await readByOwner(plan.id, b.profile_id, 0, owner.id, at(test.read_on));
    expect(read).toMatchObject({
      result: { orders: 0, verdict: "stop", source: "owner" },
      result_due: false,
    });
    expect((await logged(b.profile_id)).at(-1)).toEqual(["marketing_plan_result", owner.id]);

    // The day after the four weeks the next one is drafted, once, and waits for a yes.
    const after = at(shiftDay(plan.body.to, 1));
    expect((await runPlanDay(after, b.profile_id)).drawn_up).toBe(1);
    expect((await runPlanDay(after, b.profile_id)).drawn_up).toBe(0);
    const next = await currentPlan(b.profile_id, after);
    expect(next?.status).toBe("draft");
    expect(next?.body.money?.because.map((x) => x.say)).toContain("last_ad_stopped");
    expect(await planWaiting(b.profile_id, after)).toBe(1);
  });

  it("counts the orders itself when one source measured every day", async () => {
    const b = await business();
    const owner = await person(b.account_id, "owner");
    await say(b.profile_id, "goals.do_not_repeat", "Ads");
    await say(b.profile_id, "revenue.order_count_monthly", 40);
    const plan = await approve((await drawUp(b.profile_id)).id, b.profile_id, owner.id);
    const test = plan.body.test!.value;
    expect(test.what).toBe("main_channel");
    const days = testDays(plan.body);
    const counted = async (provider: "shopify" | "stripe") => {
      const [conn] = await db
        .insert(connections)
        .values({ account_id: b.account_id, provider })
        .returning({ id: connections.id });
      await db.insert(metricObservations).values(
        days.map((day) => ({
          connection_id: conn!.id,
          provider,
          metric_key: "orders.daily",
          dimensions: {},
          dimension_key: "{}",
          period_date: day,
          value_num: "2",
          observed_at: new Date().toISOString(),
        })),
      );
    };
    await counted("shopify");
    expect(await readTest(b.profile_id, plan.body)).toEqual({
      orders: days.length * 2,
      verdict: "keep",
      source: "measured",
    });
    const day = new Date(`${test.read_on}T05:00:00Z`);
    expect((await runPlanDay(day, b.profile_id)).read).toBe(1);
    await expect(readByOwner(plan.id, b.profile_id, 1, owner.id, day)).rejects.toMatchObject({
      status: 409,
    });
    // The card processor counts the same orders: two sources are never added up.
    await counted("stripe");
    expect(await readTest(b.profile_id, plan.body)).toBeNull();
  });

  it("refuses a result it can't use", async () => {
    const b = await business();
    const owner = await person(b.account_id, "owner");
    signIn(owner.token, b.profile_id);
    const plan = (await post({ action: "draw_up" })).body.plan;
    for (const orders of [undefined, -1, 1.5, "3"]) {
      expect((await post({ action: "result", id: plan.id, orders })).status).toBe(422);
    }
    expect((await post({ action: "result", id: plan.id, orders: 3 })).status).toBe(409);
  });

  it("never rewrites a plan once it is drawn up", async () => {
    const plan = await drawUp((await business()).profile_id);
    const moved = { ...plan.body, from: "2030-01-07" };
    await expect(
      db.update(marketingPlans).set({ body: moved }).where(eq(marketingPlans.id, plan.id)),
    ).rejects.toThrow();
  });
});
