// POST /api/connections/google-data/start: "Continue with Google", step 1 (task 120).
//
// The button's form posts { at }, the card it stands on. A single-use nonce
// cookie is set and the owner goes to Google's own screen, which asks for the
// two read-only permissions. POST only, from our own origin; a link only
// leads back to the button. Every refusal goes back with a reason code, and
// nothing is sent to Google.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../../lib/auth/same-origin";
import type { GoogleDataProvider } from "../../../../../lib/connectors/oauth-google/grant";
import {
  GOOGLE_DATA_NONCE_COOKIE,
  GOOGLE_DATA_PENDING_COOKIE,
  googleDataConfig,
  googleDataCookie,
  googleDataOrigin,
  googleDataReturnUrl,
  logUnexpected,
  reasonFor,
  startGoogleData,
} from "../../../../../lib/connectors/oauth-google/login";
import type { GoogleDataReason } from "../../../../../lib/connectors/oauth-google/reasons";

function backTo(
  request: NextRequest,
  at: GoogleDataProvider,
  reason: GoogleDataReason,
): NextResponse {
  const requestOrigin = new URL(request.url).origin;
  const origin = googleDataOrigin(googleDataConfig(requestOrigin), requestOrigin);
  return NextResponse.redirect(googleDataReturnUrl(origin, at, { kind: "failed", reason }), 303);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return backTo(request, "ga4", "start_here");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    console.warn(JSON.stringify({ event: "google_data_start_refused", account_id: null }));
    return backTo(request, "ga4", "start_here");
  }
  const form = await request.formData().catch(() => null);
  const at: GoogleDataProvider = form?.get("at") === "search_console" ? "search_console" : "ga4";
  const access = await resolveAccess();
  const denied = requireRole(access, "connections.manage");
  if (denied) return backTo(request, at, denied.status === 401 ? "signed_out" : "owner_only");
  const session = access?.session ?? null;
  if (!access || !session) return backTo(request, at, "signed_out");

  const requestOrigin = new URL(request.url).origin;
  const config = googleDataConfig(requestOrigin);
  const origin = googleDataOrigin(config, requestOrigin);
  try {
    const { authorize_url, nonce } = await startGoogleData({
      accountId: session.account_id,
      profileId: access.profile_id,
      at,
      config,
    });
    const response = NextResponse.redirect(authorize_url, 303);
    response.cookies.set(GOOGLE_DATA_NONCE_COOKIE, nonce, googleDataCookie(origin));
    // A fresh start forgets an earlier sign-in still waiting for its website.
    response.cookies.set(GOOGLE_DATA_PENDING_COOKIE, "", googleDataCookie(origin, 0));
    return response;
  } catch (error) {
    const reason = reasonFor(error);
    if (reason === "internal") {
      logUnexpected("google_data_start_failed", session.account_id, error);
    }
    return backTo(request, at, reason);
  }
}
