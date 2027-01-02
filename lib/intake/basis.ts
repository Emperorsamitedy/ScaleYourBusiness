// What an owner's answer rests on, and the confidence that follows —
// data-model-v1.md §8.1, rule 5. Pure.
//
// The audit of 20 Dec 2026 (S1, S2) found every owner answer written at
// 0.75: "I don't know", a text that began "Estimate:", a table row the
// owner marked "(estimate)" and a pick of "Unsure" alike. A guess then
// read exactly like a stated figure, and the mean confidence the mode
// decision uses (§9 data_confidence) was lifted by gaps. This module is
// the one place the intake decides an answer's basis:
//
//   · precise owner input              0.75
//   · owner estimate                   0.55 (the money button, a text that
//                                      starts "Estimate:", a row whose own
//                                      words say "(estimate)")
//   · owner-entered research           0.50 (a text that starts "Research:",
//                                      a row that says "(research)"): §8.1's
//                                      web-research base, since that is
//                                      what it is, typed in by hand
//   · a gap (unknown, skipped, unasked) 0: no value, so nothing to trust
//
// and a choice whose code already says "I don't know" ("unsure",
// "unknown") is the owner saying they don't know: status unknown, never
// an answer (rule 5).

import type { FieldStatus } from "../core/field-status";
import { ownWordsIn } from "../core/enum-value";
import { saysUnknown } from "./said-words";

export const OWNER_PRECISE = 0.75;
export const OWNER_ESTIMATE = 0.55;
export const OWNER_RESEARCH = 0.5;
/** A record with no value: nothing is known, so nothing is trusted (§8.1). */
export const GAP_CONFIDENCE = 0;

/** Choice codes that already say "I don't know" in the question's own words. */
export const OWN_UNKNOWN_CODES: ReadonlySet<string> = new Set(["unknown", "unsure"]);

/** Choice codes that say there is nothing: no longer true once something stands beside them. */
export const NOTHING_CODES: ReadonlySet<string> = new Set(["none", "none_yet"]);

export type AnswerBasis = "stated" | "estimate" | "research";

const ESTIMATE_LEAD = /^\s*(estimate|estimated)\s*:/i;
const RESEARCH_LEAD = /^\s*research\s*:/i;
const ESTIMATE_TAG = /\(\s*(estimate|estimated)\s*\)/i;
const RESEARCH_TAG = /\(\s*research\s*\)/i;

/** The basis a text's own words claim: "Estimate: …" / "(estimate)", "Research: …" / "(research)". */
export function basisOfText(text: unknown): AnswerBasis {
  if (typeof text !== "string") return "stated";
  if (RESEARCH_LEAD.test(text) || RESEARCH_TAG.test(text)) return "research";
  if (ESTIMATE_LEAD.test(text) || ESTIMATE_TAG.test(text)) return "estimate";
  return "stated";
}

/**
 * The basis of one answer: the owner's estimate button wins over the
 * text, and research (a weaker base) wins over an estimate mark.
 */
export function basisOfAnswer(value: unknown, markedEstimate: boolean): AnswerBasis {
  const fromText = basisOfText(value);
  if (fromText === "research") return "research";
  if (markedEstimate || fromText === "estimate") return "estimate";
  return "stated";
}

/** A table row's basis: the weakest any of its own texts claims. */
export function basisOfRow(values: readonly unknown[]): AnswerBasis {
  let basis: AnswerBasis = "stated";
  for (const v of values) {
    const b = basisOfText(v);
    if (b === "research") return "research";
    if (b === "estimate") basis = "estimate";
  }
  return basis;
}

const CONFIDENCE_BY_BASIS: Readonly<Record<AnswerBasis, number>> = {
  stated: OWNER_PRECISE,
  estimate: OWNER_ESTIMATE,
  research: OWNER_RESEARCH,
};

const NOTE_BY_BASIS: Readonly<Record<AnswerBasis, string | null>> = {
  stated: null,
  estimate: "owner marked as estimate",
  research: "owner-entered research",
};

/** §8.1: the confidence an owner record enters at, by its status and basis. */
export function ownerConfidence(status: FieldStatus, basis: AnswerBasis = "stated"): number {
  if (status !== "answered") return GAP_CONFIDENCE;
  return CONFIDENCE_BY_BASIS[basis];
}

/** The note an answer carries for its basis; null for a plain stated answer. */
export function basisNote(basis: AnswerBasis): string | null {
  return NOTE_BY_BASIS[basis];
}

/** A single choice whose code says "I don't know" (rule 5). */
export function choiceSaysUnknown(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  const code = (value as { code?: unknown }).code;
  return typeof code === "string" && OWN_UNKNOWN_CODES.has(code);
}

/**
 * The person saying they don't know, as an answer of this type: the choice
 * that says so, or "not sure" typed in a text box (TASKS-TEDI 41) or as a
 * choice's own words (TASKS-TEDI 100).
 */
export function valueSaysUnknown(inputType: string, value: unknown): boolean {
  if (inputType === "single_select") {
    return choiceSaysUnknown(value) || saysUnknown(ownWordsIn(value) ?? "");
  }
  if (inputType === "multi_select") {
    return (
      Array.isArray(value) &&
      value.length === 1 &&
      saysUnknown(ownWordsIn(value[0] as unknown) ?? "")
    );
  }
  if (inputType !== "text" && inputType !== "long_text") return false;
  return typeof value === "string" && saysUnknown(value);
}

/**
 * One cell of a table's row, with the "about" its words carried: a hedged
 * figure ("about 40", read by lib/parser/read-typed) travels as
 * { cell, estimate: true }, and any other cell as its value alone.
 */
export function estimatedCell(wire: unknown, estimate: boolean): unknown {
  return estimate ? { cell: wire, estimate: true } : wire;
}

/** The value a cell carries, and whether it was marked an estimate. */
export function readCell(raw: unknown): { wire: unknown; estimate: boolean } {
  if (typeof raw === "object" && raw !== null && "cell" in raw) {
    const marked = raw as { cell: unknown; estimate?: unknown };
    return { wire: marked.cell, estimate: marked.estimate === true };
  }
  return { wire: raw, estimate: false };
}

/** Why a cell holds no value: left out like a skip, or "not sure" (rule 5 keeps them apart). */
export type CellGap = "skipped" | "unknown";

/** One cell of a table's row the person was asked for and gave no value (TASKS-TEDI 46). */
export const gapCell = (gap: CellGap): unknown => ({ cell: null, gap });

/** The gap a cell was given; null for a value, and for a cell nobody was asked for. */
export function gapOfCell(raw: unknown): CellGap | null {
  const gap = typeof raw === "object" && raw !== null ? (raw as { gap?: unknown }).gap : null;
  return gap === "skipped" || gap === "unknown" ? gap : null;
}
