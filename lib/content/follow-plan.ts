// How a calendar follows the approved marketing plan (TASKS-MARKETING M-2):
// its channels at its pace, its goal, and its pieces' jobs in the numbers the
// plan shows. A calendar of two weeks takes two weeks' share, and the next one
// goes on where it stopped. Pure.

import { daysBetween } from "../marketing/days";
import type { AccountStart, MarketingPlanBody, PieceJob } from "../marketing/types";
import { PIECE_JOBS } from "./jobs";

/**
 * Pure: every piece's job in order, each job spread evenly over the plan and
 * used exactly as often as the plan says. M-8: on a page with nothing on it yet,
 * what is there to see and to trust goes out before anything asks for the sale.
 */
export function jobOrder(
  jobs: Readonly<Record<PieceJob, number>>,
  account: AccountStart | null = null,
): PieceJob[] {
  if (account === "empty" && jobs.ask_for_the_sale > 0) {
    const first = jobOrder({ ...jobs, ask_for_the_sale: 0 });
    return [...first, ...Array<PieceJob>(jobs.ask_for_the_sale).fill("ask_for_the_sale")];
  }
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

/**
 * Pure: takes the next job for one piece out of `left`. An email goes to people
 * who already know the business and agreed to be written to, so being noticed is
 * left to a post or a video, and the email takes the next job after it (M-8).
 */
export function takeJob(left: PieceJob[], email: boolean): PieceJob | null {
  const at = email ? left.findIndex((j) => j !== "get_noticed") : 0;
  return left.splice(Math.max(0, at), 1)[0] ?? null;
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
  const order = jobOrder(body.jobs, body.funnel?.account ?? null);
  const before =
    Math.floor(daysBetween(body.from, start) / 7) * channels.reduce((n, c) => n + c.per_week, 0);
  return {
    channels,
    weeks: Math.min(weeks, left),
    goal_key: body.goal?.value.field_key ?? null,
    jobAt: (n) => (order.length === 0 ? null : order[(before + n) % order.length]!),
  };
}
