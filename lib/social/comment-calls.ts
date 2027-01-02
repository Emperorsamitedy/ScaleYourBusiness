// How many of the posting service's comment calls went out this hour, over
// every business — TASKS-TEDI 190, 191. Reading comments shares one allowance
// at the service, so /ops shows how near it is. One row of the counter table,
// an hour at a time; no business and no person is in it.

import { eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { rateLimits } from "../../db/schema";

const HOUR_MS = 3_600_000;
const KEY = "social_comment_calls:3600000:all";

const hourOf = (now: Date): number => Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;

/** Calls just made. Never stops a reading: the service's own 429 does that. */
export async function noteCommentCalls(calls: number, now: Date = new Date()): Promise<void> {
  if (calls <= 0) return;
  const window_start = hourOf(now);
  await db
    .insert(rateLimits)
    .values({ key: KEY, window_start, count: calls })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        window_start,
        count: sql`case when ${rateLimits.window_start} = ${window_start} then ${rateLimits.count} + ${calls} else ${calls} end`,
      },
    });
}

export async function commentCallsThisHour(now: Date = new Date()): Promise<number> {
  const [row] = await db
    .select({ at: rateLimits.window_start, count: rateLimits.count })
    .from(rateLimits)
    .where(eq(rateLimits.key, KEY));
  return row !== undefined && row.at === hourOf(now) ? row.count : 0;
}
