// /api/outside — the business seen from outside (items 69 and 51 of
// TASKS-TEDI): its own social profiles, and the rules for its advertising.
//
//   GET                       the last look and the last list; asks nobody anything
//   POST { action: "look" }   look at the business's own profiles now
//   POST { action: "find" }   list the advertising rules to check; the one that
//                             still stands is returned without a request
//   POST { action: "confirm", answer, applies, was }
//                             the person's own answer to question 11.3
//
// Behind the one door (lib/auth/access). A look and a list spend the
// business's research allowance, so they need a signed-in person whose role
// allows it and must come from ScaleX's own page. Nothing is written to any
// platform.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../lib/auth/same-origin";
import { logSafeError } from "../../../lib/core/log-safe";
import { requestTr } from "../../../lib/i18n/request-tr";
import {
  NothingToGoOn,
  RestrictionsNotSaved,
  confirmRestrictions,
  findRestrictions,
} from "../../../lib/research/ad-rules-check";
import { ResearchError } from "../../../lib/research/competitor";
import { outsideView } from "../../../lib/research/outside-view";
import { NothingToLookAt, runSocialCheck } from "../../../lib/research/social-check";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const texts = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : [];

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const { locale } = await requestTr("outside");
  return NextResponse.json(await outsideView(access, locale));
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "this has to come from ScaleX's own page" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const { tr, locale } = await requestTr("outside");
  const refuse = (key: string, status: number) =>
    NextResponse.json({ error: tr(`error.${key}`) }, { status });
  if (!access.session) return refuse("signIn", 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.["action"];
  if (action !== "look" && action !== "find" && action !== "confirm") {
    return NextResponse.json({ error: "action must be look, find or confirm" }, { status: 422 });
  }
  const denied = requireRole(access, action === "look" ? "site.audit" : "profile.edit");
  if (denied) return denied;
  const who = { accountId: access.account_id, profileId: access.profile_id };
  try {
    if (action === "look") await runSocialCheck(who);
    else if (action === "find") await findRestrictions(who);
    else {
      const was = body!["was"];
      await confirmRestrictions({
        profileId: access.profile_id,
        answer: typeof body!["answer"] === "string" ? body!["answer"] : "",
        applies: texts(body!["applies"]),
        was: typeof was === "string" ? was : null,
      });
    }
    return NextResponse.json(await outsideView(access, locale));
  } catch (error) {
    if (error instanceof NothingToLookAt) return refuse("noProfiles", 422);
    if (error instanceof NothingToGoOn) return refuse("noAnswers", 422);
    if (error instanceof ResearchError) return refuse("running", 409);
    if (error instanceof RestrictionsNotSaved) {
      return refuse(error.code, error.code === "changed" ? 409 : 422);
    }
    console.error(
      JSON.stringify({
        event: "outside_failed",
        action,
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return refuse("failed", 500);
  }
}
