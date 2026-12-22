// A season coming round again: which stretches to warn of and the line the
// log stores (W-6). Pure, so the rules are pinned by unit tests; ./warnings
// reads the forecast and writes the line.

import type { SeasonResult, Upcoming } from "./forecast";
import { addDays, times } from "./forecast";

export const SEASON_WARNING_KIND = "season_warning";

export const SEASON_WARNING = {
  /** A stretch is warned of when it starts this many weeks from this Monday, at the latest… */
  lead_min_weeks: 2,
  /** …and at the earliest. Two weeks wide, so one missed weekly run still catches it. */
  lead_max_weeks: 3,
  /** A line for the same stretch written this recently is not written again. */
  rewrite_after_days: 6,
  /** Two stretch starts this close are one stretch, re-read as the weeks move. */
  same_within_days: 21,
} as const;

/** The stretches to warn of now, busy and quiet, none already under way. */
export function stretchesToWarn(result: SeasonResult): Upcoming[] {
  if (result.status !== "ready") return [];
  return result.upcoming.filter(
    (u) =>
      !u.in_progress &&
      u.starts_in_weeks >= SEASON_WARNING.lead_min_weeks &&
      u.starts_in_weeks <= SEASON_WARNING.lead_max_weeks,
  );
}

/** The line as the log stores it, its sentence matching "watchWords.log". */
export function seasonLine(u: Upcoming): { detail: string; meta: Record<string, unknown> } {
  const lead = u.run.kind === "busy" ? "Busy weeks ahead" : "Quiet weeks ahead";
  return {
    detail: `${lead}: last year the same ${u.run.weeks} weeks ran at ${times(u.run.index)} your normal week. This year they start on ${u.starts_on}, in ${u.starts_in_weeks} weeks.`,
    meta: {
      run: u.run.kind,
      starts_on: u.starts_on,
      ends_on: u.ends_on,
      starts_in_weeks: u.starts_in_weeks,
      weeks: u.run.weeks,
      index: u.run.index,
      last_year: { start: u.run.start, end: u.run.end },
    },
  };
}

/** Whether an earlier line's meta is this stretch. */
export function sameSeasonStretch(meta: unknown, u: Upcoming): boolean {
  const m = (meta ?? {}) as Record<string, unknown>;
  if (m.run !== u.run.kind || typeof m.starts_on !== "string") return false;
  const lo = addDays(u.starts_on, -SEASON_WARNING.same_within_days);
  const hi = addDays(u.starts_on, SEASON_WARNING.same_within_days);
  return m.starts_on >= lo && m.starts_on <= hi;
}
