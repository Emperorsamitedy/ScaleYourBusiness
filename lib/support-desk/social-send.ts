// From the owner's yes to the end of an answer — TASKS-TEDI 190.
//
// An answer to a comment or a message goes through the engine, like every
// other thing ScaleX does outside: a proposal that holds row ids and the hash
// of the exact words, approved by the person who pressed, run by
// lib/execution/providers/service-inbox. support_replies keeps the words.
//
// ./replies.sendApprovedReply calls this for a comment or a message and stays
// the one way a reply leaves ScaleX (the source scan in replies.test.ts).

import { and, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  businessProfiles,
  executions,
  proposals,
  socialMessages,
  socialThreads,
  supportReplies,
  supportTickets,
} from "../../db/schema";
import type { ScenarioBlock } from "../diagnosis/recommendations";
import type { DispatchPlan } from "../execution/due";
import {
  ExecutionRefused,
  executeProposal,
  lapseApproval,
  undoExecution,
} from "../execution/engine";
import { holdOn } from "../execution/outlook";
import type { ExecutionProvider } from "../execution/providers/fixture";
import { executionProvider } from "../execution/providers/index";
import { InboxError } from "../execution/providers/service-inbox";
import { ANSWER_CAPABILITY } from "../ladder/answer-holds";
import type { ProposalRow } from "../proposals/service";
import {
  ProposalError,
  approveProposal,
  createProposal,
  recordExecution,
} from "../proposals/service";
import type { SocialPlatform } from "../support/social";
import {
  ALREADY_CLOSED,
  ANSWER_BUSY,
  ANSWER_HELD,
  ANSWER_STOPPED,
  COMMENT_ANSWER_DAYS,
  CUT_OFF,
  HIDE_NOT_DONE,
  MAYBE_ANSWERED,
  NOT_THERE,
  PLATFORM_NAME,
  REPLIES_MODULE,
  SENDING_OFF,
  SOCIAL_HIDE_KIND,
  SOCIAL_REPLY_KIND,
  THREAD_GONE,
  WROTE_AGAIN,
  answerUntil,
  commentTooOld,
  hiddenSeenBy,
  waitsOnly,
  windowOver,
} from "./social-rules";
import { lastIn } from "./social-thread";
import { readThread } from "./social-view";

type ReplyRow = typeof supportReplies.$inferSelect;
const DAY_MS = 86_400_000;
/** A run that died between its claim and its end. The longest real one is under two minutes. */
const CUT_OFF_MS = 10 * 60_000;

export interface AnswerEnd {
  status: ReplyRow["status"];
  note: string | null;
}

/** Tests hand in a fake service behind the executor; the app never does. */
export interface SendSeams {
  provider?: ExecutionProvider;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

/* ── the plan ──────────────────────────────────────────────────────── */

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** What an approved answer, or hiding, runs: read from the approved row, never from a caller. */
export function socialReplyPlanFor(
  proposal: Pick<ProposalRow, "module" | "action">,
): DispatchPlan | null {
  if (proposal.module !== REPLIES_MODULE) return null;
  const action = proposal.action as { kind?: unknown; detail?: Record<string, unknown> } | null;
  const d = action?.detail;
  if (!d) return null;
  if (action?.kind === SOCIAL_HIDE_KIND) {
    return {
      provider: "service_inbox",
      op: "hide_comment",
      params: {
        thread_id: d["thread_id"],
        social_message_id: d["social_message_id"],
        platform: d["platform"],
        hidden: d["hidden"] === true,
      },
    };
  }
  if (action?.kind !== SOCIAL_REPLY_KIND) return null;
  return {
    provider: "service_inbox",
    op: d["about"] === "message" ? "send_message" : "reply_to_comment",
    params: {
      reply_id: d["reply_id"],
      thread_id: d["thread_id"],
      platform: d["platform"],
      text_sha256: d["text_sha256"],
      last_in_message_id: d["last_in_message_id"],
    },
  };
}

function scenario(base: string, condition: string): ScenarioBlock {
  const none = (c: "base" | "downside" | "upside", statement: string) => ({
    case: c,
    statement,
    profit_delta_monthly: null,
    formula: null,
  });
  return {
    assumptions: [{ statement: condition, value: null, source_field: null, sensitivity: "low" }],
    base_case: none("base", base),
    downside_case: none("downside", "Nobody reads it; nothing changes."),
    upside_case: none("upside", "Somebody who asks gets an answer and buys."),
    breakeven_condition: "not computed: an answer costs nothing to send",
  } as ScenarioBlock;
}

/* ── the send ──────────────────────────────────────────────────────── */

const ENDED_BY_GUARD: readonly string[] = [
  "shadow",
  "watching",
  "no_mode_decision",
  "ladder_blocked",
  "limits",
];

/** What the engine's refusal is to somebody reading their own answer. */
function guardWords(error: ExecutionRefused): string {
  if (error.code === "halted") return ANSWER_STOPPED;
  if (error.code === "real_writes_off") return SENDING_OFF;
  if (ENDED_BY_GUARD.includes(error.code)) return ANSWER_HELD;
  return ANSWER_BUSY;
}

/** An approved answer that can't go any more. Nothing was sent. */
async function endApproved(replyId: string, sentence: string): Promise<void> {
  await db
    .update(supportReplies)
    .set({ status: "failed", outcome_note: sentence })
    .where(and(eq(supportReplies.id, replyId), eq(supportReplies.status, "approved")));
}

async function proposalOf(id: string | null): Promise<ProposalRow | null> {
  if (id === null) return null;
  const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
  return row ?? null;
}

/** The proposal behind an approved reply, made and approved on the yes already recorded on it. */
async function proposalFor(reply: ReplyRow, now: Date): Promise<ProposalRow | null> {
  const had = await proposalOf(reply.proposal_id);
  if (had) return had;
  const [found] = await db
    .select({ thread: socialThreads })
    .from(supportTickets)
    .innerJoin(socialThreads, eq(socialThreads.id, supportTickets.social_thread_id))
    .where(eq(supportTickets.id, reply.ticket_id));
  const view = found ? await readThread(reply.profile_id, found.thread.id, now) : null;
  if (!view || lastIn(view.lines) === null || reply.approved_by === null) return null;
  // The line the yes was given to, never the newest one: cut off in between, they
  // may have written something else since, and then the run finds that and stops.
  const seen = reply.seen_message_id;
  if (seen === null) {
    await endApproved(reply.id, WROTE_AGAIN);
    return null;
  }
  const { thread } = view;
  const comment = thread.kind === "comment";
  const platform = thread.platform as SocialPlatform;
  const until = answerUntil(view.state.kind, platform, thread.last_in_at);
  if (until !== null && until.getTime() <= now.getTime()) {
    // The platform's time ran out between the yes and here: a proposal would be born expired.
    await endApproved(reply.id, windowOver(platform));
    return null;
  }
  return db.transaction(async (tx) => {
    // One proposal an answer: a second press finds the first one's.
    const [mine] = await tx
      .select()
      .from(supportReplies)
      .where(eq(supportReplies.id, reply.id))
      .for("update");
    if (!mine || mine.status !== "approved") return null;
    if (mine.proposal_id !== null) return proposalOf(mine.proposal_id);
    const created = await createProposal(
      {
        profile_id: reply.profile_id,
        module: REPLIES_MODULE,
        originating_finding: `social:${thread.kind}:${thread.id}`,
        action: {
          kind: SOCIAL_REPLY_KIND,
          summary: comment
            ? `Answer a comment on ${PLATFORM_NAME[platform]}`
            : `Answer a message on ${PLATFORM_NAME[platform]}`,
          detail: {
            reply_id: reply.id,
            thread_id: thread.id,
            platform,
            about: thread.kind,
            text_sha256: reply.sent_text_sha256,
            last_in_message_id: seen,
            execute_on_approval: true,
          },
        },
        scenario: scenario(
          comment
            ? "The person and everyone under the post see that you answered."
            : "The person gets your answer.",
          "the answer goes out exactly as you approved it",
        ),
        reversibility: comment
          ? { level: "easy", if_you_change_your_mind: "Undo removes your answer and nothing else." }
          : { level: "hard", if_you_change_your_mind: "A sent message can't be taken back." },
        expires_at: (until ?? new Date(now.getTime() + COMMENT_ANSWER_DAYS * DAY_MS)).toISOString(),
      },
      tx,
    );
    await tx
      .update(supportReplies)
      .set({ proposal_id: created.id })
      .where(eq(supportReplies.id, reply.id));
    return created;
  });
}

async function replyNow(replyId: string): Promise<ReplyRow | null> {
  const [row] = await db.select().from(supportReplies).where(eq(supportReplies.id, replyId));
  return row ?? null;
}

/**
 * Carry an approved reply to its end, or to where it waits. Called by
 * ./replies.sendApprovedReply only, after it checked whose reply this is.
 */
export async function sendSocialReply(reply: ReplyRow, seams: SendSeams = {}): Promise<AnswerEnd> {
  const now = seams.now ?? (() => new Date());
  let proposal = await proposalFor(reply, now());
  if (proposal?.status === "pending") {
    // The same person, the same yes: approveReply recorded it on these exact words.
    try {
      await approveProposal({
        proposalId: proposal.id,
        userId: reply.approved_by as string,
        profileId: reply.profile_id,
        executeNotBefore: now().toISOString(),
      });
    } catch (error) {
      // Another press approved it a moment ago, or its time ran out: the row says which.
      if (!(error instanceof ProposalError)) throw error;
    }
    proposal = await proposalOf(proposal.id);
    if (proposal?.status === "pending") {
      // Cut off between the proposal and its approval, and picked up too late.
      const d = (proposal.action as { detail?: Record<string, unknown> } | null)?.detail ?? {};
      await endApproved(
        reply.id,
        d["about"] === "message" ? windowOver(d["platform"] as SocialPlatform) : commentTooOld(),
      );
      proposal = null;
    }
  }
  const plan = proposal ? socialReplyPlanFor(proposal) : null;
  if (!proposal || !plan) {
    await endApproved(reply.id, THREAD_GONE);
  } else {
    try {
      await executeProposal({
        proposalId: proposal.id,
        provider: seams.provider ?? executionProvider(plan.provider),
        op: plan.op,
        params: plan.params,
        ...(seams.sleep ? { sleep: seams.sleep } : {}),
        ...(seams.now ? { now: seams.now } : {}),
      });
    } catch (error) {
      if (!(error instanceof ExecutionRefused)) throw error;
      const cur = await replyNow(reply.id);
      if (cur?.status === "approved") {
        if (ENDED_BY_GUARD.includes(error.code)) {
          // Held like a post: it would only be practised, and an answer that waits a month is no answer.
          await endApproved(reply.id, ANSWER_HELD);
        } else {
          // The executor's own refusals are already said in our words.
          const words = error.code === "preflight_refused" ? error.message : guardWords(error);
          await db
            .update(supportReplies)
            .set({ outcome_note: words })
            .where(and(eq(supportReplies.id, reply.id), eq(supportReplies.status, "approved")));
        }
      }
    }
  }
  await settleSocialReply(reply.id, now());
  const end = await replyNow(reply.id);
  // Erased meanwhile: nothing of it is left to say more about.
  return end
    ? { status: end.status, note: end.outcome_note }
    : { status: "failed", note: THREAD_GONE };
}

/* ── closing both sides ────────────────────────────────────────────── */

/**
 * The reply and its proposal end together, whichever of them learnt the end
 * first. Safe to call any number of times.
 */
export async function settleSocialReply(replyId: string, at: Date = new Date()): Promise<void> {
  const reply = await replyNow(replyId);
  if (!reply || reply.proposal_id === null) return;
  const proposal = await proposalOf(reply.proposal_id);
  if (!proposal) return;
  const ended = proposal.status !== "approved" && proposal.status !== "pending";
  if (reply.status === "approved") {
    // Its time ran out, or it was turned down in the queue.
    if (ended && proposal.status !== "executed") {
      const said = (proposal.execution_result as { sentence?: unknown } | null)?.sentence;
      await db
        .update(supportReplies)
        .set({ status: "failed", outcome_note: text(said) ?? reply.outcome_note ?? ALREADY_CLOSED })
        .where(and(eq(supportReplies.id, reply.id), eq(supportReplies.status, "approved")));
    }
    return;
  }
  if (proposal.status !== "approved") return;
  if (reply.status === "sent") {
    await sentAfterAll(reply, proposal, at);
    return;
  }
  // A reply still "sending" keeps its approval: nothing sends it again (the
  // runner takes only held runs), and it may yet turn out to have gone.
  if (reply.status === "failed") {
    await lapseApproval(proposal, reply.outcome_note ?? ALREADY_CLOSED, reply.account_id, at);
  }
}

/** It went, and only an event or a later look said so: the run ends as done, so it can be undone. */
async function sentAfterAll(reply: ReplyRow, proposal: ProposalRow, at: Date): Promise<void> {
  const [line] =
    reply.provider_id === null
      ? []
      : await db
          .select({ id: socialMessages.id })
          .from(socialMessages)
          .innerJoin(supportTickets, eq(supportTickets.social_thread_id, socialMessages.thread_id))
          .where(
            and(
              eq(supportTickets.id, reply.ticket_id),
              eq(socialMessages.service_id, reply.provider_id),
            ),
          )
          .limit(1);
  const result = { social_message_id: line?.id ?? null };
  await db.transaction(async (tx) => {
    const [run] = await tx
      .update(executions)
      .set({
        status: "succeeded",
        result: sql`${JSON.stringify(result)}::jsonb`,
        error: null,
        held_for: null,
        held_until: null,
        finished_at: at.toISOString(),
      })
      .where(and(eq(executions.proposal_id, proposal.id), eq(executions.status, "failed")))
      .returning({ id: executions.id });
    // A run still going writes its own end.
    if (run) await recordExecution({ proposalId: proposal.id, result }, tx);
  });
}

/**
 * The hourly check's: what a cut-off run, an answer given in the app or an
 * erasure left open. Nothing here sends.
 */
export async function settleOpenAnswers(
  args: { profileId?: string; now?: Date } = {},
): Promise<number> {
  const now = args.now ?? new Date();
  const open = await db
    .select()
    .from(proposals)
    .where(
      and(
        eq(proposals.module, REPLIES_MODULE),
        inArray(proposals.status, ["pending", "approved"]),
        ...(args.profileId ? [eq(proposals.profile_id, args.profileId)] : []),
      ),
    )
    .limit(500);
  let settled = 0;
  for (const p of open) {
    const detail = (p.action as { detail?: Record<string, unknown> } | null)?.detail ?? {};
    const [profile] = await db
      .select({ account_id: businessProfiles.account_id })
      .from(businessProfiles)
      .where(eq(businessProfiles.id, p.profile_id));
    const accountId = profile?.account_id ?? p.profile_id;
    const replyId = text(detail["reply_id"]);
    const reply = replyId === null ? null : await replyNow(replyId);
    // A run that died: it ends here. Before its claim nothing was sent, so it waits to be tried again.
    await db
      .update(executions)
      .set({
        status: "failed",
        error: reply?.status === "approved" ? ANSWER_BUSY : MAYBE_ANSWERED,
        held_for: reply?.status === "approved" ? "remaining" : null,
        finished_at: now.toISOString(),
      })
      .where(
        and(
          eq(executions.proposal_id, p.id),
          eq(executions.status, "running"),
          isNotNull(executions.started_at),
          lte(executions.started_at, new Date(now.getTime() - CUT_OFF_MS).toISOString()),
        ),
      );
    if (replyId !== null && reply === null) {
      // Erased: nothing is sent, and what is left names nobody.
      if (p.status === "approved") {
        await lapseApproval(p, THREAD_GONE, accountId, now);
        settled += 1;
      }
      continue;
    }
    if (reply === null) {
      // Hiding is done at once or not at all.
      const old = Date.parse(p.decided_at ?? p.created_at) < now.getTime() - CUT_OFF_MS;
      if (p.status === "approved" && old) {
        await lapseApproval(p, HIDE_NOT_DONE, accountId, now);
        settled += 1;
      }
      continue;
    }
    if (reply.status === "approved" && p.status === "approved") {
      // Held since the yes (a plan, a station): it would only be practised, so it ends now.
      const hold = await holdOn({
        profileId: p.profile_id,
        accountId,
        capability: ANSWER_CAPABILITY,
        at: now,
      });
      if (hold !== null && !waitsOnly(hold)) {
        await endApproved(reply.id, ANSWER_HELD);
        await settleSocialReply(reply.id, now);
        settled += 1;
        continue;
      }
    }
    const cut =
      reply.status === "sending" &&
      reply.claimed_at !== null &&
      Date.parse(reply.claimed_at) < now.getTime() - CUT_OFF_MS;
    if (reply.status === "sending" && !cut) continue;
    if (cut && reply.outcome_note === null) {
      await db
        .update(supportReplies)
        .set({ outcome_note: MAYBE_ANSWERED })
        .where(and(eq(supportReplies.id, reply.id), eq(supportReplies.status, "sending")));
    }
    await settleSocialReply(reply.id, now);
    if (reply.status !== "approved" && reply.status !== "sending") settled += 1;
  }
  return settled + (await endCutOffAnswers(now, args.profileId));
}

/**
 * Approved, and cut off before its proposal was made. Nothing was sent, no run
 * will ever take it, and the yes grows old: it ends, and can be written again.
 */
async function endCutOffAnswers(now: Date, profileId: string | undefined): Promise<number> {
  const ended = await db
    .update(supportReplies)
    .set({ status: "failed", outcome_note: CUT_OFF })
    .where(
      and(
        eq(supportReplies.status, "approved"),
        isNull(supportReplies.proposal_id),
        lte(supportReplies.approved_at, new Date(now.getTime() - CUT_OFF_MS).toISOString()),
        sql`${supportReplies.ticket_id} IN (SELECT id FROM ${supportTickets} WHERE channel = 'social')`,
        ...(profileId ? [eq(supportReplies.profile_id, profileId)] : []),
      ),
    )
    .returning({ id: supportReplies.id });
  return ended.length;
}

/** "It isn't there": the owner looked, so it counts as not sent and can be written again. */
export async function answerNotThere(
  profileId: string,
  replyId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const [row] = await db
    .update(supportReplies)
    .set({ status: "failed", outcome_note: NOT_THERE })
    .where(
      and(
        eq(supportReplies.id, replyId),
        eq(supportReplies.profile_id, profileId),
        eq(supportReplies.status, "sending"),
        // Not while it is still on its way.
        lte(supportReplies.claimed_at, new Date(now.getTime() - 60_000).toISOString()),
        sql`${supportReplies.ticket_id} IN (SELECT id FROM ${supportTickets} WHERE channel = 'social')`,
      ),
    )
    .returning({ id: supportReplies.id });
  if (row) await settleSocialReply(row.id, now);
  return row !== undefined;
}

/** Whether this business's answer is being sent, or may have been: nobody can say yet. */
export async function stillOnItsWay(profileId: string, replyId: string): Promise<boolean> {
  const reply = await replyNow(replyId);
  return reply !== null && reply.profile_id === profileId && reply.status === "sending";
}

/* ── hiding ────────────────────────────────────────────────────────── */

export interface HideEnd {
  done: boolean;
  note: string | null;
}

/** The run that hid this comment last and can still be undone. */
async function hiddenBy(profileId: string, messageId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: executions.id })
    .from(executions)
    .innerJoin(proposals, eq(proposals.id, executions.proposal_id))
    .where(
      and(
        eq(proposals.profile_id, profileId),
        eq(proposals.module, REPLIES_MODULE),
        eq(executions.status, "succeeded"),
        eq(executions.op, "hide_comment"),
        sql`${proposals.action}->'detail'->>'social_message_id' = ${messageId}`,
        sql`${proposals.action}->'detail'->>'hidden' = 'true'`,
      ),
    )
    .orderBy(sql`${executions.started_at} DESC`)
    .limit(1);
  return row?.id ?? null;
}

/**
 * Hide one comment, or show it again, on the press that confirmed it. Showing
 * again is the undo of the hiding where ScaleX did it; a comment hidden in the
 * app is shown on a yes of its own.
 */
export async function setCommentHidden(
  args: {
    profileId: string;
    messageId: string;
    userId: string;
    hidden: boolean;
  } & SendSeams,
): Promise<HideEnd> {
  const now = args.now ?? (() => new Date());
  const [found] = await db
    .select({ message: socialMessages, thread: socialThreads })
    .from(socialMessages)
    .innerJoin(socialThreads, eq(socialThreads.id, socialMessages.thread_id))
    .where(
      and(eq(socialMessages.id, args.messageId), eq(socialThreads.profile_id, args.profileId)),
    );
  if (!found || found.thread.kind !== "comment" || found.message.deleted_at !== null) {
    return { done: false, note: THREAD_GONE };
  }
  // Only what somebody else wrote: one's own answer is taken down, not hidden.
  if (found.message.direction !== "in") return { done: false, note: HIDE_NOT_DONE };
  if ((found.message.hidden_at !== null) === args.hidden) return { done: true, note: null };
  const view = await readThread(args.profileId, found.thread.id, now());
  // Hiding is done at once or not at all, so a hold never leaves it waiting.
  if (view?.hold) return { done: false, note: HIDE_NOT_DONE };
  const provider = args.provider ?? executionProvider("service_inbox");
  const platform = found.thread.platform as SocialPlatform;
  try {
    const run = args.hidden ? null : await hiddenBy(args.profileId, args.messageId);
    if (run !== null) {
      await undoExecution({
        executionId: run,
        provider,
        userId: args.userId,
        expectedProfileId: args.profileId,
      });
      return { done: true, note: null };
    }
    const proposal = await createProposal({
      profile_id: args.profileId,
      module: REPLIES_MODULE,
      originating_finding: `social:comment:${found.thread.id}`,
      action: {
        kind: SOCIAL_HIDE_KIND,
        summary: args.hidden
          ? `Hide a comment on ${PLATFORM_NAME[platform]}`
          : `Show a comment on ${PLATFORM_NAME[platform]} again`,
        detail: {
          thread_id: found.thread.id,
          social_message_id: found.message.id,
          platform,
          hidden: args.hidden,
          execute_on_approval: true,
        },
      },
      scenario: scenario(
        // The same sentence the screen showed before the press.
        args.hidden ? hiddenSeenBy(platform) : "Everyone under the post sees it again.",
        "nothing else about the comment changes",
      ),
      reversibility: {
        level: "easy",
        if_you_change_your_mind: "Undo puts it back as it was.",
      },
      expires_at: new Date(now().getTime() + DAY_MS).toISOString(),
    });
    const approved = await approveProposal({
      proposalId: proposal.id,
      userId: args.userId,
      profileId: args.profileId,
      executeNotBefore: now().toISOString(),
    });
    const plan = socialReplyPlanFor(proposal) as DispatchPlan;
    let note: string = HIDE_NOT_DONE;
    try {
      const done = await executeProposal({
        proposalId: proposal.id,
        provider,
        op: plan.op,
        params: plan.params,
        ...(args.sleep ? { sleep: args.sleep } : {}),
        ...(args.now ? { now: args.now } : {}),
      });
      if (done.status === "succeeded") return { done: true, note: null };
      note = done.error ?? HIDE_NOT_DONE;
    } catch (error) {
      if (!(error instanceof ExecutionRefused)) throw error;
      note = error.code === "preflight_refused" ? error.message : HIDE_NOT_DONE;
    }
    // It isn't queued: a hiding nobody waits for any more would surprise them.
    await lapseApproval(approved, note, found.thread.account_id, now());
    return { done: false, note };
  } catch (error) {
    // The undo says itself why it stopped; the engine's refusals are said in our words.
    if (error instanceof InboxError) return { done: false, note: error.message };
    if (!(error instanceof ExecutionRefused)) throw error;
    return { done: false, note: HIDE_NOT_DONE };
  }
}
