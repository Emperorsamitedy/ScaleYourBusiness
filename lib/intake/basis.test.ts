// §8.1 confidence by basis and rule 5's "unsure" (audit 2026-12-20, S1 and S2).

import { describe, expect, it } from "vitest";
import {
  GAP_CONFIDENCE,
  OWNER_ESTIMATE,
  OWNER_PRECISE,
  OWNER_RESEARCH,
  basisNote,
  basisOfAnswer,
  basisOfRow,
  basisOfText,
  choiceSaysUnknown,
  ownerConfidence,
} from "./basis";

describe("S1 — an owner answer's confidence follows what it rests on (§8.1)", () => {
  it("a plain stated answer enters at 0.75", () => {
    expect(ownerConfidence("answered", basisOfAnswer("Shopify and CJdropshipping", false))).toBe(
      OWNER_PRECISE,
    );
    expect(ownerConfidence("answered", basisOfAnswer(42, false))).toBe(0.75);
  });

  it('a text that starts "Estimate:" enters at 0.55, not 0.75', () => {
    const basis = basisOfAnswer("Estimate: US adults who travel or store clothes.", false);
    expect(basis).toBe("estimate");
    expect(ownerConfidence("answered", basis)).toBe(OWNER_ESTIMATE);
    expect(ownerConfidence("answered", basis)).not.toBe(OWNER_PRECISE);
    expect(basisNote(basis)).toBe("owner marked as estimate");
  });

  it("the estimate button lowers a number the same way", () => {
    expect(ownerConfidence("answered", basisOfAnswer({ amount_minor: 100 }, true))).toBe(0.55);
  });

  it('"estimate" inside a sentence is not a mark; only the lead or the tag is', () => {
    expect(basisOfText("We estimate nothing here")).toBe("stated");
    expect(basisOfText("estimated: about 11 days")).toBe("estimate");
    expect(basisOfText("Cost is a CJ quote of 12-03 (estimate).")).toBe("estimate");
  });

  it("owner-entered research enters at §8.1's web-research base, 0.5", () => {
    expect(
      ownerConfidence("answered", basisOfAnswer("Research: Amazon lists 21 to 26 USD", false)),
    ).toBe(OWNER_RESEARCH);
    // Research is weaker than an estimate, so it wins over the button.
    expect(basisOfAnswer("Research: three rivals", true)).toBe("research");
  });

  it("a gap carries no value and so no confidence: unknown, skipped and unasked enter at 0", () => {
    expect(ownerConfidence("unknown")).toBe(GAP_CONFIDENCE);
    expect(ownerConfidence("skipped")).toBe(0);
    expect(ownerConfidence("unasked", "estimate")).toBe(0);
    expect(ownerConfidence("unknown")).not.toBe(OWNER_PRECISE);
  });

  it("a table row takes the weakest basis any of its texts claims", () => {
    expect(basisOfRow(["Cat-Eye", { amount_minor: 2499, currency: "USD" }])).toBe("stated");
    expect(basisOfRow(["Cat-Eye", "Cost is a CJ quote of 12-03 (estimate)."])).toBe("estimate");
    expect(basisOfRow(["Rival (estimate)", "Prices seen on Amazon (research)"])).toBe("research");
  });
});

describe('S2 — a choice of "Unsure" is the owner saying they don\'t know (rule 5)', () => {
  it("unsure and unknown codes say unknown", () => {
    expect(choiceSaysUnknown({ code: "unsure" })).toBe(true);
    expect(choiceSaysUnknown({ code: "unknown" })).toBe(true);
  });

  it("a real choice is an answer", () => {
    expect(choiceSaysUnknown({ code: "growing" })).toBe(false);
    expect(choiceSaysUnknown("unsure")).toBe(false); // a free text, not a choice
    expect(choiceSaysUnknown(null)).toBe(false);
  });
});
