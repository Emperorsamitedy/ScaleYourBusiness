// A calendar's video slot that is still open: planned, with nobody's shots,
// clips, cut or video yet (D110). One rule for everyone who asks: the studio,
// the proposal that names the day, and the production that fills it. The
// screen's own copy, over what it was sent, is content-view's isOpenSlot.

import { type SQL, and, eq, exists, gt, isNotNull, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../db";
import { contentItems, footageClips, footageRenders } from "../../db/schema";
import { UPLOAD_GRANT_MS } from "./media";

const videos = alias(contentItems, "slot_videos");

/** The condition on content_items: this business's slot, still open at `now`. */
export function slotIsOpen(profileId: string, slotId: string, now: Date): SQL {
  const granted = new Date(now.getTime() - UPLOAD_GRANT_MS).toISOString();
  // A clip that is there or may still land. A removed one, or a grant that ran out, is neither.
  const clip = db
    .select({ id: footageClips.id })
    .from(footageClips)
    .where(
      and(
        eq(footageClips.item_id, slotId),
        or(
          eq(footageClips.status, "uploaded"),
          and(eq(footageClips.status, "issued"), gt(footageClips.created_at, granted)),
        ),
      ),
    );
  const cut = db
    .select({ id: footageRenders.id })
    .from(footageRenders)
    .where(eq(footageRenders.item_id, slotId));
  // An AI clip leaves no cut behind, only the video made from the slot.
  const video = db
    .select({ id: videos.id })
    .from(videos)
    .where(
      and(eq(videos.profile_id, profileId), sql`${videos.provenance}->>'made_from' = ${slotId}`),
    );
  return and(
    eq(contentItems.id, slotId),
    eq(contentItems.profile_id, profileId),
    eq(contentItems.kind, "shot_list"),
    eq(contentItems.status, "drafted"),
    isNotNull(contentItems.scheduled_for),
    sql`${contentItems.provenance}->>'brief_id' IS NULL`,
    sql`${contentItems.provenance}->'shots' IS NULL`,
    not(exists(clip)),
    not(exists(cut)),
    not(exists(video)),
  )!;
}

export interface OpenSlot {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  channel_label: string;
}

/** The slot, when it is this business's and still open; null for anything else. */
export async function openSlot(
  profileId: string,
  slotId: string | null,
  now: Date,
): Promise<OpenSlot | null> {
  if (!slotId || !/^[0-9a-f-]{36}$/i.test(slotId)) return null;
  const [row] = await db
    .select({
      id: contentItems.id,
      date: contentItems.scheduled_for,
      channel_label: contentItems.channel_label,
    })
    .from(contentItems)
    .where(slotIsOpen(profileId, slotId, now));
  return row ? { ...row, date: row.date! } : null;
}
