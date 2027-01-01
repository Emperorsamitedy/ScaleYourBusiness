// What a person tells ScaleX on their own (TASKS-TEDI 173, 174, 175): a fact
// they remembered, an idea, or how they do things. No question of the bank
// asks for these, so each is a fact of its own, under a key of its own, with
// its source and its date like any other (rules 2 and 3): the next report,
// Lex and the plans read it because they read the facts. Pure.

export const NOTE_KINDS = ["note", "way"] as const;
/** "note": a fact or an idea. "way": how they do things, which every plan follows. */
export type NoteKind = (typeof NOTE_KINDS)[number];

export const NOTE_LIMITS = {
  words: 600,
  /** How many one business can keep: each of them is read with every report. */
  kept: 60,
} as const;

/** They are filed under how the business works, whatever they are about. */
const NOTE_KEY = /^operations\.(note|way)_[0-9a-f]{12}$/;

export const noteKindOf = (key: string): NoteKind | null =>
  (NOTE_KEY.exec(key)?.[1] as NoteKind | undefined) ?? null;

export const isNoteKey = (key: string): boolean => noteKindOf(key) !== null;

export const newNoteKey = (kind: NoteKind, id: string = crypto.randomUUID()): string =>
  `operations.${kind}_${id.replace(/-/g, "").slice(0, 12)}`;

export interface OwnerNote {
  key: string;
  kind: NoteKind;
  words: string;
  /** The finding it was said under, by its title; null from the quick button. */
  about: string | null;
  at: string;
}
