// GET /api/connections/posting-service/callback — the sign-in, step 2 (TASKS-TEDI 144).
//
// The posting service sends the owner back here. The cookie is cleared and
// the state spent whatever happens. What was connected is asked of the
// service, never read from this address; then the consent is written.

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { scheduleFirstRead } from "../../../../../lib/connectors/sign-in-reads";
import { postingServiceEnv } from "../../../../../lib/env";
import { SERVICE_PROVIDER } from "../../../../../lib/execution/posting-service-route";
import {
  POSTING_SERVICE_NONCE_COOKIE,
  STATE_PARAM,
  completePostingServiceLogin,
  postingServiceCookieOptions,
  postingServiceOrigin,
  postingServiceReturnUrl,
} from "../../../../../lib/execution/posting-service-login";

/**
 * The consent offers every waiting draft for publishing before it answers; the
 * account's first read runs on after that (TASKS-TEDI 189).
 */
export const maxDuration = 300;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const env = postingServiceEnv();
  if (env === null) return NextResponse.json({ error: "not found" }, { status: 404 });
  const origin = postingServiceOrigin(env, new URL(request.url).origin);
  const go = (to: string): NextResponse => {
    const response = NextResponse.redirect(to, 303);
    response.cookies.set(POSTING_SERVICE_NONCE_COOKIE, "", postingServiceCookieOptions(origin, 0));
    return response;
  };
  const q = request.nextUrl.searchParams;
  const store = await cookies();
  const session = (await resolveAccess())?.session ?? null;
  const outcome = await completePostingServiceLogin({
    accountId: session?.account_id ?? null,
    userId: session?.user_id ?? null,
    query: {
      state: q.get(STATE_PARAM),
      error: q.get("error"),
      missing_permissions: q.get("missing_permissions"),
      platform_error: q.get("platform_error"),
    },
    // Write access is the owner's own consent (rule 13). Anyone else's return
    // still spends the press, and what they signed in is taken off the service.
    mayGrant: session === null || requireRole(session, "write_access.manage") === null,
    nonceCookie: store.get(POSTING_SERVICE_NONCE_COOKIE)?.value ?? null,
  });
  if (outcome.kind === "connected" && session !== null) {
    scheduleFirstRead(session.account_id, SERVICE_PROVIDER[outcome.platform]);
  }
  // Refused here, and renewed there with less: the platform is asked what is left.
  if (outcome.kind === "failed" && outcome.look_again !== undefined) {
    const { account_id, platform } = outcome.look_again;
    scheduleFirstRead(account_id, SERVICE_PROVIDER[platform]);
  }
  return go(
    postingServiceReturnUrl(
      origin,
      outcome.kind === "failed"
        ? {
            kind: "failed",
            platform: outcome.platform,
            reason: outcome.reason,
            ...(outcome.kept === undefined ? {} : { kept: outcome.kept }),
          }
        : { kind: outcome.kind, platform: outcome.platform },
    ),
  );
}
