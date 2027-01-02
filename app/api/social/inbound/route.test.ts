// What the posting service sends about comments and messages (TASKS-TEDI
// 190): every answer of the route, one sample of each type as the service's
// documentation shapes it, and whose account an event may speak for.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../../db";
import {
  socialAccounts,
  socialErasures,
  socialEvents,
  socialMessages,
  socialPosts,
} from "../../../../db/schema";
import { eraseTicket } from "../../../../lib/crm/contacts";
import { signWebhook } from "../../../../lib/support/inbound";
import { readSocialEvent } from "../../../../lib/support/social-event";
import type { SocialBusiness } from "../../../../lib/support-desk/social-fixture";
import {
  cleanUpSocial,
  minutesAgo,
  person,
  socialBusiness,
  useFake,
} from "../../../../lib/support-desk/social-fixture";

const told = vi.hoisted(() => [] as { ticketId: string }[]);
vi.mock("../../../../lib/support/notify-owner", () => ({
  notifyOwnerOfEmailTicket: async (a: { ticketId: string }) => {
    told.push(a);
    return "sent";
  },
}));
const { POST } = await import("./route");

const SECRET = `whsec_${Buffer.from("a test secret of some length").toString("base64")}`;
const seen: string[] = [];
let a: SocialBusiness;
let b: SocialBusiness;
beforeAll(async () => {
  a = await socialBusiness();
  b = await socialBusiness({ service: a.service });
  useFake(() => a.service);
});
beforeEach(() => {
  process.env.ZERNIO_WEBHOOK_SECRET = SECRET;
  told.length = 0;
});
afterAll(async () => {
  for (const id of seen) await db.delete(socialEvents).where(eq(socialEvents.webhook_id, id));
  await cleanUpSocial();
});

type Json = Record<string, unknown>;
const ask = (
  body: unknown,
  over: { id?: string; at?: number; secret?: string; signature?: string; length?: string } = {},
) => {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const id = over.id ?? `wh_${crypto.randomUUID()}`;
  seen.push(id);
  const at = String(over.at ?? Math.floor(Date.now() / 1000));
  return POST(
    new NextRequest("https://app.test/api/social/inbound", {
      method: "POST",
      body: raw,
      headers: {
        "webhook-id": id,
        "webhook-timestamp": at,
        "webhook-signature": over.signature ?? signWebhook(raw, id, at, over.secret ?? SECRET),
        ...(over.length ? { "content-length": over.length } : {}),
      },
    }),
  );
};
const outcome = async (r: Response) => ((await r.json()) as { outcome: string }).outcome;
const eventRow = async (id: string) =>
  (await db.select().from(socialEvents).where(eq(socialEvents.webhook_id, id)))[0];

/** No `data.account`, as the service sends it: whose it is stands in the ids. */
const comment = (s: SocialBusiness, over: Json = {}, object: Json = {}) => ({
  id: "evt",
  type: "comment.received",
  createdAt: new Date().toISOString(),
  data: {
    object: {
      id: `${s.there.id}:post-9:${crypto.randomUUID().slice(0, 8)}`,
      parentId: null,
      message: "Do you open on Monday?",
      createdTime: minutesAgo(2),
      from: { ...person(), isOwner: false },
      isHidden: false,
      url: "https://posts.test/c",
      ...object,
    },
    post: { platformPostId: "post-9", content: "Autumn", permalink: "https://posts.test/9" },
    profile: { externalId: s.account_id },
  },
  ...over,
});
const message = (s: SocialBusiness, type: string, object: Json = {}, over: Json = {}) => ({
  id: "evt",
  type,
  createdAt: new Date().toISOString(),
  data: {
    object: {
      id: `mid-${crypto.randomUUID().slice(0, 8)}`,
      accountId: s.there.id,
      conversationId: "conv-route",
      direction: "incoming",
      message: "Can I come by today?",
      sentAt: minutesAgo(2),
      attachments: [],
      ...object,
    },
    conversation: { id: "conv-route", participantId: "person-route", contactId: "contact-route" },
    sender: { id: "person-route", name: "Zsuzsi Markerova", username: "handle_route" },
    profile: { externalId: s.account_id },
  },
  ...over,
});

describe("who may speak", () => {
  it("with no secret set, everything is refused and nothing is read", async () => {
    delete process.env.ZERNIO_WEBHOOK_SECRET;
    const id = `wh_${crypto.randomUUID()}`;
    expect((await ask(comment(a), { id })).status).toBe(503);
    expect(await eventRow(id)).toBeUndefined();
  });

  it("unsigned, signed by another or old is a 401; a word of it is never filed or logged", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const body = comment(a, {}, { message: "MARKER-unsigned" });
    for (const over of [
      { signature: "v1,bm90LWl0" },
      { signature: "" },
      { secret: `whsec_${Buffer.from("another").toString("base64")}` },
      { at: Math.floor(Date.now() / 1000) - 3600 },
    ]) {
      const id = `wh_${crypto.randomUUID()}`;
      expect((await ask(body, { ...over, id })).status).toBe(401);
      expect(await eventRow(id)).toBeUndefined();
    }
    expect(JSON.stringify(warned.mock.calls)).not.toContain("MARKER");
    warned.mockRestore();
  });

  it("too large is a 413, and signed nonsense a 400", async () => {
    expect((await ask(comment(a), { length: String(300 * 1024) })).status).toBe(413);
    expect((await ask(`"${"x".repeat(257 * 1024)}"`)).status).toBe(413);
    expect((await ask("{not json")).status).toBe(400);
  });
});

describe("what it files", () => {
  it("a comment becomes a ticket, its owner is told, and the same delivery again does nothing", async () => {
    const id = `wh_${crypto.randomUUID()}`;
    const body = comment(a);
    const first = await ask(body, { id });
    expect(first.status).toBe(200);
    expect(await outcome(first)).toBe("filed");
    expect(told).toHaveLength(1);
    expect(await eventRow(id)).toMatchObject({ outcome: "filed", account_id: a.account_id });
    expect(await outcome(await ask(body, { id }))).toBe("again");
    // And under a new delivery id: the comment itself is known.
    expect(await outcome(await ask(body))).toBe("seen");
    expect(told).toHaveLength(1);
    const service_id = body.data.object.id;
    const rows = await db
      .select()
      .from(socialMessages)
      .where(eq(socialMessages.service_id, service_id));
    expect(rows).toHaveLength(1);
  });

  it("two at once file one line", async () => {
    const body = comment(a);
    const both = await Promise.all([ask(body), ask(body)]);
    expect((await Promise.all(both.map(outcome))).sort()).toEqual(["filed", "seen"]);
  });

  it("a message, its edit, the answer from the app and its deletion", async () => {
    const first = message(a, "message.received");
    expect(await outcome(await ask(first))).toBe("filed");
    const id = first.data.object.id as string;
    expect(
      await outcome(await ask(message(a, "message.edited", { id, message: "Can I come at six?" }))),
    ).toBe("seen");
    const [line] = await db.select().from(socialMessages).where(eq(socialMessages.service_id, id));
    expect(line).toMatchObject({ words: "Can I come at six?", person_name: "Zsuzsi Markerova" });
    const out = message(a, "message.sent", {
      direction: "outgoing",
      message: "Yes.",
      sentAt: minutesAgo(1),
    });
    expect(await outcome(await ask(out))).toBe("own");
    expect(await outcome(await ask(message(a, "message.deleted", { id, message: null })))).toBe(
      "filed",
    );
    const [gone] = await db.select().from(socialMessages).where(eq(socialMessages.service_id, id));
    expect(gone!.words).toBe("");
    expect(await outcome(await ask(message(a, "message.failed", { id: out.data.object.id })))).toBe(
      "filed",
    );
  });

  it("a shortened one files no half words: the account is read again", async () => {
    for (const body of [comment(a), message(a, "message.received")]) {
      await db
        .update(socialAccounts)
        .set({ reread_asked_at: null })
        .where(eq(socialAccounts.account_id, a.account_id));
      expect(await outcome(await ask({ ...body, dataTruncated: true }))).toBe("truncated");
      expect((await a.row()).reread_asked_at).not.toBeNull();
      expect(
        await db
          .select()
          .from(socialMessages)
          .where(eq(socialMessages.service_id, body.data.object.id as string)),
      ).toEqual([]);
    }
    // Shortened so far that only the business is named.
    await db
      .update(socialAccounts)
      .set({ reread_asked_at: null })
      .where(eq(socialAccounts.account_id, a.account_id));
    const bare = {
      type: "message.received",
      dataTruncated: true,
      data: { profile: { externalId: a.account_id } },
    };
    expect(await outcome(await ask(bare))).toBe("truncated");
    expect((await a.row()).reread_asked_at).not.toBeNull();
    expect(await outcome(await ask({ ...bare, data: { profile: { externalId: "x" } } }))).toBe(
      "not_ours",
    );
  });

  it("an account's own news only has it looked at again", async () => {
    const { service_profile_id } = await a.row();
    for (const type of ["account.disconnected", "account.permissions_changed"]) {
      await db
        .update(socialAccounts)
        .set({ areas_read_at: new Date().toISOString() })
        .where(eq(socialAccounts.account_id, a.account_id));
      const body = { type, data: { object: { id: a.there.id, profileId: service_profile_id } } };
      expect(await outcome(await ask(body))).toBe("filed");
      const row = await a.row();
      expect(row.areas_read_at).toBeNull();
      // Nobody is signed out on a stranger's word.
      expect(row.areas).toMatchObject({ comments: "granted" });
    }
    const other = { object: { id: a.there.id, profileId: "another-profile" } };
    expect(await outcome(await ask({ type: "account.disconnected", data: other }))).toBe(
      "not_ours",
    );
  });

  it("a test, and a type ScaleX doesn't use, are taken and file nothing", async () => {
    expect(await outcome(await ask({ type: "webhook.test", data: {} }))).toBe("test");
    expect(await outcome(await ask({ ...comment(a), test: true }))).toBe("test");
    expect(await outcome(await ask({ type: "post.published", data: {} }))).toBe("ignored");
    expect(await outcome(await ask([1, 2]))).toBe("ignored");
  });
});

describe("whose it is", () => {
  it("an account nobody connected, and a comment under an ad, are nobody's", async () => {
    const nobody = comment(a, {}, { id: "acc_unknown:post:1" });
    expect(await outcome(await ask(nobody))).toBe("not_ours");
    // Under an ad the first part is the ad's id.
    const ad = comment(a, {}, { id: `120210000000:post-9:5` });
    expect(await outcome(await ask(ad))).toBe("not_ours");
    expect(told).toEqual([]);
  });

  it("one business named beside another's account files nothing for either", async () => {
    const body = comment(a);
    body.data.profile.externalId = b.account_id;
    const id = `wh_${crypto.randomUUID()}`;
    expect(await outcome(await ask(body, { id }))).toBe("not_ours");
    expect(await eventRow(id)).toMatchObject({ outcome: "not_ours", account_id: null });
    expect(await b.lines()).toEqual([]);
    const rows = await db
      .select()
      .from(socialMessages)
      .where(eq(socialMessages.service_id, body.data.object.id));
    expect(rows).toEqual([]);
    // Each one's own event goes to its own.
    expect(await outcome(await ask(comment(b)))).toBe("filed");
    expect(await b.lines()).toHaveLength(1);
  });

  it("what was erased doesn't come back with a late event", async () => {
    const m = message(b, "message.received");
    expect(await outcome(await ask(m))).toBe("filed");
    const ticket = (await b.tickets()).find((t) => t.reason === "messaged")!;
    await eraseTicket(b.account_id, ticket.id);
    expect(await outcome(await ask(m))).toBe("erased");
    const older = message(b, "message.sent", {
      direction: "outgoing",
      message: "See you, Zsuzsi",
      sentAt: minutesAgo(3),
    });
    expect(await outcome(await ask(older))).toBe("erased");
    const kept = await db
      .select()
      .from(socialErasures)
      .where(eq(socialErasures.account_id, b.account_id));
    expect(JSON.stringify(kept.map((k) => k.hash))).not.toMatch(/person-route|conv-route/);
  });
});

describe("read, without a database", () => {
  it("what is odd in it is left out, never guessed", () => {
    expect(readSocialEvent(null)).toEqual({ kind: "ignored" });
    expect(readSocialEvent({ type: "comment.received", data: { object: {} } })).toMatchObject({
      account: null,
      what: { do: "nothing" },
    });
    const odd = comment(a, {}, { url: "javascript:alert(1)", from: "x", isHidden: "yes" });
    const read = readSocialEvent(odd);
    if (read.kind !== "ours_to_find" || read.what.do !== "file") throw new Error("not filed");
    expect(read.what.item).toMatchObject({ url: null, from: { id: null, name: null } });
    expect(read.what.item).not.toHaveProperty("hidden");
    // Words of something taken back are never kept, whoever's it was.
    expect(
      readSocialEvent(message(a, "message.sent", { isDeleted: true, message: "secret" })),
    ).toMatchObject({ what: { do: "forget" } });
  });

  it("a shortened comment marks its post to be read again", async () => {
    const body = comment(a);
    await db.insert(socialPosts).values({
      account_id: a.account_id,
      profile_id: a.profile_id,
      service_account_id: a.there.id,
      platform_post_id: "post-9",
      count_seen: 4,
      count_read: 4,
    });
    await ask({ ...body, dataTruncated: true });
    const [post] = await db
      .select()
      .from(socialPosts)
      .where(eq(socialPosts.service_account_id, a.there.id));
    expect(post!.count_read).toBeNull();
  });
});
