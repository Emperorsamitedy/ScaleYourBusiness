// The offers of one business as ./offer-choice reads them: from the field
// store, only what the owner said or a connected account measured (the same
// facts lib/economics works with), never one of ScaleX's own estimates.

import { and, eq, inArray, isNull, like } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords, offers } from "../../db/schema";
import { isMeasuredSource } from "../connectors/measured";
import { type Money, money, subtract } from "../core/money";
import type { Facts } from "../core/own-words";
import { isOwnersKind, kindFor, wordsFor } from "../core/own-words";
import { isOwnersAnswer } from "../core/source-ref";
import { ownersFacts } from "../profile/choices";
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

/** Pure: what the owner's own words say of whether an offer is sold now; nothing when they picked an option. */
export function saleInWords(key: string, facts: Facts): OfferFacts["sale"] {
  if (wordsFor(key, facts) === null) return undefined;
  const kind = kindFor(key, facts);
  if (kind?.code === "planned" || kind?.code === "discontinued") return "off";
  return isOwnersKind(kind) ? undefined : "unclear";
}

/** Pure: whether the owner picked an option that says the offer isn't sold now. */
export function pickedOff(key: string, facts: Facts): boolean {
  if (wordsFor(key, facts) !== null) return false;
  const code = kindFor(key, facts)?.code;
  return code === "planned" || code === "discontinued";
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
        note: fieldRecords.note,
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
  const answers = ownersFacts(new Map(rows.map((r) => [r.key, r])));
  return {
    offers: spine.map(({ id }) => {
      const sale = saleInWords(`offers.${id}.lifecycle`, answers);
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
        ...(sale === undefined ? {} : { sale }),
        ...(pickedOff(`offers.${id}.lifecycle`, answers) ? { picked_off: true as const } : {}),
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
