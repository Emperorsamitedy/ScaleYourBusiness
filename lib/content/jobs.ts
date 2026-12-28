// What each piece of a calendar is for (TASKS-MARKETING M-4): get noticed,
// build trust, or ask for the sale. And which of the owner's goals a post, a
// video or an email can move at all: a calendar never claims to serve "hire a
// second barista". Pure.

import type { PieceJob } from "../marketing/types";

export const PIECE_JOBS: readonly PieceJob[] = ["get_noticed", "build_trust", "ask_for_the_sale"];

export const isPieceJob = (v: unknown): v is PieceJob =>
  typeof v === "string" && (PIECE_JOBS as readonly string[]).includes(v);

/** The goal areas (focus_area vocabulary) marketing can move. */
export const MARKETING_GOAL_AREAS: readonly string[] = [
  "launch",
  "first_customers",
  "increase_revenue",
  "improve_marketing",
];

/**
 * Pure: the goals a calendar may serve. One whose area is known and isn't
 * marketing's is left out; one with no area was typed on the Posts page, beside
 * the calendar, where no area is asked, and stays.
 */
export function marketingGoals<T extends { area: string | null }>(goals: readonly T[]): T[] {
  return goals.filter((g) => g.area === null || MARKETING_GOAL_AREAS.includes(g.area));
}

/**
 * Pure: the job of a channel's nth video (0-based). A trend is there to be
 * seen; the straight demos between them take turns, trust before the sale.
 */
export function videoJob(n: number): PieceJob {
  if (n % 2 === 1) return "get_noticed";
  return n % 4 === 0 ? "build_trust" : "ask_for_the_sale";
}

/** Pure: with nothing but the offer to write about, the pieces take the three jobs in turn. */
export const jobInTurn = (n: number): PieceJob => PIECE_JOBS[n % PIECE_JOBS.length]!;

/** What the words of a post or an email have to do, by its job. */
export const JOB_BRIEF: Readonly<Record<PieceJob, string>> = {
  get_noticed:
    "Its job is to be noticed by someone who has never heard of the business: open on what they know from their own day, and don't ask them to buy.",
  build_trust:
    "Its job is to build trust: show one real, checkable detail, and don't ask them to buy.",
  ask_for_the_sale:
    "Its job is to ask for the sale: say what it is and the one next step to take, once and plainly.",
};
