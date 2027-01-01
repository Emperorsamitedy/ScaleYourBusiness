// POST /api/connections/read  { provider } — read a signed-in platform now
// (TASKS-TEDI 159): Google Ads, TikTok Ads or Google Business Profile, this
// account's own connection only. The daily read's own code and locks, so a
// press during a read leaves that one to finish. Answers { state }: "read",
// "reading", "failed" or "not_connected"; why it failed is on the connection.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { SIGN_IN_READS, readSignIn } from "../../../../lib/connectors/sign-in-reads";
import { logSafeError } from "../../../../lib/core/log-safe";

/** A first read is a year of days, month by month. */
export const maxDuration = 300;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = (await resolveAccess())?.session ?? null;
  if (!session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  // Reading again is a manager's; connecting and disconnecting stay an owner's.
  const denied = requireRole(session, "connections.sync");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as { provider?: unknown } | null;
  if (typeof body?.provider !== "string" || !SIGN_IN_READS.includes(body.provider)) {
    return NextResponse.json({ error: "say which platform to read" }, { status: 422 });
  }
  try {
    return NextResponse.json({ state: await readSignIn(session.account_id, body.provider) });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "sign_in_read_error",
        account_id: session.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
