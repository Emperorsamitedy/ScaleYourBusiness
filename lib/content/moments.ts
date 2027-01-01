// TASKS-TEDI 160: what is coming up, for a brief: the public holidays where
// the business sells, and its own next busy weeks. They help choose the moment
// a video shows. They are no source: nothing here may be promised to a viewer.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles } from "../../db/schema";
import { englishTr } from "../i18n/tr";
import type { SeasonResult } from "../seasons/forecast";
import { loadSeasons } from "../seasons/load";
import { publicHolidays, shiftDays } from "../signals/holidays";

/** How far ahead a brief looks: a video needs filming first. */
export const MOMENTS = { days: 42, weeks: 6, holidays: 8 } as const;

/** Pure: whole days from one day to another ("2026-12-01"). */
export const daysBetween = (from: string, to: string): number =>
  Math.round(
    (Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) /
      86_400_000,
  );

/**
 * Pure: the holidays ahead where the business sells, one line a day, and which
 * countries have no calendar here (a gap is said, never read as "no holiday").
 */
export function holidayMoments(countries: readonly string[], today: string): string[] {
  const name = englishTr("signals");
  const days = new Map<string, { date: string; name: string; countries: string[] }>();
  const uncovered: string[] = [];
  for (const country of new Set(countries)) {
    const answer = publicHolidays(country, today, shiftDays(today, MOMENTS.days));
    if (!answer.covered) {
      uncovered.push(country);
      continue;
    }
    for (const h of answer.holidays) {
      const id = `${h.date} ${h.key}`;
      const day = days.get(id) ?? { date: h.date, name: name(`holiday.${h.key}`), countries: [] };
      day.countries.push(country);
      days.set(id, day);
    }
  }
  const lines = [...days.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MOMENTS.holidays)
    .map((d) => `${d.date}: ${d.name} (public holiday, ${d.countries.join(", ")})`);
  return lines.length > 0 && uncovered.length > 0
    ? [...lines, `Holidays not known for: ${uncovered.slice(0, MOMENTS.holidays).join(", ")}`]
    : lines;
}

/** Pure: the business's own next busy weeks, when its history shows some soon. No figure. */
export function busyMoment(result: SeasonResult): string | null {
  if (result.status !== "ready") return null;
  const next = result.upcoming.find(
    (u) => u.run.kind === "busy" && (u.in_progress || u.starts_in_weeks <= MOMENTS.weeks),
  );
  if (!next) return null;
  return next.in_progress
    ? `Now, to ${next.ends_on}: busy weeks for the business, going by last year`
    : `${next.starts_on} to ${next.ends_on}: busy weeks for the business, going by last year`;
}

/** Everything coming up for one business, soonest first within each kind. */
export async function comingUp(
  profileId: string,
  countries: readonly string[],
  now: Date,
): Promise<string[]> {
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  const busy = profile
    ? busyMoment((await loadSeasons(profile.account_id, profileId, now)).result)
    : null;
  return [...holidayMoments(countries, now.toISOString().slice(0, 10)), ...(busy ? [busy] : [])];
}
