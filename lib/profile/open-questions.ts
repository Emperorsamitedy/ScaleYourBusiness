// Which questions are still open for the person to answer: the one
// definition behind the fact sheet's "Still open" list (factsheet.ts), the
// number beside "Fact sheet" in the menu, the bell's list (/api/nav) and the
// journey's "enough answered" (lib/journey), so they can never disagree. A
// question is open when it applies to this business and its field holds no
// response yet (lib/scorer/completeness isResponse): an "I don't know" is an
// answer, a skipped question is not (rule 5).

import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { bankQuestions, bankVersions } from "../../db/schema";
import type { ConditionContext } from "../conditions/evaluate";
import type { FieldStatus } from "../core/field-status";
import { conditionHolds } from "../resolver/applicability";
import { PRIORITY_WEIGHTS, isResponse } from "../scorer/completeness";

/** Pure: the applicable questions whose field holds no response. */
export function stillOpen<Q extends { writes_to: string }>(
  applicable: readonly Q[],
  statusOf: (fieldKey: string) => FieldStatus | undefined,
): Q[] {
  return applicable.filter((q) => !isResponse(statusOf(q.writes_to)));
}

/** An open question as the menu's reads need it: no help text, no condition. */
export interface OpenQuestion {
  id: string;
  writes_to: string;
  priority: keyof typeof PRIORITY_WEIGHTS;
  /** The bank's English prompt; the caller words it in the reader's language. */
  prompt: string;
}

/**
 * The questions still open, the most useful first (the fact sheet's order),
 * for a read that runs every minute: one query, over a condition context and
 * the current fields' statuses the caller has already read. Null when no
 * question bank is loaded: not known, never a guessed empty list.
 */
export async function openQuestions(
  ctx: ConditionContext,
  statuses: ReadonlyMap<string, FieldStatus>,
): Promise<OpenQuestion[] | null> {
  const questions = await db
    .select({
      id: bankQuestions.id,
      writes_to: bankQuestions.writes_to,
      priority: bankQuestions.priority,
      prompt: sql<string | null>`${bankQuestions.prompt} ->> 'en'`,
      condition: bankQuestions.condition,
    })
    .from(bankQuestions)
    .innerJoin(
      bankVersions,
      and(eq(bankVersions.version, bankQuestions.bank_version), eq(bankVersions.is_current, true)),
    );
  if (questions.length === 0) return null;
  const applicable = questions.filter((q) => conditionHolds(q.condition, ctx));
  return stillOpen(applicable, (key) => statuses.get(key))
    .map((q) => ({
      id: q.id,
      writes_to: q.writes_to,
      priority: q.priority,
      prompt: q.prompt ?? q.id,
    }))
    .sort(
      (a, b) =>
        PRIORITY_WEIGHTS[b.priority] - PRIORITY_WEIGHTS[a.priority] || a.id.localeCompare(b.id),
    );
}

/** How many questions are still open; null when no question bank is loaded. */
export async function countOpenQuestions(
  ctx: ConditionContext,
  statuses: ReadonlyMap<string, FieldStatus>,
): Promise<number | null> {
  return (await openQuestions(ctx, statuses))?.length ?? null;
}
