// GET /api/cron/push-held — idea 53 (I-53.4): the hourly beat for phone
// alerts that quiet hours or the daily cap held back.
//
// An alert for a new proposal goes out right after the request that made
// it (lib/push/flush.ts). What waits is sent here. Each business sets when
// its quiet hours end (TASKS-TEDI 80), in its own time zone, so this has to
// run every hour. Vercel Hobby takes only crons that run once a day and
// refuses to deploy "0 * * * *", so vercel.json lists this path 24 times,
// once for each hour. Hobby runs each at some minute of its hour, so a held
// alert goes within the hour after quiet hours end; never before, whatever
// the beat: pushPlan sends nothing inside them. In a zone half an hour off UTC
// one open hour could fall between two runs, so quiet hours always leave two
// (lib/push/quiet-hours, leavesRoom).
//
// I-45d: it also sends the phone alerts of new review alerts. The inbound
// path that files a review may not reach lib/push (rule 21), so a review
// that arrives by email or from Google waits for its account's next flush or
// this beat, whichever comes first.
//
// Same shape as the other crons: `Authorization: Bearer ${CRON_SECRET}`.

import { type NextRequest, NextResponse } from "next/server";
import { bearerMatches } from "../../../../lib/core/secret-compare";
import { logSafeError } from "../../../../lib/core/log-safe";
import { flushHeldPushes } from "../../../../lib/push/flush";

// Sends are sequential, 10 s at most each: a few minutes covers many accounts.
export const maxDuration = 300;

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  try {
    const summary = await flushHeldPushes();
    console.log(JSON.stringify({ event: "push_held_run", ...summary }));
    return NextResponse.json(summary);
  } catch (error) {
    console.error(JSON.stringify({ event: "push_held_run_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }
}
