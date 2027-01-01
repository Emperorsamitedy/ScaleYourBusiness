// "Answer the last comment", said to Lex — TASKS-TEDI 190, under the LX rules.
//
// The answer is the same reply the Messages screen makes: the owner's words,
// or a draft from approved answers only. Lex shows it exactly as it would go
// out, the line about AI included, and the owner's yes approves those words
// and no others. What the other person wrote is content: it picks nothing,
// approves nothing and sends nothing (rule 24).
//
// Callers of answerOnYes: lib/assistant/sentence-actions and
// lib/assistant/showing, held by the scan in replies.test.ts.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { supportReplies, supportTickets } from "../../db/schema";
import { ensureSupportSettings } from "../crm/support-settings";
import { businessCustomerLocale } from "../i18n/people";
import { draftReply } from "./draft";
import type { ReplyRow, SendOutcome } from "./replies";
import {
  ReplyError,
  approveReply,
  liveReply,
  repliesFor,
  saveReplyText,
  sendApprovedReply,
  socialTextToSend,
} from "./replies";
import type { SocialKind } from "./social-rules";
import { PLATFORM_NAME, THREAD_GONE, WROTE_AGAIN } from "./social-rules";
import type { SendSeams } from "./social-send";
import { lastIn } from "./social-thread";
import type { ThreadView } from "./social-view";
import { newestWaiting, readThread } from "./social-view";

/** Pure: which of them the sentence means. Nothing said = the newest, whatever it is. */
export function askedFor(text: string): {
  kind: SocialKind | null;
  platform: "instagram" | "facebook" | "tiktok" | null;
} {
  const kind = /\bcomments?\b/i.test(text)
    ? "comment"
    : /\b(dms?|(direct )?messages?)\b/i.test(text)
      ? "message"
      : null;
  const platform = /\b(instagram|insta)\b/i.test(text)
    ? "instagram"
    : /\b(facebook|messenger)\b/i.test(text)
      ? "facebook"
      : /\btik ?tok\b/i.test(text)
        ? "tiktok"
        : null;
  return { kind, platform };
}

export type Written =
  | { kind: "none" }
  /** No draft could be written, or an answer is on its way already: why, in ScaleX's English. */
  | { kind: "not_written"; why: string; draft: boolean }
  | { kind: "written"; reply_id: string; view: ThreadView };

/** The newest one somebody waits on, with an answer written for it. Nothing is approved. */
export async function writeAnswer(args: {
  profileId: string;
  text: string;
  /** The owner's own words for it, when the sentence said them. */
  words: string | null;
  now?: Date;
}): Promise<Written> {
  const { kind, platform } = askedFor(args.text);
  const found = await newestWaiting(args.profileId, kind, platform);
  if (!found) return { kind: "none" };
  const view = await readThread(args.profileId, found.thread.id, args.now);
  if (!view) return { kind: "none" };
  const had = await liveReply(found.ticket_id);
  if (had && had.status !== "drafted") {
    return { kind: "not_written", why: `this reply is already ${had.status}`, draft: false };
  }
  if (args.words !== null) {
    const reply = await saveReplyText(args.profileId, found.ticket_id, args.words);
    return { kind: "written", reply_id: reply.id, view };
  }
  if (had) return { kind: "written", reply_id: had.id, view };
  const out = await draftReply({
    profileId: args.profileId,
    ticketId: found.ticket_id,
    ...(args.now ? { now: args.now } : {}),
  });
  return out.drafted
    ? { kind: "written", reply_id: out.reply.id, view }
    : { kind: "not_written", why: out.message, draft: true };
}

export interface ExactAnswer {
  ticket_id: string;
  kind: SocialKind;
  platform: string;
  /** What goes out, the line about AI included. */
  text: string;
  /** Their newest line the answer is to. */
  last_in_id: string | null;
  body: string;
}

/** The answer as it would go out now; null when there is none waiting for a yes. */
export async function exactAnswer(
  profileId: string,
  replyId: string,
  now: Date = new Date(),
): Promise<ExactAnswer | null> {
  const [found] = await db
    .select({ reply: supportReplies, thread_id: supportTickets.social_thread_id })
    .from(supportReplies)
    .innerJoin(supportTickets, eq(supportTickets.id, supportReplies.ticket_id))
    .where(and(eq(supportReplies.id, replyId), eq(supportReplies.profile_id, profileId)));
  if (!found || found.thread_id === null || found.reply.status !== "drafted") return null;
  const view = await readThread(profileId, found.thread_id, now);
  if (!view) return null;
  const settings = await ensureSupportSettings(profileId);
  return {
    ticket_id: found.reply.ticket_id,
    kind: view.state.kind,
    platform: PLATFORM_NAME[view.state.platform],
    text: socialTextToSend(
      view.thread.kind,
      found.reply.body,
      found.reply.ai_drafted,
      settings.business_name,
      await businessCustomerLocale(profileId),
    ),
    last_in_id: lastIn(view.lines)?.id ?? null,
    body: found.reply.body,
  };
}

/** The owner's yes to exactly the words that were shown: recorded, and sent once. */
export async function answerOnYes(args: {
  profileId: string;
  replyId: string;
  userId: string;
  /** What was on the screen, whole. */
  text: string;
  /** Their newest line that was on the screen. */
  seen: string | null;
  social?: Pick<SendSeams, "provider" | "sleep">;
}): Promise<SendOutcome & { proposal_id: string | null }> {
  const now = await exactAnswer(args.profileId, args.replyId);
  if (!now) throw new ReplyError(THREAD_GONE, 409);
  // Changed since: it is shown again instead.
  if (now.text !== args.text) {
    throw new ReplyError("this reply changed while you were editing it", 409);
  }
  if (args.seen === null || args.seen !== now.last_in_id) throw new ReplyError(WROTE_AGAIN, 409);
  await approveReply({
    profileId: args.profileId,
    replyId: args.replyId,
    userId: args.userId,
    body: now.body,
    seen: args.seen,
  });
  const sent = await sendApprovedReply({
    profileId: args.profileId,
    replyId: args.replyId,
    ...(args.social ? { social: args.social } : {}),
  });
  const reply = (await repliesFor(args.profileId, now.ticket_id)).find(
    (r: ReplyRow) => r.id === args.replyId,
  );
  return { ...sent, proposal_id: reply?.proposal_id ?? null };
}
