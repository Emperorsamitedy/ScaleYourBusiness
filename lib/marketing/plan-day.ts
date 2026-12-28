// The plans' daily step (TASKS-MARKETING M-6): a test whose day has come is
// read from the connected accounts, and a plan that is over and read is
// followed by a draft of the next one, which waits for the owner's yes like
// any other. Where no connection counted the orders, nothing is guessed: the
// plan's page and the bell ask the owner. Arithmetic over the database; no
// model, no write to anything outside.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { marketingPlans } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { dailySeries, type Series, shiftDay } from "../trust/series";
import { storedPlan } from "./stored";
import { drawUp, recordResult } from "./plan-service";
import { measuredResult, testDays, testDue } from "./result";
import type { MarketingPlanBody, TestResult } from "./types";

/** Ads that spent in the four weeks before the test were already running. */
const BEFORE_DAYS = 28;

/** What the connected accounts say the test brought, or null when they can't say. */
export async function readTest(
  profileId: string,
  body: MarketingPlanBody,
): Promise<TestResult | null> {
  const days = testDays(body);
  if (days.length === 0) return null;
  const [from, to] = [days[0]!, days.at(-1)!];
  const [orders, adOrders, adSpend] = await Promise.all([
    dailySeries(profileId, "orders.daily", from, to),
    dailySeries(profileId, "ad_purchases.daily", from, to),
    dailySeries(profileId, "ad_spend.daily", shiftDay(from, -BEFORE_DAYS), to),
  ]);
  // A shop and the card processor behind it both count the same order, and two ad platforms can
  // both claim it: with more than one source the sum isn't the answer, so the owner is asked.
  const one = (s: Series | null) => (s && s.providers.size === 1 ? s.values : null);
  return measuredResult(body, {
    orders: one(orders),
    ad_orders: one(adOrders),
    ad_spend: one(adSpend),
    ads_before: [...(adSpend?.values ?? [])].some(([day, spent]) => day < from && spent > 0),
  });
}

/** Whether the next plan may be drawn up by itself: this one is over, read, and nothing came after it. */
async function readyForNext(
  profileId: string,
  body: MarketingPlanBody,
  read: boolean,
  today: string,
): Promise<boolean> {
  if (today <= body.to || (body.test !== null && !read)) return false;
  const rows = await db
    .select({ created_at: marketingPlans.created_at })
    .from(marketingPlans)
    .where(eq(marketingPlans.profile_id, profileId));
  // One the owner drew up or put aside since then is their answer.
  return !rows.some((r) => new Date(r.created_at).toISOString().slice(0, 10) > body.to);
}

export async function runPlanDay(
  now: Date = new Date(),
  only?: string,
): Promise<{ read: number; drawn_up: number; failed: number }> {
  const today = now.toISOString().slice(0, 10);
  const running = await db
    .select()
    .from(marketingPlans)
    .where(
      and(
        eq(marketingPlans.status, "approved"),
        ...(only ? [eq(marketingPlans.profile_id, only)] : []),
      ),
    );
  let read = 0;
  let drawnUp = 0;
  let failed = 0;
  for (const plan of running.map((r) => storedPlan(r))) {
    try {
      let result = plan.result;
      if (testDue(plan.body, result, today)) {
        result = await readTest(plan.profile_id, plan.body);
        if (result) {
          await recordResult(plan.id, plan.profile_id, result, null, now);
          read++;
        }
      }
      if (await readyForNext(plan.profile_id, plan.body, result !== null, today)) {
        await drawUp(plan.profile_id, null, now);
        drawnUp++;
      }
    } catch (error) {
      failed++;
      console.error(
        JSON.stringify({
          event: "marketing_plan_day_failed",
          account_id: plan.account_id,
          profile_id: plan.profile_id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return { read, drawn_up: drawnUp, failed };
}
