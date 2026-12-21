// A table row's amount keeps the currency picked for it (rule 1, audit 2026-12-20 S5).

import { describe, expect, it } from "vitest";
import { coerceParsedValue } from "../parser/coerce";
import { money } from "../core/money";
import { amountWire, rowCurrencyChoices } from "./row-currency";

describe("S5 — a cost row's amount in another currency", () => {
  it("offers the reporting currency first, each currency once", () => {
    const choices = rowCurrencyChoices("usd");
    expect(choices[0]).toBe("USD");
    expect(choices.filter((c) => c === "USD")).toHaveLength(1);
    expect(choices).toContain("EUR");
  });

  it("a EUR plan on a USD profile is sent, and stored, as EUR", () => {
    const wire = amountWire(27, "EUR", "USD");
    expect(wire).toEqual({ amount_major: 27, currency: "EUR" });
    const coerced = coerceParsedValue({ type: "money" }, wire, [], "USD");
    expect(coerced).toEqual({ ok: true, value: money(2700, "EUR") });
  });

  it("no pick, or the reporting currency, sends none: read in the reporting currency as before", () => {
    expect(amountWire(11.81, null, "USD")).toEqual({ amount_major: 11.81 });
    expect(amountWire(11.81, "USD", "USD")).toEqual({ amount_major: 11.81 });
  });

  it("a code that isn't a currency is never sent", () => {
    expect(amountWire(5, "XYZQ", "USD")).toEqual({ amount_major: 5 });
    expect(amountWire(5, "XYZQ", "USD")).not.toHaveProperty("currency");
  });
});
