// The intake's live reading — one derived figure that moves as answers land
// (owner design intake-v2, right column).
//
// The figure is lib/economics' own arithmetic (rule 6: it carries its
// formula and inputs), run on the CURRENT records rather than a snapshot.
// The intake state is re-read after every answer; taking a snapshot per
// read would write a frozen copy of the profile each time for a view
// nobody needs to reproduce (the same reasoning as record-view.ts). So the
// view is assembled in memory from the rows the service already loaded,
// and nothing is written.
//
// Pure: rows in, view and reading out.

import { num } from "../../components/sheet/num";
import type { EconomicsResult } from "../economics/unit-economics";
import type { EconWords } from "../economics/words";
import { ENGLISH_ECON, econText } from "../economics/words";
import type { Field } from "../core/field";
import type { FieldRecordRow } from "../profile/field-codec";
import { rowToField } from "../profile/field-codec";
import type { SnapshotEntity, SnapshotView } from "../profile/snapshot";
import type { LiveReading } from "./types";

/**
 * A SnapshotView over the current records, for computeEconomics. It is
 * NOT a snapshot: nothing is stored, so its summary names no snapshot
 * (id "current-records", empty hash). Only `facts` and `entities` are read
 * by the economics engine. A row that fails the Field codec is left out
 * rather than allowed in without its invariants.
 */
export function currentRecordsView(
  profileId: string,
  rows: readonly FieldRecordRow[],
  entities: readonly SnapshotEntity[],
  at: string,
): SnapshotView {
  const facts = new Map<string, Field<unknown>>();
  for (const row of rows) {
    try {
      facts.set(row.field_key, rowToField<unknown>(row));
    } catch {
      // A corrupt row cannot re-enter the system wearing a Field's type.
    }
  }
  return {
    summary: {
      id: "current-records",
      profile_id: profileId,
      taken_at: at,
      content_hash: "",
      fact_count: facts.size,
      entity_count: entities.length,
      reason: "current-records",
    },
    facts,
    entities: [...entities],
  };
}

type Kept = Pick<LiveReading, "currency" | "basis" | "formula" | "inputs"> & { value_pct: number };

const oneDecimal = (n: number): number => Math.round(n * 10) / 10;

/**
 * What is left of the money taken in, once the direct costs are paid
 * (TASKS-TEDI 53): Σ((price − cost) × units) ÷ Σ(price × units), over the
 * offers in one currency (rule 1). The report's blended margin weighs each
 * offer by units alone, which is not the share of the takings: ten sales at
 * €1,000 keeping 10% and ten at €10 keeping 90% leave about €11 of every
 * €100, not €50.
 *
 * It is claimed only when nothing the business sells is missing from it. An
 * offer with no price, no cost or no monthly sales could move it either
 * way, so the figure is then the plain average of the known margins, and
 * says so. One offer alone keeps the same share however many are sold.
 * Null when no offer has both a price and a cost.
 */
function keptOf(economics: EconomicsResult, sold: number, words: EconWords): Kept | null {
  const costed = economics.offers.filter((o) => o.margin_pct !== null);
  const home = costed.find((o) => o.price.currency === economics.currency) ?? costed[0];
  if (home === undefined) return null;
  const { currency } = home.price;

  const only = economics.offers.length === 1 && sold <= 1 ? home.margin_pct : null;
  if (only !== null) {
    return {
      currency,
      basis: "takings",
      value_pct: only.value,
      formula: econText(only.formula, "formula", words),
      inputs: new Set(only.derived_from).size,
    };
  }

  const offers = economics.offers.filter((o) => o.price.currency === currency);
  let taken = 0;
  let kept = 0;
  // An offer with no price at all is not among the economics' offers.
  let whole = sold <= economics.offers.length;
  for (const o of offers) {
    if (o.volume === 0) continue;
    if (o.volume === null || o.cost_to_deliver?.currency !== currency) {
      whole = false;
      break;
    }
    taken += o.price.amount_minor * o.volume;
    kept += (o.price.amount_minor - o.cost_to_deliver.amount_minor) * o.volume;
  }
  if (whole && taken > 0) {
    return {
      currency,
      basis: "takings",
      value_pct: oneDecimal((kept / taken) * 100),
      formula: words.tr("live.takings", { hundred: num(100, 0, words.locale) }),
      // A price, a cost and its monthly sales each.
      inputs: offers.filter((o) => o.volume !== 0).length * 3,
    };
  }

  const known = costed.filter((o) => o.price.currency === currency);
  return {
    currency,
    basis: "average",
    value_pct: oneDecimal(known.reduce((n, o) => n + o.margin_pct!.value, 0) / known.length),
    formula: words.tr("live.average"),
    inputs: new Set(known.flatMap((o) => o.margin_pct!.derived_from)).size,
  };
}

/**
 * What the figure still needs, the first thing missing: something to sell,
 * a price on one, what one costs, or the two in one currency. Something
 * given away has no share to keep, so a free offer alone still needs a price.
 */
function missingFor(economics: EconomicsResult, sold: number): LiveReading["missing"] {
  if (sold === 0) return "offers";
  const priced = economics.offers.filter((o) => o.price.amount_minor > 0);
  if (priced.some((o) => o.cost_to_deliver && o.cost_to_deliver.currency !== o.price.currency)) {
    return "currency";
  }
  return priced.some((o) => o.cost_to_deliver === null) ? "cost" : "price";
}

/**
 * The figure the card shows: what is left of the takings after the direct
 * costs, or the average across the offers while that can't be known
 * (keptOf). A percentage has the fixed 0–100 scale a dial needs; money
 * figures have no natural scale to put a needle on. When there is none, the
 * reading has no value and names what is still missing (TASKS-TEDI 53).
 *
 * L-4a: the label and the formula in the reader's language ("econWords"),
 * English by default.
 */
export function liveReadingOf(
  economics: EconomicsResult,
  /** How many things the business sells, priced or not. */
  sold: number,
  words: EconWords = ENGLISH_ECON,
): LiveReading {
  const label = words.tr("live.label");
  const kept = keptOf(economics, sold, words);
  if (kept === null) {
    return {
      label,
      currency: economics.currency,
      value_pct: null,
      basis: null,
      formula: "",
      inputs: 0,
      stated_pct: null,
      missing: missingFor(economics, sold),
    };
  }
  return {
    label,
    missing: null,
    ...kept,
    stated_pct: economics.stated_vs_computed_margin?.stated_pct ?? null,
  };
}
