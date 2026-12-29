// Which rows of a list still count (TASKS-TEDI 73, 74). Pure.
//
// The rows of a list question are rows of a table, and its answer names them:
// { entity_ids: [...] }. Answering again names other rows; the old ones stay,
// as history (rule 3). So a reader that counts every row of the table counts
// costs that were replaced, and one that sees no rows cannot tell "none" from
// "never asked". Both are read from the answer here.
//
// Only lists whose rows come from their own question are read this way.
// Competitors are also found by research, goals are also set on /content, and
// what a business sells is never taken off by an answer: their rows all count.

import { VALUE_BEARING_STATUSES } from "../core/field-status";
import type { FieldStatus } from "../core/field-status";

/** The longest answer in words a list keeps. */
export const MAX_IN_WORDS = 2000;

/**
 * A list's answer in the person's own words (TASKS-TEDI 153), exactly as they
 * were given; null when it has none. They stand with the rows, or without any:
 * then the answer has no entity_ids, since an empty list there says "None".
 */
export function inWordsOf(value: unknown): string | null {
  const words = (value as { in_words?: unknown } | null | undefined)?.in_words;
  return typeof words === "string" && words.trim() !== "" ? words : null;
}

/** A list's answer as it is stored: the rows it names, the person's words, or both. */
export const listAnswer = (
  ids: readonly string[],
  words: string | null,
): { entity_ids?: string[]; in_words?: string } => ({
  ...(ids.length > 0 || words === null ? { entity_ids: [...ids] } : {}),
  ...(words === null ? {} : { in_words: words }),
});

/** What a reader knows of a fact: enough to read a list's answer. */
export type ListAnswer = { status: string; value: unknown } | null | undefined;

/** The questions that name a table's rows. A cost row belongs to the one its bucket says. */
const LISTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  cost_items: { fixed: "costs.fixed_monthly", variable: "costs.variable" },
  suppliers: { "": "suppliers" },
  customer_segments: { "": "customers.segments" },
};

/** The keys to read before rowsStillNamed can judge a table's rows. */
export const listKeysOf = (spine: string): string[] => Object.values(LISTS[spine] ?? {});

/** Whether a row can be taken off this list: only where its answer alone says which rows count. */
export const rowsComeOff = (writesTo: string): boolean =>
  Object.values(LISTS).some((l) => Object.values(l).includes(writesTo));

/** Every row of the table that belongs to a list, named by its answer or by an earlier one. */
export function rowsOfList(
  writesTo: string,
  rows: readonly { spine: string; id: string; kind: string | null }[],
): string[] {
  for (const [spine, lists] of Object.entries(LISTS)) {
    const bucket = Object.keys(lists).find((b) => lists[b] === writesTo);
    if (bucket === undefined) continue;
    return rows
      .filter((r) => r.spine === spine && (bucket === "" || r.kind === bucket))
      .map((r) => r.id);
  }
  return [];
}

/**
 * The ids a list's answer names; null when it has no answer (never asked,
 * skipped, "I don't know"). An answer in words alone names none.
 */
export function idsNamed(answer: ListAnswer): string[] | null {
  if (!answer || !VALUE_BEARING_STATUSES.has(answer.status as FieldStatus)) return null;
  const ids = (answer.value as { entity_ids?: unknown } | null)?.entity_ids;
  if (Array.isArray(ids)) return ids.filter((x): x is string => typeof x === "string");
  return inWordsOf(answer.value) === null ? null : [];
}

/** "None": the list was answered, and there is nothing on it. Not a gap (rule 5). */
export const saidNone = (answer: ListAnswer): boolean =>
  idsNamed(answer)?.length === 0 && inWordsOf(answer?.value) === null;

/**
 * The rows that count: every one an answer names, and every one whose own
 * question holds no answer to judge it by.
 */
export function rowsStillNamed<T extends { id: string }>(
  spine: string,
  rows: readonly T[],
  answerOf: (key: string) => ListAnswer,
  bucketOf: (row: T) => string = () => "",
): T[] {
  const lists = LISTS[spine];
  if (!lists) return [...rows];
  const named = new Map(Object.entries(lists).map(([b, key]) => [b, idsNamed(answerOf(key))]));
  return rows.filter(
    (row) =>
      (named.get(bucketOf(row)) ?? null) === null ||
      [...named.values()].some((ids) => ids?.includes(row.id)),
  );
}
