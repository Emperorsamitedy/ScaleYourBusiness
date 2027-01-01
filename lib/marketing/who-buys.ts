// Who buys, in the owner's own words: what an ad shows as its audience when no
// creative brief named one (TASKS-TEDI 187). Shown on the proposal and never
// sent: an ad's interests stay broad (lib/ads/targeting), and words decide no
// age, place or category here.

import type { Facts } from "../core/own-words";
import { wordsFor } from "../core/own-words";
import { readOwnersChoices } from "../profile/choices";

const WRITTEN = ["customers.demographics", "customers.b2b_profile"] as const;
const LISTED = "customers.type";
const WORDS_MAX = 200;

/** Pure: how the owner described who buys; null when they only picked an option, or said nothing. */
export function whoBuysIn(
  facts: (key: string) => { value: unknown } | null | undefined,
): string | null {
  const said = [...WRITTEN.map((key) => facts(key)?.value), wordsFor(LISTED, facts)];
  const words = said.find((v): v is string => typeof v === "string" && v.trim() !== "");
  return words?.replace(/\s+/g, " ").trim().slice(0, WORDS_MAX) ?? null;
}

export async function whoBuys(profileId: string): Promise<string | null> {
  const facts: Facts = await readOwnersChoices(profileId, [...WRITTEN, LISTED]);
  return typeof facts === "function" ? whoBuysIn(facts) : null;
}
