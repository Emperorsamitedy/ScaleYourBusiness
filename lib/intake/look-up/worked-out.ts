// What follows from facts already on record, by arithmetic (TASKS-TEDI 101).
// Pure. The table says which rules can answer which field, as the connector
// table does for measurements (lib/interviewer/budget CONNECTOR_ANSWERS): a
// question whose field is not in it is simply not worked out.
//
// A rule answers only when nothing sold is missing from it and one product
// is clearly ahead: "the best seller" of the three that happen to have
// figures is a guess, and a tie is no answer.

import type { LookUpFigure } from "../../../db/schema";
import type { OfferEconomics } from "../../economics/unit-economics";
import type { WorkedOutMargin } from "../leftover/findings";
import { GROSS_MARGIN_KEY } from "../leftover/findings";
import {
  SIZE_BAND_KEY,
  SIZE_BAND_METHOD,
  TEAM_SIZE_KEY,
  bandForTeamSize,
} from "../../profile/size-band";

export const RULES = ["most_sold", "best_margin", "kept", "team"] as const;
export type Rule = (typeof RULES)[number];

/** The rules that compare the products with each other. */
type Compared = Exclude<Rule, "kept" | "team">;

/** The rules that can answer a field, the best first. */
const ANSWERS: Readonly<Record<string, readonly Rule[]>> = {
  "offers.best_seller_id": ["most_sold"],
  "offers.most_profitable_id": ["best_margin"],
  [GROSS_MARGIN_KEY]: ["kept"],
  [SIZE_BAND_KEY]: ["team"],
};

/** How each follows, in words, for the record (rule 6). */
const METHOD: Readonly<Record<Compared, string>> = {
  most_sold: "the product or service with the most monthly sales",
  best_margin: "(price - cost) / price is the highest",
};

export interface OnRecord {
  /** Everything sold that has a price (lib/economics). */
  offers: readonly OfferEconomics[];
  /** How many things are sold in all. */
  sold: number;
  /** What is kept of each sale, when it can be worked out for everything sold. */
  margin: WorkedOutMargin | null;
  /** How many people work there. */
  team: number | null;
}

export interface WorkedOut {
  rule: Rule;
  wire: unknown;
  keys: string[];
  method: string;
  figures: LookUpFigure[];
}

interface Scored {
  id: string;
  score: number;
  keys: string[];
  figure: LookUpFigure;
}

const volumeKey = (o: OfferEconomics) => `offers.${o.offer_id}.volume_period`;

/** One product scored under a rule; null when it lacks what the rule needs. */
function scored(rule: Compared, o: OfferEconomics): Scored | null {
  const at = { id: o.offer_id };
  if (rule === "most_sold") {
    if (o.volume === null) return null;
    return {
      ...at,
      score: o.volume,
      keys: [volumeKey(o)],
      figure: { name: o.name, value: { units: o.volume } },
    };
  }
  if (o.margin_pct === null) return null;
  return {
    ...at,
    score: o.margin_pct.value,
    keys: o.margin_pct.derived_from,
    figure: { name: o.name, value: { percent: o.margin_pct.value } },
  };
}

/** Pure: the answer the facts give for this field, or null. */
export function workedOut(field: string, on: OnRecord): WorkedOut | null {
  for (const rule of ANSWERS[field] ?? []) {
    if (rule === "kept") {
      if (on.margin === null) continue;
      const { value_pct, keys, formula } = on.margin;
      return { rule, wire: value_pct, keys: [...keys], method: formula, figures: [] };
    }
    if (rule === "team") {
      const band = on.team === null ? null : bandForTeamSize(on.team);
      if (band === null) continue;
      return { rule, wire: band, keys: [TEAM_SIZE_KEY], method: SIZE_BAND_METHOD, figures: [] };
    }
    // Something sold without a price is not among the economics' offers.
    if (on.offers.length === 0 || on.offers.length !== on.sold) continue;
    const list = on.offers.map((o) => scored(rule, o));
    if (!list.every((s): s is Scored => s !== null)) continue;
    const [first, second] = [...list].sort((a, b) => b.score - a.score);
    if (!first || first.score <= 0 || second?.score === first.score) continue;
    return {
      rule,
      wire: first.id,
      keys: [...new Set(list.flatMap((s) => s.keys))],
      method: METHOD[rule],
      figures: [...list].sort((a, b) => b.score - a.score).map((s) => s.figure),
    };
  }
  return null;
}
