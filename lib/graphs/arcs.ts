// Bought together: which things share an order more often than chance.
//
// The pairs are the Bundles screen's own (lib/bundles: how many orders it
// needs, how often a pair must turn up), never a second sum. Here a pair must
// also hold up against luck: with the share of orders it could have reached by
// a lucky run taken off, it still beats chance. The things are put in the order
// along the foot in which the arcs cross least, the best pair first.

import type { PairStat } from "../bundles/pairs";
import { sum } from "./maths";

export const ARCS_FIGURE = {
  /** Things along the foot. */
  max_items: 8,
  max_arcs: 12,
  /** How much luck is taken off √(orders together): a run this lucky is 1 in 100. */
  luck: 1.15,
} as const;

export interface ArcItem {
  name: string;
  /** Orders (or visits) it was in. */
  count: number;
}
export interface Arc {
  /** Places in `items`, a < b. */
  a: number;
  b: number;
  together: number;
  lift: number;
}
export interface ArcsFigure {
  source: string;
  unit: "orders" | "visits";
  baskets: number;
  items: ArcItem[];
  /** Best first. */
  arcs: Arc[];
}

type NamedPair = Pick<
  PairStat,
  "a" | "b" | "together" | "count_a" | "count_b" | "expected" | "lift"
> & {
  a_name: string;
  b_name: string;
};

/** Pure: is this pair more than a lucky run? Counts of rare things swing by about √n/2. */
export const holdsUp = (p: Pick<PairStat, "together" | "expected">): boolean =>
  (Math.sqrt(p.together) - ARCS_FIGURE.luck) ** 2 > p.expected && p.together > p.expected;

/** Pure: the arcs, or null when no pair holds up. */
export function arcsFigure(pairs: readonly NamedPair[]): Pick<ArcsFigure, "items" | "arcs"> | null {
  const good = pairs
    .filter(holdsUp)
    .sort((x, y) => y.lift - x.lift || y.together - x.together || (x.a + x.b < y.a + y.b ? -1 : 1));
  if (good.length === 0) return null;
  const items = new Map<string, ArcItem>();
  const kept: NamedPair[] = [];
  for (const p of good) {
    if (kept.length >= ARCS_FIGURE.max_arcs) break;
    const more = [p.a, p.b].filter((r) => !items.has(r)).length;
    if (items.size + more > ARCS_FIGURE.max_items) continue;
    items.set(p.a, { name: p.a_name, count: p.count_a });
    items.set(p.b, { name: p.b_name, count: p.count_b });
    kept.push(p);
  }
  const order = arrange(
    [...items.keys()],
    kept.map((p) => [p.a, p.b] as const),
  );
  const at = new Map(order.map((r, i) => [r, i]));
  return {
    items: order.map((r) => items.get(r)!),
    arcs: kept.map((p) => {
      const [a, b] = [at.get(p.a)!, at.get(p.b)!];
      return { a: Math.min(a, b), b: Math.max(a, b), together: p.together, lift: p.lift };
    }),
  };
}

/** Pairs of arcs that cross when the things stand in this order. */
export function crossings(arcs: readonly (readonly [number, number])[]): number {
  let n = 0;
  arcs.forEach(([p, q], i) => {
    const [a, b] = [Math.min(p, q), Math.max(p, q)];
    for (const [r, s] of arcs.slice(i + 1)) {
      const [c, d] = [Math.min(r, s), Math.max(r, s)];
      if ((a < c && c < b && b < d) || (c < a && a < d && d < b)) n++;
    }
  });
  return n;
}

/** The first pair at the head, the rest in whichever order crosses least, then keeps arcs short. */
export function arrange(
  refs: readonly string[],
  pairs: readonly (readonly [string, string])[],
): string[] {
  const [x, y] = pairs[0]!;
  const rest = refs.filter((r) => r !== x && r !== y);
  let best: string[] = [...refs];
  let least = Number.POSITIVE_INFINITY;
  const cost = (order: readonly string[]) => {
    const at = new Map(order.map((r, i) => [r, i]));
    const arcs = pairs.map(([a, b]) => [at.get(a)!, at.get(b)!] as const);
    return crossings(arcs) * 100 + sum(arcs.map(([a, b]) => Math.abs(a - b)));
  };
  const walk = (head: string[], left: string[]) => {
    if (left.length === 0) {
      const c = cost(head);
      if (c < least) {
        least = c;
        best = head;
      }
      return;
    }
    left.forEach((r, i) => walk([...head, r], [...left.slice(0, i), ...left.slice(i + 1)]));
  };
  walk([x, y], rest);
  walk([y, x], rest);
  return best;
}
