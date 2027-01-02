// The project, its tracks and curves, and the ONE list of commands that a person, the menus, the keys and Lex all use.
const FPS = 30;
const $ = (s, r = document) => r.querySelector(s),
  $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  lerp = (a, b, k) => a + (b - a) * k;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const two = (n) => String(n).padStart(2, "0");
const tc = (t) => {
  const f = Math.max(0, Math.round(t * FPS)),
    s = Math.floor(f / FPS);
  return (
    (s >= 3600 ? two(Math.floor(s / 3600)) + ":" : "") +
    two(Math.floor(s / 60) % 60) +
    ":" +
    two(s % 60) +
    ":" +
    two(f % FPS)
  );
};
const secs = (t) => num(t, 2) + " s",
  pct = (v) => Math.round(v * 100) + "%",
  copyOf = (o) => JSON.parse(JSON.stringify(o));
const dB = (v) => T("{1} dB", v < 0.004 ? T("-inf") : num(20 * Math.log10(v), 1));

/* ── What the library holds ─────────────────────────────────────────── */
/** {id, name, kind:"video"|"image"|"audio", was: ids it had before the server knew it, dur, w, h, url, wave(50 values a second), strip, move, best, beats, bin, tags, rating} */
const media = [];
/** What was taken out of the library stays at hand here: Undo may put it back on the timeline. */
const takenOut = [];
const src = (id) => {
  const it = (m) => m.id === id || m.was?.includes(id);
  return media.find(it) || takenOut.find(it);
};

/* ── Registries. Every builder fills these; nobody edits another's list. ── */
const FX = {},
  JOINS = {},
  LOOKS = {},
  TEXTS = {},
  ANIMS = {},
  SOUNDS = {},
  SFX = {},
  CMD = {},
  PANELS = {},
  INSPECT = [],
  DRAW = {},
  KEYS = [],
  MENUS = [];
const fx = (d) => (FX[d.id] = d);
const join = (d) => (JOINS[d.id] = d);
const look = (d) => (LOOKS[d.id] = d);
const panel = (d) => (PANELS[d.id] = d);
const inspect = (d) => INSPECT.push(d);

/* ── Settings that can be drawn as a graph ──────────────────────────── */
const PARAM = {
  scale: {
    name: "Size",
    group: "Place",
    min: 0,
    max: 4,
    soft: [0.5, 2.2],
    base: 1,
    unit: pct,
    step: 0.01,
  },
  x: {
    name: "Left, right",
    group: "Place",
    min: -1.5,
    max: 1.5,
    soft: [-0.5, 0.5],
    base: 0,
    unit: pct,
    step: 0.005,
  },
  y: {
    name: "Up, down",
    group: "Place",
    min: -1.5,
    max: 1.5,
    soft: [-0.5, 0.5],
    base: 0,
    unit: pct,
    step: 0.005,
  },
  rot: {
    name: "Turn",
    group: "Place",
    min: -360,
    max: 360,
    soft: [-45, 45],
    base: 0,
    unit: (v) => num(v, 1) + "°",
    step: 0.5,
  },
  op: { name: "See-through", group: "Place", min: 0, max: 1, base: 1, unit: pct, step: 0.01 },
  speed: {
    name: "Speed",
    group: "Time",
    min: 0.1,
    max: 8,
    soft: [0.1, 3],
    base: 1,
    unit: (v) => num(v, 2) + "x",
    step: 0.01,
  },
  vol: {
    name: "Level",
    group: "Sound",
    min: 0,
    max: 2,
    soft: [0, 1.4],
    base: 1,
    unit: dB,
    step: 0.01,
  },
  pan: {
    name: "Left or right ear",
    group: "Sound",
    min: -1,
    max: 1,
    base: 0,
    unit: (v) =>
      Math.abs(v) < 0.01
        ? T("middle")
        : v < 0
          ? T("{1} left", pct(Math.abs(v)))
          : T("{1} right", pct(Math.abs(v))),
    step: 0.01,
  },
};
/** Adds a plain setting of an item, e.g. param("size", {...}) for words. Colour settings are param("grade.<name>", …) and sit on a node: their path on an item is "grade.<node id>.<name>". */
const param = (path, d) => (PARAM[path] = { step: 0.01, unit: (v) => num(v, 2), ...d });
/** What a path means on an item: a plain setting, or "fx.<number of the effect on the item>.<setting>". */
function meta(it, path) {
  if (path.startsWith("grade."))
    return (
      PARAM["grade." + path.split(".")[2]] || {
        name: path,
        min: -1,
        max: 1,
        base: 0,
        unit: pct,
        step: 0.01,
      }
    );
  if (path.startsWith("masks.")) return PARAM["mask." + path.split(".")[2]];
  if (!path.startsWith("fx."))
    return PARAM[path] || { name: path, min: 0, max: 1, base: 0, unit: pct, step: 0.01 };
  const [, i, p] = path.split("."),
    e = it.fx?.find((q) => String(q.id) === i),
    d = e && FX[e.type]?.params?.[p];
  return d
    ? {
        step: (d.max - d.min) / 200,
        unit: (v) => (d.max <= 1 && d.min >= -1 ? pct(v) : num(v, d.max > 20 ? 0 : 2)),
        group: FX[e.type].name,
        ...d,
      }
    : PARAM.op;
}
function getBase(it, path) {
  if (path.startsWith("fx.")) {
    const [, i, p] = path.split("."),
      e = it.fx?.find((q) => String(q.id) === i);
    return e?.p[p] ?? meta(it, path).base;
  }
  if (path.startsWith("grade.")) {
    const [, i, p] = path.split(".");
    return it.grade?.nodes.find((n) => String(n.id) === i)?.[p] ?? meta(it, path).base;
  }
  if (path.includes("."))
    return path.split(".").reduce((o, k) => o?.[k], it) ?? meta(it, path).base;
  return it[path] ?? meta(it, path).base;
}
function setBase(it, path, v) {
  if (path.startsWith("fx.")) {
    const [, i, p] = path.split("."),
      e = it.fx?.find((q) => String(q.id) === i);
    if (e) e.p[p] = v;
  } else if (path.startsWith("grade.")) {
    const [, i, p] = path.split("."),
      n = it.grade?.nodes.find((q) => String(q.id) === i);
    if (n) n[p] = v;
  } else if (path.includes(".")) {
    const k = path.split("."),
      last = k.pop(),
      o = k.reduce((q, i) => q?.[i], it);
    if (o) o[last] = v;
  } else it[path] = v;
}
/** A point on a graph: value v at t seconds into the item, with handles out (ox, oy) and in (ix, iy). kind "hold" keeps the value until the next point. */
const key = (t, v, h = 0.3, kind) => ({
  t,
  v,
  ox: h,
  oy: 0,
  ix: h,
  iy: 0,
  ...(kind ? { kind } : {}),
});
const bez = (a, b, c, d, u) => {
  const w = 1 - u;
  return w * w * w * a + 3 * w * w * u * b + 3 * w * u * u * c + u * u * u * d;
};
function curveAt(keys, t, base) {
  if (!keys || !keys.length) return base;
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  let i = 0;
  while (keys[i + 1].t < t) i++;
  const a = keys[i],
    b = keys[i + 1],
    L = b.t - a.t;
  if (a.kind === "hold") return a.v;
  if (a.kind === "linear") return lerp(a.v, b.v, (t - a.t) / L);
  const x1 = a.t + clamp(a.ox, 0, L),
    x2 = b.t - clamp(b.ix, 0, L);
  let lo = 0,
    hi = 1;
  for (let n = 0; n < 18; n++) {
    const m = (lo + hi) / 2;
    if (bez(a.t, x1, x2, b.t, m) < t) lo = m;
    else hi = m;
  }
  return bez(a.v, a.v + a.oy, b.v + b.iy, b.v, lo);
}
/** The value of a setting t seconds into an item, its graph included. */
const val = (it, path, t) =>
  it.keys?.[path]?.length ? curveAt(it.keys[path], t, 0) : getBase(it, path);
/** Where in the file the item is, t seconds after its start: speed curve, backwards and freeze included. */
function fileTime(it, t) {
  if (it.freeze) return it.in;
  let run;
  if (!it.keys?.speed?.length) run = t * (it.speed ?? 1);
  else {
    const n = Math.max(1, Math.ceil(Math.abs(t) * 30));
    let s = 0;
    for (let i = 0; i < n; i++) s += val(it, "speed", ((i + 0.5) / n) * t);
    run = (s / n) * t;
  }
  return it.back ? it.in + used(it) - run : it.in + run;
}
/** Seconds of the file this item plays. */
function used(it) {
  const f = it.freeze,
    b = it.back;
  if (f) return 0;
  it.back = false;
  const u = fileTime(it, it.dur) - it.in;
  it.back = b;
  return u;
}

/* ── The project ────────────────────────────────────────────────────── */
let uid = 1;
const nid = (p) => p + uid++;
/** New ids start above every id a document already holds. */
function raiseIds(doc) {
  JSON.stringify(doc, (k, v) => {
    if (k === "id") {
      const n = typeof v === "number" ? v : Number(/^[a-z]{1,6}(\d{1,9})$/i.exec(v)?.[1]);
      if (n >= uid) uid = n + 1;
    }
    return v;
  });
}
const TRACK_H = { text: 26, video: 44, audio: 36 };
const S = {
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
  sel: [],
  t: 0,
  in: null,
  out: null,
  playing: false,
  rate: 1,
  loop: false,
  px: 62,
  sx: 0,
  tool: "select",
  snap: true,
  magnet: true,
  linked: true,
  lane: "scale",
  ratio: "9:16",
  fps: 30,
  w: 1080,
  h: 1920,
  back: "#000000",
  res: 0.5,
  work: "edit",
  guides: {},
  lexAt: null,
  dirty: true,
  master: { vol: 1, fx: [] },
};
const track = (id) => S.tracks.find((t) => t.id === id);
const on = (tr) => S.items.filter((i) => i.tr === tr).sort((a, b) => a.at - b.at);
const item = (id) => S.items.find((i) => i.id === id);
const picked = () => S.sel.map(item).filter(Boolean);
const selected = () => item(S.sel[S.sel.length - 1]);
const pick = (...ids) => {
  S.sel = ids.flat().filter(Boolean);
  changed();
};
const length = () =>
  S.items.reduce((m, i) => (track(i.tr)?.kind === "audio" ? m : Math.max(m, i.at + i.dur)), 0) ||
  S.items.reduce((m, i) => Math.max(m, i.at + i.dur), 0);
const mainTrack = () => S.tracks.find((t) => t.main);
const shotAt = (t) => on(mainTrack().id).find((i) => t >= i.at - 1e-6 && t < i.at + i.dur - 1e-6);
/** Where a transition stands: its middle is on the cut, so the new picture is there on the beat. lead: how long before the cut it begins; 0 with nothing before it. */
function joinSpan(i) {
  const before = on(i.tr).find((q) => q !== i && !q.off && Math.abs(q.at + q.dur - i.at) < 0.05),
    dur = Math.min(i.join.dur, i.dur, before?.dur ?? i.dur);
  return { before, dur, lead: before ? dur / 2 : 0 };
}
const isPicture = (i) => !!i && i.kind === "clip",
  isSound = (i) => !!i && i.kind === "sound",
  isVisual = (i) => !!i && i.kind !== "sound";
/** What a file is called: a made sound in the language of the page, a person's own file by its own name. */
const fileName = (m) => (m?.sound && SOUNDS[m.sound]?.name === m.name ? T(m.name) : m?.name || "");
/** What a track is called: the editor's own names in the language of the page, a name a person gave it as it is. */
const trackName = (t) => (t?.own ? t.name : T(t?.name));
const nameOf = (i) =>
  (i.name && i.name === src(i.src)?.name ? "" : T(i.name)) ||
  fileName(src(i.src)) ||
  (i.text ?? "").split("\n").join(" ") ||
  T({ adjust: "Adjustment layer", shape: "Shape", text: "Words" }[i.kind] || "Item");

/** kinds: clip (video or picture), sound, text, shape, adjust (its effects and colour change everything under it). */
const BASE = {
  clip: () => ({
    in: 0,
    speed: 1,
    scale: 1,
    x: 0,
    y: 0,
    rot: 0,
    op: 1,
    vol: 1,
    pan: 0,
    fit: "fill",
    blend: "normal",
    crop: [0, 0, 0, 0],
    fx: [],
    masks: [],
    grade: null,
    keys: {},
  }),
  sound: () => ({ in: 0, vol: 1, pan: 0, fadeIn: 0, fadeOut: 0, fx: [], keys: {} }),
  text: () => ({
    text: "Words",
    scale: 1,
    x: 0,
    y: 0,
    rot: 0,
    op: 1,
    blend: "normal",
    fx: [],
    masks: [],
    keys: {},
  }),
  shape: () => ({
    shape: "box",
    scale: 1,
    x: 0,
    y: 0,
    rot: 0,
    op: 1,
    blend: "normal",
    fx: [],
    masks: [],
    keys: {},
  }),
  adjust: () => ({ op: 1, blend: "normal", fx: [], masks: [], grade: null, keys: {} }),
};
function make(kind, tr, at, dur, more = {}) {
  const n = { id: nid(kind[0]), kind, tr, at, dur, ...BASE[kind](), ...copyOf(more) };
  if (n.src) n.src = src(n.src)?.of || n.src;
  S.items.push(n);
  return n;
}

/** The main track closes its holes while the magnet is on. Whatever lies over a shot moves with it; fresh is the one just put there, with nothing over it yet. */
function pack(order, fresh) {
  const M = mainTrack().id,
    main = order || on(M);
  if (!S.magnet) {
    if (order) {
      let at = Math.min(...order.map((m) => m.at), 0);
      for (const m of order) {
        m.at = at;
        at += m.dur;
      }
    }
    return;
  }
  const riders = S.items
    .filter((i) => i.tr !== M && isVisual(i) && !track(i.tr)?.lock)
    .map((i) => {
      const a = main.find((m) => m !== fresh && i.at >= m.at - 0.01 && i.at < m.at + m.dur);
      return [i, a, a ? i.at - a.at : 0];
    });
  let at = 0;
  for (const m of main) {
    m.at = at;
    at += m.dur;
  }
  for (const [i, a, off] of riders) if (a) i.at = a.at + Math.min(off, Math.max(0, a.dur - 0.1));
}
/** A free track of a kind at a time, made when there is none. */
function freeTrack(kind, at, dur, prefer) {
  const ok = (t) =>
      !t.lock &&
      !t.main &&
      S.items.every((i) => i.tr !== t.id || i.at >= at + dur - 1e-3 || i.at + i.dur <= at + 1e-3),
    p = prefer && track(prefer);
  if (p && (p.main || ok(p))) return p.id;
  const list = S.tracks.filter((t) => t.kind === kind),
    t = (kind === "audio" ? list : [...list].reverse()).find(ok);
  return t ? t.id : addTrack(kind).id;
}
function addTrack(kind, name) {
  const n = S.tracks.filter((t) => t.kind === kind).length + 1,
    t = {
      id: nid("k"),
      ...(name && !["Captions"].includes(name) ? { own: true } : {}),
      name: name || { text: "Words ", video: "Over ", audio: "Sound " }[kind] + n,
      kind,
      h: TRACK_H[kind],
    };
  const first = S.tracks.findIndex((q) => q.kind === kind);
  if (kind === "audio") S.tracks.push(t);
  else S.tracks.splice(Math.max(0, first), 0, t);
  return t;
}

/* ── Undo, with a name for every step (the History panel lists them) ── */
const past = [],
  future = [];
const snap = () =>
  JSON.stringify({
    tracks: S.tracks,
    items: S.items,
    markers: S.markers,
    ratio: S.ratio,
    w: S.w,
    h: S.h,
    fps: S.fps,
    back: S.back,
    master: S.master,
    in: S.in,
    out: S.out,
    presets: S.presets,
  });
function restore(j) {
  Object.assign(S, JSON.parse(j));
  for (const i of S.items) if (i.src) i.src = src(i.src)?.id ?? i.src;
  // A hole somebody left stays: closing holes is off while there is one, and on again when undo takes it back.
  let end = 0;
  const hole = on(mainTrack().id).some((i) => i.at - end > 0.02 || ((end = i.at + i.dur), false));
  if (hole && S.magnet) ((S.magnet = false), (S.lifted = true));
  else if (!hole && S.lifted) ((S.magnet = true), (S.lifted = false));
  S.sel = S.sel.filter(item);
  changed();
}
let held = null,
  heldName = "";
const hold = (name = T("Change")) => {
  if (held == null) {
    held = snap();
    heldName = name;
  }
};
/* What a project may hold, the same as the server's own check in lib/clips/document.ts. A typed number, a pasted item or a step of Lex can go past it, and then the server would keep nothing more of the whole project. */
const LONGEST = 1800,
  MAY = {
    scale: [0, 20],
    x: [-20, 20],
    y: [-20, 20],
    rot: [-36000, 36000],
    op: [0, 1],
    speed: [0.01, 32],
    vol: [0, 10],
    pan: [-1, 1],
  };
/** Brings every item back inside those limits. Runs at the end of each step, so undo and redo give back what was really there. */
function tidy() {
  const into = (v, [lo, hi], or) =>
      typeof v === "number" && isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : or,
    kinds = new Map(S.tracks.map((t) => [t.id, t.kind]));
  for (const i of S.items) {
    i.at = into(i.at, [0, LONGEST - 1 / FPS], 0);
    i.dur = into(i.dur, [1 / 120, LONGEST - i.at], Math.min(1, LONGEST - i.at));
    if (i.in !== undefined) i.in = into(i.in, [-1, LONGEST], 0);
    for (const k in MAY) {
      if (i[k] !== undefined) i[k] = into(i[k], MAY[k], PARAM[k].base);
    }
    for (const k in i.keys) {
      i.keys[k] = i.keys[k].filter((p) => isFinite(p.t ?? NaN) && isFinite(p.v ?? NaN));
      for (const p of i.keys[k]) {
        p.t = into(p.t, [-LONGEST, LONGEST]);
        if (MAY[k]) p.v = into(p.v, MAY[k]);
      }
    }
    if ((i.kind === "sound") !== (kinds.get(i.tr) === "audio"))
      i.tr = freeTrack(
        i.kind === "sound" ? "audio" : i.kind === "text" ? "text" : "video",
        i.at,
        i.dur,
      );
  }
  for (const k of ["in", "out"]) if (S[k] != null) S[k] = into(S[k], [0, LONGEST], null);
}
function keep() {
  if (held != null && held !== snap()) tidy();
  if (held != null && held !== snap()) {
    past.push({ name: heldName, was: held, at: Date.now() });
    future.length = 0;
    if (past.length > 300) past.shift();
  }
  held = null;
  changed();
}
const undo = () => {
  const p = past.pop();
  if (p) {
    future.push({ ...p, was: snap() });
    restore(p.was);
  }
};
const redo = () => {
  const p = future.pop();
  if (p) {
    past.push({ ...p, was: snap() });
    restore(p.was);
  }
};
const listeners = [];
const onChange = (f) => listeners.push(f);
function changed() {
  S.dirty = true;
  for (const f of listeners)
    try {
      f();
    } catch (e) {
      console.error(e);
    }
}

/* ── Commands ───────────────────────────────────────────────────────────
   cmd("clip.split", "Cut an item in two", { id: "s item", at: "n seconds on the timeline" }, (a) => …, { key: "S", menu: "Clip" })
   Argument types: n number, s text, b yes/no, o object, a list; "n?" when it may be left out.
   Functions change S and return the item they made or changed. They never call changed(): run() does. */
function cmd(name, about, args, f, more = {}) {
  CMD[name] = { name, about, args: args || {}, f, ...more };
  if (more.key) KEYS.push([more.key, name, more.with]);
  if (more.menu) MENUS.push([more.menu, name, more.label || about]);
}
/** Calls a command inside one that is already open (a drag, or one of Lex's turns). */
function call(name, args = {}) {
  const c = CMD[name];
  if (!c) throw new Error(T("No command called {1}", T(name)));
  return c.f(args);
}
/** Calls a command as one undo step. */
function run(name, args = {}) {
  const c = CMD[name];
  if (!c) return void console.error("No command called " + name);
  const mine = held == null && !c.quiet;
  if (mine) hold(T(c.label || c.about));
  try {
    return c.f(args);
  } catch (e) {
    // Our own refusals are plain sentences. A slip of the code is not, so it isn't shown as it is.
    note(
      e instanceof TypeError || e instanceof ReferenceError ? T("That didn't work") : T(e.message),
    );
    console.error(name, e);
  } finally {
    if (mine) keep();
    else changed();
  }
}
const theId = (a) => {
  const i = item(a?.id) || selected();
  if (!i) throw new Error(T("Pick something on the timeline first"));
  if (track(i.tr)?.lock) throw new Error(T("{1} is locked", trackName(track(i.tr))));
  return i;
};

cmd("edit.undo", "Undo", {}, undo, { key: "ctrl+z", menu: "Edit", quiet: true });
cmd("edit.redo", "Redo", {}, redo, { key: "ctrl+shift+z", menu: "Edit", quiet: true });
cmd(
  "item.add",
  "Put a clip, picture or sound from the library on the timeline",
  {
    src: "s library id",
    in: "n? start inside the file",
    dur: "n? seconds",
    tr: "s? track",
    at: "n? seconds on the timeline",
  },
  ({ src: s, in: start, dur, tr, at }) => {
    const m = src(s),
      i = start ?? (m?.of ? m.best[0][0] : 0);
    if (!m) throw new Error(T("That file isn't in the library"));
    if (m.lost) throw new Error(T("{1} isn't here any more. Add the file again first", m.name));
    if (!m.dur && m.kind !== "image") throw new Error(T("Still reading that file"));
    if (m.kind === "audio") {
      const d = dur ?? m.dur - i,
        a = at ?? S.t,
        t = freeTrack("audio", a, d, tr || (m.music ? "m1" : "s1"));
      return make("sound", t, a, d, { src: s, in: i, vol: m.music ? 0.7 : 1 });
    }
    const d = dur ?? (m.kind === "image" ? 3 : Math.min(3, m.dur - i)),
      M = mainTrack().id,
      over = tr && track(tr)?.kind === "video" ? tr : M;
    if (over !== M)
      return make("clip", freeTrack("video", at ?? S.t, d, over), at ?? S.t, d, { src: s, in: i });
    const main = on(M);
    let k = main.findIndex((q) => (at ?? 1e9) < q.at + q.dur / 2);
    if (k < 0) k = main.length;
    const n = make("clip", M, at ?? length(), d, { src: s, in: i });
    if (S.magnet) {
      main.splice(k, 0, n);
      pack(main, n);
    }
    return n;
  },
);
cmd(
  "item.remove",
  "Delete",
  { id: "s? item", ids: "a? several items" },
  (a) => {
    const L = a?.ids ? a.ids.map(item) : a?.id ? [item(a.id)] : picked();
    S.items = S.items.filter((i) => !L.includes(i) || track(i.tr)?.lock);
    pack();
    S.sel = S.sel.filter(item);
  },
  { key: "Delete", menu: "Edit" },
);
cmd(
  "item.copy",
  "Duplicate",
  { id: "s? item" },
  (a) => {
    const i = theId(a),
      b = copyOf(i);
    b.id = nid(i.kind[0]);
    b.at = i.at + i.dur;
    if (i.tr === mainTrack().id) {
      // Right behind the one it was made from, and the rest moves along.
      const L = on(i.tr).filter((q) => q !== i && q.at > b.at - 0.01);
      if (S.magnet) b.at -= 1e-4;
      else if (L.length) {
        const d = b.at + b.dur - L[0].at;
        if (d > 0) for (const q of L) q.at += d;
      }
    } else b.tr = freeTrack(track(i.tr).kind, b.at, b.dur, i.tr);
    S.items.push(b);
    pack(null, b);
    S.sel = [b.id];
    return b;
  },
  { key: "ctrl+d", menu: "Edit" },
);
cmd(
  "item.split",
  "Cut in two at the playhead",
  { id: "s? item", at: "n? seconds on the timeline" },
  (q) => {
    const at = q?.at ?? S.t,
      a = q?.id
        ? theId(q)
        : selected() && S.t > selected().at && S.t < selected().at + selected().dur
          ? theId()
          : shotAt(at);
    if (!a) throw new Error(T("Nothing under the playhead to cut"));
    const k = at - a.at;
    if (k < 0.066 || a.dur - k < 0.066) return a;
    const b = copyOf(a),
      v = {};
    b.id = nid(a.kind[0]);
    for (const n in a.keys) if (a.keys[n].length) v[n] = val(a, n, k);
    const all = used(a),
      first =
        a.src && !a.freeze ? (a.back ? all - (fileTime(a, k) - a.in) : fileTime(a, k) - a.in) : 0;
    if (a.src && !a.freeze) {
      if (a.back) a.in += all - first;
      else b.in = a.in + first;
    }
    b.at = at;
    b.dur = a.dur - k;
    a.dur = k;
    delete b.join;
    delete a.fadeOut;
    b.fadeIn = 0;
    for (const n in v) {
      const ks = a.keys[n];
      a.keys[n] = [...ks.filter((p) => p.t < k - 0.01), key(k, v[n], 0.1)];
      b.keys[n] = [
        key(0, v[n], 0.1),
        ...ks.filter((p) => p.t > k + 0.01).map((p) => ({ ...p, t: p.t - k })),
      ];
    }
    if (typeof txtCut === "function") txtCut(a, b, k);
    S.items.push(b);
    return b;
  },
  { key: "s", menu: "Clip" },
);
cmd(
  "item.move",
  "Move to another time or track",
  { id: "s item", at: "n seconds on the timeline", tr: "s? track" },
  ({ id, at, tr }) => {
    const a = theId({ id }),
      M = mainTrack().id,
      to = tr && track(tr) && !track(tr).lock ? tr : a.tr,
      kind = track(to).kind,
      fits =
        kind === (a.kind === "sound" ? "audio" : a.kind === "text" ? "text" : "video") ||
        (kind === "video" && a.kind !== "sound");
    const dest = fits ? to : a.tr;
    if (dest !== M || !S.magnet) {
      const was = a.tr;
      a.tr = dest;
      a.at = Math.max(0, at);
      if (was === M) pack();
      return a;
    }
    const over = a.tr !== M;
    a.tr = M;
    const rest = on(M).filter((q) => q !== a);
    let k = rest.findIndex((q) => at < q.at + q.dur / 2);
    if (k < 0) k = rest.length;
    rest.splice(k, 0, a);
    pack(rest, over ? a : null);
    return a;
  },
);
cmd(
  "item.set",
  "Change any plain setting of an item",
  { id: "s? item", set: "o settings and values, for example {scale: 1.2, x: 0.1}" },
  ({ id, set }) => {
    const i = theId({ id });
    for (const k in set)
      if (!["id", "kind", "tr", "fx", "keys", "src"].includes(k)) setBase(i, k, set[k]);
    return i;
  },
);
cmd(
  "graph.set",
  "Draw the graph of a setting: a list of points",
  {
    id: "s? item",
    path: "s setting, for example scale, speed, vol, op, fx.3.amount",
    points:
      "a list of {t seconds into the item, v value, h? softness 0 to 1, kind? hold or linear}; an empty list removes the graph",
  },
  ({ id, path, points }) => {
    const i = theId({ id });
    if (!points.length) delete i.keys[path];
    else {
      const m = meta(i, path);
      i.keys[path] = points
        .map((p) =>
          p.ox != null
            ? p
            : key(clamp(p.t, 0, i.dur), clamp(p.v, m.min, m.max), p.h ?? 0.3, p.kind),
        )
        .sort((a, b) => a.t - b.t);
    }
    if (path === "speed") fitFile(i);
    return i;
  },
);
cmd(
  "graph.point",
  "Add or remove a point here",
  { id: "s? item", path: "s setting", at: "n? seconds on the timeline" },
  ({ id, path, at }) => {
    const i = theId({ id }),
      t = clamp((at ?? S.t) - i.at, 0, i.dur),
      ks = (i.keys[path] ??= []),
      k = ks.findIndex((q) => Math.abs(q.t - t) < 0.5 / FPS);
    if (k >= 0) ks.splice(k, 1);
    else {
      ks.push(key(t, ks.length ? curveAt(ks, t, 0) : getBase(i, path)));
      ks.sort((a, b) => a.t - b.t);
    }
    if (!ks.length) delete i.keys[path];
    return i;
  },
);
/** An item never plays past the end of its file. */
function fitFile(a) {
  const m = a.src && src(a.src);
  if (m && m.kind !== "image" && !a.freeze) {
    while (a.dur > 0.1 && a.in + used(a) > m.dur - 0.02) a.dur -= 1 / FPS;
  }
  if (a.tr === mainTrack().id) pack();
  return a;
}
cmd(
  "fx.add",
  "Add an effect",
  { id: "s? item", type: "s effect id", p: "o? its settings" },
  ({ id, type, p = {} }) => {
    const i = theId({ id }),
      d = FX[type] || SFX[type];
    if (!d) throw new Error(T("No effect called {1}", type));
    const base = Object.fromEntries(Object.entries(d.params || {}).map(([k, q]) => [k, q.base]));
    i.fx ??= [];
    i.fx.push({ id: uid++, type, on: true, p: { ...base, ...p } });
    return i;
  },
);
cmd(
  "fx.set",
  "Change, switch off or move an effect",
  {
    id: "s? item",
    fx: "n number of the effect on the item",
    p: "o? settings",
    on: "b? on or off",
    to: "n? place in the stack",
  },
  ({ id, fx: n, p, on: o, to }) => {
    const i = theId({ id }),
      e = i.fx.find((q) => q.id === Number(n));
    if (!e) throw new Error(T("That effect isn't on it"));
    if (p) Object.assign(e.p, p);
    if (o != null) e.on = o;
    if (to != null) {
      i.fx.splice(i.fx.indexOf(e), 1);
      i.fx.splice(to, 0, e);
    }
    return i;
  },
);
cmd(
  "fx.remove",
  "Take an effect off",
  { id: "s? item", fx: "n? number of the effect; all when left out" },
  ({ id, fx: n }) => {
    const i = theId({ id });
    i.fx = n == null ? [] : i.fx.filter((q) => q.id !== Number(n));
    for (const k in i.keys) if (k.startsWith(n == null ? "fx." : `fx.${n}.`)) delete i.keys[k];
    return i;
  },
);
cmd(
  "join.set",
  "Set how a shot starts: a cut or a transition",
  { id: "s? item", type: "s transition id, or cut", dur: "n? seconds", p: "o? settings" },
  ({ id, type, dur, p = {} }) => {
    const i = theId({ id });
    if (type === "cut") {
      delete i.join;
      return i;
    }
    const d = JOINS[type];
    if (!d) throw new Error(T("No transition called {1}", type));
    i.join = {
      type,
      dur: clamp(dur ?? d.dur ?? 0.4, 0.07, i.dur),
      p: {
        ...Object.fromEntries(Object.entries(d.params || {}).map(([k, q]) => [k, q.base])),
        ...p,
      },
    };
    return i;
  },
);
cmd(
  "track.add",
  "Add a track",
  { kind: "s text, video or audio", name: "s?" },
  ({ kind, name }) => void addTrack(kind, name),
);
cmd(
  "track.set",
  "Hide, mute, solo, lock, rename or set the level of a track",
  {
    tr: "s track",
    set: "o for example {hide: true} {mute: true} {solo: true} {lock: true} {vol: 0.8} {pan: -0.3} {name: '…'}",
  },
  ({ tr, set }) => void Object.assign(track(tr), set, set.name ? { own: true } : {}),
);
cmd("track.remove", "Delete a track and what is on it", { tr: "s track" }, ({ tr }) => {
  if (track(tr).main || track(tr).kind === "linked") throw new Error(T("That track has to stay"));
  S.items = S.items.filter((i) => i.tr !== tr);
  S.tracks = S.tracks.filter((t) => t.id !== tr);
});
cmd(
  "marker.add",
  "Add a marker",
  { at: "n? seconds", name: "s?", colour: "s?" },
  (a) => {
    S.markers.push({
      id: nid("n"),
      at: a?.at ?? S.t,
      name: a?.name || "",
      colour: a?.colour || "#f2b84b",
    });
    S.markers.sort((p, q) => p.at - q.at);
  },
  { key: "m", menu: "Mark" },
);
cmd(
  "project.shape",
  "Change the shape of the video",
  { ratio: "s 9:16, 4:5, 1:1, 16:9, 4:3 or 21:9" },
  ({ ratio }) => {
    const R = {
      "9:16": [1080, 1920],
      "4:5": [1080, 1350],
      "1:1": [1080, 1080],
      "16:9": [1920, 1080],
      "4:3": [1440, 1080],
      "21:9": [2560, 1080],
    }[ratio];
    if (!R) throw new Error(T("No such shape"));
    S.ratio = ratio;
    [S.w, S.h] = R;
  },
);

/* Grade: an item has nodes, worked one after the other. The list of settings lives in grade.js. */
const GRADE = { fresh: () => ({ id: uid++, name: "Node", on: true }) };
const gradeNode = (it, makeIt) => {
  if (!it.grade && makeIt) it.grade = { on: true, pick: 0, nodes: [GRADE.fresh()] };
  return it.grade?.nodes[it.grade.pick ?? 0];
};

/** Everything Lex reads before it acts: short, and with the ids the commands take. */
function describe() {
  const r = (v) => Math.round(v * 100) / 100;
  return {
    length: r(length()),
    playhead: r(S.t),
    shape: S.ratio,
    selected: S.sel,
    tracks: S.tracks.map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      ...(t.hide ? { hidden: 1 } : {}),
      ...(t.mute ? { muted: 1 } : {}),
    })),
    items: [...S.items]
      .sort((a, b) => a.at - b.at)
      .map((i) => ({
        id: i.id,
        kind: i.kind,
        track: i.tr,
        name: nameOf(i).slice(0, 40),
        at: r(i.at),
        dur: r(i.dur),
        ...(i.src ? { src: i.src, in: r(i.in) } : {}),
        ...(i.join ? { join: i.join.type } : {}),
        ...(i.fx?.length ? { fx: i.fx.map((e) => ({ id: e.id, type: e.type })) } : {}),
        ...(Object.keys(i.keys || {}).length ? { graphs: Object.keys(i.keys) } : {}),
        ...(i.scale !== 1 && i.scale != null ? { scale: r(i.scale) } : {}),
        ...(i.grade ? { graded: 1 } : {}),
      })),
    markers: S.markers.map((m) => [r(m.at), m.name]),
    library: media.map((m) => ({
      id: m.id,
      name: m.name,
      kind: m.kind,
      dur: r(m.dur || 0),
      ...(m.w ? { shape: m.w > m.h ? "wide" : "tall" } : {}),
      ...(m.best?.length ? { best: m.best.map((b) => b.map(r)) } : {}),
      ...(m.note ? { shows: m.note } : {}),
    })),
  };
}
/** A short line at the foot of the screen. */
let noteT;
function note(s) {
  const e = $("#note");
  if (!e) return;
  e.textContent = T(s);
  e.hidden = false;
  clearTimeout(noteT);
  // Long enough to read it.
  noteT = setTimeout(() => (e.hidden = true), Math.max(3200, e.textContent.length * 70));
}
