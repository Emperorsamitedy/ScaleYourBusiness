// Every box of the strip opens something (TASKS-TEDI 104).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { factHome } from "./record";

const file = (name: string): string =>
  readFileSync(new URL(name, import.meta.url), "utf8").replaceAll("\r\n", "\n");

describe("a box of the tape", () => {
  it("is always a link to its answer, never a plain box", () => {
    const tape = file("./Tape.tsx");
    expect(tape).toContain('className="ix-tape-fact"');
    expect(tape).toContain("href={`/intake?change=${encodeURIComponent(e.key)}`}");
    expect(tape).not.toMatch(/<span className="ix-tape-fact"/);
  });

  it("stays on while another answer is open", () => {
    const stage = file("./IntakeStage.tsx");
    expect(stage).toContain('busy={phase !== "answering"}\n          onOpen');
    // Edits in the open answer are never thrown away by pressing another box.
    expect(stage.match(/if \(unsaved\(\)\) return;/g)).toHaveLength(2);
  });

  it("leads to the account a figure is read from, else to its line on the fact sheet", () => {
    expect(factHome({ key: "revenue.monthly_revenue", source_kind: "connector" })).toEqual({
      href: "/connections",
      word: "connections",
    });
    expect(factHome({ key: "goals.hard_limits", source_kind: "inferred" })).toEqual({
      href: "/profile?focus=fact-goals.hard_limits",
      word: "sheet",
    });
  });
});
