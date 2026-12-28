// What moves your profit: each of the five things a month's profit is made of,
// changed by ten per cent on its own with the others left as they are. Exact
// arithmetic on the business's own figures, across everything it sells.

import type { Product, SaleCosts } from "./product";

export const MOVES_FIGURE = { by: 0.1 } as const;

export const MOVE_KEYS = ["price", "sales", "making", "bills", "each"] as const;
export type MoveKey = (typeof MOVE_KEYS)[number];

export interface MovesFigure {
  currency: string;
  /** This month's profit as it stands. */
  now_minor: number;
  /** Largest first. `more_minor` is what ten per cent MORE of it does to profit: more bills is a minus. */
  rows: { key: MoveKey; more_minor: number }[];
  products: number;
  left_out: boolean;
}

export function movesFigure(x: {
  currency: string;
  products: readonly (Product & { cost_minor: number })[];
  sale: SaleCosts;
  bills_minor: number;
  left_out: boolean;
}): MovesFigure {
  const add = (of: (p: Product & { cost_minor: number }) => number) =>
    x.products.reduce((n, p) => n + of(p), 0);
  const taken = add((p) => p.takings_minor);
  const fees = taken * x.sale.fee;
  const making = add((p) => p.cost_minor * p.units);
  const each = add((p) => x.sale.each_minor * p.units) + fees;
  const before = Math.round(taken - making - each);
  const part = (n: number) => Math.round(n * MOVES_FIGURE.by);
  const rows = (
    [
      { key: "price", more_minor: part(taken - fees) },
      { key: "sales", more_minor: part(before) },
      { key: "making", more_minor: -part(making) },
      { key: "bills", more_minor: -part(x.bills_minor) },
      { key: "each", more_minor: -part(each) },
    ] as const
  ).filter((r) => r.more_minor !== 0 || r.key === "price");
  return {
    currency: x.currency,
    now_minor: before - x.bills_minor,
    rows: [...rows].sort((a, b) => Math.abs(b.more_minor) - Math.abs(a.more_minor)),
    products: x.products.length,
    left_out: x.left_out,
  };
}
