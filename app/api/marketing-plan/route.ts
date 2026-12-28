// The marketing plan's API (TASKS-MARKETING M-1).
//
//   GET  /api/marketing-plan   { plan: MarketingPlanView | null, can_decide, funnel: FunnelView | null }
//   POST /api/marketing-plan   { action: "draw_up" }
//                              { action: "approve" | "end", id }
//                              { action: "result", id, orders: number | null }  (null: it never ran)
//                              answers the same shape as GET
//
// Approving carries nothing out: every post, email and ad keeps its own yes
// (rule 12). It carries a person's name, so it needs a signed-in one with the
// role that decides proposals. The id is the plan that was on the screen, so a
// yes can never land on a newer draft nobody has read.

import { type NextRequest, NextResponse } from "next/server";
import type { Access } from "../../../lib/auth/access";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole, roleAllows, roleOf } from "../../../lib/auth/roles";
import { logSafeError } from "../../../lib/core/log-safe";
import {
  MarketingPlanError,
  approve,
  currentPlan,
  drawUp,
  end,
  readByOwner,
} from "../../../lib/marketing/plan-service";
import { loadFunnel } from "../../../lib/marketing/funnel-load";
import type { MarketingPlanView } from "../../../lib/marketing/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function canDecide(access: Access): boolean {
  const role = roleOf(access);
  return access.session !== null && role !== null && roleAllows(role, "proposals.decide");
}

/** M-8: the plan's stages with what was counted at each. A read that fails never costs the owner the plan. */
async function funnelFor(plan: MarketingPlanView | null, access: Access) {
  if (plan === null || (plan.status !== "draft" && plan.status !== "approved")) return null;
  try {
    return await loadFunnel({
      accountId: access.account_id,
      profileId: access.profile_id,
      body: plan.body,
      running: plan.status === "approved",
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "marketing_funnel_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return null;
  }
}

const answerWith = async (plan: MarketingPlanView | null, access: Access) =>
  NextResponse.json({
    plan,
    can_decide: canDecide(access),
    funnel: await funnelFor(plan, access),
  });

function onError(error: unknown, access: Access): NextResponse {
  if (error instanceof MarketingPlanError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(
    JSON.stringify({
      event: "marketing_plan_error",
      account_id: access.account_id,
      ...logSafeError(error),
    }),
  );
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    return await answerWith(await currentPlan(access.profile_id), access);
  } catch (error) {
    return onError(error, access);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    action?: unknown;
    id?: unknown;
    orders?: unknown;
  } | null;
  const action = body?.action;
  if (action !== "draw_up" && action !== "approve" && action !== "end" && action !== "result") {
    return NextResponse.json(
      { error: 'action must be "draw_up", "approve", "end" or "result"' },
      { status: 422 },
    );
  }
  const denied = requireRole(
    access,
    action === "draw_up" ? "proposals.generate" : "proposals.decide",
  );
  if (denied) return denied;
  try {
    if (action === "draw_up") {
      return await answerWith(
        await drawUp(access.profile_id, access.session?.user_id ?? null),
        access,
      );
    }
    if (!access.session) {
      return NextResponse.json(
        { error: "deciding needs you signed in: approvals carry your name" },
        { status: 401 },
      );
    }
    const id = body?.id;
    if (typeof id !== "string" || !UUID_RE.test(id)) {
      return NextResponse.json({ error: "id must name the plan" }, { status: 422 });
    }
    if (action === "result") {
      const orders = body?.orders;
      const whole = typeof orders === "number" && Number.isSafeInteger(orders) && orders >= 0;
      if (orders !== null && !whole) {
        return NextResponse.json({ error: "orders must be a whole number" }, { status: 422 });
      }
      const user = access.session.user_id;
      return await answerWith(
        await readByOwner(id, access.profile_id, orders as number | null, user),
        access,
      );
    }
    const decide = action === "approve" ? approve : end;
    return await answerWith(await decide(id, access.profile_id, access.session.user_id), access);
  } catch (error) {
    return onError(error, access);
  }
}
