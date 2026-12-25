// The weekly summary's calendar — idea 42. Pure.
//
// One email per account per ISO week (UTC): the week key is the
// idempotency key, so a cron that fires twice on a Monday, or is re-run by
// hand on the Wednesday, finds the week already claimed. What the email
// covers is the seven days up to the moment it is composed — the weekly
// beat runs every Monday, so consecutive emails tile the calendar.

import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";
import { rangeOf } from "../i18n/range";
import { localParts } from "../push/plan";
import { parseInstant } from "../watch/watch-view";

const DAY_MS = 86_400_000;

/** "2026-W44": the ISO 8601 week-numbering year and week of an instant, in UTC. */
export function isoWeek(at: Date): string {
  const day = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  // ISO weeks start on Monday; the week belongs to the year of its Thursday.
  const weekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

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

export interface SummaryWindow {
  /** Exclusive lower bound, ISO instant. */
  from: string;
  /** Inclusive upper bound, ISO instant. */
  to: string;
}

/** The seven days the email reports on, ending now. */
export function summaryWindow(now: Date): SummaryWindow {
  return {
    from: new Date(now.getTime() - 7 * DAY_MS).toISOString(),
    to: now.toISOString(),
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A Postgres timestamp ("2026-10-27 00:00:00+00") or an ISO string, as a Date. */
export function instant(at: string): Date {
  return new Date(parseInstant(at));
}

/**
 * "Mon 20 Oct" in UTC, as the watch screen prints a day. L-6: another
 * language writes its own ("Mo., 20. Okt.", "10月20日周一").
 */
export function dayLabel(at: string, locale: AppLocale = "en"): string {
  const d = instant(at);
  if (locale !== "en") {
    return new Intl.DateTimeFormat(intlTag(locale), {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(d);
  }
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/**
 * "20 Oct to 26 Oct 2026": the window as the email's heading prints it. L-6:
 * another language joins the two days with its own word ("20. Okt. bis 26. Okt. 2026"),
 * never the long dash the platform's own range would draw (L7).
 */
export function windowLabel(w: SummaryWindow, locale: AppLocale = "en"): string {
  const a = instant(w.from);
  const b = instant(w.to);
  if (locale !== "en") {
    const tag = intlTag(locale);
    const from = new Intl.DateTimeFormat(tag, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(a);
    const to = new Intl.DateTimeFormat(tag, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(b);
    return rangeOf(from, to, locale);
  }
  return `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} to ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}
