// How a calendar follows the approved marketing plan (TASKS-MARKETING M-2):
// its channels at its pace, its goal, and its pieces' jobs in the numbers the
// plan shows. A calendar of two weeks takes two weeks' share, and the next one
// goes on where it stopped. Pure.

import { daysBetween } from "../marketing/days";
import type { MarketingPlanBody, PieceJob } from "../marketing/types";
import { PIECE_JOBS } from "./jobs";

/**
 * Pure: every piece's job in order, each job spread evenly over the plan and
 * used exactly as often as the plan says.
 */
export function jobOrder(jobs: Readonly<Record<PieceJob, number>>): PieceJob[] {
  const total = PIECE_JOBS.reduce((n, j) => n + jobs[j], 0);
  const used: Record<PieceJob, number> = { get_noticed: 0, build_trust: 0, ask_for_the_sale: 0 };
  const out: PieceJob[] = [];
  for (let i = 1; i <= total; i++) {
    const behind = (j: PieceJob) => jobs[j] * i - used[j] * total;
    const next = PIECE_JOBS.filter((j) => used[j] < jobs[j]).reduce((a, b) =>
      behind(b) > behind(a) ? b : a,
    );
    used[next]++;
    out.push(next);
  }
  return out;
}

export interface Following {
  /** The plan's channels that are still on the fact sheet, the main one first. */
  channels: readonly { channel_id: string; per_week: number }[];
  /** How many weeks the calendar holds: never past the plan's last day. */
  weeks: number;
  /** goals.<id>.statement, or null when the plan has none. */
  goal_key: string | null;
  /** Pure: the job of the calendar's nth piece (0-based). */
  jobAt: (n: number) => PieceJob | null;
}

/**
 * Pure: what a calendar starting on `start` takes from the plan; null when the
 * plan doesn't cover that day, or none of its channels is left.
 */
export function followPlan(
  body: MarketingPlanBody,
  start: string,
  weeks: number,
  plannable: readonly string[],
): Following | null {
  const planned = body.channels?.value;
  if (!planned || start < body.from || start > body.to) return null;
  const all = [planned.main, ...(planned.second ? [planned.second] : [])];
  const channels = all
    .filter((c) => c.per_week > 0 && plannable.includes(c.channel))
    .map((c) => ({ channel_id: c.channel, per_week: c.per_week }));
  if (channels.length === 0) return null;
  const left = Math.ceil((daysBetween(start, body.to) + 1) / 7);
  const order = jobOrder(body.jobs);
  const before =
    Math.floor(daysBetween(body.from, start) / 7) * channels.reduce((n, c) => n + c.per_week, 0);
  return {
    channels,
    weeks: Math.min(weeks, left),
    goal_key: body.goal?.value.field_key ?? null,
    jobAt: (n) => (order.length === 0 ? null : order[(before + n) % order.length]!),
  };
}
