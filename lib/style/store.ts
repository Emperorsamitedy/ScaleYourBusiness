// The owner's style on file (TASKS-TEDI 124). Three moves, each a new row:
//
//   draft     what they wrote, with the lines read from it. Used by nothing
//   confirm   the lines as they stand after the owner's own changes. From
//             here on every brief has it
//   stop      the confirmed one is put aside; briefs go back to our defaults
//
// No row's words are ever changed (rule 3): the one before gets a
// `superseded_at`, and nothing else on it is touched.

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { DbTx } from "../../db";
import { db } from "../../db";
import { styleProfiles, uploadedFiles } from "../../db/schema";
import type { OwnerStyle, StyleInput, StyleLines } from "./rules";
import { hasTaste } from "./rules";

export type StyleRow = typeof styleProfiles.$inferSelect;

export class StyleError extends Error {
  constructor(
    readonly code: "no_draft" | "nothing",
    readonly status = 409,
  ) {
    super(`style refused: ${code}`);
    this.name = "StyleError";
  }
}

async function lock(tx: DbTx, profileId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`style:${profileId}`}))`);
}

const live = (profileId: string, status: "draft" | "confirmed") =>
  and(
    eq(styleProfiles.profile_id, profileId),
    eq(styleProfiles.status, status),
    isNull(styleProfiles.superseded_at),
  );

/** What the screen shows: the draft waiting for a yes, and the one in use. */
export async function styleOnFile(
  profileId: string,
): Promise<{ draft: StyleRow | null; confirmed: StyleRow | null }> {
  const rows = await db
    .select()
    .from(styleProfiles)
    .where(and(eq(styleProfiles.profile_id, profileId), isNull(styleProfiles.superseded_at)));
  return {
    draft: rows.find((r) => r.status === "draft") ?? null,
    confirmed: rows.find((r) => r.status === "confirmed") ?? null,
  };
}

/** Only this business's own saved files stay among the pictures. */
async function ownPictures(tx: DbTx, profileId: string, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: uploadedFiles.id })
    .from(uploadedFiles)
    .where(
      and(
        eq(uploadedFiles.profile_id, profileId),
        inArray(uploadedFiles.id, [...ids]),
        isNotNull(uploadedFiles.saved_at),
      ),
    );
  const there = new Set(rows.map((r) => r.id));
  return ids.filter((id) => there.has(id));
}

/** Keep what they wrote, with the lines read from it. Nothing uses a draft. */
export async function saveStyleDraft(args: {
  profileId: string;
  input: StyleInput;
  lines: StyleLines;
  now?: Date;
}): Promise<StyleRow> {
  const at = (args.now ?? new Date()).toISOString();
  return db.transaction(async (tx: DbTx) => {
    await lock(tx, args.profileId);
    const picture_ids = await ownPictures(tx, args.profileId, args.input.picture_ids);
    await tx.update(styleProfiles).set({ superseded_at: at }).where(live(args.profileId, "draft"));
    const [row] = await tx
      .insert(styleProfiles)
      .values({
        ...args.input,
        picture_ids,
        profile_id: args.profileId,
        lines: args.lines,
        created_at: at,
      })
      .returning();
    return row!;
  });
}

/** The owner's yes to the lines as they now read. */
export async function confirmStyle(args: {
  profileId: string;
  draftId: string;
  lines: StyleLines;
  userId: string;
  now?: Date;
}): Promise<StyleRow> {
  const at = (args.now ?? new Date()).toISOString();
  return db.transaction(async (tx: DbTx) => {
    await lock(tx, args.profileId);
    const [draft] = await tx.select().from(styleProfiles).where(live(args.profileId, "draft"));
    // The draft they were looking at, not one saved in another window since.
    if (!draft || draft.id !== args.draftId) throw new StyleError("no_draft");
    if (!hasTaste({ ...draft, lines: args.lines })) throw new StyleError("nothing", 422);
    await tx
      .update(styleProfiles)
      .set({ superseded_at: at })
      .where(
        and(eq(styleProfiles.profile_id, args.profileId), isNull(styleProfiles.superseded_at)),
      );
    const [row] = await tx
      .insert(styleProfiles)
      .values({
        profile_id: args.profileId,
        own_words: draft.own_words,
        say: draft.say,
        never_say: draft.never_say,
        never_show: draft.never_show,
        links: draft.links,
        picture_ids: draft.picture_ids,
        lines: args.lines,
        status: "confirmed",
        confirmed_by: args.userId,
        confirmed_at: at,
        created_at: at,
      })
      .returning();
    return row!;
  });
}

/** Stop using it. False when none was in use. */
export async function stopStyle(profileId: string, now = new Date()): Promise<boolean> {
  const rows = await db
    .update(styleProfiles)
    .set({ superseded_at: now.toISOString() })
    .where(live(profileId, "confirmed"))
    .returning({ id: styleProfiles.id });
  return rows.length > 0;
}

/** The taste every brief gets: the confirmed one, or null. A draft is never returned. */
export async function ownerStyle(profileId: string): Promise<OwnerStyle | null> {
  const [row] = await db.select().from(styleProfiles).where(live(profileId, "confirmed"));
  if (!row) return null;
  const style: OwnerStyle = {
    id: row.id,
    lines: row.lines,
    say: row.say,
    never_say: row.never_say,
    never_show: row.never_show,
  };
  return hasTaste(style) ? style : null;
}
