// GET /api/cron/market-read — TASKS-TEDI 160: every Monday, what is moving in
// short video for each trade, country and language of the businesses that
// make content (lib/research/market). One read serves every business with the
// same three. It writes nothing to a business.
//
// Same shape as the other crons: `Authorization: Bearer ${CRON_SECRET}`.

import { type NextRequest, NextResponse } from "next/server";
import { logSafeError } from "../../../../lib/core/log-safe";
import { bearerMatches } from "../../../../lib/core/secret-compare";
import { readMarketForAll } from "../../../../lib/research/market";

export const maxDuration = 300;

/** Everything is done by this: a read that wouldn't fit waits for the next week, or for a press. */
const FINISH_MS = 285_000;

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  try {
    const result = await readMarketForAll({ finishBy: Date.now() + FINISH_MS });
    console.log(JSON.stringify({ event: "market_read_run", ...result }));
    return NextResponse.json(result);
  } catch (error) {
    console.error(JSON.stringify({ event: "market_read_run_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }
}
