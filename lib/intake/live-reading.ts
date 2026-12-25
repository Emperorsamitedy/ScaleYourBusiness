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

/**
 * What the figure still needs, the first thing missing: something to sell,
 * a price on one, what one costs, or the two in one currency.
 */
function missingFor(economics: EconomicsResult, sold: number): LiveReading["missing"] {
  if (sold === 0) return "offers";
  if (economics.offers.length === 0) return "price";
  return economics.offers.some((o) => o.cost_to_deliver !== null) ? "currency" : "cost";
}

/**
 * The figure the card shows: the blended margin, when the economics engine
 * could compute one. It is the one percentage the engine produces on a
 * fixed 0–100 scale, which is what a dial needs; money figures have no
 * natural scale to put a needle on. When the engine refused, the reading
 * has no value and names what is still missing (TASKS-TEDI 53).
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
  const blended = economics.blended_margin_pct;
  const label = words.tr("live.label");
  const { currency } = economics;
  if (blended === null || !Number.isFinite(blended.value)) {
    const missing = missingFor(economics, sold);
    return { label, currency, value_pct: null, formula: "", inputs: 0, stated_pct: null, missing };
  }
  return {
    label,
    currency,
    missing: null,
    value_pct: blended.value,
    formula: econText(blended.formula, "formula", words),
    inputs: new Set(blended.derived_from).size,
    stated_pct: economics.stated_vs_computed_margin?.stated_pct ?? null,
  };
}
