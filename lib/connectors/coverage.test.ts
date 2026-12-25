// §8.1 for a partial read: a monthly figure from part of its window (audit 2026-12-20, S3).

import { describe, expect, it } from "vitest";
import { isoDate } from "../core/iso";
import {
  CONNECTOR_CONFIDENCE,
  coverageConfidence,
  coverageNote,
  openingDayOf,
  openingNote,
  tradingWindow,
  trailingWindow,
  windowDays,
} from "./derive";

const w = trailingWindow(isoDate("2026-12-19"));

describe("S3 — a connector figure is only as sure as the days it read", () => {
  it("the trailing window is 30 days, both ends included", () => {
    expect(windowDays(w)).toBe(30);
  });

  it("a whole window read enters at the connector base, 0.95, with no note", () => {
    expect(coverageConfidence(30, w)).toBe(CONNECTOR_CONFIDENCE);
    expect(coverageNote(30, w)).toBe("");
  });

  it("8 days of 30 is not a month measured: 0.95 × 8 ÷ 30, and the note says so", () => {
    expect(coverageConfidence(8, w)).toBe(0.25);
    expect(coverageConfidence(8, w)).not.toBe(CONNECTOR_CONFIDENCE);
    expect(coverageNote(8, w)).toBe(" Only 8 of 30 days were read.");
  });

  it("nothing read is nothing trusted", () => {
    expect(coverageConfidence(0, w)).toBe(0);
  });
});

// A store's days behind its password have no sales because nobody could
// buy: from the day the owner says it opened, they are unread, not zero.
describe("S3 — days before the business opened are not read as zero sales", () => {
  it("takes the exact opening day before the approximate start month, dates only", () => {
    expect(openingDayOf(["2026-12-05", "2026-12-01"])).toBe("2026-12-05");
    expect(openingDayOf(["2026-11-27", "2026-12-01"])).toBe("2026-11-27");
    expect(openingDayOf([null, "2026-12-01"])).toBe("2026-12-01");
    expect(openingDayOf(["2026-11-01"])).toBe("2026-11-01");
    // A month or a year counts from its first day (TASKS-TEDI 43).
    expect(openingDayOf([null, "2026-11"])).toBe("2026-11-01");
    expect(openingDayOf(["2026"])).toBe("2026-01-01");
    expect(openingDayOf([null, "soon", 12])).toBeNull();
    expect(openingDayOf([])).toBeNull();
  });

  it("starts a window that began before opening on the opening day, and says so", () => {
    const opened = isoDate("2026-12-05");
    expect(tradingWindow(w, opened)).toEqual({ from: "2026-12-05", to: "2026-12-19" });
    expect(openingNote(w, opened)).toBe(
      " It opened to customers on 2026-12-05; days before that are not counted.",
    );
    // 15 open days of 30, all read, still enter as part of a month (0.95 × 15 ÷ 30).
    expect(coverageConfidence(15, w)).toBe(0.48);
  });

  it("leaves a window alone when the business opened before it, or no day is known", () => {
    expect(tradingWindow(w, isoDate("2025-01-01"))).toEqual(w);
    expect(tradingWindow(w, null)).toEqual(w);
    expect(openingNote(w, isoDate("2025-01-01"))).toBe("");
    expect(openingNote(w, null)).toBe("");
  });

  it("leaves a window alone when the opening day is still to come", () => {
    expect(tradingWindow(w, isoDate("2027-02-01"))).toEqual(w);
    expect(openingNote(w, isoDate("2027-02-01"))).toBe("");
  });
});
