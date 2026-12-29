// A list told in the person's own words (TASKS-TEDI 153): the names in them
// that can go on the list as rows. Pure but for the reading itself.

import { saysAnything } from "@/lib/intake/own-answer";
import { plainWords, saysNobody, saysUnknown } from "@/lib/intake/said-words";
import type { EntityField, IntakeQuestion } from "@/lib/intake/types";
import { understand } from "./understand";

/** A form's own list and Lex's take this many rows at most. */
const ROWS_MAX = 20;
/** The person has pressed Next: past this their words are kept as they are. */
const WAIT_MS = 10_000;

/** The field a row is named by: the first of those asked at once, or the first of all. */
export const anchorOf = (fields: readonly EntityField[]): EntityField | undefined =>
  fields.find((f) => f.priority === "core") ?? fields[0];

/**
 * Pure: what words written for a list are. "Not sure" and "nobody" are the
 * answers the question has a button for, and "???" is none at all; anything
 * else is kept as it was written.
 */
export function wordsAre(
  words: string,
  question: Pick<IntakeQuestion, "allow_none">,
): "nothing" | "unknown" | "none" | "words" {
  if (!saysAnything(words)) return "nothing";
  if (saysUnknown(words)) return "unknown";
  return question.allow_none && saysNobody(words) ? "none" : "words";
}

/** Pure: a name as the row it becomes; null where a row isn't named in words. */
export function rowNamed(
  fields: readonly EntityField[],
  name: string,
): Record<string, unknown> | null {
  const anchor = anchorOf(fields);
  return anchor?.input_type === "text" ? { [anchor.key]: name } : null;
}

/** Pure: the names read that are not on the list yet, while it has room. */
export function namesToOffer(
  names: readonly string[],
  fields: readonly EntityField[],
  /** What names each row already there. */
  rows: readonly string[],
): string[] {
  if (rowNamed(fields, "") === null) return [];
  const there = new Set(rows.map(plainWords));
  return names
    .filter((n) => !there.has(plainWords(n)))
    .slice(0, Math.max(0, ROWS_MAX - rows.length));
}

/** The names in an answer; none when it names nobody, or nobody could read it in time. */
export async function namesIn(questionId: string, words: string): Promise<string[]> {
  const late = new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS));
  const read = await Promise.race([understand(questionId, null, words, true), late]);
  return read?.kind === "names" ? read.names : [];
}
