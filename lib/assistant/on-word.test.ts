// TASKS-LEX LX-O1 and LX-O5 (the owner, 2026-11-29: "approve all of
// those"): the owner's word as the approval, and a rule removed in chat.
// The pure parts, each with a passing and a failing case.

import { describe, expect, it, vi } from "vitest";
import {
  LEX_ACTS_DEFAULT_ON,
  LEX_ACTS_MODULE,
  approvableOnWord,
  lexActsOnFrom,
  mayApproveOnWord,
  waitsForPress,
} from "./on-word";
import { rulesToWeigh } from "../proposals/rules-to-weigh";
import { ruleToRemove } from "./rule-remove";

// waitsForPress is the only read here: a row, no row, or a database that doesn't answer.
let found: () => Promise<{ id: string }[]> = async () => [];
vi.mock("../../db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: () => found() }) }) }) },
}));

// TASKS-TEDI 126: station 4 leaves alone what the owner is still being shown.
describe("a proposal waiting for the press", () => {
  it("waits while its row does, and not without one", async () => {
    found = async () => [{ id: "row-1" }];
    expect(await waitsForPress("p-1")).toBe(true);
    found = async () => [];
    expect(await waitsForPress("p-1")).toBe(false);
  });
  it("waits when that can't be read", async () => {
    found = async () => {
      throw new Error("the connection dropped");
    };
    expect(await waitsForPress("p-1")).toBe(true);
  });
});

// TASKS-TEDI 187: a limit in the owner's words that code can't check.
describe("the rules only the owner can weigh", () => {
  it("are the ones the proposal carries, in their words", () => {
    expect(rulesToWeigh({ detail: { manual_limits: ["never spam people", " "] } })).toEqual([
      "never spam people",
    ]);
  });
  it("are none when it carries none", () => {
    for (const action of [null, {}, { detail: { manual_limits: [] } }, { detail: null }])
      expect(rulesToWeigh(action)).toEqual([]);
  });
});

describe("the switch: Lex acts on my word", () => {
  it("passes: on by default, by the owner's words", () => {
    expect(LEX_ACTS_DEFAULT_ON).toBe(true);
    expect(lexActsOnFrom([])).toBe(true);
    expect(lexActsOnFrom([{ module: "team", enabled: false }])).toBe(true);
  });
  it("fails: the owner switched it off", () => {
    expect(lexActsOnFrom([{ module: LEX_ACTS_MODULE, enabled: false }])).toBe(false);
  });
});

describe("whose word approves (rule 12 as amended)", () => {
  it("passes: a signed-in owner or manager, with the switch on", () => {
    expect(mayApproveOnWord({ on: true, userId: "u", role: "owner" })).toBe(true);
    expect(mayApproveOnWord({ on: true, userId: "u", role: "manager" })).toBe(true);
  });
  it("fails: no name, a viewer, or the switch off", () => {
    expect(mayApproveOnWord({ on: true, userId: null, role: "owner" })).toBe(false);
    expect(mayApproveOnWord({ on: true, userId: "u", role: "viewer" })).toBe(false);
    expect(mayApproveOnWord({ on: false, userId: "u", role: "owner" })).toBe(false);
  });
  it("a payment stays the owner's alone (rule 26 amended)", () => {
    const rows = [{ module: "payments" }, { module: "ads" }];
    expect(approvableOnWord(rows, "owner")).toHaveLength(2);
    expect(approvableOnWord(rows, "manager")).toEqual([{ module: "ads" }]);
  });
});

describe("which rule a message removes (LX-O5)", () => {
  const rules = "We never discount\nNo cold calls\nNever advertise on TikTok";
  it("passes: the rule sharing the owner's words, and what remains", () => {
    expect(ruleToRemove(rules, "Remove the discount rule")).toEqual({
      kind: "remove",
      rule: "We never discount",
      remaining: "No cold calls\nNever advertise on TikTok",
    });
    expect(ruleToRemove(rules, "drop the tiktok limit")).toMatchObject({
      kind: "remove",
      rule: "Never advertise on TikTok",
    });
    expect(ruleToRemove("We never discount", "remove the rule")).toEqual({
      kind: "remove",
      rule: "We never discount",
      remaining: "",
    });
  });
  it("fails: no match or a tie is a question back, never a guess", () => {
    expect(ruleToRemove(rules, "remove the rule")).toEqual({
      kind: "which",
      rules: ["We never discount", "No cold calls", "Never advertise on TikTok"],
    });
    expect(ruleToRemove(rules, "remove the rule about pricing")).toMatchObject({ kind: "which" });
    expect(ruleToRemove("", "remove the discount rule")).toEqual({ kind: "none" });
  });
});
