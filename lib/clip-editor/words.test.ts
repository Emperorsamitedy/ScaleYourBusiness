// The editor's words: every one of them goes through T(), and every one of them
// is in the English file that a translation is made from.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { editorKeys } from "./keys";
import { scriptsOf } from "./page";
import { EDITOR_DIR, TEST_FILES, openStage, tour } from "./stage";

const english = JSON.parse(readFileSync(join(EDITOR_DIR, "words", "en.json"), "utf8")) as Record<
  string,
  string
>;
const REMAKE = "run: npx tsx scripts/clip-editor-words.ts";

describe("words/en.json", () => {
  it("holds every text the editor can show, and none it no longer does", async () => {
    const keys = await editorKeys();
    expect(keys.length).toBeGreaterThan(3000);
    expect(
      keys.filter((k) => english[k] === undefined),
      REMAKE,
    ).toEqual([]);
    expect(
      Object.keys(english).filter((k) => !keys.includes(k)),
      REMAKE,
    ).toEqual([]);
  }, 60_000);

  it("says each text as itself", () => {
    expect(Object.entries(english).filter(([k, v]) => k !== v)).toEqual([]);
  });
});

/** Marks out, innermost first: a text inside another one's gap is marked twice. */
function unmarked(s: string): string {
  let left = s;
  for (let was = ""; was !== left;) {
    was = left;
    left = left.replace(/\u27e6[^\u27e6\u27e7]*\u27e7/g, "");
  }
  return left;
}

/** What stays as it is in every language: what the person typed, file types, sizes, units and keys. */
const SAME_EVERYWHERE = new RegExp(
  [
    ...TEST_FILES.map((f) => f.name.replace(".", "\\.")),
    ...["A test( \\d+x\\d+)*", "\\bWords\\b", "\\b(one two three|one|two|three|four|five|six)\\b"],
    ...[
      "\\b(JPEG|PNG|GIF|WEBM|WEBP|WAV|MP4|LUFS|Ctrl|Shift|Alt)\\b",
      "\\d+ ?(s|p|K)\\b",
      "\\bF\\d+",
    ],
    ...["&#\\d+;"],
  ].join("|"),
  "g",
);

describe("nothing is said past T()", () => {
  it("on any panel, menu or list, with anything picked", async () => {
    const past = new Map<string, string>();
    for (const [where, html] of await tour(openStage({ marked: true, lex: true }))) {
      const said = html
        .replace(/\n/g, " ")
        .replace(/<svg[\s\S]*?<\/svg>/g, "")
        .replace(/<[^>]*>/g, (tag) =>
          [
            "",
            ...[...tag.matchAll(/ (?:aria-label|title|placeholder|label)="([^"]*)"/g)].map(
              (m) => m[1],
            ),
            "",
          ].join("\n"),
        );
      for (const line of said.split("\n")) {
        if (/\p{L}{2,}/u.test(unmarked(line).replace(SAME_EVERYWHERE, "")))
          past.set(line.trim(), where);
      }
    }
    expect([...past].map(([text, where]) => `${where}: ${text}`)).toEqual([]);
  }, 60_000);

  it("in the language of the page, numbers as well", () => {
    const { run } = openStage({
      locale: "hu-HU",
      words: { "{1} files": "{1} fájl", Words: "Szöveg" },
    });
    expect(run(`T("{1} files", 3)`)).toBe("3 fájl");
    expect(run(`T("Words")`)).toBe("Szöveg");
    expect(run(`T("Not there yet")`)).toBe("Not there yet");
    expect(run(`num(1.5, 1)`)).toBe("1,5");
  });
});

describe("what the files may not say", () => {
  it("names no outside editor and no model maker", () => {
    for (const s of [...scriptsOf(true), "lex", "plans"]) {
      const code = readFileSync(join(EDITOR_DIR, `${s}.js`), "utf8");
      expect(code.match(/claude|anthropic|capcut|davinci|after effects/gi), s).toBeNull();
    }
  });
});
