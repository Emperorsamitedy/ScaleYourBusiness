// Ad spend: the curve is recovered from days made with a known one, the best
// spend is where the next unit only just pays, and each sentence is said only
// when most of the runs agree with it.

import { describe, expect, it } from "vitest";
import {
  type AdDay,
  type AdsFigure,
  adsFigure,
  bestOf,
  curveAt,
  fitCurve,
  levelsOf,
  slopeAt,
  stepUnit,
} from "./ads";
import { addDays, normal, rng } from "./maths";

const TODAY = "2026-12-28";
/** Days at the spends given in turn, back by the curve with `noise`; the last week at `now`. */
function made(
  c: { a: number; k: number },
  spends: readonly number[],
  now: number,
  noise = 0.12,
  n = 90,
  last = 1,
  seed = 7,
): AdDay[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const spend = i < 7 ? now : spends[i % spends.length]!;
    return {
      date: addDays(TODAY, -i - last),
      spend_minor: spend,
      value_minor: Math.round(Math.max(0, curveAt(c, spend) * (1 + noise * normal(r)))),
    };
  });
}
const LEVELS = [1_000, 1_800, 2_600, 3_600, 5_000, 6_600];
/** Two and a half back for each of the first units; a sale keeps 46.5% (2.15 needed). */
const TRUE = { a: 15_000, k: 2_600 };
const args = { currency: "EUR", margin_bp: 4_651, today: TODAY, platforms: ["Meta"] };
const of = (days: AdDay[], over: Partial<typeof args> = {}) =>
  adsFigure(days, { ...args, ...over }) as AdsFigure;

describe("the best spend, by hand", () => {
  it("a = €200, k = €50, half margin: the first €1 brings €4, €2 is needed, so 50 × ln 2 = €34.66", () => {
    const c = { a: 20_000, k: 5_000 };
    expect(bestOf(c, 2)).toBeCloseTo(3_465.7, 1);
    expect(slopeAt(c, bestOf(c, 2))).toBeCloseTo(2, 9);
    // One where the first unit doesn't pay has none.
    expect(bestOf(c, 4)).toBe(0);
    expect(bestOf(c, 5)).toBe(0);
  });

  it("the fit gives back the curve the days were made with", () => {
    const exact = LEVELS.map((x): [number, number] => [x, curveAt(TRUE, x)]);
    const c = fitCurve(exact);
    expect(c.k / TRUE.k).toBeCloseTo(1, 1);
    expect(c.a / TRUE.a).toBeCloseTo(1, 1);
    const truth = bestOf(TRUE, 10_000 / 4_651);
    let inside = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const f = of(made(TRUE, LEVELS, 5_100, 0.2, 90, 1, seed));
      expect(Math.abs(f.best!.minor / truth - 1)).toBeLessThan(0.35);
      if (f.best!.low <= truth && truth <= f.best!.high) inside += 1;
    }
    // The middle four fifths of the runs hold the truth about four times in five.
    expect(inside).toBeGreaterThanOrEqual(16);
  });
});

describe("the sentence follows from the sum", () => {
  it("spend above the range of best spends: less; below it: more; close to the best or inside it: about right", () => {
    expect(of(made(TRUE, LEVELS, 6_000)).variant).toBe("less");
    expect(of(made(TRUE, LEVELS, 1_200)).variant).toBe("more");
    expect(of(made(TRUE, LEVELS, 2_560)).variant).toBe("right");
  });

  it("still paying at the most ever spent: at least the careful end of the range, never past what was tried", () => {
    const f = of(made({ a: 200_000, k: 30_000 }, LEVELS, 2_000));
    expect(f.variant).toBe("atLeast");
    expect(f.best!.minor).toBe(f.best!.low);
    expect(f.best!.minor).toBeLessThanOrEqual(f.tried_minor);
    expect(bestOf(f, f.need)).toBeGreaterThan(f.best!.minor);
  });

  it("a best spend just under the most ever tried is hardly ever said to be higher than it is", () => {
    // The best is 4,839 a day; days of up to 5,000 were tried.
    const true_ = { a: 30_000, k: 3_500 };
    const tried = [1_000, 1_800, 2_600, 3_600, 5_000];
    const truth = bestOf(true_, 10_000 / 4_651);
    expect(truth).toBeLessThan(5_000);
    let over = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const f = adsFigure(made(true_, tried, 1_200, 0.35, 90, 1, seed), args);
      if ("reason" in f || f.variant !== "atLeast") continue;
      if (f.best!.minor > truth) over += 1;
    }
    expect(over).toBeLessThanOrEqual(4);
  });

  it("the first unit never pays: every level loses, and there is no best spend", () => {
    const f = of(made({ a: 4_000, k: 3_000 }, LEVELS, 3_000));
    expect(f.variant).toBe("loses");
    expect(f.best).toBeNull();
    expect(slopeAt(f, 0)).toBeLessThan(f.need);
  });

  it("days too uneven to tell whether ads pay at all say nothing", () => {
    expect(adsFigure(made({ a: 7_000, k: 3_000 }, LEVELS, 3_000, 0.4), args)).toEqual({
      reason: "clear",
    });
  });
});

describe("what it needs", () => {
  it("56 settled days; the newest three are still collecting sales and don't count", () => {
    expect(adsFigure(made(TRUE, LEVELS, 5_000, 0.1, 58), args)).toEqual({
      reason: "days",
      have: 55,
      need: 56,
    });
    expect(of(made(TRUE, LEVELS, 5_000, 0.1, 59)).days).toHaveLength(56);
  });

  it("four clearly different levels, each tried on three days", () => {
    expect(levelsOf([1_000, 1_000, 1_000, 1_100, 1_190])).toBe(1);
    expect(levelsOf([1_000, 1_000, 1_000, 1_200, 1_200, 1_200])).toBe(2);
    expect(levelsOf([1_000, 1_000, 1_000, 1_200, 1_200])).toBe(1);
    expect(adsFigure(made(TRUE, [2_000, 5_000], 5_000), args)).toEqual({
      reason: "levels",
      have: 2,
      need: 4,
    });
  });

  it("ads switched off for more than two weeks have no 'you'", () => {
    expect(adsFigure(made(TRUE, LEVELS, 5_000, 0.1, 90, 15), args)).toEqual({ reason: "off" });
    expect(of(made(TRUE, LEVELS, 5_000, 0.1, 90, 14)).now_minor).toBe(5_000);
  });
});

it("the same days give the same figure, and it stays small", () => {
  const f = of(made(TRUE, LEVELS, 5_100, 0.12, 120));
  expect(of(made(TRUE, LEVELS, 5_100, 0.12, 120))).toEqual(f);
  expect(JSON.stringify(f).length).toBeLessThan(10_000);
});

it("the unit is a small step beside a day's spend", () => {
  expect(stepUnit(5_100, "EUR")).toBe(100);
  expect(stepUnit(60_000, "EUR")).toBe(1_000);
  expect(stepUnit(2_000_000, "HUF")).toBe(100_000);
  expect(stepUnit(5_000, "JPY")).toBe(100);
});
