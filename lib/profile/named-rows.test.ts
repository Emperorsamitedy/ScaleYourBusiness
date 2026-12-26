// Which rows of a list still count: named by the answer, or not judged by one.

import { describe, expect, it } from "vitest";
import { idsNamed, rowsStillNamed, saidNone } from "./named-rows";

const answered = (...ids: string[]) => ({ status: "answered", value: { entity_ids: ids } });
const rows = [
  { id: "rent", bucket: "fixed" },
  { id: "old-rent", bucket: "fixed" },
  { id: "box", bucket: "variable" },
];
const kept = (answers: Record<string, { status: string; value: unknown }>) =>
  rowsStillNamed(
    "cost_items",
    rows,
    (key) => answers[key],
    (r) => r.bucket,
  ).map((r) => r.id);

describe("rowsStillNamed", () => {
  it("keeps what the answers name and drops a row a newer answer replaced", () => {
    expect(kept({ "costs.fixed_monthly": answered("rent"), "costs.variable": answered("box") })) //
      .toEqual(["rent", "box"]);
  });

  it("keeps a row its own list doesn't name while the other list does", () => {
    expect(kept({ "costs.fixed_monthly": answered(), "costs.variable": answered("rent", "box") })) //
      .toEqual(["rent", "box"]);
  });

  it("drops every row of a list answered None", () => {
    expect(kept({ "costs.fixed_monthly": answered() })).toEqual(["box"]);
  });

  it("keeps every row while the list has no answer: a gap judges nothing (rule 5)", () => {
    expect(kept({})).toHaveLength(3);
    expect(kept({ "costs.fixed_monthly": { status: "skipped", value: null } })).toHaveLength(3);
    expect(kept({ "costs.fixed_monthly": { status: "unknown", value: null } })).toHaveLength(3);
  });

  it("judges only the lists whose rows come from their question", () => {
    expect(rowsStillNamed("competitors", [{ id: "a" }], () => answered("b"))).toHaveLength(1);
    expect(rowsStillNamed("suppliers", [{ id: "a" }], () => answered("b"))).toHaveLength(0);
  });
});

describe("saidNone", () => {
  it("is an answered list with nothing on it, never a gap", () => {
    expect(saidNone(answered())).toBe(true);
    expect(saidNone(answered("a"))).toBe(false);
    for (const status of ["unknown", "skipped", "unasked"])
      expect(saidNone({ status, value: null })).toBe(false);
    expect(saidNone(undefined)).toBe(false);
    expect(idsNamed({ status: "answered", value: "words" })).toBeNull();
  });
});
