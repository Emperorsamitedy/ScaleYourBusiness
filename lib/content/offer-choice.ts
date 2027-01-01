// Which of a business's offers its posts, videos and emails are about
// (TASKS-MARKETING M-4). One rule for the calendar, the shot list and the
// video brief, so they never push different products: the one that earns the
// most, what is left of a sale times how many sell; the owner's own best
// seller when that can't be told apart; then the first on the fact sheet. While
// an approved marketing plan runs, the offer it chose comes before all of these (M-2).
//
// Pure: arithmetic over the owner's facts. An offer with no cost or no volume
// is unknown, never zero, so a named best seller that can't be compared is not
// passed over for one that can.

import { type Money, multiply } from "../core/money";

/** The owner's best seller: a pointer to one of the offers. */
export const BEST_SELLER_KEY = "offers.best_seller_id";

/** The offer id the best-seller fact points at, or null. */
export function offerIdOf(value: unknown): string | null {
  const v =
    typeof value === "string"
      ? value
      : typeof (value as { code?: unknown } | null)?.code === "string"
        ? (value as { code: string }).code
        : null;
  return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

export interface OfferFacts {
  offer_id: string;
  name: string | null;
  /** Price less cost to deliver; null while either is unknown. */
  contribution: Money | null;
  /** How many sell in a month; null when nobody said and nothing measured it. */
  volume: number | null;
  /**
   * From the owner's own words for whether they sell it now: not on sale, or
   * not clear. Absent when they said it with an option, or not at all.
   */
  sale?: "off" | "unclear";
  /** They picked "planned" or "no longer sold" from the list. */
  picked_off?: true;
}

/** Why it was chosen: the plan they approved, what it earns, their word, or being the first listed. */
export type OfferReason = "plan" | "earns_most" | "best_seller" | "first";

export interface OfferChoice {
  offer: OfferFacts;
  by: OfferReason;
  /** What it leaves in a month; only when that is why it was chosen. */
  earns: Money | null;
}

/** Pure: what an offer leaves in a month, or null while a part of it is unknown. */
export function monthlyEarnings(o: OfferFacts): Money | null {
  if (o.contribution === null || o.volume === null || o.volume <= 0) return null;
  return multiply(o.contribution, o.volume);
}

/** Pure: the offer to put forward; null when the business has none. `offers` is in fact-sheet order. */
export function chooseOffer(
  all: readonly OfferFacts[],
  bestSellerId: string | null,
): OfferChoice | null {
  // Their own words hold one back behind what is plainly on sale; with nothing else, it still is one.
  // One they picked as planned or no longer sold holds none back: it isn't on sale itself.
  const plain = all.filter((o) => o.sale === undefined);
  const unclear = all.filter((o) => o.sale === "unclear");
  const offers = plain.some((o) => !o.picked_off) ? plain : unclear.length > 0 ? unclear : all;
  const best = offers.find((o) => o.offer_id === bestSellerId) ?? null;
  const named = (offer: OfferFacts): OfferChoice => ({ offer, by: "best_seller", earns: null });
  // A loss isn't something to sell more of, so it is never "earns the most".
  const known = offers.flatMap((offer) => {
    const earns = monthlyEarnings(offer);
    return earns && earns.amount_minor > 0 ? [{ offer, earns }] : [];
  });
  // Amounts in two currencies can't be ranked (rule 1).
  const comparable = new Set(known.map((k) => k.earns.currency)).size === 1;
  if (comparable && !(best && monthlyEarnings(best) === null)) {
    const most = Math.max(...known.map((k) => k.earns.amount_minor));
    const top = known.filter((k) => k.earns.amount_minor === most);
    const pick = top.find((k) => k.offer.offer_id === best?.offer_id) ?? top[0]!;
    return { offer: pick.offer, by: "earns_most", earns: pick.earns };
  }
  if (best) return named(best);
  const first =
    offers.find((o) => o.contribution === null || o.contribution.amount_minor > 0) ?? offers[0];
  return first ? { offer: first, by: "first", earns: null } : null;
}

/** Pure: the fact keys a choice rests on, its reason's own last. */
export function offerEvidence(c: OfferChoice): string[] {
  const key = (attr: string) => `offers.${c.offer.offer_id}.${attr}`;
  if (c.by === "earns_most") {
    return [key("name"), key("price"), key("cost_to_deliver"), key("volume_period")];
  }
  return c.by === "best_seller" ? [key("name"), BEST_SELLER_KEY] : [key("name")];
}

/** Pure: the choice as a proposal states it, in English (stored; rule 4 of TASKS-LANGUAGES). */
export function offerWhy(c: OfferChoice, name: string): string {
  if (c.by === "earns_most") {
    return `${name} earns the most each month: what is left of a sale after its cost, times how many you sell`;
  }
  if (c.by === "plan") return `${name} is what the marketing plan you approved puts forward`;
  return c.by === "best_seller"
    ? `${name} is the best seller you named`
    : `${name} is the first offer on your fact sheet: prices, costs and how many you sell would show which one earns the most`;
}
