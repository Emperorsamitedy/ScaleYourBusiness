// Dated marks: "this last happened at", kept across restarts and servers.
//
// A mark is one name and one time, for things the app has to know about its
// own running and that belong to no business record: when the hourly posting
// run last finished, when the posting service last refused for the team's
// side. The newest time wins; there is no history, and nothing a person wrote
// is ever stored here. They share the small counter table (rateLimits) under
// their own "mark:" names, which no rate limit uses.

import { and, eq, like } from "drizzle-orm";
import { db } from "../../db";
import { rateLimits } from "../../db/schema";

const PREFIX = "mark:";

/** When the run that sends approved posts and changes last came to its end. */
export const EXECUTE_DUE_MARK = "execute_due_run";
/** When the hourly check of comments and messages, and the daily reading of the accounts, last did. */
export const SOCIAL_SWEEP_MARK = "social_sweep_run";
export const SOCIAL_READ_MARK = "social_read_run";

export interface Mark {
  name: string;
  at: Date;
}

export async function setMark(name: string, at: Date = new Date()): Promise<void> {
  await db
    .insert(rateLimits)
    .values({ key: `${PREFIX}${name}`, window_start: at.getTime(), count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: { window_start: at.getTime(), count: 1 },
    });
}

/** When it last happened; null when it never has. */
export async function readMark(name: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: rateLimits.window_start })
    .from(rateLimits)
    .where(eq(rateLimits.key, `${PREFIX}${name}`));
  return row ? new Date(row.at) : null;
}

/** Every mark whose name starts with `start`, newest first. */
export async function marksUnder(start: string): Promise<Mark[]> {
  const rows = await db
    .select({ key: rateLimits.key, at: rateLimits.window_start })
    .from(rateLimits)
    .where(like(rateLimits.key, `${PREFIX}${start.replace(/[\\%_]/g, "\\$&")}%`));
  return rows
    .map((r) => ({ name: r.key.slice(PREFIX.length), at: new Date(r.at) }))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** Take a mark away. With `at`, only while it still says that time: one set since then stays. */
export async function clearMark(name: string, at?: Date): Promise<void> {
  await db
    .delete(rateLimits)
    .where(
      and(
        eq(rateLimits.key, `${PREFIX}${name}`),
        at ? eq(rateLimits.window_start, at.getTime()) : undefined,
      ),
    );
}
