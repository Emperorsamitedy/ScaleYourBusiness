// What the check before the yes and the owner's screen ask about one thread,
// read once — TASKS-TEDI 190. Apart from ./social-thread, which the executor
// reads too: this one also asks what holds an answer back (lib/execution/outlook).

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import { socialMessages, socialThreads, supportTickets } from "../../db/schema";
import type { Hold } from "../execution/outlook";
import { holdOn } from "../execution/outlook";
import { ANSWER_CAPABILITY } from "../ladder/answer-holds";
import { storedAreas } from "../social/areas";
import type { SocialMessageRow, SocialPlatform, SocialThreadRow } from "../support/social";
import { OTHER_APP, openSocialTicket, setAsideThreads, socialLines } from "../support/social";
import { lockSupportWrites } from "../support/support-contact";
import type { SocialKind, ThreadState } from "./social-rules";
import { answerUntil } from "./social-rules";
import type { LiveAccount } from "./social-thread";
import { SCREEN_LINES, accountOfThread, areaFor, stateOf, threadOf } from "./social-thread";

export interface ThreadView {
  thread: SocialThreadRow;
  lines: SocialMessageRow[];
  state: ThreadState;
  account: LiveAccount | null;
  /** What was given for comments or messages there; null when it isn't connected. */
  area: string | null;
  hold: Hold | null;
}

/** Everything the check before the yes and the screen ask, read once. */
export async function readThread(
  profileId: string,
  threadId: string | null,
  now: Date = new Date(),
): Promise<ThreadView | null> {
  const thread = await threadOf(profileId, threadId);
  if (!thread) return null;
  const [lines, account, hold] = await Promise.all([
    socialLines(db, thread.id, SCREEN_LINES),
    accountOfThread(thread),
    holdOn({
      profileId,
      accountId: thread.account_id,
      capability: ANSWER_CAPABILITY,
      at: now,
    }),
  ]);
  const areas = account ? storedAreas(account.row.areas) : null;
  return {
    thread,
    lines,
    state: stateOf(thread, lines),
    account,
    area: areas ? areas[areaFor(thread.kind)] : null,
    hold,
  };
}

/** The comment or message somebody waits on, the newest first: "answer the last comment". */
export async function newestWaiting(
  profileId: string,
  kind: SocialKind | null = null,
  platform: SocialPlatform | null = null,
): Promise<{ ticket_id: string; thread: SocialThreadRow } | null> {
  const [row] = await db
    .select({ ticket_id: supportTickets.id, thread: socialThreads })
    .from(supportTickets)
    .innerJoin(socialThreads, eq(socialThreads.id, supportTickets.social_thread_id))
    .where(
      and(
        eq(supportTickets.profile_id, profileId),
        eq(supportTickets.status, "open"),
        isNull(socialThreads.gone_at),
        ...(kind ? [eq(socialThreads.kind, kind)] : []),
        ...(platform ? [eq(socialThreads.platform, platform)] : []),
      ),
    )
    .orderBy(desc(socialThreads.last_in_at))
    .limit(1);
  return row ?? null;
}

/* ── the Messages screen ───────────────────────────────────────────── */

/** What the list says about a comment or a message. */
export interface SocialFacts {
  platform: SocialPlatform;
  kind: SocialKind;
  /** The newest writer, by the name they show; null when the platform says none. */
  from: string | null;
  /** The newest words of a person; "" when they sent only a picture or took them back. */
  words: string;
  post_words: string | null;
  post_url: string | null;
  url: string | null;
  /** Until when it can be answered from here, where the platform sets an end. */
  answer_until: string | null;
  /** The first line of theirs not yet answered; null when the business wrote last. */
  waiting_since: string | null;
  last_reply_at: string | null;
}

async function factsOf(threads: readonly SocialThreadRow[]): Promise<Map<string, SocialFacts>> {
  const out = new Map<string, SocialFacts>();
  if (threads.length === 0) return out;
  const ids = threads.map((t) => t.id);
  const newest = await db
    .selectDistinctOn([socialMessages.thread_id], {
      thread_id: socialMessages.thread_id,
      name: socialMessages.person_name,
      handle: socialMessages.person_handle,
      words: socialMessages.words,
    })
    .from(socialMessages)
    .where(
      and(
        inArray(socialMessages.thread_id, ids),
        eq(socialMessages.direction, "in"),
        isNull(socialMessages.deleted_at),
      ),
    )
    .orderBy(socialMessages.thread_id, desc(socialMessages.sent_at));
  const waiting = await db
    .select({
      thread_id: socialMessages.thread_id,
      since: sql<string | null>`min(${socialMessages.sent_at})`,
    })
    .from(socialMessages)
    .innerJoin(socialThreads, eq(socialThreads.id, socialMessages.thread_id))
    .where(
      and(
        inArray(socialMessages.thread_id, ids),
        eq(socialMessages.direction, "in"),
        isNull(socialMessages.deleted_at),
        sql`(${socialThreads.last_out_at} IS NULL OR ${socialMessages.sent_at} > ${socialThreads.last_out_at})`,
      ),
    )
    .groupBy(socialMessages.thread_id);
  const lines = new Map(newest.map((n) => [n.thread_id, n]));
  const since = new Map(waiting.map((w) => [w.thread_id, w.since]));
  for (const t of threads) {
    const line = lines.get(t.id);
    const platform = t.platform as SocialPlatform;
    const kind = t.kind as SocialKind;
    out.set(t.id, {
      platform,
      kind,
      from: line?.name ?? line?.handle ?? null,
      words: line?.words ?? "",
      post_words: t.post_words,
      post_url: t.post_url,
      url: t.url,
      answer_until: answerUntil(kind, platform, t.last_in_at)?.toISOString() ?? null,
      waiting_since: since.get(t.id) ?? null,
      last_reply_at: t.last_out_at,
    });
  }
  return out;
}

/** By the thread's id, for every comment and conversation behind these tickets. */
export async function socialFacts(
  profileId: string,
  threadIds: readonly string[],
): Promise<Map<string, SocialFacts>> {
  if (threadIds.length === 0) return new Map();
  return factsOf(
    await db
      .select()
      .from(socialThreads)
      .where(
        and(eq(socialThreads.profile_id, profileId), inArray(socialThreads.id, [...threadIds])),
      ),
  );
}

export interface SetAsideLine extends SocialFacts {
  thread_id: string;
  at: string;
}

/** "No answer needed": what came in and waits for nobody. */
export async function setAsideLines(profileId: string): Promise<SetAsideLine[]> {
  const threads = await setAsideThreads(db, profileId);
  const facts = await factsOf(threads);
  return threads.flatMap((t) => {
    const f = facts.get(t.id);
    return f ? [{ ...f, thread_id: t.id, at: t.last_in_at ?? t.created_at }] : [];
  });
}

/** The owner wants to answer it after all: from here it waits like any other. */
export async function openSetAside(profileId: string, threadId: string): Promise<string | null> {
  const thread = await threadOf(profileId, threadId);
  if (!thread || thread.set_aside === null || thread.set_aside === OTHER_APP) return null;
  return db.transaction(async (tx) => {
    await lockSupportWrites(tx, thread.account_id);
    const [row] = await tx
      .update(socialThreads)
      .set({ set_aside: null })
      .where(and(eq(socialThreads.id, thread.id), eq(socialThreads.set_aside, thread.set_aside!)))
      .returning();
    if (!row) return null;
    const last = (await socialLines(tx, row.id)).filter(
      (m) => m.direction === "in" && m.deleted_at === null,
    );
    const words = last[last.length - 1]?.words ?? "";
    await openSocialTicket(tx, row, words, new Date().toISOString());
    const [ticket] = await tx
      .select({ id: supportTickets.id })
      .from(supportTickets)
      .where(and(eq(supportTickets.social_thread_id, row.id), eq(supportTickets.status, "open")));
    return ticket?.id ?? null;
  });
}
