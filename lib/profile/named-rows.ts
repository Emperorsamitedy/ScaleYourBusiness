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

/** The ids a list's answer names; null when it has no answer (never asked, skipped, "I don't know"). */
export function idsNamed(answer: ListAnswer): string[] | null {
  if (!answer || !VALUE_BEARING_STATUSES.has(answer.status as FieldStatus)) return null;
  const ids = (answer.value as { entity_ids?: unknown } | null)?.entity_ids;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : null;
}

/** "None": the list was answered, and there is nothing on it. Not a gap (rule 5). */
export const saidNone = (answer: ListAnswer): boolean => idsNamed(answer)?.length === 0;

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
