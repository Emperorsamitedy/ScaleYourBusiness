// GET /api/cron/customers-today — TASKS-TEDI 125: every morning, after the
// daily sync (04:30 UTC) has read yesterday's orders and bookings, who each
// business could write to today and the messages that needs.
//
// It approves nothing and sends nothing: that waits for the owner's yes on
// /customers. Same shape as the other crons: `Authorization: Bearer ${CRON_SECRET}`.

import { type NextRequest, NextResponse } from "next/server";
import { logSafeError } from "../../../../lib/core/log-safe";
import { bearerMatches } from "../../../../lib/core/secret-compare";
import { runCustomersToday } from "../../../../lib/crm/today-run";

// A business with new reasons waits for up to four short emails to be written.
export const maxDuration = 300;

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  try {
    const result = await runCustomersToday();
    console.log(JSON.stringify({ event: "customers_today", ...result }));
    return NextResponse.json(result);
  } catch (error) {
    console.error(JSON.stringify({ event: "customers_today_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }
}
