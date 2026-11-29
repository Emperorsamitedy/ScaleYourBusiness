// History, said plainly: entries of the same kind recorded together read as
// one line on screen; suggestions and decisions never merge.

import { describe, expect, it } from "vitest";
import type { LedgerRow } from "./ledger";
import { groupRows } from "./ledger";

const row = (over: Partial<LedgerRow>): LedgerRow => ({
  key: Math.random().toString(36),
  kind: "proposed",
  at: Date.UTC(2026, 10, 19, 20, 1),
  timed: true,
  title: "A thing",
  ref: "x · 1",
  detail: null,
  actor: "ScaleX",
  note: "",
  tone: null,
  ...over,
});

describe("groupRows", () => {
  it("merges measured lines that read the same at the same moment, and figures updated together", () => {
    const measured = (title: string) =>
      row({ kind: "measured", title, detail: "+38.2%", note: "+38.2% · helped" });
    const fact = (title: string, at = Date.UTC(2026, 10, 19, 20, 1, 30)) =>
      row({ kind: "superseded", title, actor: "measured", at });
    const items = groupRows([
      measured("Answer A"),
      measured("Answer B"),
      fact("Monthly revenue: 1 → 2"),
      fact("Orders a month: 3 → 4"),
      fact("Later figure", Date.UTC(2026, 10, 19, 20, 5)),
    ]);
    expect(items.map((i) => [i.kind, i.rows.length])).toEqual([
      ["measured", 2],
      ["superseded", 2],
      ["superseded", 1],
    ]);
  });

  it("never merges suggestions or decisions, nor measured lines that read differently", () => {
    const items = groupRows([
      row({ title: "Raise the mug price" }),
      row({ title: "Lower the vase price" }),
      row({ kind: "measured", detail: "+5%", note: "+5% · helped" }),
      row({ kind: "measured", detail: "-6%", note: "-6% · backfired" }),
    ]);
    expect(items.map((i) => i.rows.length)).toEqual([1, 1, 1, 1]);
  });
});
