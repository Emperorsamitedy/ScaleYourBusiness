// TASKS-TEDI 187: a goal's deadline from its timeframe, an option or plain words.

import { describe, expect, it } from "vitest";
import { readSpan } from "../core/interval";
import { deadlineFrom } from "./horizon";

describe("how long, in the person's own words", () => {
  it("reads one number of one unit, in the app's languages", () => {
    for (const [text, n, unit] of [
      ["18 months", 18, "month"],
      ["within two years", 2, "year"],
      ["a year", 1, "year"],
      ["half a year", 6, "month"],
      ["in 90 Tagen", 90, "day"],
      ["en dos años", 2, "year"],
      ["dans 18 mois", 18, "month"],
      ["18 hónap", 18, "month"],
      ["через 2 года", 2, "year"],
      ["一年", 1, "year"],
      ["3个月", 3, "month"],
      ["十二个月内", 12, "month"],
      ["90天", 90, "day"],
      ["半年", 6, "month"],
    ] as const)
      expect(readSpan(text), text).toEqual({ n, unit });
  });

  it("makes up none from a day, a range, an about or an unlikely number", () => {
    for (const text of [
      "by Easter",
      "1 to 2 years",
      "about 2 years",
      "over 2 years",
      "1 year 6 months",
      "next year",
      "as soon as possible",
      "200 years",
      // Months and days by name: March, December, the fifteenth, the third month.
      "3月",
      "12月",
      "３月",
      "十二月",
      "3月份",
      "15日",
      "3. hónap",
      "",
    ])
      expect(readSpan(text), text).toBeNull();
  });
});

describe("the deadline of a goal", () => {
  it("comes from the option, or from a length said plainly", () => {
    expect(deadlineFrom("6_months", "2027-01-15")).toBe("2027-07-15");
    expect(deadlineFrom("18 months", "2027-01-15")).toBe("2028-07-15");
    expect(deadlineFrom("6 weeks", "2027-01-15")).toBe("2027-02-26");
  });

  it("is left to the owner otherwise, never the nearest option", () => {
    for (const horizon of [null, "other", "by Easter", "constructor", "3月", "12月"])
      expect(deadlineFrom(horizon, "2027-01-15")).toBeNull();
  });
});
