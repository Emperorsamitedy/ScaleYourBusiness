// What the posting service tells ScaleX about comments and messages, read —
// TASKS-TEDI 190. Stranger side (rule 21): a signed event carries a stranger's
// words, so this file finds whose account it is about, files it through
// ./social and does nothing else. It calls nobody and no model.
//
// Three things decide whose event it is: the account's id must be one a
// business connected, a business named beside it must be that account's own,
// and a comment under an ad stands under another id, so it is nobody's here.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { socialAccounts, socialEvents, socialPosts } from "../../db/schema";
import type { Filed, SocialAccount, SocialIn, SocialTx } from "./social";
import { fileSocial, forgetSocialWords, socialSendFailed } from "./social";
import { lockSupportWrites } from "./support-contact";

type Json = Record<string, unknown>;

const obj = (v: unknown): Json =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : {};
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Long enough for every platform's id; anything longer isn't one. */
const ID_MAX = 300;
const id = (v: unknown): string | null => {
  const s = text(v);
  return s !== null && s.length <= ID_MAX && !s.includes("\u0000") ? s : null;
};
const link = (v: unknown): string | null => {
  const s = text(v);
  return s !== null && s.length <= 2000 && /^https:\/\//i.test(s) ? s : null;
};

export const SOCIAL_EVENT_TYPES = [
  "comment.received",
  "comment.updated",
  "comment.deleted",
  "message.received",
  "message.sent",
  "message.edited",
  "message.deleted",
  "message.failed",
  "account.disconnected",
  "account.permissions_changed",
] as const;
export type SocialEventType = (typeof SOCIAL_EVENT_TYPES)[number];

export type SocialEvent =
  | { kind: "test" }
  | { kind: "ignored" }
  | {
      kind: "ours_to_find";
      type: SocialEventType;
      /** The account's id at the service, or null where the event doesn't name one. */
      account: string | null;
      /** The business the service keeps the account under: ScaleX's own id for it. */
      business: string | null;
      /** account.* only: the service's own id for the business. */
      service_profile: string | null;
      what:
        | { do: "file"; item: SocialIn }
        | { do: "forget"; item: { kind: "comment" | "message"; service_id: string } }
        | { do: "failed"; conversation_id: string; service_id: string; words: string }
        | { do: "look_again" }
        | { do: "reread"; platform_post_id: string | null }
        | { do: "nothing" };
    };

/** `{account}:{post}:{comment}`. Under an ad the first part is the ad. */
function commentParts(v: unknown): { account: string; post: string } | null {
  const parts = (id(v) ?? "").split(":");
  return parts.length === 3 && parts.every((p) => p !== "")
    ? { account: parts[0]!, post: parts[1]! }
    : null;
}

/** Pure: one event, in our words. Anything unexpected in it is left out, never guessed. */
export function readSocialEvent(body: unknown): SocialEvent {
  const event = obj(body);
  const type = text(event.type);
  if (event.test === true || type === "webhook.test") return { kind: "test" };
  if (type === null || !(SOCIAL_EVENT_TYPES as readonly string[]).includes(type)) {
    return { kind: "ignored" };
  }
  const data = obj(event.data);
  const o = obj(data.object);
  const parts = commentParts(o.id);
  const account = type.startsWith("account.")
    ? id(o.id)
    : type === "comment.deleted"
      ? (id(o.accountId) ?? parts?.account ?? null)
      : type.startsWith("comment.")
        ? (parts?.account ?? null)
        : id(o.accountId);
  const found = {
    kind: "ours_to_find" as const,
    type: type as SocialEventType,
    account,
    business: text(obj(data.profile).externalId),
    service_profile: type.startsWith("account.") ? id(o.profileId) : null,
  };
  if (type.startsWith("account.")) return { ...found, what: { do: "look_again" } };
  if (event.dataTruncated === true) {
    return { ...found, what: { do: "reread", platform_post_id: parts?.post ?? null } };
  }
  const service_id = id(o.id);
  if (service_id === null) return { ...found, what: { do: "nothing" } };
  const sent_at =
    text(o.sentAt) ?? text(o.createdTime) ?? text(o.createdAt) ?? text(event.createdAt) ?? "";
  // Also marked as one of ScaleX's own: the words of something taken back are never kept.
  const gone = type.endsWith(".deleted") || o.isDeleted === true;

  if (type.startsWith("comment.")) {
    if (gone) return { ...found, what: { do: "forget", item: { kind: "comment", service_id } } };
    const post = obj(data.post);
    const platform_post_id = id(post.platformPostId) ?? parts?.post ?? null;
    if (parts === null || platform_post_id === null) return { ...found, what: { do: "nothing" } };
    const from = obj(o.from);
    return {
      ...found,
      what: {
        do: "file",
        item: {
          kind: "comment",
          service_id,
          parent_id: id(o.parentId),
          post: {
            platform_post_id,
            words: text(post.content),
            url: link(post.permalink),
          },
          from: { id: id(from.id), name: text(from.name), handle: text(from.username) },
          own: from.isOwner === true,
          words: text(o.message) ?? "",
          sent_at,
          url: link(o.url),
          has_attachment: Object.keys(obj(o.attachment)).length > 0,
          ...(typeof o.isHidden === "boolean" ? { hidden: o.isHidden } : {}),
          edited_at: type === "comment.updated" ? text(event.createdAt) : null,
        },
      },
    };
  }

  if (gone) return { ...found, what: { do: "forget", item: { kind: "message", service_id } } };
  const conversation = obj(data.conversation);
  const conversation_id = id(o.conversationId) ?? id(conversation.id);
  if (conversation_id === null) return { ...found, what: { do: "nothing" } };
  const words = text(o.message) ?? "";
  if (type === "message.failed") {
    return { ...found, what: { do: "failed", conversation_id, service_id, words } };
  }
  const direction = o.direction === "outgoing" ? "out" : o.direction === "incoming" ? "in" : null;
  if (direction === null) return { ...found, what: { do: "nothing" } };
  const sender = obj(data.sender);
  return {
    ...found,
    what: {
      do: "file",
      item: {
        kind: "message",
        service_id,
        conversation_id,
        participant_id: id(conversation.participantId),
        contact_id: id(conversation.contactId),
        from:
          direction === "in"
            ? {
                id: id(sender.id) ?? id(o.senderId),
                name: text(sender.name) ?? text(o.senderName),
                handle: text(sender.username),
              }
            : null,
        direction,
        via_api: o.sentVia === "api",
        ...(type === "message.received" ? { elsewhere: obj(data.metadata).standby === true } : {}),
        words,
        sent_at,
        has_attachment: list(o.attachments).length > 0,
        edited_at: type === "message.edited" ? text(event.createdAt) : null,
      },
    },
  };
}

/* ── receiving ─────────────────────────────────────────────────────── */

export interface SocialReceived {
  /** What the event row says: a FileOutcome, or one of test, ignored, not_ours, truncated, again. */
  outcome: string;
  /** Somebody is waiting who wasn't before: the owner may be told. */
  waiting: { profile_id: string; ticket_id: string } | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every account of a business the service named, for an event that says no more than that. */
async function rereadAll(tx: SocialTx, business: string, now: Date): Promise<string | null> {
  if (!UUID_RE.test(business)) return null;
  const rows = await tx
    .update(socialAccounts)
    .set({ reread_asked_at: now.toISOString() })
    .where(eq(socialAccounts.account_id, business))
    .returning({ account_id: socialAccounts.account_id });
  return rows[0]?.account_id ?? null;
}

async function act(
  tx: SocialTx,
  event: Extract<SocialEvent, { kind: "ours_to_find" }>,
  account: SocialAccount,
  now: Date,
): Promise<{ outcome: string; opened: string | null }> {
  const one = eq(socialAccounts.id, account.id);
  const { what } = event;
  switch (what.do) {
    case "file": {
      const filed: Filed = await fileSocial(tx, account, what.item, now);
      return filed;
    }
    case "forget":
      return {
        outcome: (await forgetSocialWords(tx, account, what.item, now)) ? "filed" : "no_thread",
        opened: null,
      };
    case "failed": {
      const done = await socialSendFailed(tx, account, what, now);
      return { outcome: done.known ? "filed" : "no_thread", opened: done.opened };
    }
    case "look_again":
      // Only looked at again: a stranger's request never pauses a connection.
      await tx.update(socialAccounts).set({ areas_read_at: null }).where(one);
      return { outcome: "filed", opened: null };
    case "reread":
      await tx.update(socialAccounts).set({ reread_asked_at: now.toISOString() }).where(one);
      if (what.platform_post_id !== null) {
        await tx
          .update(socialPosts)
          .set({ count_read: null })
          .where(
            and(
              eq(socialPosts.service_account_id, account.service_account_id),
              eq(socialPosts.platform_post_id, what.platform_post_id),
            ),
          );
      }
      return { outcome: "truncated", opened: null };
    case "nothing":
      return { outcome: "ignored", opened: null };
  }
}

/**
 * One verified event, once. The event's row and what it files are one
 * transaction: a delivery that stopped half way files nothing, and the next
 * one files it whole.
 */
export async function receiveSocialEvent(
  webhookId: string,
  body: unknown,
  now: Date = new Date(),
): Promise<SocialReceived> {
  const event = readSocialEvent(body);
  return db.transaction(async (tx) => {
    const [fresh] = await tx
      .insert(socialEvents)
      .values({
        webhook_id: webhookId.slice(0, 200),
        type: event.kind === "ours_to_find" ? event.type : event.kind,
        outcome: event.kind === "ours_to_find" ? "not_ours" : event.kind,
        received_at: now.toISOString(),
      })
      .onConflictDoNothing()
      .returning({ id: socialEvents.webhook_id });
    if (!fresh) return { outcome: "again", waiting: null };
    if (event.kind !== "ours_to_find") return { outcome: event.kind, waiting: null };

    const keep = async (outcome: string, accountId: string | null): Promise<void> => {
      await tx
        .update(socialEvents)
        .set({ outcome, account_id: accountId })
        .where(eq(socialEvents.webhook_id, fresh.id));
    };
    const [account] =
      event.account === null
        ? []
        : await tx
            .select()
            .from(socialAccounts)
            .where(eq(socialAccounts.service_account_id, event.account));
    if (!account) {
      if (event.what.do === "reread" && event.account === null && event.business !== null) {
        const business = await rereadAll(tx, event.business, now);
        if (business !== null) {
          await keep("truncated", business);
          return { outcome: "truncated", waiting: null };
        }
      }
      return { outcome: "not_ours", waiting: null };
    }
    const another =
      (event.business !== null && event.business !== account.account_id) ||
      (event.service_profile !== null && event.service_profile !== account.service_profile_id);
    if (another) return { outcome: "not_ours", waiting: null };
    await lockSupportWrites(tx, account.account_id);
    // Read again under the lock: an erasure or a sign-in may have changed it meanwhile.
    const [held] = await tx.select().from(socialAccounts).where(eq(socialAccounts.id, account.id));
    if (!held) return { outcome: "not_ours", waiting: null };
    const done = await act(tx, event, held, now);
    await tx
      .update(socialAccounts)
      .set({ last_event_at: now.toISOString() })
      .where(eq(socialAccounts.id, held.id));
    await keep(done.outcome, held.account_id);
    return {
      outcome: done.outcome,
      waiting:
        done.opened === null ? null : { profile_id: held.profile_id, ticket_id: done.opened },
    };
  });
}
