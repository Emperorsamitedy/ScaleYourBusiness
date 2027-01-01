// Which choices can hold an answer in the person's own words (TASKS-TEDI 100).
//
// Words no option says are stored as "other". Where the bank asks later
// questions by an answer's code ("is money coming in?"), "other" would be none
// of them, and those questions would go missing or the wrong ones be asked. So
// such a list takes its own options alone, unless "Other" is one of them: then
// the bank already says what follows it. Read from the bank's own conditions
// (rule 4), never listed by hand. The server's alone: it carries the bank.

import bank from "../../specs/question-bank-v1.json";
import { OTHER_CODE } from "../core/enum-value";
import type { InputSpec } from "../interviewer/harness/answers";

/** The parts of the bank this reads. */
export interface BankLists {
  vocabularies: Record<string, unknown>;
  questions: readonly {
    writes_to: string;
    input: { type: string; vocabulary_id?: string };
    condition?: unknown;
  }[];
}

/** Every field a condition compares with a code of its list, "other" aside. */
function comparedFields(condition: unknown, into: Set<string>): void {
  if (condition === null || typeof condition !== "object") return;
  if (Array.isArray(condition)) {
    for (const part of condition) comparedFields(part, into);
    return;
  }
  const { field, value } = condition as { field?: unknown; value?: unknown };
  const codes = Array.isArray(value) ? value : [value];
  if (typeof field === "string" && codes.some((c) => typeof c === "string" && c !== OTHER_CODE)) {
    into.add(field);
  }
  for (const part of Object.values(condition)) comparedFields(part, into);
}

/** Pure: the vocabularies whose codes decide what is asked next, and that have no "Other". */
export function closedLists(b: BankLists): Set<string> {
  const compared = new Set<string>();
  for (const q of b.questions) comparedFields(q.condition, compared);
  const closed = new Set<string>();
  for (const { writes_to, input } of b.questions) {
    const list = input.vocabulary_id;
    if (list === undefined || !compared.has(writes_to)) continue;
    const codes = b.vocabularies[list];
    if (Array.isArray(codes) && !codes.includes(OTHER_CODE)) closed.add(list);
  }
  return closed;
}

/**
 * An offer's kind is also a column of its own that the economics reads, with
 * these values and no other: words can pick one, never stand in for one.
 */
const CLOSED: ReadonlySet<string> = closedLists(bank as unknown as BankLists).add("offer_kind");
const DECIDING = new Set<string>();
for (const q of (bank as unknown as BankLists).questions) comparedFields(q.condition, DECIDING);

/**
 * Pure: whether an option of this field, "other" aside, decides what is asked
 * next. Such a list can hold own words, but an option read from them is never
 * passed over by a press of Next (TASKS-TEDI 152).
 */
export const decidesNext = (field: string): boolean => DECIDING.has(field);

/**
 * Pure: "__offers__": whether the options are the person's own things. The answer is a
 * record's id, "all of them" (ALL_CODE), or words, which no reader takes for an id.
 */
export const ofOwnThings = (spec: { vocabulary_id?: string }): boolean =>
  /^__\w+__$/.test(spec.vocabulary_id ?? "");

/** Pure: whether what own words are nearest to is kept beside them: the bank says so (rule 4). */
export const takesNearest = (
  spec: Pick<InputSpec, "type" | "vocabulary_id" | "nearest">,
): boolean => spec.nearest === true && takesOwnWords(spec) && !ofOwnThings(spec);

/**
 * Pure: whether a choice has to be one of its options, a yes or no aside. Words
 * can't answer it, so what they come closest to is named for the owner to pick
 * from, and is kept nowhere.
 */
export const takesOptionsAlone = (spec: Pick<InputSpec, "type" | "vocabulary_id">): boolean =>
  (spec.type === "single_select" || spec.type === "multi_select") && !takesOwnWords(spec);

/** Every field whose own words keep a nearest, a row's as "offers.*.lifecycle". */
const NEAREST_AT = new Set<string>();
{
  const { questions, entity_schemas } = bank as unknown as {
    questions: readonly { writes_to: string; input: InputSpec }[];
    entity_schemas: Record<string, { fields: readonly { key: string; input: InputSpec }[] }>;
  };
  for (const { writes_to, input } of questions) {
    if (takesNearest(input)) NEAREST_AT.add(writes_to);
    for (const f of entity_schemas[input.entity_schema ?? ""]?.fields ?? []) {
      if (takesNearest(f.input)) NEAREST_AT.add(`${writes_to.split(".")[0]}.*.${f.key}`);
    }
  }
}
/** Pure: the same by a fact's own key, for a reader with no question at hand. */
export const takesNearestAt = (key: string): boolean =>
  NEAREST_AT.has(key.replace(/\.[0-9a-f-]{36}\./, ".*."));

/** Pure: whether this choice can hold words of the person's own. A yes or no can't. */
export function takesOwnWords(spec: Pick<InputSpec, "type" | "vocabulary_id">): boolean {
  return (
    (spec.type === "single_select" || spec.type === "multi_select") &&
    spec.vocabulary_id !== undefined &&
    !CLOSED.has(spec.vocabulary_id)
  );
}
