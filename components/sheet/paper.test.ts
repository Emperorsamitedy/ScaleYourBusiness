// A button on paper can be read in every state (item 61). Its ink and what is
// written on that ink are two tokens (globals.css): a card that set only the
// first showed the desk's near-black words on near-black ink under the pointer.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sheet = readFileSync("app/sheet.css", "utf8");
const hex = (token: string): string =>
  new RegExp(`--${token}: (#[0-9a-f]{6});`).exec(sheet)?.[1] ?? "";

function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(colour.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("a button under the pointer on a paper card", () => {
  it.each([".sheet", ".cs"])("%s writes paper on its ink", (card) => {
    const body = sheet
      .split(`\n${card} {`)
      .slice(1)
      .map((rule) => rule.split("}")[0])
      .join();
    expect(body).toContain("--ink: var(--sheet-ink);");
    expect(body).toContain("--on-ember: var(--paper);");
  });

  it("reads at 4.5:1 or better, which the desk's colour on that ink does not", () => {
    expect(contrast(hex("paper"), hex("sheet-ink"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex("desk"), hex("sheet-ink"))).toBeLessThan(4.5);
  });
});
