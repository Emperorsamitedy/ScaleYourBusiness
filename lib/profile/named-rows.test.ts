// Which rows of a list still count: named by the answer, or not judged by one.

import { describe, expect, it } from "vitest";
import { idsNamed, inWordsOf, listAnswer, rowsStillNamed, saidNone } from "./named-rows";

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

describe("an answer in the person's own words", () => {
  const said = "  Mostly one wholesaler.\nMy neighbour sews the bags. ";
  const answer = (ids: string[], words: string | null) => ({
    status: "answered",
    value: listAnswer(ids, words),
  });

  it("is kept as it was written, with rows or without any", () => {
    expect(inWordsOf(listAnswer([], said))).toBe(said);
    expect(listAnswer(["a"], said)).toEqual({ entity_ids: ["a"], in_words: said });
    expect(listAnswer(["a"], null)).toEqual({ entity_ids: ["a"] });
    expect(inWordsOf(listAnswer(["a"], null))).toBeNull();
    expect(inWordsOf({ in_words: "  " })).toBeNull();
    expect(inWordsOf(null)).toBeNull();
  });

  it("is never read as None, and names no row that was taken off", () => {
    expect(listAnswer([], said)).not.toHaveProperty("entity_ids");
    expect(saidNone(answer([], said))).toBe(false);
    expect(saidNone(answer([], null))).toBe(true);
    expect(idsNamed(answer([], said))).toEqual([]);
    expect(rowsStillNamed("suppliers", [{ id: "a" }], () => answer([], said))).toEqual([]);
    expect(rowsStillNamed("suppliers", [{ id: "a" }], () => answer(["a"], said))).toHaveLength(1);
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
