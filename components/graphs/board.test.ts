// The Charts screen's order and rows, what a figure takes the place of, and
// that every reason a loader can give has its words.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { FIGURE_KEYS } from "../../lib/graphs/kinds";
import type { FigureResult } from "../../lib/graphs/model";
import { BOARD, laidOut, simpleFor } from "./board";
import { figureAnchor, readyOf, takesPlace } from "./Figures";

const none = (key: string) => ({ key, status: "none" }) as unknown as FigureResult;
const ready = (key: string) => ({ key, status: "ready" }) as unknown as FigureResult;
const thin = (key: string) =>
  ({ key, status: "not_yet", reason: "sales" }) as unknown as FigureResult;
const wide = (keys: string[]) =>
  laidOut(keys.map((key) => ({ key })))
    .filter((c) => c.wide)
    .map((c) => c.key);

describe("the board", () => {
  it("has every figure once, cash first", () => {
    expect([...BOARD].sort()).toEqual([...FIGURE_KEYS].sort());
    expect(BOARD[0]).toBe("cash");
  });

  it("runs cash across, and never leaves a hole at the end of a row", () => {
    expect(wide(["cash", "flow", "parts"])).toEqual(["cash"]);
    expect(wide(["cash", "flow", "parts", "hours"])).toEqual(["cash", "hours"]);
    expect(wide(["flow", "parts"])).toEqual([]);
    expect(wide(["flow", "parts", "track"])).toEqual(["track"]);
    expect(wide(["cash"])).toEqual(["cash"]);
    expect(wide([])).toEqual([]);
  });

  it("asks for the simple charts only where they stand in for something", () => {
    expect(simpleFor(null)).toEqual([]);
    expect(simpleFor([ready("parts"), ready("ads")])).toEqual([]);
    expect(simpleFor([thin("parts"), ready("ads")])).toEqual(["parts"]);
    expect(simpleFor([none("ads"), ready("parts")])).toEqual(["ads"]);
  });

  it("puts each figure at an anchor of its own", () => {
    expect(figureAnchor("cash")).toBe("charts-cash");
    expect(new Set(BOARD.map(figureAnchor)).size).toBe(BOARD.length);
  });
});

describe("what a figure takes the place of", () => {
  const read = { failed: false as const, figures: null, expected: [] };
  it("steps aside for a ready figure, or one that was ready last time and is on its way", () => {
    expect(takesPlace({ ...read, figures: [ready("cash")] }, "cash")).toBe(true);
    expect(takesPlace({ ...read, expected: ["cash"] }, "cash")).toBe(true);
  });
  it("stays where the figure is thin, has no meaning, is another one or could not be read", () => {
    expect(takesPlace(read, "cash")).toBe(false);
    expect(takesPlace({ ...read, figures: [thin("cash")], expected: ["cash"] }, "cash")).toBe(
      false,
    );
    expect(takesPlace({ ...read, figures: [none("cash")] }, "cash")).toBe(false);
    expect(takesPlace({ ...read, figures: [ready("flow")] }, "cash")).toBe(false);
    expect(takesPlace({ ...read, failed: "error", expected: ["cash"] }, "cash")).toBe(false);
  });
  it("draws only the ready ones", () => {
    expect(readyOf([ready("cash"), thin("flow"), none("ads")]).map((f) => f.key)).toEqual(["cash"]);
    expect(readyOf(null)).toEqual([]);
  });
});

describe("what a figure still needs", () => {
  const root = process.cwd();
  const dirs = ["lib/graphs", "lib/graphs/load"];
  const words = en.graphs as unknown as Record<string, { notYet?: Record<string, string> }>;
  it("has words for every reason its code gives", () => {
    for (const key of FIGURE_KEYS) {
      const code = dirs.map((d) => readFileSync(join(root, d, `${key}.ts`), "utf8")).join("\n");
      const reasons = [...code.matchAll(/reason: "([a-zA-Z_]+)"/g)].map((m) => m[1]!);
      for (const r of reasons)
        expect(words[key]?.notYet?.[r], `graphs.${key}.notYet.${r}`).toBeTruthy();
    }
  });
  it("offers only next steps that are screens of the app", () => {
    const files = [
      ...dirs.flatMap((d) => readdirSync(join(root, d)).map((f) => join(root, d, f))),
      ...readdirSync(join(root, "components/graphs")).map((f) =>
        join(root, "components/graphs", f),
      ),
    ].filter((f) => /(?<!\.test)\.tsx?$/.test(f));
    const app = readdirSync(join(root, "app"));
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/(?:href[:=] ?|= )"\/([a-z]+)[^"]*"/g))
        expect(app, `${f}: /${m[1]}`).toContain(m[1]);
    }
  });
});

describe("the figure's styles", () => {
  // Every number in the app has the class "fig"; only the figure's own section is a card.
  it("never reach the app's inline numbers", () => {
    for (const f of ["app/graphs.css", "app/graphs-place.css"])
      expect(readFileSync(join(process.cwd(), f), "utf8")).not.toMatch(/^\s*\.fig(?=[\s{,:.])/m);
  });
});
