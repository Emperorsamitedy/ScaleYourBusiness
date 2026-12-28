// The marketing plan, drawn up, approved and ended (TASKS-MARKETING M-1).
//
// Drawing one up replaces the draft that was waiting; approving one replaces
// the plan that was running. Neither carries anything out: every post, email
// and ad keeps its own yes (rule 12). Each step is one entry in the decision
// log. An idea has no plan until it is launched (rule 40).

import { createHash } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { withAdvisoryLock } from "../../db/advisory-lock";
import type { DbTx } from "../../db";
import { db } from "../../db";
import { businessProfiles, decisionLog, marketingPlans } from "../../db/schema";
import { profileKind } from "../ideas/keep";
import { storedPlan, type PlanRow } from "./stored";
import { basisOf, choosePlan, isOutdated } from "./plan";
import { planInputs } from "./plan-inputs";
import { testDue, verdictOf } from "./result";
import type { MarketingPlanView, TestResult } from "./types";

export { approvedPlan } from "./running";

export class MarketingPlanError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "MarketingPlanError";
    this.status = status;
  }
}

const hash = (payload: unknown) =>
  createHash("sha256").update(JSON.stringify(payload)).digest("hex");
const iso = (at: string) => new Date(at).toISOString();

async function record(
  tx: DbTx,
  plan: PlanRow,
  kind:
    "marketing_plan" | "marketing_plan_approval" | "marketing_plan_end" | "marketing_plan_result",
  userId: string | null,
  actor: "owner" | "system" = "owner",
): Promise<void> {
  await tx.insert(decisionLog).values({
    profile_id: plan.profile_id,
    actor,
    kind,
    ref_id: plan.id,
    payload_hash: hash({
      plan: plan.id,
      body: plan.body,
      ...(plan.result ? { result: plan.result } : {}),
    }),
    user_id: userId,
  });
}

/** One change to a business's plans at a time, so two presses can't leave two drafts. */
function alone<T>(profileId: string, run: () => Promise<T>): Promise<T> {
  return withAdvisoryLock(`marketing_plan:${profileId}`, run, () => {
    throw new MarketingPlanError("the plan is being changed right now: try again in a moment", 409);
  });
}

const dayOf = (now: Date) => now.toISOString().slice(0, 10);

async function outdated(row: PlanRow, now: Date): Promise<boolean> {
  if (row.status !== "draft" && row.status !== "approved") return false;
  const inputs = {
    ...(await planInputs(row.profile_id, now)),
    // M-8: a running plan isn't unsettled by the posts it asked for, nor an older one by a choice it never made.
    ...(row.status === "approved" || !row.body.funnel
      ? { account: row.body.funnel?.account ?? null }
      : {}),
  };
  return isOutdated(row, { today: inputs.today, basis: basisOf(choosePlan(inputs)) });
}

async function viewOf(row: PlanRow, now: Date): Promise<MarketingPlanView> {
  return {
    id: row.id,
    status: row.status,
    body: row.body,
    created_at: iso(row.created_at),
    approved_at: row.approved_at === null ? null : iso(row.approved_at),
    outdated: await outdated(row, now),
    over: row.status === "approved" && dayOf(now) > row.body.to,
    result: row.result,
    result_due: row.status === "approved" && testDue(row.body, row.result, dayOf(now)),
  };
}

/** The plan to show: the draft waiting for a yes, else the one running, else the last one ended. */
export async function currentPlan(
  profileId: string,
  now: Date = new Date(),
): Promise<MarketingPlanView | null> {
  const found = await db
    .select()
    .from(marketingPlans)
    .where(
      and(
        eq(marketingPlans.profile_id, profileId),
        inArray(marketingPlans.status, ["draft", "approved", "ended"]),
      ),
    )
    .orderBy(desc(marketingPlans.created_at));
  const rows = found.map((r) => storedPlan(r));
  const row =
    rows.find((r) => r.status === "draft") ?? rows.find((r) => r.status === "approved") ?? rows[0];
  return row ? viewOf(row, now) : null;
}

/** Draw up the next four weeks from today's facts. A draft that was waiting gives way to it. */
export async function drawUp(
  profileId: string,
  userId: string | null = null,
  now: Date = new Date(),
): Promise<MarketingPlanView> {
  const kind = await profileKind(profileId);
  if (kind === null) throw new MarketingPlanError("no such business", 404);
  if (kind === "idea") {
    throw new MarketingPlanError("an idea has no marketing plan yet: launch it first", 409);
  }
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  const body = choosePlan(await planInputs(profileId, now));
  const row = await alone(profileId, () =>
    db.transaction(async (tx) => {
      await tx
        .update(marketingPlans)
        .set({ status: "replaced", ended_at: now.toISOString() })
        .where(and(eq(marketingPlans.profile_id, profileId), eq(marketingPlans.status, "draft")));
      const [made] = await tx
        .insert(marketingPlans)
        .values({
          account_id: profile!.account_id,
          profile_id: profileId,
          body,
          basis: basisOf(body),
          created_at: now.toISOString(),
        })
        .returning();
      await record(tx, storedPlan(made!), "marketing_plan", userId);
      return storedPlan(made!);
    }),
  );
  console.log(
    JSON.stringify({
      event: "marketing_plan_drawn_up",
      account_id: row.account_id,
      profile_id: profileId,
      plan_id: row.id,
      missing: body.missing.length,
    }),
  );
  return viewOf(row, now);
}

async function planById(id: string, profileId: string): Promise<PlanRow> {
  const [row] = await db
    .select()
    .from(marketingPlans)
    .where(and(eq(marketingPlans.id, id), eq(marketingPlans.profile_id, profileId)));
  if (!row) throw new MarketingPlanError("no such plan", 404);
  return storedPlan(row);
}

/** A person's yes to the draft they saw. The plan that was running gives way to it. */
export async function approve(
  id: string,
  profileId: string,
  userId: string,
  now: Date = new Date(),
): Promise<MarketingPlanView> {
  const draft = await planById(id, profileId);
  if (draft.status !== "draft") {
    throw new MarketingPlanError("this plan is no longer waiting for a decision", 409);
  }
  if (await outdated(draft, now)) {
    throw new MarketingPlanError(
      "something this plan rests on has changed: draw it up again, then approve it",
      409,
    );
  }
  const row = await alone(profileId, () =>
    db.transaction(async (tx) => {
      await tx
        .update(marketingPlans)
        .set({ status: "replaced", ended_at: now.toISOString() })
        .where(
          and(eq(marketingPlans.profile_id, profileId), eq(marketingPlans.status, "approved")),
        );
      const [approved] = await tx
        .update(marketingPlans)
        .set({ status: "approved", approved_at: now.toISOString(), approved_by: userId })
        .where(and(eq(marketingPlans.id, id), eq(marketingPlans.status, "draft")))
        .returning();
      if (!approved) {
        throw new MarketingPlanError("this plan is no longer waiting for a decision", 409);
      }
      await record(tx, storedPlan(approved), "marketing_plan_approval", userId);
      return storedPlan(approved);
    }),
  );
  return viewOf(row, now);
}

/** Stop following a plan, or put a draft aside. What it already led to is left as it is. */
export async function end(
  id: string,
  profileId: string,
  userId: string,
  now: Date = new Date(),
): Promise<MarketingPlanView> {
  await planById(id, profileId);
  const row = await alone(profileId, () =>
    db.transaction(async (tx) => {
      const [ended] = await tx
        .update(marketingPlans)
        .set({ status: "ended", ended_at: now.toISOString() })
        .where(
          and(eq(marketingPlans.id, id), inArray(marketingPlans.status, ["draft", "approved"])),
        )
        .returning();
      if (!ended) throw new MarketingPlanError("this plan has already ended", 409);
      await record(tx, storedPlan(ended), "marketing_plan_end", userId);
      return storedPlan(ended);
    }),
  );
  return viewOf(row, now);
}

/**
 * How the plan's test came out (M-6): a connection's count, or the owner's own
 * number. A measured count is never replaced by a typed one; a typed one can be
 * put right. Only once its day has come: a test read early is a guess.
 */
export async function recordResult(
  id: string,
  profileId: string,
  result: TestResult,
  userId: string | null,
  now: Date = new Date(),
): Promise<MarketingPlanView> {
  const plan = await planById(id, profileId);
  if (plan.status !== "approved" || !testDue(plan.body, null, dayOf(now))) {
    throw new MarketingPlanError("this plan's test isn't due to be read yet", 409);
  }
  if (plan.result?.source === "measured") {
    throw new MarketingPlanError("this test was already counted by a connected account", 409);
  }
  const row = await alone(profileId, () =>
    db.transaction(async (tx) => {
      const [read] = await tx
        .update(marketingPlans)
        .set({ result })
        .where(and(eq(marketingPlans.id, id), eq(marketingPlans.status, "approved")))
        .returning();
      if (!read) throw new MarketingPlanError("this plan has already ended", 409);
      const actor = result.source === "owner" ? "owner" : "system";
      await record(tx, storedPlan(read), "marketing_plan_result", userId, actor);
      return storedPlan(read);
    }),
  );
  return viewOf(row, now);
}

/** The owner's own number for the test, or null when it never ran. */
export async function readByOwner(
  id: string,
  profileId: string,
  orders: number | null,
  userId: string,
  now: Date = new Date(),
): Promise<MarketingPlanView> {
  const test = (await planById(id, profileId)).body.test?.value;
  if (!test) throw new MarketingPlanError("this plan has no test to read", 409);
  if (orders === null && test.what !== "one_ad") {
    throw new MarketingPlanError("only an ad can have never run", 422);
  }
  const verdict = orders === null ? "not_run" : verdictOf(test, orders);
  return recordResult(id, profileId, { orders, verdict, source: "owner" }, userId, now);
}

/** What waits for the owner on the plan's page: a draft to answer, or a test only they can read. */
export async function planWaiting(profileId: string, now: Date = new Date()): Promise<number> {
  const rows = await db
    .select({
      status: marketingPlans.status,
      body: marketingPlans.body,
      result: marketingPlans.result,
    })
    .from(marketingPlans)
    .where(
      and(
        eq(marketingPlans.profile_id, profileId),
        inArray(marketingPlans.status, ["draft", "approved"]),
      ),
    );
  return rows
    .map((r) => storedPlan(r))
    .some((r) => r.status === "draft" || testDue(r.body, r.result, dayOf(now)))
    ? 1
    : 0;
}
