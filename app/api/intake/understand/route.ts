// POST /api/intake/understand — a typed answer plain code couldn't read,
// read by the parser (TASKS-TEDI 45), words typed under a choice's tiles among
// them (TASKS-TEDI 100): { question_id, field?, text, today }.
// Records nothing: the reading goes back to the box the person typed in,
// and is saved only by their own press.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import { understandReply } from "../../../../lib/intake/understand";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await resolveAccess();
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(session, "profile.edit");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as {
      question_id?: unknown;
      field?: unknown;
      text?: unknown;
      today?: unknown;
    } | null;
    if (typeof body?.question_id !== "string" || typeof body.text !== "string") {
      return NextResponse.json({ error: "question_id and text required" }, { status: 400 });
    }
    const reading = await understandReply({
      accountId: session.account_id,
      profileId: session.profile_id,
      questionId: body.question_id,
      field: typeof body.field === "string" ? body.field : null,
      text: body.text,
      today: body.today,
      locale: await requestLocale(),
    });
    console.log(
      JSON.stringify({
        event: "typed_answer_read",
        account_id: session.account_id,
        question_id: body.question_id,
        outcome: reading.kind,
      }),
    );
    return NextResponse.json(reading);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "typed_answer_read_error",
        account_id: session.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
