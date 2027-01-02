// The chat's reading of a value — review 2026-10-23, #4 and #13. The same
// exact amount reader as the imports: "12,50 €" is €12.50, "1.500 Ft" is a
// question back, "incl VAT" is never a currency, and a percent answered as
// a fraction is asked about rather than stored as 0.35 points.

import "dotenv/config";
import { describe, expect, it } from "vitest";
import type { InputSpec } from "../interviewer/harness/answers";
import { isPercentSpec } from "../interviewer/harness/answers";
import en from "../../messages/en.json";
import { isAskBack, wireFor } from "./changes";
import { CONDITION, ONE_FIGURE, OTHER_PERIOD, RANGE } from "./one-figure";

const money: InputSpec = { type: "money" };
const number: InputSpec = { type: "number" };

describe("money in chat goes through the one exact reader", () => {
  it("reads unambiguous European and English amounts exactly, as decimal strings", () => {
    expect(wireFor(money, "12,50 €", [], null)).toEqual({ amount_major: "12.50", currency: "EUR" });
    expect(wireFor(money, "1.234,56 EUR", [], null)).toEqual({
      amount_major: "1234.56",
      currency: "EUR",
    });
    expect(wireFor(money, "$1,234.56", [], null)).toEqual({
      amount_major: "1234.56",
      currency: "USD",
    });
    expect(wireFor(money, "1 200 Ft", [], null)).toEqual({ amount_major: "1200", currency: "HUF" });
    expect(wireFor(money, "12.5", [], "GBP")).toEqual({ amount_major: "12.5", currency: "GBP" });
  });

  it("asks back on a lone 1.500, never guessing 1.5 or 1500", () => {
    const out = wireFor(money, "1.500 Ft", [], null);
    expect(isAskBack(out)).toBe(true);
    expect((out as { ask: string }).ask).toBe(
      "Did you mean 1500 or 1.5? Write it as 1500 or 1.5 and I'll take it exactly.",
    );
    const twelve = wireFor(number, "12.000", [], null);
    expect(isAskBack(twelve) && twelve.ask).toContain("Did you mean 12000 or 12?");
  });

  it("takes only an ISO 4217 code as the currency: 'incl VAT' is not one (#13)", () => {
    expect(wireFor(money, "45 incl VAT", [], "HUF")).toEqual({
      amount_major: "45",
      currency: "HUF",
    });
    expect(wireFor(money, "45 EUR incl VAT", [], "HUF")).toEqual({
      amount_major: "45",
      currency: "EUR",
    });
    expect(wireFor(money, "45 VAT EUR", [], null)).toEqual({ amount_major: "45", currency: "EUR" });
  });

  it("a number still reads as a number, and nothing that isn't one", () => {
    expect(wireFor(number, "about 35", [], null)).toBe(35);
    expect(wireFor(number, "0.35", [], null)).toBe(0.35);
    expect(wireFor(number, "lots", [], null)).toBeNull();
  });
});

describe("a figure in chat is the owner's one answer, or it is asked back", () => {
  const ask = (said: string, spec = money, question?: string) => {
    const out = wireFor(spec, said, [], "EUR", "2026-12-25", question);
    return isAskBack(out) ? out.ask : out;
  };
  const PEOPLE = "How many people work in the business, including you?";
  const ADS = "How much do you spend on ads per month?";

  it("asks which figure of a range, as the interview does", () => {
    for (const said of ["between 40 and 60 euros", "40-60", "40 to 60", "40 or 50", "over 40"]) {
      expect(ask(said), said).toBe(RANGE);
    }
    expect(RANGE).toBe(en.intake.amount.range);
  });

  it("asks what a condition leaves open, and the figure for another period", () => {
    expect(ask("40 if it rains")).toBe(CONDITION);
    expect(ask("depends on the season")).toBe(CONDITION);
    expect(ask("500 a year", money, ADS)).toBe(OTHER_PERIOD);
    expect([CONDITION, OTHER_PERIOD]).toEqual([
      en.intake.amount.condition,
      en.intake.amount.other_period,
    ]);
  });

  it("asks where other words make it another figure", () => {
    for (const said of ["every 6 weeks", "10k", "5 million", "not 40", "40, not 60"]) {
      expect(ask(said), said).toBe(ONE_FIGURE);
    }
  });

  it("takes the one figure, with its currency, a hedge or the question's own words", () => {
    expect(ask("about 40 euros")).toEqual({ amount_major: "40", currency: "EUR" });
    expect(ask("500 a month", money, ADS)).toEqual({ amount_major: "500", currency: "EUR" });
    expect(ask("5 people", number, PEOPLE)).toBe(5);
    expect(ask("5 including me", number, PEOPLE)).toBe(5);
    expect(ask("35 %", number)).toBe(35);
  });

  it("takes a ceiling only where the question asks for one", () => {
    const most = "What's the most you'd want to spend on ads in a month?";
    expect(ask("at most 500", money, most)).toEqual({ amount_major: "500", currency: "EUR" });
    expect(ask("at most 500", money, ADS)).toBe(RANGE);
  });
});

describe("a choice in chat is an option by its name, and never by a word inside", () => {
  const list: InputSpec = { type: "single_select", vocabulary_id: "business_type" };
  const wire = (said: string) =>
    wireFor(list, said, ["bar", "cafe", "salon_beauty"], "EUR", "2026-12-25");
  it("takes the option's name or code", () => {
    expect(wire("a bar")).toBe("bar");
    expect(wire("salon beauty")).toBe("salon_beauty");
  });
  it("finds none in longer words", () => {
    expect(wire("barista training school")).toBeNull();
    expect(wire("a bar for dogs")).toBeNull();
    expect(wire("not a cafe any more")).toBeNull();
  });
});

describe("percent questions are the bank's 0–100 numbers", () => {
  it("knows one by its bounds", () => {
    expect(isPercentSpec({ type: "number", min: 0, max: 100 })).toBe(true);
    expect(isPercentSpec({ type: "number", min: -100, max: 100 })).toBe(true);
    expect(isPercentSpec({ type: "number", min: 0 })).toBe(false);
    expect(isPercentSpec({ type: "number" })).toBe(false);
  });
});
