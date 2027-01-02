// Idea 53 (I-53.5): what the single-proposal card says. Pure.

import { describe, expect, it } from "vitest";
import type { CardProposal } from "./card-model";
import {
  cardState,
  gainLine,
  limitLines,
  readsAsWords,
  splitSummary,
  undoLine,
  worstCase,
} from "./card-model";

const NOW = new Date("2026-11-10T09:00:00Z");

const base: CardProposal = {
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  status: "pending",
  action: { kind: "price_increase", summary: "Raise the espresso by 10%" },
  scenario: {
    downside_case: {
      statement: "fewer regulars",
      profit_delta_monthly: { amount_minor: -1_200_00, currency: "EUR" },
    },
    upside_case: {
      statement: "everyone stays",
      profit_delta_monthly: { amount_minor: 4_800_00, currency: "EUR" },
    },
  },
  reversibility: { level: "easy", if_you_change_your_mind: "set the old price back" },
  blocked_by_limit: null,
  expires_at: "2026-11-20T00:00:00.000Z",
  decided_at: null,
};

describe("cardState", () => {
  it("a pending proposal in its window can be decided", () => {
    expect(cardState(base, NOW)).toEqual({ kind: "decide" });
  });

  it("a pending one past its window reads as expired, with no buttons", () => {
    const s = cardState({ ...base, expires_at: "2026-11-10T09:00:00.000Z" }, NOW);
    expect(s).toMatchObject({ kind: "closed", word: "Expired" });
  });

  it("an expired, approved, declined, changed or blocked one says so", () => {
    const at = "2026-11-09T14:02:00.000Z";
    expect(cardState({ ...base, status: "expired" }, NOW)).toMatchObject({ word: "Expired" });
    expect(cardState({ ...base, status: "approved", decided_at: at }, NOW)).toMatchObject({
      kind: "closed",
      word: "Approved",
    });
    expect(cardState({ ...base, status: "executed", decided_at: at }, NOW)).toMatchObject({
      word: "Done",
    });
    expect(cardState({ ...base, status: "rejected", decided_at: at }, NOW)).toMatchObject({
      word: "Declined",
    });
    expect(cardState({ ...base, status: "changes_requested", decided_at: at }, NOW)).toMatchObject({
      word: "Changes requested",
    });
    const blocked = cardState(
      { ...base, status: "blocked", blocked_by_limit: "13.5: never raise prices" },
      NOW,
    );
    expect(blocked).toMatchObject({ word: "Held back" });
    expect(blocked.kind === "closed" && blocked.sentence).toBe(
      "I held this back myself: you said “never raise prices”. It isn't up for a decision.",
    );
  });
});

describe("the figures", () => {
  it("shows the gain as a range, never a point", () => {
    expect(gainLine(base)).toBe("−€1,200 to +€4,800");
  });

  it("shows no range when one end is missing or the currencies differ", () => {
    const { upside_case: _drop, ...downsideOnly } = base.scenario;
    void _drop;
    expect(gainLine({ ...base, scenario: downsideOnly })).toBeNull();
    expect(
      gainLine({
        ...base,
        scenario: {
          ...base.scenario,
          upside_case: {
            statement: "up",
            profit_delta_monthly: { amount_minor: 100, currency: "HUF" },
          },
        },
      }),
    ).toBeNull();
  });

  it("states the worst case with its money and words, or says none was forecast", () => {
    expect(worstCase(base)).toBe("−€1,200: fewer regulars");
    expect(worstCase({ ...base, scenario: {} })).toBe("Not forecast for this one.");
  });

  // 2026-11-18: an estimate printed to the cent claims more than it knows.
  it("prints an estimate in whole units, in the currency’s own step", () => {
    const cents: CardProposal = {
      ...base,
      scenario: {
        downside_case: {
          statement: "",
          profit_delta_monthly: { amount_minor: 136_32, currency: "EUR" },
        },
        upside_case: {
          statement: "",
          profit_delta_monthly: { amount_minor: 1_213_12, currency: "EUR" },
        },
      },
    };
    expect(gainLine(cents)).toBe("+€136 to +€1,213");
    expect(worstCase(cents)).toBe("+€136");
    expect(gainLine(cents)).not.toContain(".32");
  });

  it("says whether it can be undone", () => {
    expect(undoLine(base)).toMatchObject({ reversible: true, word: "Reversible · easy to undo" });
    expect(undoLine({ ...base, reversibility: null }).reversible).toBe(false);
  });

  it("keeps a figure on one line and stacks a sentence, each side named", () => {
    expect(readsAsWords({ before: "€38.00", after: "€41.40" })).toBe(false);
    expect(
      readsAsWords({
        before: "dipped in our oatmeal speckle glaze.",
        after: "dipped in our oatmeal speckle glaze. Dishwasher and microwave safe.",
      }),
    ).toBe(true);
    // The line itself: 48 characters still fit, one more does not.
    expect(readsAsWords({ before: "a".repeat(24), after: "b".repeat(24) })).toBe(false);
    expect(readsAsWords({ before: "a".repeat(24), after: "b".repeat(25) })).toBe(true);
  });
});

describe("splitSummary", () => {
  it("cuts a paragraph where its writer paused, and loses none of it", () => {
    const long =
      "Investigate: Revenue (EUR) fell 59% below the expected level for 2 days in a row: 1 358.00 EUR on 2026-12-26 against an expected 3 303.13 EUR.";
    expect(splitSummary(long)).toEqual({
      title: "Investigate: Revenue (EUR) fell 59% below the expected level for 2 days in a row",
      rest: "1 358.00 EUR on 2026-12-26 against an expected 3 303.13 EUR.",
    });
  });

  it("leaves a short summary, and one with no pause outside a quotation, whole", () => {
    expect(splitSummary("Raise the price by 8%")).toEqual({
      title: "Raise the price by 8%",
      rest: null,
    });
    const quoted = `On fernhill.example: “${"speckle glaze. Every one is ".repeat(5)}”`;
    expect(splitSummary(quoted)).toEqual({ title: quoted, rest: null });
  });
});

describe("limitLines", () => {
  const carrying = (...manual_limits: string[]) => ({
    action: { kind: "discount_or_promotion", summary: "s", detail: { manual_limits } },
  });

  it("names what it was checked against, and what it couldn't check", () => {
    const lines = limitLines(
      [
        { quote: "never discount", enforcement: "auto" },
        { quote: "nothing that embarrasses the brand", enforcement: "manual" },
      ],
      carrying("nothing that embarrasses the brand"),
    );
    expect(lines).toEqual([
      "Doesn't go against “never discount”",
      "I can't check “nothing that embarrasses the brand”: weigh that yourself",
    ]);
  });

  it("names several limits in one line", () => {
    expect(
      limitLines(
        [
          { quote: "never discount", enforcement: "auto" },
          { quote: "no cold email", enforcement: "auto" },
        ],
        carrying(),
      ),
    ).toEqual(["Doesn't go against “never discount” and “no cold email”"]);
  });

  it("never calls a limit met that this proposal only carries for the owner to weigh", () => {
    const most = "Never discount more than 20%";
    expect(
      limitLines(
        [
          { quote: most, enforcement: "auto" },
          { quote: "no cold email", enforcement: "auto" },
        ],
        carrying(most),
      ),
    ).toEqual([
      "Doesn't go against “no cold email”",
      `I can't check “${most}”: weigh that yourself`,
    ]);
    // Carried from an answer that has changed since: it is still what this one was made under.
    expect(limitLines(null, carrying(most))).toEqual([
      `I can't check “${most}”: weigh that yourself`,
    ]);
  });

  it("never calls the limit met that holds it back", () => {
    const held = { ...carrying(), blocked_by_limit: "13.5: never discount" };
    expect(limitLines([{ quote: "never discount", enforcement: "auto" }], held)).toEqual([]);
  });

  it("quotes them as the reader's language does", () => {
    const tr = (k: string, v?: Record<string, string | number>) => String(v?.limits ?? k);
    expect(
      limitLines(null, carrying("no cold email", "no sales"), { tr, locale: "hu-HU" }),
    ).toEqual(["„no cold email” card.and „no sales”"]);
  });

  it("says plainly when there was nothing to check against", () => {
    expect(limitLines(null, carrying())[0]).toMatch(/None set/);
    expect(limitLines([], carrying())[0]).toMatch(/nothing to check/);
  });
});
