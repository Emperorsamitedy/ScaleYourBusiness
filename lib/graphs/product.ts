// What one product keeps from a sale, as the profit map, the best price and
// "what moves your profit" read it. The costs are the unit-economics engine's
// own (lib/economics/unit-economics.ts): the cost to make and deliver, the
// costs that come with each sale, the share a payment provider takes, and the
// monthly bills. Pure: it takes an economics result and adds nothing to it.

import { scaleMinor } from "../core/money";
import type { EconomicsResult, OfferEconomics, PerSaleCosts } from "../economics/unit-economics";

export interface Product {
  offer_id: string;
  name: string;
  price_minor: number;
  /** Sales a month. */
  units: number;
  /** Making and delivering one; null when nobody has said. */
  cost_minor: number | null;
  /** price × units, whole minor units. */
  takings_minor: number;
}

/** The costs of a sale that are not the product: an amount each, and a share of the price (0..1). */
export interface SaleCosts {
  each_minor: number;
  fee: number;
}

/** The products that sell, in the business's own currency, largest takings first; and whether any was left out. */
export function sellingOf(e: EconomicsResult): { products: Product[]; left_out: boolean } {
  const sells = (o: OfferEconomics) =>
    o.price.currency === e.currency && o.price.amount_minor > 0 && (o.volume ?? 0) > 0;
  const products = e.offers
    .filter(sells)
    .map((o) => ({
      offer_id: o.offer_id,
      name: o.name,
      price_minor: o.price.amount_minor,
      units: o.volume!,
      cost_minor:
        o.cost_to_deliver && o.cost_to_deliver.currency === e.currency
          ? o.cost_to_deliver.amount_minor
          : null,
      takings_minor: scaleMinor(o.price.amount_minor, o.volume!),
    }))
    .sort((a, b) => b.takings_minor - a.takings_minor || (a.offer_id < b.offer_id ? -1 : 1));
  return {
    products,
    left_out: e.offers.some(
      (o) => o.volume === null || (o.volume > 0 && o.price.currency !== e.currency),
    ),
  };
}

/** A product's name for one line of a phone; the table and the screen reader keep it whole. */
export const shortName = (name: string, most = 30): string => {
  const all = [...name];
  return all.length <= most
    ? name
    : `${all
        .slice(0, most - 1)
        .join("")
        .trimEnd()}…`;
};

/** `atZero` is what the engine charges a sale at a price of nothing: the amounts, without the share. */
export function saleCostsOf(costs: PerSaleCosts | null, atZero: number): SaleCosts {
  return costs === null
    ? { each_minor: 0, fee: 0 }
    : { each_minor: atZero, fee: Math.min(0.99, Math.max(0, costs.share_of_sale_pct / 100)) };
}

/**
 * Whether the engine could count every cost: a bill without an amount, or a
 * cost of a sale in another currency, makes any profit worked out here too high.
 */
export const costsKnown = (e: EconomicsResult): boolean =>
  e.fixed_costs_monthly !== null &&
  !e.refusals.some((r) => r.what === "break-even" && r.missing.some((k) => k.startsWith("costs.")));

/** What a sale at this price leaves before the monthly bills. */
export const keepAt = (price: number, fee: number, unit: number): number =>
  price * (1 - fee) - unit;

/** One step of a price, as a shop would take it: 1 of the currency, or a round amount near 3% where 1 is too fine or too coarse. */
export function priceStep(price_minor: number, exponent: number): number {
  const one = 10 ** exponent;
  if (price_minor >= 20 * one && price_minor <= 200 * one) return one;
  const near = price_minor * 0.03; // not money: only picks a round step
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, near)));
  return Math.max(1, near >= 5 * mag ? 5 * mag : mag);
}
