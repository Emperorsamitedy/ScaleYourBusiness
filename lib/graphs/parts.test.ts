import { describe, expect, it } from "vitest";
import { addDays, normal, rng, weekdayOf } from "./maths";
import { PARTS_FIGURE, partsFigure, smooth, type PartsVerdict } from "./parts";

const TODAY = "2026-12-28";
const series = (n: number, of: (i: number, day: string) => number | null, today = TODAY) => {
  const m = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const day = addDays(today, i - n);
    const v = of(i, day);
    if (v !== null) m.set(day, Math.round(v));
  }
  return m;
};
const ready = (m: Map<string, number>) => {
  const r = partsFigure(m, TODAY);
  if (r.status !== "ready") throw Error(r.reason);
  return r.figure;
};
const WEEK = [0.8, 0.8, 0.85, 1, 1.2, 1.4, 0.95];
const noisy = (n: number, growth: number, noise: number, seed: number) => {
  const r = rng(seed);
  return series(n, (i, day) =>
    Math.max(
      0,
      50_000 * (1 + (growth * i) / (n - 1)) * WEEK[weekdayOf(day)]! * (1 + noise * normal(r)),
    ),
  );
};

describe("sales taken apart", () => {
  it("the three pieces add up to every day's sales exactly", () => {
    for (const seed of [1, 2, 3]) {
      const f = ready(noisy(182, 0.4, 0.4, seed));
      f.sales.forEach((v, i) =>
        expect(f.growth[i]! + (f.rhythm[i] ?? 0) + (f.surprise[i] ?? 0)).toBe(v),
      );
      expect([...f.growth, ...f.rhythm, ...f.surprise, ...f.band].every(Number.isSafeInteger)).toBe(
        true,
      );
    }
  });

  it("worked by hand: a level of 100 with Saturday double and Sunday nothing", () => {
    // The average day is 100: five days of 100, one of 200, one of 0.
    const f = ready(
      series(84, (_, day) => [100, 100, 100, 100, 100, 200, 0][weekdayOf(day)]! * 100),
    );
    f.sales.forEach((_, i) => {
      expect(f.growth[i]).toBe(10_000);
      expect(f.rhythm[i]).toBe([0, 0, 0, 0, 0, 10_000, -10_000][weekdayOf(addDays(f.from, i))]);
      expect(f.surprise[i]).toBe(0);
    });
    expect(f.odd).toEqual([]);
    expect(f.verdict).toBe("steady");
    expect(f.change!.share).toBeCloseTo(0, 6);
  });

  it("a straight line comes back as itself, and one wild day doesn't bend it", () => {
    const pts = Array.from({ length: 80 }, (_, i) => [i, 100 + 2 * i] as [number, number]);
    const clean = smooth(pts, 80).line;
    pts.forEach(([i, v]) => expect(clean[i]).toBeCloseTo(v, 6));
    const wild = pts.map(([i, v], k) => [i, k === 40 ? v * 20 : v] as [number, number]);
    smooth(wild, 80).line.forEach((v, i) => expect(Math.abs(v - (100 + 2 * i))).toBeLessThan(3));
  });

  it("recovers the growth it was given, inside its own margin", () => {
    let inside = 0;
    for (let s = 0; s < 40; s++) {
      const f = ready(noisy(182, 0.5, 0.15, 100 + s));
      expect(f.verdict).toBe("grew");
      if (f.change!.low <= 0.5 && f.change!.high >= 0.5) inside++;
    }
    expect(inside).toBeGreaterThanOrEqual(35);
  });

  it("noise alone is not growth: a flat business is seldom said to have moved", () => {
    let moved = 0;
    for (let s = 0; s < 60; s++)
      if (["grew", "fell"].includes(ready(noisy(182, 0, 0.3, 500 + s)).verdict)) moved++;
    expect(moved).toBeLessThanOrEqual(7);
  });

  it("each headline has its case", () => {
    const of = (n: number, g: number, noise: number): PartsVerdict =>
      ready(noisy(n, g, noise, 7)).verdict;
    expect(of(182, 0.6, 0.1)).toBe("grew");
    expect(of(182, -0.4, 0.1)).toBe("fell");
    expect(of(182, 0, 0.05)).toBe("steady");
    expect(of(100, 0, 0.6)).toBe("unclear");
    expect(of(60, 0.6, 0.1)).toBe("early");
    expect(ready(noisy(60, 0.6, 0.1, 7)).change).toBeNull();
  });

  it("rings the days outside the band and no others", () => {
    const m = noisy(182, 0.1, 0.05, 3);
    const spike = addDays(TODAY, -50);
    const drop = addDays(TODAY, -20);
    m.set(spike, 200_000);
    m.set(drop, 2_000);
    const f = ready(m);
    const at = (d: string) => f.sales.findIndex((_, i) => addDays(f.from, i) === d);
    expect(f.odd).toContain(at(spike));
    expect(f.odd).toContain(at(drop));
    f.surprise.forEach((v, i) =>
      expect(f.odd.includes(i)).toBe(v !== null && Math.abs(v) > f.band[i]!),
    );
  });

  it("waits for eight full weeks, sales on most days and fresh figures", () => {
    const flat = (n: number) => series(n, () => 100);
    expect(partsFigure(flat(55), TODAY)).toEqual({
      status: "not_yet",
      reason: "weeks",
      have: 7,
      need: PARTS_FIGURE.min_weeks,
    });
    expect(partsFigure(flat(56), TODAY).status).toBe("ready");
    expect(partsFigure(new Map(), TODAY)).toMatchObject({ reason: "weeks", have: 0 });
    expect(
      partsFigure(
        series(100, (i) => (i % 3 === 0 ? 500 : 0)),
        TODAY,
      ),
    ).toMatchObject({ reason: "sparse" });
    expect(
      partsFigure(
        series(100, () => 100, addDays(TODAY, -20)),
        TODAY,
      ),
    ).toMatchObject({ reason: "stale" });
  });

  it("a day not measured stays unknown; days before the first sale are left off", () => {
    const f = ready(series(120, (i, day) => (i < 20 ? 0 : weekdayOf(day) === 6 ? null : 1_000)));
    expect(f.from).toBe(addDays(TODAY, -100));
    f.sales.forEach((v, i) => {
      expect(v === null).toBe(weekdayOf(addDays(f.from, i)) === 6);
      if (v === null) expect(f.surprise[i]).toBeNull();
    });
  });
});
