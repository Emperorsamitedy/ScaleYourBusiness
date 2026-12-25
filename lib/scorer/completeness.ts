// Completeness scorer — data-model-v1.md §8.2, step 21.
//
// Deterministic arithmetic (cost rule: no LLM for what code can do), and
// scored over the APPLICABLE question set only — a services-only business
// is not "incomplete" for inventory questions that don't exist for it.
//
// An explicit unknown COUNTS as progress: the intake asked, the owner
// answered honestly, and the gap itself is a finding (rule 5). It counts
// for core_complete in full, as §8.2 says, but for `overall` at half its
// weight (audit 2026-12-20, S4): a profile read "99% complete" while its
// country, ad budget, supplier payer and stock were all unknown. `known`
// is the share with an actual value, and `unknown_gaps` names the core
// and important facts the owner doesn't know. Skipped and never-asked
// questions earn nothing.

import type { ConditionContext } from "../conditions/evaluate";
import type { FieldStatus } from "../core/field-status";
import { VALUE_BEARING_STATUSES } from "../core/field-status";
import { isoDateTime } from "../core/iso";
import type { ISODateTime } from "../core/iso";
import type { ApplicableQuestion } from "../resolver/applicability";
import { applicableQuestions, buildConditionContext } from "../resolver/applicability";
import type { ProfileSection } from "../profile/sections";

/**
 * §8.2: core weighs heavily, optional barely at all — an owner who has
 * answered the important 25 sees a high score, not a demoralising 8%.
 */
/** S4: what an explicit "I don't know" earns of its weight in `overall`. */
export const UNKNOWN_CREDIT = 0.5;

export const PRIORITY_WEIGHTS: Readonly<Record<ApplicableQuestion["priority"], number>> = {
  core: 5,
  important: 2,
  deep: 1,
  optional: 0.1,
};

export interface CompletenessScore {
  /** 0–1, weighted by priority, over applicable questions only; an unknown earns half. */
  overall: number;
  /** 0–1, the same weights, counting only questions with a value (S4). */
  known: number;
  /** writes_to of applicable core and important questions answered "I don't know". */
  unknown_gaps: string[];
  by_section: ReadonlyMap<ProfileSection, number>;
  /** Every applicable core question answered — explicit unknown counts. */
  core_complete: boolean;
  /** writes_to of applicable core questions with no response yet. */
  blocking_gaps: string[];
  computed_at: ISODateTime;
}

/** A question's completeness input: its weight class and whether it got a response. */
export interface ScorableQuestion {
  priority: ApplicableQuestion["priority"];
  section: ProfileSection;
  writes_to: string;
  /** answered, inferred, or explicit unknown — skipped/unasked are not responses. */
  responded: boolean;
  /** The response is an explicit unknown: asked, but the fact is still missing (S4). */
  unknown?: boolean;
}

/** Pure core of the scorer — trivially unit-testable. */
export function scoreQuestions(
  questions: readonly ScorableQuestion[],
  computedAt: ISODateTime,
): CompletenessScore {
  let weightTotal = 0;
  let weightResponded = 0;
  let weightKnown = 0;
  const sectionTotals = new Map<ProfileSection, { total: number; responded: number }>();

  for (const q of questions) {
    const weight = PRIORITY_WEIGHTS[q.priority];
    weightTotal += weight;
    const s = sectionTotals.get(q.section) ?? { total: 0, responded: 0 };
    s.total += weight;
    if (q.responded) {
      const earned = q.unknown === true ? weight * UNKNOWN_CREDIT : weight;
      weightResponded += earned;
      s.responded += earned;
      if (q.unknown !== true) weightKnown += weight;
    }
    sectionTotals.set(q.section, s);
  }

  const by_section = new Map<ProfileSection, number>();
  for (const [section, s] of sectionTotals) {
    by_section.set(section, s.total === 0 ? 1 : s.responded / s.total);
  }

  const coreGaps = questions.filter((q) => q.priority === "core" && !q.responded);

  return {
    overall: weightTotal === 0 ? 1 : weightResponded / weightTotal,
    known: weightTotal === 0 ? 1 : weightKnown / weightTotal,
    unknown_gaps: questions
      .filter(
        (q) =>
          q.responded &&
          q.unknown === true &&
          (q.priority === "core" || q.priority === "important"),
      )
      .map((q) => q.writes_to),
    by_section,
    core_complete: coreGaps.length === 0,
    blocking_gaps: coreGaps.map((q) => q.writes_to),
    computed_at: computedAt,
  };
}

/**
 * Pure: whether a field's status is a response: a value, or an explicit
 * unknown. Skipped, unasked and never recorded are not (rule 5).
 */
export function isResponse(status: FieldStatus | undefined): boolean {
  return status !== undefined && (VALUE_BEARING_STATUSES.has(status) || status === "unknown");
}

function responded(ctx: ConditionContext, writesTo: string): boolean {
  return isResponse(ctx.get(writesTo)?.status);
}

/** Score a live profile: applicable questions × current field statuses. */
export async function computeCompleteness(profileId: string): Promise<CompletenessScore> {
  const [questions, ctx] = await Promise.all([
    applicableQuestions(profileId),
    buildConditionContext(profileId),
  ]);
  return scoreQuestions(
    questions.map((q) => ({
      priority: q.priority,
      section: q.section,
      writes_to: q.writes_to,
      responded: responded(ctx, q.writes_to),
      unknown: ctx.get(q.writes_to)?.status === "unknown",
    })),
    isoDateTime(new Date().toISOString()),
  );
}
