// When the next weekly summary goes, as Settings says it (TASKS-TEDI 30).
// Pure, and apart from ./week: a screen in the browser reads that file, and
// ../push/plan here reaches code that only runs on the server.

import { localParts } from "../push/plan";

const DAY_MS = 86_400_000;

/** When the weekly beat runs, in UTC: vercel.json's "0 6 * * 1" for /api/cron/weekly-watch. */
export const SUMMARY_RUN = { weekday: 1, hour: 6 } as const;

export interface NextSummary {
  /** The weekday it is there: far enough west of UTC, Monday 06:00 is still Sunday evening. */
  weekday: "monday" | "sunday";
  /** Whole calendar days from today in that zone: 0 is today. */
  in_days: number;
}

/** The next weekly run after `now`, as a calendar in `zone` counts it. */
export function nextSummary(now: Date, zone: string): NextSummary {
  const run = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), SUMMARY_RUN.hour),
  );
  run.setUTCDate(run.getUTCDate() + ((SUMMARY_RUN.weekday - run.getUTCDay() + 7) % 7));
  if (run.getTime() <= now.getTime()) run.setUTCDate(run.getUTCDate() + 7);
  const there = Date.parse(localParts(run, zone).date);
  return {
    weekday: new Date(there).getUTCDay() === 0 ? "sunday" : "monday",
    in_days: Math.round((there - Date.parse(localParts(now, zone).date)) / DAY_MS),
  };
}
