// The approved marketing plan while its four weeks last (TASKS-MARKETING M-2):
// what the calendar, the shot list and the briefs follow. On its own, apart
// from ./plan-service, because the plan is itself drawn up from the calendar's
// modules. Reads only.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { marketingPlans } from "../../db/schema";
import { storedPlan } from "./stored";
import type { MarketingPlanBody } from "./types";

export interface RunningPlan {
  id: string;
  body: MarketingPlanBody;
}

export async function approvedPlan(
  profileId: string,
  now: Date = new Date(),
): Promise<RunningPlan | null> {
  const [found] = await db
    .select({ id: marketingPlans.id, body: marketingPlans.body })
    .from(marketingPlans)
    .where(and(eq(marketingPlans.profile_id, profileId), eq(marketingPlans.status, "approved")));
  const row = found && storedPlan(found);
  return row && now.toISOString().slice(0, 10) <= row.body.to ? row : null;
}
