import { describe, expect, it } from "vitest";
import type { EconomicsResult } from "../economics/unit-economics";
import { keepAt, priceStep, shortName, saleCostsOf, sellingOf, costsKnown } from "./product";
import { MONTH_DAYS, monthsAtOnePrice, pastMonths, spansOf } from "./prices";
import { addDays } from "./maths";

const eur = (amount_minor: number, currency = "EUR") => ({ amount_minor, currency });
const offer = (id: string, price: number, volume: number | null, currency = "EUR") => ({
  offer_id: id,
  name: id,
  kind: null,
  price: eur(price, currency),
  cost_to_deliver: eur(100, currency),
  margin_pct: null,
  contribution: null,
  volume,
});
const economics = (over: Partial<EconomicsResult> = {}): EconomicsResult => ({
  currency: "EUR",
  offers: [],
  blended_margin_pct: null,
  break_even: null,
  average_order_value: null,
  cost_per_acquisition: null,
  fixed_costs_monthly: {
    value: eur(1000),
    derived_from: [],
    formula: "",
    confidence: 1,
    grade: "D",
  },
  stated_vs_computed_margin: null,
  refusals: [],
  ...over,
});

describe("what sells", () => {
  it("puts the largest takings first and never adds another currency", () => {
    const s = sellingOf(
      economics({
        offers: [offer("a", 1000, 5), offer("b", 500, 20), offer("c", 9000, 90, "HUF")],
      }),
    );
    expect(s.products.map((p) => p.offer_id)).toEqual(["b", "a"]);
    expect(s.left_out).toBe(true);
  });
  it("leaves nothing out when every product has its sales", () => {
    expect(sellingOf(economics({ offers: [offer("a", 1000, 5)] })).left_out).toBe(false);
    expect(sellingOf(economics({ offers: [offer("a", 1000, null)] }))).toEqual({
      products: [],
      left_out: true,
    });
  });
  it("knows when a cost couldn't be counted", () => {
    expect(costsKnown(economics())).toBe(true);
    expect(costsKnown(economics({ fixed_costs_monthly: null }))).toBe(false);
    const refusals = [{ what: "break-even", missing: ["costs.x.amount"], why: "" }];
    expect(costsKnown(economics({ refusals }))).toBe(false);
    expect(costsKnown(economics({ refusals: [{ ...refusals[0]!, missing: [] }] }))).toBe(true);
  });
  it("keeps 18.64 of a 40.00 sale with 2.9% taken and 20.20 of costs", () => {
    expect(keepAt(4000, 0.029, 2020)).toBeCloseTo(1864, 6);
    const costs = {
      per_item: eur(50),
      per_order: eur(0),
      items_per_order: 1,
      share_of_sale_pct: 2.9,
    };
    expect(saleCostsOf(costs, 50)).toEqual({
      each_minor: 50,
      fee: expect.closeTo(0.029, 9) as number,
    });
    expect(saleCostsOf(null, 0)).toEqual({ each_minor: 0, fee: 0 });
  });
  it("shortens a long name and leaves a short one", () => {
    expect(shortName("Mug set")).toBe("Mug set");
    expect(shortName("Hand-thrown stoneware breakfast set")).toBe("Hand-thrown stoneware breakfa…");
  });
  it("steps a price by one, or by a round amount where one is too fine or too coarse", () => {
    expect(priceStep(3400, 2)).toBe(100);
    expect(priceStep(220, 2)).toBe(5);
    expect(priceStep(1_299_000, 2)).toBe(10_000);
    expect(priceStep(5000, 0)).toBe(100);
    expect(priceStep(3, 2)).toBe(1);
  });
});

describe("the prices it really had", () => {
  const spans = spansOf(
    [
      { day: "2026-01-01", price_minor: 1000 },
      { day: "2026-03-10", price_minor: 1200 },
      { day: "2026-03-10", price_minor: 1300 },
      { day: "2026-05-01", price_minor: null },
      { day: "2026-05-20", price_minor: 1300 },
    ],
    "2026-08-31",
  );
  const days = Array.from({ length: 300 }, (_, i) => addDays("2026-01-01", i));
  const daily = { units: new Map(days.map((d) => [d, 2])), read: new Set(days) };

  it("holds each price until the next record, and none where it isn't known", () => {
    expect(spans).toEqual([
      { from: "2026-01-01", to: "2026-03-09", price_minor: 1000 },
      { from: "2026-03-10", to: "2026-04-30", price_minor: 1300 },
      { from: "2026-05-20", to: "2026-08-31", price_minor: 1300 },
    ]);
  });
  it("counts only whole months at one price", () => {
    const got = monthsAtOnePrice(spans, daily);
    expect(got.map((m) => m.from)).toEqual([
      "2026-01-02",
      "2026-02-01",
      "2026-03-11",
      "2026-05-21",
      "2026-06-20",
      "2026-07-20",
    ]);
    expect(got.every((m) => m.units === 2 * MONTH_DAYS)).toBe(true);
  });
  it("starts again after a day the shop wasn't read", () => {
    const read = new Set(days);
    read.delete("2026-01-15");
    expect(monthsAtOnePrice(spans.slice(0, 1), { ...daily, read })).toMatchObject([
      { from: "2026-01-16" },
    ]);
  });
  it("takes the price paid on average in a month that changed price, and skips a month with a gap", () => {
    const got = pastMonths(spans, daily, "2026-08-31");
    expect(got.map((m) => m.from)).toEqual([
      "2026-01-01",
      "2026-02-01",
      "2026-03-01",
      "2026-04-01",
      "2026-06-01",
      "2026-07-01",
      "2026-08-01",
    ]);
    // March: nine days at 10.00 and twenty-two at 13.00.
    expect(got[2]!.price_minor).toBe(Math.round((9 * 1000 + 22 * 1300) / 31));
    expect(pastMonths([], daily, "2026-08-31")).toEqual([]);
  });
});
