// A purchase order's price rule, apart from po.ts: the screens read it too,
// and that file hashes with node:crypto, which no browser has.

import type { Money } from "../core/money";

/**
 * Pure: the line's price as the order may show it — its unit price and line
 * total — or null: no price, or one with no fact or measure behind it (an
 * order stored before 2026-11-09, priced from an average). Every screen,
 * page, PDF and email reads prices through this.
 */
export function pricedLine(l: {
  unit_cost: Money | null;
  line_total: Money | null;
  price_source?: string | null;
}): { unit: Money; total: Money } | null {
  if (!l.unit_cost || !l.line_total) return null;
  if (typeof l.price_source !== "string" || l.price_source === "") return null;
  return { unit: l.unit_cost, total: l.line_total };
}
