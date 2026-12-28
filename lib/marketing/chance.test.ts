// The lines a test is called by, against the exact chances (chance.ts).

import { describe, expect, it } from "vitest";
import { CHANCE_AT_MOST, atMost, callLines, closeTwice, stopBelow } from "./chance";
import type { PlanInputs } from "./plan";
import { PLAN, setTest } from "./plan";
import { verdictOf } from "./result";
import type { PlanTest } from "./types";

const usualOf = (monthly: number) => (monthly * PLAN.four_weeks.of) / PLAN.four_weeks.in;

/** How often a test with these lines ends each way when orders stay as usual. */
function ends(test: Pick<PlanTest, "pass_at_least" | "stop_below">, usual: number) {
  const out = { keep: 0, change: 0, stop: 0 };
  const most = Math.ceil(usual + 12 * Math.sqrt(usual) + 20);
  for (let n = 0; n <= most; n++) {
    const verdict = verdictOf(test, n);
    out[verdict] += atMost(usual, n) - atMost(usual, n - 1);
  }
  return out;
}

describe("the chance of a number of orders", () => {
  it("is the exact Poisson sum", () => {
    // By hand, usual 2: e^-2 = 0.135335; none, one and two are 1 + 2 + 2 of it.
    expect(atMost(2, 0)).toBeCloseTo(0.135335, 6);
    expect(atMost(2, 2)).toBeCloseTo(0.676676, 6);
    expect(atMost(2, -1)).toBe(0);
    expect(atMost(0, 0)).toBe(1);
  });
  it("holds where e to the minus usual is too small for a computer to write", () => {
    expect(Math.exp(-2_000)).toBe(0);
    expect(atMost(2_000, 2_000)).toBeCloseTo(0.506, 3);
  });
});

describe("the lines", () => {
  it("are the nearest that chance alone reaches at most one time in ten", () => {
    const known: [usual: number, pass: number, fall: number | null][] = [
      [1, 3, null],
      [2, 5, null], // none at all still comes in 14 of 100
      [3, 6, 0],
      [5, 9, 1],
      [10, 15, 5], // 15 or more: 8.3 of 100; 14 or more: 13.6
      [20, 27, 13], // 13 or fewer: 6.6 of 100; 14 or fewer: 10.5
    ];
    for (const [usual, pass, fall] of known) expect(callLines(usual)).toEqual({ pass, fall });
    for (const usual of [0.3, 4.2, 9.2, 18.4, 27.6, 92.1, 1_500]) {
      const { pass, fall } = callLines(usual);
      expect(1 - atMost(usual, pass - 1)).toBeLessThanOrEqual(CHANCE_AT_MOST);
      expect(1 - atMost(usual, pass - 2)).toBeGreaterThan(CHANCE_AT_MOST);
      if (fall !== null) expect(atMost(usual, fall)).toBeLessThanOrEqual(CHANCE_AT_MOST);
      expect(atMost(usual, (fall ?? -1) + 1)).toBeGreaterThan(CHANCE_AT_MOST);
    }
  });
  it("match the figures the plan was agreed on, by orders a month", () => {
    const at = (monthly: number) => {
      const { pass, fall } = callLines(usualOf(monthly));
      return [pass, fall];
    };
    expect([10, 20, 30, 50, 100].map(at)).toEqual([
      [14, 4],
      [25, 12],
      [35, 20],
      [56, 36],
      [105, 79],
    ]);
  });
  it("with no orders yet, the first one is enough and none is no worse", () => {
    for (const usual of [0, -1, Number.NaN]) {
      expect(callLines(usual)).toEqual({ pass: 1, fall: null });
      expect(stopBelow(usual)).toBe(0);
    }
  });
});

describe("with nothing changed", () => {
  const plan = (monthly: number) =>
    setTest(
      {
        orders_monthly: { value: monthly, key: "k", measured: true },
        has_sales: true,
        last: null,
      } as unknown as PlanInputs,
      {
        from: "2026-12-28",
        to: "2027-01-24",
        offer: {
          value: { offer_id: "a", name: "Mug", way: "as_it_is" },
          because: [],
        },
        channels: {
          value: { main: { channel: "x", name: "X", per_week: 2 }, second: null, leave: [] },
          because: [],
        },
        money: null,
      },
    )!.value;

  it("'stop' and 'it worked' each come at most one time in ten, at every size of shop", () => {
    for (const monthly of [1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 75, 100, 250, 400, 1_000]) {
      const { keep, change, stop } = ends(plan(monthly), usualOf(monthly));
      expect(stop, `stop at ${monthly}`).toBeLessThanOrEqual(CHANCE_AT_MOST);
      expect(keep, `keep at ${monthly}`).toBeLessThanOrEqual(CHANCE_AT_MOST + 1e-9);
      expect(keep + change + stop).toBeCloseTo(1, 6);
    }
  });
  it("the lines before these said 'stop' about half the time", () => {
    for (const monthly of [10, 20, 30, 50, 100]) {
      const usual = usualOf(monthly);
      const before = { pass_at_least: Math.ceil(usual * 1.2), stop_below: Math.ceil(usual) };
      expect(ends(before, usual).stop).toBeGreaterThan(0.45);
    }
  });
  it("an ad that pays its budget back is stopped at most one time in ten", () => {
    for (const orders of [1, 2, 3, 4, 5]) {
      const now = { pass_at_least: orders, stop_below: stopBelow(orders) };
      expect(ends(now, orders).stop).toBeLessThanOrEqual(CHANCE_AT_MOST);
    }
    // Stopping under half of the five a full budget needs did so in 12 of 100.
    const before = { pass_at_least: 5, stop_below: 3 };
    expect(ends(before, 5).stop).toBeCloseTo(0.1247, 4);
  });
});

describe("a second test too close to call", () => {
  it("is told from one that fell clearly short", () => {
    const again = { stop_below: 3, again: true as const };
    expect(closeTwice(again, { orders: 4, verdict: "stop" })).toBe(true);
    expect(closeTwice(again, { orders: 2, verdict: "stop" })).toBe(false);
    expect(closeTwice(again, { orders: 9, verdict: "keep" })).toBe(false);
    expect(closeTwice({ stop_below: 3 }, { orders: 2, verdict: "stop" })).toBe(false);
    expect(closeTwice(again, { orders: null, verdict: "not_run" })).toBe(false);
  });
});
