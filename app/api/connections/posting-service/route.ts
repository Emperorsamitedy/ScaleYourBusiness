// Instagram and a Facebook Page through the posting service — TASKS-TEDI 144.
//
//   GET     /api/connections/posting-service   PostingServiceView: per platform what is
//                                              connected, as whom, by which route, and
//                                              what to do next. Never a key, never a token.
//   DELETE  /api/connections/posting-service   { id }: disconnect. Posting ends here at
//                                              once; `removed` says whether the service
//                                              has confirmed it no longer holds the account.
//
// Granting goes through ./start (the typed word) and ./callback, and both are
// absent without ZERNIO_API_KEY. A connection that is held can always be seen
// and disconnected here, key or not: the removal at the service then waits for
// the daily job. With nothing held and no key, GET answers 404.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { logSafeError } from "../../../../lib/core/log-safe";
import { ExecutionConnectionError } from "../../../../lib/execution/connections";
import {
  disconnectPostingService,
  postingServiceView,
} from "../../../../lib/execution/posting-service-login";
import { requestLocale } from "../../../../lib/i18n/server";

const absent = (): NextResponse => NextResponse.json({ error: "not found" }, { status: 404 });

function onError(error: unknown, accountId: string): NextResponse {
  if (error instanceof ExecutionConnectionError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(
    JSON.stringify({
      event: "posting_service_route_error",
      account_id: accountId,
      ...logSafeError(error),
    }),
  );
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  try {
    const view = await postingServiceView(session.account_id, {
      profileId: access.profile_id,
      locale: await requestLocale(),
    });
    return view ? NextResponse.json(view) : absent();
  } catch (error) {
    return onError(error, session.account_id);
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "cross-origin request refused" }, { status: 403 });
  }
  const session = (await resolveAccess())?.session ?? null;
  if (!session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  // Write access is the owner's own consent (rule 13).
  const denied = requireRole(session, "write_access.manage");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string") {
      return NextResponse.json({ error: "id is required" }, { status: 422 });
    }
    return NextResponse.json(
      await disconnectPostingService({ accountId: session.account_id, connectionId: body.id }),
    );
  } catch (error) {
    return onError(error, session.account_id);
  }
}
