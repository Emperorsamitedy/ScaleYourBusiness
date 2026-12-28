// One business's platforms and where each stands (lib/connectors/wanted.ts),
// read from its answers, its connections and what this server can offer. Reads
// only, but for the one thing the owner says here: "I don't need this one".

import { and, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { db } from "../../db";
import { accountModules, channels, connections, fieldRecords } from "../../db/schema";
import { googleAdsEnv, googleBusinessEnv, tiktokAdsEnv, tiktokPostingEnv } from "../env";
import { oneButtonOffer } from "./oauth/config";
import type { WantedId, WantedPlatform } from "./wanted";
import { connectedRows, isWantedId, wantedPlatforms } from "./wanted";
import { WANTED_FIELDS, stillUsed, wantedIn } from "./wanted-names";

/**
 * "I don't need this one" is a switch turned off in account_modules, where every
 * other per-business switch lives; a missing row, or one turned on again, is "needed".
 */
export const NEEDED_SWITCH = "connect_needed:";

/** The rows of /connections that can be connected here today, as that screen offers them. */
export function openPlatforms(): ReadonlySet<WantedId> {
  const open = new Set<WantedId>([
    "instagram",
    "facebook",
    "shopify",
    "woocommerce",
    "stripe",
    "meta_ads",
    "ga4",
    "search_console",
  ]);
  // Square's own key can change things, so only its sign-in is taken (rule 9).
  if (oneButtonOffer("square") !== null) open.add("square");
  if (tiktokPostingEnv() !== null) open.add("tiktok");
  if (tiktokAdsEnv() !== null) open.add("tiktok_ads");
  if (googleAdsEnv() !== null) open.add("google_ads");
  if (googleBusinessEnv() !== null) open.add("google_business_reviews");
  return open;
}

/** Whether the Facebook Page that is connected has its Instagram account with it. */
async function pageHasInstagram(accountId: string): Promise<boolean> {
  const { metaAssets } = await import("../content/publish");
  const assets = await metaAssets(accountId).catch(() => null);
  return assets !== null && assets.ig_user_id !== null;
}

/** The platforms this business named, each once, and where each stands. */
export async function readWanted(accountId: string, profileId: string): Promise<WantedPlatform[]> {
  const [answers, spine, held, off] = await Promise.all([
    db
      .select({ field: fieldRecords.field_key, value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          isNull(fieldRecords.superseded_at),
          // What the person said or said yes to, never what was read on a page or worked out.
          or(
            and(
              eq(fieldRecords.status, "answered"),
              sql`${fieldRecords.source} ->> 'kind' in ('owner_input', 'conversation')`,
            ),
            sql`${fieldRecords.source} ->> 'confirmed' = 'true'`,
          ),
          or(
            inArray(fieldRecords.field_key, [...WANTED_FIELDS]),
            like(fieldRecords.field_key, "channels.%.platform"),
          ),
        ),
      ),
    db.select({ id: channels.id }).from(channels).where(eq(channels.profile_id, profileId)),
    db
      .select({ provider: connections.provider, purpose: connections.purpose })
      .from(connections)
      .where(and(eq(connections.account_id, accountId), eq(connections.status, "connected"))),
    notNeeded(accountId),
  ]);
  // A channel taken off the list keeps its history; it is no longer in use.
  const live = new Set(spine.map((c) => `channels.${c.id}.platform`));
  const input = {
    named: stillUsed(answers)
      .filter((a) => !a.field.startsWith("channels.") || live.has(a.field))
      .flatMap((a) => wantedIn(a.field, a.value)),
    connected: connectedRows(held),
    open: openPlatforms(),
    notNeeded: off,
  };
  const list = wantedPlatforms(input);
  if (
    input.connected.has("facebook") &&
    list.some((p) => p.id === "instagram" && p.state !== "connected") &&
    (await pageHasInstagram(accountId))
  ) {
    return wantedPlatforms({ ...input, connected: input.connected.add("instagram") });
  }
  return list;
}

/** Those the owner said they don't need. */
export async function notNeeded(accountId: string): Promise<ReadonlySet<WantedId>> {
  const rows = await db
    .select({ module: accountModules.module })
    .from(accountModules)
    .where(
      and(
        eq(accountModules.account_id, accountId),
        eq(accountModules.enabled, false),
        like(accountModules.module, `${NEEDED_SWITCH}%`),
      ),
    );
  return new Set(rows.map((r) => r.module.slice(NEEDED_SWITCH.length)).filter(isWantedId));
}

/** "I don't need this one", and taking it back. Nothing is disconnected by it. */
export async function setNeeded(accountId: string, id: WantedId, needed: boolean): Promise<void> {
  await db
    .insert(accountModules)
    .values({ account_id: accountId, module: `${NEEDED_SWITCH}${id}`, enabled: needed })
    .onConflictDoUpdate({
      target: [accountModules.account_id, accountModules.module],
      set: { enabled: needed, updated_at: new Date().toISOString() },
    });
}
