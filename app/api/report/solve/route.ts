// Solving the report's findings (TASKS-TEDI 173):
//
//   GET  /api/report/solve?report=<id>                               the ways under that report's findings
//                                                                    (null until written), what is being
//                                                                    solved, what they told ScaleX, and
//                                                                    where each fact is changed
//   POST /api/report/solve {action:"ways", report_id}                the ready-made ways, written once
//   POST /api/report/solve {action:"pick", report_id, finding, picked, words}
//   POST /api/report/solve {action:"answer", id, answers:[{answer}|{unsure:true}]}
//   POST /api/report/solve {action:"start", id}                      the one press
//   POST /api/report/solve {action:"tick", id, step, done}           their own step is done
//   POST /api/report/solve {action:"drop", id}                       not this after all
//
// Every refusal carries a code, never a sentence: the screen has the words.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import { notesOf } from "../../../../lib/notes/store";
import { solutionsOf } from "../../../../lib/solutions/read";
import {
  SolveError,
  answerQuestions,
  dropSolution,
  pickWays,
  reportSolving,
  startSolution,
  tickStep,
  waysOf,
} from "../../../../lib/solutions/store";

/** One model call, and the watch over it. */
export const maxDuration = 120;

const fail = (accountId: string, error: unknown) => {
  if (error instanceof SolveError) {
    return NextResponse.json({ code: error.code }, { status: error.status });
  }
  // A copy without the AI key can't write a plan; nothing was lost.
  if (error instanceof Error && /ANTHROPIC_API_KEY/.test(error.message)) {
    return NextResponse.json({ code: "no_ai" }, { status: 503 });
  }
  console.error(
    JSON.stringify({ event: "solution_error", account_id: accountId, ...logSafeError(error) }),
  );
  return NextResponse.json({ code: "failed" }, { status: 500 });
};

const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ code: "sign_in" }, { status: 401 });
  const report = request.nextUrl.searchParams.get("report") ?? "";
  if (!UUID.test(report)) return NextResponse.json({ code: "gone" }, { status: 409 });
  try {
    const [{ ways, change }, solutions, notes] = await Promise.all([
      reportSolving(access.profile_id, report),
      solutionsOf(access.profile_id),
      notesOf(access.profile_id),
    ]);
    return NextResponse.json({ ways, change, solutions, notes });
  } catch (error) {
    return fail(access.account_id, error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ code: "failed" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ code: "sign_in" }, { status: 401 });
  const denied = requireRole(access, "report.respond");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const who = {
    accountId: access.account_id,
    profileId: access.profile_id,
    userId: access.session?.user_id ?? null,
    locale: await requestLocale(),
  };
  const word = (v: unknown): string => (typeof v === "string" ? v : "");
  const whole = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) ? v : -1);
  const many = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 20) : []);
  const id = word(body?.id);
  const named = body?.action === "ways" || body?.action === "pick" ? word(body.report_id) : id;
  if (!UUID.test(named)) return NextResponse.json({ code: "gone" }, { status: 409 });
  try {
    switch (body?.action) {
      case "ways":
        return NextResponse.json({ ways: await waysOf(who, named) });
      case "pick":
        return NextResponse.json({
          solution: await pickWays(who, {
            reportId: named,
            finding: whole(body.finding),
            picked: many(body.picked),
            words: body.words,
          }),
        });
      case "answer":
        return NextResponse.json({
          solution: await answerQuestions(who, { id, answers: many(body.answers) }),
        });
      case "start":
        return NextResponse.json({ solution: await startSolution(who, id) });
      case "tick":
        return NextResponse.json({
          solution: await tickStep(who.profileId, {
            id,
            step: whole(body.step),
            done: body.done === true,
          }),
        });
      case "drop":
        await dropSolution(who.profileId, who.userId, id);
        return NextResponse.json({ dropped: true });
      default:
        return NextResponse.json({ code: "failed" }, { status: 400 });
    }
  } catch (error) {
    return fail(access.account_id, error);
  }
}
