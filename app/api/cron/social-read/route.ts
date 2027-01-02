// GET /api/cron/social-read — the daily reading of every account connected
// through the posting service (TASKS-TEDI 189): its own posts, its followers
// and its figures. A run of its own, so it never stands before the reviews,
// the recordings and the invoices that share the connector sync's.
// `Authorization: Bearer ${CRON_SECRET}` only.

import { type NextRequest, NextResponse } from "next/server";
import { logSafeError } from "../../../../lib/core/log-safe";
import { SOCIAL_READ_MARK, setMark } from "../../../../lib/core/marks";
import { bearerMatches } from "../../../../lib/core/secret-compare";
import { runSocialReads } from "../../../../lib/social/account-read";

export const maxDuration = 300;

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  try {
    const result = await runSocialReads();
    // For /ops: when this last ran to its end. The run itself is done, so it stands without it.
    await setMark(SOCIAL_READ_MARK).catch((error) => {
      console.error(JSON.stringify({ event: "social_read_mark_failed", ...logSafeError(error) }));
    });
    console.log(JSON.stringify({ event: "social_read_run", ...result }));
    return NextResponse.json(result);
  } catch (error) {
    console.error(JSON.stringify({ event: "social_read_run_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }
}
