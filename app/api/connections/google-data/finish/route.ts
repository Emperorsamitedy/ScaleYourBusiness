// POST /api/connections/google-data/finish: "Continue with Google", step 3 (task 120).
//
// { website }: the owner's answer to "which website is yours?". It is looked
// up again in Google's own list, and whichever of Analytics and Search Console
// Google has for it is connected. The waiting sign-in is forgotten after any
// answer.

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import {
  GOOGLE_DATA_PENDING_COOKIE,
  GoogleDataLoginError,
  finishGoogleData,
  googleDataConfig,
  googleDataCookie,
  googleDataOrigin,
  logUnexpected,
  reasonFor,
} from "../../../../../lib/connectors/oauth-google/login";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  const denied = requireRole(session, "connections.manage");
  if (denied) return denied;
  const requestOrigin = new URL(request.url).origin;
  const config = googleDataConfig(requestOrigin);
  const forget = (response: NextResponse) => {
    response.cookies.set(
      GOOGLE_DATA_PENDING_COOKIE,
      "",
      googleDataCookie(googleDataOrigin(config, requestOrigin), 0),
    );
    return response;
  };
  const body = (await request.json().catch(() => null)) as { website?: unknown } | null;
  try {
    const out = await finishGoogleData({
      accountId: session.account_id,
      profileId: access.profile_id,
      pendingCookie: (await cookies()).get(GOOGLE_DATA_PENDING_COOKIE)?.value ?? null,
      config,
      website: body?.website,
    });
    return forget(NextResponse.json(out, { status: out.connected.length > 0 ? 201 : 200 }));
  } catch (error) {
    const reason = reasonFor(error);
    if (reason === "internal") {
      logUnexpected("google_data_finish_failed", session.account_id, error);
    }
    // The reason is a code the screen says in the reader's language.
    const status =
      error instanceof GoogleDataLoginError ? error.status : reason === "internal" ? 500 : 502;
    return forget(NextResponse.json({ reason }, { status }));
  }
}
