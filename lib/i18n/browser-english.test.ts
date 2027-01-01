// The browser's code holds no English catalogue (./english.ts). Two things
// follow, and both are read from the code here with TypeScript's own eyes:
//
// - a helper that speaks English when it is given no translator must always
//   be given one by a screen, or the screen would say nothing;
// - a module that reads stored English back must bring the part it reads.
//
// What the built code really holds is counted after every build
// (scripts/check-client-words.mjs).

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  ENGLISH_PARTS,
  FRAME,
  browserFiles,
  englishPart,
  pageNeeds,
} from "../../scripts/page-words";

const ROOT = process.cwd().replaceAll("\\", "/");
const files = [
  ...new Set([
    ...browserFiles(FRAME, { client: true }),
    ...pageNeeds().flatMap((p) => browserFiles(p.page)),
  ]),
];

/** Functions that read the English at a path given as their first or second argument. */
const READS: Readonly<Record<string, number>> = {
  readStored: 1,
  matchStored: 1,
  englishPatterns: 0,
  sayer: 0,
};

/** Files that mean the English and have it: what they write is stored, and the part is brought. */
const STORES: Readonly<Record<string, string>> = {
  "lib/site/audit/findings.ts": "siteWords, brought by lib/site/say.ts",
};

const silent: string[] = [];
const atOnce: string[] = [];
const notBrought: string[] = [];

/** Whether a parameter, left out, is English or nothing. */
function speaksEnglish(p: ts.ParameterDeclaration): boolean {
  return /[eE]nglish|ENGLISH|\bEN_TR\b|\bEN\b|\bSENTENCES\b|\bPLAIN\b/.test(
    p.initializer?.getText() ?? "",
  );
}

beforeAll(() => {
  const config = ts.readConfigFile(join(ROOT, "tsconfig.json"), (f) => readFileSync(f, "utf8"));
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT, { types: [] });
  const program = ts.createProgram(
    files.map((f) => `${ROOT}/${f}`),
    options,
  );
  const checker = program.getTypeChecker();
  for (const file of files) {
    const source = program.getSourceFile(`${ROOT}/${file}`);
    if (!source) throw new Error(`not read: ${file}`);
    const text = source.getFullText();
    const brought = [...text.matchAll(/i18n\/english\/([\w.]+)\.json"/g)].map((m) => m[1]!);
    const said = (n: ts.Node) =>
      `${file}:${source.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${n.getText().slice(0, 80)}`;
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        const from = checker.getResolvedSignature(n)?.declaration;
        from?.parameters.forEach((p, i) => {
          if (ts.isParameter(p) && !STORES[file] && speaksEnglish(p) && n.arguments.length <= i)
            silent.push(said(n));
        });
        if (
          ts.isCallExpression(n.expression) &&
          n.expression.expression.getText() === "englishTr"
        ) {
          atOnce.push(said(n));
        }
        const where = READS[n.expression.getText()];
        const arg = where === undefined ? undefined : n.arguments[where];
        if (arg) {
          const type = checker.getTypeAtLocation(arg);
          const path = type.isStringLiteral()
            ? type.value
            : ts.isTemplateExpression(arg)
              ? arg.head.text.replace(/\.$/, "")
              : null;
          const holds = (part: string) => path === part || path?.startsWith(`${part}.`);
          // A path handed on by a parameter is checked where it is given.
          if (path !== null && !brought.some(holds)) notBrought.push(said(n));
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(source);
  }
}, 240_000);

describe("English in the browser", () => {
  it("no browser file holds a catalogue", () => {
    const holds = files.filter((f) =>
      /import (?!type\b)[^;]*from "[^"]*messages\/[\w-]+\.json"/.test(readFileSync(f, "utf8")),
    );
    expect(holds).toEqual([]);
    const empty = JSON.parse(readFileSync("lib/i18n/english/none.json", "utf8")) as object;
    expect(empty).toEqual({});
    const { imports } = JSON.parse(readFileSync("package.json", "utf8")) as {
      imports: Record<string, Record<string, string>>;
    };
    // "browser" first: the first that fits is taken.
    expect(Object.entries(imports["#english"]!)).toEqual([
      ["browser", "./lib/i18n/english/none.json"],
      ["default", "./messages/en.json"],
    ]);
  });

  it("a screen always hands a helper its translator", () => {
    expect(silent).toEqual([]);
    expect(atOnce).toEqual([]);
  });

  it("a module that reads English back brings the part it reads", () => {
    expect(notBrought).toEqual([]);
  });

  it.each(ENGLISH_PARTS.map((p) => [p]))("%s is as the catalogue has it", (part) => {
    const file = `lib/i18n/english/${part}.json`;
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(englishPart(part));
    expect(files.some((f) => readFileSync(f, "utf8").includes(`i18n/english/${part}.json`))).toBe(
      true,
    );
  });
});

describe("with nothing known, as in the browser", () => {
  it("English is silent and told once; a part brought later is heard", async () => {
    vi.resetModules();
    vi.doMock("#english", () => ({ default: {} }));
    const told = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { englishTr } = await import("./tr");
    const { knowEnglish } = await import("./english");
    const tr = englishTr("stop");
    expect(tr("button")).toBe("");
    expect(tr("button")).toBe("");
    expect(told).toHaveBeenCalledTimes(1);
    knowEnglish({ stop: { button: "Stop" } });
    expect(tr("button")).toBe("Stop");
    told.mockRestore();
    vi.doUnmock("#english");
    vi.resetModules();
  });
});
