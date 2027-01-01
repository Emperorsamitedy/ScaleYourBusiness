// What is kept of a model's answer about solving a finding (TASKS-TEDI 173).

import { describe, expect, it } from "vitest";
import {
  SolveUnusableError,
  madeUpFigure,
  plainLine,
  readPlan,
  readQuestions,
  readWays,
  solveSystem,
} from "./think";
import { SOLVE_LIMITS } from "./types";

const GIVEN = "Ad spend: HUF 30000.00 a month\nMargin 42%\n12 posts, 1 200 000 Ft revenue";

describe("madeUpFigure", () => {
  it("lets through money and percentages that were given, however they are written", () => {
    for (const said of [
      "You spend 30 000 Ft on ads",
      "You spend 30.000 Ft on ads",
      "HUF 30,000 a month goes to ads",
      "Your margin is 42%",
      "1.200.000 Ft came in",
      "Post ten videos and keep the best 3", // counts are advice, not a claim
    ]) {
      expect(madeUpFigure(said, GIVEN)).toBeNull();
    }
  });

  it("finds the amount or percentage nobody gave it", () => {
    expect(madeUpFigure("Spend 50 000 Ft on ads", GIVEN)).toBe("50 000 Ft");
    expect(madeUpFigure("It brings 20% more customers", GIVEN)).toBe("20%");
    expect(madeUpFigure("Put €200 into it", GIVEN)).toBe("€200");
  });

  it("reads two numbers side by side, or on two lines, as two", () => {
    expect(madeUpFigure("It costs 300 Ft", "Founded 2026\n300 Ft a cut")).toBeNull();
    expect(madeUpFigure("It costs 300 Ft", "since 2026 300 Ft a cut")).toBeNull();
    expect(madeUpFigure("It costs 2026300 Ft", "Founded 2026\n300 Ft a cut")).not.toBeNull();
  });
});

describe("plainLine", () => {
  it("is one line without long dashes", () => {
    expect(plainLine("  Post more —\n every   week ", 50)).toBe("Post more, every week");
  });
  it("is null for nothing, for something else, and past its room", () => {
    expect(plainLine("   ", 50)).toBeNull();
    expect(plainLine(7, 50)).toBeNull();
    expect(plainLine("far too long", 5)).toBeNull();
  });
});

const way = (title: string, how = "You do it on Mondays.") => ({ title, how });
const ways = (findings: unknown) => JSON.stringify({ findings });

describe("readWays", () => {
  it("keeps each finding's ways, in order, with a place of their own", () => {
    const read = readWays(
      ways([
        { finding: 1, ways: [way("Ask for reviews")] },
        { finding: 0, ways: [way("Post short videos"), way("Show before and after")] },
      ]),
      2,
      GIVEN,
    );
    expect(read.map((f) => f.finding)).toEqual([0, 1]);
    expect(read[0]!.ways.map((w) => w.id)).toEqual(["w0", "w1"]);
  });

  it("leaves out a made-up figure, one said twice, and a finding the report doesn't have", () => {
    const read = readWays(
      ways([
        {
          finding: 0,
          ways: [
            way("Post short videos"),
            way("post short videos"),
            way("Run ads", "It brings 300% more."),
          ],
        },
        { finding: 9, ways: [way("Nowhere")] },
      ]),
      1,
      GIVEN,
    );
    expect(read).toEqual([{ finding: 0, ways: [{ id: "w0", ...way("Post short videos") }] }]);
  });

  it("is never more than fit under a finding", () => {
    const many = Array.from({ length: 9 }, (_, i) => way(`Way ${i}`));
    expect(readWays(ways([{ finding: 0, ways: many }]), 1, GIVEN)[0]!.ways).toHaveLength(
      SOLVE_LIMITS.ways,
    );
  });

  it("refuses an answer with nothing to keep", () => {
    expect(() => readWays("not json", 1, GIVEN)).toThrow(SolveUnusableError);
    expect(() => readWays(ways([{ finding: 5, ways: [way("x")] }]), 1, GIVEN)).toThrow(
      SolveUnusableError,
    );
  });
});

describe("readQuestions", () => {
  const asked = (questions: unknown) => JSON.stringify({ questions });
  it("keeps one or two, with their answers said once each", () => {
    const q = { ask: "Who films?", options: ["I do", "I do", "My colleague"] };
    const read = readQuestions(asked([q, { ...q, ask: "When?" }, { ...q, ask: "Why?" }]), GIVEN);
    expect(read.map((x) => x.ask)).toEqual(["Who films?", "When?"]);
    expect(read[0]).toMatchObject({
      options: ["I do", "My colleague"],
      answer: null,
      unsure: false,
    });
  });
  it("refuses an answer that asks nothing", () => {
    expect(() => readQuestions(asked([]), GIVEN)).toThrow(SolveUnusableError);
    expect(() => readQuestions(asked([{ ask: "", options: [] }]), GIVEN)).toThrow(
      SolveUnusableError,
    );
  });
});

describe("readPlan", () => {
  const step = (over: Record<string, unknown>) => ({
    text: "Film three cuts this week.",
    who: "you",
    start: null,
    place: null,
    ...over,
  });
  const plan = (steps: unknown[], title = "Post short videos every week") =>
    JSON.stringify({ title, steps });

  it("keeps the steps with who does each", () => {
    const read = readPlan(
      plan([
        step({ text: "ScaleX writes the posts.", who: "scalex", start: "posts" }),
        step({ place: "content" }),
      ]),
      GIVEN,
    );
    expect(read.steps).toMatchObject([
      { who: "scalex", start: "posts", place: null, done: false },
      { who: "you", start: null, place: "content", done: false },
    ]);
  });

  it("leaves out a step that says ScaleX does what it can't begin", () => {
    const read = readPlan(
      plan([
        step({ text: "ScaleX calls your customers.", who: "scalex" }),
        step({ text: "ScaleX pays for ads.", who: "scalex", start: "ads" }),
        step({}),
      ]),
      GIVEN,
    );
    expect(read.steps.map((s) => s.text)).toEqual(["Film three cuts this week."]);
  });

  it("begins one thing once, and knows no screen it wasn't told about", () => {
    const read = readPlan(
      plan([
        step({ text: "ScaleX writes posts.", who: "scalex", start: "posts" }),
        step({ text: "ScaleX writes more posts.", who: "scalex", start: "posts" }),
        step({ place: "constructor" }),
      ]),
      GIVEN,
    );
    expect(read.steps.map((s) => s.start)).toEqual(["posts", null]);
    expect(read.steps[1]!.place).toBeNull();
  });

  it("refuses a plan without a title, without steps, or with a made-up promise on top", () => {
    expect(() => readPlan(plan([step({})], ""), GIVEN)).toThrow(SolveUnusableError);
    expect(() => readPlan(plan([]), GIVEN)).toThrow(SolveUnusableError);
    expect(() => readPlan(plan([step({})], "Earn 90% more"), GIVEN)).toThrow(SolveUnusableError);
  });
});

it("answers in the language the person reads in", () => {
  expect(solveSystem("Write.", "hu-HU")).toContain("Hungarian");
  expect(solveSystem("Write.", "hu-HU").startsWith("Write.")).toBe(true);
});
