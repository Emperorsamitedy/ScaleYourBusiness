// POST /api/connections/tiktok/finish — the owner's pick of ad accounts.
//
// { advertiser_ids } must be among those of the waiting grant (never trusted
// from the browser); then the consent is recorded for exactly those and the
// first read starts. The waiting grant's cookie is cleared whatever happens.
// A refusal answers with a reason code from lib/tiktok/reasons.

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { logSafeError } from "../../../../../lib/core/log-safe";
import { scheduleFirstRead } from "../../../../../lib/connectors/sign-in-reads";
import { tiktokAdsEnv } from "../../../../../lib/env";
import {
  TIKTOK_PENDING_COOKIE,
  TIKTOK_PROVIDER,
  finishTikTokLogin,
  reasonForTikTokFailure,
  tiktokCookieOptions,
  tiktokFlowOrigin,
  tiktokLoginConfig,
} from "../../../../../lib/tiktok/login";

/** The first read runs on after the answer. */
export const maxDuration = 300;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  // Write access is the owner's own consent (rule 13).
  const denied = requireRole(session, "write_access.manage");
  if (denied) return denied;
  const requestOrigin = new URL(request.url).origin;
  const config = tiktokLoginConfig(tiktokAdsEnv(), requestOrigin);
  const origin = tiktokFlowOrigin(config, requestOrigin);
  const forget = (response: NextResponse) => {
    response.cookies.set(TIKTOK_PENDING_COOKIE, "", tiktokCookieOptions(origin, 0));
    return response;
  };
  if (config === null) {
    return forget(NextResponse.json({ reason: "unavailable" }, { status: 503 }));
  }
  const body = (await request.json().catch(() => null)) as { advertiser_ids?: unknown } | null;
  try {
    const connection = await finishTikTokLogin({
      accountId: session.account_id,
      profileId: access.profile_id,
      userId: session.user_id,
      advertiserIds: body?.advertiser_ids,
      pendingCookie: (await cookies()).get(TIKTOK_PENDING_COOKIE)?.value ?? null,
    });
    scheduleFirstRead(session.account_id, TIKTOK_PROVIDER);
    return forget(NextResponse.json(connection, { status: 201 }));
  } catch (error) {
    const reason = reasonForTikTokFailure(error);
    if (reason === "internal") {
      console.error(
        JSON.stringify({
          event: "tiktok_login_finish_failed",
          account_id: session.account_id,
          ...logSafeError(error),
        }),
      );
    }
    return forget(NextResponse.json({ reason }, { status: reason === "start_again" ? 409 : 502 }));
  }
}
