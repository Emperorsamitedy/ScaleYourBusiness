import { describe, expect, it } from "vitest";
import { measuredResult, testDays, testDue, verdictOf } from "./result";
import type { PlanTest } from "./types";

const body = (over: Partial<PlanTest> = {}) => ({
  from: "2027-01-04",
  test: {
    value: {
      what: "one_ad",
      values: {},
      measure: "orders" as const,
      pass_at_least: 5,
      stop_below: 3,
      read_on: "2027-01-08",
      ...over,
    },
    because: [],
  },
});
const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"];
const each = (n: number, on = days) => new Map(on.map((d) => [d, n]));
const none = { orders: null, ad_orders: null, ad_spend: null, ads_before: false };

describe("reading a plan's test", () => {
  it("compares with the lines set before it started", () => {
    const at = (n: number) => verdictOf({ pass_at_least: 5, stop_below: 3 }, n);
    expect([5, 9, 4, 3, 2, 0].map(at)).toEqual([
      "keep",
      "keep",
      "change",
      "change",
      "stop",
      "stop",
    ]);
    // On a second try, set before it started, between them is a stop as well.
    const second = (n: number) => verdictOf({ pass_at_least: 5, stop_below: 3, again: true }, n);
    expect([5, 4, 3, 2].map(second)).toEqual(["keep", "stop", "stop", "stop"]);
    // A plan stored with lines that meet keeps them: nothing stands between.
    expect(verdictOf({ pass_at_least: 1, stop_below: 1 }, 0)).toBe("stop");
  });
  it("counts the days before the reading, and is due on that day, once", () => {
    expect(testDays(body())).toEqual(days);
    expect(testDue(body(), null, "2027-01-07")).toBe(false);
    expect(testDue(body(), null, "2027-01-08")).toBe(true);
    expect(testDue(body(), { orders: 1, verdict: "stop", source: "owner" }, "2027-01-09")).toBe(
      false,
    );
    expect(testDue({ test: null }, null, "2027-01-08")).toBe(false);
  });
  it("adds up the business's orders only when every day was counted", () => {
    const channel = body({ what: "main_channel" });
    expect(measuredResult(channel, { ...none, orders: each(1) })).toEqual({
      orders: 4,
      verdict: "change",
      source: "measured",
    });
    expect(measuredResult(channel, { ...none, orders: each(1, days.slice(1)) })).toBeNull();
    expect(measuredResult(channel, none)).toBeNull();
  });
  it("reads an ad from its own orders, never from one that ran before it", () => {
    const ran = { ...none, ad_spend: each(500), ad_orders: each(2) };
    expect(measuredResult(body(), ran)?.verdict).toBe("keep");
    expect(measuredResult(body(), { ...ran, ads_before: true })).toBeNull();
    expect(measuredResult(body(), { ...ran, ad_orders: null })).toBeNull();
    // Nothing was spent, so there was no ad: that isn't a failed one.
    expect(measuredResult(body(), { ...ran, ad_spend: each(0) })).toEqual({
      orders: null,
      verdict: "not_run",
      source: "measured",
    });
  });
});
