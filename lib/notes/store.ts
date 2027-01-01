// Keeping what a person tells ScaleX on their own (./keys.ts). Each note is a
// fact: written through the field store, so its earlier words stay in history
// when it is changed or taken back (rule 3) and every write is in the
// decision log (rule 7). No model reads it on the way in: it is kept exactly
// as it was typed.

import { and, desc, eq, isNull, like, or } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords } from "../../db/schema";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { GAP_CONFIDENCE, ownerConfidence } from "../intake/basis";
import { writeField } from "../profile/field-store";
import type { NoteKind, OwnerNote } from "./keys";
import { NOTE_LIMITS, isNoteKey, newNoteKey, noteKindOf } from "./keys";

export type NoteProblem = "empty" | "long" | "full" | "gone";

export class NoteError extends Error {
  readonly code: NoteProblem;
  readonly status: number;
  constructor(code: NoteProblem) {
    super(`note: ${code}`);
    this.name = "NoteError";
    this.code = code;
    this.status = code === "gone" ? 404 : code === "full" ? 409 : 422;
  }
}

const ABOUT = /^said under "(.+)"$/s;
const aboutNote = (title: string | null): string | null =>
  title === null ? null : `said under "${title}"`;

/** Pure: the words as they are kept, or why they can't be. */
export function readNote(raw: unknown): string {
  const words = typeof raw === "string" ? raw.replace(/[ \t]+/g, " ").trim() : "";
  if (words === "") throw new NoteError("empty");
  if (words.length > NOTE_LIMITS.words) throw new NoteError("long");
  return words;
}

async function write(
  profileId: string,
  key: string,
  words: string | null,
  note: string | null,
): Promise<void> {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value: words,
      // Taken back: no longer part of the business, its words kept in history.
      status: words === null ? "not_applicable" : "answered",
      confidence: words === null ? GAP_CONFIDENCE : ownerConfidence("answered"),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note,
    }),
  );
}

/** What they told it, the newest first. */
export async function notesOf(profileId: string): Promise<OwnerNote[]> {
  const rows = await db
    .select({
      key: fieldRecords.field_key,
      value: fieldRecords.value,
      note: fieldRecords.note,
      at: fieldRecords.recorded_at,
    })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        isNull(fieldRecords.superseded_at),
        eq(fieldRecords.status, "answered"),
        or(
          like(fieldRecords.field_key, "operations.note\\_%"),
          like(fieldRecords.field_key, "operations.way\\_%"),
        ),
      ),
    )
    .orderBy(desc(fieldRecords.recorded_at));
  return rows.flatMap((r) => {
    const kind = noteKindOf(r.key);
    if (kind === null || typeof r.value !== "string") return [];
    return [
      { key: r.key, kind, words: r.value, about: ABOUT.exec(r.note ?? "")?.[1] ?? null, at: r.at },
    ];
  });
}

/** Keep one. The same words again are the one already there. */
export async function addNote(args: {
  profileId: string;
  words: unknown;
  kind: NoteKind;
  /** The finding it was said under, by its title. */
  about?: string | null;
}): Promise<OwnerNote> {
  const words = readNote(args.words);
  const kept = await notesOf(args.profileId);
  const same = kept.find((n) => n.kind === args.kind && n.words === words);
  if (same) return same;
  if (kept.length >= NOTE_LIMITS.kept) throw new NoteError("full");
  const key = newNoteKey(args.kind);
  const about = args.about ?? null;
  await write(args.profileId, key, words, aboutNote(about));
  return { key, kind: args.kind, words, about, at: new Date().toISOString() };
}

async function held(profileId: string, key: string): Promise<OwnerNote> {
  const note = isNoteKey(key) ? (await notesOf(profileId)).find((n) => n.key === key) : undefined;
  if (!note) throw new NoteError("gone");
  return note;
}

/** Say it differently. */
export async function changeNote(profileId: string, key: string, raw: unknown): Promise<void> {
  const words = readNote(raw);
  const note = await held(profileId, key);
  if (note.words !== words) await write(profileId, key, words, aboutNote(note.about));
}

/** Take one back. */
export async function removeNote(profileId: string, key: string): Promise<void> {
  const note = await held(profileId, key);
  await write(profileId, key, null, aboutNote(note.about));
}

/** How they said they do things, in their words, the newest first: what every plan and post follows. */
export const waysOfWorking = async (profileId: string): Promise<string[]> =>
  (await notesOf(profileId)).filter((n) => n.kind === "way").map((n) => n.words);
