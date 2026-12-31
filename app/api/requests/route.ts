// "Missing something?" on Grow (TASKS-TEDI 137).
//   GET                      what this business asked for, and the answers
//   POST { words }           ask for something ScaleX doesn't do yet
//   POST { id, accept }      an owner's yes or no to the price
// This account's own requests only (lib/requests/service.ts).

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { logSafeError } from "../../../lib/core/log-safe";
import { askForFeature, decideRequest, requestsOf } from "../../../lib/requests/service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(): Promise<NextResponse> {
  const session = (await resolveAccess())?.session ?? null;
  if (!session) return NextResponse.json({ error: "sign in first" }, { status: 401 });
  return NextResponse.json({ requests: await requestsOf(session.account_id) });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = (await resolveAccess())?.session ?? null;
  if (!session) return NextResponse.json({ error: "sign in first" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    words?: unknown;
    id?: unknown;
    accept?: unknown;
  } | null;
  try {
    if (typeof body?.words === "string") {
      // Anybody on the team may ask; only an owner says yes to a price.
      const denied = requireRole(session, "chat.ask");
      if (denied) return denied;
      const outcome = await askForFeature({
        accountId: session.account_id,
        userId: session.user_id,
        words: body.words,
      });
      const status = outcome === "kept" ? 200 : outcome === "full" ? 429 : 422;
      return NextResponse.json(
        { outcome, requests: await requestsOf(session.account_id) },
        { status },
      );
    }
    if (typeof body?.id === "string" && UUID.test(body.id) && typeof body.accept === "boolean") {
      const denied = requireRole(session, "billing.manage");
      if (denied) return denied;
      await decideRequest({ accountId: session.account_id, id: body.id, accept: body.accept });
      return NextResponse.json({ requests: await requestsOf(session.account_id) });
    }
    return NextResponse.json({ error: "say what you would like" }, { status: 422 });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "feature_request_error",
        account_id: session.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
