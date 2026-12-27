// POST /api/intake/look-up — the person's yes or no to an answer Lex found
// (TASKS-TEDI 101, lib/intake/look-up). Yes records it, no opens the question
// itself; both answer with the interview as it stands. The same role as
// answering a question: someone who may only view decides nothing.
//
//   { id, choice: "yes" | "no", section?, again? }

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import { scheduleLookUps } from "../../../../lib/intake/look-up/after";
import { decideFound } from "../../../../lib/intake/look-up/view";
import { IntakeError, parseAgain, parseSection } from "../../../../lib/intake/service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await resolveAccess();
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(session, "profile.edit");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
    choice?: unknown;
    section?: unknown;
    again?: unknown;
  } | null;
  if (
    typeof body?.id !== "string" ||
    !UUID.test(body.id) ||
    (body.choice !== "yes" && body.choice !== "no")
  ) {
    return NextResponse.json({ error: "id and a yes or no required" }, { status: 400 });
  }
  const locale = await requestLocale();
  try {
    const state = await decideFound({
      accountId: session.account_id,
      profileId: session.profile_id,
      id: body.id,
      choice: body.choice,
      locale,
      section: parseSection(body.section),
      since: parseAgain(body.again),
    });
    return NextResponse.json({ state });
  } catch (error) {
    if (error instanceof IntakeError) {
      // Facts that moved are looked at again at once.
      if (error.code === "changed_since") {
        scheduleLookUps(session.account_id, session.profile_id, locale);
      }
      return NextResponse.json(
        { error: error.message, code: error.code, values: error.values },
        { status: error.status },
      );
    }
    console.error(
      JSON.stringify({
        event: "look_up_decide_failed",
        account_id: session.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
