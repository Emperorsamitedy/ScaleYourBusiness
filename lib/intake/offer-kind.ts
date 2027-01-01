// The kind a product row is filed under when the row itself names none. The
// economics reads it, so it follows what the owner sells: the options they
// picked, then what their own words are nearest to (data-model §3.4). The row
// shows it, and it is changed there. Pure.

import type { Facts } from "../core/own-words";
import { kindsFor } from "../core/own-words";

export type OfferKind = "physical" | "service" | "digital" | "subscription" | "marketplace_access";

export const SELLS_KEY = "identity.sells";

const BY_SELLS: Readonly<Record<string, OfferKind>> = {
  physical_products: "physical",
  services: "service",
  software: "digital",
  digital_products: "digital",
  subscriptions: "subscription",
  marketplace_access: "marketplace_access",
};

/** Every kind sold, in the order it was given; goods when nothing says. Never empty. */
export function offerKinds(facts: Facts): OfferKind[] {
  const kinds = kindsFor(SELLS_KEY, facts).flatMap((k) => BY_SELLS[k.code] ?? []);
  return kinds.length > 0 ? kinds : ["physical"];
}

/** Goods wherever goods are sold; else the first kind sold; goods when nothing says. */
export function offerKindFrom(facts: Facts): OfferKind {
  const kinds = offerKinds(facts);
  return kinds.includes("physical") ? "physical" : kinds[0]!;
}
