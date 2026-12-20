// The fact sheet's "add a detail" form (components/profile/RowDetails),
// its rules without React: rows grouped, and what each input sends.

import { readTypedAmount } from "../../lib/intake/amount-input";
import { amountWire } from "../../lib/intake/row-currency";
import type { RowFieldGap } from "./model";

/** Pure: gaps grouped by row, rows in the order they first appear. */
export function byRow(gaps: readonly RowFieldGap[]): { row: string; gaps: RowFieldGap[] }[] {
  const out = new Map<string, RowFieldGap[]>();
  for (const g of gaps) out.set(g.row, [...(out.get(g.row) ?? []), g]);
  return [...out.entries()].map(([row, list]) => ({ row, gaps: list }));
}

/** Pure: what the form's inputs send for this field, or null while there is nothing to send. */
export function wireFor(
  gap: Pick<RowFieldGap, "input_type" | "currency">,
  raw: string,
  picked: readonly string[],
  currency: string,
): unknown {
  switch (gap.input_type) {
    case "text":
    case "long_text":
    case "date":
      return raw.trim() === "" ? null : raw.trim();
    case "number": {
      const n = Number(raw.replace(",", "."));
      return raw.trim() === "" || !Number.isFinite(n) ? null : n;
    }
    case "money": {
      const typed = readTypedAmount(raw);
      // "1.200" could be either; three digits after one mark is a thousands
      // group far more often than a price to the tenth of a cent.
      if (typed.kind === "ambiguous") return amountWire(typed.grouped, currency, gap.currency);
      if (typed.kind !== "value") return null;
      return amountWire(typed.decimal, currency, gap.currency);
    }
    case "boolean":
      return raw === "yes" ? true : raw === "no" ? false : null;
    case "single_select":
      return raw === "" ? null : raw;
    case "multi_select":
      return picked.length === 0 ? null : [...picked];
    default:
      return null;
  }
}
