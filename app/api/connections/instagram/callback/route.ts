// GET /api/connections/instagram/callback — Instagram's own sign-in, step 2 (2026-12-15).
//
// Instagram sends the owner back here. The nonce cookie is cleared whatever
// happens (single use). A cancel becomes a plain sentence on /connections;
// otherwise the state must verify against that nonce and the account now
// signed in, the code is exchanged server-side, the grant must hold exactly
// the consent's scopes, the token is swapped for a 60-day one, and the
// consent row is written.

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { instagramLoginEnv } from "../../../../../lib/env";
import {
  INSTAGRAM_NONCE_COOKIE,
  completeInstagramCallback,
  instagramCookieOptions,
  instagramFlowOrigin,
  instagramLoginConfig,
  instagramReturnUrl,
} from "../../../../../lib/execution/instagram-login";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestOrigin = new URL(request.url).origin;
  const config = instagramLoginConfig(instagramLoginEnv(), requestOrigin);
  const origin = instagramFlowOrigin(config, requestOrigin);
  const q = request.nextUrl.searchParams;
  const store = await cookies();
  const access = await resolveAccess();
  // Write access is the owner's own consent (rule 13, idea 52).
  if (access?.session && requireRole(access, "write_access.manage")) {
    const refused = NextResponse.redirect(
      instagramReturnUrl(origin, { kind: "failed", reason: "owner_only" }),
      303,
    );
    refused.cookies.set(INSTAGRAM_NONCE_COOKIE, "", instagramCookieOptions(origin, 0));
    return refused;
  }
  const outcome = await completeInstagramCallback({
    accountId: access?.session?.account_id ?? null,
    userId: access?.session?.user_id ?? null,
    query: { code: q.get("code"), state: q.get("state"), error: q.get("error") },
    nonceCookie: store.get(INSTAGRAM_NONCE_COOKIE)?.value ?? null,
    config,
  });
  const response = NextResponse.redirect(
    instagramReturnUrl(
      origin,
      outcome.kind === "failed"
        ? { kind: "failed", reason: outcome.reason }
        : { kind: outcome.kind },
    ),
    303,
  );
  response.cookies.set(INSTAGRAM_NONCE_COOKIE, "", instagramCookieOptions(origin, 0));
  return response;
}
