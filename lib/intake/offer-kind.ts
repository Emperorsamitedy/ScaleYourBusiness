// The kind a product row is filed under when the row itself names none. It
// follows what the owner sells: the options they picked, then what their own
// words are nearest to (data-model §3.4), then a trade that sells one thing by
// its nature. Words that none of these place leave the kind to be asked: the
// row says so, and it is given on the fact sheet or in the row. Pure.

import { enumCode } from "../core/enum-value";
import type { Field } from "../core/field";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import type { ISODateTime } from "../core/iso";
import { isoDateTime } from "../core/iso";
import type { Facts } from "../core/own-words";
import { answerWithWords, kindFor, kindsFor } from "../core/own-words";
import { GAP_CONFIDENCE } from "./basis";

export type OfferKind = "physical" | "service" | "digital" | "subscription" | "marketplace_access";

export const SELLS_KEY = "identity.sells";
const TYPE_KEY = "identity.business_type";
/** The answers a kind is read from. */
export const KIND_FACTS: readonly string[] = [SELLS_KEY, TYPE_KEY];

const BY_SELLS: Readonly<Record<string, OfferKind>> = {
  physical_products: "physical",
  services: "service",
  software: "digital",
  digital_products: "digital",
  subscriptions: "subscription",
  marketplace_access: "marketplace_access",
};

/** The trades that say what is sold; one that sells both (a garage, a bar) isn't here. */
const BY_TRADE: Readonly<Record<string, OfferKind>> = {
  retail_shop: "physical",
  ecommerce_store: "physical",
  manufacturing: "physical",
  wholesale: "physical",
  food_production: "physical",
  agriculture: "physical",
  salon_beauty: "service",
  barber: "service",
  gym_fitness: "service",
  wellness_spa: "service",
  clinic_health: "service",
  construction: "service",
  trades_services: "service",
  cleaning_services: "service",
  professional_services: "service",
  consulting: "service",
  agency_marketing: "service",
  it_services: "service",
  software_saas: "digital",
  education_training: "service",
  childcare: "service",
  real_estate: "service",
  logistics: "service",
  transport: "service",
  events: "service",
  photography_creative: "service",
  tourism_accommodation: "service",
};

/** What the row's own column holds until the kind is asked: it takes no blank. */
export const UNPLACED_KIND: OfferKind = "physical";

/**
 * Every kind sold, in the order it was given; goods when what they sell was
 * never answered. Empty when it was, and nothing says which kind it is.
 */
export function offerKinds(facts: Facts): OfferKind[] {
  const kinds = kindsFor(SELLS_KEY, facts).flatMap((k) => BY_SELLS[k.code] ?? []);
  if (kinds.length > 0) return kinds;
  const said = answerWithWords(SELLS_KEY, facts);
  const answered = (Array.isArray(said) ? (said as unknown[]) : [said]).some(
    (v) => enumCode(v) !== null,
  );
  if (!answered) return ["physical"];
  const trade = BY_TRADE[kindFor(TYPE_KEY, facts)?.code ?? ""];
  return trade === undefined ? [] : [trade];
}

/** Goods wherever goods are sold; else the first kind sold; null when it has to be asked. */
export function offerKindFrom(facts: Facts): OfferKind | null {
  const kinds = offerKinds(facts);
  return kinds.includes("physical") ? "physical" : (kinds[0] ?? null);
}

/** The row's own record that its kind isn't known yet: a gap nobody was asked about (rule 5). */
export const kindNotAsked = (
  offerId: string,
  at: ISODateTime = isoDateTime(new Date().toISOString()),
): Field<unknown> =>
  createField<unknown>({
    id: fieldId(`offers.${offerId}.kind`),
    value: null,
    status: "unasked",
    confidence: GAP_CONFIDENCE,
    source: { kind: "system_default" },
    observed_at: at,
    recorded_at: at,
    note: "their own words for what they sell don't say which kind it is",
  });
