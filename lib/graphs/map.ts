// The profit map of one product: every price across, every number of sales up,
// and at each place what that product would make in a month:
//   sales × (price − the share taken from it − what one costs) − its bills.
// The monthly bills are the whole business's, so a product carries the part
// that matches its part of the takings.

import { scaleMinor, scaleMinorBy } from "../core/money";
import { keepAt } from "./product";
import type { PriceMonth } from "./prices";

export const MAP_FIGURE = {
  /** Fewer past months than this are dots, not a path. */
  min_path: 3,
} as const;

export interface MapInput {
  name: string;
  currency: string;
  price_minor: number;
  units: number;
  /** The share of the price a sale costs (0..1). */
  fee: number;
  /** What one costs to make, deliver and sell. */
  unit_minor: number;
  /** The business's monthly bills, and the takings they are shared by. */
  bills_minor: number;
  takings_minor: number;
  all_takings_minor: number;
  /** One step of the price. */
  step_minor: number;
  products: number;
  left_out: boolean;
  /** Whether the shop counted the sales (true) or the owner said them. */
  measured: boolean;
  path: readonly PriceMonth[];
}

export interface MapFigure {
  name: string;
  currency: string;
  price_minor: number;
  units: number;
  fee: number;
  unit_minor: number;
  /** This product's part of the bills, and that part as a share. */
  bills_minor: number;
  share: number;
  profit_minor: number;
  /** Where it stands: sales above or below the number that breaks even; "never" when a sale itself loses money. */
  state: "above" | "even" | "below" | "never";
  /** The whole number of sales that breaks even at this price; null for never. */
  need: number | null;
  /** How many sales away from it. */
  gap: number;
  /** What one more sale adds, and one step more of price. */
  sale_minor: number;
  step_minor: number;
  step_adds_minor: number;
  products: number;
  left_out: boolean;
  measured: boolean;
  path: PriceMonth[];
}

/** Pure: a month's profit of the product at a price and a number of sales. */
export const profitAt = (
  f: Pick<MapFigure, "fee" | "unit_minor" | "bills_minor">,
  price: number,
  units: number,
): number => units * keepAt(price, f.fee, f.unit_minor) - f.bills_minor;

export function mapFigure(x: MapInput): MapFigure {
  const bills = scaleMinorBy(x.bills_minor, x.takings_minor, x.all_takings_minor);
  const keep = keepAt(x.price_minor, x.fee, x.unit_minor);
  // A hair under a whole number is that number: 860 ÷ 17.2 is 50 sales, not 51.
  const need = keep > 0 ? Math.max(0, Math.ceil(bills / keep - 1e-9)) : null;
  const gap =
    need === null
      ? 0
      : x.units >= need
        ? Math.floor(x.units - need)
        : Math.ceil(need - x.units - 1e-9);
  const costs = { fee: x.fee, unit_minor: x.unit_minor, bills_minor: bills };
  return {
    name: x.name,
    currency: x.currency,
    price_minor: x.price_minor,
    units: x.units,
    ...costs,
    share: x.takings_minor / x.all_takings_minor, // not money: a share of sales
    profit_minor: Math.round(x.units * keep) - bills,
    state: need === null ? "never" : gap === 0 ? "even" : x.units >= need ? "above" : "below",
    need,
    gap,
    sale_minor: Math.round(keep),
    step_minor: x.step_minor,
    step_adds_minor: scaleMinor(x.step_minor, x.units * (1 - x.fee)),
    products: x.products,
    left_out: x.left_out,
    measured: x.measured,
    path: x.path.length >= MAP_FIGURE.min_path ? [...x.path] : [],
  };
}
