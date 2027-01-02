// Comments and messages from Instagram, Facebook and TikTok, filed — TASKS-TEDI 190.
//
// Stranger side (rule 21): what comes in here was written by anyone at all.
// It files words and opens a ticket for a person, and nothing else. It reads
// no proposal, approves nothing, sends nothing and calls nobody, and
// lib/support/structure.test.ts holds it to that. The signed event
// (./social-event) and the hourly check on the trusted side both
// come through fileSocial, with the same unique ids, so nothing is filed twice.
//
// What people write, who they are and the platform's ids for both stand in
// social_threads, social_messages and the ticket's summary only, so they can
// be erased (rule 22). No log line here holds any of it.

import { createHmac, hkdfSync } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import type { db } from "../../db";
import type { socialAccounts } from "../../db/schema";
import {
  socialErasures,
  socialMessages,
  socialThreads,
  supportReplies,
  supportTickets,
} from "../../db/schema";
import { lockSupportWrites } from "./support-contact";

export type SocialTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type SocialAccount = typeof socialAccounts.$inferSelect;
export type SocialThreadRow = typeof socialThreads.$inferSelect;
export type SocialMessageRow = typeof socialMessages.$inferSelect;
export type SocialPlatform = "instagram" | "facebook" | "tiktok";

export const SOCIAL_LIMITS = {
  words: 4000,
  summary: 2000,
  post_words: 200,
  name: 120,
  /** Older than this when it is first seen: answered or lost already, so nobody's words are copied. */
  history_ms: 14 * 86_400_000,
  /** The window the rules below count in. */
  window_ms: 86_400_000,
  repeats: 3,
  from_one_writer: 10,
  new_threads: 200,
  /** The service may name one send twice under two ids: same words, this close together. */
  same_send_ms: 10 * 60_000,
  /** How old the service's list of comments may be. */
  list_age_ms: 15 * 60_000,
} as const;

/** Written on a reply that was approved and still waiting when the owner answered by hand. */
export const ANSWERED_IN_APP = "You answered in the app, so this wasn't sent.";
/** The service took it and then said the platform didn't deliver it. */
export const NOT_DELIVERED = "The platform didn't deliver this answer. Write it again.";

/* ── what comes in ─────────────────────────────────────────────────── */

export interface PersonRef {
  id: string | null;
  name: string | null;
  handle: string | null;
}

export interface PostRef {
  platform_post_id: string;
  words: string | null;
  url: string | null;
}

interface Common {
  service_id: string;
  from: PersonRef | null;
  words: string;
  sent_at: string;
  url?: string | null;
  has_attachment?: boolean;
  edited_at?: string | null;
}

export type SocialIn =
  | (Common & {
      kind: "comment";
      parent_id: string | null;
      /** The comment the thread stands under, when the reader knows it. */
      top_id?: string | null;
      post: PostRef;
      /** Written by the business itself. */
      own: boolean;
      hidden?: boolean;
    })
  | (Common & {
      kind: "message";
      conversation_id: string;
      participant_id: string | null;
      contact_id: string | null;
      direction: "in" | "out";
      via_api: boolean;
      /** Another app holds this conversation now. Undefined = not said. */
      elsewhere?: boolean;
    });

export type FileOutcome =
  "filed" | "set_aside" | "seen" | "own" | "no_thread" | "erased" | "too_old" | "not_granted";

export interface Filed {
  outcome: FileOutcome;
  /** A ticket that is new, or open again: the owner may be told. */
  opened: string | null;
}

/* ── who was erased ────────────────────────────────────────────────── */

const ERASURE_LABEL = "scalex-social-erasure-v1";
let erasureKey: Buffer | null = null;

// CONNECTOR_KEY only, as the suppression list's key (./support-contact says
// why): an erasure has to match for ever.
function key(): Buffer {
  if (!erasureKey) {
    const material = process.env.CONNECTOR_KEY || "";
    if (material === "") {
      throw new Error(`Missing CONNECTOR_KEY — the "${ERASURE_LABEL}" key can't be derived`);
    }
    erasureKey = Buffer.from(
      hkdfSync("sha256", Buffer.from(material, "utf8"), Buffer.alloc(0), ERASURE_LABEL, 32),
    );
  }
  return erasureKey;
}

/** "answers": the business's own under a comment others wrote under too, by that comment's id. */
export type ErasureKind = "person" | "thread" | "item" | "answers";

/**
 * A comment's id begins with the account's id at the service, which is another
 * one after a fresh sign-in. The rest is the platform's own and stays.
 */
function lasting(id: string): string {
  const parts = id.split(":");
  return parts.length === 3 ? parts.slice(1).join(":") : id;
}

/** What an erasure is kept as. Null for an empty id: nothing may match "nobody". */
export function socialErasureHash(
  kind: ErasureKind,
  platform: string,
  id: string | null | undefined,
): string | null {
  if (!id) return null;
  return `h1:${createHmac("sha256", key())
    .update(`${kind}:${platform}:${lasting(id)}`)
    .digest("hex")}`;
}

/* ── pure: does it need an answer ──────────────────────────────────── */

export type SetAside = "no_words" | "link" | "repeat" | "too_many";
/** Also kept in set_aside, beside an open ticket: another app holds the conversation. */
export const OTHER_APP = "other_app";

export interface Recent {
  /** This writer wrote to the business before. */
  wrote_before: boolean;
  /** How often these words came in the last day, this time included. */
  same_words: number;
  /** How much this writer wrote in the last day, this included. */
  from_writer: number;
  /** Threads that began in the last day, this one included. */
  new_threads: number;
  /** A photo or a voice note sent to the business: something to look at without words. */
  attachment?: boolean;
}

/** U+037E is the Greek question mark, which people also write as a semicolon. */
const QUESTION = /[?？؟\u037e]|\p{Script=Greek}[^;]*;\s*$/u;
const TAGS = /[@#][\p{L}\p{N}_.]+/gu;
const LINK =
  /(?:https?:\/\/|www\.)\S+|(?:^|[^\p{L}\p{N}@.])[\p{L}\p{N}-]+\.(?:com|net|org|shop|store|xyz|io|me|link|online|site|top|info|biz|co|ru|cn|ly)(?![\p{L}\p{N}])/iu;

export const sameWords = (words: string): string => words.trim().replace(/\s+/g, " ").toLowerCase();

/** Arithmetic, no model: why nobody has to answer this, or null. */
export function needsNoAnswer(words: string, recent: Recent): SetAside | null {
  if (recent.same_words >= SOCIAL_LIMITS.repeats) return "repeat";
  if (
    recent.from_writer > SOCIAL_LIMITS.from_one_writer ||
    recent.new_threads > SOCIAL_LIMITS.new_threads
  ) {
    return "too_many";
  }
  if (QUESTION.test(words)) return null;
  if (!/[\p{L}\p{N}]/u.test(words.replace(TAGS, " "))) {
    return recent.attachment === true ? null : "no_words";
  }
  return LINK.test(words) && !recent.wrote_before ? "link" : null;
}

/* ── small helpers ─────────────────────────────────────────────────── */

const ms = (at: string | null | undefined): number | null => {
  if (!at) return null;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : null;
};
const iso = (t: number): string => new Date(t).toISOString();
/** Postgres takes no NUL in text, and one in a stranger's words must not stop the filing. */
const clip = (s: string | null | undefined, max: number): string =>
  (s ?? "").replaceAll("\u0000", "").slice(0, max);
const clipOrNull = (s: string | null | undefined, max: number): string | null =>
  clip(s, max).trim() || null;

const nothing = (outcome: FileOutcome): Filed => ({ outcome, opened: null });

const isOut = (item: SocialIn): boolean =>
  item.kind === "comment" ? item.own : item.direction === "out";

/** When it was sent; never after now, and now where nobody says. */
function sentAt(item: SocialIn, now: Date): number {
  return Math.min(ms(item.sent_at) ?? now.getTime(), now.getTime());
}

/* ── finding ───────────────────────────────────────────────────────── */

async function messageOf(
  tx: SocialTx,
  account: SocialAccount,
  kind: "comment" | "message",
  serviceId: string,
): Promise<{ message: SocialMessageRow; thread: SocialThreadRow } | null> {
  const [row] = await tx
    .select({ message: socialMessages, thread: socialThreads })
    .from(socialMessages)
    .innerJoin(socialThreads, eq(socialThreads.id, socialMessages.thread_id))
    .where(
      and(
        eq(socialThreads.service_account_id, account.service_account_id),
        eq(socialThreads.profile_id, account.profile_id),
        eq(socialThreads.kind, kind),
        eq(socialMessages.service_id, serviceId),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function threadAt(
  tx: SocialTx,
  account: SocialAccount,
  kind: "comment" | "message",
  serviceId: string,
): Promise<SocialThreadRow | null> {
  const [row] = await tx
    .select()
    .from(socialThreads)
    .where(
      and(
        eq(socialThreads.service_account_id, account.service_account_id),
        eq(socialThreads.profile_id, account.profile_id),
        eq(socialThreads.kind, kind),
        eq(socialThreads.service_id, serviceId),
      ),
    );
  return row ?? null;
}

/** The thread an item belongs to, and the id a new one would stand under. */
async function placeOf(
  tx: SocialTx,
  account: SocialAccount,
  item: SocialIn,
): Promise<{ thread: SocialThreadRow | null; under: string }> {
  if (item.kind === "message") {
    return {
      thread: await threadAt(tx, account, "message", item.conversation_id),
      under: item.conversation_id,
    };
  }
  const under = item.top_id ?? item.parent_id ?? item.service_id;
  const thread = await threadAt(tx, account, "comment", under);
  if (thread || item.parent_id === null) return { thread, under };
  // An answer to another answer: the thread is where that one stands.
  const parent = await messageOf(tx, account, "comment", item.parent_id);
  return { thread: parent?.thread ?? null, under };
}

async function wasErased(
  tx: SocialTx,
  account: SocialAccount,
  item: SocialIn,
  under: string,
  sent: number,
): Promise<boolean> {
  const p = account.platform;
  const person = item.kind === "message" ? (item.participant_id ?? item.from?.id) : item.from?.id;
  const answer = isOut(item) && item.kind === "comment";
  const hashes = [
    // The business's own side of a conversation goes with the person in it.
    answer ? null : socialErasureHash("person", p, person),
    // And its answers under a comment: one that is first read after the erasing
    // can name the person just as the ones that were taken out then.
    ...(answer
      ? [socialErasureHash("item", p, item.parent_id), socialErasureHash("answers", p, under)]
      : []),
    socialErasureHash("thread", p, under),
    socialErasureHash("item", p, item.service_id),
  ].filter((h): h is string => h !== null);
  const [row] = await tx
    .select({ id: socialErasures.id })
    .from(socialErasures)
    .where(
      and(
        eq(socialErasures.account_id, account.account_id),
        inArray(socialErasures.hash, hashes),
        gte(socialErasures.erased_at, iso(sent)),
      ),
    )
    .limit(1);
  return row !== undefined;
}

async function recently(
  tx: SocialTx,
  account: SocialAccount,
  item: SocialIn,
  thread: SocialThreadRow | null,
  sent: number,
  now: Date,
): Promise<Recent> {
  const from = iso(sent - SOCIAL_LIMITS.window_ms);
  const person = item.from?.id ?? null;
  const rows = await tx
    .select({
      words: socialMessages.words,
      person_id: socialMessages.person_id,
      sent_at: socialMessages.sent_at,
    })
    .from(socialMessages)
    .innerJoin(socialThreads, eq(socialThreads.id, socialMessages.thread_id))
    .where(
      and(
        eq(socialThreads.service_account_id, account.service_account_id),
        eq(socialMessages.profile_id, account.profile_id),
        eq(socialMessages.direction, "in"),
        gte(socialMessages.sent_at, from),
        lte(socialMessages.sent_at, iso(sent)),
      ),
    )
    .orderBy(desc(socialMessages.sent_at))
    .limit(2000);
  const words = sameWords(item.words);
  // Somebody the business is talking with isn't a flood: counted since its last answer.
  const since = item.kind === "message" ? (ms(thread?.last_out_at) ?? 0) : 0;
  const [before] = person
    ? await tx
        .select({ id: socialMessages.id })
        .from(socialMessages)
        .where(
          and(
            eq(socialMessages.profile_id, account.profile_id),
            eq(socialMessages.platform, account.platform),
            eq(socialMessages.person_id, person),
            eq(socialMessages.direction, "in"),
          ),
        )
        .limit(1)
    : [];
  let fresh = 0;
  if (thread === null && now.getTime() - sent < SOCIAL_LIMITS.window_ms) {
    const day = iso(now.getTime() - SOCIAL_LIMITS.window_ms);
    const [n] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(socialThreads)
      .where(
        and(
          eq(socialThreads.profile_id, account.profile_id),
          gte(socialThreads.created_at, day),
          gte(socialThreads.last_in_at, day),
        ),
      );
    fresh = (n?.n ?? 0) + 1;
  }
  return {
    wrote_before: before !== undefined,
    same_words: words === "" ? 0 : rows.filter((r) => sameWords(r.words) === words).length + 1,
    from_writer:
      person === null
        ? 0
        : rows.filter((r) => r.person_id === person && (ms(r.sent_at) ?? 0) > since).length + 1,
    new_threads: fresh,
    attachment: item.kind === "message" && item.has_attachment === true,
  };
}

/* ── tickets ───────────────────────────────────────────────────────── */

/** The thread's ticket: the open one, else the last. */
async function ticketOf(
  tx: SocialTx,
  threadId: string,
): Promise<typeof supportTickets.$inferSelect | null> {
  const [row] = await tx
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.social_thread_id, threadId))
    .orderBy(
      sql`CASE WHEN ${supportTickets.status} = 'open' THEN 0 ELSE 1 END`,
      desc(supportTickets.created_at),
    )
    .limit(1);
  return row ?? null;
}

/** Someone is waiting: a new ticket, or the thread's own opened again. */
export async function openSocialTicket(
  tx: SocialTx,
  thread: SocialThreadRow,
  words: string,
  at: string,
): Promise<string | null> {
  const summary = clip(words, SOCIAL_LIMITS.summary);
  const had = await ticketOf(tx, thread.id);
  if (had) {
    await tx
      .update(supportTickets)
      .set({ summary, status: "open", resolved_at: null })
      .where(eq(supportTickets.id, had.id));
    return had.status === "open" ? null : had.id;
  }
  const [row] = await tx
    .insert(supportTickets)
    .values({
      profile_id: thread.profile_id,
      account_id: thread.account_id,
      conversation_id: null,
      contact_id: null,
      channel: "social",
      reason: thread.kind === "comment" ? "commented" : "messaged",
      summary,
      social_thread_id: thread.id,
      created_at: at,
    })
    .returning({ id: supportTickets.id });
  if (!row) throw new Error("the ticket could not be recorded");
  return row.id;
}

/** The business answered, here or in the app: nobody is waiting any more. */
async function closeAnswered(tx: SocialTx, threadId: string, now: Date): Promise<void> {
  await tx
    .update(supportTickets)
    .set({ status: "answered", resolved_at: now.toISOString() })
    .where(and(eq(supportTickets.social_thread_id, threadId), eq(supportTickets.status, "open")));
}

/**
 * After words were taken away (deleted or erased): the ticket says the newest
 * ones left, and is closed when none of them is a person's.
 */
export async function resettleTicket(tx: SocialTx, threadId: string, now: Date): Promise<void> {
  const [left] = await tx
    .select({ words: socialMessages.words, sent_at: socialMessages.sent_at })
    .from(socialMessages)
    .where(
      and(
        eq(socialMessages.thread_id, threadId),
        eq(socialMessages.direction, "in"),
        isNull(socialMessages.deleted_at),
      ),
    )
    .orderBy(desc(socialMessages.sent_at))
    .limit(1);
  await tx
    .update(supportTickets)
    .set({ summary: clip(left?.words, SOCIAL_LIMITS.summary) })
    .where(eq(supportTickets.social_thread_id, threadId));
  await tx
    .update(socialThreads)
    .set({ last_in_at: left?.sent_at ?? null })
    .where(eq(socialThreads.id, threadId));
  if (left) return;
  await tx
    .update(supportTickets)
    .set({ status: "closed", resolved_at: now.toISOString() })
    .where(and(eq(supportTickets.social_thread_id, threadId), eq(supportTickets.status, "open")));
}

/** Replies of a thread's tickets in these states. */
async function repliesIn(
  tx: SocialTx,
  threadId: string,
  states: readonly (typeof supportReplies.$inferSelect)["status"][],
): Promise<(typeof supportReplies.$inferSelect)[]> {
  const rows = await tx
    .select({ reply: supportReplies })
    .from(supportReplies)
    .innerJoin(supportTickets, eq(supportTickets.id, supportReplies.ticket_id))
    .where(
      and(
        eq(supportTickets.social_thread_id, threadId),
        inArray(supportReplies.status, [...states]),
      ),
    )
    .orderBy(asc(supportReplies.created_at));
  return rows.map((r) => r.reply);
}

/* ── our side of a thread ──────────────────────────────────────────── */

/**
 * ScaleX's own send coming back, when this is one: a reply being sent in this
 * thread with the same words. Also one the owner gave up on ("It isn't
 * there") that went out after all, where the service says a program sent it.
 */
async function ourSend(
  tx: SocialTx,
  thread: SocialThreadRow,
  item: SocialIn,
  words: string,
): Promise<typeof supportReplies.$inferSelect | null> {
  const byProgram = item.kind === "message" && item.via_api;
  if (!byProgram && item.kind !== "comment") return null;
  const rows = await repliesIn(tx, thread.id, byProgram ? ["sending", "failed"] : ["sending"]);
  const same = rows.filter(
    (r) =>
      r.claimed_at !== null &&
      r.provider_id === null &&
      sameWords(clip(r.sent_text, SOCIAL_LIMITS.words)) === sameWords(words),
  );
  return same.find((r) => r.status === "sending") ?? same[0] ?? null;
}

/**
 * One line of ours in a thread, whichever side says it first: the send's own
 * answer, or the event. One row, and the reply that sent it ends as sent.
 */
export async function keepOurSend(
  tx: SocialTx,
  args: {
    thread: SocialThreadRow;
    reply_id: string | null;
    service_id: string;
    parent_service_id: string | null;
    words: string;
    sent_at: string;
    now: Date;
  },
): Promise<string> {
  const at = args.sent_at;
  await tx
    .insert(socialMessages)
    .values({
      thread_id: args.thread.id,
      profile_id: args.thread.profile_id,
      platform: args.thread.platform,
      service_id: args.service_id,
      parent_service_id: args.parent_service_id,
      direction: "out",
      words: clip(args.words, SOCIAL_LIMITS.words),
      by_scalex: true,
      sent_at: at,
    })
    .onConflictDoUpdate({
      target: [socialMessages.thread_id, socialMessages.service_id],
      set: { by_scalex: true },
    });
  const [row] = await tx
    .select({ id: socialMessages.id })
    .from(socialMessages)
    .where(
      and(
        eq(socialMessages.thread_id, args.thread.id),
        eq(socialMessages.service_id, args.service_id),
      ),
    );
  if (!row) throw new Error("the sent answer could not be recorded");
  await tx
    .update(socialThreads)
    .set({ last_out_at: sql`greatest(${socialThreads.last_out_at}, ${at}::timestamptz)` })
    .where(eq(socialThreads.id, args.thread.id));
  if (args.reply_id !== null) {
    await tx
      .update(supportReplies)
      .set({ status: "sent", sent_at: at, provider_id: args.service_id, outcome_note: null })
      .where(and(eq(supportReplies.id, args.reply_id), ne(supportReplies.status, "sent")));
  }
  const [thread] = await tx
    .select({ last_in_at: socialThreads.last_in_at })
    .from(socialThreads)
    .where(eq(socialThreads.id, args.thread.id));
  // They wrote again while it was on its way: somebody is still waiting.
  if ((ms(thread?.last_in_at) ?? 0) <= (ms(at) ?? 0)) {
    await closeAnswered(tx, args.thread.id, args.now);
  }
  return row.id;
}

async function fileOut(
  tx: SocialTx,
  thread: SocialThreadRow,
  item: SocialIn,
  sent: number,
  now: Date,
): Promise<Filed> {
  const words = clip(item.words, SOCIAL_LIMITS.words);
  const at = iso(sent);
  const parent = item.kind === "comment" ? item.parent_id : null;
  if (item.kind === "comment" || item.via_api) {
    // TikTok may name one message twice: as the send's answer did, and as the event does.
    const [twin] = await tx
      .select({ id: socialMessages.id })
      .from(socialMessages)
      .where(
        and(
          eq(socialMessages.thread_id, thread.id),
          eq(socialMessages.by_scalex, true),
          eq(socialMessages.words, words),
          gte(socialMessages.sent_at, iso(sent - SOCIAL_LIMITS.same_send_ms)),
          lte(socialMessages.sent_at, iso(sent + SOCIAL_LIMITS.same_send_ms)),
        ),
      )
      .limit(1);
    if (twin) return nothing("own");
    const ours = await ourSend(tx, thread, item, words);
    if (ours) {
      await keepOurSend(tx, {
        thread,
        reply_id: ours.id,
        service_id: item.service_id,
        parent_service_id: parent,
        words,
        sent_at: at,
        now,
      });
      return nothing("own");
    }
  }
  await tx
    .insert(socialMessages)
    .values({
      thread_id: thread.id,
      profile_id: thread.profile_id,
      platform: thread.platform,
      service_id: item.service_id,
      parent_service_id: parent,
      direction: "out",
      words,
      has_attachment: item.has_attachment === true,
      by_scalex: false,
      sent_at: at,
      hidden_at: null,
    })
    .onConflictDoNothing();
  await tx
    .update(socialThreads)
    .set({ last_out_at: sql`greatest(${socialThreads.last_out_at}, ${at}::timestamptz)` })
    .where(eq(socialThreads.id, thread.id));
  if (sent < (ms(thread.last_in_at) ?? 0)) return nothing("own");
  await closeAnswered(tx, thread.id, now);
  // Only an approved reply can go out, so from here this one can't.
  const waiting = await repliesIn(tx, thread.id, ["approved"]);
  if (waiting.length > 0) {
    await tx
      .update(supportReplies)
      .set({ status: "failed", outcome_note: ANSWERED_IN_APP })
      .where(
        and(
          inArray(
            supportReplies.id,
            waiting.map((r) => r.id),
          ),
          eq(supportReplies.status, "approved"),
        ),
      );
  }
  return nothing("own");
}

/* ── seen before ───────────────────────────────────────────────────── */

/** The same comment or message again: its newest words, and whether it is hidden. */
async function refresh(
  tx: SocialTx,
  had: { message: SocialMessageRow; thread: SocialThreadRow },
  item: SocialIn,
  now: Date,
  listed: boolean,
): Promise<void> {
  const { message, thread } = had;
  const set: Partial<typeof socialMessages.$inferInsert> = {};
  const words = clip(item.words, SOCIAL_LIMITS.words);
  const edited = message.deleted_at === null && words !== "" && words !== message.words;
  if (edited) {
    set.words = words;
    set.edited_at = item.edited_at ? iso(ms(item.edited_at) ?? now.getTime()) : now.toISOString();
  }
  if (item.kind === "comment" && item.hidden !== undefined) {
    // A list can be ten minutes old: it doesn't take back a hiding just done.
    const just_hidden =
      message.hidden_at !== null &&
      now.getTime() - (ms(message.hidden_at) ?? 0) < SOCIAL_LIMITS.list_age_ms;
    if (item.hidden !== (message.hidden_at !== null) && !(just_hidden && listed)) {
      set.hidden_at = item.hidden ? now.toISOString() : null;
    }
  }
  if (message.person_name === null && item.from?.name && message.direction === "in") {
    set.person_name = clipOrNull(item.from.name, SOCIAL_LIMITS.name);
  }
  if (Object.keys(set).length > 0) {
    await tx.update(socialMessages).set(set).where(eq(socialMessages.id, message.id));
  }
  if (edited && message.direction === "in") {
    await tx
      .update(supportTickets)
      .set({ summary: clip(words, SOCIAL_LIMITS.summary) })
      .where(
        and(
          eq(supportTickets.social_thread_id, thread.id),
          eq(supportTickets.summary, clip(message.words, SOCIAL_LIMITS.summary)),
        ),
      );
  }
  await keepThreadFacts(tx, thread, item);
}

/** What a later event knows about a thread that the first one didn't. */
async function keepThreadFacts(
  tx: SocialTx,
  thread: SocialThreadRow,
  item: SocialIn,
): Promise<void> {
  const set: Partial<typeof socialThreads.$inferInsert> = {};
  if (item.kind === "message") {
    if (item.contact_id && item.contact_id !== thread.service_contact_id) {
      set.service_contact_id = item.contact_id;
    }
    if (item.participant_id && thread.person_id === null) set.person_id = item.participant_id;
    if (item.elsewhere === true && thread.set_aside === null) set.set_aside = OTHER_APP;
    if (item.elsewhere === false && thread.set_aside === OTHER_APP) set.set_aside = null;
  } else {
    if (thread.post_words === null && item.post.words) {
      set.post_words = clip(item.post.words, SOCIAL_LIMITS.post_words);
    }
    if (thread.post_url === null && item.post.url) set.post_url = item.post.url;
  }
  if (Object.keys(set).length > 0) {
    await tx.update(socialThreads).set(set).where(eq(socialThreads.id, thread.id));
  }
}

/* ── filing ────────────────────────────────────────────────────────── */

/**
 * File one comment or message. `whole` is the hourly check's: it read the
 * thread and found somebody waiting in it lately, so the older part comes too.
 */
export async function fileSocial(
  tx: SocialTx,
  account: SocialAccount,
  item: SocialIn,
  now: Date,
  opts: { whole?: boolean } = {},
): Promise<Filed> {
  // One at a time with an erasure of the same business (rule 22), and with another event.
  await lockSupportWrites(tx, account.account_id);
  const area = item.kind === "comment" ? "comments" : "messaging";
  if (account.areas[area] !== "granted") return nothing("not_granted");
  const sent = sentAt(item, now);
  const { thread: found, under } = await placeOf(tx, account, item);
  if (await wasErased(tx, account, item, found?.service_id ?? under, sent)) {
    return nothing("erased");
  }
  const had = await messageOf(tx, account, item.kind, item.service_id);
  if (had) {
    await refresh(tx, had, item, now, opts.whole === true);
    return nothing("seen");
  }
  let thread = found;
  if (isOut(item)) {
    return thread ? fileOut(tx, thread, item, sent, now) : nothing("no_thread");
  }
  if (thread === null && !opts.whole && now.getTime() - sent > SOCIAL_LIMITS.history_ms) {
    return nothing("too_old");
  }

  const words = clip(item.words, SOCIAL_LIMITS.words);
  const at = iso(sent);
  const aside = needsNoAnswer(words, await recently(tx, account, item, thread, sent, now));
  const elsewhere = item.kind === "message" && item.elsewhere === true;
  if (thread === null) {
    const [made] = await tx
      .insert(socialThreads)
      .values({
        account_id: account.account_id,
        profile_id: account.profile_id,
        platform: account.platform,
        kind: item.kind,
        service_account_id: account.service_account_id,
        service_id: under,
        url: item.url ?? null,
        set_aside: aside ?? (elsewhere ? OTHER_APP : null),
        ...(item.kind === "comment"
          ? {
              platform_post_id: item.post.platform_post_id,
              post_words: clipOrNull(item.post.words, SOCIAL_LIMITS.post_words),
              post_url: item.post.url,
            }
          : {
              person_id: item.participant_id ?? item.from?.id ?? null,
              service_contact_id: item.contact_id,
            }),
      })
      .returning();
    if (!made) throw new Error("the thread could not be recorded");
    thread = made;
  } else {
    await keepThreadFacts(tx, thread, item);
  }
  await tx.insert(socialMessages).values({
    thread_id: thread.id,
    profile_id: account.profile_id,
    platform: account.platform,
    service_id: item.service_id,
    parent_service_id: item.kind === "comment" ? item.parent_id : null,
    person_id: item.from?.id ?? (item.kind === "message" ? item.participant_id : null),
    person_name: clipOrNull(item.from?.name, SOCIAL_LIMITS.name),
    person_handle: clipOrNull(item.from?.handle, SOCIAL_LIMITS.name),
    direction: "in",
    words,
    has_attachment: item.has_attachment === true,
    sent_at: at,
    edited_at: item.edited_at ? iso(ms(item.edited_at) ?? sent) : null,
    hidden_at: item.kind === "comment" && item.hidden === true ? now.toISOString() : null,
  });
  // News is what nobody has seen or answered yet; an older line only completes the thread.
  const news = sent >= (ms(thread.last_in_at) ?? 0) && sent >= (ms(thread.last_out_at) ?? 0);
  const waits = aside === null && news;
  await tx
    .update(socialThreads)
    .set({
      last_in_at: sql`greatest(${socialThreads.last_in_at}, ${at}::timestamptz)`,
      gone_at: null,
      // One line that needs an answer brings a thread back from "No answer needed".
      ...(waits && thread.set_aside !== null && thread.set_aside !== OTHER_APP
        ? { set_aside: elsewhere ? OTHER_APP : null }
        : {}),
    })
    .where(eq(socialThreads.id, thread.id));
  return {
    outcome: aside === null ? "filed" : "set_aside",
    opened: waits ? await openSocialTicket(tx, thread, words, at) : null,
  };
}

/** The writer took it back: its words go, the line stays. False when it isn't here. */
export async function forgetSocialWords(
  tx: SocialTx,
  account: SocialAccount,
  item: { kind: "comment" | "message"; service_id: string },
  now: Date,
): Promise<boolean> {
  await lockSupportWrites(tx, account.account_id);
  const had = await messageOf(tx, account, item.kind, item.service_id);
  if (!had) return false;
  if (had.message.deleted_at === null) {
    await tx
      .update(socialMessages)
      .set({ words: "", has_attachment: false, deleted_at: now.toISOString() })
      .where(eq(socialMessages.id, had.message.id));
    if (had.message.direction === "in") await resettleTicket(tx, had.thread.id, now);
  }
  return true;
}

/** The platform didn't deliver a message of ours: it never counts as an answer. */
export async function socialSendFailed(
  tx: SocialTx,
  account: SocialAccount,
  item: { conversation_id: string; service_id: string; words: string },
  now: Date,
): Promise<{ known: boolean; opened: string | null }> {
  await lockSupportWrites(tx, account.account_id);
  const thread = await threadAt(tx, account, "message", item.conversation_id);
  if (!thread) return { known: false, opened: null };
  const replies = await repliesIn(tx, thread.id, ["sending", "sent"]);
  const reply =
    replies.find((r) => r.provider_id === item.service_id) ??
    replies.find(
      (r) => r.status === "sending" && sameWords(r.sent_text ?? "") === sameWords(item.words),
    );
  const taken = await tx
    .delete(socialMessages)
    .where(
      and(
        eq(socialMessages.thread_id, thread.id),
        eq(socialMessages.direction, "out"),
        eq(socialMessages.service_id, item.service_id),
      ),
    )
    .returning({ id: socialMessages.id });
  if (!reply && taken.length === 0) return { known: false, opened: null };
  if (reply) {
    await tx
      .update(supportReplies)
      .set({ status: "failed", outcome_note: NOT_DELIVERED })
      .where(eq(supportReplies.id, reply.id));
  }
  const [out] = await tx
    .select({ sent_at: socialMessages.sent_at })
    .from(socialMessages)
    .where(and(eq(socialMessages.thread_id, thread.id), eq(socialMessages.direction, "out")))
    .orderBy(desc(socialMessages.sent_at))
    .limit(1);
  await tx
    .update(socialThreads)
    .set({ last_out_at: out?.sent_at ?? null })
    .where(eq(socialThreads.id, thread.id));
  const [last] = await tx
    .select({ words: socialMessages.words, sent_at: socialMessages.sent_at })
    .from(socialMessages)
    .where(
      and(
        eq(socialMessages.thread_id, thread.id),
        eq(socialMessages.direction, "in"),
        isNull(socialMessages.deleted_at),
      ),
    )
    .orderBy(desc(socialMessages.sent_at))
    .limit(1);
  const waiting = last !== undefined && (ms(last.sent_at) ?? 0) >= (ms(out?.sent_at) ?? 0);
  return {
    known: true,
    opened: waiting ? await openSocialTicket(tx, thread, last.words, now.toISOString()) : null,
  };
}

/* ── reading, for the owner's screen and the desk ──────────────────── */

/** A thread's lines, oldest first; the newest `max` of them. */
export async function socialLines(
  executor: SocialTx | typeof db,
  threadId: string,
  max = 200,
): Promise<SocialMessageRow[]> {
  const rows = await executor
    .select()
    .from(socialMessages)
    .where(eq(socialMessages.thread_id, threadId))
    .orderBy(desc(socialMessages.sent_at), desc(socialMessages.id))
    .limit(max);
  return rows.reverse();
}

/** Every thread of a business that has been set aside and has no ticket waiting. */
export async function setAsideThreads(
  executor: SocialTx | typeof db,
  profileId: string,
  max = 100,
): Promise<SocialThreadRow[]> {
  return executor
    .select()
    .from(socialThreads)
    .where(
      and(
        eq(socialThreads.profile_id, profileId),
        isNotNull(socialThreads.set_aside),
        ne(socialThreads.set_aside, OTHER_APP),
        sql`NOT EXISTS (SELECT 1 FROM ${supportTickets} WHERE ${supportTickets.social_thread_id} = ${socialThreads.id} AND ${supportTickets.status} = 'open')`,
      ),
    )
    .orderBy(desc(socialThreads.last_in_at))
    .limit(max);
}
