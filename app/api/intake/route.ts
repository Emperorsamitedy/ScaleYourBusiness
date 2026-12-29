// Intake API — Session N. One resource, cookie-scoped session, no auth
// beyond what the intake needs (CLAUDE.md scope rule).
//
//   POST /api/intake            start (or resume) a session
//   GET  /api/intake            current state
//   PUT  /api/intake            submit an answer  { question_id, action }
//   PATCH /api/intake           entity rows { question_id, rows, words? } (or interim { count })
//
// GET ?section=, and `section` in a PUT/PATCH body, name an area the owner
// chose on the tile row: the next question comes from that area while it
// has one, then normal order resumes. An unknown section is ignored.
//
// GET ?change=<field key> opens an answer on record to change it: its question
// with today's answer, and nothing about the interview moves. A PUT or PATCH
// with the same `change` saves it, and `back` names the question to go on from
// (lib/intake/change.ts).
//
// A question may be handed to Lex (action "look_up", TASKS-TEDI 101): it is looked
// for after the response, and what is found is answered at ./look-up.
//
// GET ?again=start goes back through every question left open (never asked,
// skipped, "I don't know"), each once; the moment it answers with (`again` in
// the state) comes back as ?again= or `again` in a body, so a reload carries on.
//
// L-2: every state is worded in the person's language — the L-1 locale
// (the language cookie through the status gate, lib/i18n/server
// requestLocale), so a visitor who isn't a named reviewer reads English
// while a language is in review. A refusal carries a code the screen words
// in that language; the English message stays beside it.

import { startShadowPeriod } from "../../../lib/ladder/ladder";
import { logSafeError } from "../../../lib/core/log-safe";
import type { Access } from "../../../lib/auth/access";
import {
  INTAKE_COOKIE,
  intakeCookieOptions,
  resolveAccess,
  signProfileCookie,
} from "../../../lib/auth/access";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  bootstrapIntake,
  getIntakeState,
  IntakeError,
  parseAgain,
  parseSection,
  submitAnswer,
  submitEntities,
  submitEntityCount,
} from "../../../lib/intake/service";
import { scheduleOwnPages } from "../../../lib/own-pages/after";
import { scheduleLookUps } from "../../../lib/intake/look-up/after";
import { changeAnswer, changeRows, openChange } from "../../../lib/intake/change";
import { recordFunnelEvent } from "../../../lib/intake/telemetry";
import type { AnswerAction, Shown } from "../../../lib/intake/types";
import { requireRole } from "../../../lib/auth/roles";
import { scheduleCompetitorLookUp } from "../../../lib/research/lookup-after";
import { pendingChoices, requestLocale } from "../../../lib/i18n/server";

/** Lex looks after the response (lib/intake/look-up): a website read and two short model calls at most. */
export const maxDuration = 120;

async function resolveSession(): Promise<Access | null> {
  // The one door (lib/auth/access): a signed cookie, and an owned business only for its own account.
  // The whole access, so answering can check the role (idea 52).
  return resolveAccess();
}

function errorResponse(error: unknown): NextResponse {
  if (error instanceof IntakeError) {
    return NextResponse.json(
      { error: error.message, code: error.code, values: error.values },
      { status: error.status },
    );
  }
  console.error(JSON.stringify({ event: "intake_error", ...logSafeError(error) }));
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function POST(): Promise<NextResponse> {
  try {
    const access = await resolveSession();
    // Resuming reads the interview; with no access at all this is a new
    // visitor's first step (the intake before any account), which has no role.
    if (access) {
      const denied = requireRole(access, "intake.open");
      if (denied) return denied;
    }
    // L-1: a new intake starts in the language and currency of the first step.
    let session: { account_id: string; profile_id: string };
    if (access) {
      session = access;
      // L8: a business made at sign-in has not started its interview until
      // now. Recorded once per business, so resuming never counts twice.
      await recordFunnelEvent(session.profile_id, "funnel_intake_started");
    } else {
      session = await bootstrapIntake(await pendingChoices());
      // The v1 spec §4.2 (D35): a new business's first 30 days are shadow.
      await startShadowPeriod(session.profile_id);
    }
    const state = await getIntakeState(
      session.account_id,
      session.profile_id,
      undefined,
      undefined,
      await requestLocale(),
    );
    const response = NextResponse.json(state);
    response.cookies.set(
      INTAKE_COOKIE,
      signProfileCookie(session.profile_id),
      intakeCookieOptions(),
    );
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Leave the current intake, so the next POST starts a fresh profile.
 *
 * POST resumes whatever the cookie points at and there was no way out:
 * an owner with a second business, or one who wanted to abandon a
 * half-finished intake and begin again, was pinned to their first
 * profile forever. The cookie is httpOnly, so they could not clear it
 * themselves either.
 *
 * This ends the session only. The profile and every fact in it stay
 * exactly where they are — facts are superseded, never destroyed, and a
 * stale cookie is no reason to break that. Recovering an abandoned
 * profile is what the resume link is for.
 */
export async function DELETE(): Promise<NextResponse> {
  const response = NextResponse.json({ ended: true });
  response.cookies.set(INTAKE_COOKIE, "", intakeCookieOptions(0));
  return response;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await resolveSession();
    if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
    // ?ask=<question_id> — a gap on the fact sheet links straight to its
    // question. getIntakeState already honours a preferred id; unknown or
    // inapplicable ids simply fall back to normal selection.
    const change = request.nextUrl.searchParams.get("change");
    if (change) {
      return NextResponse.json(await openChange(session.profile_id, change, await requestLocale()));
    }
    const ask = request.nextUrl.searchParams.get("ask") ?? undefined;
    const section = parseSection(request.nextUrl.searchParams.get("section"));
    const since = parseAgain(request.nextUrl.searchParams.get("again"));
    return NextResponse.json(
      await getIntakeState(
        session.account_id,
        session.profile_id,
        ask,
        section,
        await requestLocale(),
        { since },
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}

/** What the card showed; a save that doesn't say can't be told from one of an older screen. */
function parseShown(raw: unknown): Shown {
  const s = raw as Partial<Shown> | null | undefined;
  if (typeof s?.at !== "string" || !Array.isArray(s.ids)) {
    throw new IntakeError("what was shown is missing", 409, "changed_since");
  }
  return { at: s.at, ids: s.ids.filter((id) => typeof id === "string") };
}

/** Where a changed answer goes back to: the question the person was at. */
const changeFrom = async (body: {
  back?: unknown;
  section?: unknown;
  again?: unknown;
  shown?: unknown;
}) => ({
  shown: parseShown(body.shown),
  back: typeof body.back === "string" ? body.back : undefined,
  section: parseSection(body.section),
  since: parseAgain(body.again),
  locale: await requestLocale(),
});

export async function PUT(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await resolveSession();
    if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
    const denied = requireRole(session, "profile.edit");
    if (denied) return denied;
    const body = (await request.json()) as {
      question_id?: string;
      action?: AnswerAction;
      section?: unknown;
      again?: unknown;
      change?: unknown;
      back?: unknown;
      shown?: unknown;
    };
    const locale = await requestLocale();
    if (typeof body.change === "string" && body.action) {
      const state = await changeAnswer(
        session.account_id,
        session.profile_id,
        body.change,
        body.action,
        await changeFrom(body),
      );
      scheduleLookUps(session.account_id, session.profile_id, locale);
      return NextResponse.json({ state });
    }
    if (!body.question_id || !body.action) {
      return NextResponse.json({ error: "question_id and action required" }, { status: 400 });
    }
    const saved = await submitAnswer(
      session.account_id,
      session.profile_id,
      body.question_id,
      body.action,
      parseSection(body.section),
      locale,
      { since: parseAgain(body.again) },
    );
    // A question handed to Lex, or a website that was not there before.
    scheduleLookUps(session.account_id, session.profile_id, locale);
    // The name, the country or the town may have just become known (lib/own-pages).
    scheduleOwnPages(session.account_id, session.profile_id);
    return NextResponse.json(saved);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await resolveSession();
    if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
    const denied = requireRole(session, "profile.edit");
    if (denied) return denied;
    const body = (await request.json()) as {
      question_id?: string;
      count?: number;
      rows?: Record<string, unknown>[];
      /** Products ticked from a reading of the site: { read_id, picks } (TASKS-TEDI 50). */
      products?: { read_id?: unknown; picks?: unknown };
      /** A list in the person's own words, with or without rows (TASKS-TEDI 153). */
      words?: unknown;
      section?: unknown;
      again?: unknown;
      change?: unknown;
      back?: unknown;
      shown?: unknown;
    };
    if (typeof body.change === "string" && Array.isArray(body.rows)) {
      const state = await changeRows(
        session.account_id,
        session.profile_id,
        body.change,
        body.rows,
        await changeFrom(body),
        body.words,
      );
      scheduleCompetitorLookUp(session.account_id, session.profile_id);
      return NextResponse.json({ state });
    }
    if (!body.question_id) {
      return NextResponse.json({ error: "question_id required" }, { status: 400 });
    }
    if (Array.isArray(body.rows)) {
      const saved = await submitEntities(
        session.account_id,
        session.profile_id,
        body.question_id,
        body.rows,
        parseSection(body.section),
        await requestLocale(),
        { since: parseAgain(body.again), products: body.products ?? undefined, words: body.words },
      );
      // D109: named competitors are looked up after the response; a no-op for any other list.
      scheduleCompetitorLookUp(session.account_id, session.profile_id);
      return NextResponse.json(saved);
    }
    if (typeof body.count !== "number") {
      return NextResponse.json({ error: "rows or count required" }, { status: 400 });
    }
    return NextResponse.json(
      await submitEntityCount(session.account_id, session.profile_id, body.question_id, body.count),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
