// What will really happen to an approved post at its time (TASKS-TEDI 182).
// Read only, and no rule of its own: the questions are the engine's, in the
// engine's order (./engine.ts, guards 1, 4, 6a and 8a), each answered by the
// function the engine asks. So the screen can't promise a post the engine holds.
//
// Not here: what is only known at the moment of sending (the platform's own
// check, ComplianceGate), which the post says for itself when it happens.

import { approvedOnWord } from "../assistant/on-word";
import { isPublishProposal } from "../content/publish";
import { publishPlan } from "../content/publishing";
import { logSafeError } from "../core/log-safe";
import { sessionDRealWritesOn } from "../env";
import type { Tr } from "../i18n/tr";
import { intlTag, type AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { holdsLifted } from "../ladder/answer-holds";
import { standingOf } from "../ladder/ladder";
import { modeInForce } from "../mode/service";
import type { ProposalRow } from "../proposals/service";
import { isHalted } from "./engine";
import { executionProvider } from "./providers";

export type Hold =
  | {
      reason:
        | "stopped"
        | "no_decision"
        | "watching"
        | "switched_off"
        | "sole_trader"
        | "legal_form"
        | "plan"
        | "set";
      until: null;
    }
  /** Practised only until this instant; what is due after it goes out. */
  | { reason: "first_month"; until: string };

/** Null: it goes out. Otherwise the first thing that holds it at that moment. */
export async function holdOn(args: {
  profileId: string;
  accountId: string;
  /** The execution provider's id, as the ladder and the engine name it. */
  capability: string;
  /** When it is due. */
  at?: Date;
  /** One approved by asking Lex passes the watch (LX-O6). */
  proposalId?: string;
}): Promise<Hold | null> {
  const { profileId, capability } = args;
  if (await isHalted(args.accountId)) return { reason: "stopped", until: null };
  const decision = await modeInForce(profileId);
  // The engine's own exemption for answers (guard 4), asked the same way.
  const lifted = holdsLifted(capability);
  if (!decision && !lifted) return { reason: "no_decision", until: null };
  if (
    !lifted &&
    decision?.mode === "watching" &&
    !(args.proposalId !== undefined && (await approvedOnWord(args.proposalId)))
  ) {
    return { reason: "watching", until: null };
  }
  if (executionProvider(capability).external === true && !sessionDRealWritesOn()) {
    return { reason: "switched_off", until: null };
  }
  const { held } = await standingOf(profileId, capability, undefined, args.at);
  return held;
}

/** What holds every post the owner approves on one platform today, in the reader's words; null when they go out. */
export async function postsHeld(
  args: { profileId: string; accountId: string; capability: string },
  locale: AppLocale,
): Promise<string | null> {
  const hold = await holdOn(args);
  return hold && holdWords(hold, trFor(locale, "outlookWords"), locale, "posts");
}

/** Of these proposals, the posts that won't go out as things stand, and why. */
export async function postHolds(
  accountId: string,
  rows: readonly ProposalRow[],
  /** The moment asked about: a post's own time, or now for one whose time can still be picked. */
  when: "due" | "now",
  now: Date = new Date(),
): Promise<Map<string, Hold>> {
  const out = new Map<string, Hold>();
  // Posts on one platform at one moment share an answer, so a full queue asks once.
  const asked = new Map<string, Promise<Hold | null>>();
  await Promise.all(
    rows.map(async (p) => {
      if (!isPublishProposal(p.action) || (p.status !== "pending" && p.status !== "approved")) {
        return;
      }
      const found = await publishPlan(p);
      if ("unroutable" in found) return;
      const planned = (p.action as { detail?: { publish_at?: unknown } } | null)?.detail
        ?.publish_at;
      const due = Date.parse(p.execute_not_before ?? (typeof planned === "string" ? planned : ""));
      const args = {
        profileId: p.profile_id,
        accountId,
        capability: found.plan.provider,
        at: when === "due" && due > now.getTime() ? new Date(due) : now,
      };
      const key = `${args.profileId} ${args.capability} ${args.at.getTime()}`;
      if (!asked.has(key)) asked.set(key, holdOn(args));
      let hold = (await asked.get(key)) ?? null;
      // Only the watch asks how this one was approved.
      if (hold?.reason === "watching") hold = await holdOn({ ...args, proposalId: p.id });
      if (hold) out.set(p.id, hold);
    }),
  );
  return out;
}

/**
 * For the queue: what its pending posts will really do once approved, in the
 * reader's words. The owner may pick another time there, so it is asked as of
 * now and carries the day it ends. The stop isn't said: the queue says it itself.
 * An extra line, so a read that fails is logged and the queue opens without it.
 */
export async function queueOutlook(
  accountId: string,
  rows: readonly ProposalRow[],
  locale: AppLocale,
): Promise<Record<string, { why: string; until: string | null }>> {
  try {
    const tr = trFor(locale, "outlookWords");
    const pending = rows.filter((p) => p.status === "pending");
    return Object.fromEntries(
      [...(await postHolds(accountId, pending, "now"))]
        .filter(([, h]) => h.reason !== "stopped")
        .map(([id, h]) => [id, { why: holdWords(h, tr, locale), until: h.until }]),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "queue_outlook_failed",
        account_id: accountId,
        ...logSafeError(error),
      }),
    );
    return {};
  }
}

/** The hold in the reader's words. `tr` is the "outlookWords" catalogue. */
export function holdWords(
  hold: Hold,
  tr: Tr,
  locale: AppLocale,
  /** One post, every post the owner approves there (a connection's own row), or an answer. */
  about: "hold" | "posts" | "reply" = "hold",
): string {
  if (hold.until === null) return tr(`${about}.${hold.reason}`);
  const day = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : intlTag(locale), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(hold.until));
  return tr(`${about}.first_month`, { day });
}
