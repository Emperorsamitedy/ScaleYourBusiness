// M-4 — the owner's marketing answers as a post or an email gets them: numbered,
// proof first and sayable, everything else background and never told.

import { describe, expect, it } from "vitest";
import { numberedAnswers, renderAnswers } from "./marketing-answers";

const PROOF = { key: "positioning.proof", text: "300 kitchens fitted, photos of each" };
const ADS = { key: "marketing.past_ad_result", text: "Spent 400 euros on Facebook, no orders" };

describe("numberedAnswers", () => {
  it("numbers the proof first, whatever order the answers came in", () => {
    const got = numberedAnswers([ADS, PROOF]);
    expect(got.map((a) => [a.id, a.key, a.background])).toEqual([
      ["F1", "positioning.proof", false],
      ["F2", "marketing.past_ad_result", true],
    ]);
  });

  it("leaves out an answer with no words, and any other fact", () => {
    expect(
      numberedAnswers([
        { key: "positioning.proof", text: "  " },
        { key: "marketing.past_ad_result", text: null },
        { key: "finance.monthly_revenue", text: "9000" },
      ]),
    ).toEqual([]);
  });
});

describe("renderAnswers", () => {
  it("only the proof may be said; the rest is marked as never told", () => {
    const text = renderAnswers(numberedAnswers([ADS, PROOF]));
    const [facts, background] = text.split("BACKGROUND");
    expect(facts).toContain("[F1] What the business can show as proof: 300 kitchens fitted");
    expect(facts).not.toContain("400 euros");
    expect(background).toMatch(/Never tell a customer/);
    expect(background).toContain("[F2] What happened with past ads: Spent 400 euros");
  });

  it("says nothing of a part that has no answer, and marks an estimate", () => {
    expect(renderAnswers(numberedAnswers([ADS]))).not.toContain("FACTS");
    expect(renderAnswers(numberedAnswers([{ ...PROOF, estimate: true }]))).toMatch(
      /\(estimate: never say it as a fact\)/,
    );
  });
});
