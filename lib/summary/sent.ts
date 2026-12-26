// "Your week's summary was sent" (TASKS-TEDI 27): the log's kind for it, and
// the read the bell shows it from. ./run.ts writes the line, once per summary
// and only when it really went out.

import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "../../db";
import { watchActivity } from "../../db/schema";

export const SUMMARY_SENT_KIND = "summary_sent";

/** News, not a task: after three days the bell lets it go. The log keeps it. */
export const SUMMARY_NEWS_DAYS = 3;

/** When the last summary went out, while that is still news; otherwise null. */
export async function summarySentLately(
  profileId: string,
  now: Date = new Date(),
): Promise<string | null> {
  const since = new Date(now.getTime() - SUMMARY_NEWS_DAYS * 86_400_000).toISOString();
  const [row] = await db
    .select({ at: watchActivity.at })
    .from(watchActivity)
    .where(
      and(
        eq(watchActivity.profile_id, profileId),
        eq(watchActivity.kind, SUMMARY_SENT_KIND),
        gte(watchActivity.at, since),
      ),
    )
    .orderBy(desc(watchActivity.at))
    .limit(1);
  return row ? new Date(row.at).toISOString() : null;
}
