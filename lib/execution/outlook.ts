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
import { sessionDRealWritesOn } from "../env";
import type { Tr } from "../i18n/en-tr";
import { intlTag, type AppLocale } from "../i18n/locales";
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
  if (!decision) return { reason: "no_decision", until: null };
  if (
    decision.mode === "watching" &&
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

/** Of these proposals, the posts that won't go out as things stand, and why. */
export async function postHolds(
  accountId: string,
  rows: readonly ProposalRow[],
  /** The moment asked about: a post's own time, or now for one whose time can still be picked. */
  when: "due" | "now",
  now: Date = new Date(),
): Promise<Map<string, Hold>> {
  const out = new Map<string, Hold>();
  for (const p of rows) {
    if (!isPublishProposal(p.action) || (p.status !== "pending" && p.status !== "approved")) {
      continue;
    }
    const found = await publishPlan(p);
    if ("unroutable" in found) continue;
    const planned = (p.action as { detail?: { publish_at?: unknown } } | null)?.detail?.publish_at;
    const due = Date.parse(p.execute_not_before ?? (typeof planned === "string" ? planned : ""));
    const hold = await holdOn({
      profileId: p.profile_id,
      accountId,
      capability: found.plan.provider,
      at: when === "due" && due > now.getTime() ? new Date(due) : now,
      proposalId: p.id,
    });
    if (hold) out.set(p.id, hold);
  }
  return out;
}

/** The hold in the reader's words. `tr` is the "outlookWords" catalogue. */
export function holdWords(hold: Hold, tr: Tr, locale: AppLocale): string {
  if (hold.until === null) return tr(`hold.${hold.reason}`);
  const day = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : intlTag(locale), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(hold.until));
  return tr("hold.first_month", { day });
}
