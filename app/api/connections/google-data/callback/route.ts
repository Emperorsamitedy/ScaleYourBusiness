// GET /api/connections/google-data/callback: "Continue with Google", step 2 (task 120).
//
// Google sends the owner back here. The nonce cookie is cleared whatever
// happens, so an address used twice is refused. The state must verify against
// that nonce and the account signed in now, the code is traded on the server,
// and what was allowed must be one or both of the two read-only permissions
// and nothing else. The grant then waits, encrypted, for "which website is
// yours?" on /connections.

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import {
  GOOGLE_DATA_NONCE_COOKIE,
  GOOGLE_DATA_PENDING_COOKIE,
  cardOf,
  completeGoogleData,
  googleDataConfig,
  googleDataCookie,
  googleDataOrigin,
  googleDataReturnUrl,
} from "../../../../../lib/connectors/oauth-google/login";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestOrigin = new URL(request.url).origin;
  const config = googleDataConfig(requestOrigin);
  const origin = googleDataOrigin(config, requestOrigin);
  const q = request.nextUrl.searchParams;
  const at = cardOf(q.get("state"));
  const access = await resolveAccess();
  const session = access?.session ?? null;
  const outcome =
    session !== null && requireRole(access, "connections.manage")
      ? ({ kind: "failed", reason: "owner_only" } as const)
      : await completeGoogleData({
          accountId: session?.account_id ?? null,
          query: { code: q.get("code"), state: q.get("state"), error: q.get("error") },
          nonceCookie: (await cookies()).get(GOOGLE_DATA_NONCE_COOKIE)?.value ?? null,
          config,
        });
  const response = NextResponse.redirect(googleDataReturnUrl(origin, at, outcome), 303);
  response.cookies.set(GOOGLE_DATA_NONCE_COOKIE, "", googleDataCookie(origin, 0));
  if (outcome.kind === "pick") {
    response.cookies.set(GOOGLE_DATA_PENDING_COOKIE, outcome.pending, googleDataCookie(origin));
  }
  return response;
}
