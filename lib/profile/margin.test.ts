// A margin in money becomes one stored meaning, % of the price, or says
// what is missing (TASKS-TEDI 59).

import { describe, expect, it } from "vitest";
import bank from "../../specs/question-bank-v1.json";
import { money } from "../core/money";
import { estimatedCell } from "../intake/basis";
import { MARGIN_FIELD, marginIsAmount, marginMethod, marginPercent } from "./margin";

describe("marginPercent", () => {
  it("reads an amount as a percentage of the price, to two decimals", () => {
    expect(marginPercent(money(300000, "HUF"), money(1000000, "HUF"))).toEqual({
      ok: true,
      percent: 30,
    });
    expect(marginPercent(money(1000, "EUR"), money(2999, "EUR"))).toEqual({
      ok: true,
      percent: 33.34,
    });
    // Sold at a loss: below zero is a real margin.
    expect(marginPercent(money(-500, "EUR"), money(2000, "EUR"))).toEqual({
      ok: true,
      percent: -25,
    });
  });

  it("refuses without a price above zero, never guessing one", () => {
    const m = money(1000, "EUR");
    expect(marginPercent(m, null)).toEqual({ ok: false, problem: "no_price" });
    expect(marginPercent(m, money(0, "EUR"))).toEqual({ ok: false, problem: "no_price" });
  });

  it("never converts between currencies (rule 1)", () => {
    expect(marginPercent(money(1000, "EUR"), money(1000000, "HUF"))).toEqual({
      ok: false,
      problem: "other_currency",
    });
  });

  it("refuses more than the price, and a loss of more than all of it", () => {
    const price = money(1000, "EUR");
    expect(marginPercent(money(1000, "EUR"), price)).toEqual({ ok: true, percent: 100 });
    expect(marginPercent(money(1001, "EUR"), price)).toEqual({ ok: false, problem: "over_price" });
    expect(marginPercent(money(-1001, "EUR"), price)).toEqual({
      ok: false,
      problem: "under_minimum",
    });
  });

  it("refuses an amount past the price by too little to show in the percentage", () => {
    const price = money(1000000, "HUF");
    expect(marginPercent(money(1000002, "HUF"), price)).toEqual({
      ok: false,
      problem: "over_price",
    });
    expect(marginPercent(money(-1000002, "HUF"), price)).toEqual({
      ok: false,
      problem: "under_minimum",
    });
    // Just inside, and the loss of exactly all of it, are kept.
    expect(marginPercent(money(999999, "HUF"), price)).toEqual({ ok: true, percent: 100 });
    expect(marginPercent(money(-1000000, "HUF"), price)).toEqual({ ok: true, percent: -100 });
  });

  it("holds to the bank's own bounds for the field", () => {
    const field = bank.entity_schemas.offer.fields.find((f) => f.key === MARGIN_FIELD);
    const price = money(1000, "EUR");
    expect(marginPercent(price, price)).toEqual({ ok: true, percent: field?.input.max });
    expect(marginPercent(money(-1000, "EUR"), price)).toEqual({
      ok: true,
      percent: field?.input.min,
    });
  });
});

describe("marginMethod", () => {
  it("names both figures it was worked out from (rule 6)", () => {
    expect(marginMethod(money(2700, "EUR"), money(4500, "EUR"))).toBe(
      "margin = 27.00 EUR margin per sale ÷ 45.00 EUR price × 100",
    );
  });
});

describe("marginIsAmount", () => {
  it("knows an amount from a percentage, rough or not", () => {
    const amount = { amount_major: "3000", currency: "HUF" };
    for (const rough of [false, true]) {
      expect(marginIsAmount(MARGIN_FIELD, estimatedCell(amount, rough))).toBe(true);
      // "about 40" is 40 %, saved as an estimate: never an amount in money.
      expect(marginIsAmount(MARGIN_FIELD, estimatedCell(40, rough))).toBe(false);
    }
    expect(marginIsAmount("price", amount)).toBe(false);
  });
});
