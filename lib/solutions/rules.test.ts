// The rules of solving a finding that need no database (TASKS-TEDI 173).

import "dotenv/config";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changeHref } from "./change-links";
import { currentOnes } from "./read";
import { SolveError, ownWords, pickedFrom, withAnswers } from "./store";
import type { FollowUp, PlanStep, Solution } from "./types";
import { PLACES, allDone, solutionKey, waitsForPerson } from "./types";

const ways = {
  finding: 0,
  ways: [
    { id: "w0", title: "Post short videos", how: "Weekly." },
    { id: "w1", title: "Ask for reviews", how: "After each cut." },
  ],
};
const advice = [{ at: 2, title: "Raise the price" }];

describe("what was picked", () => {
  it("is named by the ways and the advice on that finding, each once", () => {
    expect(pickedFrom(["w1", "r2", "w1"], ways, advice)).toEqual([
      { id: "w1", title: "Ask for reviews" },
      { id: "r2", title: "Raise the price" },
    ]);
    expect(pickedFrom([], undefined, [])).toEqual([]);
  });
  it("is refused when the finding has no such way", () => {
    for (const id of ["w9", "r0", 3, null]) {
      expect(() => pickedFrom([id], ways, advice)).toThrow(SolveError);
    }
  });
});

describe("their own words", () => {
  it("are kept on one line, and nothing is null", () => {
    expect(ownWords("  no ads\n yet ", 20)).toBe("no ads yet");
    expect(ownWords("   ", 20)).toBeNull();
    expect(ownWords(undefined, 20)).toBeNull();
  });
  it("are refused when they are too long, never cut", () => {
    expect(() => ownWords("x".repeat(21), 20)).toThrow(/long/);
  });
});

describe("the answers", () => {
  const q = (ask: string): FollowUp => ({ ask, options: ["Yes"], answer: null, unsure: false });
  it("go to their questions, and not sure is an answer of its own", () => {
    expect(withAnswers([q("a"), q("b")], [{ answer: "Yes" }, { unsure: true }])).toEqual([
      { ...q("a"), answer: "Yes" },
      { ...q("b"), unsure: true },
    ]);
  });
  it("are refused while one is missing", () => {
    expect(() => withAnswers([q("a"), q("b")], [{ answer: "Yes" }])).toThrow(/unanswered/);
    expect(() => withAnswers([q("a")], [{ answer: "  ", unsure: "yes" }])).toThrow(/unanswered/);
  });
});

describe("the one that counts for a finding", () => {
  const s = (id: string, finding_key: string, status: Solution["status"]): Solution => ({
    id,
    finding_key,
    title: "t",
    status,
    picked: [],
    own_words: null,
    questions: [],
    plan: null,
    started_at: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
  });
  it("is the newest that wasn't put aside", () => {
    const all = [
      s("4", "a", "dropped"),
      s("3", "a", "started"),
      s("2", "a", "done"),
      s("1", "b", "asking"),
    ];
    expect(currentOnes(all).map((x) => x.id)).toEqual(["3", "1"]);
  });
  it("is none when all were put aside", () => {
    expect(currentOnes([s("1", "a", "dropped")])).toEqual([]);
  });
  it("waits for the person while it asks or stands ready, and not after", () => {
    expect((["asking", "ready"] as const).every((status) => waitsForPerson({ status }))).toBe(true);
    expect(
      (["started", "done", "dropped"] as const).some((status) => waitsForPerson({ status })),
    ).toBe(false);
  });
  it("is found again in the next report by area and title, however it is spaced", () => {
    expect(solutionKey({ area: "marketing", title: " No  posts " })).toBe(
      solutionKey({ area: "marketing", title: "no posts" }),
    );
    expect(solutionKey({ area: "sales", title: "no posts" })).not.toBe(
      solutionKey({ area: "marketing", title: "no posts" }),
    );
  });
});

it("a plan is done when every step is", () => {
  const step = { done: true } as PlanStep;
  expect(allDone({ title: "t", steps: [step, step] })).toBe(true);
  expect(allDone({ title: "t", steps: [step, { ...step, done: false }] })).toBe(false);
});

describe("where a fact is changed", () => {
  const owner = { kind: "owner_input" };
  it("opens their own answer with what it says now", () => {
    expect(changeHref("marketing.channels", { status: "answered", source: owner }, "5.1")).toBe(
      "/intake?change=marketing.channels",
    );
  });
  it("asks the question when there is no answer yet", () => {
    expect(changeHref("marketing.channels", undefined, "5.1")).toBe("/intake?ask=5.1");
    expect(changeHref("marketing.channels", { status: "skipped", source: owner }, "5.1")).toBe(
      "/intake?ask=5.1",
    );
  });
  it("has no link for what was worked out, or what no question asks", () => {
    const worked = { kind: "derived", derived_from: ["a"], formula: "a" };
    expect(changeHref("finance.margin", { status: "inferred", source: worked }, "4.1")).toBeNull();
    expect(changeHref("finance.margin", { status: "answered", source: owner }, null)).toBeNull();
  });
});

it("every screen a step can open is a screen of ScaleX", () => {
  for (const href of Object.values(PLACES)) {
    expect(existsSync(`app${href}/page.tsx`), href).toBe(true);
  }
});
