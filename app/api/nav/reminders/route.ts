// POST /api/nav/reminders { platform }: puts one "you said you use this,
// connect it" reminder away for good, for this business (TASKS-TEDI item 26).
// The person who may connect accounts is the one it is shown to, so the one
// who may put it away.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { isNamedPlatform, putReminderAway } from "../../../../lib/connectors/named-tools";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "this must come from ScaleX itself" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const denied = requireRole(access, "connections.manage");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as { platform?: unknown } | null;
  if (!isNamedPlatform(body?.platform)) {
    return NextResponse.json({ error: "not a platform I remind about" }, { status: 422 });
  }
  await putReminderAway(access.account_id, body.platform);
  return NextResponse.json({ platform: body.platform, put_away: true });
}
