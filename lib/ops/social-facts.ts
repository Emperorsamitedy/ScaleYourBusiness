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
import { SOCIAL_READ_MARK, SOCIAL_SWEEP_MARK, readMark } from "../core/marks";
import { storedAreas } from "../social/areas";
import { commentCallsThisHour } from "../social/comment-calls";
import { serviceAccounts } from "../social/pace";
import { READ_LATE_MINUTES, SWEEP_LATE_MINUTES } from "./readiness";

export interface SocialFacts {
  /** Accounts held at the service, over every business. */
  accounts: number;
  /** Of those, the ones where comments or messages were asked for and not given. */
  less_given: number;
  /** Connected accounts whose comments or messages are read at all. */
  inbox_accounts: number;
  /** Accounts that wait for a new sign-in: neither run reads them, and that is no fault of a run. */
  waiting: number;
  /** Accounts whose older posts are still to be read. */
  history_open: number;
  /** Whole minutes since the last event came, and since each run last ended; null = never. */
  event_minutes: number | null;
  sweep_minutes: number | null;
  read_minutes: number | null;
  /** Connected accounts neither run got to for longer than it should take. */
  sweep_behind: number;
  read_behind: number;
  /** Calls for comments in this hour, and messages sent from here this month. */
  comment_calls: number;
  messages_sent: number;
}

const minutes = (at: number | null, now: Date): number | null =>
  at === null ? null : Math.max(0, Math.floor((now.getTime() - at) / 60_000));

/** One account's row, as both counts below look at it. */
export interface AccountSeen {
  areas: unknown;
  status: string;
  connected_at: string;
  sweep: string | null;
  read: string | null;
}

/**
 * Pure: what the accounts themselves say of the two runs. Only connected ones
 * count, as in the runs, and one just connected has its time before it is behind.
 */
export function accountsBehind(
  rows: readonly AccountSeen[],
  now: Date,
): Pick<SocialFacts, "inbox_accounts" | "waiting" | "sweep_behind" | "read_behind"> {
  const connected = rows
    .filter((r) => r.status === "connected")
    .map((r) => ({ ...r, areas: storedAreas(r.areas) }));
  const late = (at: string | null, since: string, limit: number): boolean =>
    now.getTime() - Math.max(at === null ? 0 : Date.parse(at), Date.parse(since)) > limit * 60_000;
  const inbox = connected.filter(
    (r) => r.areas.comments === "granted" || r.areas.messaging === "granted",
  );
  return {
    inbox_accounts: inbox.length,
    waiting: rows.length - connected.length,
    sweep_behind: inbox.filter((r) => late(r.sweep, r.connected_at, SWEEP_LATE_MINUTES)).length,
    // Without the figures' permission there is nothing for the daily reading to read.
    read_behind: connected.filter(
      (r) =>
        r.areas.analytics !== "missing" &&
        r.areas.analytics !== "not_requested" &&
        late(r.read, r.connected_at, READ_LATE_MINUTES),
    ).length,
  };
}

export async function socialFacts(now: Date = new Date()): Promise<SocialFacts> {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const [accounts, rows, [event], [sent], comment_calls, swept, read] = await Promise.all([
    serviceAccounts(),
    db
      .select({
        areas: socialAccounts.areas,
        history: socialAccounts.history_state,
        status: connections.status,
        connected_at: connections.created_at,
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
    readMark(SOCIAL_SWEEP_MARK),
    readMark(SOCIAL_READ_MARK),
  ]);
  const areas = rows.map((r) => storedAreas(r.areas));
  return {
    accounts,
    less_given: areas.filter((a) => a.comments === "missing" || a.messaging === "missing").length,
    ...accountsBehind(rows, now),
    history_open: rows.filter((r) => r.history !== "done").length,
    event_minutes: minutes(event?.at == null ? null : Date.parse(event.at), now),
    sweep_minutes: minutes(swept?.getTime() ?? null, now),
    read_minutes: minutes(read?.getTime() ?? null, now),
    comment_calls,
    messages_sent: sent?.n ?? 0,
  };
}
