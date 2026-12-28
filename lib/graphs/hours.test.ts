import { describe, expect, it } from "vitest";
import { HOURS_FIGURE, hillOf, hoursFigure, nameDay } from "./hours";
import { addDays, rng, sum, weekdayOf } from "./maths";

const FIRST = "2026-10-05"; // a Monday
const days = (n: number) => Array.from({ length: n }, (_, i) => addDays(FIRST, i));
/** Sales by weekday and hour, the same every week. */
const from = (n: number, of: (weekday: number, hour: number, week: number) => number) =>
  new Map(
    days(n).map((d, i) => [
      d,
      new Map(
        Array.from({ length: 24 }, (_, h): [number, number] => [
          h + 5,
          of(weekdayOf(d), h + 5, Math.floor(i / 7)),
        ]).filter(([, v]) => v !== 0),
      ),
    ]),
  );
const ready = (n: number, of: Parameters<typeof from>[1]) => {
  const r = hoursFigure(from(n, of), days(n));
  if (r.status !== "ready") throw Error(r.reason);
  return r.figure;
};
const open = (h: number) => h >= 9 && h < 22;

describe("when customers buy", () => {
  it("worked by hand: three evenings hold their share, and the days add to one", () => {
    // 10 an hour from 09:00 to 22:00; 40 from 18:00 to 22:00 on Thursday to Saturday.
    // A plain day is 13 × 10 = 130, a busy one 90 + 160 = 250: a week is 4 × 130 + 3 × 250 = 1270.
    const f = ready(84, (d, h) => (!open(h) ? 0 : h >= 18 && d >= 3 && d <= 5 ? 40 : 10));
    expect(f.best).toMatchObject({
      part: "evening",
      from: 18,
      to: 22,
      days: [3, 4, 5],
      every: false,
    });
    expect(f.best!.share).toBeCloseTo((3 * 160) / 1270, 9);
    expect(f.shares[4]).toBeCloseTo(250 / 1270, 9);
    expect(sum(f.shares)).toBeCloseTo(1, 9);
    expect(f.weeks).toBe(12);
  });

  it("every day alike in the evening is said of the hours, not of a few days", () => {
    const f = ready(84, (_, h) => (!open(h) ? 0 : h >= 18 ? 40 : 10));
    expect(f.best).toMatchObject({ from: 18, to: 22, days: [0, 1, 2, 3, 4, 5, 6] });
    expect(f.best!.share).toBeCloseTo(160 / 250, 9);
  });

  it("a day off is not a quiet day: six alike are still every day", () => {
    const f = ready(84, (d, h) => (!open(h) || d === 6 ? 0 : h >= 16 && h < 20 ? 40 : 10));
    expect(f.best).toMatchObject({ from: 16, to: 20, every: true, days: [0, 1, 2, 3, 4, 5] });
    expect(ready(84, (d, h) => (open(h) && d !== 6 ? 10 : 0)).best).toBeNull();
  });

  it("one day alone, and five working mornings", () => {
    expect(
      ready(84, (d, h) => (!open(h) ? 0 : d === 5 && h >= 11 && h < 15 ? 90 : 10)).best,
    ).toMatchObject({ part: "midday", from: 11, to: 15, days: [5] });
    expect(
      ready(84, (d, h) => (h < 7 || h > 18 ? 0 : d < 5 && h < 11 ? 60 : 10)).best,
    ).toMatchObject({ part: "morning", from: 7, days: [0, 1, 2, 3, 4] });
  });

  it("sales spread evenly name no block", () => {
    expect(ready(84, (_, h) => (open(h) ? 10 : 0)).best).toBeNull();
    const r = rng(5);
    expect(ready(84, (_, h) => (open(h) ? 8 + 4 * r() : 0)).best).toBeNull();
  });

  it("a shop open one day, or a few hours, is never called spread out: its own hours are the answer", () => {
    // Fridays to Sundays, 17:00 to 21:00, and nothing worth the name besides.
    const f = ready(84, (d, h) => (d > 3 && h >= 17 && h < 21 ? 900 : h === 12 ? 1 : 0));
    expect(f.best).toMatchObject({ part: "evening", from: 17, to: 21, days: [4, 5, 6] });
    expect(f.best!.every).toBe(false);
    expect(f.best!.share).toBeGreaterThan(0.99);
    // A Wednesday market, 08:00 to 17:00, is said with all its hours.
    const market = ready(84, (d, h) => (d === 2 && h >= 8 && h < 17 ? 10 : 0));
    expect(market.best).toMatchObject({ from: 8, to: 17, days: [2], every: false, share: 1 });
    // Four hours a day, every day.
    const short = ready(84, (_, h) => (h >= 10 && h < 14 ? 10 : 0));
    expect(short.best).toMatchObject({ from: 10, to: 14, every: true, share: 1 });
    // Eight hours a day alike really is spread out: any four of them hold half.
    expect(ready(84, (_, h) => (h >= 9 && h < 17 ? 10 : 0)).best).toBeNull();
  });

  it("an hour after midnight has the next day's name", () => {
    expect(nameDay(4, 23)).toBe(4);
    expect(nameDay(4, 24)).toBe(5);
    expect(nameDay(6, 26)).toBe(0);
  });

  it("one big order is not a habit", () => {
    const f = ready(84, (d, h, week) =>
      !open(h) ? 0 : d === 1 && h === 10 && week === 3 ? 5_000 : 10,
    );
    expect(f.best).toBeNull();
  });

  it("the block's hours lie wholly inside the part it is named by", () => {
    const parts = new Map(HOURS_FIGURE.parts.map(([p, a, b]) => [p as string, [a, b] as const]));
    for (let at = 6; at < 25; at++) {
      const b = ready(84, (d, h) =>
        d % 2 === 0 && h >= at && h < at + 4 ? 80 : h >= 6 && h < 28 ? 5 : 0,
      ).best!;
      expect(b.days).toEqual([0, 2, 4, 6]);
      const [lo, hi] = parts.get(b.part!)!;
      expect(b.from).toBeGreaterThanOrEqual(lo);
      expect(b.to).toBeLessThanOrEqual(hi);
      expect(b.to - b.from).toBe(HOURS_FIGURE.block);
    }
  });

  it("hours after midnight stay with the evening before, and are drawn", () => {
    const f = ready(84, (_, h) => (h >= 20 && h < 26 ? 10 : 0));
    expect(f.to).toBeGreaterThanOrEqual(26);
    expect(f.to - f.from).toBeGreaterThanOrEqual(12);
  });

  it("waits for four weeks of every weekday and enough hours with a sale", () => {
    expect(
      hoursFigure(
        from(27, () => 10),
        days(27),
      ),
    ).toEqual({
      status: "not_yet",
      reason: "weeks",
      have: 3,
      need: 4,
    });
    expect(ready(28, (_, h) => (open(h) ? 10 : 0)).weeks).toBe(4);
    expect(
      hoursFigure(
        from(84, (d, h) => (d === 2 && h === 12 ? 10 : 0)),
        days(84),
      ),
    ).toEqual({
      status: "not_yet",
      reason: "selling",
      have: 12,
      need: HOURS_FIGURE.min_selling,
    });
  });

  it("a day of refunds never draws under the line", () => {
    const f = ready(84, (_, h) => (h === 12 ? -50 : open(h) ? 10 : 0));
    expect(Math.min(...f.week.flat())).toBe(0);
  });

  it("a hill holds the day's sales: its area is their sum", () => {
    const hours = Array.from({ length: 24 }, (_, i) => (i === 8 ? 100 : i === 14 ? 50 : 0));
    const at = Array.from({ length: 241 }, (_, i) => 5 + i / 10);
    expect(sum(hillOf(hours, at)) / 10).toBeCloseTo(150, 1);
  });
});
