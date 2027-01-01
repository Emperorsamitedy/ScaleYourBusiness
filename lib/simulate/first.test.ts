// TASKS-TEDI 179: what to do first. A plan or a price is only put forward
// when it earns noticeably more; what surely pays stands before what only
// might; nothing is compared across currencies; and a missing cost or count
// is asked for, never guessed.

import { describe, expect, it } from "vitest";
import { bestOf, bestPrice, firstItem, firstPlan, suretyOf } from "./first";
import { full } from "./fixtures";
import type { OptionResult, SimOption } from "./model";
import { simulateOption } from "./model";
import type { PriceItemRaw, PricingInputs } from "./pricing";
import { PRICING, comparePrices } from "./pricing";

const ASKS = { price: "/p", unit_cost: "/c", volume: "/v", capacity: null };
const stated = (amount_minor: number, currency = "EUR") => ({
  amount_minor,
  currency,
  basis: "STATED" as const,
  source: "as you told me",
});
const item = (over: Partial<PriceItemRaw> = {}): PriceItemRaw => ({
  key: "offer:mug",
  kind: "offer",
  name: "Mug",
  currency: "EUR",
  price: stated(3_400),
  unit_cost: stated(2_000),
  volume: { value: 350, basis: "STATED", source: "as you told me" },
  capacity: null,
  asks: ASKS,
  ...over,
});

const EMAIL: SimOption = { kind: "email", segment: "lapsed" };
const withProfit = (key: string, low: number, high: number, over: Partial<OptionResult> = {}) => {
  const r = simulateOption(EMAIL, full());
  return {
    ...r,
    key,
    currency: "EUR",
    guard: null,
    measures: {
      ...r.measures,
      profit: { status: "range", range: { low, high }, bases: [], formula: "", exact: false },
    },
    ...over,
  } as OptionResult;
};

describe("how a range is read", () => {
  it("is sure only when its worst end pays", () => {
    expect(suretyOf({ low: 200, high: 900 }, 100)).toBe("sure");
    expect(suretyOf({ low: -200, high: 900 }, 100)).toBe("maybe");
  });
  it("is no advice when its middle doesn't pay, or pays too little to notice", () => {
    expect(suretyOf({ low: -900, high: 200 }, 100)).toBeNull();
    expect(suretyOf({ low: 10, high: 90 }, 100)).toBeNull();
  });
});

describe("the plan to do first", () => {
  it("puts what surely pays before a bigger maybe", () => {
    const sure = withProfit("sure", 2_000, 3_000);
    const maybe = withProfit("maybe", -5_000, 90_000);
    expect(firstPlan([maybe, sure], "EUR")?.result.key).toBe("sure");
    expect(firstPlan([maybe], "EUR")).toMatchObject({ surety: "maybe" });
  });
  it("leaves out what a guard refuses, what loses, and what couldn't be worked out", () => {
    const guarded = withProfit("guarded", 9_000, 9_900, { guard: "over your daily limit" });
    const loses = withProfit("loses", -9_000, 100);
    const unknown = withProfit("unknown", 0, 0);
    unknown.measures.profit = { status: "missing", needs: ["your margin"] };
    expect(firstPlan([guarded, loses, unknown], "EUR")).toBeNull();
  });
  it("never compares money across currencies", () => {
    const own = withProfit("own", 1_000, 2_000);
    const other = withProfit("other", 50_000, 60_000, { currency: "HUF" });
    expect(firstPlan([other, own], "EUR")?.result.key).toBe("own");
    // Nothing in the business's own currency: the single other one is fair, two aren't.
    expect(firstPlan([other], "EUR")?.result.key).toBe("other");
    const third = withProfit("third", 1_000, 2_000, { currency: "USD" });
    expect(firstPlan([other, third], "EUR")).toBeNull();
  });
});

describe("the price that earns the most", () => {
  const thin = item({ unit_cost: stated(2_600) });
  it("raises a price that leaves little, and no other whole percent is surer to pay more", () => {
    const best = bestPrice(thin, "shop");
    if (best?.status !== "sure") throw new Error(`not sure: ${best?.status}`);
    expect(best.result.new_price_minor).toBeGreaterThan(3_400);
    expect(best.profit.low).toBeGreaterThan(0);
    for (let p = 1; p <= PRICING.max_change_share * 100; p++) {
      for (const share of [-p / 100, p / 100]) {
        const r = comparePrices(thin, [{ kind: "share", share }], "shop").results[0]!;
        const profit = r.measures.profit;
        if (profit.status === "range") {
          expect(profit.range.low).toBeLessThanOrEqual(best.profit.low);
        }
      }
    }
  });
  it("says a price that could go either way is worth a try, never a sure thing", () => {
    const best = bestPrice(item(), "shop");
    if (best?.status !== "maybe") throw new Error(`not a maybe: ${best?.status}`);
    expect(best.profit.high).toBeGreaterThan(-best.profit.low);
  });
  it("says the same profit as the comparison says for that price", () => {
    const best = bestPrice(thin, "shop");
    if (best?.status !== "sure") throw new Error("not sure");
    expect(best.result.measures.profit).toMatchObject({ status: "range", range: best.profit });
  });
  it("leaves a price alone when no other earns noticeably more", () => {
    const best = bestPrice(item({ unit_cost: stated(980) }), "shop");
    expect(best).toMatchObject({ status: "keep" });
    if (best?.status !== "keep") return;
    expect(best.lowest_minor).toBeLessThan(3_400);
    expect(best.highest_minor).toBeGreaterThan(3_400);
  });
  it("asks for what is missing instead of guessing it", () => {
    expect(bestPrice(item({ unit_cost: null }), "shop")).toEqual({
      status: "missing",
      needs: ["unit_cost"],
    });
    expect(bestPrice(item({ unit_cost: null, volume: null }), "shop")).toEqual({
      status: "missing",
      needs: ["unit_cost", "volume"],
    });
    // A cost in another currency is never converted, so it is no cost here.
    expect(bestPrice(item({ unit_cost: stated(2_000, "HUF") }), "shop")?.status).toBe("missing");
    expect(bestPrice(item({ price: null }), "shop")).toBeNull();
  });
});

describe("the best of the prices compared", () => {
  const of = (i: PriceItemRaw, ...shares: number[]) =>
    comparePrices(
      i,
      shares.map((share) => ({ kind: "share", share })),
      "shop",
    ).results;
  it("marks the one that earns most, by the same reading as the advice", () => {
    const results = of(item(), -0.1, 0.05);
    expect(bestOf(item(), results)).toBe(results.find((r) => r.share > 0));
    const advice = bestPrice(item(), "shop");
    if (advice?.status !== "sure" && advice?.status !== "maybe") throw new Error("no advice");
    const withAdvice = of(item(), -0.1, 0.05, 0.1, advice.result.share);
    expect(bestOf(item(), withAdvice)?.new_price_minor).toBe(advice.result.new_price_minor);
  });
  it("marks none when none of them pays, or the cost isn't known", () => {
    expect(bestOf(item(), of(item(), -0.1, -0.2))).toBeNull();
    const bare = item({ unit_cost: null });
    expect(bestOf(bare, of(bare, 0.05))).toBeNull();
  });
});

describe("the thing to reprice first", () => {
  const inputs = (items: PriceItemRaw[]): PricingInputs => ({
    as_of: "2027-01-01",
    currency: "EUR",
    archetype: "shop",
    items,
    per_order_costs: [],
  });
  it("is the one with the most to gain", () => {
    const small = item({ key: "offer:small", volume: { ...item().volume!, value: 20 } });
    const fine = item({ key: "offer:fine", unit_cost: stated(980) });
    expect(firstItem(inputs([fine, small, item()]))?.key).toBe("offer:mug");
  });
  it("is nothing when no price has anything to gain, or it is sold in another currency", () => {
    expect(firstItem(inputs([item({ unit_cost: stated(980) })]))).toBeNull();
    const huf = item({
      currency: "HUF",
      price: stated(3_400, "HUF"),
      unit_cost: stated(2_000, "HUF"),
    });
    expect(firstItem(inputs([huf]))).toBeNull();
  });
});
