// TASKS-TEDI 160: what is coming up for a brief, and the market lines it sees. Pure.

import { describe, expect, it } from "vitest";
import type { SeasonResult } from "../seasons/forecast";
import {
  MARKET_CAPS,
  type MarketItem,
  marketLine,
  marketParts,
  marketToShow,
} from "./market-source";
import { busyMoment, holidayMoments } from "./moments";

describe("public holidays ahead", () => {
  it("names each once for all its countries, and says which countries it doesn't know", () => {
    const lines = holidayMoments(["HU", "AT", "DE"], "2026-12-28");
    expect(lines[0]).toMatch(/^2027-01-01: .+ \(public holiday, HU, AT\)$/);
    expect(lines.at(-1)).toBe("Holidays not known for: DE");
  });

  it("says nothing where none is known or none is near", () => {
    expect(holidayMoments(["DE"], "2026-12-28")).toEqual([]);
    expect(holidayMoments([], "2026-12-28")).toEqual([]);
    // Hungary has none from 24 August to the first days of October.
    expect(holidayMoments(["HU"], "2027-08-24")).toEqual([]);
  });
});

describe("their own busy weeks", () => {
  const ready = (starts_in_weeks: number, kind = "busy", in_progress = false) =>
    ({
      status: "ready",
      upcoming: [
        {
          run: { kind },
          starts_in_weeks,
          in_progress,
          starts_on: "2027-02-01",
          ends_on: "2027-02-28",
        },
      ],
    }) as unknown as SeasonResult;

  it("come up when they are near, without a figure", () => {
    expect(busyMoment(ready(5))).toBe(
      "2027-02-01 to 2027-02-28: busy weeks for the business, going by last year",
    );
    expect(busyMoment(ready(0, "busy", true))).toMatch(/^Now, to 2027-02-28/);
  });

  it("don't when they are far off, quiet, or not known", () => {
    expect(busyMoment(ready(9))).toBeNull();
    expect(busyMoment(ready(3, "quiet"))).toBeNull();
    expect(busyMoment({ status: "no_data" })).toBeNull();
  });
});

describe("what a brief sees of the market", () => {
  const item = (id: string, state: MarketItem["state"]): MarketItem => ({
    id,
    state,
    line: `line ${id}`,
    name: id,
    how: `how ${id} goes`,
    read_on: "2026-12-28T09:00:00.000Z",
  });

  it("puts what rises first and keeps only a few, and fewer that fade", () => {
    const many = [
      ...["a", "b", "c"].map((i) => item(i, "fading")),
      ...["d", "e", "f"].map((i) => item(i, "seen")),
      ...["g", "h", "i"].map((i) => item(i, "rising")),
    ];
    const shown = marketToShow(many);
    expect(shown.map((i) => i.id)).toEqual(["g", "h", "i", "d", "a", "b"]);
    expect(shown).toHaveLength(MARKET_CAPS.items);
    expect(marketToShow([])).toEqual([]);
    // What the owner picked is always there, first; something that fades can't be picked.
    const picked = marketToShow(many, "f").map((i) => i.id);
    expect(picked).toEqual(["f", "g", "h", "i", "a", "b"]);
    expect(marketToShow(many, "c")).toEqual(shown);
  });

  it("reads its own line back, and nothing else as one", () => {
    expect(marketParts(marketLine(item("a", "fading")))).toEqual({
      state: "fading",
      read_on: "2026-12-28",
      line: "line a",
    });
    expect(marketParts("Rising costs, read the menu: soup")).toBeNull();
  });
});
