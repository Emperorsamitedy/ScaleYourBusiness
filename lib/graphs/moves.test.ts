import { describe, expect, it } from "vitest";
import { movesFigure } from "./moves";

const mug = {
  offer_id: "a",
  name: "Mug set",
  price_minor: 4000,
  units: 60,
  cost_minor: 1450,
  takings_minor: 240_000,
};
const shop = {
  currency: "EUR",
  products: [mug],
  sale: { each_minor: 570, fee: 0.029 },
  bills_minor: 86_000,
  left_out: false,
};
const of = (f: ReturnType<typeof movesFigure>, key: string) =>
  f.rows.find((r) => r.key === key)?.more_minor;

describe("what moves your profit", () => {
  // By hand, sixty at 40.00: takings 2,400.00, of which 2.9% is 69.60; making
  // 870.00; 342.00 for the rest of each sale; bills 860.00. Profit 258.40.
  it("agrees with the sum done by hand, largest first", () => {
    const f = movesFigure(shop);
    expect(f.now_minor).toBe(25_840);
    expect(f.rows).toEqual([
      { key: "price", more_minor: 23_304 },
      { key: "sales", more_minor: 11_184 },
      { key: "making", more_minor: -8_700 },
      { key: "bills", more_minor: -8_600 },
      { key: "each", more_minor: -4_116 },
    ]);
  });
  it("is what profit becomes when the thing itself is changed by a tenth", () => {
    const base = movesFigure(shop).now_minor;
    const dearer = movesFigure({
      ...shop,
      products: [{ ...mug, price_minor: 4400, takings_minor: 264_000 }],
    });
    expect(dearer.now_minor - base).toBe(23_304);
    const busier = movesFigure({
      ...shop,
      products: [{ ...mug, units: 66, takings_minor: 264_000 }],
    });
    expect(busier.now_minor - base).toBe(11_184);
  });
  it("adds up everything the business sells", () => {
    const two = movesFigure({ ...shop, products: [mug, { ...mug, offer_id: "b" }] });
    expect(of(two, "price")).toBe(2 * 23_304);
    expect(two.now_minor).toBe(25_840 * 2 + 86_000);
  });
  it("puts the bills on top when they outweigh the takings, at a loss", () => {
    const f = movesFigure({ ...shop, bills_minor: 400_000 });
    expect(f.now_minor).toBeLessThan(0);
    expect(f.rows[0]).toEqual({ key: "bills", more_minor: -40_000 });
  });
  it("says more sales lose more when each sale loses money", () => {
    const f = movesFigure({ ...shop, products: [{ ...mug, cost_minor: 4000 }] });
    expect(of(f, "sales")).toBeLessThan(0);
    expect(f.rows[0]!.key).toBe("making");
  });
  it("always has the price to show, even where a tenth of it is under a cent", () => {
    const f = movesFigure({
      ...shop,
      products: [{ ...mug, price_minor: 3, units: 1, cost_minor: 1, takings_minor: 3 }],
      bills_minor: 0,
      sale: { each_minor: 0, fee: 0 },
    });
    expect(f.rows.map((r) => r.key)).toEqual(["price"]);
  });
  it("leaves out what the business doesn't have", () => {
    const f = movesFigure({ ...shop, bills_minor: 0, sale: { each_minor: 0, fee: 0 } });
    expect(f.rows.map((r) => r.key)).toEqual(["price", "sales", "making"]);
  });
});
