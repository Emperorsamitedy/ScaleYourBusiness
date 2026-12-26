// GET /api/cron/competitor-read — feature 35's weekly re-read.
//
// Same shape as weekly-watch: Vercel cron calls this with
// `Authorization: Bearer ${CRON_SECRET}`; nothing else may run it. It
// re-reads every listed competitor page not read in the last six days,
// records what changed as superseded facts and watch-log lines, and
// executes nothing. Then (D109) it looks up named competitors nobody has
// read yet, one per business, while time remains; and last, the advertising
// rules to check for a business whose list is missing or out of date
// (lib/research/ad-rules-check), each under its own research allowance.

import { bearerMatches } from "../../../../lib/core/secret-compare";
import { logSafeError } from "../../../../lib/core/log-safe";
import { type NextRequest, NextResponse } from "next/server";
import { runCompetitorReads } from "../../../../lib/competitors/service";
import { findRestrictionsForAll } from "../../../../lib/research/ad-rules-check";
import { livePageFetcher, liveSearchProvider } from "../../../../lib/research/live";
import { lookUpForAll } from "../../../../lib/research/pending";

/** No new look-up starts after this; one takes up to about forty seconds. */
const LOOKUP_DEADLINE_MS = 250_000;
/** The rules' lists are finished by this: each step is started only if it fits. */
const RULES_FINISH_MS = 290_000;

export const maxDuration = 300;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET;
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  try {
    const started = Date.now();
    const result = await runCompetitorReads();
    console.log(JSON.stringify({ event: "competitor_read_run", ...result }));
    // D109: named competitors nobody has looked up yet, while time remains.
    const lookups = await lookUpForAll({
      search: liveSearchProvider,
      fetchPage: livePageFetcher,
      deadline: started + LOOKUP_DEADLINE_MS,
    });
    console.log(JSON.stringify({ event: "competitor_lookup_run", ...lookups }));
    const rules = await findRestrictionsForAll({ finishBy: started + RULES_FINISH_MS });
    console.log(JSON.stringify({ event: "ad_rules_run", ...rules }));
    return NextResponse.json({ ...result, lookups, rules });
  } catch (error) {
    console.error(JSON.stringify({ event: "competitor_read_run_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }
}
