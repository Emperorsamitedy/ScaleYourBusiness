import { describe, expect, it } from "vitest";
import { addDays, normal, rng } from "./maths";
import {
  fitDemand,
  keptAt,
  priceFigure,
  pricesTried,
  student,
  type PriceFigure,
  type PriceInput,
} from "./price";

const months = (prices: number[], each: number, sold: (p: number) => number) => {
  let day = "2025-01-02";
  return prices.flatMap((price_minor) =>
    Array.from({ length: each }, () => {
      const from = day;
      day = addDays(day, 30);
      return { from, price_minor, units: Math.max(0, sold(price_minor)) };
    }),
  );
};
const noisy = (a: number, d: number, sd: number, seed: number) => {
  const r = rng(seed);
  return (p: number) => a - d * p + normal(r) * sd;
};
const mug: PriceInput = {
  name: "Mug set",
  currency: "EUR",
  price_minor: 4000,
  fee: 0,
  unit_minor: 2000,
  step_minor: 100,
  months: [],
};
const ready = (x: PriceInput): PriceFigure => {
  const got = priceFigure(x);
  if (!got.ok) throw new Error(got.reason);
  return got.figure;
};
const TRIED = [3400, 3800, 4200, 4600, 5000, 5400];

describe("the best price", () => {
  // By hand: 120 − 1.5 a euro, each costing 20.00. The best is
  // 120 ÷ 3 + 20 ÷ 2 = 50.00, where 45 sell and keep 30.00 each: 1,350.00.
  // At 40.00 sixty sell and keep 20.00 each: 1,200.00. So 150.00 more.
  it("agrees with the sum done by hand when sales follow the line exactly", () => {
    const f = ready({ ...mug, months: months(TRIED, 2, (p) => 120 - 0.015 * p) });
    expect(f.best_minor).toBe(5000);
    expect(f.verdict).toBe("raise");
    expect(f.edge).toBeNull();
    expect(f.gain.mid).toBe(15_000);
    expect(Math.abs(f.gain.high - f.gain.low)).toBeLessThanOrEqual(2);
    expect(keptAt(f, 5000)).toBeCloseTo(135_000, 4);
  });

  it("recovers a known line from noisy months, and its ranges hold about eight times in ten", () => {
    let inside = 0;
    let slope = 0;
    const runs = 300;
    for (let i = 0; i < runs; i++) {
      const ms = months(TRIED, 3, noisy(120, 0.015, 4, 1000 + i));
      slope += fitDemand(ms).d / runs;
      const f = ready({ ...mug, months: ms });
      const at = (p: number) => (120 - 0.015 * p) * (p - 2000);
      const truth = at(f.best_minor) - at(4000);
      if (truth >= f.gain.low && truth <= f.gain.high) inside += 1;
    }
    expect(slope).toBeCloseTo(0.015, 3);
    expect(inside / runs).toBeGreaterThan(0.72);
    expect(inside / runs).toBeLessThan(0.88);
  });

  it("only advises a change whose careful end is still a gain", () => {
    for (let i = 0; i < 80; i++) {
      const got = priceFigure({ ...mug, months: months(TRIED, 2, noisy(120, 0.015, 9, 50 + i)) });
      if (!got.ok) continue;
      const { verdict, gain, best_minor } = got.figure;
      if (verdict === "raise" || verdict === "lower") expect(gain.low).toBeGreaterThan(0);
      if (verdict === "stay") expect(gain.low).toBeLessThanOrEqual(0);
      if (verdict === "right") expect(best_minor).toBe(4000);
    }
  });

  it("says a lower price when that keeps more, and no change at the top", () => {
    const line = (p: number) => 120 - 0.015 * p;
    expect(ready({ ...mug, price_minor: 5400, months: months(TRIED, 2, line) })).toMatchObject({
      verdict: "lower",
      best_minor: 5000,
    });
    expect(ready({ ...mug, price_minor: 5000, months: months(TRIED, 2, line) })).toMatchObject({
      verdict: "right",
      best_minor: 5000,
      gain: { mid: 0, low: 0, high: 0 },
    });
  });

  it("never names a price far past those tried: it says at least, or at most, the last one", () => {
    const line = (p: number) => 120 - 0.015 * p;
    expect(ready({ ...mug, months: months([3400, 3800, 4200], 3, line) })).toMatchObject({
      best_minor: 4200,
      edge: "at_least",
      verdict: "raise",
    });
    expect(
      ready({ ...mug, price_minor: 6400, months: months([5600, 6000, 6400], 3, line) }),
    ).toMatchObject({ best_minor: 5600, edge: "at_most", verdict: "lower" });
  });

  it("waits for three prices, eight months, a line that falls and a price that was tried", () => {
    const line = (p: number) => 120 - 0.015 * p;
    expect(priceFigure(mug)).toEqual({ ok: false, reason: "prices", have: 0, need: 3 });
    expect(priceFigure({ ...mug, months: months([4000, 4400], 6, line) })).toEqual({
      ok: false,
      reason: "prices",
      have: 2,
      need: 3,
    });
    expect(priceFigure({ ...mug, months: months([3600, 4000, 4400], 2, line) })).toEqual({
      ok: false,
      reason: "months",
      have: 6,
      need: 8,
    });
    expect(priceFigure({ ...mug, months: months(TRIED, 2, (p) => p / 100) })).toEqual({
      ok: false,
      reason: "slope",
    });
    expect(priceFigure({ ...mug, months: months(TRIED, 2, noisy(60, 0, 8, 4)) })).toEqual({
      ok: false,
      reason: "slope",
    });
    expect(priceFigure({ ...mug, price_minor: 9000, months: months(TRIED, 2, line) })).toEqual({
      ok: false,
      reason: "fresh",
    });
  });

  it("never says a gain above everything the best price keeps: no fewer than none are sold", () => {
    // 60 sell at 30.00 and none from 50.00 up, so the fitted line runs under zero at 55.00.
    const sold = (p: number) => (p >= 5000 ? 0 : 60 - (p - 3000) * 0.03);
    const f = ready({
      ...mug,
      price_minor: 5500,
      unit_minor: 1000,
      months: months([3000, 4000, 5000, 5500], 3, sold),
    });
    expect(f.demand.a - f.demand.d * 5500).toBeLessThan(0);
    expect(keptAt(f, 5500)).toBe(0);
    expect(f.gain.mid).toBe(Math.round(keptAt(f, f.best_minor) - keptAt(f, 5500)));
    expect(f.gain.low).toBeLessThan(f.gain.mid);
  });

  it("names no best price while every price tried is under what a sale costs", () => {
    const line = (p: number) => 120 - 0.015 * p;
    expect(priceFigure({ ...mug, unit_minor: 5400, months: months(TRIED, 2, line) })).toEqual({
      ok: false,
      reason: "under",
    });
    expect(priceFigure({ ...mug, unit_minor: 5300, months: months(TRIED, 2, line) }).ok).toBe(true);
  });

  it("counts prices a hair apart as one", () => {
    const at = (p: number) => ({ from: "2026-01-01", price_minor: p, units: 1 });
    expect(pricesTried([3999, 4000, 4010, 4400].map(at))).toBe(2);
    expect(pricesTried([])).toBe(0);
  });

  it("has Student's t right to a hundredth of the printed tables", () => {
    expect(student(0.95, 6)).toBeCloseTo(1.943, 2);
    expect(student(0.9, 10)).toBeCloseTo(1.372, 2);
    expect(student(0.9, 1000)).toBeCloseTo(1.282, 2);
  });
});
