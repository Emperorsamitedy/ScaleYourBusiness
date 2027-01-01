// Where a question handed to Lex stands, and when "not sure" was said five
// times (TASKS-TEDI 101, 102). Pure.

import { describe, expect, it } from "vitest";
import type { LookUpRow } from "./standing";
import {
  HANDED_NOTE,
  PASSED_OVER_NOTE,
  TIMES_NOT_SURE,
  isHeld,
  lookUpsOf,
  lookedWith,
  somethingNew,
  standingOf,
  leftNotSure,
  timesNotSure,
} from "./standing";

const AT = "2026-12-27T10:00:00.000Z";
const row = (over: Partial<LookUpRow> = {}): LookUpRow => ({
  field_key: "offers.strategic_id",
  state: "looking",
  passed_at: null,
  given_up_at: null,
  closed_at: null,
  ...over,
});

describe("where a look-up stands", () => {
  it("says what the person has to do, if anything", () => {
    expect(standingOf(row(), "unknown")).toBe("looking");
    expect(standingOf(row({ state: "found" }), "unknown")).toBe("found");
    expect(standingOf(row({ state: "not_found" }), "unknown")).toBe("back");
    expect(standingOf(row({ state: "not_found", passed_at: AT }), "unknown")).toBe("passed");
    expect(standingOf(row({ state: "not_found", passed_at: AT, given_up_at: AT }), "unknown")).toBe(
      "given_up",
    );
  });

  it("says nothing once it is closed, or the field holds anything but not sure", () => {
    expect(standingOf(row({ closed_at: AT }), "unknown")).toBeNull();
    expect(standingOf(row({ state: "found" }), "answered")).toBeNull();
    expect(standingOf(row(), "skipped")).toBeNull();
    expect(standingOf(row({ state: "declined" }), "unknown")).toBeNull();
    expect(lookUpsOf([row()], () => "answered").size).toBe(0);
    expect(lookUpsOf([row()], () => "unknown").get("offers.strategic_id")).toBe("looking");
  });

  it("holds a question only while Lex looks or both have given up", () => {
    expect([isHeld("looking"), isHeld("given_up")]).toEqual([true, true]);
    expect([isHeld("found"), isHeld("back"), isHeld("passed"), isHeld(undefined)]).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("not sure, counted", () => {
  const said = (
    status: "unknown" | "skipped" | "answered" | "unasked",
    note: string | null = null,
  ) => ({
    status,
    note,
    source: { kind: "owner_input" },
  });

  it("counts every time it was chosen", () => {
    const five = Array.from({ length: TIMES_NOT_SURE }, () => said("unknown"));
    expect(timesNotSure(five)).toBe(5);
    expect(timesNotSure([...five.slice(1), said("skipped")])).toBe(4);
  });

  it("does not count passing over, handing over, a page that didn't say, or before an answer", () => {
    expect(
      timesNotSure([
        said("unknown", PASSED_OVER_NOTE),
        said("unknown", HANDED_NOTE),
        { status: "unknown", note: null, source: { kind: "web_research" } },
        said("unknown"),
        said("answered"),
        said("unknown"),
      ]),
    ).toBe(1);
  });
});

describe("a not sure left as it is", () => {
  const said = (status: "unknown" | "skipped" | "answered", note: string | null = null) => ({
    status,
    note,
    source: { kind: "owner_input" },
  });

  it("is one the person came back to, chosen again or passed over", () => {
    expect(leftNotSure([said("unknown"), said("unknown")])).toBe(true);
    expect(leftNotSure([said("unknown", PASSED_OVER_NOTE), said("unknown")])).toBe(true);
  });

  it("is not one said once, handed to Lex, or skipped or answered since", () => {
    expect(leftNotSure([said("unknown")])).toBe(false);
    expect(leftNotSure([said("unknown", HANDED_NOTE), said("unknown")])).toBe(false);
    expect(leftNotSure([said("skipped"), said("unknown"), said("unknown")])).toBe(false);
    expect(leftNotSure([said("unknown"), said("answered"), said("unknown")])).toBe(false);
    expect(leftNotSure([])).toBe(false);
  });
});

describe("something new to look at", () => {
  const before = lookedWith("https://a.example", ["shopify"]);

  it("is a website or an account that was not there", () => {
    expect(somethingNew(before, lookedWith("https://a.example", ["stripe", "shopify"]))).toBe(true);
    expect(somethingNew(before, lookedWith("https://b.example", ["shopify"]))).toBe(true);
    expect(somethingNew(null, before)).toBe(true);
  });

  it("is not the same again, or one that went", () => {
    expect(somethingNew(before, before)).toBe(false);
    expect(somethingNew(before, lookedWith(null, []))).toBe(false);
  });
});
