// W-6: which stretches a season warning is written for, and when a line is the
// same stretch. Pure: no database.

import { describe, expect, it } from "vitest";
import type { SeasonResult, Upcoming } from "./forecast";
import { sameSeasonStretch, seasonLine, stretchesToWarn } from "./warning-line";

const up = (over: Partial<Upcoming> & { kind?: "busy" | "quiet" } = {}): Upcoming => ({
  run: {
    kind: over.kind ?? "busy",
    start: "2025-12-15",
    end: "2025-12-28",
    weeks: 2,
    total: 0,
    index: over.kind === "quiet" ? 0.6 : 1.8,
    low: 1.6,
    high: 2,
  },
  starts_in_weeks: 3,
  starts_on: "2026-12-14",
  ends_on: "2026-12-27",
  in_progress: false,
  sentence: "",
  ...over,
});

const ready = (upcoming: Upcoming[]) => ({ status: "ready", upcoming }) as unknown as SeasonResult;

describe("the stretches a season warning is written for", () => {
  it("is a busy or a quiet stretch two to three weeks out", () => {
    const busy = up();
    const quiet = up({ kind: "quiet", starts_in_weeks: 2 });
    expect(stretchesToWarn(ready([busy, quiet]))).toEqual([busy, quiet]);
  });

  it("is none that is under way, too near or too far, or when there is no forecast", () => {
    expect(stretchesToWarn(ready([up({ in_progress: true, starts_in_weeks: 0 })]))).toEqual([]);
    expect(stretchesToWarn(ready([up({ starts_in_weeks: 1 })]))).toEqual([]);
    expect(stretchesToWarn(ready([up({ starts_in_weeks: 5 })]))).toEqual([]);
    expect(stretchesToWarn({ status: "no_data" })).toEqual([]);
  });
});

describe("the same stretch", () => {
  it("is a line of the same kind starting within three weeks", () => {
    expect(sameSeasonStretch(seasonLine(up()).meta, up())).toBe(true);
    expect(sameSeasonStretch({ run: "busy", starts_on: "2026-12-07" }, up())).toBe(true);
  });

  it("is not another kind, a start far off, or a line with no start", () => {
    expect(sameSeasonStretch({ run: "quiet", starts_on: "2026-12-14" }, up())).toBe(false);
    expect(sameSeasonStretch({ run: "busy", starts_on: "2026-10-01" }, up())).toBe(false);
    expect(sameSeasonStretch({ run: "busy" }, up())).toBe(false);
  });
});

describe("the line", () => {
  it("names the kind and carries no money figure, only last year's multiple", () => {
    const quiet = seasonLine(up({ kind: "quiet" })).detail;
    expect(quiet).toMatch(/^Quiet weeks ahead: /);
    expect(quiet).toContain("0.6×");
    expect(quiet).not.toMatch(/[€$£]|HUF|EUR/);
  });
});
