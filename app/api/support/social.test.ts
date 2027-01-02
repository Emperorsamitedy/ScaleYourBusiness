// The owner's screen and its presses for comments and messages (TASKS-TEDI
// 190): what the list and a thread say, who may do what, and that one
// business never sees or touches another's.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../../../lib/auth/role-actions";

const door = vi.hoisted(() => ({ now: null as object | null }));
vi.mock("../../../lib/auth/access", () => ({
  resolveAccess: async () => door.now,
  matchingSession: async () => (door.now as { session?: object } | null)?.session ?? null,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
  headers: async () => new Headers(),
}));

import { db } from "../../../db";
import { supportReplies } from "../../../db/schema";
import type { FakePostingService } from "../../../lib/posting-service/fake";
import { fakePostingService } from "../../../lib/posting-service/fake";
import type { SocialBusiness } from "../../../lib/support-desk/social-fixture";
import {
  cleanUpSocial,
  minutesAgo,
  person,
  socialBusiness,
  useFake,
} from "../../../lib/support-desk/social-fixture";
import { ANSWER_HELD, MAYBE_ANSWERED, WROTE_AGAIN } from "../../../lib/support-desk/social-rules";
import { GET, POST } from "./route";

let service: FakePostingService = fakePostingService();
beforeAll(() => useFake(() => service));
beforeEach(() => {
  service = fakePostingService();
});
afterAll(cleanUpSocial);

const as = (s: SocialBusiness, role: Role = "owner") => {
  door.now = {
    profile_id: s.profile_id,
    account_id: s.account_id,
    owned: true,
    session: { account_id: s.account_id, user_id: s.user_id, email: "o@test.local", role },
  };
};
type Json = Record<string, unknown>;
const get = async (query = ""): Promise<Json> =>
  (await (await GET(new NextRequest(`http://localhost:3000/api/support${query}`))).json()) as Json;
const post = async (body: Json): Promise<{ status: number; body: Json }> => {
  const r = await POST(
    new NextRequest("http://localhost:3000/api/support", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" },
    }),
  );
  return { status: r.status, body: (await r.json()) as Json };
};

describe("what the screen is given", () => {
  it("the list, the thread with both sides, and what needed no answer", async () => {
    const s = await socialBusiness({ service });
    as(s);
    const who = person("Zsuzsi Markerova");
    const c = await s.comment({ words: "Are you open?", from: who });
    await s.comment({ words: "🔥", post: "p2" });
    const list = await get();
    expect(list.tickets).toMatchObject([
      {
        channel: "social",
        reason: "commented",
        from: "Zsuzsi Markerova",
        social: { platform: "instagram", kind: "comment", post_words: "The post" },
      },
    ]);
    expect(list.set_aside).toHaveLength(1);
    const id = (list.tickets as Json[])[0]!.id as string;
    const { social, reachable } = (await get(`?ticket=${id}`)) as {
      social: Json;
      reachable: boolean;
    };
    expect(reachable).toBe(true);
    expect(social).toMatchObject({ held: null, problem: null, max: 1000, answer_until: null });
    expect(social.lines).toMatchObject([
      { direction: "in", from: "Zsuzsi Markerova", words: "Are you open?", hidden: false },
    ]);
    // No id of the person or of the platform goes to the browser.
    expect(JSON.stringify([list, social])).not.toContain(who.id);
    expect(JSON.stringify([list, social])).not.toContain(c.id);
  });

  it("a message says until when; one held says why there is no button", async () => {
    const s = await socialBusiness({ service });
    as(s);
    await s.conversation({ words: "Can I come at six?" });
    const [t] = await s.tickets();
    const { social } = (await get(`?ticket=${t!.id}`)) as { social: Json };
    expect(Date.parse(social.answer_until as string)).toBeGreaterThan(Date.now());
    const watched = await socialBusiness({ service, mode: "watching" });
    as(watched);
    await watched.conversation({ words: "Can I come at six?" });
    const [w] = await watched.tickets();
    const held = ((await get(`?ticket=${w!.id}`)) as { social: Json }).social;
    expect(typeof held.held).toBe("string");
  });
});

describe("the presses", () => {
  it("writes, approves what was on the screen and sends it", async () => {
    const s = await socialBusiness({ service });
    as(s);
    const m = await s.conversation({ words: "Can I come at six?" });
    const [t] = await s.tickets();
    const seen = ((await get(`?ticket=${t!.id}`)) as { social: Json }).social.last_in_id;
    const saved = await post({ action: "save_reply", ticket_id: t!.id, body: "Yes." });
    const reply_id = saved.body.reply_id;
    // A page that doesn't say what it showed, or showed something older, approves nothing.
    expect((await post({ action: "approve_reply", reply_id, body: "Yes." })).status).toBe(409);
    await m.write("No, seven!", { at: minutesAgo(1) });
    expect(await post({ action: "approve_reply", reply_id, body: "Yes.", seen })).toEqual({
      status: 409,
      body: { error: WROTE_AGAIN },
    });
    const now = ((await get(`?ticket=${t!.id}`)) as { social: Json }).social.last_in_id;
    expect(
      (await post({ action: "approve_reply", reply_id, body: "Yes.", seen: now })).body,
    ).toEqual({ status: "sent", note: null });
    expect(s.sent()).toHaveLength(1);
  });

  it("while answers are held, none is approved", async () => {
    const s = await socialBusiness({ service, mode: "watching" });
    as(s);
    await s.comment({ words: "Are you open?" });
    const [t] = await s.tickets();
    const saved = await post({ action: "save_reply", ticket_id: t!.id, body: "Yes." });
    const seen = (await s.lines())[0]!.id;
    const out = await post({
      action: "approve_reply",
      reply_id: saved.body.reply_id,
      body: "Yes.",
      seen,
    });
    expect(out).toEqual({ status: 409, body: { error: ANSWER_HELD } });
  });

  it("hides and shows, opens what was set aside, and erases a person", async () => {
    const s = await socialBusiness({ service });
    as(s);
    const c = await s.comment({ words: "Terrible place." });
    const [line] = await s.lines();
    const hide = (action: string) => post({ action, message_id: line!.id });
    expect((await hide("hide_comment")).body).toEqual({ done: true, note: null });
    expect(service.comments.find((x) => x.id === c.id)!.isHidden).toBe(true);
    expect((await hide("show_comment")).body).toEqual({ done: true, note: null });
    await s.comment({ words: "🔥", post: "p2" });
    const aside = (await s.threads()).find((t) => t.set_aside === "no_words")!;
    const opened = await post({ action: "open_set_aside", thread_id: aside.id });
    expect(typeof opened.body.ticket_id).toBe("string");
    expect((await get()).set_aside).toEqual([]);
    expect((await hide("erase_person")).body).toEqual({ erased: true });
    expect((await s.lines()).some((l) => l.id === line!.id)).toBe(false);
  });

  it('"It isn\'t there": not in the first minute, then it is not sent; never for another business', async () => {
    const s = await socialBusiness({ service });
    const other = await socialBusiness({ service });
    as(s);
    await s.comment({ words: "Are you open?" });
    const [t] = await s.tickets();
    const saved = await post({ action: "save_reply", ticket_id: t!.id, body: "Yes." });
    const reply_id = saved.body.reply_id as string;
    const press = () => post({ action: "not_there", reply_id });
    // A draft isn't on its way.
    expect((await press()).status).toBe(404);
    const claimed = (at: string) =>
      db
        .update(supportReplies)
        .set({
          status: "sending",
          claimed_at: at,
          approved_by: s.user_id,
          approved_at: at,
          sent_text: "Yes.",
          sent_text_sha256: "0".repeat(64),
        })
        .where(eq(supportReplies.id, reply_id));
    await claimed(new Date().toISOString());
    expect(await press()).toEqual({ status: 409, body: { error: MAYBE_ANSWERED } });
    await claimed(minutesAgo(5));
    as(other);
    expect((await press()).status).toBe(404);
    as(s);
    expect(await press()).toEqual({ status: 200, body: { status: "failed" } });
    expect(s.sent()).toEqual([]);
  });

  it("needs the role it says, and every field it needs", async () => {
    const s = await socialBusiness({ service });
    await s.comment({ words: "Are you open?" });
    const [line] = await s.lines();
    as(s, "viewer");
    for (const action of ["hide_comment", "show_comment", "open_set_aside", "not_there"]) {
      expect((await post({ action, message_id: line!.id })).status, action).toBe(403);
    }
    as(s, "manager");
    expect((await post({ action: "erase_person", message_id: line!.id })).status).toBe(403);
    as(s);
    for (const action of ["hide_comment", "open_set_aside", "not_there", "erase_person"]) {
      expect((await post({ action })).status, action).toBe(422);
    }
    expect(await s.lines()).toHaveLength(1);
    expect(service.calls.filter((x) => x.method !== "GET")).toEqual([]);
  });

  it("another business's comment, thread and answer aren't there", async () => {
    const [a, b] = [await socialBusiness({ service }), await socialBusiness({ service })];
    await b.comment({ words: "MARKER are you open?" });
    const [line] = await b.lines();
    const [ticket] = await b.tickets();
    as(a);
    expect(JSON.stringify(await get())).not.toContain("MARKER");
    expect((await get(`?ticket=${ticket!.id}`)).error).toBeTypeOf("string");
    expect((await post({ action: "hide_comment", message_id: line!.id })).body.done).toBe(false);
    expect((await post({ action: "erase_person", message_id: line!.id })).status).toBe(404);
    expect((await post({ action: "open_set_aside", thread_id: line!.thread_id })).status).toBe(404);
    expect(
      (await post({ action: "save_reply", ticket_id: ticket!.id, body: "Hello" })).status,
    ).toBe(404);
    expect(await b.lines()).toHaveLength(1);
    expect(service.calls.filter((x) => x.method !== "GET")).toEqual([]);
  });
});
