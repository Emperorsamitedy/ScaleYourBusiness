// Which questions Lex can look for (TASKS-TEDI 101, 102). Pure, and the one
// reading of it: the tile, the server's check of a press, the fifth "not
// sure" and the run all ask here. Every key below is a bank field's own
// (offered.test.ts holds them to the bank).

import type { InputSpec } from "../../interviewer/harness/answers";

export type LexDoes =
  /** Looks for the answer; the tile is offered. */
  | "looks"
  /** Nothing to find, so never looked for: asked once in other words at the fifth "not sure". */
  | "rewords"
  /** Never looked for nor reworded: off the lists at the fifth "not sure". */
  | "nothing";

/** What the person wants or plans. No page, account or figure can say it for them. */
const WISHES: ReadonlySet<string> = new Set([
  "offers.strategic_id",
  "revenue.pre_launch.acquisition_plan",
  "costs.cash_buffer",
  "marketing.monthly_ad_ceiling",
  "marketing.brand.desired_feeling",
  "tooling.automate_first",
  "goals.do_not_repeat",
  "goals.expansion_plans",
  "goals.owner_boundaries",
]);

/** Consent is a fact the person states (rule 19), in the bank's exact words: never looked up, never reworded. */
const CONSENT: ReadonlySet<string> = new Set(["customers.marketing_consent_status"]);

interface Asked {
  writes_to: string;
  /** The question's InputSpec, as the bank holds it. */
  input: unknown;
}

export function lexDoes(q: Asked): LexDoes {
  if ((q.input as InputSpec).type === "file" || CONSENT.has(q.writes_to)) return "nothing";
  return WISHES.has(q.writes_to) ? "rewords" : "looks";
}

/** Pure: whether "Lex, check it yourself" is offered, and taken. A list with its own "Not sure" counts. */
export const canLookUp = (q: Asked): boolean =>
  (q.input as InputSpec).allow_unknown !== false && lexDoes(q) === "looks";
