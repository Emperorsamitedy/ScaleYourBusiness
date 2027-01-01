// TASKS-TEDI 160: the facts a marketing rule may ask about, read from one
// business's profile. The picking is lib/marketing/knowledge.ts.

import { and, eq, inArray, isNull, like, or } from "drizzle-orm";
import { db } from "../../db";
import { channels, fieldRecords } from "../../db/schema";
import { enumCode } from "../core/enum-value";
import { logSafeError } from "../core/log-safe";
import { type MarketingFacts, type MarketingRule, type RuleAsk, pickRules } from "./knowledge";

const KEYS = {
  "identity.business_type": "trades",
  "identity.sells": "sells",
  "identity.stage": "stage",
} as const;

const codesOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).map(enumCode).filter((c): c is string => c !== null);

/** What the profile says of the kind of business it is; what it doesn't say is left out. */
export async function marketingFacts(profileId: string): Promise<MarketingFacts> {
  const rows = await db
    .select({ key: fieldRecords.field_key, value: fieldRecords.value })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        isNull(fieldRecords.superseded_at),
        inArray(fieldRecords.status, ["answered", "inferred"]),
        or(
          inArray(fieldRecords.field_key, Object.keys(KEYS)),
          like(fieldRecords.field_key, "channels.%.platform"),
        ),
      ),
    );
  const live = new Set(
    (
      await db.select({ id: channels.id }).from(channels).where(eq(channels.profile_id, profileId))
    ).map((c) => `channels.${c.id}.platform`),
  );
  const facts: { trades?: string[]; sells?: string[]; stage?: string[]; platforms: string[] } = {
    platforms: [],
  };
  for (const r of rows) {
    if (live.has(r.key)) facts.platforms.push(...codesOf(r.value));
    else if (r.key in KEYS) facts[KEYS[r.key as keyof typeof KEYS]] = codesOf(r.value);
  }
  return facts;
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
    facts: { platforms: platform ? [platform] : [], goals: job ? [job] : [] },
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
    return pickRules({ ...ask, facts: { ...known, ...ask.facts } });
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
