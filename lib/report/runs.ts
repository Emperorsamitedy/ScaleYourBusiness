// The runs that write a report (Levi's list of 30 December, point 1).
//
// A report takes minutes, and the page that asked for it was the only place
// that knew it was being written: leave it, come back, and it had to be
// asked for again. Every run is a row from the moment it starts, so the
// report page, the bell and History all say the same thing about it, and a
// second one can't start while the first is still going (one unfinished run
// per business, held by the database).

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "../../db";
import { diagnosisReports, reportRuns } from "../../db/schema";
import { isoDateTime } from "../core/iso";
import type { ReportStep, RunningReport } from "./run-progress";
import { isReportStep, percentOf, stoodStill } from "./run-progress";

type RunRow = typeof reportRuns.$inferSelect;
type Outcome = NonNullable<RunRow["outcome"]>;

const at = (now: Date) => isoDateTime(now.toISOString());

async function openRun(profileId: string): Promise<RunRow | null> {
  const [row] = await db
    .select()
    .from(reportRuns)
    .where(and(eq(reportRuns.profile_id, profileId), isNull(reportRuns.finished_at)))
    .limit(1);
  return row ?? null;
}

const viewOf = (row: RunRow, now: Date): RunningReport => {
  const step: ReportStep = isReportStep(row.step) ? row.step : "reading";
  return {
    id: row.id,
    started_at: row.started_at,
    step,
    percent: percentOf(step, row.step_at, now),
  };
};

/** The report being written for this business right now, or null. One cut off is not running. */
export async function runningReport(
  profileId: string,
  now = new Date(),
): Promise<RunningReport | null> {
  const row = await openRun(profileId);
  return row && !stoodStill(row.step_at, now) ? viewOf(row, now) : null;
}

/**
 * Start a run. Null when one is already going: the caller shows that one
 * instead. One that was cut off is closed as stopped first.
 */
export async function startRun(profileId: string, now = new Date()): Promise<string | null> {
  const open = await openRun(profileId);
  if (open) {
    if (!stoodStill(open.step_at, now)) return null;
    await finishRun(open.id, "stopped", null, now);
  }
  const [row] = await db
    .insert(reportRuns)
    .values({ profile_id: profileId, started_at: at(now), step_at: at(now) })
    // Two presses at once: the unfinished-run index lets one of them in.
    .onConflictDoNothing()
    .returning({ id: reportRuns.id });
  return row?.id ?? null;
}

/** The run has come to its next step. */
export async function moveRun(runId: string, step: ReportStep, now = new Date()): Promise<void> {
  await db
    .update(reportRuns)
    .set({ step, step_at: at(now) })
    .where(and(eq(reportRuns.id, runId), isNull(reportRuns.finished_at)));
}

/** The run is over. A finished run is never opened or closed again. */
export async function finishRun(
  runId: string,
  outcome: Outcome,
  reportId: string | null = null,
  now = new Date(),
): Promise<void> {
  await db
    .update(reportRuns)
    .set({ finished_at: at(now), outcome, report_id: reportId })
    .where(and(eq(reportRuns.id, runId), isNull(reportRuns.finished_at)));
}

/** Whether the run that ended last wrote its report. False when none has ended. */
export async function lastRunDone(profileId: string): Promise<boolean> {
  const [row] = await db
    .select({ outcome: reportRuns.outcome })
    .from(reportRuns)
    .where(and(eq(reportRuns.profile_id, profileId), isNotNull(reportRuns.finished_at)))
    .orderBy(desc(reportRuns.finished_at))
    .limit(1);
  return row?.outcome === "done";
}

/** A report as History lists it. */
export interface ReportLine {
  id: string;
  at: string;
  version: number;
  /** How far it is, while it is still being written. */
  percent: number | null;
}

/** The business's reports, newest first, the one being written on top. */
export async function reportLines(profileId: string, now = new Date()): Promise<ReportLine[]> {
  const [rows, running] = await Promise.all([
    db
      .select({
        id: diagnosisReports.id,
        at: diagnosisReports.generated_at,
        version: diagnosisReports.version,
      })
      .from(diagnosisReports)
      .where(eq(diagnosisReports.profile_id, profileId))
      .orderBy(desc(diagnosisReports.generated_at)),
    runningReport(profileId, now),
  ]);
  const written = rows.map((r) => ({ ...r, version: r.version ?? 1, percent: null }));
  if (!running) return written;
  return [
    {
      id: running.id,
      at: running.started_at,
      version: (written[0]?.version ?? 0) + 1,
      percent: running.percent,
    },
    ...written,
  ];
}
