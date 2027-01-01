// The findings a business is solving, read (TASKS-TEDI 173). On its own, so
// the menu's counts and History load nothing that writes a plan.

import { desc, eq } from "drizzle-orm";
import { db } from "../../db";
import { findingSolutions } from "../../db/schema";
import type { FollowUp, PickedWay, Solution, SolutionPlan } from "./types";

export type SolutionRow = typeof findingSolutions.$inferSelect;

export const solutionOf = (r: SolutionRow): Solution => ({
  id: r.id,
  finding_key: r.finding_key,
  title: r.title,
  status: r.status,
  picked: r.picked as PickedWay[],
  own_words: r.own_words,
  questions: r.questions as FollowUp[],
  plan: (r.plan as SolutionPlan | null) ?? null,
  started_at: r.started_at,
  created_at: r.created_at,
  updated_at: r.updated_at,
});

/** Every one ever begun, those put aside among them, the newest first: what History lists. */
export async function everySolution(profileId: string): Promise<Solution[]> {
  const rows = await db
    .select()
    .from(findingSolutions)
    .where(eq(findingSolutions.profile_id, profileId))
    .orderBy(desc(findingSolutions.created_at));
  return rows.map(solutionOf);
}

/** Pure: the one that counts for each finding, the newest that wasn't put aside. */
export function currentOnes(all: readonly Solution[]): Solution[] {
  const seen = new Set<string>();
  return all.filter((s) => {
    if (s.status === "dropped" || seen.has(s.finding_key)) return false;
    seen.add(s.finding_key);
    return true;
  });
}

export const solutionsOf = async (profileId: string): Promise<Solution[]> =>
  currentOnes(await everySolution(profileId));
