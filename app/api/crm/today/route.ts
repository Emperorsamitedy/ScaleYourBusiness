// "People to write to today" (TASKS-TEDI 125).
//
//   GET  /api/crm/today    who, why, each reason's email exactly as it goes, and what holds it back
//   POST {action:"send", picks:[{contact_id, reason, message_id, shown}]}  the yes: approved under a name, then sent
//   POST {action:"write", reason, again?}   have a message written, or written again
//   POST {action:"change", reason, subject, body}   the owner's own wording
//   POST {action:"not_now", contact_id}     put a person aside for a month
//
// Refusals come as codes the screen has words for; a gate's or a limit's own
// words come along. Nothing is sent on a GET and nothing without "send".

import { type NextRequest, NextResponse } from "next/server";
import { matchingSession, resolveAccess } from "../../../../lib/auth/access";
import type { RoleAction } from "../../../../lib/auth/roles";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { logSafeError } from "../../../../lib/core/log-safe";
import { gateWords, sendMessageWords } from "../../../../lib/crm/localize";
import type { TodayReason } from "../../../../lib/crm/rhythm";
import { TODAY_REASONS } from "../../../../lib/crm/rhythm";
import { PAUSE_DAYS, RESULT_DAYS, notNow, peopleToday } from "../../../../lib/crm/today";
import {
  MESSAGE,
  MessageError,
  changeMessage,
  liveMessages,
  messageFrame,
  shownHash,
  wholeEmail,
  writeMessage,
} from "../../../../lib/crm/today-messages";
import type { TodayPick } from "../../../../lib/crm/today-send";
import {
  TodayError,
  onlySuggests,
  sendToday,
  todayGaps,
  todayGates,
} from "../../../../lib/crm/today-send";
import { CUSTOMERS_WORDS } from "../../../../lib/crm/words";
import { requestTr } from "../../../../lib/i18n/request-tr";

// As /api/crm: a paced send of a day's list, inside the campaign reclaim's 15 minutes.
export const maxDuration = 300;

const ROLE: Record<string, RoleAction> = {
  send: "proposals.decide",
  write: "content.draft",
  change: "content.draft",
  not_now: "proposals.decide",
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isReason = (v: unknown): v is TodayReason => TODAY_REASONS.some((r) => r === v);

const refused = (error: string, status: number, words: string | null = null) =>
  NextResponse.json({ error, ...(words ? { words } : {}) }, { status });

function failed(error: unknown, accountId: string): NextResponse {
  console.error(
    JSON.stringify({
      event: "customers_today_error",
      account_id: accountId,
      ...logSafeError(error),
    }),
  );
  return refused("server", 500);
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return refused("signed_out", 401);
  const who = { profileId: access.profile_id, accountId: access.account_id };
  try {
    const { tr, locale } = await requestTr(CUSTOMERS_WORDS);
    const list = await peopleToday(who);
    const reasons = TODAY_REASONS.filter((r) => list.people.some((p) => p.why.reason === r));
    if (reasons.length === 0) return NextResponse.json({ ...list, days: RESULT_DAYS, groups: [] });
    const [messages, frame, gates, legal, suggests] = await Promise.all([
      liveMessages(who.profileId),
      messageFrame(who.profileId),
      todayGates(who),
      todayGaps(who.profileId, tr, locale),
      onlySuggests(who.profileId),
    ]);
    return NextResponse.json({
      ...list,
      days: RESULT_DAYS,
      groups: reasons.map((reason) => {
        const m = messages.find((x) => x.reason === reason);
        const whole = m ? wholeEmail(m, frame) : "";
        return {
          reason,
          message: m
            ? {
                id: m.id,
                subject: m.subject,
                body: m.body,
                whole,
                shown: shownHash(m.subject, whole),
                by_owner: m.by_owner,
                style: (m.provenance as { style?: unknown } | null)?.style ?? null,
              }
            : null,
        };
      }),
      held: gates[0] ? gateWords(gates[0], tr, locale).words : null,
      suggests,
      gaps: legal.gaps,
      ask: legal.ask,
    });
  } catch (error) {
    return failed(error, who.accountId);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) return refused("failed", 403);
  const access = await resolveAccess();
  const session = await matchingSession();
  if (!access || !session) return refused("signed_out", 401);
  const who = { profileId: access.profile_id, accountId: access.account_id };
  try {
    const { tr, locale } = await requestTr(CUSTOMERS_WORDS);
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const action = String(body.action);
    if (!Object.hasOwn(ROLE, action)) return refused("action", 422);
    const denied = requireRole(session, ROLE[action]!);
    if (denied) return denied;
    if (action === "send") {
      const picks = (Array.isArray(body.picks) ? body.picks : []).filter(
        (p: Partial<TodayPick> | null): p is TodayPick =>
          isId(p?.contact_id) &&
          isReason(p?.reason) &&
          isId(p?.message_id) &&
          typeof p?.shown === "string",
      );
      if (picks.length === 0) return refused("nobody", 422);
      const out = await sendToday({ ...who, userId: session.user_id, picks });
      return NextResponse.json({
        ...out,
        held: out.held ? sendMessageWords(out.held, tr, locale) : null,
      });
    }
    if (action === "not_now") {
      if (!isId(body.contact_id) || !(await notNow(who.accountId, body.contact_id)))
        return refused("nobody", 404);
      return NextResponse.json({ until_days: PAUSE_DAYS });
    }
    if (!isReason(body.reason)) return refused("action", 422);
    if (action === "write") {
      const m = await writeMessage({ ...who, reason: body.reason, again: body.again === true });
      return NextResponse.json({ message_id: m.id });
    }
    if (typeof body.subject !== "string" || typeof body.body !== "string")
      return refused("empty", 422);
    if (body.body.length > MESSAGE.max_chars * 2) return refused("too_long", 422);
    const m = await changeMessage({
      profileId: who.profileId,
      reason: body.reason,
      subject: body.subject,
      body: body.body,
    });
    return NextResponse.json({ message_id: m.id });
  } catch (error) {
    if (error instanceof MessageError)
      return refused(error.code === "limit" ? "written_enough" : error.code, error.status);
    if (error instanceof TodayError) {
      const { tr, locale } = await requestTr(CUSTOMERS_WORDS);
      const words = error.gate !== null ? gateWords(error.gate, tr, locale).words : error.words;
      return refused(error.code, error.status, words);
    }
    return failed(error, who.accountId);
  }
}
