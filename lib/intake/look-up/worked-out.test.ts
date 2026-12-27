// What follows from the facts on record (TASKS-TEDI 101): only when nothing
// sold is missing and one product is clearly ahead.

import { describe, expect, it } from "vitest";
import type { OfferEconomics } from "../../economics/unit-economics";
import type { OnRecord } from "./worked-out";
import { workedOut } from "./worked-out";

const MARGIN = "offers.most_profitable_id";

function offer(
  id: string,
  price: number,
  cost: number | null,
  volume: number | null,
  currency = "EUR",
): OfferEconomics {
  const from = [`offers.${id}.price`, `offers.${id}.cost_to_deliver`];
  const made = <T>(value: T) =>
    ({ value, formula: "f", derived_from: from, confidence: 0.7 }) as never;
  return {
    offer_id: id,
    name: id.toUpperCase(),
    kind: null,
    price: { amount_minor: price, currency } as OfferEconomics["price"],
    cost_to_deliver: null,
    margin_pct: cost === null ? null : made(Math.round(((price - cost) / price) * 1000) / 10),
    contribution: cost === null ? null : made({ amount_minor: price - cost, currency }),
    volume,
  };
}
const on = (offers: OfferEconomics[], over: Partial<OnRecord> = {}): OnRecord => ({
  offers,
  sold: offers.length,
  margin: null,
  team: null,
  ...over,
});

describe("which product", () => {
  const mug = offer("mug", 2400, 1200, 10);
  const bowl = offer("bowl", 4000, 1000, 30);

  it("is the one with the best margin, with each one's figure and the facts used", () => {
    const got = workedOut(MARGIN, on([mug, bowl]))!;
    expect(got).toMatchObject({ rule: "best_margin", wire: "bowl" });
    expect(got.figures).toEqual([
      { name: "BOWL", value: { percent: 75 } },
      { name: "MUG", value: { percent: 50 } },
    ]);
    expect(got.keys).toContain("offers.mug.cost_to_deliver");
    expect(workedOut("offers.best_seller_id", on([mug, bowl]))).toMatchObject({
      rule: "most_sold",
      wire: "bowl",
    });
  });

  it("is never the one they want to grow: figures can't say what a person wants", () => {
    expect(workedOut("offers.strategic_id", on([mug, bowl]))).toBeNull();
  });

  it("is no answer when one lacks the figures, has no price, or two are level", () => {
    const some = [offer("mug", 2400, null, null), bowl];
    expect(workedOut(MARGIN, on(some))).toBeNull();
    expect(workedOut("offers.best_seller_id", on([mug, bowl], { sold: 3 }))).toBeNull();
    const level = [mug, offer("cup", 2400, 1200, 10)];
    expect(workedOut(MARGIN, on(level))).toBeNull();
  });
});

describe("the other fields it knows", () => {
  it("gives the margin over everything sold and the size from the headcount", () => {
    const margin = {
      value_pct: 62,
      formula: "all products",
      keys: ["offers.a.price"],
      products: 1,
    };
    expect(workedOut("costs.gross_margin", on([], { margin: margin as never }))).toMatchObject({
      rule: "kept",
      wire: 62,
      keys: ["offers.a.price"],
    });
    expect(workedOut("identity.size_band", on([], { team: 4 }))).toMatchObject({ wire: "small" });
  });

  it("says nothing without those facts, or for a field it has no rule for", () => {
    expect(workedOut("costs.gross_margin", on([]))).toBeNull();
    expect(workedOut("identity.size_band", on([]))).toBeNull();
    expect(workedOut("legal.required_licences", on([offer("a", 100, 50, 1)]))).toBeNull();
  });
});
