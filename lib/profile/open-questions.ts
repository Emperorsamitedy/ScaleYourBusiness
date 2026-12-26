// Which questions are still open for the person to answer: the one
// definition behind the fact sheet's "Still open" list (factsheet.ts) and
// the number beside "Fact sheet" in the menu (/api/nav), so the two can
// never disagree. A question is open when it applies to this business and
// its field holds no response yet (lib/scorer/completeness isResponse): an
// "I don't know" is an answer, a skipped question is not (rule 5). One a live
// connection measures is never asked for the first time (lib/interviewer/
// budget), so it is not open either: the interview's closing card, which
// leaves it out too, then counts the same.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { bankQuestions, bankVersions } from "../../db/schema";
import type { ConditionContext } from "../conditions/evaluate";
import type { FieldStatus } from "../core/field-status";
import { isMeasured } from "../interviewer/budget";
import { conditionHolds } from "../resolver/applicability";
import { isResponse } from "../scorer/completeness";

/**
 * Pure: the applicable questions whose field holds no response, without those
 * never put to the person because a live connection measures them. `measured`:
 * what the account's connections measure (measuredMetricsFor).
 */
export function stillOpen<Q extends { writes_to: string }>(
  applicable: readonly Q[],
  statusOf: (fieldKey: string) => FieldStatus | undefined,
  measured: ReadonlySet<string>,
): Q[] {
  return applicable.filter((q) => {
    const status = statusOf(q.writes_to);
    return !isResponse(status) && (status === "skipped" || !isMeasured(q.writes_to, measured));
  });
}

/** How far the answering has come: the three add up to every question there is for the person. */
export interface QuestionCounts {
  /** Holding a value, the owner's or a worked-out one. */
  answered: number;
  /** Answered "I don't know": not open, and not known either (rule 5). */
  unknown: number;
  /** The menu's number: never asked, or skipped. */
  open: number;
}

/** Pure: the applicable questions counted, by the same definition of open. */
export function questionCounts(
  applicable: readonly { writes_to: string }[],
  statusOf: (fieldKey: string) => FieldStatus | undefined,
  measured: ReadonlySet<string>,
): QuestionCounts {
  const responded = applicable.filter((q) => isResponse(statusOf(q.writes_to)));
  const unknown = responded.filter((q) => statusOf(q.writes_to) === "unknown").length;
  return {
    answered: responded.length - unknown,
    unknown,
    open: stillOpen(applicable, statusOf, measured).length,
  };
}

/**
 * How many questions are still open, for a read that runs every minute: one
 * query for what decides it (never the wording), over a condition context,
 * the current fields' statuses and what the connections measure, which the
 * caller has already read. Null when no question bank is loaded: not known,
 * never a guessed zero.
 */
export async function countOpenQuestions(
  ctx: ConditionContext,
  statuses: ReadonlyMap<string, FieldStatus>,
  measured: ReadonlySet<string>,
): Promise<number | null> {
  const questions = await db
    .select({ writes_to: bankQuestions.writes_to, condition: bankQuestions.condition })
    .from(bankQuestions)
    .innerJoin(
      bankVersions,
      and(eq(bankVersions.version, bankQuestions.bank_version), eq(bankVersions.is_current, true)),
    );
  if (questions.length === 0) return null;
  const applicable = questions.filter((q) => conditionHolds(q.condition, ctx));
  return stillOpen(applicable, (key) => statuses.get(key), measured).length;
}
