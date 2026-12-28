// The landing page's timing: the tour's tabs, and the check that follows the scroll.

import { describe, expect, it } from "vitest";
import { scanLeaks, scanTotal } from "./landing-v2";
import {
  FIRST_AT,
  FIRST_MS,
  YES_AT,
  glide,
  glideMs,
  heldFor,
  leakShown,
  part,
  pinFits,
  samePlace,
  settle,
  stepMs,
  yesBy,
} from "./tour";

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

describe("the first screen a visitor sees", () => {
  it("opens with its first findings already landed, and still plays as long as any other", () => {
    // The third line starts at 0.03 + 3 × 0.055 of the step and takes a fifth of it.
    expect(settle(part(FIRST_AT, 0.03 + 3 * 0.055, 0.23 + 3 * 0.055))).toBe(1);
    expect(FIRST_MS * (1 - FIRST_AT)).toBeGreaterThanOrEqual(2_500);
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

describe("gliding to a part of the page", () => {
  it("takes longer for a longer way, up or down, inside its limits", () => {
    expect(glideMs(900, 900)).toBe(750);
    expect(glideMs(-900, 900)).toBe(750);
    expect(glideMs(1_800, 900)).toBeGreaterThan(glideMs(900, 900));
    expect(glideMs(20, 900)).toBe(600);
    expect(glideMs(90_000, 900)).toBe(1_400);
  });

  it("starts and stops slowly, and never goes back", () => {
    expect(glide(0)).toBe(0);
    expect(glide(0.5)).toBeCloseTo(0.5, 10);
    expect(glide(1)).toBe(1);
    expect(glide(0.1)).toBeLessThan(0.1);
    expect(glide(0.9)).toBeGreaterThan(0.9);
    for (let k = 0.01; k <= 1; k += 0.01) expect(glide(k)).toBeGreaterThanOrEqual(glide(k - 0.01));
  });
});

describe("keeping the reader's place when the words change", () => {
  it("does not scroll when nothing grew", () => {
    // Section from 2,000 to 3,000 on a 900px screen, scrolled to 2,050: its half is in the middle.
    expect(samePlace(0.5, 2_000, 1_000, 900)).toBe(2_050);
  });
  it("follows the section when what is above it grew, and stops at the top", () => {
    expect(samePlace(0.5, 2_300, 1_200, 900)).toBe(2_450);
    expect(samePlace(0.2, 0, 900, 900)).toBe(0);
  });
});

describe("part of the way", () => {
  it("is held between 0 and 1", () => {
    expect(part(0.1, 0.2, 0.4)).toBe(0);
    expect(part(0.3, 0.2, 0.4)).toBeCloseTo(0.5, 10);
    expect(part(0.9, 0.2, 0.4)).toBe(1);
  });
});
