// The one reader of an answer given in the owner's own words (data-model §3.4).
//
//   · The words ARE the answer: the choice holds {code: "other", label_raw}.
//   · What they are nearest to on the question's own list is a record beside
//     it, `<key>_nearest`, and never the answer.
//   · An answer from before that kept the words in a twin, `<key>_other`; it is
//     read while the choice still holds a bare "other", and only then.
//
// A mere nearest may add a question, a caution, a wider range or a default
// order, and is named where a figure or a comparison is drawn from it. It never
// clears a prohibition, never places a business among its peers, and decides
// nothing about law or money until the owner has said yes to it. So a reader
// asks for the basis and not only for the code.
//
// Pure, and carries no bank: both sides can use it.

import type { FieldStatus } from "./field-status";
import { VALUE_BEARING_STATUSES } from "./field-status";
import { OTHER_CODE, enumCode, ownWordsIn } from "./enum-value";
import { isConfirmed } from "./source-ref";

/** One fact, as far as this reads it: a Field, a field row, or the intake's own record. */
export interface FactLike {
  value: unknown;
  /** Left out where only facts with a value are held. */
  status?: string | undefined;
  source?: unknown;
  note?: string | null | undefined;
}

/** A row that says its own key, under any of the names the readers use. */
export type KeyedFact = FactLike & { field_key?: string; key?: string; id?: string };

/** The shapes the readers already hold their facts in. */
export type Facts =
  | ((key: string) => FactLike | null | undefined)
  | ReadonlyMap<string, FactLike>
  | readonly KeyedFact[]
  | Readonly<Record<string, FactLike | null | undefined>>;

/** How near an option is to the words: of the same kind, or only loosely. */
export const NEARNESS = ["same_kind", "loosely"] as const;
export type Nearness = (typeof NEARNESS)[number];

/** Who says so: the answer itself, the owner when shown it, or only the reading of their words. */
export type KindBasis = "stated" | "confirmed" | "nearest";

export interface Kind {
  /** A code of the question's own list, never "other". */
  code: string;
  basis: KindBasis;
  /** The owner's own words it stands for; null where an option is the answer. */
  words: string | null;
  /** For a mere nearest, how near; null otherwise. */
  near: Nearness | null;
}

const NEAREST = "_nearest";
const TWIN = "_other";

/** Where the nearest of an answer is kept. */
export const nearestKey = (key: string): string => `${key}${NEAREST}`;
/** Where an answer from before kept the words of its "other". */
export const twinKey = (key: string): string => `${key}${TWIN}`;
export const isNearestKey = (key: string): boolean => key.endsWith(NEAREST);

/** Pure: the answer a twin's or a nearest's key belongs to; null for any other key. */
export function besideWhich(key: string): string | null {
  for (const end of [NEAREST, TWIN]) {
    if (key.endsWith(end) && key.length > end.length) return key.slice(0, -end.length);
  }
  return null;
}

/**
 * Pure: whether this record only stands beside another one: every nearest, and
 * a twin whose choice is on record. Such a record is no fact of its own: no
 * list shows it and no count includes it. A twin with no choice stays a fact.
 */
export function standsBeside(key: string, holds: (key: string) => boolean): boolean {
  if (isNearestKey(key)) return true;
  const of = besideWhich(key);
  return of !== null && holds(of);
}

const getter = (facts: Facts): ((key: string) => FactLike | null | undefined) => {
  if (typeof facts === "function") return facts;
  if (Array.isArray(facts)) {
    const rows = facts as readonly KeyedFact[];
    return (key) => rows.find((r) => (r.field_key ?? r.key ?? r.id) === key);
  }
  if (facts instanceof Map) return (key) => (facts as ReadonlyMap<string, FactLike>).get(key);
  return (key) => (facts as Readonly<Record<string, FactLike | null | undefined>>)[key];
};

/** The value a fact holds now; undefined for a gap. */
const valueIn = (fact: FactLike | null | undefined): unknown =>
  fact == null ||
  fact.value == null ||
  (fact.status !== undefined && !VALUE_BEARING_STATUSES.has(fact.status as FieldStatus))
    ? undefined
    : fact.value;

const entries = (value: unknown): unknown[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];

/** Pure: whether an answer holds an "other" that says nothing more. */
export const bareOther = (value: unknown): boolean =>
  entries(value).some((v) => enumCode(v) === OTHER_CODE && ownWordsIn(v) === null);

/** Pure: the owner's own words in one answer, each item of a list by itself. */
export const ownWordsListed = (value: unknown): string[] =>
  entries(value).flatMap((v) => ownWordsIn(v) ?? []);

/** Pure: every word of the owner's own in one answer; null when there is none. */
export function ownWordsOf(value: unknown): string | null {
  const said = ownWordsListed(value);
  return said.length > 0 ? said.join(", ") : null;
}

/** The old twin's words, where the choice still holds the bare "other" they were asked for. */
function twinWords(
  key: string,
  value: unknown,
  get: (key: string) => FactLike | null | undefined,
): string | null {
  if (ownWordsOf(value) !== null || !bareOther(value)) return null;
  const said = valueIn(get(twinKey(key)));
  return typeof said === "string" && said.trim() !== "" ? said.trim() : null;
}

/** Pure: what the owner wrote for this choice; null when an option is the whole answer. */
export function wordsFor(key: string, facts: Facts): string | null {
  const get = getter(facts);
  const value = valueIn(get(key));
  return ownWordsOf(value) ?? twinWords(key, value, get);
}

/**
 * Pure: an answer with the words of its old twin put where they are kept now,
 * in its "other"; the value as it is when there is no twin to read.
 */
export function answerWithWords(key: string, facts: Facts): unknown {
  const get = getter(facts);
  const value = valueIn(get(key));
  const said = twinWords(key, value, get);
  return said === null ? value : withWords(value, said);
}

/** Pure: an answer with these words in place of its bare "other", every other choice as it is. */
export function withWords(value: unknown, words: string): unknown {
  const own = { code: OTHER_CODE, label_raw: words };
  if (!Array.isArray(value)) return own;
  const rest = value.filter((v) => enumCode(v) !== OTHER_CODE);
  return [...rest, own];
}

// ── What was typed beside an option that can't hold it: "yes, but only in summer" ──

const SAID = "in the owner's words: ";
/** The words are a JSON string, so nothing in them can end them. */
const SAID_IN_NOTE = /(?:^|; )in the owner's words: ("(?:[^"\\]|\\.)*")/;

/** Pure: an answer's note with the words that were typed beside the option picked. */
export const withSaid = (note: string | null, words: string | null): string | null =>
  [note, words === null ? null : `${SAID}${JSON.stringify(words)}`].filter(Boolean).join("; ") ||
  null;

/** Pure: that note read back: the words, and what else it says. */
export function saidBeside(note: string | null | undefined): {
  said: string | null;
  note: string | null;
} {
  const found = SAID_IN_NOTE.exec(note ?? "");
  if (!note || !found) return { said: null, note: note ?? null };
  const rest = note.replace(found[0], "").replace(/^; /, "");
  try {
    return { said: JSON.parse(found[1]!) as string, note: rest || null };
  } catch {
    return { said: null, note };
  }
}

/** Pure: what was typed beside the option this fact holds; null when nothing was. */
export const saidFor = (key: string, facts: Facts): string | null =>
  saidBeside(getter(facts)(key)?.note).said;

// ── The note of a nearest: how near, and the words it was read from ─────────

/** What a nearest record says of itself. */
export type NearestSays = Nearness | "owner" | "none" | "nothing";

const SAYS: Readonly<Record<NearestSays, string>> = {
  same_kind: "the same kind as",
  loosely: "loosely like",
  owner: "the owner's own pick for",
  none: "the owner said none of the list is near",
  nothing: "read, and nothing on the list is near",
};

/** The note kept on a nearest record. It names the words, so a reader can tell one from an older answer. */
export const nearestNote = (says: NearestSays, words: string): string => `${SAYS[says]}: ${words}`;

/** Pure: that note read back; null for a note this didn't write. */
export function readNearestNote(
  note: string | null | undefined,
): { says: NearestSays; words: string } | null {
  for (const says of Object.keys(SAYS) as NearestSays[]) {
    const start = `${SAYS[says]}: `;
    if (note?.startsWith(start)) return { says, words: note.slice(start.length) };
  }
  return null;
}

/** Whether the owner said it themselves: their own pick, or a yes to what was worked out. */
const ownersSay = (source: unknown): boolean => {
  const kind = (source as { kind?: unknown } | null | undefined)?.kind;
  return kind === "owner_input" || kind === "conversation" || isConfirmed(source);
};

/**
 * Pure: what each part of an answer is, on the question's own list: the options
 * that were picked, then what the owner's words are nearest to. Empty when
 * nothing on the list is near, or nothing was answered.
 */
export function kindsFor(key: string, facts: Facts): Kind[] {
  const get = getter(facts);
  const value = valueIn(get(key));
  const kinds: Kind[] = [];
  for (const v of entries(value)) {
    const code = enumCode(v);
    if (code === null || code === OTHER_CODE || kinds.some((k) => k.code === code)) continue;
    kinds.push({ code, basis: "stated", words: null, near: null });
  }
  const words = ownWordsOf(value) ?? twinWords(key, value, get);
  if (words === null) return kinds;
  const beside = get(nearestKey(key));
  const note = readNearestNote(beside?.note);
  // Read from other words: the answer moved on, and this says nothing about it.
  if (note !== null && note.words !== words) return kinds;
  const confirmed = ownersSay(beside?.source);
  for (const v of entries(valueIn(beside))) {
    const code = enumCode(v);
    if (code === null || code === OTHER_CODE || kinds.some((k) => k.code === code)) continue;
    kinds.push(
      confirmed
        ? { code, basis: "confirmed", words, near: null }
        : {
            ...{ code, basis: "nearest" as const, words },
            near: note?.says === "same_kind" ? "same_kind" : "loosely",
          },
    );
  }
  return kinds;
}

/** Pure: the same for a question with one answer. Null: no option says it, nor is near it. */
export const kindFor = (key: string, facts: Facts): Kind | null => kindsFor(key, facts)[0] ?? null;

/** Pure: whether the owner said it: an option they picked, or one they said yes to. */
export const isOwnersKind = (kind: Kind | null): kind is Kind =>
  kind !== null && kind.basis !== "nearest";
