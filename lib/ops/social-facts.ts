// What /ops says of reading and answering on Instagram, Facebook and TikTok —
// TASKS-TEDI 191. Counts and times over every business, never a name, a
// business or a word somebody wrote.

import { and, eq, gte, max, ne, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  connections,
  socialAccounts,
  socialEvents,
  socialMessages,
  socialThreads,
} from "../../db/schema";
import { commentCallsThisHour } from "../social/comment-calls";
import { storedAreas } from "../social/areas";
import { serviceAccounts } from "../social/pace";

export interface SocialFacts {
  /** Accounts held at the service, over every business. */
  accounts: number;
  /** Of those, the ones where comments or messages were asked for and not given. */
  less_given: number;
  /** Accounts whose comments or messages are read at all. */
  inbox_accounts: number;
  /** Accounts whose older posts are still to be read. */
  history_open: number;
  /** Whole minutes since each last happened; null = never. */
  event_minutes: number | null;
  sweep_minutes: number | null;
  read_minutes: number | null;
  /** Calls for comments in this hour, and messages sent from here this month. */
  comment_calls: number;
  messages_sent: number;
}

const minutes = (at: string | null | undefined, now: Date): number | null =>
  at == null ? null : Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / 60_000));

const newest = (times: readonly (string | null)[]): string | null =>
  times
    .filter((at): at is string => at !== null)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

export async function socialFacts(now: Date = new Date()): Promise<SocialFacts> {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const [accounts, rows, [event], [sent], comment_calls] = await Promise.all([
    serviceAccounts(),
    db
      .select({
        areas: socialAccounts.areas,
        history: socialAccounts.history_state,
        sweep: socialAccounts.last_sweep_at,
        read: socialAccounts.last_read_at,
      })
      .from(socialAccounts)
      .innerJoin(connections, eq(connections.id, socialAccounts.connection_id))
      .where(ne(connections.status, "disconnected")),
    db.select({ at: max(socialEvents.received_at) }).from(socialEvents),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(socialMessages)
      .innerJoin(socialThreads, eq(socialThreads.id, socialMessages.thread_id))
      .where(
        and(
          eq(socialThreads.kind, "message"),
          eq(socialMessages.by_scalex, true),
          gte(socialMessages.sent_at, month),
        ),
      ),
    commentCallsThisHour(now),
  ]);
  const areas = rows.map((r) => storedAreas(r.areas));
  return {
    accounts,
    less_given: areas.filter((a) => a.comments === "missing" || a.messaging === "missing").length,
    inbox_accounts: areas.filter((a) => a.comments === "granted" || a.messaging === "granted")
      .length,
    history_open: rows.filter((r) => r.history !== "done").length,
    event_minutes: minutes(event?.at, now),
    sweep_minutes: minutes(newest(rows.map((r) => r.sweep)), now),
    read_minutes: minutes(newest(rows.map((r) => r.read)), now),
    comment_calls,
    messages_sent: sent?.n ?? 0,
  };
}
