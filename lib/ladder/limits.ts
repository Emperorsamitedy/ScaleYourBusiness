// Acting within limits — the v1 spec §4.1's station 4, D21 and D36.
//
// The engine asks this before a PENDING proposal may run without the
// owner's per-action yes. It answers "within" only when every one holds:
//   · the ladder says AUTHORIZED (station 4) for this capability now
//   · the provider can say what the action is (its capFacts)
//   · the stored caps say within — today's count and moved spend read from
//     limit_actions, never from anything the caller sends
//   · no standing rule forbids it or asks for the owner's approval
//   · it carries none of the owner's own rules (13.5) for them to weigh: what
//     code couldn't tell is theirs to tell
// "needs_approval" leaves the proposal pending for the owner, as at station
// 3; "refused" says why it won't run at all. A "within" is recorded in
// limit_actions as it is granted, so the next action counts it.

import { and, eq, gte } from "drizzle-orm";
import { db } from "../../db";
import { limitActions } from "../../db/schema";
import { utcOfZonedHour } from "../connectors/hourly";
import { TIMEZONE_KEY, isValidZone } from "../hours/timezone";
import { readCurrentField } from "../profile/field-store";
import { rulesQuoted } from "../proposals/rules-to-weigh";
import type { ActionFacts, CapsVerdict } from "./caps";
import { capsOf, checkCaps, localClock } from "./caps";
import { authorize } from "./ladder";
import { rulesVerdict, standingRulesOf } from "./standing-rules";
import { firstThreePending } from "../growth/library";

/** Capabilities that publish generated content (§10.1 step 5). */
const CONTENT_CAPABILITIES = new Set([
  "meta_publish",
  "tiktok_publish",
  "instagram_publish",
  "instagram_service",
  "facebook_service",
  "tiktok_service",
]);

export type LimitsVerdict = CapsVerdict;

/**
 * The start of the business's day containing `now` (D38): local midnight in
 * its timezone, or UTC midnight when none is known. A zone whose midnight
 * doesn't exist that day (a DST jump at 00:00) starts at its first hour.
 */
export function dayStart(now: Date, zone: string | null = null): string {
  if (zone) {
    const { day } = localClock(now, zone);
    for (let hour = 0; hour < 3; hour++) {
      const at = utcOfZonedHour(day, hour, zone);
      if (at) return at.toISOString();
    }
  }
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
}

/** The business's timezone as the profile holds it (owner-stated or inferred), else null. Read only. */
async function zoneOf(profileId: string): Promise<string | null> {
  const f = await readCurrentField<string>(profileId, TIMEZONE_KEY);
  return f && typeof f.value === "string" && isValidZone(f.value) ? f.value : null;
}

export async function withinLimits(args: {
  profileId: string;
  capability: string;
  facts: ActionFacts | null;
  /** The proposal's own action: the rules it carries to weigh are read from it. */
  action: unknown;
  now: Date;
}): Promise<LimitsVerdict> {
  const weigh = rulesQuoted(args.action);
  if (weigh !== null) {
    return {
      verdict: "needs_approval",
      reasons: [`you set a rule I can't check for this one, so it waits for your yes: “${weigh}”`],
    };
  }
  // The v1 spec §10.3: the first three generated pieces always wait for the owner's yes.
  if (CONTENT_CAPABILITIES.has(args.capability) && (await firstThreePending(args.profileId))) {
    return {
      verdict: "needs_approval",
      reasons: ["the first three generated pieces always wait for your yes"],
    };
  }
  const ladder = await authorize(args.profileId, args.capability);
  if (ladder.state !== "AUTHORIZED") {
    return {
      verdict: "needs_approval",
      reasons: ["it isn't at station 4, so it waits for your yes"],
    };
  }
  const rules = rulesVerdict(
    await standingRulesOf(args.profileId),
    {
      capability: args.capability,
      amount: args.facts?.amount ?? null,
      targets: args.facts?.targets ?? [],
    },
    args.now,
  );
  if (rules.action === "forbid") {
    return { verdict: "refused", reasons: rules.rules.map((r) => `your rule: "${r.words}"`) };
  }
  if (rules.action === "require_approval") {
    return {
      verdict: "needs_approval",
      reasons: rules.rules.map((r) => `your rule: "${r.words}"`),
    };
  }

  const zone = await zoneOf(args.profileId);
  const today = await db
    .select()
    .from(limitActions)
    .where(
      and(
        eq(limitActions.profile_id, args.profileId),
        eq(limitActions.capability, args.capability),
        gte(limitActions.at, dayStart(args.now, zone)),
      ),
    );
  const caps = await capsOf(args.profileId, args.capability);
  const moved = today.reduce(
    (n, a) => n + (caps && a.currency === caps.currency ? Math.abs(a.spend_delta_minor ?? 0) : 0),
    0,
  );
  return checkCaps(
    caps,
    args.facts,
    { actions: today.length, spend_moved_minor: moved },
    args.now,
    zone,
  );
}

/** Record what station 4 approved itself, so the rest of the day counts it. */
export async function recordLimitAction(args: {
  profileId: string;
  capability: string;
  proposalId: string;
  facts: ActionFacts | null;
}): Promise<void> {
  const m = args.facts?.amount ?? args.facts?.spend_delta ?? null;
  await db
    .insert(limitActions)
    .values({
      profile_id: args.profileId,
      capability: args.capability,
      proposal_id: args.proposalId,
      currency: m?.currency ?? null,
      amount_minor: args.facts?.amount?.amount_minor ?? null,
      spend_delta_minor: args.facts?.spend_delta?.amount_minor ?? null,
    })
    .onConflictDoNothing();
}
