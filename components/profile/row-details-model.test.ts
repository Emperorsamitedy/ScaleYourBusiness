// S6: the fact sheet's "add a detail" form sends what the intake's own
// coercion reads, and nothing while there is nothing to send.

import { describe, expect, it } from "vitest";
import type { RowFieldGap } from "./model";
import { byRow, wireFor } from "./row-details-model";

const gap = (over: Partial<RowFieldGap>): RowFieldGap => ({
  row: "offers.a",
  row_name: null,
  schema: "offer",
  field: "price",
  label: "Price",
  input_type: "money",
  options: [],
  currency: "HUF",
  priority: "core",
  ...over,
});

describe("wireFor", () => {
  it("sends an amount in the reporting currency without naming it, another one named", () => {
    expect(wireFor(gap({}), "4 100", [], "HUF")).toEqual({ amount_major: "4100" });
    expect(wireFor(gap({}), "12.50", [], "EUR")).toEqual({
      amount_major: "12.5",
      currency: "EUR",
    });
  });

  it("reads 1.200 as twelve hundred, and sends nothing for an unreadable amount", () => {
    expect(wireFor(gap({}), "1.200", [], "HUF")).toEqual({ amount_major: "1200" });
    expect(wireFor(gap({}), "lots", [], "HUF")).toBeNull();
    expect(wireFor(gap({}), "", [], "HUF")).toBeNull();
  });

  it("sends numbers, yes/no, a code and a list of codes in the intake's shapes", () => {
    expect(wireFor(gap({ input_type: "number" }), "2,5", [], "HUF")).toBe(2.5);
    expect(wireFor(gap({ input_type: "number" }), "x", [], "HUF")).toBeNull();
    expect(wireFor(gap({ input_type: "boolean" }), "no", [], "HUF")).toBe(false);
    expect(wireFor(gap({ input_type: "boolean" }), "", [], "HUF")).toBeNull();
    expect(wireFor(gap({ input_type: "single_select" }), "monthly", [], "HUF")).toBe("monthly");
    expect(wireFor(gap({ input_type: "multi_select" }), "", ["a", "b"], "HUF")).toEqual(["a", "b"]);
    expect(wireFor(gap({ input_type: "multi_select" }), "", [], "HUF")).toBeNull();
    expect(wireFor(gap({ input_type: "text" }), "  ok  ", [], "HUF")).toBe("ok");
  });
});

describe("byRow", () => {
  it("groups a row's details together, rows in first-seen order", () => {
    const rows = byRow([
      gap({ row: "offers.b", field: "price" }),
      gap({ row: "offers.a", field: "price" }),
      gap({ row: "offers.b", field: "cost_to_deliver" }),
    ]);
    expect(rows.map((r) => r.row)).toEqual(["offers.b", "offers.a"]);
    expect(rows[0]?.gaps.map((g) => g.field)).toEqual(["price", "cost_to_deliver"]);
  });
});
