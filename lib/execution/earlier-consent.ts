// Permissions given under earlier wording — TASKS-TEDI 103, rule 13.
//
// Two consents grew after some owners had given them: Meta ads (creating ads)
// and Google Business Profile (replies and hours). Each one's own check
// compares the consent on record with today's lines and refuses the new
// actions where they differ; this only asks both, so the screen can offer the
// consent again. Reads only.

import { adConsentCurrent } from "../ads/adcreate";
import { googleWriteConsentCurrent } from "../google-business/consent";
import type { HeldConnection } from "./raises";
import type { ExecutionProviderId } from "./scopes";

type Current = (accountId: string) => Promise<boolean>;

const CHECKS: Partial<Record<ExecutionProviderId, Current>> = {
  meta_ads: adConsentCurrent,
  google_business_reviews: googleWriteConsentCurrent,
};

/** The working permissions whose consent doesn't cover today's lines. One that couldn't be checked is left out. */
export async function earlierConsents(
  accountId: string,
  held: readonly HeldConnection[],
  checks: Partial<Record<string, Current>> = CHECKS,
): Promise<ReadonlySet<string>> {
  const out = new Set<string>();
  for (const { provider, status } of held) {
    const current = checks[provider];
    if (status !== "connected" || current === undefined) continue;
    try {
      if (!(await current(accountId))) out.add(provider);
    } catch (error) {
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
  return out;
}
