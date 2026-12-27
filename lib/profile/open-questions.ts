// Which questions are still open for the person to answer: the one
// definition behind the fact sheet's "Still open" list (factsheet.ts), the
// number beside "Fact sheet" in the menu, the bell's list (/api/nav) and the
// journey's "enough answered" (lib/journey), so they can never disagree. A
// question is open when it applies to this business and its field holds no
// response yet (lib/scorer/completeness isResponse): an "I don't know" is an
// answer, a skipped question is not (rule 5). One a live connection measures
// is never asked for the first time (lib/interviewer/budget), so it is not
// open either: the interview's closing card, which leaves it out too, then
// counts the same. One the person left out, because an earlier answer settles
// it (lib/intake/leftover), does not apply, so it is in none of these.
//
// A question handed to Lex (lib/intake/look-up/standing, TASKS-TEDI 101) is
// in none of these either while Lex looks, or once Lex and the person have
// both given up on it. It is one thing open while what Lex found waits for a
// yes, and while it is asked again in other words.

import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { bankQuestions, bankVersions } from "../../db/schema";
import type { ConditionContext } from "../conditions/evaluate";
import type { FieldStatus } from "../core/field-status";
import type { LookUps } from "../intake/look-up/standing";
import { NO_LOOK_UPS, isHeld } from "../intake/look-up/standing";
import { isMeasured } from "../interviewer/budget";
import { applies } from "../resolver/applicability";
import { PRIORITY_WEIGHTS, isResponse } from "../scorer/completeness";

/**
 * Pure: the applicable questions whose field holds no response, without those
 * never put to the person because a live connection measures them. `measured`:
 * what the account's connections measure (measuredMetricsFor). `lookUps`:
 * where the questions handed to Lex stand (the condition context's look_ups).
 */
export function stillOpen<Q extends { writes_to: string }>(
  applicable: readonly Q[],
  statusOf: (fieldKey: string) => FieldStatus | undefined,
  measured: ReadonlySet<string>,
  lookUps: LookUps,
): Q[] {
  return applicable.filter((q) => {
    const standing = lookUps.get(q.writes_to);
    if (standing !== undefined) {
      if (standing === "back") return !isMeasured(q.writes_to, measured);
      return !isHeld(standing);
    }
    const status = statusOf(q.writes_to);
    return !isResponse(status) && (status === "skipped" || !isMeasured(q.writes_to, measured));
  });
}

/**
 * Pure: the applicable questions answered "Not sure" (rule 5: an answer, so
 * never among those still open, and not a value either). The fact sheet lists
 * them to be answered once the person knows, and counts exactly this list
 * (TASKS-TEDI 85). A detail left unknown because a web page did not say is on
 * a competitor's own record, never in a question's field, so it is not here.
 * One Lex looks for is not the person's to answer now, or is open again.
 */
export function notSure<Q extends { writes_to: string }>(
  applicable: readonly Q[],
  statusOf: (fieldKey: string) => FieldStatus | undefined,
  lookUps: LookUps,
): Q[] {
  return applicable.filter((q) => statusOf(q.writes_to) === "unknown" && !lookUps.has(q.writes_to));
}

/** How far the answering has come: the three add up to every question there is for the person now. */
export interface QuestionCounts {
  /** Holding a value, the owner's or a worked-out one. */
  answered: number;
  /** Answered "Not sure" (notSure above): not open, and not known either (rule 5). */
  unknown: number;
  /** The menu's number: never asked, or skipped. */
  open: number;
}

/** Pure: the applicable questions counted, by the same definition of open. */
export function questionCounts(
  applicable: readonly { writes_to: string }[],
  statusOf: (fieldKey: string) => FieldStatus | undefined,
  measured: ReadonlySet<string>,
  lookUps: LookUps,
): QuestionCounts {
  return {
    answered: applicable.filter((q) => {
      const status = statusOf(q.writes_to);
      return isResponse(status) && status !== "unknown";
    }).length,
    unknown: notSure(applicable, statusOf, lookUps).length,
    open: stillOpen(applicable, statusOf, measured, lookUps).length,
  };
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
 * for a read that runs every minute: one query, over a condition context, the
 * current fields' statuses and what the connections measure, which the caller
 * has already read. Null when no question bank is loaded: not known, never a
 * guessed empty list.
 */
export async function openQuestions(
  ctx: ConditionContext,
  statuses: ReadonlyMap<string, FieldStatus>,
  measured: ReadonlySet<string>,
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
  const applicable = questions.filter((q) => applies(q, ctx));
  return stillOpen(applicable, (key) => statuses.get(key), measured, ctx.look_ups ?? NO_LOOK_UPS)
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
  measured: ReadonlySet<string>,
): Promise<number | null> {
  return (await openQuestions(ctx, statuses, measured))?.length ?? null;
}
