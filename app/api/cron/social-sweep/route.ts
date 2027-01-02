// GET /api/cron/social-sweep — the hourly check of comments and messages on
// every account connected through the posting service (TASKS-TEDI 190): what
// the service's events missed, answers a cut-off left open, erasures still due
// there, and once a day what is older than ScaleX keeps it. A run of its own,
// so it never takes the time posts and orders need. Called at :32 by
// .github/workflows/social-sweep.yml, and once a day by Vercel.
// `Authorization: Bearer ${CRON_SECRET}` only.

import { type NextRequest, NextResponse } from "next/server";
import { logSafeError } from "../../../../lib/core/log-safe";
import { SOCIAL_SWEEP_MARK, setMark } from "../../../../lib/core/marks";
import { bearerMatches } from "../../../../lib/core/secret-compare";
import { runSocialSweep } from "../../../../lib/support-desk/social-sweep";

export const maxDuration = 300;

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  try {
    const result = await runSocialSweep();
    // For /ops: when this last ran to its end. The run itself is done, so it stands without it.
    await setMark(SOCIAL_SWEEP_MARK).catch((error) => {
      console.error(JSON.stringify({ event: "social_sweep_mark_failed", ...logSafeError(error) }));
    });
    console.log(JSON.stringify({ event: "social_sweep_run", ...result }));
    return NextResponse.json(result);
  } catch (error) {
    console.error(JSON.stringify({ event: "social_sweep_run_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }
}
