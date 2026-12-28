// Whether an ad's result could be chance: worked by hand, both sides of the line.

import { describe, expect, it } from "vitest";
import { AD_CHANCE, atMost, couldBeChance, lnGamma, ordersToPay } from "./chance";

describe("the arithmetic", () => {
  it("ln Γ gives the factorials", () => {
    expect(lnGamma(1)).toBeCloseTo(0, 9);
    expect(lnGamma(6)).toBeCloseTo(Math.log(120), 8);
    expect(lnGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 8);
  });

  it("atMost is the Poisson sum: two or fewer where three are expected is e^-3 × 8.5 = 42%", () => {
    expect(atMost(2, 3)).toBeCloseTo(Math.exp(-3) * (1 + 3 + 4.5), 9);
    expect(atMost(-1, 3)).toBe(0);
    expect(atMost(0, 0)).toBe(1);
    expect(atMost(1_000, 1_000)).toBeGreaterThan(0.5);
    expect(atMost(1_000, 1_000)).toBeLessThan(0.52);
  });
});

describe("the orders that would have paid for the ad", () => {
  it("€300 spent, orders of €60 at a half margin: €30 kept of each, so ten", () => {
    const w = { spend_minor: 30_000, value_minor: 24_000, orders: 4 };
    expect(ordersToPay(w, 5_000)).toBeCloseTo(10, 9);
  });

  it("can't be told without orders measured, an order's worth, or a margin", () => {
    expect(ordersToPay({ spend_minor: 1, value_minor: 1, orders: null }, 5_000)).toBeNull();
    expect(ordersToPay({ spend_minor: 1, value_minor: 0, orders: 0 }, 5_000)).toBeNull();
    expect(ordersToPay({ spend_minor: 1, value_minor: 5, orders: 0 }, 5_000, 100)).toBeNull();
    expect(ordersToPay({ spend_minor: 1, value_minor: 5, orders: 1 }, 0)).toBeNull();
    // None of its own: counted in the account's average order.
    expect(ordersToPay({ spend_minor: 600, value_minor: 0, orders: 0 }, 5_000, 400)).toBe(3);
  });
});

describe(`the rule: more often than ${AD_CHANCE.at_most} of the time is chance`, () => {
  // Orders of €60 at a half margin: €30 kept of each.
  const w = (orders: number, pays: number) => ({
    spend_minor: pays * 3_000,
    value_minor: orders * 6_000,
    orders,
  });

  it("a loss: 4 of the 10 it needed is news (3%), 6 of 10 is not (13%)", () => {
    expect(couldBeChance(w(4, 10), "loses", 5_000)).toBe(false);
    expect(couldBeChance(w(6, 10), "loses", 5_000)).toBe(true);
  });

  it("a win: 16 where 10 pay for it is news (5%), 13 is not (21%)", () => {
    expect(couldBeChance(w(16, 10), "wins", 5_000)).toBe(false);
    expect(couldBeChance(w(13, 10), "wins", 5_000)).toBe(true);
  });

  it("no order at all: news once three were needed (5%), not while two were (14%)", () => {
    const none = (pays: number) => ({ spend_minor: pays * 3_000, value_minor: 0, orders: 0 });
    expect(couldBeChance(none(3), "loses", 5_000, 6_000)).toBe(false);
    expect(couldBeChance(none(2), "loses", 5_000, 6_000)).toBe(true);
  });

  it("orders not measured: never called chance, the money alone decides", () => {
    expect(couldBeChance({ ...w(6, 10), orders: null }, "loses", 5_000)).toBe(false);
  });
});
