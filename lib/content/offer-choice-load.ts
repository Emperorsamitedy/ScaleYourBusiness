// The offers of one business as ./offer-choice reads them: from the field
// store, only what the owner said or a connected account measured (the same
// facts lib/economics works with), never one of ScaleX's own estimates.

import { and, eq, inArray, isNull, like } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords, offers } from "../../db/schema";
import { isMeasuredSource } from "../connectors/measured";
import { type Money, money, subtract } from "../core/money";
import { isOwnersAnswer } from "../core/source-ref";
import { approvedPlan } from "../marketing/running";
import {
  BEST_SELLER_KEY,
  type OfferChoice,
  type OfferFacts,
  chooseOffer,
  offerIdOf,
} from "./offer-choice";

function moneyIn(v: unknown): Money | null {
  const m = v as { amount_minor?: unknown; currency?: unknown } | null;
  if (m === null || typeof m !== "object") return null;
  return typeof m.amount_minor === "number" && typeof m.currency === "string"
    ? money(m.amount_minor, m.currency)
    : null;
}

/** The business's offers, oldest first, and the one it calls its best seller. */
export async function loadOffers(
  profileId: string,
): Promise<{ offers: OfferFacts[]; best_seller_id: string | null }> {
  const [spine, rows] = await Promise.all([
    db
      .select({ id: offers.id })
      .from(offers)
      .where(eq(offers.profile_id, profileId))
      .orderBy(offers.created_at, offers.id),
    db
      .select({
        key: fieldRecords.field_key,
        value: fieldRecords.value,
        status: fieldRecords.status,
        source: fieldRecords.source,
      })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          isNull(fieldRecords.superseded_at),
          inArray(fieldRecords.status, ["answered", "inferred"]),
          like(fieldRecords.field_key, "offers.%"),
        ),
      ),
  ]);
  const facts = new Map(
    rows
      .filter((r) => isOwnersAnswer(r) || (r.status === "inferred" && isMeasuredSource(r.source)))
      .map((r) => [r.key, r.value]),
  );
  return {
    offers: spine.map(({ id }) => {
      const at = (attr: string) => facts.get(`offers.${id}.${attr}`);
      const price = moneyIn(at("price"));
      const cost = moneyIn(at("cost_to_deliver"));
      const name = at("name");
      const volume = at("volume_period");
      return {
        offer_id: id,
        name: typeof name === "string" && name.trim() !== "" ? name.trim() : null,
        contribution:
          price && cost && price.amount_minor > 0 && price.currency === cost.currency
            ? subtract(price, cost)
            : null,
        volume: typeof volume === "number" && Number.isFinite(volume) ? volume : null,
      };
    }),
    best_seller_id: offerIdOf(facts.get(BEST_SELLER_KEY)),
  };
}

/** The offer to put forward for this business, or null when it has none. */
export async function loadOfferChoice(
  profileId: string,
  now: Date = new Date(),
): Promise<OfferChoice | null> {
  const [loaded, plan] = await Promise.all([loadOffers(profileId), approvedPlan(profileId, now)]);
  const planned = loaded.offers.find((o) => o.offer_id === plan?.body.offer?.value.offer_id);
  if (planned) return { offer: planned, by: "plan", earns: null };
  return chooseOffer(loaded.offers, loaded.best_seller_id);
}
