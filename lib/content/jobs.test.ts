// M-4 — what each piece is for, and which goals a calendar may claim to serve.

import { describe, expect, it } from "vitest";
import { MARKETING_GOAL_AREAS, isPieceJob, jobInTurn, marketingGoals, videoJob } from "./jobs";
import { videoAngle } from "./plan";

const goals = (areas: (string | null)[]) => marketingGoals(areas.map((area) => ({ area })));

describe("marketingGoals", () => {
  it("keeps the goals marketing can move, and one that was given no area", () => {
    expect(goals([...MARKETING_GOAL_AREAS, null])).toHaveLength(MARKETING_GOAL_AREAS.length + 1);
  });

  it("leaves out the ones it can't", () => {
    expect(goals(["reduce_costs", "automate_work", "hire_people", "expand_locations"])).toEqual([]);
  });
});

describe("a piece's job", () => {
  it("trends are there to be noticed; the demos take turns, trust before the sale", () => {
    expect([0, 1, 2, 3, 4].map(videoJob)).toEqual([
      "build_trust",
      "get_noticed",
      "ask_for_the_sale",
      "get_noticed",
      "build_trust",
    ]);
    for (let n = 0; n < 8; n++) {
      expect(videoJob(n) === "get_noticed").toBe(videoAngle(n) === "trend_bridge");
    }
  });

  it("with only the offer to write about, the three jobs take turns", () => {
    expect(new Set([0, 1, 2].map(jobInTurn)).size).toBe(3);
    expect(jobInTurn(3)).toBe(jobInTurn(0));
  });

  it("anything else isn't a job", () => {
    expect(isPieceJob("build_trust")).toBe(true);
    expect(isPieceJob("demo")).toBe(false);
    expect(isPieceJob(undefined)).toBe(false);
  });
});
