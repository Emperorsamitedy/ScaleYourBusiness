// What else waits on the owner, beside the decisions (TASKS-TEDI 88): the
// questions still open and what is already known. Pure picks from the fact
// sheet's own read (/api/profile), so the two pages can never disagree.

import type { FactSheet, FsWords, GapRow } from "../profile/model";
import { displaySections, isLongValue, valueView, whereView } from "../profile/model";

/** Questions named here; the rest are one press away on the fact sheet. */
export const FIRST_QUESTIONS = 3;

/** Every open question, on the fact sheet's own list. */
export const ALL_OPEN = "/profile?focus=fs-open-h";

/** The facts that say what the business is, in the order they are shown. */
const KEY_FACTS = [
  "identity.business_type",
  "identity.sells",
  "legal.country",
  "revenue.monthly_revenue",
  "identity.team_size",
  "presence.website_url",
  "goals.growth_blocker",
  "identity.founded",
];
const FACTS_SHOWN = 5;

export interface KnownFact {
  key: string;
  label: string;
  value: string;
  /** Where it came from: no figure is shown without it. */
  where: string;
}

/** A few key facts that have a value; a gap or a long written answer stays on the fact sheet. */
export function knownFacts(sheet: FactSheet, w: FsWords): KnownFact[] {
  const facts = new Map(
    displaySections(sheet, w)
      .flatMap((s) => s.facts)
      .map((d) => [d.key, d]),
  );
  return KEY_FACTS.flatMap((key) => {
    const d = facts.get(key);
    if (!d) return [];
    const v = valueView(d.fact, w);
    if (v.gap || isLongValue(v)) return [];
    return [{ key, label: d.label, value: v.text, where: whereView(d.fact, w).line }];
  }).slice(0, FACTS_SHOWN);
}

/** Whether a key was pressed on the parts under the decisions: there it answers no decision. */
export function inWaitingParts(
  target: { closest?: (selector: string) => unknown } | null | undefined,
): boolean {
  return Boolean(target?.closest?.(".q-waiting-parts"));
}

/** The open questions, for someone who may answer them: nobody else is asked. */
export function openFor(sheet: FactSheet, mayAnswer: boolean): GapRow[] {
  return mayAnswer ? sheet.gaps : [];
}
