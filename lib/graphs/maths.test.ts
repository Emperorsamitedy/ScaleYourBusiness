import { describe, expect, it } from "vitest";
import {
  addDays,
  daysApart,
  density,
  median,
  normal,
  pick,
  quantile,
  rng,
  seedOf,
  weekdayOf,
} from "./maths";
import { FIGURE_KEYS, keysOf } from "./kinds";

describe("the figures' shared arithmetic", () => {
  it("draws the same numbers from the same seed, and others from another", () => {
    const a = rng(7);
    const b = rng(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(rng(8)()).not.toBe(first[0]);
    expect(seedOf("mug")).not.toBe(seedOf("cup"));
  });
  it("draws normals around 0 with a spread of 1", () => {
    const r = rng(3);
    const xs = Array.from({ length: 20_000 }, () => normal(r));
    const m = xs.reduce((s, x) => s + x, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length);
    expect(Math.abs(m)).toBeLessThan(0.03);
    expect(Math.abs(sd - 1)).toBeLessThan(0.03);
  });
  it("reads quantiles between neighbours, and none from nothing", () => {
    expect(quantile([0, 10], 0.25)).toBe(2.5);
    expect(median([3, 1, 2])).toBe(2);
    expect(quantile([], 0.5)).toBeNaN();
  });
  it("picks only what it was given", () => {
    const r = rng(1);
    for (let i = 0; i < 50; i++) expect([1, 2]).toContain(pick([1, 2], r));
  });
  it("outlines with a peak of 1", () => {
    expect(Math.max(...density([1, 1, 5], [0, 1, 2, 5], 0.5))).toBe(1);
  });
  it("counts days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysApart("2026-12-28", "2027-01-04")).toBe(7);
    expect(weekdayOf("2026-12-28")).toBe(0);
  });
  it("reads the asked figures, ignoring what it doesn't know", () => {
    expect(keysOf("cash,nope,cash,map")).toEqual(["cash", "map"]);
    expect(keysOf(null)).toEqual([...FIGURE_KEYS]);
    expect(keysOf("nope")).toEqual([]);
  });
});
