import { describe, expect, it } from "vitest";
import { FIRST_DAY_FIGURES, moneyMayLead, partsOf } from "./home-start";

describe("whether Home opens on the first day's content", () => {
  it("does with nothing measured, and with too little for the cash forecast", () => {
    expect(partsOf(0)).toEqual({ first: true, sales: false });
    expect(partsOf(13)).toEqual({ first: true, sales: false });
    // Two weeks draw the sales chart; the forecast needs eight full ones.
    expect(partsOf(14)).toEqual({ first: true, sales: true });
    expect(partsOf(55)).toEqual({ first: true, sales: true });
  });
  it("does not once eight weeks are measured", () => {
    expect(partsOf(56)).toEqual({ first: false, sales: true });
    expect(partsOf(400).first).toBe(false);
  });
  it("lets a money range lead at grade A or B only, never where the grade is not known", () => {
    expect(["A", "B"].map(moneyMayLead)).toEqual([true, true]);
    expect(["C", "D", "", null, undefined].map(moneyMayLead)).toEqual(Array(5).fill(false));
  });
  it("offers only figures the owner's answers can draw", () => {
    expect(FIRST_DAY_FIGURES).toEqual(["flow", "map", "moves"]);
  });
});
