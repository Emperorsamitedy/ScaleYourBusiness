import { describe, expect, it } from "vitest";
import type { TrackRow } from "../forecasts/view";
import { trackView } from "../forecasts/view";
import { TRACK_FIGURE, dotOf, placeOf, trackFigure, type TrackedRow } from "./track";

type Row = TrackRow & TrackedRow;
let n = 0;
function row(over: Partial<Row>): Row {
  n += 1;
  return {
    id: `f${String(n).padStart(3, "0")}`,
    kind: "season_week",
    metric: "revenue.daily",
    made_at: "2026-10-01T08:00:00Z",
    recorded_at: "2026-10-01T08:00:00Z",
    subject: "revenue",
    subject_ref: {},
    unit: "money",
    window_start: "2026-10-05",
    window_end: "2026-10-11",
    low_minor: 100_000,
    high_minor: 200_000,
    currency: "EUR",
    low_num: null,
    high_num: null,
    low_date: null,
    high_date: null,
    claim: "",
    basis: "",
    graded_at: "2026-10-13T08:00:00Z",
    verdict: "inside",
    actual_note: "",
    actual_minor: 150_000,
    actual_num: null,
    actual_date: null,
    ...over,
  };
}
const day = (i: number) => new Date(Date.UTC(2026, 9, 5 + 7 * i)).toISOString().slice(0, 10);

describe("one scale for every forecast", () => {
  it("money: worked out by hand", () => {
    expect(placeOf(row({ actual_minor: 150_000 }))).toBe(0.5);
    expect(placeOf(row({ actual_minor: 100_000 }))).toBe(0);
    expect(placeOf(row({ actual_minor: 218_000 }))).toBeCloseTo(1.18);
    expect(placeOf(row({ actual_minor: 78_000 }))).toBeCloseTo(-0.22);
  });
  it("counts and days map onto the same scale", () => {
    const count = { unit: "count", low_num: "10.0", high_num: "30.0", actual_num: "25.0000" };
    expect(placeOf(row(count))).toBe(0.75);
    const dates = { unit: "date", low_date: "2026-11-01", high_date: "2026-11-04" };
    // Four days: the first one's middle is an eighth of the way in.
    expect(placeOf(row({ ...dates, actual_date: "2026-11-01" }))).toBe(0.125);
    expect(placeOf(row({ ...dates, actual_date: "2026-11-05" }))).toBe(1.125);
    expect(placeOf(row({ ...dates, actual_date: null }))).toBeNull();
  });
  it("works when the range is a single value", () => {
    const one = { low_minor: 100_000, high_minor: 100_000 };
    expect(placeOf(row({ ...one, actual_minor: 100_000 }))).toBe(0.5);
    expect(dotOf(row({ ...one, actual_minor: 101_000, verdict: "above" }))!.at).toBeGreaterThan(1);
    expect(dotOf(row({ ...one, actual_minor: 1, verdict: "below" }))).toMatchObject({
      at: -TRACK_FIGURE.edge,
      far: true,
    });
    const days = { unit: "date", low_date: "2026-11-01", high_date: "2026-11-01" };
    expect(placeOf(row({ ...days, actual_date: "2026-11-01" }))).toBe(0.5);
    expect(placeOf(row({ ...days, actual_date: "2026-11-02" }))).toBe(1.5);
  });
  it("a dot is always on its verdict's side, however close or far it fell", () => {
    expect(dotOf(row({ verdict: "above", actual_minor: 200_001 }))!.at).toBeGreaterThan(1);
    expect(dotOf(row({ verdict: "inside", actual_minor: 200_000 }))!.at).toBe(1);
    expect(dotOf(row({ verdict: "above", actual_minor: 9_000_000 }))).toMatchObject({
      at: 1 + TRACK_FIGURE.edge,
      far: true,
    });
  });
  it("one nobody can tell about, or not graded yet, has no dot", () => {
    expect(dotOf(row({ verdict: "cant_tell", actual_minor: null }))).toBeNull();
    expect(dotOf(row({ verdict: null, graded_at: null }))).toBeNull();
  });
});

describe("did the forecasts come true", () => {
  const some = [
    ...Array.from({ length: 14 }, (_, i) => row({ window_start: day(i), window_end: day(i) })),
    row({ window_start: day(14), window_end: day(14), verdict: "above", actual_minor: 240_000 }),
    row({ window_start: day(15), window_end: day(15), verdict: "below", actual_minor: 90_000 }),
    row({ verdict: "cant_tell", actual_minor: null }),
    row({ verdict: null, graded_at: null }),
  ];
  const of = (rows: Row[]) => trackFigure(rows, trackView(rows, "2027-02-01"));

  it("counts what the track record counts, over every one, and draws the newest twelve", () => {
    const f = of(some)!;
    const record = trackView(some, "2027-02-01");
    expect(f).toMatchObject({
      case: "some",
      inside: record.inside,
      graded: record.graded,
      cant_tell: 1,
      waiting: 1,
    });
    expect([f.inside, f.graded]).toEqual([14, 16]);
    expect(f.dots).toHaveLength(TRACK_FIGURE.shown);
    expect(f.dots.at(-1)!.day).toBe(day(15));
    expect(f.dots[0]!.day).toBe(day(4));
    // Every row, drawn or not, falls on the side the record counts it on.
    const all = some.map(dotOf).filter((d) => d !== null);
    expect(all.filter((d) => d.at >= 0 && d.at <= 1)).toHaveLength(record.inside);
    expect(all.filter((d) => d.at > 1)).toHaveLength(record.above);
    expect(all.filter((d) => d.at < 0)).toHaveLength(record.below);
  });

  it("says plainly when all, few or none came true", () => {
    const good = row({});
    const bad = row({ verdict: "above", actual_minor: 300_000 });
    const case_ = (rows: Row[]) => of(rows)!.case;
    expect(case_([good, row({}), row({})])).toBe("all");
    expect(case_([good, bad])).toBe("some");
    expect(case_([good, bad, row({ verdict: "below", actual_minor: 1 })])).toBe("few");
    expect(case_([bad])).toBe("none");
    expect(of([row({ verdict: null, graded_at: null })])).toBeNull();
  });
});
