// Which words each page's own browser code can say (lib/i18n/page-words.ts).
//
// Walks the imports from every page, notes each file that runs in the
// browser, and reads which catalogue branches it asks for. The answer is
// lib/i18n/page-words.json, which the pages send and nothing else:
//
//   npm run words:pages
//
// lib/i18n/page-words.test.ts runs the same walk and fails when a branch is
// used and not sent, so a page can never show a key in place of a sentence.
// When in doubt the walk takes the whole branch.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";
import ts from "typescript";
import { pickWords } from "../lib/i18n/page-words";
import type { Words } from "../lib/i18n/page-words";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = "lib/i18n/page-words.json";
const ENGLISH_DIR = "lib/i18n/english";

/**
 * The parts of the English catalogue some browser code matches stored
 * sentences against (lib/i18n/english.ts): one file each, brought in by the
 * module that reads them. browser-english.test.ts holds the two together.
 */
export const ENGLISH_PARTS: readonly string[] = [
  "authWords",
  "connectionsWords",
  "content.stored",
  "customersWords",
  "econWords",
  "hoursWords",
  "intake.error",
  "intake.tape.name",
  "ledgerWords",
  "pipeline.stageInline",
  "queueWords",
  "reportWords.gap",
  "siteWords",
  "studio.niche",
  "studio.video.refusal",
  "supportWords",
  "watchWords",
];

/** Pure: what one of those files holds. */
export const englishPart = (path: string): Words => pickWords(english as Words, [path]);

type Tree = { [key: string]: string | Tree };
const english = JSON.parse(readFileSync(join(ROOT, "messages/en.json"), "utf8")) as Tree;

/** The one frame around every page, mounted in app/layout.tsx. */
export const FRAME = "components/nav/AppFrame.tsx";
/**
 * Files of the frame that a page may take a helper from without drawing the
 * frame: the walk from a page stops at them. What may be taken is in
 * page-words.test.ts.
 */
export const FRAME_FILES: readonly string[] = [FRAME, "components/nav/LexPanel.tsx"];
/**
 * Parts of the frame drawn only once its later words are there
 * (components/locale/Words.tsx useLaterWords): Lex's conversation, a decision
 * opened in place, and the note to ScaleX.
 */
export const LATER: readonly string[] = [
  "components/nav/LexView.tsx",
  "components/proposals/ReviewSheet.tsx",
  "components/notes/NoteSheet.tsx",
];

/** The hooks that hand out a translator, and the branch each has when none is named. */
const HOOKS: Record<string, string | null> = {
  useTranslations: null,
  useTr: null,
  useCn: "connections",
};

/**
 * Where the branch is not written where the hook is called. Each is here with
 * what it needs; any other one fails the test.
 */
export const DYNAMIC: Record<string, { why: string; words: readonly string[] }> = {
  "components/sheet/useTr.ts useTranslations(namespace)": {
    why: "the hook itself: each caller of useTr is read where it calls",
    words: [],
  },
  "components/connections/useCn.tsx useTranslations(namespace)": {
    why: "the hook itself: each caller of useCn is read where it calls",
    words: [],
  },
  "components/chat/ChatScreen.tsx useMessages()": {
    why: "chipQuestions reads the suggested questions",
    words: ["home.ask.chip"],
  },
  "components/nav/LexView.tsx useMessages()": {
    why: "chipQuestions reads the suggested questions",
    words: ["home.ask.chip"],
  },
  "components/locale/Words.tsx useMessages()": {
    why: "adds a page's words to the frame's",
    words: [],
  },
  "components/marketing/LandingV2.tsx useMessages()": {
    why: "holds the page's own words while the language changes",
    words: [],
  },
};

/** Files whose dotted strings are names of something else, never words. */
const NOT_WORDS: readonly string[] = ["lib/auth/role-actions.ts"];

/** A branch used nearly whole is listed whole: the list stays short. */
const WHOLE_FROM = 0.6;
/** A branch this small is not worth taking apart. */
const SMALL = 1_200;

const at = (path: string): string | Tree | undefined => {
  let here: string | Tree | undefined = english;
  for (const key of path.split(".")) {
    if (here === undefined || typeof here === "string") return undefined;
    here = Object.hasOwn(here, key) ? here[key] : undefined;
  }
  return here;
};
const sizeOf = (path: string) => JSON.stringify(at(path) ?? "").length;

export interface Read {
  client: boolean;
  imports: string[];
  /** Branches and single words this file asks for. */
  uses: Set<string>;
  /** It hands a translator over the whole catalogue a key it was given. */
  anyKey: boolean;
  /** Strings that are a path in the catalogue. */
  paths: Set<string>;
  dynamic: string[];
}

const reads = new Map<string, Read>();
const sources = new Map<string, ts.SourceFile>();

function source(file: string): ts.SourceFile {
  let sf = sources.get(file);
  if (!sf) {
    sf = ts.createSourceFile(
      file,
      readFileSync(join(ROOT, file), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    sources.set(file, sf);
  }
  return sf;
}

/** Reads this text in a file's place: for a test, which has no such file. */
export function pretend(file: string, text: string): Read {
  sources.set(
    file,
    ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX),
  );
  reads.delete(file);
  return readFile(file);
}

/** The file an import names, from the repo's root; null for a package, a stylesheet or data. */
function fileOf(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? posix.normalize(spec.slice(2))
    : spec.startsWith(".")
      ? posix.join(posix.dirname(from), spec)
      : null;
  if (base === null) return null;
  for (const end of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const full = join(ROOT, base + end);
    if (existsSync(full) && statSync(full).isFile()) {
      return /\.tsx?$/.test(base + end) ? base + end : null;
    }
  }
  return null;
}

const bare = (e: ts.Expression): ts.Expression =>
  ts.isAsExpression(e) ||
  ts.isSatisfiesExpression(e) ||
  ts.isParenthesizedExpression(e) ||
  ts.isNonNullExpression(e)
    ? bare(e.expression)
    : e;

/** What a name at the top of a file stands for, there or in the file it is imported from. */
function constant(file: string, name: string, deep = 0): ts.Expression | null {
  if (deep > 3) return null;
  for (const s of source(file).statements) {
    if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const) {
      for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) {
          return bare(d.initializer);
        }
      }
    }
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)) {
      const named = s.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named)) continue;
      for (const e of named.elements) {
        if (e.name.text !== name) continue;
        const from = fileOf(file, s.moduleSpecifier.text);
        return from ? constant(from, (e.propertyName ?? e.name).text, deep + 1) : null;
      }
    }
  }
  return null;
}

/** The paths a key can be: itself, a template's branch, either side of a choice. Null: any. */
function keysOf(file: string, arg: ts.Expression | undefined): string[] | null {
  if (!arg) return null;
  const e = bare(arg);
  if (ts.isStringLiteralLike(e)) return [e.text];
  if (ts.isTemplateExpression(e)) {
    const cut = e.head.text.lastIndexOf(".");
    return cut > 0 ? [e.head.text.slice(0, cut)] : null;
  }
  if (ts.isConditionalExpression(e)) {
    const a = keysOf(file, e.whenTrue);
    const b = keysOf(file, e.whenFalse);
    return a && b ? [...a, ...b] : null;
  }
  if (ts.isIdentifier(e)) {
    const fixed = constant(file, e.text);
    return fixed !== null && ts.isStringLiteralLike(fixed) ? [fixed.text] : null;
  }
  // WORDS[state]: any of the strings that table holds.
  if (ts.isElementAccessExpression(e) && ts.isIdentifier(e.expression)) {
    const table = constant(file, e.expression.text);
    if (table === null || !ts.isObjectLiteralExpression(table)) return null;
    const keys: string[] = [];
    for (const p of table.properties) {
      const value = ts.isPropertyAssignment(p) ? bare(p.initializer) : null;
      if (value === null || !ts.isStringLiteralLike(value)) return null;
      keys.push(value.text);
    }
    return keys;
  }
  return null;
}

/** `import type`, or nothing but types in the braces: gone before the browser. */
function onlyTypes(n: ts.ImportDeclaration): boolean {
  const c = n.importClause;
  if (!c) return false;
  if (c.isTypeOnly) return true;
  const named = c.namedBindings;
  return (
    !c.name &&
    named !== undefined &&
    ts.isNamedImports(named) &&
    named.elements.length > 0 &&
    named.elements.every((e) => e.isTypeOnly)
  );
}

/** Whether a parameter, plain or taken apart, makes this name. */
function holds(name: ts.BindingName, text: string): boolean {
  if (ts.isIdentifier(name)) return name.text === text;
  return name.elements.some((e) => ts.isBindingElement(e) && holds(e.name, text));
}

const AFTER_HOOKS = /^use(Effect|LayoutEffect|Memo|Callback)$/;

/** Pure but for reading: what one file imports and which words it asks for. */
export function readFile(file: string): Read {
  const known = reads.get(file);
  if (known) return known;
  const sf = source(file);
  const head = sf.statements[0];
  const out: Read = {
    client:
      head !== undefined &&
      ts.isExpressionStatement(head) &&
      ts.isStringLiteral(head.expression) &&
      head.expression.text === "use client",
    imports: [],
    uses: new Set(),
    anyKey: false,
    paths: new Set(),
    dynamic: [],
  };
  reads.set(file, out);

  /** Where each translator was given its name, and the branch it is over ("" for the whole catalogue). */
  const over = new Map<ts.Node, Map<string, string>>();
  /** The branch a name stands for where it is read; null when it is not a translator made here. */
  const branchAt = (n: ts.Identifier): string | null => {
    for (let up: ts.Node | undefined = n.parent; up; up = up.parent) {
      const named = over.get(up)?.get(n.text);
      if (named !== undefined) return named;
      // Given to this function: whoever gave it was read as handing it over.
      if (ts.isFunctionLike(up) && up.parameters.some((q) => holds(q.name, n.text))) return null;
    }
    return null;
  };
  const whole = (branch: string) => {
    if (branch === "") out.anyKey = true;
    else out.uses.add(branch);
  };
  const say = (branch: string, keys: string[] | null) => {
    if (keys === null) return whole(branch);
    for (const key of keys) {
      const path = branch === "" ? key : `${branch}.${key}`;
      // A key the branch does not have: read as "any", so nothing is missed.
      if (at(path) === undefined) whole(branch);
      else out.uses.add(path);
    }
  };

  /** The branch a hook is called for; undefined when it cannot be read. */
  const branchOf = (call: ts.CallExpression, hook: string): string | undefined => {
    const arg = call.arguments[0];
    if (!arg) return HOOKS[hook] ?? "";
    const keys = keysOf(file, arg);
    return keys?.length === 1 ? keys[0] : undefined;
  };

  const hookCall = (call: ts.CallExpression, hook: string) => {
    const branch = branchOf(call, hook);
    if (branch === undefined) {
      const text = call.arguments[0] ? bare(call.arguments[0]).getText(sf) : "";
      out.dynamic.push(`${file} ${hook}(${text})`);
      return;
    }
    // What the translator is called from here on, when it is given a name.
    let up: ts.Node = call.parent;
    while (ts.isAsExpression(up) || ts.isParenthesizedExpression(up)) up = up.parent;
    const name = (n: string) => {
      let scope: ts.Node = up;
      while (!ts.isBlock(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
      over.set(scope, (over.get(scope) ?? new Map<string, string>()).set(n, branch));
    };
    if (hook === "useTranslations") {
      if (ts.isVariableDeclaration(up) && ts.isIdentifier(up.name)) return void name(up.name.text);
      if (ts.isCallExpression(up) && bare(up.expression) === call) {
        return say(branch, keysOf(file, up.arguments[0]));
      }
      return whole(branch);
    }
    // useTr and useCn answer { tr | t, locale }.
    if (ts.isPropertyAccessExpression(up) && ts.isVariableDeclaration(up.parent)) {
      const d = up.parent;
      if (up.name.text === "locale") return;
      if (ts.isIdentifier(d.name)) return void name(d.name.text);
    }
    if (ts.isVariableDeclaration(up) && ts.isObjectBindingPattern(up.name)) {
      for (const e of up.name.elements) {
        const prop = (e.propertyName ?? e.name).getText(sf);
        if (prop === "locale") continue;
        if (ts.isIdentifier(e.name) && !e.dotDotDotToken) name(e.name.text);
        else whole(branch);
      }
      return;
    }
    whole(branch);
  };

  const first = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n)) {
      if (!onlyTypes(n) && ts.isStringLiteral(n.moduleSpecifier)) {
        const to = fileOf(file, n.moduleSpecifier.text);
        if (to) out.imports.push(to);
      }
      return;
    }
    if (ts.isExportDeclaration(n) && n.moduleSpecifier && !n.isTypeOnly) {
      if (ts.isStringLiteral(n.moduleSpecifier)) {
        const to = fileOf(file, n.moduleSpecifier.text);
        if (to) out.imports.push(to);
      }
      return;
    }
    if (ts.isCallExpression(n)) {
      if (n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = n.arguments[0];
        const to = arg && ts.isStringLiteralLike(arg) ? fileOf(file, arg.text) : null;
        if (to) out.imports.push(to);
      } else if (ts.isIdentifier(n.expression)) {
        if (n.expression.text === "useMessages") out.dynamic.push(`${file} useMessages()`);
        else if (Object.hasOwn(HOOKS, n.expression.text)) hookCall(n, n.expression.text);
      }
    }
    if (ts.isStringLiteralLike(n) && n.text.includes(".") && at(n.text) !== undefined) {
      out.paths.add(n.text);
    }
    if (ts.isTemplateExpression(n)) {
      const branch = n.head.text.slice(0, Math.max(0, n.head.text.lastIndexOf(".")));
      if (branch !== "" && at(branch) !== undefined) out.paths.add(branch);
    }
    ts.forEachChild(n, first);
  };
  first(sf);

  const second = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n)) return;
    const branch = ts.isIdentifier(n) ? branchAt(n) : null;
    if (branch !== null) {
      const up = n.parent;
      const named =
        (ts.isVariableDeclaration(up) && up.name === n) ||
        ts.isBindingElement(up) ||
        ts.isParameter(up) ||
        (ts.isPropertyAccessExpression(up) && up.name === n) ||
        (ts.isPropertyAssignment(up) && up.name === n) ||
        (ts.isJsxAttribute(up) && up.name === n) ||
        ts.isPropertySignature(up) ||
        // <p>, <a>: an element, not a name.
        ((ts.isJsxOpeningLikeElement(up) || ts.isJsxClosingElement(up)) && up.tagName === n) ||
        ts.isTypeQueryNode(up);
      const watched =
        ts.isArrayLiteralExpression(up) &&
        ts.isCallExpression(up.parent) &&
        ts.isIdentifier(up.parent.expression) &&
        AFTER_HOOKS.test(up.parent.expression.text);
      if (named || watched) {
        // Its own name, or what an effect waits on: no words asked for.
      } else if (ts.isCallExpression(up) && up.expression === n) {
        say(branch, keysOf(file, up.arguments[0]));
      } else if (
        ts.isPropertyAccessExpression(up) &&
        up.expression === n &&
        ts.isCallExpression(up.parent) &&
        up.parent.expression === up
      ) {
        say(branch, keysOf(file, up.parent.arguments[0]));
      } else {
        // Handed to something else, which may ask it for anything.
        whole(branch);
      }
    }
    ts.forEachChild(n, second);
  };
  second(sf);
  return out;
}

/** Every file that runs in the browser for `entry`. The walk stops at `stop`. */
export function browserFiles(
  entry: string,
  { client = false, stop = [] }: { client?: boolean; stop?: readonly string[] } = {},
): string[] {
  const seen = new Set<string>();
  const found = new Set<string>();
  const queue: [string, boolean][] = [[entry, client]];
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [file, above] = next;
    if (file !== entry && stop.includes(file)) continue;
    const read = readFile(file);
    const inBrowser = above || read.client;
    const id = `${file} ${inBrowser}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (inBrowser) found.add(file);
    for (const to of read.imports) queue.push([to, inBrowser]);
  }
  return [...found].sort();
}

/** The catalogue paths these files can ask for, and the hooks nobody has accounted for. */
export function wordsOf(files: readonly string[]): { words: string[]; unknown: string[] } {
  const words = new Set<string>();
  const unknown: string[] = [];
  const all = files.map((f) => [f, readFile(f)] as const);
  for (const [, read] of all) {
    for (const w of read.uses) words.add(w);
    for (const d of read.dynamic) {
      const listed = DYNAMIC[d];
      if (listed) listed.words.forEach((w) => words.add(w));
      else unknown.push(d);
    }
  }
  // A translator over the whole catalogue was given a key from elsewhere: every
  // string among these files that is a path in the catalogue may be that key.
  if (all.some(([, r]) => r.anyKey)) {
    for (const [f, r] of all) if (!NOT_WORDS.includes(f)) r.paths.forEach((w) => words.add(w));
  }
  for (const w of words) if (at(w) === undefined) unknown.push(`no such words: ${w}`);
  return { words: outermost([...words]), unknown };
}

/** Pure: the paths without the ones another path already holds. */
export function outermost(paths: readonly string[]): string[] {
  const all = new Set(paths);
  return [...all]
    .filter((p) => {
      for (let cut = p.lastIndexOf("."); cut > 0; cut = p.lastIndexOf(".", cut - 1)) {
        if (all.has(p.slice(0, cut))) return false;
      }
      return true;
    })
    .sort();
}

/** Pure: the paths of `used` that nothing in `sent` holds. */
export function notSent(used: readonly string[], sent: readonly string[]): string[] {
  const have = new Set(sent);
  const held = (p: string): boolean => {
    if (have.has(p)) return true;
    const branch = at(p);
    // Every word of a branch is held when each of its parts is.
    if (branch !== undefined && typeof branch !== "string" && Object.keys(branch).length > 0) {
      if (sent.some((s) => s.startsWith(`${p}.`))) {
        return Object.keys(branch).every((k) => above(`${p}.${k}`) || held(`${p}.${k}`));
      }
    }
    return above(p);
  };
  const above = (p: string): boolean => {
    for (let cut = p.length; cut > 0; cut = p.lastIndexOf(".", cut - 1)) {
      if (have.has(p.slice(0, cut))) return true;
    }
    return false;
  };
  return used.filter((p) => !held(p));
}

/** Small branches, and ones used nearly whole, are listed whole. */
function tidy(paths: readonly string[]): string[] {
  let out = outermost(paths);
  const depth = Math.max(0, ...out.map((p) => p.split(".").length));
  for (let d = depth - 1; d >= 1; d--) {
    const under = new Map<string, number>();
    for (const p of out) {
      const parts = p.split(".");
      if (parts.length <= d) continue;
      const branch = parts.slice(0, d).join(".");
      under.set(branch, (under.get(branch) ?? 0) + sizeOf(p));
    }
    const closed = [...under].filter(([b, used]) => {
      const size = sizeOf(b);
      return size <= SMALL || used / size >= WHOLE_FROM;
    });
    out = outermost([...out, ...closed.map(([b]) => b)]);
  }
  return out;
}

/** Every page, and every folder of app/ with a layout that sends words. */
function appFiles(): { pages: string[]; layouts: string[] } {
  const pages: string[] = [];
  const layouts: string[] = [];
  const look = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const path = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (path !== "app/api") look(path);
      } else if (/^(page|not-found|error|loading|template)\.tsx$/.test(e.name)) pages.push(path);
      else if (e.name === "layout.tsx" && dir !== "app") layouts.push(dir);
    }
  };
  look("app");
  return { pages: pages.sort(), layouts: layouts.sort() };
}

/** A folder of app/ as the list names it: "/intake". */
export const routeOf = (dir: string) => dir.slice("app".length) || "/";

export interface PageWordsList {
  /** Sent with every page: the frame around it. */
  always: string[];
  /** Fetched once the frame is up: Lex's conversation and what opens over a page. */
  later: string[];
  /** Sent by each folder's layout (the front page sends its own). */
  pages: Record<string, string[]>;
}

/** What the layouts around a page send. */
export const sentBy = (pages: Record<string, readonly string[]>, layouts: readonly string[]) =>
  layouts.flatMap((dir) => pages[routeOf(dir)] ?? []);

export interface PageNeed {
  page: string;
  words: string[];
  unknown: string[];
  /** The layouts around it that send words, outermost first. */
  layouts: string[];
}

export function frameNeeds() {
  const always = wordsOf(browserFiles(FRAME, { client: true, stop: LATER }));
  const later = LATER.map((f) => wordsOf(browserFiles(f, { client: true })));
  return {
    always,
    later: {
      words: outermost(later.flatMap((l) => l.words)),
      unknown: later.flatMap((l) => l.unknown),
    },
  };
}

export function pageNeeds(): PageNeed[] {
  const { pages, layouts } = appFiles();
  return pages.map((page) => ({
    page,
    ...wordsOf(browserFiles(page, { stop: FRAME_FILES })),
    layouts:
      page === "app/page.tsx"
        ? ["app"]
        : layouts.filter((dir) => page.startsWith(`${dir}/`)).sort((a, b) => a.length - b.length),
  }));
}

function make(): PageWordsList {
  const frame = frameNeeds();
  const always = tidy(frame.always.words);
  const later = tidy(notSent(frame.later.words, always));
  const pages: Record<string, string[]> = {};
  const all = pageNeeds();
  const folders = [...new Set(all.flatMap((p) => p.layouts))].sort();
  // From the outside in: what a folder around a page sends, the page's own need not.
  for (const dir of folders) {
    const words = all
      .filter((p) => p.layouts.at(-1) === dir)
      .flatMap((p) => notSent(p.words, [...always, ...sentBy(pages, p.layouts)]));
    pages[routeOf(dir)] = tidy(words);
  }
  return { always, later, pages };
}

const bytes = (paths: readonly string[]) => paths.reduce((n, p) => n + p.length + sizeOf(p), 0);

/** Written the way the format check wants it. */
async function write(file: string, value: unknown): Promise<void> {
  const path = join(ROOT, file);
  const options = (await resolveConfig(path)) ?? {};
  writeFileSync(path, await format(JSON.stringify(value), { ...options, filepath: path }));
}

async function main(): Promise<void> {
  const list = make();
  await write(OUT, list);
  for (const part of ENGLISH_PARTS) await write(`${ENGLISH_DIR}/${part}.json`, englishPart(part));
  console.log(`always ${bytes(list.always)}, later ${bytes(list.later)}`);
  for (const [route, words] of Object.entries(list.pages)) console.log(route, bytes(words));
  for (const p of pageNeeds()) {
    for (const u of p.unknown) console.error(`${p.page}: ${u}`);
    const gone = notSent(p.words, [...list.always, ...sentBy(list.pages, p.layouts)]);
    if (gone.length > 0) {
      console.error(`${p.page}: no layout.tsx around it sends ${gone.join(", ")}`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
