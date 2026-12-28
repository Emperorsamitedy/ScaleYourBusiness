// Reads the forecasts with a result, and the track record's own counts
// (lib/forecasts/load.ts), so the two never disagree. Read-only.

import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../../db";
import { forecastChecks } from "../../../db/schema";
import { trackRecord } from "../../forecasts/load";
import { TRACK_MIN_GRADED } from "../../forecasts/view";
import type { Loader } from "../model";
import { TRACK_FIGURE, trackFigure } from "../track";

export const loadTrack: Loader<"track"> = async ({ profile_id, now }) => {
  const record = await trackRecord(profile_id, now);
  if (record.graded < TRACK_MIN_GRADED) {
    return {
      status: "not_yet",
      reason: "graded",
      have: record.graded,
      need: TRACK_MIN_GRADED,
      href: "/history",
    };
  }
  const c = forecastChecks;
  const rows = await db
    .select({
      id: c.id,
      kind: c.kind,
      metric: c.metric,
      unit: c.unit,
      subject: c.subject,
      window_start: c.window_start,
      window_end: c.window_end,
      low_minor: c.low_minor,
      high_minor: c.high_minor,
      currency: c.currency,
      low_num: c.low_num,
      high_num: c.high_num,
      low_date: c.low_date,
      high_date: c.high_date,
      graded_at: c.graded_at,
      verdict: c.verdict,
      actual_minor: c.actual_minor,
      actual_num: c.actual_num,
      actual_date: c.actual_date,
    })
    .from(c)
    .where(
      and(
        eq(c.profile_id, profile_id),
        isNotNull(c.graded_at),
        inArray(c.verdict, ["inside", "above", "below"]),
      ),
    )
    .orderBy(desc(c.window_end), desc(c.id))
    .limit(TRACK_FIGURE.shown);
  const f = trackFigure(rows, record);
  return f
    ? { status: "ready", ...f }
    : { status: "not_yet", reason: "graded", have: record.graded, need: TRACK_MIN_GRADED };
};
