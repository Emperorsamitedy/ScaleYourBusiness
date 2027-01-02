// What stands beside an answer in the person's own words (data-model §3.4):
// what the words are nearest to on the question's own list, kept as a record of
// its own, and the words an older "Other" kept in a twin. Every write of a
// choice ends here, whoever made it: a card, a row, a change or a conversation.
//
//   · The words are the answer. Nothing here touches it.
//   · A nearest is inferred from the words and says so. It goes when the words
//     change, and what the owner said about it stays while they don't.
//   · It comes with the answer, from the reading that was made anyway, and its
//     codes are checked here against the question's own options. With none
//     sent, or a model that didn't answer, there is none, and the words stand.

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db";
import type { DbTx } from "../../db";
import { bankEntitySchemas, bankQuestions, bankVersions, fieldRecords } from "../../db/schema";
import {
  ALL_CODE,
  MAX_OWN_WORDS,
  OTHER_CODE,
  enumCode,
  ownWordsIn,
  tidyWords,
} from "../core/enum-value";
import { createField } from "../core/field";
import type { FieldStatus } from "../core/field-status";
import { VALUE_BEARING_STATUSES } from "../core/field-status";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import type { Nearness } from "../core/own-words";
import {
  NEARNESS,
  bareOther,
  besideWhich,
  nearestKey,
  nearestNote,
  readNearestNote,
  twinKey,
  withWords,
  wordsFor,
} from "../core/own-words";
import type { SourceRef } from "../core/source-ref";
import type { InputSpec } from "../interviewer/harness/answers";
import type { NearestRead } from "../parser/read-typed";
import { writeField } from "../profile/field-store";
import type { ApplicableQuestion } from "../resolver/applicability";
import { vocabularyCodes } from "../vocab/validate";
import { GAP_CONFIDENCE, OWNER_PRECISE, OWN_UNKNOWN_CODES } from "./basis";
import { takesNearest } from "./closed-lists";
import { ownOptionWords } from "./own-answer";
import { ENTITY_KEY } from "./record-view";

/** §8.1: what a nearest is worth until the owner says it is right. */
export const NEAREST_CONFIDENCE: Readonly<Record<Nearness, number>> = {
  same_kind: 0.5,
  loosely: 0.3,
};
export const NEAREST_METHOD =
  "nearest = the option of the question's own list that the owner's words come closest to";

const MOVED_ON = "the answer it stood beside changed";

/** Pure: the nearest an answer was sent with, when it has the shape of one. It travels on the words themselves. */
export function nearestSent(wire: unknown): NearestRead | null {
  for (const w of Array.isArray(wire) ? (wire as unknown[]) : [wire]) {
    if (ownWordsIn(w) === null) continue;
    const sent = (w as { nearest?: unknown }).nearest as Partial<NearestRead> | null | undefined;
    const near = NEARNESS.find((n) => n === sent?.near);
    if (!near || !Array.isArray(sent?.codes)) return null;
    return { codes: sent.codes.filter((c) => typeof c === "string"), near };
  }
  return null;
}

/** Pure: whether words can be near this option: "other" and "not sure" say nothing to be near to. */
export const canBeNear = (code: string): boolean =>
  code !== OTHER_CODE &&
  code !== ALL_CODE &&
  !OWN_UNKNOWN_CODES.has(code) &&
  ownOptionWords(code) === null;

/** Pure: codes as the question stores an answer: one choice, or a list of them. */
export const nearestValue = (spec: Pick<InputSpec, "type">, codes: readonly string[]): unknown =>
  spec.type === "multi_select" ? codes.map((code) => ({ code })) : { code: codes[0]! };

/** One current record, as this reads it. */
interface Beside {
  field_key: string;
  status: string;
  value: unknown;
  source: unknown;
  note: string | null;
}

const codesIn = (value: unknown): string[] =>
  (Array.isArray(value) ? (value as unknown[]) : [value]).flatMap((v) => enumCode(v) ?? []);
const holds = (r: Pick<Beside, "status"> | undefined): boolean =>
  r !== undefined && VALUE_BEARING_STATUSES.has(r.status as FieldStatus);

/** What becomes of the record of a nearest: left as it is, taken away, or written. */
export type NearestStep = { do: "keep" } | { do: "retire" } | { do: "write"; read: NearestRead };

/**
 * Pure: what the nearest of an answer becomes now that the answer is this.
 * `words`: its own words, null when it has none; `ticked`: the options picked
 * beside them, which need no nearest.
 */
export function nearestStep(
  words: string | null,
  ticked: readonly string[],
  offered: readonly string[],
  was: Beside | undefined,
  sent: NearestRead | null,
  several: boolean,
): NearestStep {
  const gone: NearestStep = holds(was) ? { do: "retire" } : { do: "keep" };
  if (words === null) return gone;
  const unticked = (codes: readonly string[]) => codes.filter((c) => !ticked.includes(c));
  const open = (codes: readonly string[]): string[] =>
    unticked([...new Set(codes)]).filter((c) => canBeNear(c) && offered.includes(c));
  const note = readNearestNote(was?.note);
  const sameWords = was !== undefined && note?.words === words;
  // The owner has spoken about these very words: nothing read from them replaces that.
  if (sameWords && (note.says === "owner" || note.says === "none")) {
    return holds(was) && unticked(codesIn(was.value)).length === 0
      ? { do: "retire" }
      : { do: "keep" };
  }
  // One on record was checked when it was written: only what is ticked now is taken out of it.
  const held = sameWords && holds(was) && note ? heldRead(was, note.says) : null;
  const now = sent ?? held;
  const codes = (sent ? open(sent.codes) : unticked(held?.codes ?? [])).slice(
    0,
    several ? undefined : 1,
  );
  if (!now || codes.length === 0) return gone;
  const before = sameWords && holds(was) ? codesIn(was.value) : [];
  return sameWords && note.says === now.near && before.join() === codes.join()
    ? { do: "keep" }
    : { do: "write", read: { codes, near: now.near } };
}

const heldRead = (was: Beside, says: string): NearestRead => ({
  codes: codesIn(was.value),
  near: says === "same_kind" ? "same_kind" : "loosely",
});

async function besides(profileId: string, keys: string[], tx: DbTx | undefined): Promise<Beside[]> {
  return (tx ?? db)
    .select({
      field_key: fieldRecords.field_key,
      status: fieldRecords.status,
      value: fieldRecords.value,
      source: fieldRecords.source,
      note: fieldRecords.note,
    })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        inArray(fieldRecords.field_key, keys),
        isNull(fieldRecords.superseded_at),
      ),
    );
}

/** Write one of the records that stand beside an answer. */
export async function writeBeside(
  profileId: string,
  key: string,
  f: {
    status: FieldStatus;
    value: unknown;
    confidence: number;
    source: SourceRef;
    note: string;
  },
  tx?: DbTx,
): Promise<void> {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({ id: fieldId(key), ...f, observed_at: at, recorded_at: at }),
    tx ? { tx } : {},
  );
}

const retire = (profileId: string, key: string, tx: DbTx | undefined): Promise<void> =>
  writeBeside(
    profileId,
    key,
    {
      status: "not_applicable",
      value: null,
      confidence: GAP_CONFIDENCE,
      source: { kind: "system_default" },
      note: MOVED_ON,
    },
    tx,
  );

/**
 * After a choice was written, put what stands beside it in order: an old twin
 * whose "Other" is gone or has words of its own is retired, and the nearest is
 * written, kept or retired. Call it after every write of a choice, with the
 * value it holds now (null for a gap or one taken back).
 */
export async function settleBeside(args: {
  profileId: string;
  /** The choice's own key, a row's field included. */
  key: string;
  spec: InputSpec;
  /** The codes this question offers. */
  offered: readonly string[];
  value: unknown;
  /** What the words were read as nearest to; null when nobody read them. */
  sent: NearestRead | null;
  tx?: DbTx;
}): Promise<void> {
  const { profileId, key, spec, value, tx } = args;
  if (spec.type !== "single_select" && spec.type !== "multi_select") return;
  const rows = await besides(profileId, [twinKey(key), nearestKey(key)], tx);
  const at = (k: string) => rows.find((r) => r.field_key === k);
  const twin = at(twinKey(key));
  if (holds(twin) && !bareOther(value)) await retire(profileId, twinKey(key), tx);

  if (!takesNearest(spec)) return;
  const facts = (k: string) => (k === key ? { value } : at(k));
  const step = nearestStep(
    wordsFor(key, facts),
    codesIn(value),
    args.offered,
    at(nearestKey(key)),
    args.sent,
    spec.type === "multi_select",
  );
  if (step.do === "retire") return retire(profileId, nearestKey(key), tx);
  if (step.do === "keep") return;
  const words = wordsFor(key, facts)!;
  await writeBeside(
    profileId,
    nearestKey(key),
    {
      status: "inferred",
      value: nearestValue(spec, step.read.codes),
      confidence: NEAREST_CONFIDENCE[step.read.near],
      source: { kind: "inferred", derived_from: [fieldId(key)], method: NEAREST_METHOD },
      note: nearestNote(step.read.near, words),
    },
    tx,
  );
}

/** An answer taken back to be asked again: what stood beside it goes with it. */
export async function forgetBeside(profileId: string, key: string, tx?: DbTx): Promise<void> {
  for (const r of await besides(profileId, [twinKey(key), nearestKey(key)], tx)) {
    if (holds(r)) await retire(profileId, r.field_key, tx);
  }
}

/** The bank's own say on a field, a row's field included; null for one no question writes. */
async function inputOf(key: string): Promise<InputSpec | null> {
  const [, prefix, , field] = ENTITY_KEY.exec(key) ?? [];
  const asked = await db
    .select({ writes_to: bankQuestions.writes_to, input: bankQuestions.input })
    .from(bankQuestions)
    .innerJoin(bankVersions, eq(bankVersions.version, bankQuestions.bank_version))
    .where(eq(bankVersions.is_current, true));
  if (field === undefined) {
    // A question and its confirmation write the same field (§6.2): the one that takes a nearest counts.
    const inputs = asked.filter((q) => q.writes_to === key).map((q) => q.input as InputSpec);
    return inputs.find(takesNearest) ?? inputs[0] ?? null;
  }
  const list = asked.find((q) => q.writes_to.split(".")[0] === prefix && schemaIn(q.input));
  if (!list) return null;
  const [row] = await db
    .select({ fields: bankEntitySchemas.fields })
    .from(bankEntitySchemas)
    .innerJoin(bankVersions, eq(bankVersions.version, bankEntitySchemas.bank_version))
    .where(
      and(eq(bankVersions.is_current, true), eq(bankEntitySchemas.key, schemaIn(list.input)!)),
    );
  const fields = (row?.fields ?? []) as { key: string; input: InputSpec }[];
  return fields.find((f) => f.key === field)?.input ?? null;
}
const schemaIn = (input: unknown): string | undefined => (input as InputSpec).entity_schema;

/** settleBeside for a writer that has the field's key and no question at hand, as a conversation has. */
export async function settleBesideKey(args: {
  profileId: string;
  key: string;
  value: unknown;
  sent: NearestRead | null;
  tx?: DbTx;
}): Promise<void> {
  const spec = await inputOf(args.key);
  if (!spec) return;
  const offered =
    args.sent && spec.vocabulary_id ? await vocabularyCodes(spec.vocabulary_id) : ([] as string[]);
  await settleBeside({ ...args, spec, offered });
}

/**
 * Where a text belongs when it is written by key: the words of an "Other" go to
 * the choice they are about, while it holds a bare one; anything else stays.
 */
export async function wordsHome(
  profileId: string,
  key: string,
  value: unknown,
  tx?: DbTx,
): Promise<{ key: string; value: unknown }> {
  const choice = key === twinKey(besideWhich(key) ?? "") ? besideWhich(key) : null;
  if (choice === null || typeof value !== "string") return { key, value };
  const words = tidyWords(value);
  const [held] = await besides(profileId, [choice], tx);
  return holds(held) && bareOther(held?.value) && words !== "" && words.length <= MAX_OWN_WORDS
    ? { key: choice, value: withWords(held?.value, words) }
    : { key, value };
}

/** What the owner says about a nearest: their own statement, in place of ScaleX's reading. */
export const sayNearest = (
  profileId: string,
  key: string,
  spec: Pick<InputSpec, "type">,
  words: string,
  /** The options they say it is; none for "not one of these". */
  codes: readonly string[],
): Promise<void> =>
  writeBeside(
    profileId,
    nearestKey(key),
    codes.length > 0
      ? {
          status: "answered",
          value: nearestValue(spec, codes),
          confidence: OWNER_PRECISE,
          source: { kind: "owner_input" },
          note: nearestNote("owner", words),
        }
      : {
          status: "not_applicable",
          value: null,
          confidence: GAP_CONFIDENCE,
          source: { kind: "owner_input" },
          note: nearestNote("none", words),
        },
  );

/**
 * Pure: the choice an in-your-words question belongs to ("What else does the
 * business sell?" belongs to what it sells). Its answer goes there, since the
 * words of an "Other" are kept in one place. Null for any other question, and
 * when the choice holds no bare "Other" to put them in.
 */
export function wordsGoTo<Q extends Pick<ApplicableQuestion, "writes_to" | "input">>(
  question: Pick<ApplicableQuestion, "writes_to" | "input">,
  applicable: readonly Q[],
  now: (key: string) => { status: string; value: unknown } | undefined,
): { question: Q; value: (words: string) => unknown } | null {
  const { type } = question.input as InputSpec;
  if (type !== "text" && type !== "long_text") return null;
  const choice = applicable.find(
    (q) =>
      twinKey(q.writes_to) === question.writes_to &&
      ["single_select", "multi_select"].includes((q.input as InputSpec).type),
  );
  const held = choice && now(choice.writes_to);
  if (!choice || !held || !holds(held) || !bareOther(held.value)) return null;
  return { question: choice, value: (words) => withWords(held.value, words) };
}
