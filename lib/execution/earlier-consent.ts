// Permissions given under earlier wording — TASKS-TEDI 103, rule 13.
//
// Some consents grew after some owners had given them: Meta ads (creating ads),
// Google Business Profile (replies and hours), and Instagram and Facebook
// through the posting service (comments and messages, TASKS-TEDI 189; TikTok is
// in the same check and grows when areasFor asks for more). Each one's own check
// compares the consent on record with today's lines and refuses the new
// actions where they differ; this only asks them, so the screen can offer the
// consent again. Reads only.

import { adConsentCurrent } from "../ads/adcreate";
import { googleWriteConsentCurrent } from "../google-business/consent";
import { socialAccountOf } from "../social/accounts";
import { areaOfScope, areasFor, scopesForAreas, storedAreas } from "../social/areas";
import { activeExecutionConnection } from "./connections";
import type { PostingServiceProviderId } from "./posting-service-route";
import { SERVICE_PLATFORM } from "./posting-service-route";
import type { HeldConnection } from "./raises";
import type { ExecutionProviderId } from "./scopes";

type Current = (accountId: string) => Promise<boolean>;

/**
 * Whether the consent on record has every line a sign-in asks for today. A
 * part the owner was asked for and refused isn't an earlier wording: that is
 * "Give more access" (lib/social/areas).
 */
const serviceConsentCurrent =
  (provider: PostingServiceProviderId): Current =>
  async (accountId) => {
    const row = await activeExecutionConnection(accountId, provider);
    if (row === null) return true;
    const platform = SERVICE_PLATFORM[provider];
    // What every business is asked at its first sign-in: nothing here depends on the business.
    const asked = areasFor(platform, { country: null, testStore: false, more: false });
    const lacking = scopesForAreas(platform, asked).filter((s) => !row.granted_scopes.includes(s));
    if (lacking.length === 0) return true;
    const areas = storedAreas((await socialAccountOf(row.id))?.areas);
    return lacking.every((s) => {
      const area = areaOfScope(s);
      return area !== null && areas[area] === "missing";
    });
  };

const CHECKS: Partial<Record<ExecutionProviderId, Current>> = {
  meta_ads: adConsentCurrent,
  google_business_reviews: googleWriteConsentCurrent,
  instagram_service: serviceConsentCurrent("instagram_service"),
  facebook_service: serviceConsentCurrent("facebook_service"),
  tiktok_service: serviceConsentCurrent("tiktok_service"),
};

/** The working permissions whose consent doesn't cover today's lines, and those that couldn't be checked. */
export async function earlierConsents(
  accountId: string,
  held: readonly HeldConnection[],
  checks: Partial<Record<string, Current>> = CHECKS,
): Promise<{ earlier: ReadonlySet<string>; unchecked: ReadonlySet<string> }> {
  const earlier = new Set<string>();
  const unchecked = new Set<string>();
  for (const { provider, status } of held) {
    const current = checks[provider];
    if (status !== "connected" || current === undefined) continue;
    try {
      if (!(await current(accountId))) earlier.add(provider);
    } catch (error) {
      unchecked.add(provider);
      console.error(
        JSON.stringify({
          event: "earlier_consent_check_failed",
          account_id: accountId,
          provider,
          name: error instanceof Error ? error.name : "unknown",
        }),
      );
    }
  }
  return { earlier, unchecked };
}
