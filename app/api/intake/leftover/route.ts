// /api/intake/leftover — the last skipped and "not sure" questions against
// the person's own answers (TASKS-TEDI 42).
//
//   GET                                      what is known now; never asks a model
//   POST { action: "check" }                 read them once, when there is something new
//   POST { action: "yes", question_id, token }        record what an earlier answer gives
//   POST { action: "leave_out", question_id, token }  it no longer applies
//   POST { action: "put_back", question_id }          open it again
//
// Every POST answers with the panel as it stands after it. `token` is the
// finding the person was shown: if their answers changed since, nothing is
// written and the reply is 409 with what stands now.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import {
  checkLeftover,
  leaveOut,
  LeftoverError,
  leftoverView,
  putBack,
  sayYes,
} from "../../../../lib/intake/leftover/service";
import type { LeftoverView } from "../../../../lib/intake/leftover/types";
import { IntakeError } from "../../../../lib/intake/service";

/** Two attempts at 25 seconds each, and the reads around them. */
export const maxDuration = 120;

function serverError(error: unknown, accountId: string): NextResponse {
  console.error(
    JSON.stringify({ event: "leftover_error", account_id: accountId, ...logSafeError(error) }),
  );
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const session = await resolveAccess();
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  // Everything on the panel is the owner's to press; for anyone else it is empty.
  if (requireRole(session, "profile.edit")) {
    return NextResponse.json({ items: [], left_out: [], due: false } satisfies LeftoverView);
  }
  try {
    return NextResponse.json(
      await leftoverView(session.account_id, session.profile_id, await requestLocale()),
    );
  } catch (error) {
    return serverError(error, session.account_id);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await resolveAccess();
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(session, "profile.edit");
  if (denied) return denied;
  const { account_id: accountId, profile_id: profileId } = session;
  try {
    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
      question_id?: unknown;
      token?: unknown;
    } | null;
    const locale = await requestLocale();
    const questionId = typeof body?.question_id === "string" ? body.question_id : null;
    const token = typeof body?.token === "string" ? body.token : null;
    let outcome: string;
    let status = 200;
    try {
      if (body?.action === "check") {
        outcome = await checkLeftover({ accountId, profileId, locale });
      } else if (body?.action === "yes" && questionId && token) {
        await sayYes(accountId, profileId, questionId, token, locale);
        outcome = "yes";
      } else if (body?.action === "leave_out" && questionId && token) {
        await leaveOut(accountId, profileId, questionId, token);
        outcome = "left_out";
      } else if (body?.action === "put_back" && questionId) {
        await putBack(profileId, questionId);
        outcome = "put_back";
      } else {
        return NextResponse.json({ error: "unknown action" }, { status: 400 });
      }
    } catch (error) {
      // The answers moved on under the person: say so, with what stands now.
      if (!(error instanceof LeftoverError || error instanceof IntakeError)) throw error;
      outcome = "refused";
      status = error.status;
    }
    console.log(
      JSON.stringify({
        event: "leftover",
        account_id: accountId,
        question_id: questionId,
        outcome,
      }),
    );
    return NextResponse.json(await leftoverView(accountId, profileId, locale), { status });
  } catch (error) {
    return serverError(error, accountId);
  }
}
