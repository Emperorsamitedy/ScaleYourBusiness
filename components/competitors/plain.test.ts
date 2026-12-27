// With context (2026-11-30, cut to one line 2026-12-27): before any price is
// read, the title says so and counts the competitors.

import { describe, expect, it } from "vitest";
import type { CompetitorsView } from "../../lib/competitors/view";
import { englishTr } from "../../lib/i18n/tr";
import { nothingRead } from "./CompetitorsScreen";

function view(cards: { name: string; pages: number; state: string }[], rows = 0): CompetitorsView {
  return {
    competitors: cards.map((c) => ({ name: c.name, pages: c.pages, read: { state: c.state } })),
    rows: Array.from({ length: rows }, () => ({})),
    summary: { matched: 0, below: 0 },
  } as unknown as CompetitorsView;
}

describe("before any price is read", () => {
  it("speaks from what it knows only while nothing has been read", () => {
    expect(nothingRead(view([{ name: "A", pages: 1, state: "unread" }]))).toBe(true);
    expect(nothingRead(view([{ name: "A", pages: 1, state: "read" }]))).toBe(false);
    expect(nothingRead(view([{ name: "A", pages: 1, state: "unread" }], 2))).toBe(false);
    expect(nothingRead(view([]))).toBe(false);
  });

  it("says in one line how many there are and that no price is read", () => {
    const title = englishTr("competitors.plain");
    expect(title("title", { count: 1 })).toBe("1 competitor, no prices read yet");
    expect(title("title", { count: 3 })).toBe("3 competitors, no prices read yet");
  });
});
