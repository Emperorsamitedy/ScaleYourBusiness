// The landing page's timing: the tour's tabs, and the check that follows the scroll.

import { describe, expect, it } from "vitest";
import { scanLeaks, scanTotal } from "./landing-v2";
import { YES_AT, heldFor, leakShown, part, pinFits, stepMs, yesBy } from "./tour";

describe("how long a tour step plays", () => {
  it("is three seconds by itself and on the first press", () => {
    expect(stepMs(0)).toBe(3_000);
    expect(stepMs(1)).toBe(3_000);
  });

  it("is a second longer with every further press on the same tab", () => {
    expect([2, 3, 4].map(stepMs)).toEqual([4_000, 5_000, 6_000]);
  });

  it("never goes past eight seconds", () => {
    expect(stepMs(6)).toBe(8_000);
    expect(stepMs(60)).toBe(8_000);
  });
});

describe("a reader's own press on Approve", () => {
  it("brings the step to the yes at once", () => {
    expect(yesBy(300, 3_000)).toBe(YES_AT * 3_000);
  });

  it("never takes back a step that is already past it", () => {
    expect(yesBy(2_700, 3_000)).toBe(2_700);
  });
});

describe("the pinned check", () => {
  it("does not start before the box has stopped, and is done exactly when it leaves", () => {
    expect(heldFor(-300, 900)).toBe(0);
    expect(heldFor(0, 900)).toBe(0);
    expect(heldFor(900, 900)).toBe(1);
    expect(heldFor(1_400, 900)).toBe(1);
  });

  it("is held only where its first words stand clear of the header", () => {
    // 1280 × 720, and a phone where only the bar's empty edge passes under
    expect(pinFits(122, 77)).toBe(true);
    expect(pinFits(61, 66)).toBe(true);
    // Hungarian at 905 × 600 and 960 × 600: the card is taller than the room
    expect(pinFits(-59, 77)).toBe(false);
    expect(pinFits(4, 77)).toBe(false);
  });

  it("is simply done where there is nothing to hold", () => {
    expect(heldFor(0, 0)).toBe(1);
  });

  it("always has one leak loading, and only one: no dead stretch between 0 and 100%", () => {
    const n = scanLeaks().length;
    for (let pct = 1; pct < 100; pct++) {
      const q = pct / 100;
      const loading = scanLeaks().filter((_, i) => {
        const r = leakShown(q, i, n);
        return r > 0 && r < 1;
      });
      expect(loading.length, `${pct}%`).toBeLessThanOrEqual(1);
      const total = (at: number) => scanLeaks().reduce((s, _, i) => s + leakShown(at, i, n), 0);
      expect(total(q + 0.01) - total(q), `${pct}%`).toBeCloseTo(n / 100, 10);
    }
  });

  it("counts a leak once it has loaded, never sooner", () => {
    const leaks = scanLeaks();
    leaks.forEach((l, i) => {
      expect(leakShown(l.at, i, leaks.length)).toBeCloseTo(1, 10);
      expect(leakShown(l.at - 0.05, i, leaks.length)).toBeLessThan(1);
      expect(scanTotal(l.at).found).toBe(i + 1);
      expect(scanTotal(l.at - 0.05).found).toBe(i);
    });
  });
});

describe("part of the way", () => {
  it("is held between 0 and 1", () => {
    expect(part(0.1, 0.2, 0.4)).toBe(0);
    expect(part(0.3, 0.2, 0.4)).toBeCloseTo(0.5, 10);
    expect(part(0.9, 0.2, 0.4)).toBe(1);
  });
});
