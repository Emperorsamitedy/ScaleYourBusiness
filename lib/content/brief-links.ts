// Session K, wired at merge: the creative brief (P3-51) reaches the two
// steps that come after it. An item made from a brief's hook carries
// `brief_id` and `hook_index` in its provenance (produceFromProposal); a
// cut of the owner's footage keeps them (placeMedia). From there:
//
//   · P3-53 — the AI fallback's prompt takes that hook and its script
//     (generation.ts BriefInput) when the owner gave no direction of
//     their own;
//   · P3-54 — the ad's audience takes the brief's country and its
//     audience in words (targeting.ts AdAudienceInput; the words are
//     shown on the proposal, never sent as targeting).
//
// Profile-scoped, like every other read: a brief id copied onto another
// business's item finds nothing.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { creativeBriefs } from "../../db/schema";
import type { AdAudienceInput } from "../ads/targeting";
import { type BriefRead, briefReadOf } from "./brief";
import type { BriefInput } from "./generation";
import { briefRefOf } from "./hooks";

export interface ItemBrief {
  brief: BriefRead;
  /** The hook the item was made from, when it names one. */
  hook: BriefRead["hooks"][number] | null;
}

/** The brief id and hook index an item's provenance names, or null (pure; ./hooks.ts). */
export { briefRefOf };

/** The brief an item was made from, read for that item's own business. */
export async function briefForItem(
  profileId: string,
  provenance: unknown,
): Promise<ItemBrief | null> {
  const ref = briefRefOf(provenance);
  if (!ref) return null;
  const [row] = await db
    .select()
    .from(creativeBriefs)
    .where(and(eq(creativeBriefs.id, ref.brief_id), eq(creativeBriefs.profile_id, profileId)));
  if (!row) return null;
  const brief = briefReadOf(row);
  const hook = ref.hook_index === null ? null : (brief.hooks[ref.hook_index] ?? null);
  return { brief, hook };
}

/** P3-53's prompt input: the hook and its script, or null without one. */
export function briefInputOf(found: ItemBrief | null): BriefInput | null {
  if (!found?.hook) return null;
  const { hook, script, opening, pattern } = found.hook;
  return { hook, script, opening, pattern };
}

/** P3-54's audience input: the brief's country and its audience in words. */
export function briefAudienceOf(found: ItemBrief | null): AdAudienceInput | null {
  if (!found) return null;
  // D108: the place comes from the countries the business sells to (1.1c) or
  // the owner's pick for the ad, never from a brief: a brief written before
  // 1.1c existed holds the country the business operates in, not its buyers'.
  const words = found.brief.audience.text.trim();
  return words ? { interests: words } : null;
}
