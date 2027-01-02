// Erasing somebody who commented or wrote (TASKS-TEDI 190, rule 22): here, in
// what Lex kept, and at the posting service; and that nothing brings them back.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  assistantChanges,
  contacts,
  socialErasures,
  supportReplies,
  supportTickets,
} from "../../db/schema";
import { noSleep } from "../content/posting-service-fixture";
import { eraseContact, erasePerson, eraseTicket } from "../crm/contacts";
import type { FakePostingService } from "../posting-service/fake";
import { fakePostingService } from "../posting-service/fake";
import { approveReply, saveReplyText, sendApprovedReply } from "./replies";
import { ERASE_TRIES, SHOWN_ANSWER_ROW, eraseAtService } from "./social-erase";
import type { SocialBusiness } from "./social-fixture";
import { cleanUpSocial, minutesAgo, person, socialBusiness, useFake } from "./social-fixture";
import { lastIn } from "./social-thread";
import { sweepSocialAccount } from "./social-sweep";

let service: FakePostingService = fakePostingService();
beforeAll(() => useFake(() => service));
beforeEach(() => {
  service = fakePostingService();
});
afterAll(cleanUpSocial);

const business = () => socialBusiness({ service });
const erasures = (s: SocialBusiness) =>
  db.select().from(socialErasures).where(eq(socialErasures.account_id, s.account_id));
async function answer(s: SocialBusiness, threadId: string, words: string) {
  const ticket = (await s.tickets()).find((t) => t.social_thread_id === threadId)!;
  const reply = await saveReplyText(s.profile_id, ticket.id, words);
  await approveReply({
    profileId: s.profile_id,
    replyId: reply.id,
    userId: s.user_id,
    body: words,
    seen: lastIn(await s.lines(threadId))!.id,
  });
  const end = await sendApprovedReply({
    profileId: s.profile_id,
    replyId: reply.id,
    social: { provider: s.provider, sleep: noSleep },
  });
  expect(end.status).toBe("sent");
  return reply.id;
}

describe("no trace", () => {
  it("after erasing, nothing anywhere holds a word, a name, a handle or an id of theirs", async () => {
    const logged: unknown[] = [];
    const spies = (["log", "warn", "error"] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logged.push(a)),
    );
    try {
      const s = await business();
      const who = person("Zsuzsi Markerova");
      const c = await s.comment({
        words: "MARKER is there a table?",
        from: who,
        at: minutesAgo(50),
      });
      const other = await s.comment({
        words: "Is it warm in there?",
        from: person("Benedek Somebody"),
        at: minutesAgo(45),
        post: "p2",
      });
      await s.comment({
        words: "MARKER me too?",
        from: who,
        under: other.id,
        at: minutesAgo(40),
        post: "p2",
      });
      const m = await s.conversation({ words: "MARKER a private word?", from: who });
      const all = await s.threads();
      const mine = all.find((t) => t.service_id === c.id)!;
      const shared = all.find((t) => t.service_id === other.id)!;
      const replyId = await answer(s, mine.id, "MARKER-OURS come at six.");
      // What Lex showed of an answer holds its words as well.
      await db.insert(assistantChanges).values({
        profile_id: s.profile_id,
        owner_utterance_id: crypto.randomUUID(),
        kind: SHOWN_ANSWER_ROW,
        status: "queued",
        summary: "Your answer to a comment on Instagram",
        link: "/support",
        payload: { reply_id: replyId, draft: { exact: { text: "MARKER-OURS come at six." } } },
      });
      const first = (await s.lines(mine.id))[0]!;
      await erasePerson(s.account_id, s.profile_id, first.id);

      const marks = ["MARKER", "Markerova", who.id, who.username, c.id, m.c.id];
      const left = JSON.stringify([
        await s.threads(),
        await s.lines(),
        await s.tickets(),
        await s.replies(),
        await s.everythingElse(),
      ]);
      for (const mark of marks) {
        expect(left, mark).not.toContain(mark);
        expect(JSON.stringify(logged), mark).not.toContain(mark);
      }
      // The list of erasures keeps the conversation's id only until the second one, a day later.
      for (const mark of ["MARKER", "Markerova", who.id, who.username, c.id]) {
        expect(JSON.stringify(await erasures(s)), mark).not.toContain(mark);
      }
      await eraseAtService({
        accountId: s.account_id,
        now: new Date(Date.now() + 25 * 3_600_000),
      });
      for (const mark of marks) {
        expect(JSON.stringify(await erasures(s)), mark).not.toContain(mark);
        expect(JSON.stringify(logged), mark).not.toContain(mark);
      }
      // What somebody else wrote stays, and is still a ticket.
      expect((await s.lines(shared.id)).map((l) => l.words)).toEqual(["Is it warm in there?"]);
      expect((await s.tickets()).map((t) => t.summary)).toEqual(["Is it warm in there?"]);
      // The service's own copy of the conversation is gone too; the platform's comment stays.
      expect(service.conversations).toEqual([]);
      expect(service.comments.length).toBeGreaterThan(0);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("somebody of another business can't be erased from here", async () => {
    const [a, b] = [await business(), await business()];
    await b.comment({ words: "Are you open?" });
    const [line] = await b.lines();
    await expect(erasePerson(a.account_id, a.profile_id, line!.id)).rejects.toThrow();
    expect(await b.lines()).toHaveLength(1);
  });

  it("what a business wrote isn't a person to erase", async () => {
    const s = await business();
    await s.comment({ words: "Are you open?" });
    const [thread] = await s.threads();
    await answer(s, thread!.id, "Yes, until five.");
    const ours = (await s.lines()).find((l) => l.direction === "out")!;
    await expect(erasePerson(s.account_id, s.profile_id, ours.id)).rejects.toThrow();
  });
});

describe("nothing brings them back", () => {
  it("not the hourly check, not a late event, not an old answer of the business", async () => {
    const s = await business();
    const who = person();
    const c = await s.comment({ words: "Is there a table?", from: who, at: minutesAgo(50) });
    const m = await s.conversation({ words: "A private word?", from: who, at: minutesAgo(50) });
    const kept = structuredClone(m.c);
    const [line] = await s.lines();
    await erasePerson(s.account_id, s.profile_id, line!.id);
    // The service still copies the old conversation in.
    service.conversations.push(kept);
    const out = await s.file({
      kind: "message",
      service_id: "mid-late",
      conversation_id: kept.id,
      participant_id: who.id,
      contact_id: null,
      from: null,
      direction: "out",
      via_api: false,
      words: "See you at six",
      sent_at: minutesAgo(40),
    });
    expect(out.outcome).toBe("erased");
    await sweepSocialAccount({ accountRowId: (await s.row()).id, client: service.client });
    expect(await s.lines()).toEqual([]);
    expect(await s.threads()).toEqual([]);
    expect(service.comments.some((x) => x.id === c.id)).toBe(true);
  });

  it("not an answer of the business that is first read afterwards, in a thread others wrote in too", async () => {
    const s = await business();
    const [anna, ben] = [person("Annamari Markerova"), person("Benedek Somebody")];
    const top = await s.comment({ words: "Is it here yet?", from: anna, at: minutesAgo(50) });
    const his = await s.comment({
      words: "Mine too?",
      from: ben,
      under: top.id,
      at: minutesAgo(45),
    });
    const under = await s.comment({
      words: "Any news?",
      from: anna,
      under: top.id,
      at: minutesAgo(40),
    });
    // Typed in the app, to her comments and to his: ScaleX hasn't read them yet.
    for (const to of [top.id, under.id, his.id]) {
      await s.comment({
        words: "Annamari, your parcel is on its way",
        own: true,
        under: to,
        at: minutesAgo(30),
        unheard: true,
      });
    }
    const theirs = (await s.lines()).find((l) => l.service_id === top.id)!;
    await erasePerson(s.account_id, s.profile_id, theirs.id);
    await sweepSocialAccount({ accountRowId: (await s.row()).id, client: service.client });
    expect((await s.lines()).map((l) => l.words)).toEqual(["Mine too?"]);
    // Nor as a late event, which names only the comment it answers.
    const event = async (parent: string, sent_at: string) =>
      (
        await s.file({
          kind: "comment",
          service_id: `${s.there.id}:post-1:late-${crypto.randomUUID().slice(0, 8)}`,
          parent_id: parent,
          post: { platform_post_id: "post-1", words: null, url: null },
          from: null,
          own: true,
          words: "Annamari, your parcel is on its way",
          sent_at,
        })
      ).outcome;
    expect(await event(top.id, minutesAgo(20))).toBe("erased");
    expect(await event(under.id, minutesAgo(20))).toBe("erased");
    expect(await event(his.id, minutesAgo(20))).toBe("erased");
    // What the business answers from now on is filed as always.
    expect(await event(top.id, new Date(Date.now() + 1000).toISOString())).toBe("own");
  });

  it("nor the answer whose sending had no clear end when they were erased", async () => {
    const s = await business();
    const [anna, ben] = [person("Annamari Markerova"), person("Benedek Somebody")];
    const top = await s.comment({ words: "Mine too?", from: ben, at: minutesAgo(50) });
    await s.comment({ words: "Is it here yet?", from: anna, under: top.id, at: minutesAgo(40) });
    const [thread] = await s.threads();
    const [ticket] = await s.tickets();
    const reply = await saveReplyText(s.profile_id, ticket!.id, "MARKER it is on its way");
    await approveReply({
      profileId: s.profile_id,
      replyId: reply.id,
      userId: s.user_id,
      body: "MARKER it is on its way",
      seen: lastIn(await s.lines(thread!.id))!.id,
    });
    // It is up, and nothing that is asked afterwards says so.
    service.state.answers.push("lost");
    const real = service.fetch;
    const { createPostingServiceClient } = await import("../posting-service/client");
    const { createServiceInboxProvider } = await import("../execution/providers/service-inbox");
    let posted = false;
    const client = createPostingServiceClient({
      fetch: async (url, init) => {
        if (posted) return { status: 503, header: () => null, text: async () => "{}" };
        posted = init.method === "POST";
        return real(url, init);
      },
      sleep: async () => undefined,
      key: () => "k",
    });
    const end = await sendApprovedReply({
      profileId: s.profile_id,
      replyId: reply.id,
      social: { provider: createServiceInboxProvider({ client, sleep: noSleep }), sleep: noSleep },
    });
    expect(end.status).toBe("sending");
    expect(service.comments.some((c) => c.message.startsWith("MARKER"))).toBe(true);
    const hers = (await s.lines()).find((l) => l.person_id === anna.id)!;
    await erasePerson(s.account_id, s.profile_id, hers.id);
    await sweepSocialAccount({ accountRowId: (await s.row()).id, client: service.client });
    expect((await s.lines()).map((l) => l.words)).toEqual(["Mine too?"]);
  });

  it("erasing while something of theirs is being filed leaves nothing", async () => {
    const s = await business();
    const who = person();
    await s.comment({ words: "Is there a table?", from: who, at: minutesAgo(50) });
    const [line] = await s.lines();
    await Promise.all([
      s.comment({ words: "And by the window?", from: who, at: minutesAgo(49), post: "p3" }),
      erasePerson(s.account_id, s.profile_id, line!.id),
      s.comment({ words: "Or outside?", from: who, at: minutesAgo(48), post: "p4" }),
    ]);
    expect(await s.lines()).toEqual([]);
  });

  it("an answer that is on its way when they are erased is never written down", async () => {
    const s = await business();
    const m = await s.conversation({ words: "A private word?" });
    const [ticket] = await s.tickets();
    const reply = await saveReplyText(s.profile_id, ticket!.id, "MARKER yes.");
    await approveReply({
      profileId: s.profile_id,
      replyId: reply.id,
      userId: s.user_id,
      body: "MARKER yes.",
    });
    const real = service.fetch;
    const { createPostingServiceClient } = await import("../posting-service/client");
    const { createServiceInboxProvider } = await import("../execution/providers/service-inbox");
    const client = createPostingServiceClient({
      fetch: async (url, init) => {
        const r = await real(url, init);
        if (init.method === "POST") await eraseTicket(s.account_id, ticket!.id);
        return r;
      },
      sleep: async () => undefined,
      key: () => "k",
    });
    const end = await sendApprovedReply({
      profileId: s.profile_id,
      replyId: reply.id,
      social: { provider: createServiceInboxProvider({ client, sleep: noSleep }), sleep: noSleep },
    });
    expect(end.status).toBe("failed");
    expect(await s.lines()).toEqual([]);
    expect(await s.everythingElse()).not.toContain("MARKER");
    expect(await s.everythingElse()).not.toContain(m.c.id);
  });
});

describe("the service's own copy", () => {
  it("is asked for now and once more a day later; then its ids are forgotten", async () => {
    const s = await business();
    const m = await s.conversation({ words: "A private word?" });
    const [ticket] = await s.tickets();
    await eraseTicket(s.account_id, ticket!.id);
    expect(service.sent("DELETE", `/conversations/${m.c.id}`)).toHaveLength(1);
    expect(service.sent("DELETE", `/contacts/${m.contact}`)).toHaveLength(1);
    const open = (await erasures(s)).filter((e) => e.done_at === null);
    expect(open).toHaveLength(1);
    await eraseAtService({ accountId: s.account_id });
    expect(service.sent("DELETE", /./)).toHaveLength(2);
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    expect(await eraseAtService({ accountId: s.account_id, now: tomorrow })).toEqual({
      done: 1,
      left: 0,
    });
    expect(JSON.stringify(await erasures(s))).not.toContain(m.c.id);
    await eraseAtService({ accountId: s.account_id, now: new Date(tomorrow.getTime() * 1.001) });
    expect(service.sent("DELETE", /./)).toHaveLength(4);
  });

  it("with the service down it is erased here at once, and there when it answers again", async () => {
    const s = await business();
    await s.conversation({ words: "A private word?" });
    const [ticket] = await s.tickets();
    service.state.down = { status: 503, code: null };
    await eraseTicket(s.account_id, ticket!.id);
    expect(await s.lines()).toEqual([]);
    expect(service.conversations).toHaveLength(1);
    service.state.down = null;
    await eraseAtService({
      accountId: s.account_id,
      now: new Date(Date.now() + 25 * 3_600_000),
    });
    expect(service.conversations).toEqual([]);
  });

  it("is tried thirty times and no more", async () => {
    const s = await business();
    await s.conversation({ words: "A private word?" });
    const [ticket] = await s.tickets();
    service.state.downAt = { at: /conversations|contacts/, status: 400, code: "invalid_request" };
    await eraseTicket(s.account_id, ticket!.id);
    await db
      .update(socialErasures)
      .set({ tries: ERASE_TRIES - 1, again_at: null })
      .where(eq(socialErasures.account_id, s.account_id));
    await eraseAtService({ accountId: s.account_id });
    const calls = service.calls.length;
    await eraseAtService({
      accountId: s.account_id,
      now: new Date(Date.now() + 90 * 86_400_000),
    });
    expect(service.calls).toHaveLength(calls);
  });
});

describe("erasing a contact", () => {
  it("takes the comment or message with their address along, and nobody else's", async () => {
    const s = await business();
    const email = `marker-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const [contact] = await db
      .insert(contacts)
      .values({ account_id: s.account_id, email, consent_source: "a test" })
      .returning();
    await s.conversation({ words: `Write to me at ${email.toUpperCase()}, please?` });
    await s.conversation({ words: "Somebody else's question?" });
    await eraseContact(s.account_id, contact!.id);
    expect((await s.lines()).map((l) => l.words)).toEqual(["Somebody else's question?"]);
  });
});

describe("the rows behind it", () => {
  it("go with the thread: no ticket and no answer is left without one", async () => {
    const s = await business();
    await s.comment({ words: "Are you open?" });
    const [ticket] = await s.tickets();
    await saveReplyText(s.profile_id, ticket!.id, "Yes.");
    await eraseTicket(s.account_id, ticket!.id);
    for (const table of [supportTickets, supportReplies]) {
      expect(await db.select().from(table).where(eq(table.profile_id, s.profile_id))).toEqual([]);
    }
  });
});
