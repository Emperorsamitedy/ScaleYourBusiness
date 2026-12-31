// GET /api/connections/tiktok/callback — connecting TikTok Ads, step 2.
//
// TikTok sends the advertiser back here with `auth_code` and `state`. The
// nonce cookie is cleared whatever happens (single use). The state must
// verify against that nonce and the account now signed in; the code is
// exchanged server-side; the scopes must be exactly the registry's. One ad
// account: the consent row is written, the connection stored, encrypted, and
// its first read starts. Several: the grant waits, encrypted, for the owner's
// pick (./finish).

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { tiktokAdsEnv } from "../../../../../lib/env";
import { scheduleFirstRead } from "../../../../../lib/connectors/sign-in-reads";
import {
  TIKTOK_NONCE_COOKIE,
  TIKTOK_PENDING_COOKIE,
  TIKTOK_PROVIDER,
  completeTikTokCallback,
  tiktokCookieOptions,
  tiktokFlowOrigin,
  tiktokLoginConfig,
  tiktokReturnUrl,
} from "../../../../../lib/tiktok/login";

/** The first read runs on after the answer. */
export const maxDuration = 300;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestOrigin = new URL(request.url).origin;
  const config = tiktokLoginConfig(tiktokAdsEnv(), requestOrigin);
  const origin = tiktokFlowOrigin(config, requestOrigin);
  const q = request.nextUrl.searchParams;
  const store = await cookies();
  const access = await resolveAccess();
  // Write access is the owner's own consent (rule 13).
  if (access?.session && requireRole(access, "write_access.manage")) {
    const refused = NextResponse.redirect(
      tiktokReturnUrl(origin, { kind: "failed", reason: "owner_only" }),
      303,
    );
    refused.cookies.set(TIKTOK_NONCE_COOKIE, "", tiktokCookieOptions(origin, 0));
    return refused;
  }
  const outcome = await completeTikTokCallback({
    accountId: access?.session?.account_id ?? null,
    userId: access?.session?.user_id ?? null,
    query: {
      // TikTok's redirect carries auth_code (and, per its own example, a code too).
      auth_code: q.get("auth_code") ?? q.get("code"),
      state: q.get("state"),
      error: q.get("error"),
    },
    nonceCookie: store.get(TIKTOK_NONCE_COOKIE)?.value ?? null,
    config,
  });
  const response = NextResponse.redirect(
    tiktokReturnUrl(
      origin,
      outcome.kind === "failed"
        ? { kind: "failed", reason: outcome.reason }
        : { kind: outcome.kind },
    ),
    303,
  );
  response.cookies.set(TIKTOK_NONCE_COOKIE, "", tiktokCookieOptions(origin, 0));
  if (outcome.kind === "pick") {
    response.cookies.set(TIKTOK_PENDING_COOKIE, outcome.pending, tiktokCookieOptions(origin));
  }
  if (outcome.kind === "connected") {
    scheduleFirstRead(outcome.connection.account_id, TIKTOK_PROVIDER);
  }
  return response;
}
