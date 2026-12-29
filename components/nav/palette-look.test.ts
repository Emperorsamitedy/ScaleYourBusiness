// The search window's own colours (TASKS-TEDI 149): no blue in any rule of the
// palette, and a mark in ink while its field has the keyboard.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The palette's rules that draw with one of the app's blues. */
function blueRules(css: string): string[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, sel, body]) => sel?.includes("ui-palette") && /var\(--live/.test(body ?? ""))
    .map(([, sel]) => (sel ?? "").trim());
}

describe("the search window", () => {
  const css = readFileSync("app/ui.css", "utf8");

  it("has no blue line, at either width", () => {
    expect(blueRules(css)).toEqual([]);
  });

  it("would find one", () => {
    const phone =
      "@media (max-width: 719px) { .ui-palette { border-top: 3px solid var(--live-rule); } }";
    expect(blueRules(phone)).toEqual([".ui-palette"]);
    expect(blueRules(".ui-sheet { border-left: 2px solid var(--live-rule); }")).toEqual([]);
  });

  it("still shows where the keyboard is", () => {
    const mark = /\.ui-palette-field:has\(input:focus\) \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(mark).toContain("border-bottom-color: var(--sheet-ink)");
  });
});
