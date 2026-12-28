// The Charts screen's layout, pure (specs/chart-screens/advanced/Main.dc.html).

import type { FigureKey } from "../../lib/graphs/kinds";
import type { FigureResult } from "../../lib/graphs/model";

/** The order the figures are read in: the money first, then what brings it, then what to do. */
export const BOARD: readonly FigureKey[] = [
  "cash",
  "flow",
  "parts",
  "hours",
  "ads",
  "duel",
  "map",
  "price",
  "moves",
  "arcs",
  "stock",
  "goal",
  "track",
];

/** Pure: which cells run the whole width: cash, and one that would stand alone in the last row. */
export function laidOut<T extends { key: string }>(cells: readonly T[]): (T & { wide: boolean })[] {
  const first = cells[0]?.key === "cash" ? 1 : 0;
  const odd = (cells.length - first) % 2 === 1;
  return cells.map((c, i) => ({ ...c, wide: i < first || (odd && i === cells.length - 1) }));
}

/** Pure: the figures the simple charts can stand in for, among those that aren't ready. */
export function simpleFor(figures: readonly FigureResult[] | null): ("parts" | "ads")[] {
  if (figures === null) return [];
  return (["parts", "ads"] as const).filter(
    (key) => !figures.some((f) => f.key === key && f.status === "ready"),
  );
}
