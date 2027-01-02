// What the posting service lists, filed the way its events are — TASKS-TEDI
// 190. Trusted side: the hourly check and the look right before an answer goes
// out both read lists, and both hand them to fileSocial (lib/support/social),
// so a comment or message is filed once, whoever saw it first.

import { db } from "../../db";
import type { ServiceComment, ServiceMessage } from "../posting-service/client";
import type { PostRef, SocialAccount, SocialIn } from "../support/social";
import { fileSocial, forgetSocialWords } from "../support/social";

/** One line of a list: to file, or to empty because its writer took it back. */
export type ReadItem =
  | { gone: false; item: SocialIn }
  | { gone: true; item: { kind: "comment" | "message"; service_id: string }; sent_at: string };

export const sentAtOf = (r: ReadItem): string => (r.gone ? r.sent_at : r.item.sent_at);

/** A comment and every answer listed under it. `top` is the comment the thread stands under. */
export function commentItems(
  c: ServiceComment,
  post: PostRef,
  top: string | null = null,
  parent: string | null = null,
): ReadItem[] {
  const under = top ?? c.id;
  return [
    {
      gone: false,
      item: {
        kind: "comment",
        service_id: c.id,
        parent_id: top === null ? null : (c.parent_id ?? parent ?? top),
        top_id: under,
        post,
        from: c.person,
        own: c.by_owner,
        words: c.words ?? "",
        sent_at: c.sent_at ?? "",
        url: c.url,
        hidden: c.hidden,
      },
    },
    ...c.replies.flatMap((r) => commentItems(r, post, under, c.id)),
  ];
}

export function messageItem(
  m: ServiceMessage,
  conversation: {
    id: string;
    participant_id: string | null;
    other_app?: boolean;
    url?: string | null;
  },
): ReadItem {
  if (m.deleted) {
    return { gone: true, item: { kind: "message", service_id: m.id }, sent_at: m.sent_at ?? "" };
  }
  return {
    gone: false,
    item: {
      kind: "message",
      service_id: m.id,
      conversation_id: conversation.id,
      participant_id: conversation.participant_id,
      contact_id: null,
      from: m.direction === "in" ? m.person : null,
      direction: m.direction,
      via_api: m.sent_via_api,
      ...(conversation.other_app === undefined ? {} : { elsewhere: conversation.other_app }),
      words: m.words ?? "",
      sent_at: m.sent_at ?? "",
      url: conversation.url ?? null,
      has_attachment: m.has_attachment,
      edited_at: m.edited_at,
    },
  };
}

/**
 * File one thread's lines, the oldest first, in one transaction. Gives back
 * the tickets somebody waits on now who didn't before.
 */
export async function fileRead(
  account: SocialAccount,
  items: readonly ReadItem[],
  now: Date,
): Promise<{ filed: number; opened: string[] }> {
  if (items.length === 0) return { filed: 0, opened: [] };
  const sorted = [...items].sort((a, b) => sentAtOf(a).localeCompare(sentAtOf(b)));
  return db.transaction(async (tx) => {
    let filed = 0;
    const opened = new Set<string>();
    for (const r of sorted) {
      if (r.gone) {
        await forgetSocialWords(tx, account, r.item, now);
        continue;
      }
      const done = await fileSocial(tx, account, r.item, now, { whole: true });
      if (done.outcome === "filed" || done.outcome === "set_aside") filed += 1;
      if (done.opened !== null) opened.add(done.opened);
    }
    return { filed, opened: [...opened] };
  });
}
