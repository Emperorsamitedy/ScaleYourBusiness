// What the Posts screen says before a post exists (2026-11-30): last year's
// busy run whose weeks are under way or ahead, the quiet run after it, and
// the offers measured selling most.

import { describe, expect, it } from "vitest";
import type { SeasonRun } from "../seasons/forecast";
import { pickRuns, topSellers } from "./context-rules";

const run = (kind: "busy" | "quiet", start: string, end: string): SeasonRun =>
  ({
    kind,
    start,
    end,
    weeks: 4,
    total: 1,
    index: kind === "busy" ? 1.9 : 0.7,
    low: 1,
    high: 1,
  }) as SeasonRun;

describe("the season around the posts", () => {
  const runs = [
    run("busy", "2025-11-24", "2025-12-21"),
    run("quiet", "2025-12-29", "2026-01-11"),
    run("quiet", "2026-01-19", "2026-02-01"),
  ];

  it("finds the busy run under way and the quiet run after it", () => {
    const r = pickRuns(runs, "2026-12-01");
    expect(r.busy?.start).toBe("2025-11-24");
    expect(r.now).toBe(true);
    expect(r.quiet?.start).toBe("2025-12-29");
  });

  it("says a busy run is coming before it starts, and nothing when none is near", () => {
    const soon = pickRuns(runs, "2026-11-10");
    expect(soon.now).toBe(false);
    expect(soon.busy?.start).toBe("2025-11-24");
    expect(pickRuns(runs, "2026-06-01")).toEqual({ busy: null, quiet: null, now: false });
  });
});

describe("the best sellers", () => {
  it("ranks offers by units measured, and skips one without a name or a figure", () => {
    expect(
      topSellers([
        { field_key: "offers.a.name", value: "Speckled Everyday Mug" },
        { field_key: "offers.a.volume_period", value: "576" },
        { field_key: "offers.b.name", value: "Stoneware Dinner Plate" },
        { field_key: "offers.b.volume_period", value: 322 },
        { field_key: "offers.c.name", value: "Bud Vase Trio" },
        { field_key: "offers.c.volume_period", value: "166" },
        { field_key: "offers.d.volume_period", value: "900" },
      ]),
    ).toEqual([
      { name: "Speckled Everyday Mug", sold: 576 },
      { name: "Stoneware Dinner Plate", sold: 322 },
    ]);
  });
});
