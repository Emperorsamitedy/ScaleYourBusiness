// The editor's own scripts, run in node with small stand-ins for a browser:
// enough for its list of commands, its panels and its words to be tested
// without one. Nothing is drawn and nothing is sent. Used by the tests and by
// scripts/clip-editor-words.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { emptyDocument } from "../clips/document";
import { EDITOR_SCRIPTS } from "./page";

export const EDITOR_DIR = join(process.cwd(), "public", "clip-editor");

/** An object that answers anything: a canvas, a sound desk, the graphics card. */
function anything(own: Record<string, unknown> = {}): unknown {
  const made = new Map<string | symbol, unknown>(Object.entries(own));
  const it: unknown = new Proxy(function stand() {}, {
    get(_, key) {
      if (made.has(key)) return made.get(key);
      if (key === Symbol.toPrimitive) return () => 1;
      if (key === Symbol.iterator) return function* () {};
      if (key === "then") return undefined;
      const v = anything();
      made.set(key, v);
      return v;
    },
    set(_, key, v) {
      made.set(key, v);
      return true;
    },
    apply: () => anything(),
    construct: () => anything() as object,
    has: () => true,
  });
  return it;
}

/** A page element that remembers what is written to it. */
function element(tag = "div"): Record<string, unknown> {
  const attrs = new Map<string, string>();
  const el: Record<string, unknown> = {
    tagName: tag.toUpperCase(),
    innerHTML: "",
    textContent: "",
    value: "",
    title: "",
    hidden: false,
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    children: [],
    clientWidth: 800,
    clientHeight: 400,
    offsetWidth: 100,
    offsetHeight: 40,
    scrollTop: 0,
    width: 300,
    height: 150,
    files: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    getAttribute: (k: string) => attrs.get(k) ?? null,
    setAttribute: (k: string, v: unknown) => void attrs.set(k, String(v)),
    removeAttribute: (k: string) => void attrs.delete(k),
    hasAttribute: (k: string) => attrs.has(k),
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 800,
      bottom: 400,
      width: 800,
      height: 400,
    }),
    closest: () => null,
    matches: () => false,
    contains: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    getContext: () => anything(),
    play: () => Promise.resolve(),
  };
  for (const k of [
    ...["addEventListener", "removeEventListener", "append", "prepend", "remove", "replaceWith"],
    ...["focus", "blur", "click", "showModal", "show", "close", "pause", "load", "select"],
    ...["scrollIntoView", "setPointerCapture", "insertAdjacentHTML", "replaceChildren", "before"],
  ]) {
    el[k] = () => undefined;
  }
  return el;
}

/** What a browser keeps between pages: two stages given the same one are two tabs of it, or one tab opened again. */
export class Browser {
  /** store name -> key -> record */
  readonly kept = new Map<string, Map<string, Record<string, unknown>>>();
  readonly locks = new Set<string>();

  indexedDB(): unknown {
    const later = (fn: () => void) => setImmediate(fn);
    const ask = (result: unknown) => {
      const q: { result: unknown; onsuccess?: () => void } = { result };
      later(() => q.onsuccess?.());
      return q;
    };
    const store = (name: string) => {
      const all = this.kept.get(name)!;
      const copy = (v: unknown): unknown => (v === undefined ? undefined : structuredClone(v));
      return {
        get: (id: string) => ask(copy(all.get(id))),
        getAll: () => ask([...all.values()].map(copy)),
        put: (v: { id: string }) => ask(all.set(v.id, copy({ ...v }) as Record<string, unknown>)),
        delete: (id: string) => ask(all.delete(id)),
        index: (key: string) => ({
          getAll: (v: unknown) => ask([...all.values()].filter((x) => x[key] === v).map(copy)),
        }),
      };
    };
    const db = {
      createObjectStore: (name: string) => {
        this.kept.set(name, new Map());
        return { createIndex: () => undefined };
      },
      transaction: () => {
        const t: { objectStore: typeof store; oncomplete?: () => void } = { objectStore: store };
        later(() => t.oncomplete?.());
        return t;
      },
    };
    return {
      open: () => {
        const q: Record<string, unknown> = { result: db };
        const fresh = this.kept.size === 0;
        later(() => {
          if (fresh && this.kept.size === 0) (q.onupgradeneeded as (() => void) | undefined)?.();
          (q.onsuccess as (() => void) | undefined)?.();
        });
        return q;
      },
    };
  }
}

/** Lets everything that waits for an answer go on, several answers deep. */
export const settle = async (turns = 40): Promise<void> => {
  for (let n = 0; n < turns; n++) await new Promise((ok) => setImmediate(ok));
};

export interface Stage {
  /** Runs a line in the editor's own scope and gives back what it comes to. */
  run: <T = unknown>(code: string) => T;
  /** The English text of every word asked for so far. */
  asked: Set<string>;
  /** What was written on a picture with letters, in order. */
  drawn: string[];
  /** A key pressed on the page, as a browser tells about it. True when the editor took it. */
  key: (e: {
    key: string;
    code?: string;
    ctrl?: boolean;
    alt?: boolean;
    shift?: boolean;
  }) => boolean;
  /** The page is closed: what it held is free for the next one. */
  close: () => void;
  /** What was asked of the server, in order. */
  sent: { url: string; method: string; body: unknown }[];
  /** How the next questions to the server are answered. */
  answer: (
    fn: (url: string, method: string, body: unknown) => { status: number; data?: unknown },
  ) => void;
}

/** The editor, standing but with no project open yet. */
export function openStage(
  page: {
    locale?: string;
    words?: Record<string, string>;
    /** Puts every word that goes through T() between marks, so the ones that don't stand out. */
    marked?: boolean;
    /** Where this page keeps things. Without one it keeps nothing, as in a private window. */
    browser?: Browser;
    /** A phone unless told otherwise: what a phone has is the longer way. */
    computer?: boolean;
  } = {},
): Stage {
  const drawn: string[] = [];
  const pen = () =>
    anything({
      fillText: (s: string) => void drawn.push(String(s)),
      measureText: (s: string) => ({
        width: [...String(s)].length * 100,
        actualBoundingBoxAscent: 140,
        actualBoundingBoxDescent: 20,
      }),
    });
  const nodes = new Map<string, Record<string, unknown>>();
  const node = (sel: string) => {
    if (!nodes.has(sel)) nodes.set(sel, element());
    return nodes.get(sel)!;
  };
  node("#data").textContent = JSON.stringify({
    project: "00000000-0000-4000-8000-000000000001",
    api: "/api/clips",
    home: "/studio",
    locale: page.locale ?? "en-GB",
    words: page.words ?? {},
  });
  const sent: Stage["sent"] = [];
  let respond: Parameters<Stage["answer"]>[0] = () => ({ status: 503 });
  const store = new Map<string, string>();
  const document = {
    ...element(),
    currentScript: { src: "http://localhost/clip-editor/words.js" },
    body: element("body"),
    documentElement: element("html"),
    visibilityState: "visible",
    activeElement: null,
    fonts: anything(),
    getElementById: (id: string) => node("#" + id),
    querySelector: (sel: string) => (/^#[\w-]+$/.test(sel) ? node(sel) : node(sel)),
    querySelectorAll: () => [],
    createElement: (tag: string) => ({ ...element(tag), getContext: pen }),
    addEventListener: (type: string, fn: (e: unknown) => void) => void ears.push([type, fn]),
  };
  const ears: [string, (e: unknown) => void][] = [];
  const quiet = () => undefined;
  const world: Record<string, unknown> = {
    document,
    console,
    URL,
    Blob,
    File,
    FormData,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    structuredClone,
    performance,
    AbortController,
    queueMicrotask,
    clearTimeout: quiet,
    clearInterval: quiet,
    // Nothing happens by itself: a test asks for what it wants.
    setTimeout: () => 0,
    setInterval: () => 0,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: quiet,
    addEventListener: quiet,
    removeEventListener: quiet,
    matchMedia: (query: string) => ({
      matches: !(page.computer && /max-width|pointer: coarse/.test(query)),
      addEventListener: quiet,
    }),
    getComputedStyle: () => anything(),
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    location: { href: "http://localhost/studio/editor/1", reload: quiet },
    navigator: {
      onLine: true,
      userAgent: "node",
      mediaDevices: { getDisplayMedia: quiet },
      clipboard: {},
    },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    crypto: globalThis.crypto,
    fetch: (url: string, o: { method?: string; body?: unknown } = {}) => {
      const body: unknown = typeof o.body === "string" ? JSON.parse(o.body) : o.body;
      const method = o.method ?? "GET";
      sent.push({ url, method, body });
      const { status, data } = respond(url, method, body);
      if (status === 0) return Promise.reject(new TypeError("offline"));
      return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(data ?? {}) });
    },
  };
  for (const k of [
    ...["ResizeObserver", "IntersectionObserver", "Image", "Audio", "Worker", "OffscreenCanvas"],
    ...["AudioContext", "OfflineAudioContext", "AudioWorkletNode", "Path2D", "FontFace"],
    ...["MediaRecorder", "VideoEncoder", "AudioEncoder", "VideoFrame", "AudioData", "ImageData"],
    ...[
      "XMLHttpRequest",
      "DOMMatrix",
      "CustomEvent",
      "Event",
      "MediaStream",
      "HTMLElement",
      "MessageChannel",
    ],
  ]) {
    world[k] = anything();
  }
  const held = new Set<string>();
  if (page.browser) {
    const { browser } = page;
    world.indexedDB = browser.indexedDB();
    (world.navigator as Record<string, unknown>).locks = {
      request: (name: string) => {
        browser.locks.add(name);
        held.add(name);
        return new Promise(() => undefined);
      },
      query: () => Promise.resolve({ held: [...browser.locks].map((name) => ({ name })) }),
    };
  }
  world.HTMLCanvasElement = class {};
  // Made sounds are really worked out, sample by sample, so they can be measured.
  world.AudioBuffer = class {
    readonly numberOfChannels: number;
    readonly length: number;
    readonly sampleRate: number;
    private readonly ears: Float32Array[];
    constructor(o: { numberOfChannels?: number; length: number; sampleRate: number }) {
      this.numberOfChannels = o.numberOfChannels ?? 1;
      this.length = o.length;
      this.sampleRate = o.sampleRate;
      this.ears = Array.from({ length: this.numberOfChannels }, () => new Float32Array(o.length));
    }
    get duration(): number {
      return this.length / this.sampleRate;
    }
    getChannelData(n: number): Float32Array {
      return this.ears[n]!;
    }
    copyToChannel(from: Float32Array, n: number): void {
      this.ears[n]!.set(from);
    }
  };
  world.window = world.self = world.globalThis = world;
  const context = vm.createContext(world);
  for (const name of EDITOR_SCRIPTS) {
    let code = readFileSync(join(EDITOR_DIR, `${name}.js`), "utf8");
    // Every word that is asked for is noted, in the one place they all go through.
    if (name === "words") {
      code = code.replace('let s = String(text ?? "");', "$&\n  if (s) ASKED.add(s);");
      if (!code.includes("ASKED")) throw new Error("words.js: T() has changed, and this with it");
      world.ASKED = new Set<string>();
      if (page.marked) {
        code = code.replace(
          "const WORDS = PAGE.words || {};",
          "const WORDS = new Proxy({}, { get: (_, k) => typeof k === 'string' ? `\u27e6${k}\u27e7` : undefined });",
        );
      }
    }
    vm.runInContext(code, context, { filename: `${name}.js` });
  }
  return {
    run: (code) => vm.runInContext(code, context) as never,
    asked: world.ASKED as Set<string>,
    drawn,
    sent,
    key: ({ key, code = "", ctrl = false, alt = false, shift = false }) => {
      let taken = false;
      const e = {
        ...{
          key,
          code,
          ctrlKey: ctrl,
          altKey: alt,
          shiftKey: shift,
          metaKey: false,
          repeat: false,
        },
        target: { tagName: "BODY", dataset: {}, closest: () => null },
        preventDefault: () => (taken = true),
        stopPropagation: () => undefined,
      };
      for (const [type, fn] of ears) if (type === "keydown") fn(e);
      return taken;
    },
    close: () => {
      for (const name of held) page.browser?.locks.delete(name);
      respond = () => ({ status: 0 });
    },
    answer: (fn) => (respond = fn),
  };
}

/** Three made-up files as the server tells about them: a clip, a picture and a song. */
export const TEST_FILES = [
  {
    ...{
      id: "11111111-1111-4111-8111-111111111111",
      kind: "video",
      status: "ready",
      name: "one.mp4",
    },
    ...{ w: 1080, h: 1920, dur: 12, fps: 30, has_sound: true, small: "http://localhost/a.mp4" },
    ...{ full: "http://localhost/b.mp4", strip: null, wave: Array(600).fill(0.4), move: null },
    ...{ bin: null, tags: [], rating: 0, colour: null, shows: null, note: null },
  },
  {
    ...{
      id: "22222222-2222-4222-8222-222222222222",
      kind: "image",
      status: "ready",
      name: "two.jpg",
    },
    ...{
      w: 1080,
      h: 1080,
      dur: null,
      fps: null,
      has_sound: false,
      small: "http://localhost/c.jpg",
    },
    ...{ full: "http://localhost/d.jpg", strip: null, wave: null, move: null },
    ...{ bin: null, tags: [], rating: 0, colour: null, shows: null, note: null },
  },
  {
    ...{
      id: "33333333-3333-4333-8333-333333333333",
      kind: "audio",
      status: "ready",
      name: "song.mp3",
    },
    ...{ w: null, h: null, dur: 40, fps: null, has_sound: true, small: "http://localhost/e.m4a" },
    ...{ full: "http://localhost/e.m4a", strip: null, wave: Array(2000).fill(0.3), move: null },
    ...{ bin: null, tags: ["~music"], rating: 0, colour: null, shows: null, note: null },
  },
];

/** Opens an empty project with the three files, the way the page does it. */
export async function openTestProject(stage: Stage, doc?: unknown): Promise<void> {
  stage.answer((url, method) =>
    method === "GET" && /\/api\/clips\/[^/]+$/.test(url)
      ? {
          status: 200,
          data: {
            project: {
              id: "p",
              item_id: null,
              title: "A test",
              version: 1,
              doc: doc ?? emptyDocument("9:16"),
            },
            files: TEST_FILES,
            limits: null,
            can: { edit: true, use: true },
          },
        }
      : { status: 200, data: { files: TEST_FILES, versions: [] } },
  );
  await stage.run<Promise<unknown>>("openProject()");
}

/** Every panel the editor has, drawn with each kind of thing picked and each tool in use: [where, html]. */
export async function tour(stage: Stage): Promise<[string, string][]> {
  await openTestProject(stage);
  const { run } = stage;
  const out: [string, string][] = [];
  const panels = run<string>("Object.keys(PANELS).join()").split(",");
  const see = (where: string, only = panels) => {
    for (const p of only) out.push([`${p}, ${where}`, run<string>(`PANELS.${p}.html()`)]);
  };
  const list = (code: string) => run<string>(`(${code}).join()`).split(",");
  see("nothing there");
  const add = (code: string) => run<string>(`S.sel = [${code}.id]; S.sel[0]`);
  const file = (n: number, at: number) =>
    add(`call("item.add", { src: "${TEST_FILES[n]!.id}", at: ${at}, in: 0, dur: 12 })`);
  const clip = file(0, 0);
  see("a clip picked");
  file(1, 12);
  see("a picture picked");
  file(2, 0);
  see("music picked");
  add(`call("text.add", { text: "Words" })`);
  see("words picked");
  for (const s of list("Object.keys(TXT_SHAPES)")) {
    add(`call("shape.add", { shape: "${s}" })`);
    see(`shape ${s}`, ["set"]);
  }
  run(`call("caption.make", { text: "one two three\\nfour five six" })`);
  add(`S.items[S.items.length - 1]`);
  see("captions");

  run(`S.sel = ["${clip}"]`);
  for (const fx of list("Object.keys(FX)")) {
    run(`call("fx.add", { type: "${fx}" })`);
    see(`effect ${fx}`, ["set"]);
    run(`call("fx.remove", {})`);
  }
  run(`S.sel = ["${clip}"]; call("item.split", { id: "${clip}", at: 4 })`);
  const second = add(`S.items.find((a) => a.kind === "clip" && a.at > 3.9 && a.at < 4.1)`);
  for (const j of list("Object.keys(JOINS)")) {
    run(`call("join.put", { id: "${second}", type: "${j}" })`);
    see(`transition ${j}`, ["set"]);
  }
  for (const type of list("Object.keys(SFX)")) {
    run(`call("desk.add", { on: "master", type: "${type}" })`);
    see(`sound effect ${type}`, ["mixer"]);
    run(`S.master.fx = []`);
  }
  run(`call("mask.add", { shape: "ellipse" })`);
  see("a mask");
  for (const t of list("GR_LEFT.map((x) => x[0])")) {
    run(`gr.left = "${t}"`);
    see(`colour ${t}`, ["colour"]);
  }
  for (const t of list("GR_MID.map((x) => x[0])")) {
    run(`gr.mid = "${t}"`);
    see(`colour ${t}`, ["colour"]);
  }
  for (const t of list("SND_TABS.map((x) => x[0])")) {
    run(`UI.sndTab = "${t}"`);
    see(`sounds ${t}`, ["sounds"]);
  }
  for (const set of [
    ...["what: 'part'", "what: 'markers'", "what: 'shapes', shapes: ['1:1']", "format: 'webm'"],
    ...[
      "format: 'gif'",
      "format: 'picture'",
      "format: 'frames'",
      "format: 'wav'",
      "size: 'custom'",
    ],
    ...["quality: 'rate'", "quality: 'size'", "quality: 'fixed'", "fit: 15", "fadeOut: 1"],
    ...["startOn: true", "endOn: true", "mark: 'text'", "mark: 'pic'", "caps: 'both'"],
  ]) {
    run(`Object.assign(EX.o, { ...EXP_BASE, ${set} })`);
    see(`export ${set}`, ["export"]);
  }
  for (const m of list("[...new Set(MENUS.map((m) => m[0]))]")) {
    run(`openMenu($("#menus"), "${m}")`);
    out.push([`menu ${m}`, run<string>("menu.innerHTML")]);
    run("closeMenu()");
  }
  run("finder()");
  out.push(["finder", run<string>(`$("#dlg").innerHTML + $("#find-list").innerHTML`)]);
  for (const c of [
    `call("help.keys", {})`,
    "phoneDialog()",
    "clash()",
    `gone({ status: 404, data: {} })`,
  ]) {
    run(c);
    out.push([c, run<string>(`$("#dlg").innerHTML`)]);
  }
  out.push([
    "menus and bars",
    run<string>(
      `paint(); ["#rail", "#rtabs", "#bar", "#tools", "#heads", "#empty", "#note"].map((s) => $(s).innerHTML).join(" ")`,
    ),
  ]);
  return out;
}
