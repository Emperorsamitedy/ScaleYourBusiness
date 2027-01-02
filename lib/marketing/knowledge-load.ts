// TASKS-TEDI 160: the facts a marketing rule may ask about, read from one
// business's profile. The picking is lib/marketing/knowledge.ts.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { channels } from "../../db/schema";
import { channelView } from "../content/channel-kind";
import { OTHER_CODE } from "../core/enum-value";
import { logSafeError } from "../core/log-safe";
import type { Facts } from "../core/own-words";
import { isOwnersKind, kindsFor, wordsFor } from "../core/own-words";
import { readChoices } from "../profile/choices";
import {
  type MarketingFacts,
  type MarketingRule,
  type RuleAsk,
  type RuleFact,
  pickRules,
} from "./knowledge";

const KEYS = {
  "identity.business_type": "trades",
  "identity.sells": "sells",
  "identity.stage": "stage",
} as const;

/**
 * Pure: what some answers say, for the rules: the options the owner picked or
 * said yes to, and apart from them what their own words are only nearest to.
 * "other" is no code: it says nothing of the business.
 */
export function factsIn(
  keys: readonly string[],
  facts: Facts,
): { known: string[]; near: string[] | undefined } {
  const kinds = keys.flatMap((key) => kindsFor(key, facts));
  const unplaced = keys.some(
    (key) =>
      wordsFor(key, facts) !== null &&
      !kindsFor(key, facts).some((k) => k.words !== null && isOwnersKind(k)),
  );
  return {
    known: kinds.filter(isOwnersKind).map((k) => k.code),
    near: unplaced ? kinds.filter((k) => k.basis === "nearest").map((k) => k.code) : undefined,
  };
}

/** What the profile says of the kind of business it is; what it doesn't say is left out. */
export async function marketingFacts(profileId: string): Promise<MarketingFacts> {
  const live = await db
    .select({ id: channels.id })
    .from(channels)
    .where(eq(channels.profile_id, profileId));
  const ids = live.map((c) => c.id);
  const platforms = ids.map((id) => `channels.${id}.platform`);
  const facts = await readChoices(profileId, [
    ...Object.keys(KEYS),
    ...platforms,
    ...ids.map((id) => `channels.${id}.type`),
  ]);
  const near: Partial<Record<RuleFact, readonly string[]>> = {};
  const out: MarketingFacts = {};
  for (const [key, fact] of Object.entries(KEYS)) {
    const said = factsIn([key], facts);
    if (said.known.length > 0) out[fact] = said.known;
    if (said.near) near[fact] = said.near;
  }
  // A platform is picked, placed by the owner, or named in their words ("Insta reels").
  const views = ids.map((id) => channelView(id, (key) => facts.get(key)));
  out.platforms = views.flatMap((v) =>
    v.platform === null || v.platform === OTHER_CODE ? (v.several ?? []) : [v.platform],
  );
  const loose = factsIn(platforms, facts).near;
  if (loose) near.platforms = loose;
  return { ...out, near };
}

/** What an email to customers is about; the rest is for planning, not for writing one. */
const EMAIL_TOPICS = [
  "email",
  "words",
  "ask",
  "honesty",
  "goal",
  "price",
  "offer",
  "choice",
  "proof",
  "page",
  "repeat",
];
/** One post or email is short, so what guides it is too. */
const PIECE_RULES = 10;

/** The rules for one post on one platform, for the job it has in the plan. */
export const postRules = (
  profileId: string,
  platform: string | null,
  job: string | undefined,
): Promise<MarketingRule[]> =>
  rulesFor(profileId, {
    uses: ["caption"],
    facts: {
      platforms: platform && platform !== OTHER_CODE ? [platform] : [],
      goals: job ? [job] : [],
    },
    max: PIECE_RULES,
  });

/** The rules for one email to customers. */
export const emailRules = (profileId: string, job?: string): Promise<MarketingRule[]> =>
  rulesFor(profileId, {
    uses: ["email"],
    facts: { platforms: [], goals: job ? [job] : [] },
    topics: EMAIL_TOPICS,
    max: PIECE_RULES,
  });

/**
 * The rules that fit this business for one piece of writing. Guidance only, so
 * a read that fails costs the rules and never the piece.
 */
export async function rulesFor(
  profileId: string,
  /** `facts` stand instead of what the profile says of the same thing. */
  ask: Omit<RuleAsk, "facts" | "rules"> & { facts?: MarketingFacts },
): Promise<MarketingRule[]> {
  try {
    const known = await marketingFacts(profileId);
    // What is asked about stands by itself: what the business's other channels are near is no part of it.
    const near = Object.fromEntries(
      Object.entries(known.near ?? {}).filter(([fact]) => !(fact in (ask.facts ?? {}))),
    );
    return pickRules({ ...ask, facts: { ...known, near, ...ask.facts } });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "marketing_rules_unread",
        profile_id: profileId,
        ...logSafeError(error),
      }),
    );
    return [];
  }
}
