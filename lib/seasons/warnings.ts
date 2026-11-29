// A season coming round again, into the watch log — W-6 (2026-11-29).
//
// The season forecast (./forecast, idea 46) names last year's busy and quiet
// stretches that come round again in the next eight weeks, but only on the
// Seasons screen. This writes one line to the watch log, kind
// "season_warning", each week such a stretch starts two to three weeks from
// now: enough time to order stock or staff a busy run, or to keep cash back
// for a quiet one. The writer only writes, like the cash and stock writers:
// lib/warnings/sweep decides whether the line is news and raises its alert.
//
// Arithmetic over the forecast already made: no connector, no model, nothing
// proposed. The busy stretch's content push (lib/content/season-push) is a
// proposal of its own and is untouched. Stored in English (rule 7); the
// reader's language comes from "watchWords.log".

import { and, eq, gt } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, modeDecisions, watchActivity } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { loadSeasons } from "./load";
import {
  SEASON_WARNING,
  SEASON_WARNING_KIND,
  sameSeasonStretch,
  seasonLine,
  stretchesToWarn,
} from "./warning-line";

export { SEASON_WARNING, SEASON_WARNING_KIND } from "./warning-line";

/** Write this week's season lines for one business. Returns how many were written. */
export async function writeSeasonWarnings(
  profileId: string,
  now: Date = new Date(),
): Promise<number> {
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return 0;
  const view = await loadSeasons(profile.account_id, profileId, now);
  const due = stretchesToWarn(view.result);
  if (due.length === 0) return 0;

  const since = new Date(
    now.getTime() - SEASON_WARNING.rewrite_after_days * 86_400_000,
  ).toISOString();
  const recent = await db
    .select({ meta: watchActivity.meta })
    .from(watchActivity)
    .where(
      and(
        eq(watchActivity.profile_id, profileId),
        eq(watchActivity.kind, SEASON_WARNING_KIND),
        gt(watchActivity.at, since),
      ),
    );
  let written = 0;
  for (const u of due) {
    if (recent.some((r) => sameSeasonStretch(r.meta, u))) continue;
    const line = seasonLine(u);
    await db.insert(watchActivity).values({
      profile_id: profileId,
      at: now.toISOString(),
      kind: SEASON_WARNING_KIND,
      detail: line.detail,
      meta: line.meta,
    });
    written++;
  }
  return written;
}

/** The weekly beat: every business in care. One business's failure doesn't stop the rest. */
export async function runSeasonWarnings(
  now: Date = new Date(),
): Promise<{ written: number; failed: number }> {
  const inCare = await db
    .selectDistinct({ profile_id: modeDecisions.profile_id })
    .from(modeDecisions);
  let written = 0;
  let failed = 0;
  for (const { profile_id } of inCare) {
    try {
      written += await writeSeasonWarnings(profile_id, now);
    } catch (error) {
      failed++;
      console.error(
        JSON.stringify({ event: "season_warning_failed", profile_id, ...logSafeError(error) }),
      );
    }
  }
  return { written, failed };
}
