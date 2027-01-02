// The editor's document, checked before it is kept. It comes from a browser,
// so nothing in it is trusted: its size, its depth, the kinds and the numbers,
// and that every file it names is a file of this project.
//
// The editor's own settings (effects, colour, words) are many and grow, so
// they are not listed here: they only have to be plain, finite and small.
// What they mean is the editor's business; the server never acts on them.

import { ClipError } from "./error";
import { CLIP_LIMITS, COPY } from "./rules";

export type ClipDoc = Record<string, unknown>;

export interface DocFacts {
  /** The video's length in frames. Sound under it doesn't make it longer, unless there is only sound. */
  frames: number;
  /** Every file the document uses. */
  files: string[];
  /** The file its first shot is from. */
  poster: string | null;
}

/** What `snap()` in the editor writes, and nothing else. */
const TOP = new Set([
  "tracks",
  "items",
  "markers",
  "ratio",
  "w",
  "h",
  "fps",
  "back",
  "master",
  "in",
  "out",
  "presets",
]);
const TRACK_KINDS = new Set(["text", "video", "audio", "linked"]);
const ITEM_KINDS = new Set(["clip", "sound", "text", "shape", "adjust"]);
const WITH_FILE = new Set(["clip", "sound"]);
const RATIOS = new Set(["9:16", "4:5", "1:1", "16:9", "4:3", "21:9"]);

const MAX = { depth: 14, values: 150_000, string: 20_000, number: 1e9 };
const COUNT = { tracks: 60, items: 3_000, markers: 1_000, presets: 200 };

/** Wider than the sliders, so an edit is never lost to a typed number, and narrow enough to be a setting. */
const RANGES: Readonly<Record<string, readonly [number, number]>> = {
  scale: [0, 20],
  x: [-20, 20],
  y: [-20, 20],
  rot: [-36_000, 36_000],
  op: [0, 1],
  speed: [0.01, 32],
  vol: [0, 10],
  pan: [-1, 1],
};

const bad = (): never => {
  throw new ClipError("document", 422);
};
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const between = (v: unknown, lo: number, hi: number): number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : bad();
const listOf = (v: unknown, most: number): Record<string, unknown>[] =>
  Array.isArray(v) && v.length <= most && v.every(isObject) ? v : bad();
const idOf = (v: unknown): string =>
  typeof v === "string" && /^[\w.-]{1,64}$/.test(v) ? v : bad();

/**
 * Half of an emoji, left when a text was cut in its middle: the database takes
 * no such text, and the edit could never be saved again. It becomes the sign for
 * a letter that is missing.
 */
export const wellFormed = (s: string): string =>
  s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");

/** Pure: a checked document with every text made whole. */
export function mended<T>(v: T): T {
  if (typeof v === "string") return wellFormed(v) as T;
  if (Array.isArray(v)) return v.map(mended) as T;
  if (!isObject(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mended(x)])) as T;
}

/** Plain data only: no endless nesting, no odd numbers, no key that reaches an object's own machinery. */
function plain(root: unknown): void {
  const todo: [unknown, number][] = [[root, 0]];
  let seen = 0;
  while (todo.length > 0) {
    const [v, depth] = todo.pop()!;
    if (++seen > MAX.values || depth > MAX.depth) bad();
    if (v === null || typeof v === "boolean") continue;
    if (typeof v === "string") {
      if (v.length > MAX.string || v.includes("\u0000")) bad();
    } else if (typeof v === "number") {
      if (!Number.isFinite(v) || Math.abs(v) > MAX.number) bad();
    } else if (Array.isArray(v)) {
      for (const x of v) todo.push([x, depth + 1]);
    } else if (isObject(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (k.length > 120 || k === "__proto__" || k === "constructor" || k === "prototype") bad();
        // A file is named by its id, in `src`. An address has no place in a document.
        if (k === "url" || k === "href") bad();
        if (k.includes("\u0000") || wellFormed(k) !== k) bad();
        todo.push([x, depth + 1]);
      }
    } else bad();
  }
}

/** Every `src` anywhere in the document, wherever a later setting may put one. */
function sources(root: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(root)) for (const x of root) sources(x, out);
  else if (isObject(root)) {
    for (const [k, v] of Object.entries(root)) {
      if (k === "src" && v !== null) out.add(typeof v === "string" ? v : bad());
      else sources(v, out);
    }
  }
  return out;
}

function checkNumbers(item: Record<string, unknown>): void {
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    if (item[k] !== undefined) between(item[k], lo, hi);
  }
  if (item.keys === undefined || item.keys === null) return;
  const graphs = isObject(item.keys) ? item.keys : bad();
  for (const [path, points] of Object.entries(graphs)) {
    const range = RANGES[path];
    for (const p of listOf(points, 5_000)) {
      between(p.t, -CLIP_LIMITS.doc_seconds, CLIP_LIMITS.doc_seconds);
      if (range) between(p.v, range[0], range[1]);
    }
  }
}

/**
 * Pure. `files` are the ids of this project's files. Throws "document" for a
 * document that isn't one, "fileUnknown" for a file of somebody else, or none.
 */
export function checkDocument(raw: unknown, files: ReadonlySet<string>): DocFacts {
  const doc = isObject(raw) ? raw : bad();
  plain(doc);
  if (Buffer.byteLength(JSON.stringify(doc)) > CLIP_LIMITS.doc_bytes) {
    throw new ClipError("documentSize", 413);
  }
  for (const k of Object.keys(doc)) if (!TOP.has(k)) bad();

  if (typeof doc.ratio !== "string" || !RATIOS.has(doc.ratio)) bad();
  for (const side of [doc.w, doc.h]) {
    if (!Number.isInteger(between(side, 16, 4096)) || (side as number) % 2 !== 0) bad();
  }
  if (doc.fps !== COPY.fps) bad();
  if (typeof doc.back !== "string" || !/^#[0-9a-f]{6}$/i.test(doc.back)) bad();
  if (!isObject(doc.master)) bad();
  for (const point of [doc.in, doc.out]) {
    if (point !== null && point !== undefined) between(point, 0, CLIP_LIMITS.doc_seconds);
  }
  listOf(doc.markers, COUNT.markers);
  if (doc.presets !== undefined && doc.presets !== null) listOf(doc.presets, COUNT.presets);

  const tracks = new Map<string, string>();
  let main = 0;
  for (const t of listOf(doc.tracks, COUNT.tracks)) {
    const id = idOf(t.id);
    if (tracks.has(id) || typeof t.kind !== "string" || !TRACK_KINDS.has(t.kind)) bad();
    tracks.set(id, t.kind as string);
    if (t.main === true) main += t.kind === "video" ? 1 : 2;
  }
  if (main !== 1) bad();

  const ids = new Set<string>();
  let picture = 0;
  let sound = 0;
  let first: { at: number; src: string } | null = null;
  for (const i of listOf(doc.items, COUNT.items)) {
    const id = idOf(i.id);
    if (ids.has(id) || typeof i.kind !== "string" || !ITEM_KINDS.has(i.kind)) bad();
    ids.add(id);
    const on = tracks.get(idOf(i.tr)) ?? bad();
    if ((i.kind === "sound") !== (on === "audio")) bad();
    const at = between(i.at, 0, CLIP_LIMITS.doc_seconds);
    const dur = between(i.dur, 1 / 120, CLIP_LIMITS.doc_seconds);
    if (at + dur > CLIP_LIMITS.doc_seconds) bad();
    if (i.in !== undefined) between(i.in, -1, CLIP_LIMITS.doc_seconds);
    checkNumbers(i);
    if (typeof i.src === "string") {
      if (!WITH_FILE.has(i.kind as string)) bad();
      if (i.kind === "clip" && (!first || at < first.at)) first = { at, src: i.src };
    } else if (i.kind === "clip") bad();
    if (on === "audio") sound = Math.max(sound, at + dur);
    else picture = Math.max(picture, at + dur);
  }

  const used = [...sources(doc)];
  for (const id of used) if (!files.has(id)) throw new ClipError("fileUnknown", 422);
  return {
    frames: Math.round((picture || sound) * COPY.fps),
    files: used,
    poster: first?.src ?? null,
  };
}

const SIZES: Readonly<Record<string, readonly [number, number]>> = {
  "9:16": [1080, 1920],
  "4:5": [1080, 1350],
  "1:1": [1080, 1080],
  "16:9": [1920, 1080],
  "4:3": [1440, 1080],
  "21:9": [2560, 1080],
};

/** The document a project starts with: the editor's own tracks, nothing on them. */
export function emptyDocument(ratio: unknown = "9:16"): ClipDoc {
  const shape = typeof ratio === "string" && RATIOS.has(ratio) ? ratio : "9:16";
  const [w, h] = SIZES[shape]!;
  return {
    tracks: [
      { id: "t1", name: "Words", kind: "text", h: 26 },
      { id: "v2", name: "Over", kind: "video", h: 40 },
      { id: "v1", name: "Main", kind: "video", h: 62, main: true },
      { id: "a1", name: "Clip sound", kind: "linked", h: 36 },
      { id: "s1", name: "Effects", kind: "audio", h: 30 },
      { id: "m1", name: "Music", kind: "audio", h: 40 },
    ],
    items: [],
    markers: [],
    ratio: shape,
    w,
    h,
    fps: COPY.fps,
    back: "#000000",
    master: { vol: 1, fx: [] },
    in: null,
    out: null,
    presets: [],
  };
}
