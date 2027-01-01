// What a connected account's own row on /connections says beside what was
// given — TASKS-TEDI 191: how far its posts are read, since when its followers
// are counted, whether answers go out from ScaleX today, and whether messages
// really arrive. Codes and dates only; the screen has the words. Reads only.

import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "../../db";
import { decisionLog, socialThreads } from "../../db/schema";
import { ANSWER_CAPABILITY } from "../ladder/answer-holds";
import type { SocialAccountRow } from "./accounts";
import { storedAreas } from "./areas";

const DAY_MS = 86_400_000;

export const READING_LINE = {
  /** The day followers are counted from is said this long. */
  followers_new_days: 28,
  /** Messages given this long, and none came in this long: the setting in the app is named. */
  quiet_days: 7,
} as const;

export interface AccountReading {
  /** waiting: nothing read yet. reading: older posts are still to come. */
  history: "waiting" | "reading" | "done";
  /** The day of the oldest post read. Null until all are, and where there are none. */
  posts_from: string | null;
  /** The day its followers are counted from, for the first weeks; null after them. */
  followers_from: string | null;
  /** Instagram: messages were given a week ago or more, and none came in this week. */
  no_messages: boolean;
  /** An approved answer goes out from ScaleX, or the owner answers in the app. */
  answers: "on_yes" | "in_app";
}

const time = (at: string | null): number => (at === null ? Number.NaN : Date.parse(at));
const dayOf = (at: string): string => new Date(at).toISOString().slice(0, 10);

/** Pure: what stands on the stored row alone. */
export function readingOf(
  row: Pick<SocialAccountRow, "history_state" | "history_from" | "created_at">,
  now: Date,
): Omit<AccountReading, "no_messages" | "answers"> {
  const history =
    row.history_state === "done" || row.history_state === "reading" ? row.history_state : "waiting";
  const age = now.getTime() - time(row.created_at);
  return {
    history,
    posts_from: history === "done" ? row.history_from : null,
    followers_from: age < READING_LINE.followers_new_days * DAY_MS ? dayOf(row.created_at) : null,
  };
}

/**
 * Pure: whether messages should have come and didn't. Only Instagram has a
 * setting of its own for it, and only one that was given long enough ago and
 * looked at since says anything.
 */
export function messagesQuiet(
  i: {
    platform: string;
    given: boolean;
    /** The newest consent: what was given later is as new as that. */
    agreed_at: string | null;
    looked_at: string | null;
    /** One came in within the week. */
    came: boolean;
  },
  now: Date,
): boolean {
  if (i.platform !== "instagram" || !i.given || i.came || i.looked_at === null) return false;
  return now.getTime() - time(i.agreed_at) >= READING_LINE.quiet_days * DAY_MS;
}

async function quiet(row: SocialAccountRow, now: Date): Promise<boolean> {
  const given = storedAreas(row.areas).messaging === "granted";
  if (row.platform !== "instagram" || !given) return false;
  const since = new Date(now.getTime() - READING_LINE.quiet_days * DAY_MS).toISOString();
  const [[consent], [came]] = await Promise.all([
    db
      .select({ at: decisionLog.at })
      .from(decisionLog)
      .where(and(eq(decisionLog.kind, "consent"), eq(decisionLog.ref_id, row.connection_id)))
      .orderBy(desc(decisionLog.at))
      .limit(1),
    db
      .select({ id: socialThreads.id })
      .from(socialThreads)
      .where(
        and(
          eq(socialThreads.account_id, row.account_id),
          eq(socialThreads.service_account_id, row.service_account_id),
          eq(socialThreads.kind, "message"),
          gte(socialThreads.last_in_at, since),
        ),
      )
      .limit(1),
  ]);
  return messagesQuiet(
    {
      platform: row.platform,
      given,
      agreed_at: consent?.at ?? null,
      looked_at: row.last_sweep_at,
      came: came !== undefined,
    },
    now,
  );
}

/**
 * Whether an answer the owner approves is sent from here today, by the same
 * question the engine asks (../execution/outlook). While everything is
 * stopped, or real writes are off, an approved answer waits: that is no
 * reason to send the owner to the app.
 */
async function answersFrom(row: SocialAccountRow): Promise<AccountReading["answers"]> {
  const { holdOn } = await import("../execution/outlook");
  const hold = await holdOn({
    profileId: row.profile_id,
    accountId: row.account_id,
    capability: ANSWER_CAPABILITY,
  });
  return hold === null || hold.reason === "stopped" || hold.reason === "switched_off"
    ? "on_yes"
    : "in_app";
}

export async function accountReading(
  row: SocialAccountRow,
  now: Date = new Date(),
): Promise<AccountReading> {
  const [no_messages, answers] = await Promise.all([quiet(row, now), answersFrom(row)]);
  return { ...readingOf(row, now), no_messages, answers };
}
