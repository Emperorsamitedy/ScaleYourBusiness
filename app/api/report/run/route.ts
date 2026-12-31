// GET /api/report/run — how far the report being written is, and nothing
// else, so a screen can ask every few seconds without reading the whole
// report again (Levi's list of 30 December, point 1).

import { NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { logSafeError } from "../../../../lib/core/log-safe";
import type { RunningReport } from "../../../../lib/report/run-progress";
import { lastRunDone, runningReport } from "../../../../lib/report/runs";

export interface ReportRunState {
  running: RunningReport | null;
  /** The last run that ended wrote its report; false when it failed or was cut off. */
  done: boolean;
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    const running = await runningReport(access.profile_id);
    const body: ReportRunState = {
      running,
      done: running === null && (await lastRunDone(access.profile_id)),
    };
    return NextResponse.json(body);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "report_run_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
