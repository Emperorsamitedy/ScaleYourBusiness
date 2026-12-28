// TASKS-TEDI 129: the monthly statement as a document.

import { describe, expect, it, vi } from "vitest";

vi.mock("../../db", () => ({ db: {} }));

import { trFor } from "../i18n/server-tr";
import type { MonthlyStatement } from "./statement";
import type { ShownLeak } from "./statement-download";
import { byStanding, shownRange, statementDoc } from "./statement-download";

const statement = (over: Partial<MonthlyStatement> = {}): MonthlyStatement =>
  ({
    month: "2026-11",
    did: { actions: 4, undone: 0 },
    worth: {
      verified: [{ amount_minor: 12_345, currency: "EUR" }],
      losses: [],
      net_of_fee: [],
      not_yet_proven: { inconclusive: 1, unmeasurable: 2 },
    },
    fee: null,
    queued: 1,
    decision: null,
    ...over,
  }) as unknown as MonthlyStatement;
const leak = (over: Partial<ShownLeak> = {}): ShownLeak => ({
  title: "Delivery costs more than you charge",
  grade: "A",
  status: "open",
  currency: "EUR",
  low_minor: 10_001,
  high_minor: 20_002,
  created_at: "2026-11-02",
  ...over,
});
const doc = (s = statement(), leaks: ShownLeak[] = []) =>
  statementDoc({
    s,
    leaks,
    business: "Fernhill",
    now: new Date("2026-12-28T10:00:00Z"),
    locale: "en",
    words: { statement: trFor("en", "statement", "Lex"), tr: trFor("en", "exports") },
  });
const row = (d: ReturnType<typeof doc>, label: string) =>
  d.sections[0]!.rows.find((r) => (r[0] as { text: string }).text === label)?.[1];

describe("statementDoc", () => {
  it("prints proven money exactly and says when there is none yet", () => {
    const d = doc();
    expect(row(d, "What those changes proved to be worth")).toEqual({
      kind: "money",
      amount_minor: 12_345,
      currency: "EUR",
    });
    expect(row(d, "Losses counted in that")).toEqual({ kind: "gap", text: "Nothing yet" });
    expect(row(d, "Changes still waiting for their result")).toMatchObject({ value: 3 });
    expect(d.filename).toBe("scalex-statement-2026-11");
  });

  it("two currencies stay two lines, never one sum", () => {
    const s = statement();
    s.worth.verified = [
      { amount_minor: 100, currency: "EUR" },
      { amount_minor: 9_000, currency: "HUF" },
    ];
    const lines = doc(s).sections[0]!.rows.filter(
      (r) => (r[0] as { text: string }).text === "What those changes proved to be worth",
    );
    expect(lines).toHaveLength(2);
  });

  it("a problem's money shows at grade A or B only; below, the words for no figure", () => {
    const [a, c] = doc(statement(), [leak(), leak({ grade: "C", created_at: "2026-11-03" })])
      .sections[1]!.rows;
    expect(a!.slice(1, 3)).toEqual([
      { kind: "money", amount_minor: 10_001, currency: "EUR" },
      { kind: "money", amount_minor: 20_002, currency: "EUR" },
    ]);
    expect(c!.slice(1, 3)).toEqual([
      { kind: "gap", text: "No figure yet" },
      { kind: "gap", text: "No figure yet" },
    ]);
    expect(shownRange(leak({ low_minor: null }))).toBeNull();
  });

  it("puts what still needs doing first", () => {
    const sorted = byStanding([
      leak({ status: "fixed_and_verified", title: "done" }),
      leak({ title: "later", created_at: "2026-11-09" }),
      leak({ title: "first" }),
    ]);
    expect(sorted.map((l) => l.title)).toEqual(["first", "later", "done"]);
  });
});
