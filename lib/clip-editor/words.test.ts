// The editor's words: every one of them goes through T(), and every one of them
// is in the English file that a translation is made from.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MEANING, editorKeys, pastT } from "./keys";
import { EDITOR_SCRIPTS, editorPage, editorWords } from "./page";
import { EDITOR_DIR, TEST_FILES, openStage, openTestProject, tour } from "./stage";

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
    expect(Object.entries(english).filter(([k, v]) => k.replace(MEANING, "") !== v)).toEqual([]);
  });

  it("is where every visible text of the code is found", () => {
    const known = new Set(Object.keys(english));
    const past = EDITOR_SCRIPTS.flatMap((s) =>
      pastT(readFileSync(join(EDITOR_DIR, `${s}.js`), "utf8"), `${s}.js`, known),
    );
    expect(past, "put it through T(), as a whole sentence").toEqual([]);
  });

  it("would catch a text that goes past T(), and a sentence made of pieces", () => {
    const code = `note("Nothing was kept"); x.textContent = n + " clips were moved"; d.innerHTML = \`<b>Not said</b>\${n}\`;
      cmd("a.b", "Do a thing", { at: "n seconds on it" }); btn("Known"); T("Known too"); el.closest("li button");`;
    expect(pastT(code, "x.js", new Set(["Known", "Known too"]))).toEqual([
      "x.js:1: Nothing was kept",
      "x.js:1:  clips were moved",
      "x.js:1: Not said",
      "x.js:2: Do a thing",
    ]);
  });
});

describe("the Hungarian page", () => {
  it("has a word for every text, with the same gaps in it", async () => {
    const words = await editorWords("hu-HU");
    expect(Object.keys(english).filter((k) => !words[k]?.trim())).toEqual([]);
    const gaps = (t: string) => [...new Set(t.match(/\{\d\}/g))].sort().join();
    expect(Object.keys(english).filter((k) => gaps(k) !== gaps(words[k]!))).toEqual([]);
  });

  it("carries them", async () => {
    const words = await editorWords("hu-HU");
    const page = editorPage({ projectId: "p", locale: "hu-HU", words });
    const data = JSON.parse(
      page.split('<script type="application/json" id="data">')[1]!.split("</script>")[0]!,
    ) as { words: Record<string, string> };
    expect(data.words.Undo).toBe("Visszavon\u00e1s");
    expect(data.words.kept).toBe(words.kept);
    expect(page).toContain(`aria-label="${words.Redo}"`);
  });

  it("gives one English word with two meanings two words", async () => {
    const words = await editorWords("hu-HU");
    const { run } = openStage({ locale: "hu-HU", words: { ...words } });
    for (const two of ["Light|quality", "Screen|mixing", "Main|profile"]) {
      expect(run(`T("${two}")`), two).not.toBe(run(`T("${two.split("|")[0]}")`));
    }
    // And no page ever shows the part that tells them apart.
    expect(openStage().run(`T("Light|quality")`)).toBe("Light");
  });

  it("finds an effect by its Hungarian name and by its English one", async () => {
    const words = await editorWords("hu-HU");
    const { run } = openStage({ locale: "hu-HU", words: { ...words } });
    const [id, name] = run<string>(
      `Object.values(FX).find((f) => T(f.name) !== f.name).id + "|" + Object.values(FX).find((f) => T(f.name) !== f.name).name`,
    ).split("|") as [string, string];
    for (const q of [name, run<string>(`T(${JSON.stringify(name)})`)]) {
      run(`UI.shelf.effects = { q: ${JSON.stringify(q)}, cat: "All" }`);
      expect(run<string>(`shelf("effects", Object.values(FX), { act: "fx-add" })`), q).toContain(
        `data-id="${id}"`,
      );
    }
  });
});

describe("numbers, keys and searches in Hungarian", () => {
  const open = async () =>
    openStage({ locale: "hu-HU", words: { ...(await editorWords("hu-HU")) } }).run;

  it("writes a number in a sentence with a comma, and reads it back", async () => {
    const run = await open();
    expect(run(`T("{1} kHz", 1.25)`)).toBe("1,25 kHz");
    expect(run(`T(29.97)`)).toBe("29,97");
    expect(run(`T("{1} kHz", "1.25")`)).toBe("1.25 kHz");
    expect(openStage().run(`T("{1} kHz", 1.25)`)).toBe("1.25 kHz");
  });

  it("keeps the side of a typed 30% left", async () => {
    const run = await open();
    expect(run(`readNumber(PARAM.pan.unit(-0.3), PARAM.pan)`)).toBeCloseTo(-0.3);
    expect(run(`readNumber(PARAM.pan.unit(0.3), PARAM.pan)`)).toBeCloseTo(0.3);
    expect(openStage().run(`readNumber("30% left", PARAM.pan)`)).toBeCloseTo(-0.3);
  });

  it("calls the keys what a Hungarian keyboard calls them", async () => {
    const run = await open();
    expect(run(`keyName(" ")`)).toBe("Sz\u00f3k\u00f6z");
    expect(run(`keyName("Home")`)).toBe("Home");
    expect(run(`keyName("ArrowLeft")`)).toBe("Bal ny\u00edl");
    expect(run(`keyName("ctrl+z")`)).toBe(openStage().run(`keyName("ctrl+z")`));
  });

  it("finds a word typed without its accents", async () => {
    const run = await open();
    expect(
      run(`findBy({ name: own("H\u00e1tt\u00e9r, \u0171r") }).includes(foldText("HATTER, ur"))`),
    ).toBe(true);
  });
});

describe("a person's own words", () => {
  const TYPED = "Undo Words Save";

  it("are drawn as they were typed, on the video and on the cards of a finished file", async () => {
    // Every word that goes through T() comes out between marks.
    const stage = openStage({ marked: true });
    await openTestProject(stage);
    stage.run(`call("text.add", { text: ${JSON.stringify(TYPED)} })`);
    stage.drawn.length = 0;
    stage.run(
      `txtPaint(document.createElement("canvas").getContext("2d"), S.items.at(-1), 1, 1080, 1920, false)`,
    );
    const letters = stage.drawn.join("");
    expect(letters.replace(/\s/g, "")).toContain(TYPED.replace(/\s/g, ""));
    expect(letters).not.toMatch(/[\u27e6\u27e7]/);

    stage.drawn.length = 0;
    stage.run(
      `expCard({ ...EXP_BASE, startText: ${JSON.stringify(TYPED)}, startSub: "Undo" }, "start", 1080, 1920)`,
    );
    expect(stage.drawn.join(" ")).toContain("Undo");
    expect(stage.drawn.join("")).not.toMatch(/[\u27e6\u27e7]/);
  });

  it("stay as they are in the library, and an example becomes a word once, when it is put in", async () => {
    const stage = openStage({ locale: "hu-HU", words: { ...(await editorWords("hu-HU")) } });
    await openTestProject(stage);
    stage.run(`media[0].name = "Undo"; media[0].bin = "Shoot"`);
    expect(stage.run<string>("PANELS.clips.html()")).toContain("Undo");
    stage.run(`call("text.add", {})`);
    expect(stage.run("S.items.at(-1).text")).toBe("Az \u00d6n sz\u00f6vege");
  });
});

describe("the sound worker", () => {
  it("gets functions that need nothing of the page, such as its words", () => {
    const { run } = openStage();
    const code = run<string>(`(() => {
      let code = "";
      globalThis.Blob = class { constructor(parts) { code = parts.join(""); } };
      globalThis.URL = { createObjectURL: () => "blob:x" };
      sndHandMade();
      return code;
    })()`);
    expect(code.length).toBeGreaterThan(20_000);
    expect(code).not.toMatch(/(?<![\w.$])T\(/);
    expect(code.match(/.{0,60}\b(PAGE|WORDS|document)\b.{0,40}/g) ?? []).toEqual([]);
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
    // Names of real letters, alone on their button.
    "^\\s*(Archivo|Impact|Arial Black|Trebuchet|Georgia|Times|Courier)\\s*$",
  ].join("|"),
  "g",
);

describe("nothing is said past T()", () => {
  it("on any panel, menu or list, with anything picked", async () => {
    const past = new Map<string, string>();
    for (const [where, html] of await tour(openStage({ marked: true }))) {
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
    for (const s of [...EDITOR_SCRIPTS, "lex", "plans"]) {
      const code = readFileSync(join(EDITOR_DIR, `${s}.js`), "utf8");
      expect(code.match(/claude|anthropic|capcut|davinci|after effects/gi), s).toBeNull();
    }
  });
});
