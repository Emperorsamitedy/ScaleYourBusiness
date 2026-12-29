// The breathing "Connected" (TASKS-TEDI 118, 146): from its middle, on a layer
// of its own, turned a hair so no browser rounds it to the pixel grid, and
// still for people who turned motion off.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** What would make the word step or lean to one side again. */
function faults(css: string): string[] {
  const found: string[] = [];
  const rule = /(?:^|\n)\.cn-live \{([^}]*)\}/.exec(css)?.[1] ?? "";
  if (!/will-change: transform;/.test(rule)) found.push("no layer of its own");
  if (/\.cn-live[^{}]*\{[^}]*transform-origin/.test(css)) found.push("not from its middle");
  const frames = /@keyframes cn-breathe \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const moves = frames.match(/transform: [^;]+;/g) ?? [];
  if (moves.length < 2 || !moves.every((m) => /rotate\(0\.\d+deg\)/.test(m)))
    found.push("square to the grid");
  const still = /prefers-reduced-motion: reduce\) \{\s*\.cn-live \{([^}]*)\}/.exec(css)?.[1] ?? "";
  if (!still.includes("animation: none")) found.push("moves with motion off");
  return found;
}

describe("the word Connected", () => {
  it("grows smoothly from its middle", () => {
    expect(faults(readFileSync("app/connections.css", "utf8"))).toEqual([]);
  });

  it("the way it was is caught", () => {
    const before = `
.cn-live {
  animation: cn-breathe 3.6s ease-in-out infinite;
  transform-origin: left center;
}
@keyframes cn-breathe {
  50% {
    transform: scale(1.06);
  }
}
`;
    expect(faults(before)).toEqual([
      "no layer of its own",
      "not from its middle",
      "square to the grid",
      "moves with motion off",
    ]);
  });
});
