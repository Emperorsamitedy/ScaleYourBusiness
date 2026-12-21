// A table row's amount keeps the currency picked for it (rule 1, audit 2026-12-20 S5).

import { describe, expect, it } from "vitest";
import { coerceParsedValue } from "../parser/coerce";
import { money } from "../core/money";
import { amountWire, fillWire, readFigure, rowCurrencyChoices } from "./row-currency";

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

describe("a figure typed into a saved row's gap", () => {
  const none = { reading: null, currency: null };

  it("sends a number as a number, and money as people write it", () => {
    expect(fillWire("number", "2.9", none, "USD")).toBe(2.9);
    expect(
      coerceParsedValue({ type: "number" }, fillWire("number", "2,9", none, "USD"), [], "USD"),
    ).toEqual({ ok: true, value: 2.9 });
    const wire = fillWire("money", "12,50", { reading: null, currency: "EUR" }, "USD");
    expect(coerceParsedValue({ type: "money" }, wire, [], "USD")).toEqual({
      ok: true,
      value: money(1250, "EUR"),
    });
  });

  it("never drops a letter or a sign to make a figure", () => {
    for (const raw of ["450k", "1.5k", "2 mio", "1e5", "€500"]) {
      expect(fillWire("money", raw, none, "USD"), raw).toBeNull();
      expect(readFigure("money", raw).kind, raw).toBe("unreadable"); // and the box says so
    }
    expect(fillWire("money", "1 200", none, "USD")).toEqual({ amount_major: "1200" });
    expect(fillWire("number", "2.9 %", none, "USD")).toBe(2.9);
  });

  it("waits for a figure that reads two ways, or not at all", () => {
    expect(fillWire("money", "1.200", none, "USD")).toBeNull();
    expect(fillWire("money", "1.200", { reading: "1200" }, "USD")).toEqual({
      amount_major: "1200",
    });
    // A pick left over from another figure settles nothing.
    expect(fillWire("money", "3.400", { reading: "1200" }, "USD")).toBeNull();
    expect(fillWire("number", "lots", none, "USD")).toBeNull();
  });
});
