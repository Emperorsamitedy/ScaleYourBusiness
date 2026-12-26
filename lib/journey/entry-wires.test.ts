import { describe, expect, it } from "vitest";
import type { CheckAnswers } from "../entry/check";
import type { EntryAnswers } from "../entry/one-number";
import { TAKINGS_NOTE, carriesSales, entryWires, isEntryToken } from "./entry-wires";

const A: EntryAnswers = {
  sector: "cafe",
  country: "HU",
  revenue_band: "b2",
  employees: 4,
  channel: "word_of_mouth",
  operations: "x",
};
const v1 = (answers: EntryAnswers) => entryWires({ v: 1, answers });

const NOW: CheckAnswers = {
  v: 2,
  sector: "cafe",
  country: "HU",
  employees: 3,
  currency: "HUF",
  takings_minor: 300_000_050,
  site: "given",
  ops: { food_bought: 105_000_000 },
};
const v2 = (answers: CheckAnswers) => entryWires({ v: 2, answers });

describe("entryWires: today's check", () => {
  it("carries five answers in order, the sales exactly and in the typed money", () => {
    expect(v2(NOW)).toEqual([
      { questionId: "1.2", wire: "cafe" },
      { questionId: "1.1b", wire: "Hungary" },
      { questionId: "1.6", wire: 3 },
      { questionId: "4.1", wire: "yes" },
      {
        questionId: "4.1a",
        wire: { amount_major: "3000000.50", currency: "HUF" },
        note: TAKINGS_NOTE,
      },
    ]);
    expect(v2({ ...NOW, takings_minor: 5 }).at(-1)?.wire).toMatchObject({ amount_major: "0.05" });
  });

  it("carries no sales when they are zero or not known, and never the trade's own figure", () => {
    for (const takings_minor of [0, null]) {
      expect(v2({ ...NOW, takings_minor }).map((w) => w.questionId)).toEqual([
        "1.2",
        "1.1b",
        "1.6",
      ]);
    }
    expect(JSON.stringify(v2(NOW))).not.toContain("1050000");
  });

  it("says the sales come along only when they do", () => {
    expect(carriesSales({ v: 2, answers: NOW })).toBe(true);
    for (const takings_minor of [0, null]) {
      expect(carriesSales({ v: 2, answers: { ...NOW, takings_minor } })).toBe(false);
    }
  });
});

describe("entryWires: a result from the six-question check", () => {
  it("carries the business type, the country by name and the team size", () => {
    expect(v1(A)).toEqual([
      { questionId: "1.2", wire: "cafe" },
      { questionId: "1.1b", wire: "Hungary" },
      { questionId: "1.6", wire: 4 },
    ]);
  });

  it("never carries the revenue band, the channel or the operations answer", () => {
    const ids = v1(A).map((w) => w.questionId);
    expect(ids).toHaveLength(3);
  });

  it("leaves out a team size that is not a whole number of people", () => {
    expect(v1({ ...A, employees: 0 }).map((w) => w.questionId)).toEqual(["1.2", "1.1b"]);
  });
});

describe("isEntryToken", () => {
  it("takes a share token and refuses anything else", () => {
    expect(isEntryToken("abcDEF12_-")).toBe(true);
    expect(isEntryToken("short")).toBe(false);
    expect(isEntryToken("../etc/passwd")).toBe(false);
    expect(isEntryToken(undefined)).toBe(false);
  });
});
