// Home's next steps (docs/DASHBOARD-OVERHAUL.md C8) — pure. Up to three
// suggestions, worked out from what Home has already read and nothing
// else: no model call, no new figure. A decision waiting always comes
// first, so while one waits (or while the count is unknown) there are none.

import { INTERVIEW_WHAT_IS_OPEN, QUESTIONS_LEFT } from "../../lib/journey/stage";

export type NextStep = "questions" | "connect" | "analytics" | "buffer" | "goal";

export interface NextInput {
  /** Decisions waiting; null while the count is unknown. */
  pending: number | null;
  /** Questions still open; null while unknown. */
  open: number | null;
  /** Platforms whose figures or reviews are being read; null while unknown. */
  reading: number | null;
  /** The live-visitors line's state; null before its first reading. */
  live: "live" | "not_connected" | "paused" | "unavailable" | null;
  /** Whether the owner stated a cash buffer; null when the forecast refused or is unread. */
  buffer: boolean | null;
  /** Goals set; null while unknown. */
  goals: number | null;
}

/** The screen each step opens. */
export const NEXT_HREF: Readonly<Record<NextStep, string>> = {
  questions: INTERVIEW_WHAT_IS_OPEN,
  connect: "/connections",
  analytics: "/connections",
  buffer: "/cash",
  goal: "/progress",
};

/**
 * Pure: whether the business has told nothing yet. A person who signs up
 * lands on Home before any interview (L8), and Lex offers it in the headline;
 * it is not a step in the list below, which would say it twice. Unknown is
 * not "nothing": the offer waits for the count.
 */
export function knowsNothing(facts: number | null | undefined): boolean {
  return facts === 0;
}

/**
 * Pure: the steps, the most useful first. Only a known gap is a step: an
 * unknown is not a zero. While many questions are open (lib/journey's line),
 * answering them is the first step and connecting an account waits.
 */
export function nextSteps(i: NextInput, limit = 3): NextStep[] {
  if (i.pending === null || i.pending > 0) return [];
  const out: NextStep[] = [];
  if (i.open !== null && i.open >= QUESTIONS_LEFT) out.push("questions");
  else if (i.reading === 0) out.push("connect");
  else if (i.reading !== null && i.live === "not_connected") out.push("analytics");
  if (i.buffer === false) out.push("buffer");
  if (i.goals === 0) out.push("goal");
  return out.slice(0, limit);
}
