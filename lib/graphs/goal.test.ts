import { describe, expect, it } from "vitest";
import { windowStat } from "../trust/series";
import {
  GOAL_FIGURE,
  drawAhead,
  fitWeeks,
  goalFigure,
  levelOn,
  pickGoal,
  rolling,
  type GoalFigure,
  type GoalInputs,
} from "./goal";
import { addDays, mean, normal, rng, sorted } from "./maths";

const TODAY = "2026-06-01";
const YESTERDAY = addDays(TODAY, -1);

/** Daily values from weekly averages, the last week ending yesterday. */
function daily(weeks: readonly number[]): Map<string, number> {
  const out = new Map<string, number>();
  weeks.forEach((v, i) => {
    for (let d = 0; d < 7; d++) out.set(addDays(YESTERDAY, -(7 * (weeks.length - 1 - i) + d)), v);
  });
  return out;
}
const inputs = (over: Partial<GoalInputs["measure"]>, weeks: readonly number[]): GoalInputs => ({
  goal_id: "g1",
  measure: {
    metric: "revenue",
    direction: "increase",
    currency: "EUR",
    deadline: addDays(YESTERDAY, 70),
    target_per_30d: 1_000_000,
    ...over,
  },
  values: daily(weeks),
  today: TODAY,
  source: "Shopify",
});
function ready(x: GoalInputs, tries?: number): GoalFigure {
  const r = goalFigure(x, tries);
  if (r.status !== "ready") throw new Error(`${r.reason} ${r.have}/${r.need}`);
  return r.figure;
}
/** Sixteen weeks around `level` a day, seeded. */
const around = (level: number, growth = 0, noise = 0.05, n = 16, seed = 3) => {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) =>
    Math.round(level * (1 + growth * (i - n + 1) + noise * normal(r))),
  );
};

describe("how likely the goal is", () => {
  it("measures the level the way the goal itself is judged", () => {
    const values = daily(around(30_000));
    values.delete(addDays(YESTERDAY, -3));
    const stat = windowStat(
      { values, currency: "EUR", currencies: new Set(), providers: new Set() },
      addDays(TODAY, -28),
      YESTERDAY,
    );
    expect(Math.abs(levelOn(values, YESTERDAY)! - stat.mean_minor * 30)).toBeLessThanOrEqual(30);
    const f = ready({ ...inputs({}, []), values });
    expect(f.now).toBe(Math.round(levelOn(values, YESTERDAY)!));
    expect(f.past.at(-1)).toEqual({ day: YESTERDAY, v: f.now });
    for (const b of f.bands) expect(b[0]).toBe(f.now);
  });

  it("a worked example: four weeks of 1, 2, 3, 4, then 5 and 6", () => {
    const week = (i: number) => i + 4;
    expect(rolling(week, 0)).toBe(2.5);
    expect(rolling(week, 2)).toBe(4.5);
    // Half a week on: half of week 5, all of 4, 3 and 2, half of week 1.
    expect(rolling(week, 0.5)).toBe((2.5 + 4 + 3 + 2 + 0.5) / 4);
  });

  it("recovers a growth it was built with, and calls none where there is none", () => {
    const r = rng(9);
    const z = Array.from({ length: 24 }, (_, i) => 1 + 0.02 * (i - 23) + 0.03 * normal(r));
    const grows = fitWeeks(z, 0.015);
    expect(grows.clear).toBe(true);
    expect(grows.growth).toBeCloseTo(0.02, 2);
    const flat = fitWeeks(
      z.map((v, i) => v - 0.02 * (i - 23)),
      0.015,
    );
    expect(flat.clear).toBe(false);
    // Unclear growth leans neither way: the runs' middle stays at the level.
    const ends = sorted(Array.from({ length: 2000 }, () => drawAhead(flat, 12, r)[11]!));
    expect(ends[1000]!).toBeGreaterThan(0.93);
    expect(ends[1000]!).toBeLessThan(1.07);
  });

  it("says likely, unlikely and too close to call, for a rise and for a fall", () => {
    const weeks = around(33_333);
    const at = (target: number, direction: "increase" | "decrease") =>
      ready(inputs({ target_per_30d: target, direction }, weeks));
    const now = at(2_000_000, "increase").now;
    expect(at(Math.round(now * 1.6), "increase").case).toBe("unlikely");
    expect(at(Math.round(now * 0.4), "decrease").case).toBe("unlikely");
    expect(at(Math.round(now * 0.7), "increase").case).toBe("holding");
    expect(at(Math.round(now * 1.3), "decrease").case).toBe("holding");
    expect(at(now + 1, "increase").chance).toBeGreaterThan(0.3);
    expect(at(now + 1, "increase").chance).toBeLessThan(0.7);
    // Up and down split every run between them.
    const t = Math.round(now * 1.05);
    expect(at(t, "increase").chance! + at(t, "decrease").chance!).toBeCloseTo(1, 2);
    expect(ready(inputs({ target_per_30d: 1_080_000 }, around(33_333, 0.02, 0.03))).case).toBe(
      "likely",
    );
  });

  it("the chance is the share of the runs drawn, bands in order, and the same every time", () => {
    const x = inputs({ target_per_30d: 1_050_000 }, around(33_333));
    const f = ready(x);
    expect(f).toEqual(ready(x));
    expect(f.at.at(-1)).toBe(70);
    f.at.forEach((_, k) =>
      f.bands.forEach((b, i) => expect(b[k]!).toBeGreaterThanOrEqual(f.bands[i - 1]?.[k] ?? 0)),
    );
    const mid = f.bands[GOAL_FIGURE.quantiles.indexOf(0.5)]!.at(-1)!;
    expect(f.chance! >= 0.5).toBe(mid >= f.target);
    expect(JSON.stringify(f).length).toBeLessThan(40_000);
    expect(f.paths.flat().every(Number.isSafeInteger)).toBe(true);
  });

  it("weeks of nothing are weeks measured: it asks for figures above zero, not for more weeks", () => {
    expect(goalFigure(inputs({}, new Array<number>(20).fill(0)))).toMatchObject({
      status: "not_yet",
      reason: "zero",
    });
  });

  it("needs eight measured weeks, and more for a deadline further off", () => {
    expect(goalFigure(inputs({}, around(30_000, 0, 0.05, 7)))).toEqual({
      status: "not_yet",
      reason: "weeks",
      have: 7,
      need: 8,
    });
    const eight = around(30_000, 0, 0.05, 8);
    expect(goalFigure(inputs({}, eight)).status).toBe("ready");
    expect(goalFigure(inputs({ deadline: addDays(YESTERDAY, 7 * 30) }, eight))).toEqual({
      status: "not_yet",
      reason: "long",
      have: 8,
      need: 15,
    });
  });

  it("a deadline behind us is measured, not guessed", () => {
    const weeks = around(33_333);
    const deadline = addDays(TODAY, -10);
    const level = levelOn(daily(weeks), deadline)!;
    const hit = ready(inputs({ deadline, target_per_30d: Math.floor(level) }, weeks));
    expect(hit).toMatchObject({ case: "past_hit", chance: null, bands: [], from: deadline });
    const missed = ready(inputs({ deadline, target_per_30d: Math.ceil(level) + 1 }, weeks));
    expect(missed.case).toBe("past_missed");
  });

  it("doesn't take Christmas for growth once a year is measured", () => {
    // Quiet all year at 30,000 a day, twice that for the last eight weeks, and the same a year before.
    const r = rng(4);
    const year = Array.from({ length: 64 }, (_, i) =>
      Math.round(((i + 52 - 64 + 8) % 52 < 8 ? 60_000 : 30_000) * (1 + 0.04 * normal(r))),
    );
    const goal = { target_per_30d: 1_350_000, deadline: addDays(YESTERDAY, 84) };
    const whole = ready(inputs(goal, year));
    expect(whole.yearly).toBe(true);
    // Past the goal in December, and not likely to be there in a quiet month.
    expect(whole.case).toBe("slipping");
    expect(whole.chance).toBeLessThan(0.1);
    // The middle comes back to a quiet month: 900,000.
    const middle = whole.bands[GOAL_FIGURE.quantiles.indexOf(0.5)]!.at(-1)!;
    expect(Math.abs(middle / 900_000 - 1)).toBeLessThan(0.07);
    // The same weeks without the year before them can't know it.
    const part = ready(inputs(goal, year.slice(-26)));
    expect(part.yearly).toBe(false);
    expect(part.chance).toBeGreaterThan(3 * whole.chance!);
  });

  it("is honest: of the goals given about 65%, about 65% are reached", () => {
    const r = rng(20);
    const given: { chance: number; reached: boolean }[] = [];
    for (let b = 0; b < 700; b++) {
      const had = 10 + Math.floor(r() * 14);
      const ahead = 4 + Math.floor(r() * 10);
      const growth = 0.009 * normal(r);
      const noise = 0.03 + 0.06 * r();
      const wander = noise * 0.35 * r();
      let level = 1;
      const weeks = Array.from({ length: had + ahead }, () => {
        level = Math.max(0.05, level + growth + wander * normal(r));
        return 30_000 * Math.max(0, level + noise * normal(r));
      });
      const end = mean(weeks.slice(-4)) * 30;
      const target = Math.round(mean(weeks.slice(had - 4, had)) * 30 * (1 + 0.1 * normal(r)));
      const direction = r() < 0.5 ? "increase" : "decrease";
      const f = ready(
        {
          ...inputs(
            { target_per_30d: target, direction, deadline: addDays(YESTERDAY, ahead * 7) },
            weeks.slice(0, had),
          ),
          goal_id: `g${b}`,
        },
        120,
      );
      given.push({
        chance: f.chance!,
        reached: direction === "increase" ? end >= target : end <= target,
      });
    }
    const between = (lo: number, hi: number) => {
      const g = given.filter((x) => x.chance >= lo && x.chance < hi);
      return {
        n: g.length,
        said: mean(g.map((x) => x.chance)),
        came: g.filter((x) => x.reached).length / g.length,
      };
    };
    const around65 = between(0.5, 0.8);
    expect(around65.n).toBeGreaterThan(100);
    expect(Math.abs(around65.said - 0.65)).toBeLessThan(0.03);
    expect(Math.abs(around65.came - around65.said)).toBeLessThan(0.1);
    for (const g of [between(0, 0.2), between(0.2, 0.5), between(0.8, 1.01)])
      expect(Math.abs(g.came - g.said)).toBeLessThan(0.1);
  }, 20_000);
});

describe("which goal", () => {
  const goals = [
    { goal_id: "past", deadline: "2026-05-01" },
    { goal_id: "far", deadline: "2026-12-01" },
    { goal_id: "near", deadline: "2026-07-01" },
  ];
  it("the nearest deadline still open, or the one asked for", () => {
    expect(pickGoal(goals, TODAY)!.goal_id).toBe("near");
    expect(pickGoal(goals, TODAY, "far")!.goal_id).toBe("far");
    expect(pickGoal(goals, TODAY, "a product")!.goal_id).toBe("near");
  });
  it("the latest one passed when none is open, and nothing without goals", () => {
    expect(pickGoal([goals[0]!], TODAY)!.goal_id).toBe("past");
    expect(pickGoal([], TODAY)).toBeNull();
  });
});
