// POST /api/intake/suggest — "Suggest one" on a question ScaleX can answer
// from what it knows (TASKS-TEDI 75): { question_id } → { sentence }.
// Records nothing: the sentence goes into the person's box, and is saved
// only by their own press.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import { suggestAnswer } from "../../../../lib/intake/suggest";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await resolveAccess();
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(session, "profile.edit");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as { question_id?: unknown } | null;
    if (typeof body?.question_id !== "string") {
      return NextResponse.json({ error: "question_id required" }, { status: 400 });
    }
    const sentence = await suggestAnswer({
      accountId: session.account_id,
      profileId: session.profile_id,
      questionId: body.question_id,
      locale: await requestLocale(),
    });
    console.log(
      JSON.stringify({
        event: "answer_suggested",
        account_id: session.account_id,
        question_id: body.question_id,
        offered: sentence !== null,
      }),
    );
    return NextResponse.json({ sentence });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "answer_suggested_error",
        account_id: session.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
