// How often a cost is paid (TASKS-TEDI 185): read exactly, or refused by its
// real reason, and never the nearest option.

import { describe, expect, it } from "vitest";
import { sumScaled } from "../core/money";
import {
  aMonth,
  aWeek,
  costNameOf,
  howOften,
  monthlyMinor,
  monthlySum,
  sameAsListed,
} from "./how-often";

const own = (label_raw: string) => ({ code: "other", label_raw });
const dated = (v: unknown) => {
  const h = howOften(v);
  if (h.is !== "dated") throw new Error(`not dated: ${h.is}`);
  return h.interval;
};

describe("how often", () => {
  it("reads the list's options and the owner's own words", () => {
    expect(howOften({ code: "monthly" })).toMatchObject({ is: "dated", words: null });
    expect(howOften("per_job")).toEqual({ is: "per_sale", per: "per_job" });
    expect(howOften(own("twice a year"))).toMatchObject({ is: "dated", words: "twice a year" });
  });

  it("refuses what it can't read for certain, with the words and the reason", () => {
    const why = (w: string) => howOften(own(w));
    expect(why("two or three times a year")).toMatchObject({ is: "unread", reason: "range" });
    expect(why("when stock runs low")).toMatchObject({ is: "unread", reason: "condition" });
    expect(why("each gift box")).toEqual({
      is: "unread",
      words: "each gift box",
      reason: "unreadable",
    });
    // No answer, and a bare "other", say nothing at all.
    expect(howOften(null)).toEqual({ is: "none" });
    expect(howOften({ code: "other" })).toEqual({ is: "none" });
  });

  it("makes a month of it by whole numbers, rounded once", () => {
    expect(monthlyMinor(30_000, dated(own("twice a year")))).toBe(5_000);
    expect(monthlyMinor(12_000, dated(own("every 6 weeks")))).toBe(8_667);
    expect(monthlyMinor(6_000, dated(own("every week")))).toBe(26_000);
    expect(monthlyMinor(4_500, dated("annual"))).toBe(375);
    expect(aMonth(dated(own("every 6 weeks")))).toEqual({ num: 52, den: 72 });
  });

  it("says how many times a week", () => {
    expect(aWeek(dated(own("every day")))).toEqual({ num: 7, den: 1 });
    const two = aWeek(dated(own("every 2 weeks")));
    expect(two.num / two.den).toBe(0.5);
  });

  it("knows the option that means the same, and only that", () => {
    expect(sameAsListed(dated(own("once a year")))).toBe("annual");
    expect(sameAsListed(dated(own("every 3 months")))).toBe("quarterly");
    expect(sameAsListed(dated(own("every 12 months")))).toBe("annual");
    expect(sameAsListed(dated(own("twice a year")))).toBeNull();
    expect(sameAsListed(dated(own("every week")))).toBeNull();
  });

  it("shows the sum and names the cost", () => {
    expect(monthlySum("300 EUR", dated(own("twice a year")), "50 EUR")).toBe(
      "300 EUR × 2 ÷ 12 = 50 EUR",
    );
    expect(monthlySum("120 EUR", dated(own("every 6 weeks")), "86.67 EUR")).toBe(
      "120 EUR × 52 ÷ 6 ÷ 12 = 86.67 EUR",
    );
    expect(costNameOf(" Van ", own("lease"))).toBe("Van");
    expect(costNameOf("", own("wages for the girls"))).toBe("wages for the girls");
    expect(costNameOf(null, { code: "rent" })).toBeNull();
  });

  it("adds amounts at their own ratios and rounds the sum, not each", () => {
    const third = { amount_minor: 100, num: 1, den: 3 };
    expect(sumScaled([third, third, third])).toBe(100);
    expect(sumScaled([])).toBe(0);
    expect(() => sumScaled([{ amount_minor: 1, num: 1, den: 0 }])).toThrow();
  });
});
