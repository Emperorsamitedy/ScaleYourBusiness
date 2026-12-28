// What is worth connecting first (TASKS-TEDI 116 to 119, the screen's one
// order): what the business said it already uses, then what a business of its
// kind learns the most from. A table, no model. The connections screen lists
// what isn't connected yet in this order, with its first few on top.

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords } from "../../db/schema";
import { TYPE_KEY } from "../benchmarks/load";
import { enumCode } from "../core/enum-value";
import type { NamedPlatform } from "./named-tools";
import { connectReminders } from "./named-tools";

/** The platforms of the list: those a business can name, and Google's reviews. */
export type ListedPlatform = NamedPlatform | "google_business_reviews";

type Kind = "shop" | "local" | "trade" | "service" | "other";

/** Each kind's first few; the rest follow in the order of `REST`. */
export const FIRST: Readonly<Record<Kind, readonly ListedPlatform[]>> = {
  // Sells by parcel: what sells, what comes in, where buyers come from.
  shop: ["shopify", "stripe", "instagram", "meta_ads", "ga4", "facebook"],
  // People walk in or book: they choose by reviews and by what they see.
  local: ["google_business_reviews", "instagram", "facebook", "stripe", "meta_ads"],
  // Called out to a job: reviews and searches bring the calls.
  trade: ["google_business_reviews", "google_ads", "facebook", "stripe", "search_console"],
  // Sells time or software: what comes in, and who finds the website.
  service: ["stripe", "ga4", "search_console", "google_ads", "instagram"],
  other: ["stripe", "google_business_reviews", "instagram", "facebook"],
};

const REST: readonly ListedPlatform[] = [
  "stripe",
  "google_business_reviews",
  "instagram",
  "facebook",
  "ga4",
  "search_console",
  "meta_ads",
  "google_ads",
  "shopify",
  "woocommerce",
  "tiktok_ads",
  "tiktok",
  "square",
];

/** The bank's business types (vocabulary business_type); first.test.ts holds this to it. */
export const KIND_OF: Readonly<Record<string, Kind>> = {
  ecommerce_store: "shop",
  wholesale: "shop",
  retail_shop: "local",
  restaurant: "local",
  cafe: "local",
  bar: "local",
  food_production: "local",
  salon_beauty: "local",
  barber: "local",
  gym_fitness: "local",
  wellness_spa: "local",
  clinic_health: "local",
  events: "local",
  tourism_accommodation: "local",
  automotive: "trade",
  construction: "trade",
  trades_services: "trade",
  cleaning_services: "trade",
  childcare: "trade",
  real_estate: "trade",
  logistics: "trade",
  transport: "trade",
  professional_services: "service",
  consulting: "service",
  agency_marketing: "service",
  it_services: "service",
  software_saas: "service",
  education_training: "service",
  photography_creative: "service",
  manufacturing: "other",
  agriculture: "other",
  nonprofit: "other",
  other: "other",
};

/** Pure: every platform once, best first. */
export function connectOrder(
  /** The business's type, null while it isn't known. */
  type: string | null,
  /** What it said it uses and hasn't connected. */
  named: readonly NamedPlatform[],
): ListedPlatform[] {
  const kind = type !== null && Object.hasOwn(KIND_OF, type) ? KIND_OF[type] : undefined;
  const base = [...new Set([...FIRST[kind ?? "other"], ...REST])];
  const said = new Set<ListedPlatform>(named);
  return [...base.filter((p) => said.has(p)), ...base.filter((p) => !said.has(p))];
}

/** The order for one business; the general one when nothing about it could be read. */
export async function connectFirst(
  accountId: string,
  profileId: string | null,
): Promise<ListedPlatform[]> {
  if (profileId === null) return connectOrder(null, []);
  try {
    const [types, named] = await Promise.all([
      db
        .select({ value: fieldRecords.value })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, profileId),
            eq(fieldRecords.field_key, TYPE_KEY),
            isNull(fieldRecords.superseded_at),
            inArray(fieldRecords.status, ["answered", "inferred"]),
          ),
        )
        .limit(1),
      connectReminders(accountId, profileId),
    ]);
    return connectOrder(
      enumCode(types[0]?.value),
      named.map((n) => n.platform),
    );
  } catch (error) {
    // The list is still whole without it.
    console.error(
      JSON.stringify({
        event: "connect_order_failed",
        account_id: accountId,
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    return connectOrder(null, []);
  }
}
