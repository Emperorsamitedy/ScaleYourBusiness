// POST /api/connections/instagram/start — Instagram's own sign-in, step 1 (2026-12-15).
//
// The Instagram card's form posts { confirmation } here. The signed-in owner
// must have typed the consent phrase on ScaleX's screen; it is checked before
// any redirect. Then a single-use nonce cookie and a 303 to Instagram's own
// sign-in page asking for exactly the registry's scopes. Every refusal goes
// back to /connections with a reason code; nothing is sent to Instagram. POST
// only, from our own origin: a GET only sends the owner back to the button.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../../lib/auth/same-origin";
import { logSafeError } from "../../../../../lib/core/log-safe";
import { instagramLoginEnv } from "../../../../../lib/env";
import type { InstagramReason } from "../../../../../lib/execution/instagram-login";
import {
  INSTAGRAM_NONCE_COOKIE,
  reasonForInstagramFailure,
  startInstagramLogin,
  instagramCookieOptions,
  instagramFlowOrigin,
  instagramLoginConfig,
  instagramReturnUrl,
} from "../../../../../lib/execution/instagram-login";

function backTo(request: NextRequest, reason: InstagramReason): NextResponse {
  const requestOrigin = new URL(request.url).origin;
  const origin = instagramFlowOrigin(
    instagramLoginConfig(instagramLoginEnv(), requestOrigin),
    requestOrigin,
  );
  return NextResponse.redirect(instagramReturnUrl(origin, { kind: "failed", reason }), 303);
}

/** A link can't start the sign-in: it goes back to the button on /connections, nothing sent. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return backTo(request, "start_here");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    console.warn(JSON.stringify({ event: "instagram_login_start_refused", account_id: null }));
    return backTo(request, "start_here");
  }
  const access = await resolveAccess();
  // Write access is the owner's own consent (rule 13, idea 52).
  const denied = requireRole(access, "write_access.manage");
  if (denied) return backTo(request, denied.status === 401 ? "signed_out" : "owner_only");
  const session = access?.session ?? null;
  if (!access || !session) return backTo(request, "signed_out");

  const requestOrigin = new URL(request.url).origin;
  const config = instagramLoginConfig(instagramLoginEnv(), requestOrigin);
  const origin = instagramFlowOrigin(config, requestOrigin);
  const type = request.headers.get("content-type") ?? "";
  let confirmation: unknown;
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { confirmation?: unknown } | null;
    confirmation = body?.confirmation ?? null;
  } else {
    const form = await request.formData().catch(() => null);
    confirmation = form?.get("confirmation") ?? null;
  }
  try {
    const { authorize_url, nonce } = await startInstagramLogin({
      accountId: session.account_id,
      profileId: access.profile_id,
      confirmation,
      config,
    });
    const response = NextResponse.redirect(authorize_url, 303);
    response.cookies.set(INSTAGRAM_NONCE_COOKIE, nonce, instagramCookieOptions(origin));
    return response;
  } catch (error) {
    const reason = reasonForInstagramFailure(error);
    if (reason === "internal") {
      console.error(
        JSON.stringify({
          event: "instagram_login_start_failed",
          account_id: session.account_id,
          ...logSafeError(error),
        }),
      );
    }
    return backTo(request, reason);
  }
}
