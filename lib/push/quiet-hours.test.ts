// TASKS-TEDI 80: what two chosen hours mean, what is not two hours, and that
// the beat which sends what waited really runs every hour.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_QUIET,
  HOURS,
  hasQuiet,
  hourText,
  isQuietHour,
  leavesRoom,
  parseQuiet,
} from "./quiet-hours";

const quietOf = (from: number, until: number) =>
  HOURS.filter((h) => isQuietHour(h, { from, until }));

describe("the quiet hours", () => {
  it("run over midnight, inside a day, or not at all", () => {
    expect(quietOf(21, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 21, 22, 23]);
    expect(quietOf(1, 6)).toEqual([1, 2, 3, 4, 5]);
    expect(quietOf(22, 0)).toEqual([22, 23]);
    expect(quietOf(9, 9)).toEqual([]);
    expect(hasQuiet({ from: 9, until: 9 })).toBe(false);
    expect(hasQuiet(DEFAULT_QUIET)).toBe(true);
  });

  it("take two whole hours and nothing else", () => {
    expect(parseQuiet(0, 23)).toEqual({ from: 0, until: 23 });
    for (const bad of [24, -1, 7.5, NaN, "7", null, undefined, true, [7], {}]) {
      expect(parseQuiet(bad, 8), String(bad)).toBeNull();
      expect(parseQuiet(21, bad), String(bad)).toBeNull();
    }
  });

  it("leave at least two hours open, or none is quiet", () => {
    for (const from of HOURS) {
      for (const until of HOURS) {
        const open = 24 - quietOf(from, until).length;
        expect(leavesRoom({ from, until }), `${from} to ${until}`).toBe(open >= 2);
      }
    }
    expect(leavesRoom({ from: 7, until: 6 })).toBe(false);
    expect(leavesRoom({ from: 0, until: 23 })).toBe(false);
    expect(leavesRoom({ from: 8, until: 6 })).toBe(true);
  });

  it("are written as a clock shows them", () => {
    expect([hourText(8), hourText(21), hourText(0)]).toEqual(["08:00", "21:00", "00:00"]);
  });
});

describe("the beat that sends what waited", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    crons: { path: string; schedule: string }[];
  };
  const beats = crons.filter((c) => c.path === "/api/cron/push-held").map((c) => c.schedule);

  it("runs in every hour of the day, each entry once a day (all Vercel Hobby takes)", () => {
    expect(beats).toEqual(HOURS.map((h) => `0 ${h} * * *`));
    expect(crons.length).toBeLessThanOrEqual(100);
  });
});
