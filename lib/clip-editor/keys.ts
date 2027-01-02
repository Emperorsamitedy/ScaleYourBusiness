// Every English text the clip editor can show, so words/en.json is complete by
// construction: what stands in a T() in its code, what its lists hold, and what
// its panels asked for when each was drawn. A test holds the file to this, and
// scripts/clip-editor-words.ts writes it.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { scriptsOf } from "./page";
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

/** What stands in the first place of every T() in a file. */
export function writtenIn(code: string, name: string): Set<string> {
  const out = new Set<string>();
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true);
  const look = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === "T" && node.arguments[0]) {
      for (const t of textsOf(node.arguments[0])) out.add(t);
    }
    ts.forEachChild(node, look);
  };
  look(file);
  return out;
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
  for (const L of [TOOLS, GR_LEFT, GR_MID, GR_CHAN, GR_SCOPES, SND_TABS]) pairs(L);
  for (const v of Object.values(SAVED)) v.forEach(say);
  Object.values(MASKS).forEach(say);
  Object.keys(fxSets).forEach(say);
  EXP_READY.forEach(one);
  EXP_STEPS.forEach(say);
  [...out].join("\\u0000")`;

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
export async function editorKeys(stage: Stage = openStage({ lex: true })): Promise<string[]> {
  const written = new Set<string>();
  const page = join(process.cwd(), "lib", "clip-editor", "page.ts");
  for (const file of [...scriptsOf(true).map((s) => join(EDITOR_DIR, `${s}.js`)), page]) {
    for (const t of writtenIn(readFileSync(file, "utf8"), file)) written.add(t);
  }
  const listed = stage.run<string>(
    `(() => { ${LISTS.replace(/\n {2}(\[\.\.\.out\])/, "\n  return $1")} })()`,
  );
  await tour(stage);
  const all = new Set([...written, "Clip editor"]);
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
