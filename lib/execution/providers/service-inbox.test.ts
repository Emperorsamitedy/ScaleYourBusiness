// Answering comments and messages, from the yes to the platform (TASKS-TEDI
// 190): the real engine, the real database, the posting service in memory.
//
// Held here: nothing goes out without the yes, nothing goes out twice, nothing
// goes to another business's thread, and what was never sent never says it was.

import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../../db";
import {
  businessProfiles,
  decisionLog,
  executions,
  modeDecisions,
  proposals,
  socialAccounts,
  socialThreads,
  supportReplies,
  supportTickets,
} from "../../../db/schema";
import { noSleep } from "../../content/posting-service-fixture";
import { commentCallsThisHour } from "../../social/comment-calls";
import type { FakePostingService } from "../../posting-service/fake";
import { fakePostingService } from "../../posting-service/fake";
import {
  ReplyError,
  approveReply,
  insertDraft,
  liveReply,
  saveReplyText,
  sendApprovedReply,
} from "../../support-desk/replies";
import type { SocialBusiness } from "../../support-desk/social-fixture";
import {
  cleanUpSocial,
  minutesAgo,
  person,
  socialBusiness,
  useFake,
} from "../../support-desk/social-fixture";
import {
  ALREADY_CHANGED,
  ANSWERED_IN_APP,
  ANSWER_BUSY,
  ANSWER_HELD,
  ANSWER_STOPPED,
  CUT_OFF,
  MAYBE_ANSWERED,
  NOT_THERE,
  OTHER_APP_HAS_IT,
  REMOVE_IN_APP,
  SENDING_OFF,
  TEXT_CHANGED,
  THREAD_GONE,
  WROTE_AGAIN,
  commentTooOld,
  hiddenSeenBy,
  moreAccess,
  notConnected,
  notTaken,
  signInEnded,
  windowOver,
} from "../../support-desk/social-rules";
import {
  answerNotThere,
  setCommentHidden,
  settleOpenAnswers,
} from "../../support-desk/social-send";
import { lastIn } from "../../support-desk/social-thread";
import { runDueExecutions } from "../due";
import { executeProposal, haltExecutions, resumeExecutions, undoExecution } from "../engine";
import { createServiceInboxProvider } from "./service-inbox";

let service: FakePostingService = fakePostingService();
beforeAll(() => useFake(() => service));
beforeEach(() => {
  service = fakePostingService();
  process.env.SESSION_D_REAL_WRITES = "on";
});
afterAll(cleanUpSocial);

const business = (over: Parameters<typeof socialBusiness>[0] = {}) =>
  socialBusiness({ service, ...over });

/** Written by the owner and approved, on exactly what is on the screen. */
async function approved(s: SocialBusiness, words = "Yes, until five.") {
  const ticket = (await s.tickets()).filter((t) => t.status === "open").at(-1)!;
  const reply = await saveReplyText(s.profile_id, ticket.id, words);
  const seen = lastIn(await s.lines(ticket.social_thread_id!))!.id;
  await approveReply({
    profileId: s.profile_id,
    replyId: reply.id,
    userId: s.user_id,
    body: words,
    seen,
  });
  return { ticket, reply_id: reply.id };
}
const send = (s: SocialBusiness, replyId: string) =>
  sendApprovedReply({
    profileId: s.profile_id,
    replyId,
    social: { provider: s.provider, sleep: noSleep },
  });
const due = (s: SocialBusiness, inMinutes = 0) =>
  runDueExecutions({
    profileId: s.profile_id,
    sleep: noSleep,
    now: () => new Date(Date.now() + inMinutes * 60_000),
    providers: { service_inbox: s.provider },
  });
const ticketNow = async (id: string) =>
  (await db.select().from(supportTickets).where(eq(supportTickets.id, id)))[0]!;

describe("an answer", () => {
  it("to a comment goes under that comment, in the approved words, once", async () => {
    const s = await business();
    const c = await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    expect(s.sent()).toEqual([]);
    expect(await send(s, a.reply_id)).toEqual({ status: "sent", note: null });
    expect(s.sent()).toHaveLength(1);
    expect(decodeURIComponent(s.sent()[0]!.path)).toBe(`/v2/comments/${c.id}/replies`);
    expect(s.sent()[0]!.body).toMatchObject({ text: "Yes, until five." });
    expect((await ticketNow(a.ticket.id)).status).toBe("answered");
    const [proposal] = await s.answers();
    expect(proposal!.status).toBe("executed");
    const out = (await s.lines()).filter((l) => l.direction === "out");
    expect(out).toMatchObject([{ by_scalex: true, words: "Yes, until five." }]);
    // Again: the press, the hourly run, the engine itself.
    expect((await send(s, a.reply_id)).status).toBe("sent");
    await due(s);
    expect(s.sent()).toHaveLength(1);
  });

  it("to a message goes into that conversation, and its own event doesn't count as the app's", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Can I come by at six?" });
    const a = await approved(s);
    expect((await send(s, a.reply_id)).status).toBe("sent");
    expect(s.sent()).toHaveLength(1);
    expect(s.sent()[0]!.body).toMatchObject({
      conversationId: m.c.id,
      message: "Yes, until five.",
    });
    const mid = m.c.messages.at(-1)!.id;
    const event = await s.file({
      kind: "message",
      service_id: mid,
      conversation_id: m.c.id,
      participant_id: m.from.id,
      contact_id: m.contact,
      from: null,
      direction: "out",
      via_api: true,
      words: "Yes, until five.",
      sent_at: new Date().toISOString(),
    });
    expect(event.outcome).toBe("seen");
    const out = (await s.lines()).filter((l) => l.direction === "out");
    expect(out).toMatchObject([{ by_scalex: true }]);
  });

  it("whose event comes before the send's own answer is one row and ScaleX's own", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Can I come by at six?" });
    const a = await approved(s);
    // The answer is up, its event is filed, and only then does the call answer.
    service.state.answers.push("lost");
    expect((await send(s, a.reply_id)).status).toBe("sent");
    expect(s.sent()).toHaveLength(1);
    const out = (await s.lines()).filter((l) => l.direction === "out");
    expect(out).toMatchObject([{ by_scalex: true, service_id: m.c.messages.at(-1)!.id }]);
    expect((await ticketNow(a.ticket.id)).status).toBe("answered");
  });

  it("drafted by the assistant says so, in the text that was approved", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const [ticket] = await s.tickets();
    const draft = await insertDraft({
      ticket: ticket!,
      text: "Yes, until five.",
      groundedOn: [],
      costEur: 0,
    });
    await approveReply({
      profileId: s.profile_id,
      replyId: draft.id,
      userId: s.user_id,
      body: "Yes, until five.",
    });
    await send(s, draft.id);
    const said = (s.sent()[0]!.body as { text: string }).text;
    expect(said).toMatch(/^Yes, until five\.\n.+/);
  });
});

describe("what it takes of the hour's comment calls (TASKS-TEDI 191)", () => {
  it("each reading of comments before an answer counts; a message takes none", async () => {
    const s = await business();
    const reads = () =>
      service.calls.filter((c) => c.method === "GET" && /^\/v2\/comments(\?|$)/.test(c.path))
        .length;
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    const before = await commentCallsThisHour();
    await send(s, a.reply_id);
    expect(reads()).toBeGreaterThan(0);
    expect((await commentCallsThisHour()) - before).toBe(reads());

    const m = await business();
    await m.conversation({ words: "Do you have size 40?" });
    const b = await approved(m);
    const [calls, counted] = [reads(), await commentCallsThisHour()];
    expect((await send(m, b.reply_id)).status).toBe("sent");
    expect(reads()).toBe(calls);
    expect(await commentCallsThisHour()).toBe(counted);
  });
});

describe("no yes, no answer", () => {
  it("a draft is never sent, and nobody else's yes is a yes", async () => {
    const s = await business();
    const other = await business();
    await s.comment({ words: "Are you open today?" });
    const [ticket] = await s.tickets();
    const reply = await saveReplyText(s.profile_id, ticket!.id, "Yes.");
    expect((await send(s, reply.id)).status).toBe("drafted");
    await expect(
      approveReply({
        profileId: other.profile_id,
        replyId: reply.id,
        userId: other.user_id,
        body: "Yes.",
      }),
    ).rejects.toBeInstanceOf(ReplyError);
    await expect(
      saveReplyText(other.profile_id, ticket!.id, "Hello from next door"),
    ).rejects.toBeInstanceOf(ReplyError);
    expect(s.sent()).toEqual([]);
    expect(await s.answers()).toEqual([]);
  });

  it("the yes is to what was on the screen: newer words are shown first", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Can I come by at six?" });
    const [ticket] = await s.tickets();
    const reply = await saveReplyText(s.profile_id, ticket!.id, "Yes.");
    const seen = lastIn(await s.lines())!.id;
    await m.write("No, seven!", { at: minutesAgo(1) });
    const yes = (id: string) =>
      approveReply({
        profileId: s.profile_id,
        replyId: reply.id,
        userId: s.user_id,
        body: "Yes.",
        seen: id,
      });
    await expect(yes(seen)).rejects.toThrow(WROTE_AGAIN);
    await yes(lastIn(await s.lines())!.id);
    expect((await send(s, reply.id)).status).toBe("sent");
  });

  it("words changed after the yes go nowhere", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    await db
      .update(supportReplies)
      .set({ sent_text: "Something nobody approved" })
      .where(eq(supportReplies.id, a.reply_id));
    const end = await send(s, a.reply_id);
    expect(end.note).toBe(TEXT_CHANGED);
    expect(s.sent()).toEqual([]);
  });
});

describe("answered twice", () => {
  const cases = ["event", "live"] as const;
  it.each(cases)("the owner answered in the app first (%s): nothing is sent", async (how) => {
    const s = await business();
    const m = await s.conversation({ words: "Can I come by at six?" });
    const a = await approved(s);
    await haltExecutions({ accountId: s.account_id, userId: s.user_id });
    expect(await send(s, a.reply_id)).toEqual({ status: "approved", note: ANSWER_STOPPED });
    await m.write("Come at seven.", {
      direction: "out",
      at: new Date().toISOString(),
      unheard: how === "live",
    });
    await resumeExecutions(s.account_id, s.user_id);
    await due(s, 20);
    expect(s.sent()).toEqual([]);
    const reply = (await s.replies())[0]!;
    expect(reply).toMatchObject({ status: "failed", outcome_note: ANSWERED_IN_APP });
  });

  it("they wrote again meanwhile: nothing is sent, and the ticket stays open", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Can I come by at six?" });
    const a = await approved(s);
    await m.write("Never mind, tomorrow.", { at: new Date().toISOString(), unheard: true });
    expect(await send(s, a.reply_id)).toEqual({ status: "failed", note: WROTE_AGAIN });
    expect(s.sent()).toEqual([]);
    expect(await ticketNow(a.ticket.id)).toMatchObject({
      status: "open",
      summary: "Never mind, tomorrow.",
    });
  });
});

describe("cut off between the yes and its proposal", () => {
  it("they wrote something else since: the old answer doesn't go out to the new question", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Do you have it in blue?" });
    const a = await approved(s, "Yes, we have it in blue");
    await m.write("Forget it, can I return the red one?", { at: minutesAgo(1) });
    expect(await s.answers()).toEqual([]);
    expect(await send(s, a.reply_id)).toEqual({ status: "failed", note: WROTE_AGAIN });
    expect(s.sent()).toEqual([]);
    expect((await ticketNow(a.ticket.id)).status).toBe("open");
  });

  it("nobody wrote since: it goes, and its proposal names the line that was seen", async () => {
    const s = await business();
    await s.conversation({ words: "Do you have it in blue?" });
    const seen = lastIn(await s.lines())!.id;
    const a = await approved(s, "Yes, we have it in blue");
    expect((await s.replies())[0]!.seen_message_id).toBe(seen);
    expect((await send(s, a.reply_id)).status).toBe("sent");
    const [proposal] = await s.answers();
    expect(proposal!.action).toMatchObject({ detail: { last_in_message_id: seen } });
  });

  it("without the line it answers nothing goes", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    await db
      .update(supportReplies)
      .set({ seen_message_id: null })
      .where(eq(supportReplies.id, a.reply_id));
    expect(await send(s, a.reply_id)).toEqual({ status: "failed", note: WROTE_AGAIN });
    expect(await s.answers()).toEqual([]);
    expect(s.sent()).toEqual([]);
  });

  it("the hourly check ends it, and leaves alone one that is fresh or waits on its proposal", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    await approved(s);
    const settle = (minutes: number) =>
      settleOpenAnswers({
        profileId: s.profile_id,
        now: new Date(Date.now() + minutes * 60_000),
      });
    expect(await settle(1)).toBe(0);
    expect((await s.replies())[0]!.status).toBe("approved");
    expect(await settle(60)).toBe(1);
    expect((await s.replies())[0]).toMatchObject({ status: "failed", outcome_note: CUT_OFF });
    expect(s.sent()).toEqual([]);

    const held = await business();
    await held.comment({ words: "Are you open today?" });
    const b = await approved(held);
    await haltExecutions({ accountId: held.account_id, userId: held.user_id });
    await send(held, b.reply_id);
    await settleOpenAnswers({
      profileId: held.profile_id,
      now: new Date(Date.now() + 3_600_000),
    });
    expect((await held.replies())[0]!.status).toBe("approved");
    await resumeExecutions(held.account_id, held.user_id);
  });
});

describe("once only", () => {
  it("nobody can say whether it went: it is looked for, then left to a person; never sent again", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    service.state.answers.push({ status: 500, code: null });
    expect(await send(s, a.reply_id)).toEqual({ status: "sending", note: MAYBE_ANSWERED });
    expect(s.sent()).toHaveLength(1);
    await send(s, a.reply_id);
    await due(s, 20);
    await due(s, 120);
    await settleOpenAnswers({ profileId: s.profile_id, now: new Date(Date.now() + 3_600_000) });
    expect(s.sent()).toHaveLength(1);
    // A person looks. Too early it may still be on its way.
    expect(await answerNotThere(s.profile_id, a.reply_id)).toBe(false);
    const later = new Date(Date.now() + 5 * 60_000);
    const other = await business();
    expect(await answerNotThere(other.profile_id, a.reply_id, later)).toBe(false);
    expect(await answerNotThere(s.profile_id, a.reply_id, later)).toBe(true);
    expect((await s.replies())[0]).toMatchObject({ status: "failed", outcome_note: NOT_THERE });
    expect((await s.answers())[0]!.status).not.toBe("approved");
    // And only now may another one be written.
    const again = await approved(s, "Yes, we are.");
    expect((await send(s, again.reply_id)).status).toBe("sent");
    expect(s.sent()).toHaveLength(2);
  });

  it("one that did go, found by the look: sent, and it can be undone", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    service.state.answers.push("lost");
    expect((await send(s, a.reply_id)).status).toBe("sent");
    expect(s.sent()).toHaveLength(1);
    expect((await s.runs())[0]!.status).toBe("succeeded");
  });

  it("surely not sent: it waits and goes once, later", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    service.state.answers.push({ status: 429, code: "rate_limited" });
    expect(await send(s, a.reply_id)).toEqual({ status: "approved", note: ANSWER_BUSY });
    // Too early: not even a second press hurries it.
    await send(s, a.reply_id);
    await due(s, 1);
    expect(s.sent()).toHaveLength(1);
    await due(s, 20);
    expect(s.sent()).toHaveLength(2);
    expect((await s.replies())[0]!.status).toBe("sent");
    await due(s, 60);
    expect(s.sent()).toHaveLength(2);
  });

  it("a web page instead of an answer is no proof either way", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    const real = service.fetch;
    let posted = 0;
    service.fetch = async (url, init) => {
      if (init.method !== "POST") return real(url, init);
      posted += 1;
      return { status: 200, header: () => null, text: async () => "<html>maintenance</html>" };
    };
    // The app's own client, which asks the fetch above.
    const provider = createServiceInboxProvider({ sleep: noSleep });
    const again = () =>
      sendApprovedReply({
        profileId: s.profile_id,
        replyId: a.reply_id,
        social: { provider, sleep: noSleep },
      });
    expect(await again()).toEqual({ status: "sending", note: MAYBE_ANSWERED });
    await again();
    await due(s, 30);
    expect(posted).toBe(1);
  });

  it("two presses at once send one", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    // Neither press is told it failed because of the other.
    await Promise.all([1, 2, 3].map(() => send(s, a.reply_id)));
    expect(s.sent()).toHaveLength(1);
    expect((await s.replies())[0]!.status).toBe("sent");
    expect(await s.answers()).toHaveLength(1);
  });
});

describe("what stops it", () => {
  it("the stop: it waits, and goes out once things run again", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    await haltExecutions({ accountId: s.account_id, userId: s.user_id });
    expect(await send(s, a.reply_id)).toEqual({ status: "approved", note: ANSWER_STOPPED });
    await due(s);
    expect(s.sent()).toEqual([]);
    await resumeExecutions(s.account_id, s.user_id);
    expect((await send(s, a.reply_id)).status).toBe("sent");
    expect(s.sent()).toHaveLength(1);
  });

  it("sending not switched on: it waits and says so", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    delete process.env.SESSION_D_REAL_WRITES;
    expect(await send(s, a.reply_id)).toEqual({ status: "approved", note: SENDING_OFF });
    expect(s.sent()).toEqual([]);
  });

  it("held like a post: no yes is even taken; a hold after the yes ends it", async () => {
    const watched = await business({ mode: "watching" });
    await watched.comment({ words: "Are you open today?" });
    await expect(approved(watched)).rejects.toThrow(ANSWER_HELD);
    expect(await watched.answers()).toEqual([]);

    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    await db
      .update(modeDecisions)
      .set({ mode: "watching", watch_weeks: 6 })
      .where(eq(modeDecisions.profile_id, s.profile_id));
    expect(await send(s, a.reply_id)).toEqual({ status: "failed", note: ANSWER_HELD });
    expect(s.sent()).toEqual([]);
  });

  it("the window closed between the yes and the send", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Can I come by?", at: minutesAgo(23 * 60) });
    const a = await approved(s);
    await db
      .update(socialThreads)
      .set({ last_in_at: minutesAgo(25 * 60) })
      .where(eq(socialThreads.service_id, m.c.id));
    expect(await send(s, a.reply_id)).toEqual({
      status: "failed",
      note: windowOver("instagram"),
    });
    expect(s.sent()).toEqual([]);
    expect(await s.answers()).toEqual([]);
  });

  it.each(["message", "comment"] as const)(
    "cut off before its proposal was approved, and found too late (%s): not sent, and it says why",
    async (kind) => {
      const s = await business();
      if (kind === "message") await s.conversation({ words: "Can I come by?" });
      else await s.comment({ words: "Are you open today?" });
      const a = await approved(s);
      await haltExecutions({ accountId: s.account_id, userId: s.user_id });
      await send(s, a.reply_id);
      await resumeExecutions(s.account_id, s.user_id);
      await db
        .update(proposals)
        .set({ status: "pending", expires_at: minutesAgo(1) })
        .where(eq(proposals.id, (await s.answers())[0]!.id));
      expect(await send(s, a.reply_id)).toEqual({
        status: "failed",
        note: kind === "message" ? windowOver("instagram") : commentTooOld(),
      });
      expect(s.sent()).toEqual([]);
    },
  );

  it("access taken back, signed out, or never connected", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    await db
      .update(socialAccounts)
      .set({ areas: { ...(await s.row()).areas, comments: "declined" } })
      .where(eq(socialAccounts.account_id, s.account_id));
    expect((await send(s, a.reply_id)).note).toBe(moreAccess("instagram"));

    const out = await business();
    await out.comment({ words: "Are you open today?" });
    const b = await approved(out);
    await db.delete(socialAccounts).where(eq(socialAccounts.account_id, out.account_id));
    expect((await send(out, b.reply_id)).note).toBe(notConnected("instagram"));
    expect(service.calls.filter((c) => c.method === "POST")).toEqual([]);
  });

  it.each([
    [{ status: 403, code: "not_thread_owner" }, OTHER_APP_HAS_IT],
    [{ status: 400, code: "invalid_request" }, notTaken("instagram")],
    [{ status: 404, code: "conversation_not_found" }, THREAD_GONE],
    [{ status: 403, code: "account_disconnected" }, signInEnded("instagram")],
  ])("a refusal %j ends it in plain words", async (step, said) => {
    const s = await business();
    await s.conversation({ words: "Can I come by at six?" });
    const a = await approved(s);
    service.state.answers.push(step);
    expect(await send(s, a.reply_id)).toEqual({ status: "failed", note: said });
    expect(s.sent()).toHaveLength(1);
    await due(s, 30);
    expect(s.sent()).toHaveLength(1);
  });

  it("the thread can't be read just now: nothing was sent, and it waits", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    service.state.downAt = { at: /\/comments$/, status: 503, code: null };
    expect(await send(s, a.reply_id)).toEqual({ status: "approved", note: ANSWER_BUSY });
    expect(s.sent()).toEqual([]);
    service.state.downAt = null;
    await due(s, 20);
    expect(s.sent()).toHaveLength(1);
  });
});

describe("two businesses under one key", () => {
  it("one's answer can't reach the other's comment or conversation", async () => {
    const [a, b] = [await business(), await business()];
    await a.comment({ words: "Are you open today?" });
    const theirs = await b.conversation({ words: "A word about my order?" });
    const mine = await approved(a);
    await send(a, mine.reply_id);
    const [proposal] = await a.answers();
    const [thread] = await b.threads();
    // A plan that points at the other business's thread finds nothing.
    const plan = {
      reply_id: mine.reply_id,
      thread_id: thread!.id,
      platform: "instagram",
      text_sha256: (await a.replies())[0]!.sent_text_sha256,
      last_in_message_id: (await b.lines())[0]!.id,
    };
    const ctx = {
      profile_id: a.profile_id,
      account_id: a.account_id,
      proposal_id: proposal!.id,
      execution_id: crypto.randomUUID(),
    };
    await expect(a.provider.execute("send_message", plan, ctx as never)).rejects.toThrow(
      THREAD_GONE,
    );
    expect(await a.provider.preflight!("send_message", plan, ctx as never)).toMatchObject({
      message: THREAD_GONE,
    });
    expect(theirs.c.messages).toHaveLength(1);
    expect(service.sent("POST", "/messages")).toEqual([]);
    const hidden = await setCommentHidden({
      profileId: b.profile_id,
      messageId: (await a.lines())[0]!.id,
      userId: b.user_id,
      hidden: true,
      provider: b.provider,
    });
    expect(hidden).toEqual({ done: false, note: THREAD_GONE });
  });
});

describe("hiding a comment, and undoing", () => {
  const hide = async (s: SocialBusiness, hidden: boolean, at = 0) =>
    setCommentHidden({
      profileId: s.profile_id,
      messageId: (await s.lines())[at]!.id,
      userId: s.user_id,
      hidden,
      provider: s.provider,
      sleep: noSleep,
    });

  it("hides on the yes, shows again on the next, and logs both", async () => {
    const s = await business();
    const c = await s.comment({ words: "Terrible place." });
    expect(await hide(s, true)).toEqual({ done: true, note: null });
    expect(service.comments.find((x) => x.id === c.id)!.isHidden).toBe(true);
    expect((await s.lines())[0]!.hidden_at).not.toBeNull();
    expect((await hide(s, true)).done).toBe(true);
    expect(service.sent("PATCH", /comments/)).toHaveLength(1);
    expect(await hide(s, false)).toEqual({ done: true, note: null });
    expect(service.comments.find((x) => x.id === c.id)!.isHidden).toBe(false);
    const log = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.profile_id, s.profile_id), eq(decisionLog.actor, "owner")));
    expect(log.length).toBeGreaterThan(0);
  });

  it.each(["facebook", "instagram"] as const)(
    "the proposal says who still sees it on %s, as the screen did",
    async (platform) => {
      const s = await business({
        platform,
        areas: ["posting", "analytics", "comments"],
      });
      await s.comment({ words: "Terrible place." });
      expect((await hide(s, true)).done).toBe(true);
      const [proposal] = await s.answers();
      const said = JSON.stringify(proposal!.scenario);
      expect(said).toContain(hiddenSeenBy(platform));
      expect(said.includes("friends")).toBe(platform === "facebook");
    },
  );

  it("not while stopped: it isn't queued for later", async () => {
    const s = await business();
    await s.comment({ words: "Terrible place." });
    await haltExecutions({ accountId: s.account_id, userId: s.user_id });
    expect((await hide(s, true)).done).toBe(false);
    await resumeExecutions(s.account_id, s.user_id);
    await due(s, 30);
    expect(service.sent("PATCH", /comments/)).toEqual([]);
  });

  it("the platform refuses: nothing changed, and nothing waits", async () => {
    const s = await business();
    await s.comment({ words: "Terrible place." });
    service.state.downAt = { at: /\/comments\/.+/, status: 500, code: null };
    expect((await hide(s, true)).done).toBe(false);
    service.state.downAt = null;
    expect((await s.lines())[0]!.hidden_at).toBeNull();
    const calls = service.sent("PATCH", /comments/).length;
    await due(s, 30);
    expect(service.sent("PATCH", /comments/)).toHaveLength(calls);
  });

  const undo = async (s: SocialBusiness) =>
    undoExecution({
      executionId: (await s.runs())[0]!.id,
      provider: s.provider,
      userId: s.user_id,
      expectedProfileId: s.profile_id,
    });

  it("an answer under a comment is taken down by its own id", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    const a = await approved(s);
    await send(s, a.reply_id);
    await undo(s);
    expect(service.comments.filter((c) => c.parentId !== null)).toEqual([]);
    const ours = (await s.lines()).find((l) => l.direction === "out")!;
    expect(ours).toMatchObject({ words: "" });
    expect(ours.deleted_at).not.toBeNull();
  });

  it("not one somebody changed since, and not one without an id", async () => {
    const s = await business();
    await s.comment({ words: "Are you open today?" });
    await send(s, (await approved(s)).reply_id);
    const up = service.comments.find((c) => c.parentId !== null)!;
    up.message = "Yes, until six (edited in the app).";
    await expect(undo(s)).rejects.toThrow(ALREADY_CHANGED);
    up.message = "Yes, until five.";
    await db.update(executions).set({ result: {} }).where(eq(executions.profile_id, s.profile_id));
    await expect(undo(s)).rejects.toThrow(REMOVE_IN_APP);
    expect(service.sent("DELETE", /comments/)).toEqual([]);
  });

  it("a sent message can't be taken back", async () => {
    const s = await business();
    await s.conversation({ words: "Can I come by at six?" });
    await send(s, (await approved(s)).reply_id);
    await expect(undo(s)).rejects.toThrow();
    expect(service.calls.filter((c) => c.method === "DELETE")).toEqual([]);
  });
});

describe("what is written down", () => {
  it("holds ScaleX's own ids only, and the engine's guards stand before it all", async () => {
    const s = await business();
    const who = person("Zsuzsi Markerova");
    await s.comment({ words: "MARKER are you open?", from: who });
    const a = await approved(s, "MARKER yes, until five.");
    await send(s, a.reply_id);
    const written = await s.everythingElse();
    for (const mark of ["MARKER", "Markerova", who.id, who.username, "post-1", s.there.id]) {
      expect(written, mark).not.toContain(mark);
    }
    // Without the yes the engine refuses whatever the caller says.
    const [proposal] = await s.answers();
    await db.update(proposals).set({ status: "pending" }).where(eq(proposals.id, proposal!.id));
    await expect(
      executeProposal({
        proposalId: proposal!.id,
        provider: s.provider,
        op: "reply_to_comment",
        params: {},
        sleep: noSleep,
      }),
    ).rejects.toThrow();
    expect(s.sent()).toHaveLength(1);
  });

  it("a test store is held by nothing more than the others", async () => {
    const s = await business();
    await db
      .update(businessProfiles)
      .set({
        test_store_since: new Date().toISOString(),
        test_store_by: "t",
        test_store_reason: "t",
      })
      .where(eq(businessProfiles.id, s.profile_id));
    await s.comment({ words: "Are you open today?" });
    const [ticket] = await s.tickets();
    expect(await liveReply(ticket!.id)).toBeNull();
    const a = await approved(s);
    expect((await send(s, a.reply_id)).status).toBe("sent");
  });
});
