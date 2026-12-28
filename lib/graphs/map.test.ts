import { describe, expect, it } from "vitest";
import { mapFigure, profitAt, type MapInput } from "./map";

// By hand: 40.00 less 2.9% less 20.20 keeps 18.64; sixty of them keep 1,118.40;
// less 860.00 of bills is 258.40. 860 ÷ 18.64 = 46.1, so 47 sales break even.
const mug: MapInput = {
  name: "Mug set",
  currency: "EUR",
  price_minor: 4000,
  units: 60,
  fee: 0.029,
  unit_minor: 2020,
  bills_minor: 86_000,
  takings_minor: 240_000,
  all_takings_minor: 240_000,
  step_minor: 100,
  products: 1,
  left_out: false,
  measured: true,
  path: [],
};

describe("the profit map", () => {
  it("agrees with the sum done by hand", () => {
    expect(mapFigure(mug)).toMatchObject({
      profit_minor: 25_840,
      state: "above",
      need: 47,
      gap: 13,
      sale_minor: 1864,
      step_adds_minor: 5826,
      share: 1,
    });
  });
  it("says how many sales are missing below break-even, and the missing sales close the loss", () => {
    const f = mapFigure({ ...mug, units: 40 });
    expect(f).toMatchObject({ state: "below", gap: 7 });
    expect(f.profit_minor).toBeLessThan(0);
    expect(profitAt(f, f.price_minor, 40 + f.gap)).toBeGreaterThanOrEqual(0);
    expect(profitAt(f, f.price_minor, 40 + f.gap - 1)).toBeLessThan(0);
  });
  it("is even at exactly the number that breaks even, with no rounding slip", () => {
    const f = mapFigure({ ...mug, fee: 0, unit_minor: 2280, units: 50 });
    expect(f).toMatchObject({ need: 50, gap: 0, state: "even", profit_minor: 0 });
  });
  it("can never break even when a sale costs more than it brings", () => {
    const f = mapFigure({ ...mug, unit_minor: 3900 });
    expect(f).toMatchObject({ state: "never", need: null, gap: 0 });
    expect(f.sale_minor).toBeLessThan(0);
  });
  it("carries its part of the bills by its part of the takings", () => {
    const f = mapFigure({ ...mug, all_takings_minor: 960_000, products: 3 });
    expect(f.bills_minor).toBe(21_500);
    expect(f.share).toBe(0.25);
  });
  it("breaks even from the first sale when there are no bills", () => {
    expect(mapFigure({ ...mug, bills_minor: 0 })).toMatchObject({ need: 0, gap: 60 });
  });
  it("draws a path from three past months, and none from two", () => {
    const month = (n: number) => ({ from: `2026-0${n}-01`, price_minor: 3800, units: 50 });
    expect(mapFigure({ ...mug, path: [month(1), month(2), month(3)] }).path).toHaveLength(3);
    expect(mapFigure({ ...mug, path: [month(1), month(2)] }).path).toEqual([]);
  });
});
