// Every English text the clip editor can show, so words/en.json is complete by
// construction: what stands in a T() in its code, what its lists hold, and what
// its panels asked for when each was drawn. A test holds the file to this, and
// scripts/clip-editor-words.ts writes it.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { EDITOR_SCRIPTS } from "./page";
import type { Stage } from "./stage";
import { EDITOR_DIR, TEST_FILES, openStage, tour } from "./stage";

/** The texts of one argument: a plain one, or each a choice could come to. */
function textsOf(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return textsOf(node.expression);
  if (ts.isConditionalExpression(node))
    return [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const either = [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken];
    return either.includes(node.operatorToken.kind)
      ? [...textsOf(node.left), ...textsOf(node.right)]
      : [];
  }
  if (ts.isElementAccessExpression(node)) return textsOf(node.expression);
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(textsOf);
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.flatMap((p) =>
      ts.isPropertyAssignment(p) ? textsOf(p.initializer) : [],
    );
  }
  return [];
}

/** Functions that say one of their arguments through T(): which one, and for a list of choices where that stands. */
const SAYS: Readonly<Record<string, readonly [name: number, choices?: number]>> = {
  T: [0],
  btn: [0],
  row: [2],
  pickRow: [0, 2],
  checkRow: [0],
  fold: [1],
  expPick: [1, 2],
  expSlide: [1],
  expNum: [1],
  expBox1: [1],
  expSay: [0],
  able: [0],
  txtColour: [0],
};
/** [["srt", "srt, for most apps"], ...]: the words of each choice. */
const choicesOf = (node: ts.Node): string[] =>
  ts.isArrayLiteralExpression(node)
    ? node.elements.flatMap((e) =>
        ts.isArrayLiteralExpression(e) && e.elements[1] ? textsOf(e.elements[1]) : [],
      )
    : [];

/** What stands in the first place of every T() in a file, and in the same place of what calls T(). */
export function writtenIn(code: string, name: string): { exact: Set<string>; passed: Set<string> } {
  const exact = new Set<string>();
  const passed = new Set<string>();
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true);
  const look = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const called = node.expression.getText(file);
      const [name1, choices] = SAYS[called] ?? [];
      const said = name1 === undefined ? undefined : node.arguments[name1];
      const list = choices === undefined ? undefined : node.arguments[choices];
      for (const t of [...(said ? textsOf(said) : []), ...(list ? choicesOf(list) : [])])
        (called === "T" ? exact : passed).add(t);
    }
    ts.forEachChild(node, look);
  };
  look(file);
  return { exact, passed };
}

/** The names in the editor's lists, which reach T() as a value: what is not on a panel by itself is only seen here. */
const LISTS = `
  const out = new Set();
  const say = (v) => typeof v === "string" && v && out.add(v);
  const fields = ["name", "cat", "sub", "label", "about", "title", "group", "say", "why", "text"];
  const one = (d) => {
    if (!d || typeof d !== "object") return;
    for (const k of fields) if (!(k === "text" && d.draw)) say(d[k]);
    for (const q of Object.values(d.params || {})) { say(q.name); pairs(q.options); }
    pairs(d.options);
  };
  const pairs = (L) => Array.isArray(L) && L.forEach((x) => Array.isArray(x) && say(x[1]));
  for (const c of Object.values(CMD)) say(c.label || c.about);
  for (const R of [FX, JOINS, LOOKS, ANIMS, SFX, PANELS, PARAM, TXT_SHAPES, SOUNDS]) Object.values(R).forEach(one);
  for (const t of Object.values(TEXTS)) { say(t.name); say(t.cat); }
  MENUS.forEach((m) => { say(m[0]); say(m[2]); });
  for (const f of Object.values(TXT_FONTS)) say(f.name);
  for (const L of [TOOLS, GR_LEFT, GR_MID, GR_CHAN, GR_SCOPES, SND_TABS, EASE_NAMES]) pairs(L);
  for (const v of Object.values(SAVED)) v.forEach(say);
  Object.values(MASKS).forEach(say);
  Object.keys(fxSets).forEach(say);
  EXP_READY.forEach(one);
  Object.values(EXP_FORMATS).forEach((f) => f.forEach(say));
  Object.values(EXP_COVER).forEach((c) => say(c[0]));
  Object.values(GUIDES).forEach(say);
  Object.values(MAKES).forEach((m) => say(m[0]));
  // Kept in the project under these words, and shown in the person's own.
  ["Made here", "Recorded", "Starred", "Match", "My settings", "Saved by you", "For review"].forEach(say);
  // A ready-made title asks for its words when it is made.
  Object.values(TEXTS).forEach((t) => txtParts(t));
  EXP_STEPS.forEach(say);
  [...out].join("\\u0000")`;

/** The part of a key that only tells two meanings of one word apart: "Light|quality". */
export const MEANING = /\|(quality|mixing|profile|key|sound|video)$/;

/** Calls whose texts nobody sees: how a command is called, what is looked up, what the browser or a file reads. */
const UNSEEN =
  /^(console\.\w+|matchMedia|\$\$?|own|call|run|act|addEventListener|document\.\w+|fxJ|J|sndGroup|sndHitRow|txtShape)$|\.(addEventListener|querySelector(All)?|closest|matches|getContext|classList\.\w+|test|match|split|includes|startsWith|endsWith|setAttribute)$/;
const CALLED_FIRST = /^(call|run|act|cmd)$/;
/** Fields no one reads: what the search looks through, what a file or the browser takes. */
const UNSEEN_FIELDS = new Set(["tags", "css", "key", "type", "accept", "prog", "owned"]);
/** Parts of the files the editor writes, and names of keys, methods and browser features. */
const NO_WORDS =
  /^(Arrow\w+|Enter|Escape|Backspace|Delete|Tab|Home|End|Page\w+|GET|PUT|POST|Bearer |OpusHead|Picture\0|Sound\0|GIF89a|NETSCAPE2\.0|PK.*|RIFF|WAVEfmt |IHDR|IDAT|IEND|AX|NFD|WEBVTT\s*|TITLE: |FCM: .*|ScaleX( clip editor)?|\w+_\w+|WebGL2 is missing|no picture|Text|Sub|Node|look at this|Haettenschweiler|Hamburg 123|fill2?|(fill2?|line)( (fill2?|line|round|draw|pace|count|label|value|stars))+)$/;
/** What the check of a finished file finds, kept for us: a person reads that the file failed it. */
const FAULTS = new Set([
  "loose bytes at ",
  " is too long",
  "the index is not first",
  "counts differ",
  "times differ",
  "a packet lies outside",
  "packets left over",
  "packets overlap",
]);

/**
 * Texts in a file that look like words for a person and are not among the words
 * of the page: a sentence put together from pieces, or one that never meets T().
 */
export function pastT(code: string, name: string, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const isKnown = (t: string): boolean =>
    [t, t.trim(), t.charAt(0).toUpperCase() + t.slice(1)].some(
      (x) => known.has(x) || known.has(keyOf(x, known)),
    );
  const unseen = (node: ts.Node): boolean => {
    for (let at = node, from = node; at; from = at, at = at.parent) {
      if (ts.isFunctionLike(at)) return false;
      if (ts.isCallExpression(at)) {
        const f = at.expression.getText(file);
        const n = at.arguments.indexOf(from as ts.Expression);
        if (f === "cmd") {
          // Its second text is the name in the menu, unless it has a shorter one. The third is for Lex.
          const label = at.arguments[4]?.getText(file).includes("label:");
          return n !== 1 || !!label || from !== node;
        }
        if (CALLED_FIRST.test(f) ? n === 0 : UNSEEN.test(f)) return true;
      }
      if (ts.isPropertyAssignment(at) && UNSEEN_FIELDS.has(at.name.getText(file))) return true;
      if (
        ts.isBinaryExpression(at) &&
        /^[=!]==?$/.test(at.operatorToken.getText(file)) &&
        from === node
      )
        return true;
    }
    return false;
  };
  const check = (node: ts.Node, text: string): void => {
    const words = /^\p{Lu}[\p{L}'’]+/u.test(text) || /\p{L}{2,} \p{L}/u.test(text);
    if (!words || NO_WORDS.test(text) || FAULTS.has(text) || isKnown(text)) return;
    // Code inside a text: a style, a shader, a font, a drawing.
    if (/[{};<>=#]|px Archivo|^[a-z-]+: |, (cursive|serif|sans-serif|monospace)$/.test(text))
      return;
    if (unseen(node)) return;
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    out.push(`${name}:${line + 1}: ${text}`);
  };
  const inHtml = (node: ts.Node, html: string): void => {
    for (const m of html.matchAll(/>([^<>{}]*\p{L}{2}[^<>{}]*)(?:<|$)/gu)) check(node, m[1]!);
  };
  const look = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) {
      if (/<\w/.test(node.text)) inHtml(node, node.text);
      else check(node, node.text);
    }
    if (ts.isTemplateExpression(node)) {
      for (const part of [node.head, ...node.templateSpans.map((s) => s.literal)])
        inHtml(node, part.text);
    }
    ts.forEachChild(node, look);
  };
  look(file);
  return out;
}

/** Made-up names of the tests, and texts a person types: nobody translates those. */
const OURS = new Set([
  ...TEST_FILES.map((f) => f.name),
  "A test",
  "one two three",
  "four five six",
]);

const KEY_NUMBERS = /\d+(?:\.\d+)?/g;
/** words.js wordKey: a name with numbers in it is found under one key for all of them. */
function keyOf(text: string, written: ReadonlySet<string>): string {
  if (written.has(text) || /\{\d\}/.test(text)) return text;
  let n = 0;
  return text.replace(KEY_NUMBERS, () => `{${++n}}`);
}

/** All of them, in the order of the alphabet. A text with no letter in it says the same everywhere. */
export async function editorKeys(stage: Stage = openStage()): Promise<string[]> {
  const written = new Set<string>();
  const passed = new Set<string>();
  const page = join(process.cwd(), "lib", "clip-editor", "page.ts");
  for (const file of [...EDITOR_SCRIPTS.map((s) => join(EDITOR_DIR, `${s}.js`)), page]) {
    const found = writtenIn(readFileSync(file, "utf8"), file);
    found.exact.forEach((t) => written.add(t));
    found.passed.forEach((t) => passed.add(t));
  }
  const listed = stage.run<string>(
    `(() => { ${LISTS.replace(/\n {2}(\[\.\.\.out\])/, "\n  return $1")} })()`,
  );
  await tour(stage);
  const all = new Set([...written, "Clip editor"]);
  for (const t of passed) all.add(keyOf(t, written));
  for (const t of listed.split("\u0000")) all.add(t);
  for (const t of stage.asked) if (!OURS.has(t) && !all.has(t)) all.add(keyOf(t, written));
  return [...all]
    .filter((t) => /\p{L}/u.test(t.replace(/\{\d\}/g, "")) && !/^#[0-9a-f{}]+$/i.test(t))
    .sort((a, b) =>
      a.toLowerCase() < b.toLowerCase()
        ? -1
        : a.toLowerCase() > b.toLowerCase()
          ? 1
          : a < b
            ? -1
            : 1,
    );
}
