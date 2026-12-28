// "Continue with Google" for Analytics and Search Console (task 120).
//
//   GET     /api/connections/google-data   whether it is offered, and, while a sign-in
//                                          waits, the websites Google shows for it
//   DELETE  /api/connections/google-data   forget a waiting sign-in, and give it back to Google
//
// The sign-in itself goes through ./start, ./callback and ./finish. Reading
// connections are an owner's to make (connections.manage).

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import {
  GOOGLE_DATA_PENDING_COOKIE,
  forgetGoogleData,
  googleDataConfig,
  googleDataCookie,
  googleDataOrigin,
  logUnexpected,
  reasonFor,
  waitingWebsites,
} from "../../../../lib/connectors/oauth-google/login";

const signIn = () => NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });

export async function GET(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) return signIn();
  const config = googleDataConfig(new URL(request.url).origin);
  const pendingCookie = (await cookies()).get(GOOGLE_DATA_PENDING_COOKIE)?.value ?? null;
  if (config === null) return NextResponse.json({ configured: false, pick: null, reason: null });
  // Whoever may not connect is shown no list of the owner's websites.
  if (pendingCookie === null || requireRole(session, "connections.manage")) {
    return NextResponse.json({ configured: true, pick: null, reason: null });
  }
  try {
    const pick = await waitingWebsites({
      accountId: session.account_id,
      profileId: access.profile_id,
      pendingCookie,
      config,
    });
    return NextResponse.json({ configured: true, pick, reason: null });
  } catch (error) {
    const reason = reasonFor(error);
    if (reason === "internal") {
      logUnexpected("google_data_list_failed", session.account_id, error);
    }
    return NextResponse.json({ configured: true, pick: null, reason });
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) return signIn();
  const denied = requireRole(session, "connections.manage");
  if (denied) return denied;
  const requestOrigin = new URL(request.url).origin;
  const config = googleDataConfig(requestOrigin);
  await forgetGoogleData({
    accountId: session.account_id,
    profileId: access.profile_id,
    pendingCookie: (await cookies()).get(GOOGLE_DATA_PENDING_COOKIE)?.value ?? null,
    config,
  });
  const response = NextResponse.json({ forgotten: true });
  response.cookies.set(
    GOOGLE_DATA_PENDING_COOKIE,
    "",
    googleDataCookie(googleDataOrigin(config, requestOrigin), 0),
  );
  return response;
}
