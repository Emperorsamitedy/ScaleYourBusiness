// The cells a download is built from, one maker per kind (TASKS-TEDI 129),
// so every document says a gap in words and money keeps its currency.

import type { Money } from "../core/money";
import type { Cell } from "./types";

/** Words as they are; nothing to say is an empty cell, for a remark and never for a figure. */
export const textCell = (text: string | null | undefined): Cell => ({
  kind: "text",
  text: text ?? "",
});

export const moneyCell = (m: Money): Cell => ({
  kind: "money",
  amount_minor: m.amount_minor,
  currency: m.currency,
});

export const numberCell = (value: number, decimals = 0): Cell => ({
  kind: "number",
  value,
  decimals,
});

/** A day or a moment, ISO. */
export const dateCell = (iso: string): Cell => ({ kind: "date", iso });

/** Unknown, skipped or not asked yet, in words (rule 5): never a zero, never empty. */
export const gapCell = (text: string): Cell => ({ kind: "gap", text });

/** An amount, or the words for not having one. */
export const moneyOr = (m: Money | null, gap: string): Cell => (m ? moneyCell(m) : gapCell(gap));

/** A count, or the words for not having one. */
export const numberOr = (value: number | null, gap: string): Cell =>
  value === null ? gapCell(gap) : numberCell(value);
