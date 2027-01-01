// Which proposals were only practised: the engine opened their measurement
// plan in shadow, kept what it would have done, and sent nothing. A plan
// opened in shadow is never carried out later either, whatever the station is by then.

import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import { measurementPlans } from "../../db/schema";

export async function practisedOf(proposalIds: readonly string[]): Promise<Set<string>> {
  if (proposalIds.length === 0) return new Set();
  const rows = await db
    .select({ id: measurementPlans.proposal_id })
    .from(measurementPlans)
    .where(
      and(
        inArray(measurementPlans.proposal_id, [...proposalIds]),
        eq(measurementPlans.shadow, true),
      ),
    );
  return new Set(rows.flatMap((r) => (r.id === null ? [] : [r.id])));
}
