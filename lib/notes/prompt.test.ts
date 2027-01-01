// How the owner does things reaches the plans and the posts (TASKS-TEDI 175).

import "dotenv/config";
import { describe, expect, it } from "vitest";
import { renderBriefPrompt } from "../content/brief";
import { waysBlock } from "./prompt";

const WAY = "First ten to twenty free videos,\nthen ads on the best few";

describe("waysBlock", () => {
  it("lists what they taught, each on a line of its own, and says it lifts no rule", () => {
    const block = waysBlock([WAY, "Never post on Sundays"])!;
    expect(block.split("\n").slice(1)).toEqual([
      "- First ten to twenty free videos, then ads on the best few",
      "- Never post on Sundays",
    ]);
    expect(block).toContain("never lifts a rule");
  });
  it("is nothing when they taught nothing, and never more than a dozen", () => {
    expect(waysBlock([])).toBeNull();
    expect(waysBlock(Array.from({ length: 40 }, (_, i) => `Way ${i}`))!.split("\n")).toHaveLength(
      13,
    );
  });
});

it("a video idea is asked for with it, and reads as before without it", () => {
  const gathered = {
    sources: [],
    boundaries: [],
    campaign: { label: "Spring", goal: null },
  } as unknown as Parameters<typeof renderBriefPrompt>[0];
  const plain = renderBriefPrompt(gathered);
  expect(renderBriefPrompt({ ...gathered, ways: [] })).toBe(plain);
  expect(renderBriefPrompt({ ...gathered, ways: [WAY] })).toContain("HOW THE OWNER DOES THINGS");
});
