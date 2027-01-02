// Answering comments and messages through the posting service, and hiding a
// comment — TASKS-TEDI 190.
//
// The engine runs this like every other executor, after the owner's recorded
// yes to exactly these words. What is particular here:
//
//   · An answer is sent once. The reply is claimed (approved → sending) before
//     the one call, and a reply in "sending" is never sent again by anything:
//     the service can't say whether a lost answer went (F33). What may have
//     gone is looked for three times and then left for a person to look.
//   · Right before the claim the thread is read live, under the account it
//     stands on. That proves it is this business's, files what came in since,
//     and shows an answer already given in the app or newer words: then
//     nothing is sent.
//   · The proposal, the run and its undo hold ScaleX's own row ids. Nobody's
//     words, name or platform id stands in any of them (rule 22).

import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../../../db";
import {
  decisionLog,
  socialErasures,
  socialMessages,
  socialThreads,
  supportReplies,
  supportTickets,
} from "../../../db/schema";
import { logSafeError } from "../../core/log-safe";
import type { PostingServiceClient, HeldConversation } from "../../posting-service/client";
import { PostingServiceError, postingServiceClient } from "../../posting-service/client";
import { tellTeam } from "../../posting-service/team";
import { storedAreas } from "../../social/areas";
import { noteCommentCalls } from "../../social/comment-calls";
import type { SocialMessageRow, SocialPlatform, SocialThreadRow } from "../../support/social";
import { ANSWERED_IN_APP, keepOurSend, socialErasureHash, socialLines } from "../../support/social";
import { lockSupportWrites } from "../../support/support-contact";
import { commentItems, fileRead, messageItem } from "../../support-desk/social-read";
import {
  ALREADY_CHANGED,
  ALREADY_CLOSED,
  ANSWER_BUSY,
  ANSWER_STOPPED,
  ANSWER_TEAM,
  COMMENT_ANSWER_DAYS,
  HIDE_NOT_DONE,
  MAYBE_ANSWERED,
  OTHER_APP_HAS_IT,
  REMOVE_IN_APP,
  TEXT_CHANGED,
  THREAD_GONE,
  TIKTOK_KEEPS_HIDDEN,
  WROTE_AGAIN,
  commentTooOld,
  moreAccess,
  notConnected,
  notTaken,
  signInEnded,
  threadProblem,
} from "../../support-desk/social-rules";
import type { LiveAccount } from "../../support-desk/social-thread";
import {
  SCREEN_LINES,
  accountOfThread,
  areaFor,
  lastIn,
  lastOut,
  stateOf,
  threadOf,
} from "../../support-desk/social-thread";
import { pauseExecutionConnection } from "../pause";
import { SERVICE_PROVIDER } from "../posting-service-route";
import type { ApprovalView } from "../stale";
import type { ExecutionContext, ExecutionProvider, HeldFor } from "./fixture";

type ReplyRow = typeof supportReplies.$inferSelect;

export const ANSWER_OPS = ["reply_to_comment", "send_message", "hide_comment"] as const;

/** Looks for an answer that may have gone: three times, within half a minute. */
const LOOK_AGAIN_MS = [5_000, 10_000, 15_000] as const;
/** Pages of one comment's answers read before answering under it. */
const LIVE_PAGES = 3;
/** A hold that names no time is tried again by the next hourly run. */
const HOLD_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

/** The run ends here. `held_for` = nothing was sent and it goes on later. */
export class InboxError extends Error {
  readonly retryable = false;
  readonly held_for?: HeldFor;
  readonly retry_after_ms?: number;
  constructor(message: string, hold?: { for: HeldFor; after_ms: number | null }) {
    super(message);
    this.name = "InboxError";
    if (hold) {
      this.held_for = hold.for;
      if (hold.after_ms !== null) this.retry_after_ms = hold.after_ms;
    }
  }
}

const sha256 = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");
const idOf = (v: unknown): string =>
  typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : "00000000-0000-0000-0000-000000000000";
const ms = (at: string | null): number => (at === null ? 0 : Date.parse(at));

interface Loaded {
  reply: ReplyRow;
  ticket: typeof supportTickets.$inferSelect;
  thread: SocialThreadRow;
  lines: SocialMessageRow[];
  account: LiveAccount | null;
  area: string | null;
}

async function load(
  params: Record<string, unknown>,
  ctx: Pick<ExecutionContext, "profile_id" | "account_id">,
): Promise<Loaded | null> {
  const [row] = await db
    .select({ reply: supportReplies, ticket: supportTickets, thread: socialThreads })
    .from(supportReplies)
    .innerJoin(supportTickets, eq(supportTickets.id, supportReplies.ticket_id))
    .innerJoin(socialThreads, eq(socialThreads.id, supportTickets.social_thread_id))
    .where(
      and(
        eq(supportReplies.id, idOf(params["reply_id"])),
        eq(supportReplies.profile_id, ctx.profile_id),
        eq(supportReplies.account_id, ctx.account_id),
        eq(socialThreads.id, idOf(params["thread_id"])),
        eq(socialThreads.profile_id, ctx.profile_id),
      ),
    );
  if (!row) return null;
  const [lines, account] = await Promise.all([
    socialLines(db, row.thread.id, SCREEN_LINES),
    accountOfThread(row.thread),
  ]);
  return {
    ...row,
    lines,
    account,
    area: account ? storedAreas(account.row.areas)[areaFor(row.thread.kind)] : null,
  };
}

/** Why an approved answer must not go any more, or null. The same questions before and after the live read. */
function outdated(at: Loaded, params: Record<string, unknown>, now: Date): string | null {
  const { reply, ticket, thread, lines } = at;
  if (reply.status === "failed" || reply.status === "declined" || reply.status === "sent") {
    return reply.outcome_note ?? ALREADY_CLOSED;
  }
  if (thread.gone_at !== null) return THREAD_GONE;
  const yes = ms(reply.approved_at);
  const ours = lastOut(lines);
  if (ours !== null && ms(ours.sent_at) > yes) return ANSWERED_IN_APP;
  const theirs = lastIn(lines);
  if (theirs === null) return THREAD_GONE;
  if (theirs.id !== params["last_in_message_id"]) {
    const asked = lines.find((m) => m.id === params["last_in_message_id"]);
    return asked !== undefined && ms(theirs.sent_at) < ms(asked.sent_at)
      ? THREAD_GONE
      : WROTE_AGAIN;
  }
  if (theirs.edited_at !== null && ms(theirs.edited_at) > yes) return WROTE_AGAIN;
  if (ticket.status !== "open") return ALREADY_CLOSED;
  if (thread.kind === "comment") {
    return now.getTime() - yes > COMMENT_ANSWER_DAYS * DAY_MS ? commentTooOld() : null;
  }
  const late = threadProblem({ ...stateOf(thread, lines), set_aside: null }, "granted", now);
  return late;
}

async function endReply(
  reply: Pick<ReplyRow, "id">,
  from: "approved" | "sending",
  sentence: string,
): Promise<void> {
  await db
    .update(supportReplies)
    .set({ status: "failed", outcome_note: sentence })
    .where(and(eq(supportReplies.id, reply.id), eq(supportReplies.status, from)));
}

async function noteReply(reply: Pick<ReplyRow, "id">, sentence: string): Promise<void> {
  await db
    .update(supportReplies)
    .set({ outcome_note: sentence })
    .where(eq(supportReplies.id, reply.id));
}

async function markGone(thread: SocialThreadRow, now: Date): Promise<void> {
  await db
    .update(socialThreads)
    .set({ gone_at: now.toISOString() })
    .where(eq(socialThreads.id, thread.id));
}

async function signedOut(thread: SocialThreadRow): Promise<string> {
  const platform = thread.platform as SocialPlatform;
  const sentence = signInEnded(platform);
  await pauseExecutionConnection({
    accountId: thread.account_id,
    provider: SERVICE_PROVIDER[platform],
    failure: { owner_sentence: sentence, code: null },
    source: "readback",
  });
  return sentence;
}

/** What a refusal means: it ends the answer, or it waits. Null = nobody can say whether it went. */
async function refusal(
  error: unknown,
  thread: SocialThreadRow,
  now: Date,
  /** A list that can't be read says nothing about the answer: that one waits. */
  doing: "reading" | "sending",
): Promise<{ ends: string } | { waits: string; after_ms: number | null } | null> {
  if (!(error instanceof PostingServiceError)) return null;
  const platform = thread.platform as SocialPlatform;
  if (error.kind === "rate_limited") return { waits: ANSWER_BUSY, after_ms: error.retry_after_ms };
  if (error.unanswered) return null;
  switch (error.kind) {
    case "team":
      await tellTeam(thread.account_id, error, now);
      return { waits: ANSWER_TEAM, after_ms: null };
    case "reconnect":
      return { ends: await signedOut(thread) };
    case "no_access":
    case "read_only":
      return { ends: moreAccess(platform) };
    case "other_app":
      return { ends: OTHER_APP_HAS_IT };
    case "not_found":
      await markGone(thread, now);
      return { ends: THREAD_GONE };
    default:
      return doing === "reading"
        ? { waits: ANSWER_BUSY, after_ms: null }
        : { ends: notTaken(platform) };
  }
}

export interface ServiceInboxDeps {
  client?: PostingServiceClient;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

export function createServiceInboxProvider(deps: ServiceInboxDeps = {}): ExecutionProvider {
  const client = deps.client ?? postingServiceClient;
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((n: number) => new Promise<void>((r) => setTimeout(r, n)));

  const log = (ctx: ExecutionContext, op: string, outcome: string, ids: object): void => {
    console.log(
      JSON.stringify({
        event: "social_answer",
        account_id: ctx.account_id,
        execution_id: ctx.execution_id ?? null,
        op,
        outcome,
        ...ids,
      }),
    );
  };

  /** One reading of comments. It comes off the hour's allowance the hourly check uses too, so /ops counts it. */
  const readComments: PostingServiceClient["postComments"] = async (args) => {
    await noteCommentCalls(1, now()).catch((error: unknown) => {
      console.error(JSON.stringify({ event: "comment_calls_not_counted", ...logSafeError(error) }));
    });
    return client.postComments(args);
  };

  /** Read the thread as it is now and file what is new in it. Gives the conversation a message goes to. */
  async function readLive(
    thread: SocialThreadRow,
    account: LiveAccount,
  ): Promise<HeldConversation | null> {
    const account_id = account.row.service_account_id;
    if (thread.kind === "message") {
      const read = await client.conversationMessages({
        account_id,
        conversation_id: thread.service_id,
      });
      await fileRead(
        account.row,
        read.messages
          .slice(0, 20)
          .map((m) => messageItem(m, { id: thread.service_id, participant_id: thread.person_id })),
        now(),
      );
      return read.conversation;
    }
    const post = {
      platform_post_id: thread.platform_post_id ?? "",
      words: thread.post_words,
      url: thread.post_url,
    };
    let cursor: string | null = null;
    for (let page = 0; page < LIVE_PAGES; page += 1) {
      const read: Awaited<ReturnType<PostingServiceClient["postComments"]>> = await readComments({
        account_id,
        platform_post_id: post.platform_post_id,
        parent_comment_id: thread.service_id,
        cursor,
      });
      await fileRead(
        account.row,
        read.comments.flatMap((c) => commentItems(c, post, thread.service_id, thread.service_id)),
        now(),
      );
      cursor = read.next_cursor;
      if (cursor === null) break;
    }
    return null;
  }

  async function answer(
    op: string,
    params: Record<string, unknown>,
    ctx: ExecutionContext,
  ): Promise<{ social_message_id: string }> {
    const before = await load(params, ctx);
    if (!before) throw new InboxError(THREAD_GONE);
    const { reply, thread } = before;
    const platform = thread.platform as SocialPlatform;
    const ids = { reply_id: reply.id, thread_id: thread.id };
    const wait = async (
      sentence: string,
      after_ms: number | null,
      held: HeldFor = "remaining",
    ): Promise<never> => {
      await noteReply(reply, sentence);
      log(ctx, op, "waits", ids);
      throw new InboxError(sentence, { for: held, after_ms: after_ms ?? HOLD_MS });
    };
    const end = async (from: "approved" | "sending", sentence: string): Promise<never> => {
      await endReply(reply, from, sentence);
      log(ctx, op, "not_sent", ids);
      throw new InboxError(sentence);
    };
    if (reply.status === "sending") throw new InboxError(MAYBE_ANSWERED);
    if (!before.account) return end("approved", notConnected(platform));

    // 1. As it is now. When it can't be read, nothing was sent and nothing is.
    let conversation: HeldConversation | null;
    try {
      conversation = await readLive(thread, before.account);
    } catch (error) {
      const why = await refusal(error, thread, now(), "reading");
      if (why !== null && "ends" in why) return end("approved", why.ends);
      return why === null ? wait(ANSWER_BUSY, null) : wait(why.waits, why.after_ms);
    }
    const at = await load(params, ctx);
    if (!at) throw new InboxError(THREAD_GONE);
    const late = outdated(at, params, now());
    if (late !== null) return end("approved", late);
    if (await ctx.halted?.()) return wait(ANSWER_STOPPED, null, "stop");

    // 2. The claim. Lose it and somebody else sent it, withdrew it or answered by hand.
    const [claimed] = await db
      .update(supportReplies)
      .set({ status: "sending", claimed_at: now().toISOString(), outcome_note: null })
      .where(
        and(
          eq(supportReplies.id, reply.id),
          eq(supportReplies.status, "approved"),
          eq(supportReplies.sent_text_sha256, String(params["text_sha256"])),
        ),
      )
      .returning();
    if (!claimed) {
      const [cur] = await db.select().from(supportReplies).where(eq(supportReplies.id, reply.id));
      throw new InboxError(
        cur?.outcome_note ?? (cur?.status === "approved" ? TEXT_CHANGED : ALREADY_CLOSED),
      );
    }
    const text = claimed.sent_text ?? "";
    if (sha256(text) !== claimed.sent_text_sha256) return end("sending", TEXT_CHANGED);

    // 3. One call.
    const to = at.lines.find((m) => m.id === params["last_in_message_id"]) as SocialMessageRow;
    const sent = async (service_id: string): Promise<{ social_message_id: string }> => {
      const id = await db.transaction(async (tx) => {
        await lockSupportWrites(tx, thread.account_id);
        // Erased while it was on its way: nothing is written about it any more.
        const [still] = await tx
          .select()
          .from(socialThreads)
          .where(eq(socialThreads.id, thread.id));
        const [sender] = await tx
          .select({ id: supportReplies.id })
          .from(supportReplies)
          .where(eq(supportReplies.id, claimed.id));
        if (!still || !sender) {
          // Nor may a later reading bring the answer back: it can name the person.
          await tx.insert(socialErasures).values({
            account_id: thread.account_id,
            kind: "item",
            hash: socialErasureHash("item", platform, service_id) as string,
            erased_at: now().toISOString(),
            done_at: now().toISOString(),
          });
          return null;
        }
        const kept = await keepOurSend(tx, {
          thread: still,
          reply_id: claimed.id,
          service_id,
          parent_service_id: thread.kind === "comment" ? to.service_id : null,
          words: text,
          sent_at: now().toISOString(),
          now: now(),
        });
        await tx.insert(decisionLog).values({
          profile_id: claimed.profile_id,
          actor: "system",
          kind: "reply_send",
          ref_id: claimed.id,
          payload_hash: sha256(
            JSON.stringify({
              kind: "reply_send",
              reply_id: claimed.id,
              ticket_id: claimed.ticket_id,
              result: "sent",
              sent_text_sha256: claimed.sent_text_sha256,
            }),
          ),
        });
        return kept;
      });
      log(ctx, op, "sent", ids);
      if (id === null) throw new InboxError(THREAD_GONE);
      return { social_message_id: id };
    };
    const key = `scalex-answer-${claimed.id}`;
    const account_id = before.account.row.service_account_id;
    try {
      if (op === "send_message") {
        if (!conversation) throw new InboxError(THREAD_GONE);
        const done = await client.messageSend({ conversation, text, key });
        if (done.message_id !== null) return await sent(done.message_id);
      } else {
        const done = await client.commentReply({
          account_id,
          comment_id: to.service_id,
          text,
          key,
        });
        return await sent(done.id);
      }
    } catch (error) {
      if (error instanceof InboxError) throw error;
      if (!(error instanceof PostingServiceError)) {
        // Sent and not written down: what follows finds it, and never sends it again.
        console.error(
          JSON.stringify({
            event: "social_answer_not_kept",
            account_id: ctx.account_id,
            ...ids,
            ...logSafeError(error),
          }),
        );
      }
      const why = await refusal(error, thread, now(), "sending");
      if (why !== null && "ends" in why) return end("sending", why.ends);
      if (why !== null) {
        // Surely not sent: it may be tried again, so it goes back to approved.
        await db
          .update(supportReplies)
          .set({ status: "approved", claimed_at: null })
          .where(and(eq(supportReplies.id, claimed.id), eq(supportReplies.status, "sending")));
        return wait(why.waits, why.after_ms);
      }
    }

    // 4. Nobody can say. Look for it; what is found is filed as ours, which settles the reply.
    for (const pause of LOOK_AGAIN_MS) {
      await sleep(pause);
      try {
        await readLive(thread, before.account);
      } catch {
        // Looked for again, and by the hourly check after that.
      }
      const [cur] = await db
        .select({ status: supportReplies.status, provider_id: supportReplies.provider_id })
        .from(supportReplies)
        .where(eq(supportReplies.id, claimed.id));
      if (cur?.status === "sent" && cur.provider_id !== null) {
        const [row] = await db
          .select({ id: socialMessages.id })
          .from(socialMessages)
          .where(
            and(
              eq(socialMessages.thread_id, thread.id),
              eq(socialMessages.service_id, cur.provider_id),
            ),
          );
        if (row) {
          log(ctx, op, "found_sent", ids);
          return { social_message_id: row.id };
        }
      }
    }
    await noteReply(claimed, MAYBE_ANSWERED);
    log(ctx, op, "unknown", ids);
    throw new InboxError(MAYBE_ANSWERED);
  }

  interface Hidden {
    message: SocialMessageRow;
    thread: SocialThreadRow;
    account: LiveAccount | null;
  }
  async function loadComment(
    params: { thread_id?: unknown; social_message_id?: unknown },
    ctx: Pick<ExecutionContext, "profile_id">,
  ): Promise<Hidden | null> {
    const thread = await threadOf(ctx.profile_id, idOf(params.thread_id));
    if (!thread || thread.kind !== "comment") return null;
    const [message] = await db
      .select()
      .from(socialMessages)
      .where(
        and(
          eq(socialMessages.id, idOf(params.social_message_id)),
          eq(socialMessages.thread_id, thread.id),
        ),
      );
    return message ? { message, thread, account: await accountOfThread(thread) } : null;
  }

  /** Hiding may be done twice without harm, so it is only done or not done. */
  async function setHidden(at: Hidden, hidden: boolean): Promise<void> {
    const platform = at.thread.platform as SocialPlatform;
    if (!at.account) throw new InboxError(notConnected(platform));
    try {
      await client.commentHide({
        account_id: at.account.row.service_account_id,
        comment_id: at.message.service_id,
        hidden,
      });
    } catch (error) {
      if (error instanceof PostingServiceError) {
        if (platform === "tiktok" && !hidden && !error.unanswered && error.kind !== "team") {
          throw new InboxError(TIKTOK_KEEPS_HIDDEN);
        }
        if (error.kind === "reconnect") throw new InboxError(await signedOut(at.thread));
        if (error.kind === "no_access") throw new InboxError(moreAccess(platform));
        if (error.kind === "team") await tellTeam(at.thread.account_id, error, now());
        if (error.kind === "not_found") throw new InboxError(THREAD_GONE);
      }
      throw new InboxError(HIDE_NOT_DONE);
    }
    await db
      .update(socialMessages)
      .set({ hidden_at: hidden ? now().toISOString() : null })
      .where(eq(socialMessages.id, at.message.id));
  }

  /** An answer as the platform shows it now; null when the list doesn't have it. */
  async function liveComment(
    thread: SocialThreadRow,
    account: LiveAccount,
    service_id: string,
  ): Promise<{ words: string | null } | null> {
    const account_id = account.row.service_account_id;
    let cursor: string | null = null;
    for (let page = 0; page < LIVE_PAGES; page += 1) {
      const read: Awaited<ReturnType<PostingServiceClient["postComments"]>> = await readComments({
        account_id,
        platform_post_id: thread.platform_post_id ?? "",
        // The top comment stands in the post's own list, an answer in the top comment's.
        parent_comment_id: service_id === thread.service_id ? null : thread.service_id,
        cursor,
      });
      const all = read.comments.flatMap((c) => [c, ...c.replies]);
      const found = all.find((c) => c.id === service_id);
      if (found) return { words: found.words };
      cursor = read.next_cursor;
      if (cursor === null) break;
    }
    return null;
  }

  return {
    id: "service_inbox",
    external: true,
    /** The owner's yes to answering was given with the platform's own sign-in. */
    consentFrom(_op, params) {
      const p = params["platform"];
      return p === "instagram" || p === "facebook" || p === "tiktok"
        ? SERVICE_PROVIDER[p]
        : "service_inbox";
    },

    async preflight(op, params, ctx) {
      const refuse = (message: string) => ({ code: "refused" as const, message });
      if (op === "hide_comment") {
        const at = await loadComment(params, ctx);
        if (!at || at.message.deleted_at !== null) return refuse(THREAD_GONE);
        const platform = at.thread.platform as SocialPlatform;
        if (platform !== params["platform"]) return refuse(THREAD_GONE);
        if (!at.account) return refuse(notConnected(platform));
        return storedAreas(at.account.row.areas).comments === "granted"
          ? null
          : refuse(moreAccess(platform));
      }
      const at = await load(params, ctx);
      if (!at || at.thread.platform !== params["platform"]) return refuse(THREAD_GONE);
      if ((op === "send_message") !== (at.thread.kind === "message")) return refuse(THREAD_GONE);
      if (at.reply.status === "sending") return refuse(MAYBE_ANSWERED);
      if (at.reply.status !== "approved") return refuse(at.reply.outcome_note ?? ALREADY_CLOSED);
      if (
        at.reply.sent_text_sha256 !== params["text_sha256"] ||
        sha256(at.reply.sent_text ?? "") !== params["text_sha256"]
      ) {
        return refuse(TEXT_CHANGED);
      }
      const problem = threadProblem(stateOf(at.thread, at.lines), at.area, now());
      return problem === null ? null : refuse(problem);
    },

    async staleApproval(
      op,
      params,
      ctx,
      approval: ApprovalView & { now: Date },
    ): Promise<string | null> {
      if (op === "hide_comment") {
        const at = await loadComment(params, ctx);
        if (!at || at.message.deleted_at !== null) return THREAD_GONE;
        const yes = ms(approval.decided_at);
        return approval.now.getTime() - yes > DAY_MS ? HIDE_NOT_DONE : null;
      }
      const at = await load(params, ctx);
      if (!at) return THREAD_GONE;
      if (at.reply.status === "sending") return null;
      return outdated(at, params, approval.now);
    },

    async lapsed(op, params, _ctx, sentence) {
      if (op !== "hide_comment")
        await endReply({ id: idOf(params["reply_id"]) }, "approved", sentence);
    },

    async captureUndo(op, params, ctx) {
      if (op === "reply_to_comment") {
        return { reply_id: params["reply_id"], thread_id: params["thread_id"] };
      }
      if (op !== "hide_comment") return null;
      const at = await loadComment(params, ctx);
      return at === null
        ? null
        : {
            thread_id: at.thread.id,
            social_message_id: at.message.id,
            hidden: at.message.hidden_at !== null,
          };
    },

    async execute(op, params, ctx) {
      if (op === "hide_comment") {
        const at = await loadComment(params, ctx);
        if (!at) throw new InboxError(THREAD_GONE);
        await setHidden(at, params["hidden"] === true);
        log(ctx, op, "done", { thread_id: at.thread.id, social_message_id: at.message.id });
        return { social_message_id: at.message.id, hidden: params["hidden"] === true };
      }
      if (op !== "reply_to_comment" && op !== "send_message") {
        throw new InboxError(ALREADY_CLOSED);
      }
      return answer(op, params, ctx);
    },

    async undo(op, undoPayload, ctx) {
      const kept = (undoPayload ?? {}) as Record<string, unknown>;
      if (op === "hide_comment") {
        const at = await loadComment(kept, ctx);
        if (!at) throw new InboxError(THREAD_GONE);
        if (!at.account) throw new InboxError(notConnected(at.thread.platform as SocialPlatform));
        const did = (ctx.result as { hidden?: unknown } | null | undefined)?.hidden === true;
        // Somebody decided otherwise since. The stored state follows the events; the
        // platform's list may be ten minutes old, so it would contradict a hide just done.
        if ((at.message.hidden_at !== null) !== did) throw new InboxError(ALREADY_CHANGED);
        const before = kept["hidden"] === true;
        await setHidden(at, before);
        return { social_message_id: at.message.id, hidden: before };
      }
      if (op !== "reply_to_comment") throw new InboxError(REMOVE_IN_APP);
      const at = await loadComment(
        {
          thread_id: kept["thread_id"],
          social_message_id: (ctx.result as { social_message_id?: unknown } | null | undefined)
            ?.social_message_id,
        },
        ctx,
      );
      // Without the id of what it put up, it can't be sure it takes down the right thing.
      if (!at || !at.message.by_scalex || at.message.direction !== "out") {
        throw new InboxError(REMOVE_IN_APP);
      }
      if (!at.account) throw new InboxError(notConnected(at.thread.platform as SocialPlatform));
      try {
        const live = await liveComment(at.thread, at.account, at.message.service_id);
        if (
          live !== null &&
          (live.words ?? "").replace(/\s+/g, " ").trim() !==
            at.message.words.replace(/\s+/g, " ").trim()
        ) {
          throw new InboxError(ALREADY_CHANGED);
        }
        await client.commentRemoveOwn({
          account_id: at.account.row.service_account_id,
          comment_id: at.message.service_id,
        });
      } catch (error) {
        if (error instanceof InboxError) throw error;
        throw new InboxError(REMOVE_IN_APP);
      }
      await db
        .update(socialMessages)
        .set({ words: "", deleted_at: now().toISOString() })
        .where(eq(socialMessages.id, at.message.id));
      return { social_message_id: at.message.id, removed: true };
    },
  };
}

export const serviceInboxExecutor: ExecutionProvider = createServiceInboxProvider();
