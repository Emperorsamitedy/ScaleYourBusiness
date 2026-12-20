// §8.1 for a partial read: a monthly figure from part of its window (audit 2026-12-20, S3).

import { describe, expect, it } from "vitest";
import { isoDate } from "../core/iso";
import {
  CONNECTOR_CONFIDENCE,
  coverageConfidence,
  coverageNote,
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
