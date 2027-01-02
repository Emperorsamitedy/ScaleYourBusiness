// The hourly check of comments and messages — TASKS-TEDI 190.
//
// The posting service tells ScaleX about a comment or a message as it comes
// (app/api/social/inbound). This run finds what was missed: it reads each
// connected account's changed conversations and the posts whose comments
// changed, and files everything through the same function with the same ids,
// so nothing stands twice. It reads only; nothing here sends, hides or drafts.
//
// Every account has a hard number of calls. What didn't fit is remembered
// where it stopped and comes first the next time, so a post with hundreds of
// comments is read to its end over several runs.
//
// It also ends what a cut-off left open (./social-send), erases the service's
// copies that are due (./social-erase), and once a day deletes what is older
// than SOCIAL_KEEP.

import { and, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  connections,
  socialAccounts,
  socialEvents,
  socialPosts,
  socialThreads,
  supportReplies,
  supportTickets,
} from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { readMark, setMark } from "../core/marks";
import { ensureSupportSettings } from "../crm/support-settings";
import { postingServiceEnv } from "../env";
import { pauseExecutionConnection } from "../execution/pause";
import { SERVICE_PROVIDER } from "../execution/posting-service-route";
import { serviceSignInEnded } from "../execution/providers/posting-service";
import type {
  PostingServiceClient,
  ServiceComment,
  ServicePlatform,
} from "../posting-service/client";
import { PostingServiceError, postingServiceClient } from "../posting-service/client";
import { tellTeam } from "../posting-service/team";
import type { Areas } from "../social/areas";
import { areasSaid, areasWithin, storedAreas } from "../social/areas";
import { noteCommentCalls } from "../social/comment-calls";
import { SOCIAL_KEEP } from "../social/keep";
import { callsAMinute, pacer, serviceAccounts, sharedPacer } from "../social/pace";
import { notifyOwnerOfEmailTicket } from "../support/notify-owner";
import type { PostRef } from "../support/social";
import { OTHER_APP, SOCIAL_LIMITS } from "../support/social";
import { eraseAtService, forgetShownAnswers } from "./social-erase";
import type { ReadItem } from "./social-read";
import { commentItems, fileRead, messageItem, sentAtOf } from "./social-read";
import { settleOpenAnswers } from "./social-send";

/** What one page of a list answers: named, since the next page's place is read from it. */
type Listed<K extends "conversations" | "commentedPosts" | "postComments"> = Awaited<
  ReturnType<PostingServiceClient[K]>
>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const SWEEP = {
  /** Calls one business may cost in a run, and how many of them may go to messages. */
  calls: 25,
  message_calls: 14,
  post_pages: 3,
  post_days: 30,
  posts: 8,
  /** Pages of answers under one comment in one go. */
  reply_pages: 10,
  messages: 20,
  /** A thread active lately is read again although its post's count didn't move. */
  active_days: 3,
  active_again_ms: 6 * HOUR,
  claim_ms: 10 * 60_000,
  /** No account is begun after this long: the run has five minutes in all. */
  last_start_ms: 240_000,
} as const;

type Account = typeof socialAccounts.$inferSelect;
type Post = typeof socialPosts.$inferSelect;

export type SweepStop =
  | "budget"
  | "sign_in_ended"
  | "busy"
  | "team"
  /** The service answered without this account's lines. */
  | "not_listed"
  | "taken"
  | "not_connected";

export interface SweepReport {
  filed: number;
  opened: string[];
  calls: number;
  stopped: SweepStop | null;
}

class BudgetSpent extends Error {
  constructor() {
    super("this run's calls are used up");
    this.name = "BudgetSpent";
  }
}

/** Where a post's reading stopped: the page, the answers read on it, and the count it began with. */
interface Place {
  cursor: string | null;
  /** The comment whose answers were read last on that page. */
  after: string | null;
  of: number;
}

/** Pure: the stored place. Anything unreadable starts the post again. */
export function placeFrom(stored: string | null): Place | null {
  if (stored === null) return null;
  try {
    const v = JSON.parse(stored) as Partial<Place> | null;
    if (v === null || typeof v !== "object" || typeof v.of !== "number") return null;
    return {
      cursor: typeof v.cursor === "string" ? v.cursor : null,
      after: typeof v.after === "string" ? v.after : null,
      of: v.of,
    };
  } catch {
    return null;
  }
}

const newestIn = (items: readonly ReadItem[]): number =>
  Math.max(
    0,
    ...items.map((r) => {
      if (r.gone) return 0;
      const ours = r.item.kind === "comment" ? r.item.own : r.item.direction === "out";
      return ours ? 0 : Date.parse(r.item.sent_at) || 0;
    }),
  );

/** Somebody wrote in it lately enough to be filed as new. */
const recent = (items: readonly ReadItem[], now: Date): boolean =>
  now.getTime() - newestIn(items) <= SOCIAL_LIMITS.history_ms;

/* ── one account ───────────────────────────────────────────────────── */

async function claim(id: string, now: Date): Promise<Account | null> {
  const [row] = await db
    .update(socialAccounts)
    .set({ sweep_claimed_until: new Date(now.getTime() + SWEEP.claim_ms).toISOString() })
    .where(
      and(
        eq(socialAccounts.id, id),
        or(
          isNull(socialAccounts.sweep_claimed_until),
          lte(socialAccounts.sweep_claimed_until, now.toISOString()),
        ),
      ),
    )
    .returning();
  return row ?? null;
}

export interface SweepArgs {
  accountRowId: string;
  /** Calls this business still has in this run. */
  budget?: number;
  now?: Date;
  client?: PostingServiceClient;
  /** Waited for before each call. */
  before?: () => Promise<void>;
}

/** Check one connected account. A failure is in the report, never thrown for the platform's sake. */
export async function sweepSocialAccount(args: SweepArgs): Promise<SweepReport> {
  const now = args.now ?? new Date();
  const report: SweepReport = { filed: 0, opened: [], calls: 0, stopped: null };
  const account = await claim(args.accountRowId, now);
  if (account === null) return { ...report, stopped: "taken" };
  const [connection] = await db
    .select()
    .from(connections)
    .where(and(eq(connections.id, account.connection_id), eq(connections.status, "connected")));
  const free = (set: Partial<typeof socialAccounts.$inferInsert> = {}) =>
    db
      .update(socialAccounts)
      .set({ ...set, sweep_claimed_until: now.toISOString() })
      .where(eq(socialAccounts.id, account.id));
  if (!connection) {
    await free();
    return { ...report, stopped: "not_connected" };
  }

  const service = args.client ?? postingServiceClient;
  const budget = args.budget ?? SWEEP.calls;
  const platform = account.platform as ServicePlatform;
  const account_id = account.service_account_id;
  let commentCalls = 0;
  let limit = budget;
  const call = async <T>(work: (c: PostingServiceClient) => Promise<T>, comment = false) => {
    if (report.calls >= limit) throw new BudgetSpent();
    report.calls += 1;
    if (comment) commentCalls += 1;
    await args.before?.();
    return work(service);
  };
  const file = async (items: readonly ReadItem[]): Promise<void> => {
    const done = await fileRead({ ...account, areas }, items, now);
    report.filed += done.filed;
    report.opened.push(...done.opened);
  };
  /** One part on its own: what ends the run is in the report, anything else loses this part only. */
  const part = async (name: string, work: () => Promise<void>): Promise<boolean> => {
    if (report.stopped !== null && report.stopped !== "budget") return false;
    try {
      await work();
      return true;
    } catch (error) {
      if (error instanceof BudgetSpent) {
        report.stopped = "budget";
        return false;
      }
      if (error instanceof PostingServiceError) {
        if (error.kind === "reconnect") report.stopped = "sign_in_ended";
        else if (error.kind === "team") {
          report.stopped = "team";
          await tellTeam(account.account_id, error, now);
        } else if (["rate_limited", "unavailable", "no_answer"].includes(error.kind)) {
          report.stopped = "busy";
        } else if (error.kind === "no_access") {
          // Taken back on the platform: what it allows is asked again next time.
          await db
            .update(socialAccounts)
            .set({ areas_read_at: null })
            .where(eq(socialAccounts.id, account.id));
        }
      }
      console.error(
        JSON.stringify({
          event: "social_sweep_part_failed",
          part: name,
          account_id: account.account_id,
          connection_id: connection.id,
          ...logSafeError(error),
        }),
      );
      return false;
    }
  };
  /** A list that came back without this account: signed out, or only late. */
  const askHealth = async (ask_platform: boolean): Promise<Areas> => {
    const before = storedAreas(account.areas);
    const health = await call((c) => c.accountHealth({ account_id, ask_platform }));
    if (health.needs_reconnection) {
      report.stopped = "sign_in_ended";
      return before;
    }
    const read = areasWithin(health.areas, before, connection.granted_scopes);
    // Not where somebody signed in again meanwhile: that sign-in's own answer stands.
    await db
      .update(socialAccounts)
      .set({
        areas: read,
        ...(areasSaid(health.areas, read) ? { areas_read_at: now.toISOString() } : {}),
      })
      .where(
        and(
          eq(socialAccounts.id, account.id),
          sql`${socialAccounts.areas} = ${JSON.stringify(account.areas)}::jsonb`,
        ),
      );
    return read;
  };

  const notListed = async (): Promise<void> => {
    await askHealth(true);
    if (report.stopped === null) report.stopped = "not_listed";
  };

  let areas: Areas = storedAreas(account.areas);
  let whole = true;
  try {
    await ensureSupportSettings(account.profile_id);
    if (account.areas_read_at === null) {
      await part("health", async () => {
        areas = await askHealth(false);
      });
    }
    if (areas.messaging === "granted") {
      limit = areas.comments === "granted" ? Math.min(budget, SWEEP.message_calls) : budget;
      whole = (await part("messages", readMessages)) && whole;
      limit = budget;
      if (report.stopped === "budget") report.stopped = null;
    }
    if (areas.comments === "granted") whole = (await part("comments", readComments)) && whole;
  } finally {
    await noteCommentCalls(commentCalls, now);
    const checked = report.stopped === null || report.stopped === "budget";
    await free({
      ...(checked ? { last_sweep_at: now.toISOString() } : {}),
      ...(whole && account.reread_asked_at !== null && report.stopped === null
        ? {
            // One asked for while this ran stays.
            reread_asked_at:
              sql`case when ${socialAccounts.reread_asked_at} = ${account.reread_asked_at}::timestamptz then null else ${socialAccounts.reread_asked_at} end` as unknown as string,
          }
        : {}),
    });
  }
  if (report.stopped === "sign_in_ended") {
    await pauseExecutionConnection({
      accountId: account.account_id,
      provider: SERVICE_PROVIDER[platform],
      failure: { owner_sentence: serviceSignInEnded(platform), code: null },
      source: "readback",
    });
  }
  console.log(
    JSON.stringify({
      event: "social_sweep",
      account_id: account.account_id,
      connection_id: connection.id,
      provider: connection.provider,
      filed: report.filed,
      opened: report.opened.length,
      calls: report.calls,
      stopped: report.stopped,
    }),
  );
  return report;

  /* ── messages ── */

  /** The ones that are filed, each with the time of its newest line here. */
  async function knownConversations(ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await db
      .select({
        id: socialThreads.service_id,
        last_in_at: socialThreads.last_in_at,
        last_out_at: socialThreads.last_out_at,
      })
      .from(socialThreads)
      .where(
        and(
          eq(socialThreads.service_account_id, account_id),
          eq(socialThreads.profile_id, account!.profile_id),
          eq(socialThreads.kind, "message"),
          inArray(socialThreads.service_id, [...ids]),
        ),
      );
    return new Map(
      rows.map((r) => [
        r.id,
        Math.max(Date.parse(r.last_in_at ?? "") || 0, Date.parse(r.last_out_at ?? "") || 0),
      ]),
    );
  }

  /** One conversation's newest lines. "old" = nobody wrote in it for two weeks. */
  async function readConversation(
    row: Awaited<ReturnType<PostingServiceClient["conversations"]>>["conversations"][number],
    known: boolean,
  ): Promise<"filed" | "old" | "ours_last" | "gone"> {
    let read: Awaited<ReturnType<PostingServiceClient["conversationMessages"]>>;
    try {
      read = await call((c) => c.conversationMessages({ account_id, conversation_id: row.id }));
    } catch (error) {
      // One that can't be read doesn't stand before all the others.
      if (
        error instanceof PostingServiceError &&
        ["not_found", "refused", "other_app", "not_possible"].includes(error.kind)
      ) {
        return "gone";
      }
      throw error;
    }
    const items = read.messages.slice(0, SWEEP.messages).map((m) =>
      messageItem(m, {
        id: row.id,
        participant_id: row.person.id,
        other_app: row.other_app,
        url: row.url,
      }),
    );
    // Older ones are answered or lost already: nobody's words are copied for nothing.
    if (!known && !recent(items, now)) {
      const newest = Math.max(0, ...items.map((i) => Date.parse(sentAtOf(i)) || 0));
      return now.getTime() - newest > SOCIAL_LIMITS.history_ms ? "old" : "ours_last";
    }
    await file(items);
    return "filed";
  }

  async function readMessages(): Promise<void> {
    const began = new Date(now.getTime() - 5 * 60_000).toISOString();
    const keep = (set: Partial<typeof socialAccounts.$inferInsert>) =>
      db.update(socialAccounts).set(set).where(eq(socialAccounts.id, account!.id));
    let first_due =
      account!.second_sweep_at !== null && Date.parse(account!.second_sweep_at) <= now.getTime();
    if (account!.messages_since === null) {
      // From here on what changes is read; what was there before, right below.
      await keep({ messages_since: began });
      first_due = true;
      if (account!.second_sweep_at === null) {
        await keep({ second_sweep_at: now.toISOString() });
      }
    } else {
      let cursor: string | null = null;
      for (;;) {
        const at: string | null = cursor;
        const list: Listed<"conversations"> = await call((c) =>
          c.conversations({ account_id, updated_since: account!.messages_since, cursor: at }),
        );
        if (list.failed) {
          await notListed();
          return;
        }
        const known = await knownConversations(list.conversations.map((c) => c.id));
        // The oldest change first, so the starting point moves with every one that is done.
        for (const row of list.conversations) {
          await readConversation(row, known.has(row.id));
          if (row.updated_at !== null) await keep({ messages_since: row.updated_at });
        }
        cursor = list.next_cursor;
        if (cursor === null) {
          if (list.next_updated_since) await keep({ messages_since: list.next_updated_since });
          break;
        }
      }
    }
    if (!first_due) return;
    // What was there before the connection, the newest first, until nobody wrote for two weeks.
    let cursor: string | null = null;
    let old = false;
    while (!old) {
      const at: string | null = cursor;
      const list: Listed<"conversations"> = await call((c) =>
        c.conversations({ account_id, cursor: at }),
      );
      if (list.failed) {
        await notListed();
        return;
      }
      const known = await knownConversations(list.conversations.map((c) => c.id));
      for (const row of list.conversations) {
        const filed = known.get(row.id);
        // An event brought it in already. It is read only where something was written since:
        // an answer given in the app before the first check would be missed for good.
        if (filed !== undefined && !(Date.parse(row.updated_at ?? "") > filed)) continue;
        if ((await readConversation(row, filed !== undefined)) === "old") {
          old = true;
          break;
        }
      }
      cursor = list.next_cursor;
      if (cursor === null) break;
    }
    // Older ones are still being copied in for a while: an hour on, once more.
    const again =
      account!.second_sweep_at !== null && Date.parse(account!.second_sweep_at) > now.getTime();
    if (!again) await keep({ second_sweep_at: null });
  }

  /* ── comments ── */

  async function readComments(): Promise<void> {
    const words = new Map<string, PostRef>();
    const since = now.getTime() - SWEEP.post_days * DAY;
    let cursor: string | null = null;
    const pages = platform === "tiktok" ? 1 : SWEEP.post_pages;
    for (let page = 0; page < pages; page += 1) {
      const at: string | null = cursor;
      const list: Listed<"commentedPosts"> = await call(
        (c) => c.commentedPosts({ account_id, cursor: at }),
        true,
      );
      if (list.failed) {
        await notListed();
        return;
      }
      let back = false;
      for (const p of list.posts) {
        const made = p.published_at === null ? NaN : Date.parse(p.published_at);
        if (made < since) {
          back = true;
          continue;
        }
        // Comments under an advert belong to other ids, which no business's row holds.
        if (p.is_ad) continue;
        words.set(p.platform_post_id, {
          platform_post_id: p.platform_post_id,
          words: p.words,
          url: p.url,
        });
        await db
          .insert(socialPosts)
          .values({
            account_id: account!.account_id,
            profile_id: account!.profile_id,
            service_account_id: account_id,
            platform_post_id: p.platform_post_id,
            published_at: Number.isNaN(made) ? null : new Date(made).toISOString(),
            count_seen: p.comments,
          })
          .onConflictDoUpdate({
            target: [socialPosts.service_account_id, socialPosts.platform_post_id],
            set: { count_seen: p.comments },
          });
      }
      cursor = list.next_cursor;
      if (cursor === null || back) break;
    }
    for (const post of await postsToRead()) {
      await readPost(
        post,
        words.get(post.platform_post_id) ?? {
          platform_post_id: post.platform_post_id,
          words: null,
          url: null,
        },
      );
    }
  }

  async function postsToRead(): Promise<Post[]> {
    const active = sql`EXISTS (SELECT 1 FROM ${socialThreads} WHERE ${socialThreads.service_account_id} = ${socialPosts.service_account_id} AND ${socialThreads.kind} = 'comment' AND ${socialThreads.platform_post_id} = ${socialPosts.platform_post_id} AND greatest(${socialThreads.last_in_at}, ${socialThreads.last_out_at}) >= ${new Date(now.getTime() - SWEEP.active_days * DAY).toISOString()}::timestamptz)`;
    const unread = sql`(${socialPosts.count_read} IS DISTINCT FROM ${socialPosts.count_seen} AND (${socialPosts.count_seen} > 0 OR ${socialPosts.read_at} IS NOT NULL))`;
    return db
      .select()
      .from(socialPosts)
      .where(
        and(
          eq(socialPosts.service_account_id, account_id),
          eq(socialPosts.profile_id, account!.profile_id),
          or(
            isNull(socialPosts.published_at),
            gte(
              socialPosts.published_at,
              new Date(now.getTime() - SWEEP.post_days * DAY).toISOString(),
            ),
          ),
          or(
            sql`${socialPosts.cursor} IS NOT NULL`,
            unread,
            and(
              lte(
                socialPosts.read_at,
                new Date(now.getTime() - SWEEP.active_again_ms).toISOString(),
              ),
              active,
            ),
          ),
        ),
      )
      .orderBy(
        sql`CASE WHEN ${socialPosts.cursor} IS NOT NULL THEN 0 WHEN ${unread} THEN 1 ELSE 2 END`,
        sql`${socialPosts.read_at} ASC NULLS FIRST`,
        sql`${socialPosts.published_at} DESC NULLS LAST`,
      )
      .limit(SWEEP.posts);
  }

  /** One post from where it stopped to its end. Its count is kept only then. */
  async function readPost(post: Post, ref: PostRef): Promise<void> {
    const store = (set: Partial<typeof socialPosts.$inferInsert>) =>
      db.update(socialPosts).set(set).where(eq(socialPosts.id, post.id));
    let place: Place = placeFrom(post.cursor) ?? { cursor: null, after: null, of: post.count_seen };
    let restarted = false;
    for (;;) {
      let list: Awaited<ReturnType<PostingServiceClient["postComments"]>>;
      try {
        list = await call(
          (c) =>
            c.postComments({
              account_id,
              platform_post_id: post.platform_post_id,
              cursor: place.cursor,
            }),
          true,
        );
      } catch (error) {
        if (!(error instanceof PostingServiceError)) throw error;
        // A place the platform no longer knows: the post is read again from its start, once.
        if (place.cursor !== null && !restarted && ["refused", "not_found"].includes(error.kind)) {
          restarted = true;
          place = { cursor: null, after: null, of: post.count_seen };
          await store({ cursor: null });
          continue;
        }
        if (["refused", "not_found", "not_possible"].includes(error.kind)) {
          // Gone, or not to be read: it doesn't stand before the other posts again.
          await store({ cursor: null, count_read: post.count_seen, read_at: now.toISOString() });
          return;
        }
        throw error;
      }
      const known = await knownTops(list.comments);
      const groups = list.comments.map((c) => ({ c, items: commentItems(c, ref) }));
      for (const { c, items } of groups) {
        if (known.has(c.id) || recent(items, now)) await file(items);
      }
      // Then the answers the list left out, from where the last run stopped.
      const from = groups.findIndex(({ c }) => c.id === place.after) + 1;
      for (const { c, items } of groups.slice(from)) {
        if (c.more_replies) {
          const all = [...items, ...(await moreReplies(c, ref))];
          if (known.has(c.id) || recent(all, now)) await file(all);
          place = { ...place, after: c.id };
          await store({ cursor: JSON.stringify(place) });
        }
      }
      if (list.next_cursor === null) {
        await store({ cursor: null, count_read: place.of, read_at: now.toISOString() });
        return;
      }
      place = { ...place, cursor: list.next_cursor, after: null };
      await store({ cursor: JSON.stringify(place) });
    }
  }

  async function knownTops(comments: readonly ServiceComment[]): Promise<Set<string>> {
    if (comments.length === 0) return new Set();
    const rows = await db
      .select({ id: socialThreads.service_id })
      .from(socialThreads)
      .where(
        and(
          eq(socialThreads.service_account_id, account_id),
          eq(socialThreads.profile_id, account!.profile_id),
          eq(socialThreads.kind, "comment"),
          inArray(
            socialThreads.service_id,
            comments.map((c) => c.id),
          ),
        ),
      );
    return new Set(rows.map((r) => r.id));
  }

  async function moreReplies(top: ServiceComment, ref: PostRef): Promise<ReadItem[]> {
    const out: ReadItem[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < SWEEP.reply_pages; page += 1) {
      const at: string | null = cursor;
      const list: Listed<"postComments"> = await call(
        (c) =>
          c.postComments({
            account_id,
            platform_post_id: ref.platform_post_id,
            parent_comment_id: top.id,
            cursor: at,
          }),
        true,
      );
      out.push(
        ...list.comments
          .filter((c) => c.id !== top.id)
          .flatMap((c) => commentItems(c, ref, top.id, top.id)),
      );
      cursor = list.next_cursor;
      if (cursor === null) break;
    }
    return out;
  }
}

/* ── what is kept, and for how long ────────────────────────────────── */

export interface Cleaned {
  threads: number;
  events: number;
}

/** Delete what is older than SOCIAL_KEEP. An open ticket or an answer on its way keeps its thread. */
export async function cleanSocial(now: Date = new Date()): Promise<Cleaned> {
  const before = (days: number): string => new Date(now.getTime() - days * DAY).toISOString();
  const last = sql`coalesce(greatest(${socialThreads.last_in_at}, ${socialThreads.last_out_at}), ${socialThreads.created_at})`;
  const open = sql`EXISTS (SELECT 1 FROM ${supportTickets} WHERE ${supportTickets.social_thread_id} = ${socialThreads.id} AND ${supportTickets.status} = 'open')`;
  const going = sql`EXISTS (SELECT 1 FROM ${supportReplies} JOIN ${supportTickets} ON ${supportTickets.id} = ${supportReplies.ticket_id} WHERE ${supportTickets.social_thread_id} = ${socialThreads.id} AND ${supportReplies.status} IN ('approved', 'sending'))`;
  const aside = sql`(${socialThreads.set_aside} IS NOT NULL AND ${socialThreads.set_aside} <> ${OTHER_APP})`;
  // Disconnected: its row is gone, and the last connection to that platform ended that long ago.
  const gone = sql`(NOT EXISTS (SELECT 1 FROM ${socialAccounts} WHERE ${socialAccounts.service_account_id} = ${socialThreads.service_account_id} AND ${socialAccounts.profile_id} = ${socialThreads.profile_id}) AND NOT EXISTS (SELECT 1 FROM ${connections} WHERE ${connections.account_id} = ${socialThreads.account_id} AND ${connections.provider} = ${socialThreads.platform} || '_service' AND ${connections.disconnected_at} > ${before(SOCIAL_KEEP.disconnected)}::timestamptz) AND ${last} < ${before(SOCIAL_KEEP.disconnected)}::timestamptz)`;
  const threads = await db
    .delete(socialThreads)
    .where(
      or(
        gone,
        and(
          sql`NOT ${open}`,
          sql`NOT ${going}`,
          or(
            and(aside, sql`${last} < ${before(SOCIAL_KEEP.set_aside)}::timestamptz`),
            and(
              eq(socialThreads.kind, "message"),
              sql`${last} < ${before(SOCIAL_KEEP.messages)}::timestamptz`,
            ),
            and(
              ne(socialThreads.kind, "message"),
              sql`${last} < ${before(SOCIAL_KEEP.comments)}::timestamptz`,
            ),
          ),
        ),
      ),
    )
    .returning({ id: socialThreads.id });
  if (threads.length > 0) await forgetShownAnswers(db);
  const events = await db
    .delete(socialEvents)
    .where(lte(socialEvents.received_at, before(SOCIAL_KEEP.events)))
    .returning({ id: socialEvents.webhook_id });
  return { threads: threads.length, events: events.length };
}

/* ── every account, once an hour ───────────────────────────────────── */

const CLEANED_MARK = "social_cleanup";

export interface SweepRun {
  accounts: number;
  checked: number;
  failed: number;
  /** Left for the next hour, when they come first. */
  left: number;
  filed: number;
  settled: number;
  cleaned: Cleaned | null;
}

export async function runSocialSweep(
  opts: {
    client?: PostingServiceClient;
    accountIds?: readonly string[];
    now?: Date;
    /** For tests: the clock the run is held to. */
    clock?: () => number;
  } = {},
): Promise<SweepRun> {
  const now = opts.now ?? new Date();
  const clock = opts.clock ?? (() => Date.now());
  const started = clock();
  const run: SweepRun = {
    accounts: 0,
    checked: 0,
    failed: 0,
    left: 0,
    filed: 0,
    settled: await settleOpenAnswers({ now }),
    cleaned: null,
  };
  const cleaned = await readMark(CLEANED_MARK);
  if (cleaned === null || now.getTime() - cleaned.getTime() >= 23 * HOUR) {
    run.cleaned = await cleanSocial(now);
    await setMark(CLEANED_MARK, now);
  }
  if (opts.client === undefined && postingServiceEnv() === null) return run;
  await eraseAtService({ now, ...(opts.client ? { client: opts.client } : {}) });

  const rows = await db
    .select({
      id: socialAccounts.id,
      account_id: socialAccounts.account_id,
      profile_id: socialAccounts.profile_id,
    })
    .from(socialAccounts)
    .innerJoin(connections, eq(connections.id, socialAccounts.connection_id))
    .where(
      and(
        eq(connections.status, "connected"),
        or(
          isNull(socialAccounts.areas_read_at),
          sql`${socialAccounts.areas}->>'comments' = 'granted'`,
          sql`${socialAccounts.areas}->>'messaging' = 'granted'`,
        ),
        opts.accountIds ? inArray(socialAccounts.account_id, [...opts.accountIds]) : undefined,
      ),
    )
    .orderBy(
      sql`CASE WHEN ${socialAccounts.reread_asked_at} IS NULL THEN 1 ELSE 0 END`,
      sql`${socialAccounts.last_sweep_at} ASC NULLS FIRST`,
      socialAccounts.created_at,
    );
  run.accounts = rows.length;
  const before = opts.client ? pacer(callsAMinute(await serviceAccounts())) : await sharedPacer();
  const spent = new Map<string, number>();
  for (const [i, row] of rows.entries()) {
    if (clock() - started > SWEEP.last_start_ms) {
      run.left = rows.length - i;
      break;
    }
    const budget = SWEEP.calls - (spent.get(row.profile_id) ?? 0);
    if (budget <= 0) {
      run.left += 1;
      continue;
    }
    try {
      const done = await sweepSocialAccount({
        accountRowId: row.id,
        budget,
        now,
        before,
        ...(opts.client ? { client: opts.client } : {}),
      });
      spent.set(row.profile_id, (spent.get(row.profile_id) ?? 0) + done.calls);
      run.filed += done.filed;
      if (done.stopped === null || done.stopped === "budget" || done.stopped === "taken") {
        run.checked += 1;
      } else run.failed += 1;
      if (done.opened[0] !== undefined) {
        // At most one an hour for a business, and it carries nobody's words.
        await notifyOwnerOfEmailTicket({
          profileId: row.profile_id,
          ticketId: done.opened[0],
        }).catch(() => "failed");
      }
      // The team's bill or key, or the service being busy, is the same for everybody.
      if (done.stopped === "team" || done.stopped === "busy") {
        run.left = rows.length - i - 1;
        break;
      }
    } catch (error) {
      run.failed += 1;
      console.error(
        JSON.stringify({
          event: "social_sweep_failed",
          account_id: row.account_id,
          social_account_id: row.id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return run;
}
