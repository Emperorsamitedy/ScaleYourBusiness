// §8.1 confidence by basis and rule 5's "unsure" (audit 2026-12-20, S1 and S2).

import { describe, expect, it } from "vitest";
import {
  GAP_CONFIDENCE,
  OWNER_ESTIMATE,
  OWNER_PRECISE,
  OWNER_RESEARCH,
  basisNote,
  basisOfAnswer,
  estimatedCell,
  gapCell,
  gapOfCell,
  readCell,
  basisOfRow,
  basisOfText,
  choiceSaysUnknown,
  ownerConfidence,
  valueSaysUnknown,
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

describe("not sure, said as an answer (TASKS-TEDI 41, 46)", () => {
  it("is the choice that says it, or the words typed in a text box", () => {
    expect(valueSaysUnknown("single_select", { code: "unsure" })).toBe(true);
    expect(valueSaysUnknown("text", "Not sure")).toBe(true);
    expect(valueSaysUnknown("long_text", "nem tudom")).toBe(true);
  });
  it("is not a sentence that has the words in it, nor any other type", () => {
    expect(valueSaysUnknown("text", "Not sure, about 30 days")).toBe(false);
    expect(valueSaysUnknown("single_select", { code: "growing" })).toBe(false);
    expect(valueSaysUnknown("number", 0)).toBe(false);
  });
});

describe("a table cell's own estimate", () => {
  it("travels with the cell, and reads back", () => {
    const amount = { amount_major: "40", currency: "HUF" };
    expect(readCell(estimatedCell(amount, true))).toEqual({ wire: amount, estimate: true });
    expect(estimatedCell(amount, false)).toBe(amount);
  });
  it("is never read into a plain value", () => {
    for (const wire of [40, "about 40", null, undefined, { amount_major: 40 }, ["a"]]) {
      expect(readCell(wire)).toEqual({ wire, estimate: false });
    }
    expect(readCell({ cell: 40 })).toEqual({ wire: 40, estimate: false });
  });
});

describe("a table cell left without a value (TASKS-TEDI 46)", () => {
  it("says which gap it is, and holds no value", () => {
    for (const gap of ["skipped", "unknown"] as const) {
      expect(gapOfCell(gapCell(gap))).toBe(gap);
      expect(readCell(gapCell(gap)).wire).toBeNull();
    }
  });
  it("is never read into a value, an estimate, or a gap a caller made up", () => {
    const marked = estimatedCell(40, true);
    for (const cell of [40, "", null, undefined, marked, { cell: null, gap: "answered" }]) {
      expect(gapOfCell(cell)).toBeNull();
    }
  });
});
