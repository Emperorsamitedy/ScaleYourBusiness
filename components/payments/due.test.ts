// With context (2026-11-30): the bills the costs list says are coming, on
// the cash forecast's own days: a monthly cost on the first, a quarterly one
// on the first of January, April, July and October; nothing yearly or undated.

import { describe, expect, it } from "vitest";
import { dueBills, soonest } from "./payments-view";

const eur = (major: number) => ({ amount_minor: major * 100, currency: "EUR" });
const costs = [
  { id: "rent", label: "Studio and shop unit", amount: eur(1450), cadence: "monthly" },
  { id: "vat", label: "VAT return", amount: eur(4800), cadence: "quarterly" },
  { id: "ins", label: "Insurance", amount: eur(1140), cadence: "annual" },
  { id: "loan", label: "Kiln loan repayment", amount: eur(450), cadence: "monthly" },
  { id: "odd", label: "No frequency", amount: eur(10), cadence: null },
  { id: "free", label: "No amount", amount: null, cadence: "monthly" },
];

describe("the bills coming", () => {
  it("dates monthly and quarterly costs, soonest and largest first, and leaves out the rest", () => {
    expect(dueBills(costs, "2026-11-29").map((b) => [b.id, b.on])).toEqual([
      ["rent", "2026-12-01"],
      ["loan", "2026-12-01"],
      ["vat", "2027-01-01"],
    ]);
  });

  it("counts a cost due today as due today", () => {
    expect(dueBills(costs, "2026-12-01").find((b) => b.id === "rent")?.on).toBe("2026-12-01");
    expect(dueBills(costs, "2026-12-02").find((b) => b.id === "rent")?.on).toBe("2027-01-01");
  });

  it("totals the soonest day's bills for the head, and nothing when there are none", () => {
    expect(soonest(dueBills(costs, "2026-11-29"))).toEqual({
      on: "2026-12-01",
      count: 2,
      total: { amount_minor: 190_000, currency: "EUR" },
    });
    expect(soonest([])).toBeNull();
  });
});
