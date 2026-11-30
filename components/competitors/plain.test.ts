// With context (2026-11-30): before any price is read, the screen says what
// a read does and which competitors can be read now.

import { describe, expect, it } from "vitest";
import type { CompetitorsView } from "../../lib/competitors/view";
import { nothingRead, plainLede } from "./CompetitorsScreen";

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

  it("names the ones that can be read now and counts the ones without a website", () => {
    const lede = plainLede(
      view([
        { name: "Saltmarsh Pottery", pages: 1, state: "unread" },
        { name: "Bluestone Clayworks", pages: 0, state: "unread" },
        { name: "Hearth & Kiln Co.", pages: 0, state: "unread" },
      ]),
    );
    expect(lede).toBe(
      "Lex reads their public pages once a week and sets their prices beside yours. Ready to read now: Saltmarsh Pottery. 2 need their website added.",
    );
    expect(plainLede(view([{ name: "A", pages: 0, state: "unread" }]))).toMatch(
      /One needs its website added\.$/,
    );
  });
});
