// The mode decision API — Session H (P1-42..45).
//
//   GET  /api/mode   the mode in force, or {none:true} (a marked test store
//                    skips the watch, TS-4)
//   POST /api/mode   decide from the profile's current state (or defer)
//   PUT  /api/mode   override the watch length — extend freely,
//                    shorten only with an acknowledgement (P1-44)

import { logSafeError } from "../../../lib/core/log-safe";
import { matchingSession, resolveAccess } from "../../../lib/auth/access";
import { type NextRequest, NextResponse } from "next/server";
import { ModeError, decideForProfile, modeInForce, overrideWatch } from "../../../lib/mode/service";
import { requireRole } from "../../../lib/auth/roles";

async function resolveProfile(): Promise<string | null> {
  // The one door (lib/auth/access): a signed cookie, and an owned business only for its own account.
  return (await resolveAccess())?.profile_id ?? null;
}

function onError(error: unknown): NextResponse {
  if (error instanceof ModeError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(JSON.stringify({ event: "mode_error", ...logSafeError(error) }));
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const profileId = await resolveProfile();
  if (!profileId) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    const decision = await modeInForce(profileId);
    return NextResponse.json(decision ?? { none: true });
  } catch (error) {
    return onError(error);
  }
}

export async function POST(): Promise<NextResponse> {
  const access = await resolveAccess();
  const profileId = access?.profile_id ?? null;
  if (!profileId) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const denied = requireRole(access, "rules.manage");
  if (denied) return denied;
  try {
    const outcome = await decideForProfile(profileId);
    if (outcome.kind === "deferred") return NextResponse.json(outcome);
    const decision = (await modeInForce(profileId)) ?? outcome.decision;
    return NextResponse.json({ ...outcome, decision });
  } catch (error) {
    return onError(error);
  }
}

export async function PUT(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  const profileId = access?.profile_id ?? null;
  if (!profileId) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const denied = requireRole(access, "rules.manage");
  if (denied) return denied;
  try {
    const body = (await request.json()) as {
      to_weeks?: unknown;
      acknowledgement_text?: unknown;
    };
    const toWeeks = body.to_weeks;
    if (toWeeks !== 4 && toWeeks !== 6 && toWeeks !== 8) {
      return NextResponse.json({ error: "to_weeks must be 4, 6 or 8" }, { status: 422 });
    }
    const session = await matchingSession();
    const decision = await overrideWatch({
      profileId,
      toWeeks,
      userId: session?.user_id ?? null,
      ...(typeof body.acknowledgement_text === "string"
        ? { acknowledgementText: body.acknowledgement_text }
        : {}),
    });
    return NextResponse.json(decision);
  } catch (error) {
    return onError(error);
  }
}
