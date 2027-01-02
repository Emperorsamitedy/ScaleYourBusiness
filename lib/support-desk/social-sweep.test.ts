// The hourly check of comments and messages (TASKS-TEDI 190): what it finds,
// where it stops and goes on, what it ends, and what it deletes. The posting
// service in memory, the real database, a clock that stands still at the start.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  assistantChanges,
  connections,
  socialAccounts,
  socialEvents,
  socialMessages,
  socialPosts,
  socialThreads,
  supportTickets,
} from "../../db/schema";
import type { FakePostingService } from "../posting-service/fake";
import { fakePostingService } from "../posting-service/fake";
import { SOCIAL_KEEP } from "../social/keep";
import { SHOWN_ANSWER_ROW } from "./social-erase";
import type { SocialBusiness } from "./social-fixture";
import { cleanUpSocial, person, socialBusiness, useFake } from "./social-fixture";
import {
  SWEEP,
  cleanSocial,
  mayPass,
  messagesPlaceFrom,
  placeFrom,
  runSocialSweep,
  sweepSocialAccount,
} from "./social-sweep";

const NOW = new Date();
const at = (minutesBefore: number) =>
  new Date(NOW.getTime() - minutesBefore * 60_000).toISOString();
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

let service: FakePostingService = fakePostingService();
beforeAll(() => useFake(() => service));
beforeEach(() => {
  service = fakePostingService();
});
afterAll(cleanUpSocial);

const business = (over: Parameters<typeof socialBusiness>[0] = {}) =>
  socialBusiness({ service, ...over });
const sweep = async (s: SocialBusiness, now = NOW, budget?: number) =>
  sweepSocialAccount({
    accountRowId: (await s.row()).id,
    client: service.client,
    now,
    ...(budget === undefined ? {} : { budget }),
  });
const words = async (s: SocialBusiness) => (await s.lines()).map((l) => l.words).sort();
const reads = () => service.calls.filter((c) => c.method !== "GET");

describe("comments", () => {
  it("one the events missed is filed, with its answers, and once", async () => {
    const s = await business();
    const c = await s.comment({ words: "Are you open?", at: at(60), unheard: true });
    await s.comment({ words: "I want to know too?", at: at(50), under: c.id, unheard: true });
    const report = await sweep(s);
    expect(report).toMatchObject({ filed: 2, stopped: null });
    expect(report.opened).toHaveLength(1);
    expect(await words(s)).toEqual(["Are you open?", "I want to know too?"]);
    expect((await sweep(s, later(1))).filed).toBe(0);
    expect(await s.threads()).toHaveLength(1);
    // It only reads: nothing was sent, hidden or removed there.
    expect(reads()).toEqual([]);
  });

  it("a post with hundreds of comments is read to its end over two runs, none missing", async () => {
    const s = await business({ platform: "facebook", areas: ["posting", "analytics", "comments"] });
    for (let i = 0; i < 250; i += 1) {
      await s.comment({
        words: `Question number ${i}?`,
        from: person(),
        at: at(60 + i / 10),
        unheard: true,
      });
    }
    service.state.page = 7;
    const first = await sweep(s);
    expect(first.stopped).toBe("budget");
    expect(first.calls).toBe(SWEEP.calls);
    const [half] = await db
      .select()
      .from(socialPosts)
      .where(eq(socialPosts.account_id, s.account_id));
    expect(placeFrom(half!.cursor)).not.toBeNull();
    expect(half!.count_read).toBeNull();
    const middle = (await s.lines()).length;
    expect(middle).toBeGreaterThan(100);
    expect(middle).toBeLessThan(250);
    const second = await sweep(s, later(1));
    expect(second.stopped).toBeNull();
    expect(new Set(await words(s)).size).toBe(250);
    const [whole] = await db
      .select()
      .from(socialPosts)
      .where(eq(socialPosts.account_id, s.account_id));
    expect(whole).toMatchObject({ cursor: null, count_read: 250 });
  }, 120_000);

  it("a new answer that doesn't move the count is still found, hours later", async () => {
    const s = await business();
    const c = await s.comment({ words: "Are you open?", at: at(60), unheard: true });
    await sweep(s);
    await s.comment({ words: "Anyone there?", at: at(0), under: c.id, unheard: true });
    expect((await sweep(s, later(1))).filed).toBe(0);
    expect((await sweep(s, later(SWEEP.active_again_ms / 3_600_000 + 1))).filed).toBe(1);
    expect(await words(s)).toContain("Anyone there?");
  });

  it("a post that goes on from a place the platform no longer knows starts again, once", async () => {
    const s = await business();
    await s.comment({ words: "Are you open?", at: at(60), unheard: true });
    await sweep(s);
    await db
      .update(socialPosts)
      .set({ cursor: JSON.stringify({ cursor: "gone", after: null, of: 1 }) })
      .where(eq(socialPosts.account_id, s.account_id));
    const real = service.fetch;
    let refused = 0;
    service.fetch = async (url, init) => {
      if (String(url).includes("cursor=gone")) {
        refused += 1;
        return {
          status: 400,
          header: () => null,
          text: async () => JSON.stringify({ error: { code: "invalid_cursor", message: "x" } }),
        };
      }
      return real(url, init);
    };
    const { createPostingServiceClient } = await import("../posting-service/client");
    const report = await sweepSocialAccount({
      accountRowId: (await s.row()).id,
      now: later(1),
      client: createPostingServiceClient({
        fetch: (url, init) => service.fetch(url, init),
        sleep: async () => undefined,
        key: () => "k",
      }),
    });
    expect(refused).toBe(1);
    expect(report.stopped).toBeNull();
    const [post] = await db
      .select()
      .from(socialPosts)
      .where(eq(socialPosts.account_id, s.account_id));
    expect(post!.cursor).toBeNull();
  });

  it("a post nobody answers about doesn't stand before the others", async () => {
    const s = await business({ areas: ["posting", "analytics", "comments"] });
    const isBroken = (n: number) =>
      s.comment({ words: `Broken ${n}?`, at: at(60), post: `post-broken-${n}`, unheard: true });
    await isBroken(1);
    await s.comment({ words: "Well?", at: at(60), post: "post-well", unheard: true });
    const real = service.fetch;
    const broken = { on: true };
    const { createPostingServiceClient } = await import("../posting-service/client");
    const client = createPostingServiceClient({
      fetch: async (url, init) =>
        broken.on && String(url).includes("postId=post-broken")
          ? { status: 503, header: () => null, text: async () => "{}" }
          : real(url, init),
      sleep: async () => undefined,
      key: () => "k",
    });
    const run = async () =>
      sweepSocialAccount({ accountRowId: (await s.row()).id, client, now: NOW });
    expect(await run()).toMatchObject({ stopped: null, filed: 1 });
    expect(await words(s)).toEqual(["Well?"]);
    // It stays to be read, and the account counts as checked: its list answered.
    expect(await run()).toMatchObject({ stopped: null, filed: 0 });
    expect((await s.row()).last_sweep_at).not.toBeNull();
    // Several in a row: then it is no longer about one post.
    await isBroken(2);
    await isBroken(3);
    expect((await run()).stopped).toBe("no_answer");
    broken.on = false;
    expect(await run()).toMatchObject({ stopped: null, filed: 3 });
    expect(await words(s)).toEqual(["Broken 1?", "Broken 2?", "Broken 3?", "Well?"]);
  });

  it("a count that drops is taken as it is: what is filed stays", async () => {
    const s = await business();
    await s.comment({ words: "First?", at: at(60), unheard: true });
    await s.comment({ words: "Second?", at: at(59), unheard: true });
    await sweep(s);
    service.comments.pop();
    await sweep(s, later(1));
    const [post] = await db
      .select()
      .from(socialPosts)
      .where(eq(socialPosts.account_id, s.account_id));
    expect(post).toMatchObject({ count_seen: 1, count_read: 1 });
    expect(await words(s)).toHaveLength(2);
  });

  it("nobody's older words are copied: a comment of three weeks ago is left out", async () => {
    const s = await business();
    await s.comment({ words: "An old question?", at: at(21 * 24 * 60), unheard: true });
    expect((await sweep(s)).filed).toBe(0);
    expect(await s.lines()).toEqual([]);
  });

  it("stored places are read back, and nonsense starts the post again", () => {
    expect(placeFrom('{"cursor":"c","after":"a","of":3}')).toEqual({
      cursor: "c",
      after: "a",
      of: 3,
    });
    for (const bad of [null, "", "x", "null", "{}", '{"of":"3"}'])
      expect(placeFrom(bad)).toBeNull();
  });
});

describe("messages", () => {
  it("what was there before is read once, and then only what changed", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Hello?", at: at(60) });
    await db.delete(socialThreads).where(eq(socialThreads.profile_id, s.profile_id));
    service.state.nextUpdatedSince = at(1);
    await sweep(s);
    expect(await words(s)).toEqual(["Hello?"]);
    const asked = service.sent("GET", "/conversations").length;
    expect(asked).toBeGreaterThan(0);
    await m.write("Still there?", {
      at: new Date(NOW.getTime() + 60_000).toISOString(),
      unheard: true,
    });
    expect((await sweep(s, later(1))).filed).toBe(1);
    expect(service.sent("GET", "/conversations").at(-1)!.query.get("updatedSince")).not.toBeNull();
  });

  it("an answer typed in the app is found, and closes the ticket", async () => {
    const s = await business();
    const m = await s.conversation({ words: "Hello?", at: at(60) });
    await m.write("Good day!", { direction: "out", at: at(30), unheard: true });
    await sweep(s);
    expect((await s.tickets())[0]!.status).toBe("answered");
    expect(await words(s)).toEqual(["Good day!", "Hello?"]);
  });

  it("many where the business wrote last don't stand before the one where somebody waits", async () => {
    const s = await business({ areas: ["posting", "analytics", "messaging"] });
    // Follow-ups of this week to people who wrote three weeks ago, all of them newer.
    const ours = 20;
    for (let i = 0; i < ours; i += 1) {
      const m = await s.conversation({ words: `Old ${i}`, at: at(21 * 24 * 60) });
      await m.write("Are you still interested?", {
        direction: "out",
        at: at(60 + i),
        unheard: true,
      });
    }
    await s.conversation({ words: "Is anyone there?", at: at(3 * 24 * 60) });
    await db.delete(socialThreads).where(eq(socialThreads.profile_id, s.profile_id));
    service.state.nextUpdatedSince = at(1);
    const first = await sweep(s, NOW, 14);
    expect(first).toMatchObject({ filed: 0, calls: 14 });
    expect(messagesPlaceFrom((await s.row()).messages_place)!.back_to).not.toBeNull();
    const second = await sweep(s, later(1), 14);
    expect(second.filed).toBe(1);
    expect(await words(s)).toEqual(["Is anyone there?"]);
    // None of them was read in both runs but the one the first run ended on.
    const read = service.sent("GET", /\/messages$/).map((c) => c.path);
    expect(read.length - new Set(read).size).toBeLessThanOrEqual(1);
    expect((await s.row()).messages_place).toBeNull();
    // Once more from the top, an hour after connecting, and then never again.
    for (const hours of [2, 3]) await sweep(s, later(hours), 14);
    expect(await s.row()).toMatchObject({ messages_place: null, second_sweep_at: null });
    expect(await words(s)).toEqual(["Is anyone there?"]);
  });

  it("a page the service no longer knows: from the top, past the ones that are done", async () => {
    const s = await business({ areas: ["posting", "analytics", "messaging"] });
    const newer = await s.conversation({ words: "Newer?", at: at(60) });
    const older = await s.conversation({ words: "Older?", at: at(120) });
    await db.delete(socialThreads).where(eq(socialThreads.profile_id, s.profile_id));
    service.state.nextUpdatedSince = at(1);
    await db
      .update(socialAccounts)
      .set({
        messages_since: at(5),
        messages_place: JSON.stringify({
          cursor: "gone",
          back_to: at(90),
          began: at(60),
          failed: 0,
        }),
      })
      .where(eq(socialAccounts.account_id, s.account_id));
    const real = service.fetch;
    let refused = 0;
    const { createPostingServiceClient } = await import("../posting-service/client");
    const report = await sweepSocialAccount({
      accountRowId: (await s.row()).id,
      now: NOW,
      client: createPostingServiceClient({
        fetch: async (url, init) => {
          if (!String(url).includes("cursor=gone")) return real(url, init);
          refused += 1;
          return {
            status: 400,
            header: () => null,
            text: async () => JSON.stringify({ error: { code: "invalid_cursor", message: "x" } }),
          };
        },
        sleep: async () => undefined,
        key: () => "k",
      }),
    });
    expect(refused).toBe(1);
    expect(report.stopped).toBeNull();
    expect(await words(s)).toEqual(["Older?"]);
    const asked = service.sent("GET", /\/messages$/).map((c) => c.path);
    expect(asked.some((p) => p.includes(older.c.id))).toBe(true);
    expect(asked.some((p) => p.includes(newer.c.id))).toBe(false);
    expect((await s.row()).messages_place).toBeNull();
  });

  it("one nobody answers about is tried in three runs, then passed; the next ones are read", async () => {
    const s = await business();
    await sweep(s);
    const stuck = await s.conversation({ words: "Stuck?", at: at(60) });
    const fine = await s.conversation({ words: "Fine?", at: at(50) });
    await db.delete(socialThreads).where(eq(socialThreads.profile_id, s.profile_id));
    await db
      .update(socialAccounts)
      .set({ messages_since: at(70) })
      .where(eq(socialAccounts.account_id, s.account_id));
    service.state.nextUpdatedSince = at(1);
    service.state.downAt = {
      at: new RegExp(`/conversations/${stuck.c.id}/`),
      status: 502,
      code: "platform_api_error",
    };
    for (const failed of [1, 2]) {
      expect((await sweep(s)).stopped).toBe("no_answer");
      const row = await s.row();
      expect(row.messages_failed).toBe(failed);
      expect(Date.parse(row.messages_since!)).toBe(Date.parse(at(70)));
      expect(await words(s)).toEqual([]);
    }
    expect((await sweep(s)).stopped).toBeNull();
    expect(await words(s)).toEqual(["Fine?"]);
    expect((await s.row()).messages_failed).toBe(0);
    expect(fine.c.messages).toHaveLength(1);
    // Nothing of it is held back when somebody writes in it again and it can be read.
    service.state.downAt = null;
    await stuck.write("Hello?", { at: at(0), unheard: true });
    await sweep(s);
    expect(await words(s)).toEqual(["Fine?", "Hello?", "Stuck?"]);
  });

  it("while none of them can be read, none is passed for good", async () => {
    const s = await business();
    await sweep(s);
    for (const n of [60, 50, 40, 30, 20]) await s.conversation({ words: `At ${n}?`, at: at(n) });
    await db.delete(socialThreads).where(eq(socialThreads.profile_id, s.profile_id));
    await db
      .update(socialAccounts)
      .set({ messages_since: at(70) })
      .where(eq(socialAccounts.account_id, s.account_id));
    service.state.nextUpdatedSince = at(1);
    service.state.downAt = { at: /\/messages$/, status: 503, code: null };
    for (let run = 0; run < 6; run += 1) expect((await sweep(s)).stopped).toBe("no_answer");
    service.state.downAt = null;
    await sweep(s);
    expect(await words(s)).toHaveLength(5);
  });

  it("how many a run may pass, and a stored place that is nonsense", () => {
    expect([0, 1, 2, 3, 4, 40].map(mayPass)).toEqual([0, 0, 1, 2, SWEEP.passed, SWEEP.passed]);
    const began = NOW.toISOString();
    expect(messagesPlaceFrom(JSON.stringify({ began, back_to: at(5) }))).toEqual({
      cursor: null,
      back_to: at(5),
      began,
      failed: 0,
    });
    for (const bad of [null, "", "x", "null", "{}", '{"began":"never"}']) {
      expect(messagesPlaceFrom(bad)).toBeNull();
    }
  });

  it("one an event brought in, and nothing since, isn't read again", async () => {
    const s = await business();
    await s.conversation({ words: "Hello?", at: at(60) });
    await sweep(s);
    expect(service.sent("GET", "/conversations")).toHaveLength(1);
    expect(service.sent("GET", /\/messages$/)).toEqual([]);
    expect((await s.tickets())[0]!.status).toBe("open");
  });
});

describe("what ends a run", () => {
  it("one account is checked by one run at a time", async () => {
    const s = await business();
    await db
      .update(socialAccounts)
      .set({ sweep_claimed_until: later(1).toISOString() })
      .where(eq(socialAccounts.account_id, s.account_id));
    expect((await sweep(s)).stopped).toBe("taken");
    expect(service.calls).toEqual([]);
    expect((await sweep(s, later(2))).stopped).toBeNull();
  });

  it("no answer, too many calls, or signed out there: it says which, and files nothing half", async () => {
    const s = await business();
    await s.comment({ words: "Are you open?", at: at(60), unheard: true });
    service.state.down = { status: 503, code: null };
    expect((await sweep(s)).stopped).toBe("no_answer");
    expect((await s.row()).last_sweep_at).toBeNull();
    service.state.down = { status: 429, code: "rate_limited" };
    expect((await sweep(s)).stopped).toBe("busy");
    // The platform's own "too many" is about this account, not about everybody.
    service.state.down = { status: 429, code: "platform_api_error" };
    expect((await sweep(s)).stopped).toBe("no_answer");
    expect((await s.row()).last_sweep_at).toBeNull();
    service.state.down = { status: 403, code: "account_disconnected" };
    expect((await sweep(s, later(1))).stopped).toBe("sign_in_ended");
    const [c] = await db
      .select()
      .from(connections)
      .where(eq(connections.id, s.connected.instagram!.connection_id));
    expect(c!.status).not.toBe("connected");
    service.state.down = null;
    expect((await sweep(s, later(2))).stopped).toBe("not_connected");
    expect(await s.lines()).toEqual([]);
  });

  it("what was given counts as read only once the service named it", async () => {
    const s = await business();
    const unread = () =>
      db
        .update(socialAccounts)
        .set({ areas_read_at: null })
        .where(eq(socialAccounts.account_id, s.account_id));
    await unread();
    s.connected.instagram!.account.granted = null;
    await sweep(s);
    expect((await s.row()).areas_read_at).toBeNull();
    s.connected.instagram!.account.granted = {
      posting: "granted",
      analytics: "granted",
      comments: "granted",
      messaging: "granted",
    };
    await sweep(s, later(1));
    expect(Date.parse((await s.row()).areas_read_at!)).toBe(later(1).getTime());
  });

  it("only what was given is read", async () => {
    const s = await business({ areas: ["posting", "analytics"] });
    await sweep(s);
    expect(service.calls.filter((c) => /comments|conversations/.test(c.path))).toEqual([]);
  });

  const ask = (businesses: readonly SocialBusiness[], clock?: () => number) =>
    runSocialSweep({
      client: service.client,
      accountIds: businesses.map((b) => b.account_id),
      now: NOW,
      ...(clock ? { clock } : {}),
    });
  const four = async () => {
    const all: SocialBusiness[] = [];
    for (let i = 0; i < 4; i += 1) {
      const b = await business();
      await b.comment({ words: "Are you open?", at: at(60), unheard: true });
      all.push(b);
    }
    return all;
  };

  it("one business's broken account doesn't stop the others", async () => {
    const [a, b] = (await four()) as [SocialBusiness, SocialBusiness];
    service.state.downFor.set(a.there.id, { status: 503, code: null });
    expect(await ask([a, b])).toMatchObject({ accounts: 2, checked: 1, failed: 1, left: 0 });
    expect(await words(a)).toEqual([]);
    expect(await words(b)).toEqual(["Are you open?"]);
    expect((await a.row()).last_sweep_at).toBeNull();
    // Its platform's own limit is its own too.
    service.state.downFor.set(a.there.id, { status: 429, code: "platform_api_error" });
    expect(await ask([a, b])).toMatchObject({ checked: 1, failed: 1, left: 0 });
  });

  it("three in a row without an answer end the run, and the next one begins with the rest", async () => {
    const all = await four();
    const last = all[3]!;
    for (const b of all.slice(0, 3)) {
      service.state.downFor.set(b.there.id, { status: 503, code: null });
      // Asked for again all the time: that doesn't bring it before the rest either.
      await db
        .update(socialAccounts)
        .set({ reread_asked_at: at(1) })
        .where(eq(socialAccounts.account_id, b.account_id));
    }
    expect(await ask(all)).toMatchObject({ checked: 0, failed: 3, left: 1 });
    expect(await words(last)).toEqual([]);
    expect(await ask(all)).toMatchObject({ checked: 1, failed: 3, left: 0 });
    expect(await words(last)).toEqual(["Are you open?"]);
  });

  it.each([
    { status: 429, code: "rate_limited" },
    { status: 402, code: "payment_required" },
  ])("what is the same for everybody ends it at the first: %j", async (down) => {
    const [a, b] = (await four()) as [SocialBusiness, SocialBusiness];
    service.state.downFor.set(a.there.id, down);
    expect(await ask([a, b])).toMatchObject({ checked: 0, failed: 1, left: 1 });
    expect(await words(b)).toEqual([]);
  });

  it("no call is made once the run's time is nearly over", async () => {
    const [a] = (await four()) as [SocialBusiness];
    const before = service.calls.length;
    let asked = 0;
    // Begun in time; then the clock jumps.
    await ask([a], () => ((asked += 1) <= 2 ? 0 : SWEEP.last_call_ms + 1));
    expect(service.calls).toHaveLength(before);
    await ask([a], () => 0);
    expect(service.calls.length).toBeGreaterThan(before);
  });

  it("the whole run checks the accounts it is asked about, and answers only numbers", async () => {
    const s = await business();
    const c = await s.comment({ words: "MARKER are you open?", at: at(60), unheard: true });
    const run = await runSocialSweep({
      client: service.client,
      accountIds: [s.account_id],
      now: NOW,
    });
    expect(run).toMatchObject({ accounts: 1, checked: 1, failed: 0, filed: 1 });
    expect(JSON.stringify(run)).not.toContain("MARKER");
    expect(JSON.stringify(run)).not.toContain(c.id);
  });
});

describe("what is kept, and for how long", () => {
  const age = async (threadId: string, days: number) => {
    const then = new Date(NOW.getTime() - days * 86_400_000).toISOString();
    await db
      .update(socialThreads)
      .set({ last_in_at: then, last_out_at: null, created_at: then })
      .where(eq(socialThreads.id, threadId));
  };
  const there = async (id: string) =>
    (await db.select().from(socialThreads).where(eq(socialThreads.id, id))).length === 1;
  const close = (threadId: string) =>
    db
      .update(supportTickets)
      .set({ status: "answered" })
      .where(eq(supportTickets.social_thread_id, threadId));

  it("answered ones go when their time is over, with what Lex kept of them; open ones stay", async () => {
    const s = await business();
    await s.comment({ words: "One?", at: at(60) });
    await s.conversation({ words: "Two?", at: at(60) });
    await s.comment({ words: "🔥", at: at(60) });
    const all = await s.threads();
    const comment = all.find((t) => t.kind === "comment" && t.set_aside === null)!;
    const message = all.find((t) => t.kind === "message")!;
    const aside = all.find((t) => t.set_aside !== null)!;
    await db.insert(assistantChanges).values({
      profile_id: s.profile_id,
      owner_utterance_id: crypto.randomUUID(),
      kind: SHOWN_ANSWER_ROW,
      status: "applied",
      summary: "Your answer",
      link: "/support",
      payload: { reply_id: crypto.randomUUID(), draft: { exact: { text: "Yes." } } },
    });
    await age(comment.id, SOCIAL_KEEP.comments - 1);
    await age(message.id, SOCIAL_KEEP.messages - 1);
    await age(aside.id, SOCIAL_KEEP.set_aside - 1);
    await close(comment.id);
    await close(message.id);
    await cleanSocial(NOW);
    for (const t of [comment, message, aside]) expect(await there(t.id)).toBe(true);
    await age(comment.id, SOCIAL_KEEP.comments + 1);
    await age(message.id, SOCIAL_KEEP.messages + 1);
    await age(aside.id, SOCIAL_KEEP.set_aside + 1);
    await db
      .update(supportTickets)
      .set({ status: "open" })
      .where(eq(supportTickets.social_thread_id, comment.id));
    await cleanSocial(NOW);
    expect(await there(comment.id)).toBe(true);
    expect(await there(message.id)).toBe(false);
    expect(await there(aside.id)).toBe(false);
    expect(
      await db.select().from(socialMessages).where(eq(socialMessages.thread_id, message.id)),
    ).toEqual([]);
    expect(
      await db.select().from(assistantChanges).where(eq(assistantChanges.profile_id, s.profile_id)),
    ).toEqual([]);
  });

  it("after disconnecting, what people wrote goes once the days are over, open or not", async () => {
    const s = await business();
    await s.comment({ words: "Still open?", at: at(60) });
    const [thread] = await s.threads();
    await age(thread!.id, SOCIAL_KEEP.disconnected + 5);
    // Still connected: an open one stays, whatever its age.
    await cleanSocial(NOW);
    expect(await there(thread!.id)).toBe(true);
    await db.delete(socialAccounts).where(eq(socialAccounts.account_id, s.account_id));
    const ended = (days: number) =>
      db
        .update(connections)
        .set({
          status: "disconnected",
          disconnected_at: new Date(NOW.getTime() - days * 86_400_000).toISOString(),
        })
        .where(eq(connections.id, s.connected.instagram!.connection_id));
    await ended(SOCIAL_KEEP.disconnected - 1);
    await cleanSocial(NOW);
    expect(await there(thread!.id)).toBe(true);
    await ended(SOCIAL_KEEP.disconnected + 1);
    await cleanSocial(NOW);
    expect(await there(thread!.id)).toBe(false);
  });

  it("the list of events goes too", async () => {
    const [old, fresh] = [`wh-old-${crypto.randomUUID()}`, `wh-new-${crypto.randomUUID()}`];
    const then = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
    await db.insert(socialEvents).values([
      { webhook_id: old, type: "test", outcome: "test", received_at: then(SOCIAL_KEEP.events + 1) },
      { webhook_id: fresh, type: "test", outcome: "test", received_at: then(1) },
    ]);
    await cleanSocial(NOW);
    const left = async (id: string) =>
      (await db.select().from(socialEvents).where(eq(socialEvents.webhook_id, id))).length;
    expect(await left(old)).toBe(0);
    expect(await left(fresh)).toBe(1);
    await db.delete(socialEvents).where(eq(socialEvents.webhook_id, fresh));
  });
});
