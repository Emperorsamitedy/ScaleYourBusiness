// "Closest on the list: …" under an answer in the owner's own words
// (data-model §3.4, lib/intake/nearest-answer).
//
//   GET  ?key=<field key>          the list to choose from, for "Change"
//   POST { key, words, say }       say: "yes", "none", or { codes: [...] }
//
// Saying which it is asks for the same role as changing an answer.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import type { NearestSay } from "../../../../lib/intake/nearest-answer";
import { answerNearest, nearestCard } from "../../../../lib/intake/nearest-answer";
import { IntakeError } from "../../../../lib/intake/service";

function refused(error: unknown): NextResponse {
  if (error instanceof IntakeError) {
    return NextResponse.json(
      { error: error.message, code: error.code, values: error.values },
      { status: error.status },
    );
  }
  console.error(JSON.stringify({ event: "nearest_error", ...logSafeError(error) }));
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

function sayOf(raw: unknown): NearestSay | null {
  if (raw === "yes" || raw === "none") return raw;
  const codes = (raw as { codes?: unknown } | null | undefined)?.codes;
  return Array.isArray(codes) && codes.every((c): c is string => typeof c === "string")
    ? { codes }
    : null;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await resolveAccess();
    if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
    const key = request.nextUrl.searchParams.get("key");
    if (!key) return NextResponse.json({ error: "key required" }, { status: 400 });
    return NextResponse.json(await nearestCard(session.profile_id, key, await requestLocale()));
  } catch (error) {
    return refused(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await resolveAccess();
    if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
    const denied = requireRole(session, "profile.edit");
    if (denied) return denied;
    const body = (await request.json().catch(() => null)) as {
      key?: unknown;
      words?: unknown;
      say?: unknown;
    } | null;
    const say = sayOf(body?.say);
    if (typeof body?.key !== "string" || typeof body.words !== "string" || say === null) {
      return NextResponse.json({ error: "key, words and say required" }, { status: 400 });
    }
    await answerNearest(session.profile_id, body.key, say, body.words, await requestLocale());
    return NextResponse.json({ saved: true });
  } catch (error) {
    return refused(error);
  }
}
