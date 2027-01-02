// Words, captions, shapes and how they move. Everything is drawn here on a plain 2D canvas, letter by letter when it has to be.
/* ── Settings that can have a graph. Anything under "style." works the same way: the ui reads and writes it by its path. ── */
const txtPx = (v) => T("{1} px", Math.round(v)),
  txtDeg = (v) => Math.round(v) + "°",
  txtX = (v) => num(v, 2) + "x",
  txtSec = (v) => num(v, 2) + " s";
param("size", {
  name: "Letter size",
  group: "Words",
  min: 8,
  max: 900,
  soft: [24, 320],
  base: 96,
  unit: txtPx,
  step: 1,
});
param("tracking", {
  name: "Letter spacing",
  group: "Words",
  min: -0.2,
  max: 1.5,
  soft: [-0.1, 0.5],
  base: 0,
  unit: pct,
  step: 0.005,
});
param("lead", {
  name: "Line spacing",
  group: "Words",
  min: 0.5,
  max: 3,
  soft: [0.8, 1.8],
  base: 1.06,
  unit: txtX,
  step: 0.01,
});
param("boxw", {
  name: "Breaks at width",
  group: "Words",
  min: 0.05,
  max: 3,
  soft: [0.2, 1],
  base: 0.84,
  unit: pct,
  step: 0.01,
});
param("curve", {
  name: "Bend",
  group: "Words",
  min: -350,
  max: 350,
  soft: [-180, 180],
  base: 0,
  unit: txtDeg,
  step: 1,
});
param("shown", { name: "Shows", group: "Words", min: 0, max: 1, base: 1, unit: pct, step: 0.01 });
param("sw", {
  name: "Width",
  group: "Shape",
  min: 4,
  max: 4000,
  soft: [20, 1080],
  base: 400,
  unit: txtPx,
  step: 1,
});
param("sh", {
  name: "Height",
  group: "Shape",
  min: 2,
  max: 4000,
  soft: [10, 1080],
  base: 400,
  unit: txtPx,
  step: 1,
});
param("value", {
  name: "Full at the end",
  group: "Shape",
  min: 0,
  max: 1,
  base: 1,
  unit: pct,
  step: 0.01,
});
for (const [k, d] of Object.entries({
  slant: ["Slant", -40, 40, 0, txtDeg, 1, [-20, 20]],
  wide: ["Letter width", 0.4, 2.5, 1, pct, 0.01, [0.6, 1.5]],
  fillAng: ["Colours run", -180, 180, 90, txtDeg, 5],
  "depth.len": ["Depth", 0, 1.5, 0.1, pct, 0.005, [0, 0.4]],
  "depth.ang": ["Direction", -180, 180, 45, txtDeg, 5],
  "long.len": ["Length", 0, 6, 1, pct, 0.05, [0, 3]],
  "long.ang": ["Direction", -180, 180, 45, txtDeg, 5],
  "long.op": ["Strength", 0, 1, 0.4, pct, 0.01],
  "bg.op": ["See-through", 0, 1, 1, pct, 0.01],
  "bg.px": ["Side space", -0.2, 3, 0.36, pct, 0.01, [0, 1.2]],
  "bg.py": ["Space above", -0.2, 2, 0.2, pct, 0.01, [0, 0.8]],
  "bg.round": ["Round corners", 0, 1, 0.2, pct, 0.01],
  "hi.size": ["Size", 0.3, 3, 1, pct, 0.01, [0.6, 1.8]],
  "cap.scale": ["Spoken word", 0.6, 2, 1, pct, 0.01, [0.8, 1.5]],
  "cap.rest": ["Other words show", 0, 1, 1, pct, 0.01],
  width: ["Line thickness", 0, 200, 10, txtPx, 1, [0, 48]],
  round: ["Round corners", 0, 1, 0.2, pct, 0.01],
  dash: ["Dashes", 0, 4, 0, (v) => (v < 0.05 ? "none" : num(v, 1)), 0.1],
  shade: ["Shadow", 0, 1, 0, pct, 0.01],
  draw: ["Draws itself in", 0, 5, 0.6, txtSec, 0.05, [0, 2]],
  stars: ["Stars", 0, 5, 5, (v) => num(v, 1), 0.5],
  count: ["How many", 1, 60, 5, (v) => String(Math.round(v)), 1, [1, 30]],
  pace: ["Pace", 0, 5, 1, txtX, 0.05, [0.2, 3]],
}))
  param("style." + k, {
    name: d[0],
    group: k === "width" || k === "draw" ? "Shape" : "Words",
    min: d[1],
    max: d[2],
    base: d[3],
    unit: d[4],
    step: d[5],
    ...(d[6] ? { soft: d[6] } : {}),
  });
for (const i of [0, 1, 2]) {
  param(`style.lines.${i}.w`, {
    name: "Thickness",
    group: "Words",
    min: 0,
    max: 0.6,
    soft: [0, 0.3],
    base: 0.06,
    unit: pct,
    step: 0.002,
  });
  param(`style.shadows.${i}.op`, {
    name: "Strength",
    group: "Words",
    min: 0,
    max: 1,
    base: 0.5,
    unit: pct,
  });
  param(`style.shadows.${i}.dist`, {
    name: "Distance",
    group: "Words",
    min: 0,
    max: 1,
    soft: [0, 0.4],
    base: 0.05,
    unit: pct,
    step: 0.005,
  });
  param(`style.shadows.${i}.ang`, {
    name: "Direction",
    group: "Words",
    min: -180,
    max: 180,
    base: 60,
    unit: txtDeg,
    step: 5,
  });
  param(`style.shadows.${i}.soft`, {
    name: "Softness",
    group: "Words",
    min: 0,
    max: 1.5,
    soft: [0, 0.6],
    base: 0.1,
    unit: pct,
    step: 0.005,
  });
}
for (let i = 0; i < 12; i++)
  param(`style.para.${i}.size`, {
    name: "Size of this line",
    group: "Words",
    min: 0.1,
    max: 4,
    soft: [0.2, 2],
    base: 1,
    unit: pct,
    step: 0.01,
  });
for (const w of ["in", "out"]) {
  param(`anim.${w}.dur`, {
    name: "Takes",
    group: "Movement",
    min: 0.05,
    max: 10,
    soft: [0.1, 3],
    base: 0.6,
    unit: txtSec,
    step: 0.05,
    still: true,
  });
  param(`anim.${w}.overlap`, {
    name: "Overlap",
    group: "Movement",
    min: 0,
    max: 1,
    base: 0.7,
    unit: pct,
    step: 0.01,
    still: true,
  });
}
param("anim.loop.speed", {
  name: "Pace",
  group: "Movement",
  min: 0.05,
  max: 6,
  soft: [0.2, 3],
  base: 1,
  unit: txtX,
  step: 0.05,
  still: true,
});

/* ── Letters: families, with safe stand-ins for computers that don't have them. A typeface's own name is never translated ── */
/** Brush Script has no long ő and ű: on a Hungarian page another hand stands in for it, so one word is never written in two. */
const TXT_BRUSH = PAGE.locale.startsWith("hu")
  ? '"Segoe Print", "Segoe Script", cursive'
  : '"Brush Script MT", "Segoe Script", "Snell Roundhand", cursive';
const TXT_FONTS = {
  archivo: {
    name: "Archivo",
    own: true,
    css: 'Archivo, "Helvetica Neue", Arial, sans-serif',
    w: [400, 500, 600, 700, 800],
  },
  impact: {
    name: "Impact",
    own: true,
    css: 'Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Narrow", sans-serif',
    w: [400],
  },
  arialblack: {
    name: "Arial Black",
    own: true,
    css: '"Arial Black", "Arial Bold", Gadget, sans-serif',
    w: [900],
  },
  trebuchet: {
    name: "Trebuchet",
    own: true,
    css: '"Trebuchet MS", "Lucida Grande", sans-serif',
    w: [400, 700],
  },
  georgia: { name: "Georgia", own: true, css: 'Georgia, "Times New Roman", serif', w: [400, 700] },
  times: { name: "Times", own: true, css: '"Times New Roman", Times, serif', w: [400, 700] },
  courier: { name: "Courier", own: true, css: '"Courier New", Courier, monospace', w: [400, 700] },
  script: {
    name: "Script",
    css: '"Segoe Script", "Bradley Hand", "Snell Roundhand", cursive',
    w: [400, 700],
  },
  brush: {
    name: "Brush",
    css: TXT_BRUSH,
    w: [400],
  },
};
/* A phone has no Impact and no Arial Black, and would put its own thin letters there. */
for (const [k, names, narrow] of [
  ["impact", ["Impact", "Haettenschweiler"], 0.72],
  ["arialblack", ["Arial Black"], 1.08],
]) {
  const pen = document.createElement("canvas").getContext("2d"),
    wide1 = (css) => ((pen.font = `80px ${css}`), pen.measureText("Hamburg 123").width),
    here = names.some((n) => wide1(`"${n}", monospace`) === wide1(`"${n}", serif`));
  if (!here) Object.assign(TXT_FONTS[k], { css: TXT_FONTS.archivo.css, w: [900], narrow });
}
/** The look of words with nothing chosen. A preset or a person only says what differs. Sizes in here are shares of the letter size, so a style fits any size. */
const TXT_BASE = {
  font: "archivo",
  weight: 800,
  ital: false,
  slant: 0,
  wide: 1,
  caps: "as",
  align: "center",
  fit: false,
  fill: "#ffffff",
  two: false,
  fill2: "#39d98a",
  fillAng: 90,
  hollow: false,
  pic: "",
  lines: [
    { on: false, c: "#0e1a13", w: 0.07, pos: "out" },
    { on: false, c: "#ffffff", w: 0.13, pos: "out" },
    { on: false, c: "#00a86b", w: 0.19, pos: "out" },
  ],
  shadows: [
    { on: false, c: "#000000", op: 0.5, dist: 0.05, ang: 90, soft: 0.12 },
    { on: false, c: "#000000", op: 0.5, dist: 0.12, ang: 60, soft: 0.3 },
  ],
  depth: { on: false, c: "#0b5c3c", len: 0.1, ang: 45 },
  long: { on: false, c: "#000000", op: 0.4, len: 1, ang: 45 },
  bg: { kind: "none", c: "#0e1a13", op: 1, px: 0.36, py: 0.2, round: 0.2 },
  hi: {
    w: [],
    fill: "#39d98a",
    two: false,
    fill2: "#00a86b",
    font: "",
    weight: 0,
    ital: false,
    size: 1,
    kind: "none",
    c: "#00a86b",
  },
  para: [],
  cap: null,
};
const txtDone = new WeakSet();
/** Fills in what a style leaves out, once per style object. */
function txtFull(it) {
  const s = (it.style ??= {});
  if (!txtDone.has(s)) {
    for (const k in TXT_BASE) {
      const b = TXT_BASE[k];
      if (s[k] === undefined) s[k] = b === null ? null : copyOf(b);
      else if (Array.isArray(b) && b.length) s[k] = b.map((q, i) => ({ ...q, ...(s[k][i] || {}) }));
      else if (b && typeof b === "object" && !Array.isArray(b)) s[k] = { ...copyOf(b), ...s[k] };
    }
    txtDone.add(s);
  }
  const n = String(it.text ?? "").split("\n").length;
  while (s.para.length < n) s.para.push({ size: 1 });
  return s;
}
/** The style l seconds in: the plain one, or a copy with its graphs worked out. */
function txtNow(it, l) {
  const s = it.kind === "shape" ? it.style : txtFull(it);
  let c = null;
  for (const k in it.keys)
    if (k.startsWith("style.") && it.keys[k].length) {
      c ??= { style: copyOf(s) };
      setBase(c, k, curveAt(it.keys[k], l, 0));
    }
  return c ? c.style : s;
}

/* ── Setting the words ─────────────────────────────────────────────── */
const txtPen = document.createElement("canvas").getContext("2d"),
  txtWidths = new Map(),
  txtSeg =
    typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
      : null;
let txtFontsAt = 0;
document.fonts?.addEventListener?.("loadingdone", () => {
  txtFontsAt++;
  txtWidths.clear();
  txtCaps.clear();
  txtBakes.clear();
  S.dirty = true;
  staleThumbs();
});
const txtLetters = (s) => (txtSeg ? [...txtSeg.segment(s)].map((x) => x.segment) : [...s]);
const txtIsEmoji = (s) => /\p{Emoji_Presentation}|\uFE0F|\p{Regional_Indicator}/u.test(s),
  txtIsCjk = (s) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s),
  txtJoins = (s) => /[\u0590-\u08ff\u0900-\u0dff]/.test(s);
/** A font for the canvas, px high. Weights a family hasn't got move to the nearest it has. */
const txtFont = (f, w, ital, px) => {
  const F = TXT_FONTS[f] || TXT_FONTS.archivo;
  return `${ital ? "italic " : ""}${F.w.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a))} ${px}px ${F.css}`;
};
/** The width of a piece of text at a letter size of 1, kept once measured. */
function txtWide(font, s) {
  const k = font + "|" + s;
  let w = txtWidths.get(k);
  if (w == null) {
    txtPen.font = font;
    w = txtPen.measureText(s).width / 200;
    if (txtWidths.size > 9000) txtWidths.clear();
    txtWidths.set(k, w);
  }
  return w;
}
const txtCaps = new Map();
/** How high a family's capitals stand, as a share of the letter size. */
function txtCap(font) {
  let c = txtCaps.get(font);
  if (!c) {
    txtPen.font = font;
    c = txtPen.measureText("H").actualBoundingBoxAscent / 200 || 0.7;
    txtCaps.set(font, c);
  }
  return c;
}
const txtCase = (s, c) =>
  c === "upper"
    ? s.toLocaleUpperCase()
    : c === "lower"
      ? s.toLocaleLowerCase()
      : c === "title"
        ? s.replace(/(^|[\s(“"'-])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase())
        : s;
const txtKept = new Map();
/** Places every letter around the middle (0,0). n is {size, tracking, lead, boxw, curve}. Kept per item until something about it changes. */
function txtLayout(id, text, s, n, W) {
  const boxy = /^(box|mark|slant|brush)$/.test(s.hi.kind),
    k = JSON.stringify([text, s, n, W, txtFontsAt]),
    was = txtKept.get(id);
  if (was?.k === k) return was;
  const lines = [],
    max = Math.max(20, n.boxw * W);
  let wi = 0;
  String(text)
    .split("\n")
    .forEach((para, pi) => {
      const P = s.para[pi] || {},
        caps = P.caps || s.caps,
        words = [];
      for (const raw of para.split(/[ \t]+/).filter(Boolean)) {
        const i = wi++,
          h = s.hi.w.includes(i) ? s.hi : null,
          parts = txtIsCjk(raw) ? txtLetters(raw) : [raw];
        for (const [pn, part] of parts.entries()) {
          const f = h?.font || P.font || s.font,
            wt = h?.weight || P.weight || s.weight,
            ital = !!(h?.ital || (P.ital ?? s.ital)),
            fs = n.size * (P.size || 1) * (h?.size || 1),
            m = txtFont(f, wt, ital, 200),
            wide = (P.wide || s.wide) * (TXT_FONTS[f]?.narrow || 1),
            tr = (n.tracking + (P.track || 0)) * fs,
            str = txtCase(part, caps),
            ls = txtJoins(str) ? [str] : txtLetters(str);
          let acc = 0,
            run = "";
          const L = ls.map((c) => {
            run += c;
            const w = txtWide(m, run),
              o = { s: c, a: acc, w: w - acc, emoji: txtIsEmoji(c) };
            acc = w;
            return o;
          });
          words.push({
            i,
            pi,
            s: str,
            fs,
            f,
            wt,
            ital,
            m,
            wide,
            slant: P.slant ?? s.slant,
            tr,
            hi: !!h,
            glue: pn > 0,
            raw: L,
            w: acc * fs * wide + tr * (L.length - 1),
            space:
              txtWide(m, " ") * fs * wide +
              tr +
              (boxy && !h !== !s.hi.w.includes(i - 1) ? fs * 0.1 : 0),
            cap: txtCap(m) * fs,
            low: (caps === "upper" ? 0.02 : 0.15) * fs,
          });
        }
      }
      if (!words.length) {
        lines.push({
          words: [],
          w: 0,
          fs: n.size * (P.size || 1),
          cap: n.size * (P.size || 1) * 0.5,
          low: 0,
          pi,
        });
        return;
      }
      const wrap = (lim) => {
        const out = [[]];
        let w = 0;
        for (const q of words) {
          const g = out[out.length - 1].length && !q.glue ? q.space : 0;
          if (out[out.length - 1].length && w + g + q.w > lim + 0.5) {
            out.push([]);
            w = 0;
          }
          w += (out[out.length - 1].length && !q.glue ? q.space : 0) + q.w;
          out[out.length - 1].push(q);
        }
        return out;
      };
      let rows = wrap(max);
      if (rows.length > 1) {
        let lo = 0,
          hi = max;
        for (let t = 0; t < 9; t++) {
          const mid = (lo + hi) / 2;
          if (wrap(mid).length > rows.length) lo = mid;
          else hi = mid;
        }
        rows = wrap(hi);
      }
      for (const r of rows) {
        const line = {
          words: r,
          pi,
          w: r.reduce((a, q, j) => a + q.w + (j && !q.glue ? q.space : 0), 0),
          fs: Math.max(...r.map((q) => q.fs)),
          cap: Math.max(...r.map((q) => q.cap)),
          low: Math.max(...r.map((q) => q.low)),
          gap: r === rows[0] ? P.gap || 0 : 0,
        };
        lines.push(line);
      }
    });
  if (s.fit)
    for (const L of lines)
      if (L.w) {
        const q = clamp(max / L.w, 0.1, 6);
        for (const x of ["w", "fs", "cap", "low"]) L[x] *= q;
        for (const w of L.words) {
          for (const x of ["w", "fs", "cap", "low", "space", "tr"]) w[x] *= q;
        }
      }
  const BW = Math.max(1, ...lines.map((L) => L.w));
  let y = 0,
    li = 0;
  lines.forEach((L, i) => {
    const p = lines[i - 1];
    y += p ? p.low + (n.lead - 0.87) * ((p.fs + L.fs) / 2) + (L.gap || 0) * L.fs + L.cap : L.cap;
    L.y = y;
  });
  const last = lines[lines.length - 1],
    H = y + last.low,
    words = [],
    letters = [];
  lines.forEach((L, i) => {
    L.i = i;
    L.y -= H / 2;
    const al = s.align;
    L.x0 = al === "left" ? -BW / 2 : al === "right" ? BW / 2 - L.w : -L.w / 2;
    L.x1 = L.x0 + L.w;
    let x = L.x0;
    for (const [j, w] of L.words.entries()) {
      if (j && !w.glue) x += w.space;
      w.line = L;
      w.x0 = x;
      w.x1 = x + w.w;
      w.cx = (w.x0 + w.x1) / 2;
      w.y = L.y;
      w.n = words.length;
      w.letters = w.raw.map((c, q) => {
        const a = x + c.a * w.fs * w.wide + q * w.tr,
          o = { s: c.s, emoji: c.emoji, word: w, w: c.w * w.fs * w.wide, cx: 0, y: L.y, i: li++ };
        o.cx = a + o.w / 2;
        return o;
      });
      w.any = w.letters.some((c) => c.emoji);
      letters.push(...w.letters);
      words.push(w);
      x = w.x1;
    }
  });
  const out = { k, lines, words, letters, w: BW, h: H, arc: null, text };
  if (Math.abs(n.curve) > 1 && letters.length) {
    const R = BW / ((n.curve * Math.PI) / 180),
      bend = (o, x, yy) => {
        const t = x / R,
          r = R - yy;
        o.bx = r * Math.sin(t);
        o.by = R - r * Math.cos(t);
        o.rot = t;
      };
    let t0 = 1e9,
      b0 = -1e9,
      l0 = 1e9,
      r0 = -1e9;
    for (const c of letters) {
      bend(c, c.cx, c.y);
      const h = c.word.cap;
      for (const q of [0, h]) {
        const px = c.bx + Math.sin(c.rot) * q,
          py = c.by - Math.cos(c.rot) * q;
        t0 = Math.min(t0, py - c.w * 0.2);
        b0 = Math.max(b0, py + c.w * 0.2);
        l0 = Math.min(l0, px - c.w / 2);
        r0 = Math.max(r0, px + c.w / 2);
      }
    }
    const dy = -(t0 + b0) / 2,
      dx = -(l0 + r0) / 2;
    for (const c of letters) {
      c.cx = c.bx + dx;
      c.y = c.by + dy;
    }
    for (const w of words) {
      const c = w.letters[w.letters.length >> 1];
      w.cx = c.cx;
      w.cy = c.y;
    }
    out.arc = { R, dx, dy };
    out.w = r0 - l0;
    out.h = b0 - t0;
  }
  txtKept.set(id, out);
  if (txtKept.size > 400) txtKept.delete(txtKept.keys().next().value);
  return out;
}
/** The measures of an item at l: what the sliders and their graphs say. */
const txtSizes = (it, l) => ({
  size: val(it, "size", l),
  tracking: val(it, "tracking", l),
  lead: val(it, "lead", l),
  boxw: val(it, "boxw", l),
  curve: val(it, "curve", l),
});
/** Signs that change by themselves: {left} seconds to go, {clock} the running time, {count} seconds gone. */
const txtLive = (it, l) => {
  const t = String(it.text ?? "");
  return t.includes("{")
    ? t.replace(/\{(left|clock|count)\}/g, (m, k) =>
        k === "left"
          ? String(Math.max(0, Math.ceil(it.dur - l - 1e-3)))
          : k === "count"
            ? String(Math.floor(l))
            : tc(l).slice(-8, -3),
      )
    : t;
};
/** The word being said at l, or -1 before the first. */
const txtWord = (it, l) => {
  let n = -1;
  for (let i = 0; i < (it.words?.length || 0); i++) if (it.words[i].t <= l + 1e-3) n = i;
  return n;
};
const txtOne = (it, l, s) => {
  const k = Math.max(0, txtWord(it, l));
  return s.cap?.mode === "one" && it.words?.length ? it.words[k].w : null;
};
SIZE.text = (it) => {
  const l = clamp(S.t - it.at, 0, it.dur),
    s = txtNow(it, l),
    L = txtLayout(it.id, txtOne(it, l, s) ?? txtLive(it, l), s, txtSizes(it, l), S.w),
    b = s.bg.kind !== "none" && s.bg.kind !== "under" ? s.bg : null,
    f = Math.max(...L.lines.map((q) => q.fs));
  const P = s.para.reduce(
      (m, q) =>
        q.bg && q.bg.kind !== "none"
          ? [
              Math.max(m[0], q.bg.full ?? (q.bg.px ?? 0.3) * (q.size || 1)),
              Math.max(m[1], (q.bg.py ?? 0.2) * (q.size || 1)),
            ]
          : m,
      [0.06, 0.08],
    ),
    n = val(it, "size", l);
  return [
    L.w + 2 * Math.max(b ? b.px * f : 0, P[0] * n),
    L.h + 2 * Math.max(b ? b.py * f : 0, P[1] * n),
  ];
};

/* ── Movements. f(k, p) gives what to add to the place: x and y as shares of the frame. k runs 0 to 1; for loops it is seconds.
   Words add p.text and the size of a letter (p.ex, p.ey), so a small line moves small. Only words read: sx, sy (stretch), pv (the point it turns on),
   clip, ghost, ch, roll, slice, split, shine, bar, tint, skew. ── */
const txtE = {
  out: (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * k)),
  quint: (k) => 1 - Math.pow(1 - k, 5),
  cubic: (k) => 1 - Math.pow(1 - k, 3),
  in: (k) => k * k * k,
  inX: (k) => (k <= 0 ? 0 : Math.pow(2, 10 * k - 10)),
  soft: (k) => k * k * k * (k * (6 * k - 15) + 10),
  back: (k, s = 1.9) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2),
  inBack: (k, s = 1.9) => (s + 1) * k * k * k - s * k * k,
  spring: (k, w = 11, z = 5) => 1 - Math.exp(-z * k) * Math.cos(w * k) * (1 - k ** 5),
  bounce: (k) => {
    const n = 7.5625,
      d = 2.75;
    return k < 1 / d
      ? n * k * k
      : k < 2 / d
        ? n * (k -= 1.5 / d) * k + 0.75
        : k < 2.5 / d
          ? n * (k -= 2.25 / d) * k + 0.9375
          : n * (k -= 2.625 / d) * k + 0.984375;
  },
};
const txtRnd = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  },
  txtSign = (n) => txtRnd(n) * 2 - 1;
const txtP = (p) => ({
    ex: 0.14,
    ey: 0.09,
    fx: 1.1,
    fy: 1.1,
    i: 0,
    n: 1,
    cx: 0,
    cy: 0,
    speed: 1,
    ...p,
  }),
  txtOn = (k, q = 4) => clamp(k * q, 0, 1);
/** by: how words break up when nothing else is said. more.words: this one only makes sense on words. */
const txtMv = (id, name, cat, by, f, more = {}) =>
  (ANIMS[id] = { id, name, cat, by, f: (k, p) => f(k, txtP(p)), ...more });
/* In */
txtMv("fade", "Fade", "In", "all", (k) => ({ op: txtE.soft(k) }));
txtMv("rise", "Rise", "In", "word", (k, p) => ({
  y: (1 - txtE.out(k)) * p.ey * 1.1,
  op: txtOn(k, 3),
}));
txtMv("drop", "Drop", "In", "letter", (k, p) => ({
  y: -(1 - txtE.quint(k)) * p.ey * 1.5,
  rot: (1 - txtE.quint(k)) * -8,
  op: txtOn(k, 3),
}));
txtMv("slideL", "From the left", "In", "line", (k, p) => ({
  x: -(1 - txtE.out(k)) * p.fx,
  op: txtOn(k, 6),
}));
txtMv("slideR", "From the right", "In", "line", (k, p) => ({
  x: (1 - txtE.out(k)) * p.fx,
  op: txtOn(k, 6),
}));
txtMv("slideU", "From below", "In", "all", (k, p) => ({
  y: (1 - txtE.out(k)) * p.fy,
  op: txtOn(k, 6),
}));
txtMv("slideD", "From above", "In", "all", (k, p) => ({
  y: -(1 - txtE.out(k)) * p.fy,
  op: txtOn(k, 6),
}));
txtMv("pop", "Pop", "In", "word", (k) => ({
  scale: Math.max(0.01, 0.25 + 0.75 * txtE.back(k, 2.6)),
  op: txtOn(k, 6),
}));
txtMv("stamp", "Stamp", "In", "all", (k, p) => {
  const a = clamp(k / 0.38, 0, 1),
    q = k > 0.38 ? Math.exp(-9 * (k - 0.38)) : 0;
  return {
    scale: 2.8 - 1.8 * txtE.in(a),
    op: txtOn(a, 1.6),
    y: q * Math.sin(k * 55) * p.ey * 0.13 * (1 - k),
    rot: q * Math.sin(k * 43) * 2.4 * (1 - k),
  };
});
txtMv("zoomFar", "From far away", "In", "all", (k) => ({
  scale: 0.04 + 0.96 * txtE.out(k),
  op: txtOn(k, 5),
}));
txtMv("settle", "Settle", "In", "all", (k) => ({
  scale: 1.32 - 0.32 * txtE.quint(k),
  soft: (1 - txtE.cubic(k)) * 0.02,
  op: txtE.cubic(txtOn(k, 2)),
}));
txtMv("spinIn", "Spin", "In", "letter", (k) => ({
  rot: -210 * (1 - txtE.back(k, 1.3)),
  scale: Math.max(0.01, txtE.quint(k)),
  op: txtOn(k, 4),
}));
txtMv("swingIn", "Swing down", "In", "word", (k) => ({
  rot: -72 * Math.exp(-4.4 * k) * Math.cos(12 * k) * (1 - k ** 4),
  op: txtOn(k, 6),
  pv: [0, -1],
}));
txtMv("bounceIn", "Bounce", "In", "letter", (k, p) => ({
  y: -(1 - txtE.bounce(k)) * (p.text ? p.ey * 2.6 : 0.5),
  op: txtOn(k, 8),
}));
txtMv("elastic", "Elastic", "In", "word", (k, p) => {
  const e = txtE.spring(k, 17, 5.5);
  return p.text
    ? { sx: Math.max(0.01, e), sy: 1 + (1 - e) * 0.35, op: txtOn(k, 8) }
    : { scale: Math.max(0.01, 0.2 + 0.8 * e), op: txtOn(k, 6) };
});
txtMv("blurIn", "Out of focus", "In", "word", (k) => ({
  soft: (1 - txtE.cubic(k)) * 0.05,
  op: txtE.soft(k),
  scale: 1.07 - 0.07 * txtE.cubic(k),
}));
txtMv(
  "trackIn",
  "Close up",
  "In",
  "letter",
  (k, p) =>
    p.text
      ? {
          x: p.cx * (1 - txtE.quint(k)) * 0.42,
          op: txtE.soft(txtOn(k, 1.3)),
          soft: (1 - txtE.cubic(k)) * 0.008,
        }
      : { scale: 1.25 - 0.25 * txtE.quint(k), op: txtOn(k, 2) },
  { overlap: 1 },
);
txtMv(
  "trackOpen",
  "Open out",
  "In",
  "letter",
  (k, p) =>
    p.text
      ? { x: -p.cx * (1 - txtE.quint(k)) * 0.34, op: txtE.soft(txtOn(k, 1.6)) }
      : { scale: 0.8 + 0.2 * txtE.quint(k), op: txtOn(k, 2) },
  { overlap: 1 },
);
txtMv("type", "Typewriter", "In", "letter", (k) => ({ op: k > 0 ? 1 : 0 }), {
  overlap: 0,
  cursor: true,
  dur: 1.2,
  words: true,
});
txtMv(
  "decode",
  "Decode",
  "In",
  "letter",
  (k, p) =>
    p.text
      ? {
          op: k > 0 ? (k < 1 ? 0.75 : 1) : 0,
          ch:
            k < 1
              ? "ABCDEFGHKLMNPRSTUVXYZ0123456789#%&*+"[
                  Math.floor(txtRnd(p.i * 7 + Math.floor(k * 11)) * 36)
                ]
              : null,
        }
      : { op: Math.floor(k * 9) % 2 || k > 0.8 ? 1 : 0.2 },
  { overlap: 0.55, dur: 1.1 },
);
txtMv("maskUp", "Up from a line", "In", "word", (k, p) =>
  p.text
    ? { y: (1 - txtE.out(k)) * p.ey * 1.15, clip: [0, 0, 1, 0.999] }
    : { y: (1 - txtE.out(k)) * 0.3, op: txtOn(k, 5) },
);
txtMv("maskDown", "Down from a line", "In", "word", (k, p) =>
  p.text
    ? { y: -(1 - txtE.out(k)) * p.ey * 1.15, clip: [0, 0.001, 1, 1] }
    : { y: -(1 - txtE.out(k)) * 0.3, op: txtOn(k, 5) },
);
txtMv("wipeIn", "Wipe", "In", "line", (k, p) =>
  p.text
    ? { clip: [0, 0, txtE.soft(k), 1], x: (1 - txtE.cubic(k)) * -p.ex * 0.25 }
    : { x: (1 - txtE.soft(k)) * -0.3, op: txtE.soft(k) },
);
txtMv("flipIn", "Flip up", "In", "letter", (k, p) =>
  p.text
    ? {
        sy: Math.max(0.01, Math.sin((Math.PI / 2) * txtE.back(k, 1.6))),
        y: (1 - txtE.cubic(k)) * p.ey * 0.35,
        op: txtOn(k, 5),
      }
    : { scale: 0.6 + 0.4 * txtE.back(k), y: (1 - txtE.cubic(k)) * 0.12, op: txtOn(k, 4) },
);
txtMv("turnIn", "Turn round", "In", "letter", (k, p) =>
  p.text
    ? { sx: Math.cos((1 - txtE.quint(k)) * Math.PI * 1.5), op: txtOn(k, 6) }
    : { rot: (1 - txtE.quint(k)) * 90, scale: 0.3 + 0.7 * txtE.quint(k), op: txtOn(k, 4) },
);
txtMv("rollIn", "Roll in", "In", "letter", (k, p) => {
  const e = 1 - txtE.quint(k);
  return { x: -e * (p.text ? p.ex * 3.4 : 1), rot: -e * 300, op: txtOn(k, 3) };
});
txtMv(
  "waveIn",
  "Wave in",
  "In",
  "letter",
  (k, p) => ({
    y: Math.sin(k * Math.PI * 2.2) * (1 - k) * -p.ey * 0.95 + (1 - txtE.cubic(k)) * p.ey * 0.5,
    op: txtOn(k, 2.5),
  }),
  { overlap: 0.82 },
);
txtMv("glitchIn", "Glitch in", "In", "all", (k, p) => {
  const b = Math.floor(k * 13),
    q = 1 - k;
  return k > 0.86
    ? {}
    : {
        x: txtSign(b + 3) * p.ex * 0.75 * q,
        y: txtSign(b + 9) * p.ey * 0.16 * q,
        op: txtRnd(b + 1) < 0.24 ? 0 : 1,
        split: 0.1 * q + 0.02,
        slice: txtRnd(b + 5) < 0.55 ? txtSign(b) * 0.3 * q : 0,
      };
});
txtMv(
  "flickOn",
  "Flicker on",
  "In",
  "letter",
  (k, p) => {
    const b = Math.floor(k * 9),
      on = txtRnd(b * 3.1 + p.i) < k * 1.25;
    return { op: k >= 1 ? 1 : on ? 0.55 + 0.45 * k : 0.05 };
  },
  { overlap: 0.85 },
);
txtMv(
  "barIn",
  "Block uncovers",
  "In",
  "line",
  (k, p) => {
    const a = txtE.soft(clamp(k / 0.5, 0, 1)),
      b = txtE.soft(clamp((k - 0.46) / 0.54, 0, 1));
    return p.text
      ? { clip: [0, 0, k < 0.48 ? 0 : b, 1], bar: k < 1 ? [b, a] : null }
      : { x: -(1 - txtE.out(k)) * 1.1 };
  },
  { overlap: 0.72, dur: 0.8 },
);
txtMv(
  "countUp",
  "Count to the number",
  "In",
  "all",
  (k, p) => (p.text ? { num: txtE.quint(k), op: txtOn(k, 8) } : { op: txtOn(k, 3) }),
  { words: true, dur: 1.4 },
);
txtMv(
  "rollDigits",
  "Digits roll",
  "In",
  "letter",
  (k, p) =>
    p.text && /\d/.test(p.s || "")
      ? { roll: (1 - txtE.quint(k)) * (9 + p.i * 2), op: txtOn(k, 8) }
      : { op: txtE.soft(k) },
  { words: true, overlap: 0.7, dur: 1.5 },
);
txtMv(
  "fillIn",
  "Colour fills them",
  "In",
  "letter",
  (k, p) => (p.text ? { ghost: 0.26, clip: [0, 0, k, 1] } : { op: 0.26 + 0.74 * k }),
  { overlap: 0, dur: 1.4, words: true },
);
txtMv("squashIn", "Land and squash", "In", "word", (k, p) => {
  const a = clamp(k / 0.42, 0, 1),
    q = clamp((k - 0.42) / 0.58, 0, 1),
    s = k < 0.42 ? -0.18 * a : Math.exp(-4.5 * q) * Math.cos(q * 15) * 0.42 * (1 - q);
  return p.text
    ? { y: -(1 - txtE.in(a)) * p.ey * 2.2, sy: 1 - s, sx: 1 + s * 0.6, pv: [0, 1], op: txtOn(k, 7) }
    : { y: -(1 - txtE.in(a)) * 0.6, scale: 1 - s * 0.3, op: txtOn(k, 7) };
});
txtMv("unfold", "Unfold", "In", "line", (k, p) =>
  p.text
    ? { sy: Math.max(0.01, txtE.spring(k, 9, 5.5)), pv: [0, -1], op: txtOn(k, 5) }
    : { scale: 0.7 + 0.3 * txtE.spring(k, 9, 5.5), op: txtOn(k, 5) },
);
txtMv(
  "gather",
  "Gather",
  "In",
  "letter",
  (k, p) => {
    const e = 1 - txtE.quint(k);
    return {
      x: txtSign(p.i + 4) * e * p.ex * 4,
      y: txtSign(p.i + 41) * e * p.ey * 3.4,
      rot: txtSign(p.i + 17) * e * 130,
      scale: 1 + txtSign(p.i + 7) * e * 0.5,
      op: txtOn(k, 2),
    };
  },
  { overlap: 0.92, dur: 1 },
);
txtMv(
  "spiral",
  "Spiral in",
  "In",
  "letter",
  (k, p) => {
    const e = 1 - txtE.cubic(k),
      a = e * 5.2 + p.i * 0.35;
    return {
      x: Math.cos(a) * e * p.ex * 2.6,
      y: Math.sin(a) * e * p.ey * 2.6,
      rot: e * 200,
      scale: Math.max(0.01, 1 - e * 0.85),
      op: txtOn(k, 3),
    };
  },
  { overlap: 0.86, dur: 1.1 },
);
txtMv(
  "rushIn",
  "Rush in",
  "In",
  "word",
  (k, p) => {
    const e = 1 - txtE.out(clamp(k * 1.25, 0, 1)),
      q = k > 0.3 ? Math.exp(-6 * (k - 0.3)) * Math.sin((k - 0.3) * 19) * (1 - k) : 0;
    return { x: e * p.fx, skew: p.text ? -e * 34 - q * 17 : 0, op: txtOn(k, 7), soft: e * 0.012 };
  },
  { overlap: 0.8 },
);
txtMv(
  "inflate",
  "Inflate",
  "In",
  "letter",
  (k, p) => {
    const e = txtE.spring(k, 14, 6);
    return p.text
      ? {
          scale: Math.max(0.01, e),
          sx: 1 + Math.sin(k * 19) * 0.16 * (1 - k),
          sy: 1 - Math.sin(k * 19) * 0.16 * (1 - k),
          op: txtOn(k, 9),
        }
      : { scale: Math.max(0.01, e), op: txtOn(k, 9) };
  },
  { overlap: 0.78, dur: 0.9 },
);
txtMv("sliceIn", "Two halves meet", "In", "all", (k, p) =>
  p.text
    ? { slice: (1 - txtE.out(k)) * 2.6, op: txtOn(k, 4) }
    : { x: (1 - txtE.out(k)) * 0.5, op: txtOn(k, 4) },
);
txtMv("leanIn", "Lean in", "In", "line", (k, p) => ({
  x: -(1 - txtE.quint(k)) * p.ex * 1.3,
  rot: -(1 - txtE.back(k, 1.4)) * 13,
  pv: [-1, 1],
  op: txtOn(k, 2.6),
}));
/* Out */
txtMv("fadeOut", "Fade", "Out", "all", (k) => ({ op: 1 - txtE.soft(k) }));
txtMv("sink", "Sink", "Out", "word", (k, p) => ({
  y: txtE.in(k) * p.ey * 1.1,
  op: 1 - txtE.soft(k),
}));
txtMv("lift", "Lift off", "Out", "letter", (k, p) => ({
  y: -txtE.in(k) * p.ey * 1.5,
  op: 1 - txtE.in(k),
}));
txtMv("outL", "To the left", "Out", "line", (k, p) => ({
  x: -txtE.inX(k) * p.fx,
  op: 1 - txtOn(k - 0.85, 7),
}));
txtMv("outR", "To the right", "Out", "line", (k, p) => ({
  x: txtE.inX(k) * p.fx,
  op: 1 - txtOn(k - 0.85, 7),
}));
txtMv("outU", "Up and away", "Out", "all", (k, p) => ({
  y: -txtE.inX(k) * p.fy,
  op: 1 - txtOn(k - 0.85, 7),
}));
txtMv("outD", "Down and away", "Out", "all", (k, p) => ({
  y: txtE.inX(k) * p.fy,
  op: 1 - txtOn(k - 0.85, 7),
}));
txtMv("popOut", "Pop away", "Out", "word", (k) => ({
  scale: Math.max(0.01, 1 - txtE.inBack(k, 2.8)),
  op: 1 - txtOn(k - 0.8, 5),
}));
txtMv("blowUp", "Blow up", "Out", "all", (k) => ({
  scale: 1 + txtE.in(k) * 1.9,
  op: 1 - txtE.soft(k),
  soft: k * k * 0.03,
}));
txtMv("farOut", "Far away", "Out", "all", (k) => ({
  scale: Math.max(0.01, 1 - txtE.inX(k)),
  op: 1 - txtOn(k - 0.75, 4),
}));
txtMv("spinOut", "Spin away", "Out", "letter", (k) => ({
  rot: txtE.inBack(k, 1.2) * 220,
  scale: Math.max(0.01, 1 - txtE.in(k)),
  op: 1 - txtOn(k - 0.7, 3.3),
}));
txtMv(
  "fallOff",
  "Fall off",
  "Out",
  "letter",
  (k, p) => ({
    y: txtE.in(k) * (p.text ? p.ey * 6 : 0.9),
    rot: txtSign(p.i + 2) * 75 * k * k,
    op: 1 - txtOn(k - 0.6, 2.5),
  }),
  { overlap: 0.8 },
);
txtMv("blurOut", "Lose focus", "Out", "word", (k) => ({
  soft: k * k * 0.05,
  op: 1 - txtE.soft(k),
  scale: 1 + 0.06 * k,
}));
txtMv(
  "trackOut",
  "Drift apart",
  "Out",
  "letter",
  (k, p) =>
    p.text
      ? { x: p.cx * txtE.in(k) * 0.45, op: 1 - txtE.soft(k) }
      : { scale: 1 + 0.25 * txtE.in(k), op: 1 - txtE.soft(k) },
  { overlap: 1 },
);
txtMv("untype", "Delete key", "Out", "letter", (k) => ({ op: k > 0 ? 0 : 1 }), {
  overlap: 0,
  order: "end",
  cursor: true,
  dur: 0.7,
  words: true,
});
txtMv(
  "encode",
  "Encode",
  "Out",
  "letter",
  (k, p) =>
    p.text
      ? {
          op: k >= 1 ? 0 : k > 0 ? 0.75 : 1,
          ch:
            k > 0
              ? "ABCDEFGHKLMNPRSTUVXYZ0123456789#%&*+"[
                  Math.floor(txtRnd(p.i * 5 + Math.floor(k * 9)) * 36)
                ]
              : null,
        }
      : { op: Math.floor(k * 9) % 2 ? 0.2 : 1 - k },
  { overlap: 0.55 },
);
txtMv("maskOut", "Down behind a line", "Out", "word", (k, p) =>
  p.text
    ? { y: txtE.in(k) * p.ey * 1.2, clip: [0, 0, 1, 0.999] }
    : { y: txtE.in(k) * 0.3, op: 1 - k },
);
txtMv("maskOutUp", "Up behind a line", "Out", "word", (k, p) =>
  p.text
    ? { y: -txtE.in(k) * p.ey * 1.2, clip: [0, 0.001, 1, 1] }
    : { y: -txtE.in(k) * 0.3, op: 1 - k },
);
txtMv("wipeOut", "Wipe away", "Out", "line", (k, p) =>
  p.text ? { clip: [txtE.soft(k), 0, 1, 1] } : { x: txtE.soft(k) * 0.3, op: 1 - txtE.soft(k) },
);
txtMv("flipOut", "Flip down", "Out", "letter", (k, p) =>
  p.text
    ? {
        sy: Math.max(0.01, Math.cos((Math.PI / 2) * txtE.in(k))),
        y: txtE.in(k) * p.ey * 0.4,
        op: 1 - txtOn(k - 0.8, 5),
      }
    : { scale: 1 - 0.4 * txtE.in(k), y: txtE.in(k) * 0.12, op: 1 - k },
);
txtMv("turnOut", "Turn away", "Out", "letter", (k, p) =>
  p.text
    ? { sx: Math.cos(txtE.in(k) * Math.PI * 0.5) || 0.01, op: 1 - txtOn(k - 0.9, 10) }
    : { rot: txtE.in(k) * 90, scale: 1 - 0.7 * txtE.in(k), op: 1 - k },
);
txtMv("glitchOut", "Glitch out", "Out", "all", (k, p) => {
  const b = Math.floor(k * 12);
  return {
    x: txtSign(b + 3) * p.ex * 0.8 * k,
    op: k > 0.94 || txtRnd(b + 2) < k * 0.5 ? 0 : 1,
    split: 0.03 + 0.12 * k,
    slice: txtRnd(b + 5) < 0.6 ? txtSign(b) * 0.4 * k : 0,
  };
});
txtMv(
  "flickOff",
  "Flicker off",
  "Out",
  "letter",
  (k, p) => ({ op: k >= 1 ? 0 : txtRnd(Math.floor(k * 9) * 3.1 + p.i) < k * 1.1 ? 0.06 : 1 }),
  { overlap: 0.85 },
);
txtMv(
  "barOut",
  "Block covers",
  "Out",
  "line",
  (k, p) => {
    const a = txtE.soft(clamp(k / 0.5, 0, 1)),
      b = txtE.soft(clamp((k - 0.48) / 0.52, 0, 1));
    return p.text
      ? { clip: [Math.min(1, a), 0, 1, 1], bar: k > 0 && k < 1 ? [b, a] : null, op: k >= 1 ? 0 : 1 }
      : { x: txtE.inX(k) * 1.1 };
  },
  { overlap: 0.72, dur: 0.7 },
);
txtMv(
  "scatter",
  "Scatter",
  "Out",
  "letter",
  (k, p) => {
    const e = txtE.in(k);
    return {
      x: txtSign(p.i + 4) * e * p.ex * 5,
      y: txtSign(p.i + 41) * e * p.ey * 4,
      rot: txtSign(p.i + 17) * e * 200,
      op: 1 - txtE.soft(k),
    };
  },
  { overlap: 0.95 },
);
txtMv("foldOut", "Fold up", "Out", "line", (k, p) =>
  p.text
    ? { sy: Math.max(0.01, 1 - txtE.inBack(k, 1.5)), pv: [0, -1], op: 1 - txtOn(k - 0.85, 7) }
    : { scale: 1 - 0.3 * txtE.in(k), op: 1 - k },
);
txtMv(
  "rushOut",
  "Rush off",
  "Out",
  "word",
  (k, p) => {
    const e = txtE.inX(k);
    return {
      x: e * p.fx - Math.sin(Math.min(1, k * 1.6) * Math.PI) * p.ex * 0.35,
      skew: p.text ? Math.sin(k * Math.PI) * 15 - e * 30 : 0,
      op: 1 - txtOn(k - 0.85, 7),
      soft: e * 0.012,
    };
  },
  { overlap: 0.85 },
);
txtMv("sliceOut", "Cut in half", "Out", "all", (k, p) =>
  p.text
    ? { slice: txtE.in(k) * 2.4, y: 0, op: 1 - txtOn(k - 0.55, 2.3) }
    : { x: txtE.in(k) * 0.5, op: 1 - k },
);
/* Loop: k is seconds */
const txtTau = Math.PI * 2;
txtMv("breathe", "Breathe", "Loop", "all", (t, p) => ({
  scale: 1 + 0.035 * Math.sin(t * p.speed * 2.6),
}));
txtMv("pulse", "Pulse", "Loop", "all", (t, p) => ({
  scale: 1 + 0.13 * Math.exp(-5.5 * ((t * 1.5 * p.speed) % 1)),
}));
txtMv("heart", "Heartbeat", "Loop", "all", (t, p) => {
  const q = (t * p.speed * 0.95) % 1;
  return {
    scale:
      1 + 0.15 * Math.exp(-((q - 0.1) ** 2) / 0.0024) + 0.1 * Math.exp(-((q - 0.3) ** 2) / 0.003),
  };
});
txtMv("float", "Float", "Loop", "all", (t, p) => ({
  y: Math.sin(t * p.speed * 1.9) * p.ey * 0.16,
  x: Math.sin(t * p.speed * 1.1 + 1) * p.ex * 0.07,
  rot: Math.sin(t * p.speed * 1.4) * 0.9,
}));
txtMv("sway", "Hang and sway", "Loop", "all", (t, p) => ({
  rot: Math.sin(t * p.speed * 2.6) * 5.5,
  pv: [0, -1.3],
}));
txtMv("shake", "Shake now and then", "Loop", "all", (t, p) => {
  const q = (t * p.speed) % 1.5,
    a = q < 0.5 ? Math.sin((q / 0.5) * Math.PI) : 0;
  return { x: a * Math.sin(q * 62) * p.ex * 0.13, rot: a * Math.sin(q * 51) * 2.6 };
});
txtMv("buzz", "Buzz", "Loop", "all", (t, p) => {
  const b = Math.floor(t * 30 * p.speed);
  return {
    x: txtSign(b) * p.ex * 0.045,
    y: txtSign(b + 50) * p.ey * 0.04,
    rot: txtSign(b + 90) * 0.7,
  };
});
txtMv("jitter", "Hand-cut", "Loop", "letter", (t, p) => {
  const b = Math.floor(t * 6 * p.speed) + p.i * 13;
  return {
    x: txtSign(b) * p.ex * 0.025,
    y: txtSign(b + 50) * p.ey * 0.04,
    rot: txtSign(b + 90) * 3.6,
  };
});
txtMv("wave", "Wave", "Loop", "letter", (t, p) => ({
  y: Math.sin(t * p.speed * 5 - p.i * 0.55) * p.ey * 0.13,
}));
txtMv("jelly", "Jelly", "Loop", "all", (t, p) => {
  const q = Math.sin(t * p.speed * 6.5) * 0.055;
  return p.text ? { sx: 1 + q, sy: 1 - q, pv: [0, 1] } : { scale: 1 + q * 0.6, rot: q * 12 };
});
txtMv("hop", "Hop", "Loop", "word", (t, p) => {
  const q = (t * p.speed * 1.3 - p.i * 0.12 + 20) % 1,
    a = q < 0.5 ? Math.sin((q / 0.5) * Math.PI) : 0,
    s = q > 0.5 && q < 0.72 ? Math.sin(((q - 0.5) / 0.22) * Math.PI) * 0.13 : 0;
  return { y: -a * p.ey * 0.42, sy: 1 - s, sx: 1 + s * 0.7, pv: [0, 1] };
});
txtMv("seesaw", "See-saw", "Loop", "all", (t, p) => {
  const q = t * p.speed * 1.5,
    n = Math.floor(q),
    e = txtE.back(Math.min(1, (q - n) * 2.2), 2),
    d = n % 2 ? 1 : -1;
  return { rot: -d * 4.5 + 2 * d * 4.5 * e };
});
txtMv("coin", "Turn like a coin", "Loop", "letter", (t, p) => {
  const q = (t * p.speed * 0.5 - p.i * 0.045 + 20) % 1,
    e = txtE.soft(clamp(q / 0.45, 0, 1));
  return p.text ? { sx: Math.cos(e * txtTau) || 0.01 } : { rot: e * 360 };
});
txtMv("turn", "Go round and round", "Loop", "all", (t, p) => ({ rot: (t * p.speed * 60) % 360 }));
txtMv("flicker", "Bad lamp", "Loop", "all", (t, p) => {
  const b = Math.floor(t * 14 * p.speed);
  return { op: txtRnd(Math.floor(b / 16) + 3) < 0.5 && txtRnd(b) < 0.4 ? 0.35 : 1 };
});
txtMv("blink", "Blink", "Loop", "all", (t, p) => ({
  op: (t * p.speed * 1.4) % 1 < 0.62 ? 1 : 0.06,
}));
txtMv("glitch", "Glitch now and then", "Loop", "all", (t, p) => {
  const q = (t * p.speed) % 1.4,
    b = Math.floor(t * 20);
  return q > 0.32
    ? {}
    : {
        x: txtSign(b) * p.ex * 0.16,
        split: 0.05,
        slice: txtRnd(b + 4) < 0.6 ? txtSign(b + 8) * 0.22 : 0,
      };
});
txtMv("shine", "Light runs over", "Loop", "all", (t, p) => {
  const q = (t * p.speed * 0.55) % 1;
  return p.text
    ? { shine: -0.3 + clamp(q / 0.55, 0, 1) * 1.6 }
    : { op: 1 - 0.25 * Math.exp(-((q - 0.3) ** 2) / 0.01) };
});
txtMv("creep", "Creep closer", "Loop", "all", (t, p) => ({
  scale: 1 + Math.min(1.5, t * p.speed * 0.035),
}));
txtMv("drift", "Drift aside", "Loop", "line", (t, p) => ({
  x: (p.i % 2 ? 1 : -1) * t * p.speed * p.ex * 0.14,
}));
txtMv("orbit", "Small circle", "Loop", "all", (t, p) => ({
  x: Math.cos(t * p.speed * 3) * p.ex * 0.09,
  y: Math.sin(t * p.speed * 3) * p.ey * 0.09,
}));
txtMv("walk", "Light walks along", "Loop", "word", (t, p) => {
  const n = p.n + 1,
    q = (t * p.speed * 2.4) % n,
    d = Math.abs(q - p.i);
  return p.text
    ? { op: 0.36 + 0.64 * Math.exp(-(Math.min(d, n - d) ** 2) * 1.3) }
    : { op: 0.7 + 0.3 * Math.sin(t * 4 * p.speed) };
});
txtMv(
  "swap",
  "Two colours in turn",
  "Loop",
  "word",
  (t, p) => ({
    tint: txtE.soft(clamp(Math.sin(t * p.speed * 4 + p.i * Math.PI) * 1.6 + 0.5, 0, 1)),
  }),
  { words: true },
);
txtMv("peek", "Nod", "Loop", "letter", (t, p) => {
  const q = (t * p.speed * 0.8 - p.i * 0.05 + 20) % 1,
    a = q < 0.3 ? Math.sin((q / 0.3) * Math.PI) : 0;
  return { rot: a * 16, y: -a * p.ey * 0.09 };
});

/* ── Painting the words ────────────────────────────────────────────── */
const txtMul = (a, b) =>
  a
    ? [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
      ]
    : b;
/** What one movement does to one piece, as a matrix around its own middle, plus the extras only words have. */
function txtMove(m, B, W, H) {
  const px = B.cx + ((m.pv?.[0] ?? 0) * B.w) / 2,
    py = B.cy + ((m.pv?.[1] ?? 0) * B.h) / 2,
    r = ((m.rot ?? 0) * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r),
    sx = (m.scale ?? 1) * (m.sx ?? 1),
    sy = (m.scale ?? 1) * (m.sy ?? 1),
    k = m.skew ? Math.tan((-m.skew * Math.PI) / 180) : 0;
  const a = c * sx,
    b = s * sx,
    d = c * k * sy - s * sy,
    e = s * k * sy + c * sy;
  return [a, b, d, e, px + (m.x ?? 0) * W - a * px - d * py, py + (m.y ?? 0) * H - b * px - e * py];
}
const txtBoxes = {
  letter: (q) => q.box,
  word: (q) => q.word.box,
  line: (q) => q.word.line.box,
  all: (q) => q.all,
};
function txtSetBoxes(L) {
  if (L.boxed) return;
  L.boxed = true;
  const all = { cx: 0, cy: 0, w: L.w, h: L.h, n: 0 },
    mk = (x0, x1, y, fs, n) => ({
      cx: (x0 + x1) / 2,
      cy: y - fs * 0.34,
      w: x1 - x0,
      h: fs * 1.1,
      y0: y - fs * 0.86,
      y1: y + fs * 0.25,
      x0,
      x1,
      n,
      fs,
    });
  all.x0 = -L.w / 2;
  all.x1 = L.w / 2;
  all.y0 = -L.h / 2 - 6;
  all.y1 = L.h / 2 + 6;
  all.fs = L.lines[0].fs;
  let wn = 0;
  const LL = L.lines.filter((q) => q.words.length);
  LL.forEach((q, i) => (q.box = mk(q.x0, q.x1, q.y, q.fs, i)));
  for (const w of L.words) {
    w.box = L.arc
      ? { ...mk(w.cx - w.w / 2, w.cx + w.w / 2, w.cy, w.fs, wn++) }
      : mk(w.x0, w.x1, w.y, w.fs, wn++);
    for (const c of w.letters) c.box = mk(c.cx - c.w / 2, c.cx + c.w / 2, c.y, w.fs, c.i);
  }
  L.n = { letter: L.letters.length, word: L.words.length, line: LL.length, all: 1 };
  L.all = all;
}
/** When piece i of n has its turn inside a movement: k 0 to 1. */
function txtTurn(a, d, i, n, t) {
  const T = a.dur ?? 0.5,
    ov = a.overlap ?? d.overlap ?? 0.7,
    o = a.order || d.order || "start",
    m = (n - 1) / 2,
    q =
      n < 2
        ? 0
        : o === "end"
          ? 1 - i / (n - 1)
          : o === "middle"
            ? Math.abs(i - m) / m
            : o === "edges"
              ? 1 - Math.abs(i - m) / m
              : o === "random"
                ? Math.floor(txtRnd(i + 5) * n) / n
                : i / (n - 1),
    u = T / (1 + (n - 1) * (1 - ov));
  return clamp((t - q * (T - u)) / u, 0, 1);
}
const txtGrad = (g, ang, a, b, x0, y0, x1, y1) => {
  const r = (ang * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r),
    w = (x1 - x0) / 2,
    h = (y1 - y0) / 2,
    n = Math.abs(w * c) + Math.abs(h * s),
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    q = g.createLinearGradient(cx - c * n, cy - s * n, cx + c * n, cy + s * n);
  q.addColorStop(0, a);
  q.addColorStop(1, b);
  return q;
};
const txtRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0),
  txtMixC = (a, b, k) => {
    const p = txtRgb(a),
      q = txtRgb(b);
    return (
      "#" +
      p
        .map((v, i) =>
          Math.round(lerp(v, q[i], k))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  },
  txtAlpha = (h, a) => {
    const [r, g, b] = txtRgb(h);
    return `rgba(${r},${g},${b},${a})`;
  },
  txtLum = (h) => {
    const [r, g, b] = txtRgb(h);
    return (r * 0.299 + g * 0.587 + b * 0.114) / 255;
  };
/** A rounded box, a marker stroke, a brush stroke, a strip of tape: everything that can lie behind words. R is {x0,y0,x1,y1}, k how far it has grown. */
function txtPlate(g, kind, R, b, fs, k, from, seed = 1) {
  if (k <= 0.002) return;
  let { x0, y0, x1, y1 } = R;
  const w0 = x1 - x0;
  if (from === "left") x1 = x0 + w0 * k;
  else if (from === "right") x0 = x1 - w0 * k;
  else {
    const m = (x0 + x1) / 2;
    x0 = m - (w0 / 2) * k;
    x1 = m + (w0 / 2) * k;
  }
  const w = x1 - x0,
    h = y1 - y0,
    r = clamp(b.round ?? 0.2, 0, 1) * Math.min(w, h) * 0.5;
  g.fillStyle = g.strokeStyle = b.c;
  g.beginPath();
  if (kind === "frame") {
    g.lineWidth = fs * 0.06;
    g.roundRect(x0, y0, w, h, r);
    g.stroke();
    return;
  }
  if (kind === "bar") {
    g.roundRect(x0, y0 + (h * (1 - k)) / 2, fs * 0.11, h * k, (b.round ?? 0) * fs * 0.055);
    g.fill();
    return;
  }
  if (kind === "under") {
    const t = fs * 0.085;
    g.roundRect(x0, y1 - t, w, t, (b.round ?? 0) * t * 0.5);
    g.fill();
    return;
  }
  if (kind === "mark") {
    const a = y0 + h * (b.hs ?? 0.3),
      q = (i) => txtSign(seed * 9 + i) * h * 0.035;
    g.moveTo(x0 - fs * 0.05, a + q(1));
    for (let i = 1; i <= 6; i++) g.lineTo(x0 + (w * i) / 6, a + q(i + 1) - h * 0.03);
    g.lineTo(x1 + fs * 0.07, a + h * 0.34);
    g.lineTo(x1 + fs * 0.01, y1 + q(8));
    for (let i = 5; i >= 0; i--) g.lineTo(x0 + (w * i) / 6, y1 + q(i + 11));
    g.lineTo(x0 - fs * 0.1, a + h * 0.36);
    g.closePath();
    g.fill();
    return;
  }
  if (kind === "brush") {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = y0 + (h * i) / n,
        c = Math.sin(((i + 0.5) / n) * Math.PI),
        l = (1 - c) * fs * 0.5 + txtRnd(seed + i * 3) * fs * 0.28,
        e = (1 - c) * fs * 0.35 + txtRnd(seed + i * 5 + 2) * fs * 0.5;
      g.moveTo(x0 + l - fs * 0.2, a);
      g.quadraticCurveTo((x0 + x1) / 2, a - h * 0.07, x1 - e + fs * 0.25, a + h * 0.02);
      g.lineTo(x1 - e + fs * 0.1, a + h / n + h * 0.03);
      g.quadraticCurveTo(
        (x0 + x1) / 2,
        a + h / n - h * 0.05,
        x0 + l - fs * 0.1,
        a + h / n + h * 0.03,
      );
      g.closePath();
    }
    g.fill("nonzero");
    return;
  }
  if (kind === "tape") {
    const n = 7,
      t = h / n;
    g.moveTo(x0, y0);
    g.lineTo(x1, y0);
    for (let i = 0; i < n; i++) {
      g.lineTo(x1 + (i % 2 ? 0 : -t * 0.55), y0 + t * (i + 0.5));
      g.lineTo(x1, y0 + t * (i + 1));
    }
    g.lineTo(x0, y1);
    for (let i = n - 1; i >= 0; i--) {
      g.lineTo(x0 + (i % 2 ? 0 : t * 0.55), y0 + t * (i + 0.5));
      g.lineTo(x0, y0 + t * i);
    }
    g.closePath();
    g.fill();
    g.fillStyle = "rgba(255,255,255,.16)";
    g.fillRect(x0 + t, y0 + h * 0.12, Math.max(0, w - t * 2), h * 0.16);
    return;
  }
  if (kind === "ticket") {
    const q = Math.min(h * 0.17, w * 0.2),
      m = (y0 + y1) / 2;
    g.moveTo(x0 + r, y0);
    g.lineTo(x1 - r, y0);
    g.arcTo(x1, y0, x1, y0 + r, r);
    g.lineTo(x1, m - q);
    g.arc(x1, m, q, -Math.PI / 2, Math.PI / 2, true);
    g.lineTo(x1, y1 - r);
    g.arcTo(x1, y1, x1 - r, y1, r);
    g.lineTo(x0 + r, y1);
    g.arcTo(x0, y1, x0, y1 - r, r);
    g.lineTo(x0, m + q);
    g.arc(x0, m, q, Math.PI / 2, -Math.PI / 2, true);
    g.lineTo(x0, y0 + r);
    g.arcTo(x0, y0, x0 + r, y0, r);
    g.fill();
    return;
  }
  if (kind === "slant") {
    const q = h * 0.24;
    g.moveTo(x0 + q, y0);
    g.lineTo(x1 + q * 0.4, y0);
    g.lineTo(x1 - q, y1);
    g.lineTo(x0 - q * 0.4, y1);
    g.closePath();
    g.fill();
    return;
  }
  g.roundRect(x0, y0, w, h, r);
  g.fill();
  if (kind === "bubble" && k > 0.9) {
    const t = Math.min(fs * 0.5, w * 0.2),
      a = x0 + Math.max(r, w * 0.14);
    g.beginPath();
    g.moveTo(a, y1 - 2);
    g.lineTo(a + t, y1 - 2);
    g.quadraticCurveTo(a + t * 0.3, y1 + t * 0.35, a - t * 0.15, y1 + t * 0.85);
    g.quadraticCurveTo(a + t * 0.12, y1 + t * 0.3, a, y1 - 2);
    g.fill();
  }
}
/** Lines drawn by hand round, under or through a word. */
function txtDoodle(g, kind, R, c, fs, k, seed = 1) {
  const { x0, y0, x1, y1 } = R,
    w = x1 - x0,
    h = y1 - y0,
    P = [];
  g.strokeStyle = c;
  g.lineCap = g.lineJoin = "round";
  g.lineWidth = fs * 0.075;
  if (kind === "ring")
    for (let i = 0; i <= 60; i++) {
      const a = -2.2 + (i / 60) * 7.2,
        q = 1 + 0.05 * Math.sin(a * 1.7 + seed) + (i / 60) * 0.07;
      P.push([
        (x0 + x1) / 2 + Math.cos(a) * (w / 2 + fs * 0.3) * q,
        (y0 + y1) / 2 + Math.sin(a) * (h / 2 + fs * 0.1) * q,
      ]);
    }
  else if (kind === "under2") {
    for (let i = 0; i <= 20; i++)
      P.push([x0 + (w * i) / 20, y1 + fs * 0.08 - Math.sin((i / 20) * Math.PI) * fs * 0.06]);
    for (let i = 1; i <= 20; i++)
      P.push([x1 - (w * 0.86 * i) / 20, y1 + fs * 0.2 - Math.sin((i / 20) * Math.PI) * fs * 0.05]);
  } else if (kind === "squig")
    for (let i = 0; i <= 60; i++)
      P.push([
        x0 + (w * i) / 60,
        y1 + fs * 0.1 + Math.sin(((i / 60) * w * 0.9) / (fs * 0.13)) * fs * 0.05,
      ]);
  else if (kind === "strike")
    for (let i = 0; i <= 16; i++)
      P.push([
        x0 - fs * 0.1 + ((w + fs * 0.2) * i) / 16,
        y1 - h * 0.44 + (i / 16 - 0.5) * -fs * 0.16 + Math.sin(i * 0.7) * fs * 0.015,
      ]);
  else if (kind === "cross") {
    for (let i = 0; i <= 12; i++) P.push([x0 + (w * i) / 12, y0 + (h * i) / 12]);
    P.push(null);
    for (let i = 0; i <= 12; i++) P.push([x1 - (w * i) / 12, y0 + (h * i) / 12]);
  }
  txtTrail(g, P, k);
}
/** Strokes the first k of a path given as points; null lifts the pen. Returns the tip and the way it points. */
function txtTrail(g, P, k) {
  if (k <= 0.001) return null;
  let all = 0;
  const D = P.map((p, i) =>
    i && p && P[i - 1] ? Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0,
  );
  for (const d of D) all += d;
  let left = all * clamp(k, 0, 1),
    tip = null,
    ang = 0;
  g.beginPath();
  for (let i = 0; i < P.length; i++) {
    const p = P[i],
      q = P[i - 1];
    if (!p) continue;
    if (!i || !q) {
      if (left <= 0 && tip) break;
      g.moveTo(p[0], p[1]);
      tip ??= p;
      continue;
    }
    const d = D[i];
    if (d > 0) ang = Math.atan2(p[1] - q[1], p[0] - q[0]);
    if (d >= left) {
      const u = d ? left / d : 0;
      tip = [lerp(q[0], p[0], u), lerp(q[1], p[1], u)];
      g.lineTo(tip[0], tip[1]);
      break;
    }
    left -= d;
    g.lineTo(p[0], p[1]);
    tip = p;
  }
  g.stroke();
  return tip && { x: tip[0], y: tip[1], ang };
}
const txtPics = new Map();
/** A picture from the library used as the colour of the letters. */
function txtPicture(g, id, L) {
  const m = src(id),
    el = m?.el || m?.strip?.img;
  if (!el?.width) return null;
  let p = txtPics.get(id);
  if (!p || p.el !== el) {
    const s = m.strip,
      c = document.createElement("canvas"),
      whole = !!m.el;
    c.width = whole ? Math.min(1200, el.width) : Math.round(s.tw);
    c.height = whole ? Math.round((c.width * el.height) / el.width) : el.height;
    const f = whole ? 0 : Math.floor(s.n / 2) * s.tw;
    c.getContext("2d").drawImage(
      el,
      f,
      0,
      whole ? el.width : s.tw,
      el.height,
      0,
      0,
      c.width,
      c.height,
    );
    p = { el, c };
    txtPics.set(id, p);
  }
  const q = g.createPattern(p.c, "repeat"),
    z = Math.max(L.w / p.c.width, (L.h * 1.1) / p.c.height);
  q._m = [z, (p.c.width * z) / 2, (p.c.height * z) / 2];
  return q;
}
/** The colours of one word: its line's, the highlight's, and what the captions say about now. */
function txtColours(s, w, st) {
  const P = s.para[w.pi] || {},
    o = {
      fill: P.fill || s.fill,
      two: P.fill ? !!P.two : s.two,
      fill2: P.fill2 || s.fill2,
      hollow: P.hollow ?? s.hollow,
    };
  if (w.hi) {
    if (s.hi.fill) o.fill = s.hi.fill;
    o.two = !!s.hi.two;
    o.fill2 = s.hi.fill2;
    if (!P.hollow) o.hollow = !!s.hi.hollow;
  }
  if (st === "now" && s.cap.fill) {
    o.fill = s.cap.fill;
    o.two = !!s.cap.two;
    o.fill2 = s.cap.fill2 || o.fill2;
  }
  if (st === "done" && s.cap.done) {
    o.fill = s.cap.done;
    o.two = false;
  }
  if (st === "ahead" && s.cap.ahead) {
    o.fill = s.cap.ahead;
    o.two = false;
  }
  return o;
}

/** How much faster the words have to come and go so that they stand still for 0.7 seconds, or for just over half of a very short title. */
function txtPace(it) {
  const A = it.anim || {},
    move = (A.in ? (A.in.dur ?? 0.5) : 0) + (A.out ? (A.out.dur ?? 0.4) : 0);
  return move ? Math.min(1, Math.max(it.dur * 0.45, it.dur - 0.7) / move) : 1;
}
const txtBakes = new Map(),
  txtSimple = ["clip", "ch", "roll", "slice", "split", "shine", "bar", "tint", "num", "ghost"];
/** Draws an item's words with the canvas already at its place. `card` skips the kept pictures, for previews. */
function txtPaint(g, it, l, W, H, card) {
  const s = txtNow(it, l),
    one = txtOne(it, l, s),
    text = one ?? txtLive(it, l),
    L = txtLayout(it.id, text, s, txtSizes(it, l), W);
  if (!L.letters.length) return;
  txtSetBoxes(L);
  const A = it.anim || {},
    acts = [],
    M = g.getTransform(),
    K = Math.hypot(M.a, M.b) || 1;
  const d1 = A.in && ANIMS[A.in.type],
    d2 = A.out && ANIMS[A.out.type],
    d3 = A.loop && ANIMS[A.loop.type],
    pace = txtPace(it),
    inD = d1 ? (A.in.dur ?? 0.5) * pace : 0,
    outD = d2 ? (A.out.dur ?? 0.4) * pace : 0;
  if (d1 && l < inD) acts.push({ d: d1, a: A.in, t: l / pace, by: A.in.by || d1.by });
  if (d2 && l > it.dur - outD)
    acts.push({
      d: d2,
      a: A.out,
      t: (l - it.dur + outD) / pace,
      by: A.out.by || d2.by,
      out: true,
    });
  if (d3) acts.push({ d: d3, a: A.loop, t: l, by: A.loop.by || d3.by, loop: true });
  const fs0 = Math.max(...L.lines.map((q) => q.fs)),
    hiOn = s.hi.w.length && s.hi.kind !== "none",
    hiAt = d1 ? inD * 0.75 : 0.1,
    hiK = (i) => txtE.cubic(clamp((l - hiAt - i * 0.14) / 0.45, 0, 1)),
    hiDone = !hiOn || l > hiAt + 0.5 + s.hi.w.length * 0.14,
    shown = val(it, "shown", l),
    cap = s.cap && it.words?.length && one == null ? s.cap : null,
    popCap = s.cap && one != null ? s.cap : null,
    cursor = (d1?.cursor && l < inD + 1.2) || (d2?.cursor && l > it.dur - outD);
  const feel = (act, B, i, n, ch) => {
    const k = act.loop ? act.t : txtTurn(act.a, act.d, i, n, act.t),
      big = act.by === "all" || act.by === "line";
    return act.d.f(k, {
      text: true,
      i,
      n,
      s: ch,
      ex: B.fs / W,
      ey: B.fs / H,
      fx: big ? 1 : (B.fs * 2.6) / W,
      fy: big ? 0.8 : (B.fs * 2) / H,
      cx: B.cx / W,
      speed: act.a.speed ?? 1,
    });
  };
  /* The whole block moving as one piece is a picture kept from last time; only letters on their own are drawn anew. */
  let plain = !card && !cap && !popCap && hiDone && shown >= 1 && !cursor,
    mat = null,
    op = 1,
    soft = 0;
  if (plain)
    for (const act of acts) {
      if (act.by !== "all") {
        plain = false;
        break;
      }
      const m = feel(act, L.all, 0, 1);
      if (txtSimple.some((x) => m[x])) {
        plain = false;
        break;
      }
      op *= m.op ?? 1;
      soft += m.soft ?? 0;
      mat = txtMul(mat, txtMove(m, L.all, W, H));
    }
  if (plain) {
    if (op <= 0.003) return;
    const moving =
        acts.length || it.keys?.scale?.length || it.keys?.rot?.length || Math.abs(M.b) > 1e-4,
      q = moving ? Math.pow(1.25, Math.ceil(Math.log(K) / Math.log(1.25) - 1e-6)) : K,
      pad = txtRoom(s, fs0),
      w = L.w + pad * 2,
      h = L.h + pad * 2;
    if (w * q < 4000 && h * q < 4000) {
      const k = L.k + q.toFixed(4) + (s.pic ? txtPics.has(s.pic) : "");
      let b = txtBakes.get(it.id);
      if (!b || b.k !== k) {
        const c = b?.c || document.createElement("canvas");
        c.width = Math.ceil(w * q);
        c.height = Math.ceil(h * q);
        const p = c.getContext("2d");
        p.setTransform(q, 0, 0, q, pad * q + (L.w / 2) * q, pad * q + (L.h / 2) * q);
        txtPasses(p, it, s, L, {
          l,
          W,
          H,
          acts: [],
          feel,
          hiK: () => 1,
          shown: 1,
          fs0,
          inD,
          outD,
          K: q,
          soft: 0,
          grow: 1,
        });
        b = { k, c };
        txtBakes.delete(it.id);
        txtBakes.set(it.id, b);
        if (txtBakes.size > 30) txtBakes.delete(txtBakes.keys().next().value);
      }
      g.save();
      g.globalAlpha *= op;
      if (soft > 0.0004) g.filter = `blur(${(soft * W * K * 0.5).toFixed(2)}px)`;
      const x = -L.w / 2 - pad,
        y = -L.h / 2 - pad;
      if (!moving) {
        g.setTransform(1, 0, 0, 1, Math.round(M.e + x * K), Math.round(M.f + y * K));
        g.drawImage(b.c, 0, 0);
      } else {
        if (mat) g.transform(...mat);
        g.imageSmoothingQuality = "high";
        g.drawImage(b.c, x, y, b.c.width / q, b.c.height / q);
      }
      g.restore();
      return;
    }
  }
  txtPasses(g, it, s, L, {
    l,
    W,
    H,
    acts,
    feel,
    hiK,
    shown,
    fs0,
    inD,
    outD,
    K,
    cap,
    popCap,
    cursor,
    grow: null,
  });
}
/** How far outlines, shadows and backgrounds reach past the letters. */
const txtRoom = (s, fs) =>
  fs *
    (0.35 +
      Math.max(0, ...s.lines.map((q) => (q.on ? q.w : 0))) +
      Math.max(0, ...s.shadows.map((q) => (q.on ? q.dist + q.soft * 2.2 : 0))) +
      (s.depth.on ? s.depth.len : 0) +
      (s.long.on ? s.long.len : 0) +
      Math.max(
        s.bg.kind !== "none" ? Math.max(s.bg.px, s.bg.py) + 0.6 : 0,
        ...s.para.map((p) => (p.bg ? Math.max(p.bg.px ?? 0.3, p.bg.py ?? 0.2) + 0.3 : 0)),
      ) +
      (s.hi.w.length ? 0.5 : 0)) +
  12;
/** One after the other: what lies behind, depth, shadow, outlines from the widest in, the letters, what lies on top. */
function txtPasses(g, it, s, L, o) {
  const { l, W, H, acts, feel, K, fs0, cap, popCap } = o,
    nowW = cap ? txtWord(it, l) : -1,
    byLetter = L.arc || acts.some((a) => a.by === "letter") || o.shown < 1,
    slide = Math.max(1, L.letters.length);
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.lineJoin = "round";
  g.miterLimit = 3;
  const numAct = acts.find((a) => a.d.id === "countUp"),
    digits = numAct ? txtCount(L, txtTurn(numAct.a, numAct.d, 0, 1, numAct.t)) : null;
  /* Every piece, with all that moves it worked out once. */
  const pieces = [];
  for (const w of L.words) {
    const st = cap ? (w.i === nowW ? "now" : w.i < nowW ? "done" : "ahead") : popCap ? "now" : null,
      col = txtColours(s, w, st),
      cut = byLetter || w.any || Math.abs(w.tr) > 0.01 || digits;
    for (const c of cut ? w.letters : [null]) {
      const q = { word: w, box: c ? c.box : w.box, all: L.all },
        X = { op: 1, soft: 0, m: null, clips: [], ch: null };
      let slice = 0,
        split = 0,
        ghost = 0,
        roll = 0,
        tint = 0;
      for (const act of acts) {
        const B = (act.by === "letter" && !c ? txtBoxes.word : txtBoxes[act.by])(q),
          m = feel(act, B, B.n, L.n[act.by], c?.s);
        X.op *= m.op ?? 1;
        X.soft += m.soft ?? 0;
        if (m.clip) X.clips.push([m.clip, B]);
        if (m.ghost) ghost = m.ghost;
        if (m.ch && c && c.s.trim()) X.ch = m.ch;
        if (m.slice) slice = [m.slice, B];
        if (m.split) split = m.split;
        if (m.roll) roll = m.roll;
        if (m.tint) tint = m.tint;
        if (m.x || m.y || m.rot || m.scale != null || m.sx != null || m.sy != null || m.skew)
          X.m = txtMul(X.m, txtMove(m, B, W, H));
      }
      if (cap || popCap) {
        const C = s.cap,
          t = it.words[cap ? w.i : Math.max(0, txtWord(it, l))];
        if (t) {
          const a = clamp((l - t.t) / (C.take ?? 0.16), 0, 1);
          if (cap && st === "ahead") X.op *= C.mode === "build" ? 0 : (C.rest ?? 1);
          if (cap && st === "done" && C.mode !== "build") X.op *= C.rest ?? 1;
          if (st === "now" || (C.mode === "build" && st === "done" && a < 1)) {
            const big = C.scale ?? 1,
              e = txtE.back(a, 2.4),
              m =
                C.pop === "pop"
                  ? {
                      scale: lerp(0.55, 1, e) * lerp(1, big, Math.min(1, a * 2)),
                      op: cap && C.mode !== "build" ? 1 : txtOn(a, 4),
                    }
                  : C.pop === "rise"
                    ? { y: ((1 - txtE.out(a)) * w.fs * 0.5) / H, op: txtOn(a, 2), scale: big }
                    : C.pop === "slam"
                      ? { scale: big * (1.7 - 0.7 * txtE.out(a)), op: txtOn(a, 4) }
                      : C.pop === "tilt"
                        ? {
                            rot: (w.i % 2 ? 1 : -1) * 4 * txtE.back(a, 3),
                            scale: big * lerp(0.8, 1, e),
                          }
                        : C.pop === "jump"
                          ? { y: (-Math.sin(a * Math.PI) * w.fs * 0.2) / H, scale: lerp(1, big, a) }
                          : C.pop === "blur"
                            ? { soft: (1 - a) * 0.012, op: a, scale: big }
                            : { scale: lerp(1, big, txtE.cubic(a)) },
              B = cap ? w.box : L.all;
            X.op *= m.op ?? 1;
            X.soft += m.soft ?? 0;
            X.m = txtMul(X.m, txtMove(m, B, W, H));
          }
          if (cap && C.sweep && st === "now")
            X.sweep = clamp((l - t.t) / Math.max(0.08, t.d), 0, 1);
        }
      }
      if (o.shown < 1 && c && (c.i + 0.5) / slide > o.shown) X.op = 0;
      if (X.op <= 0.003) continue;
      if (tint) {
        col.fill = txtMixC(col.fill, s.hi.fill || "#39d98a", tint);
      }
      const P = {
        s: c ? c.s : w.s,
        x: c ? c.cx - c.w / 2 : w.x0,
        y: c ? c.y : w.y,
        w: c ? c.w : w.w,
        rot: L.arc && c ? c.rot : 0,
        emoji: c?.emoji,
        word: w,
        col,
        X,
        split,
      };
      if (digits && c) P.s = digits[c.i] ?? c.s;
      if (slice) {
        const [d, B] = slice,
          m = (B.y0 + B.y1) / 2,
          dx = d * fs0;
        pieces.push(
          {
            ...P,
            X: {
              ...X,
              clips: [...X.clips, [[0, 0, 1, 0.5], B, true]],
              m: txtMul([1, 0, 0, 1, -dx, 0], X.m || [1, 0, 0, 1, 0, 0]),
              cutAt: m,
              half: -1,
            },
          },
          {
            ...P,
            X: {
              ...X,
              m: txtMul([1, 0, 0, 1, dx, 0], X.m || [1, 0, 0, 1, 0, 0]),
              cutAt: m,
              half: 1,
            },
          },
        );
        continue;
      }
      if (roll && c) {
        const n = +c.s,
          r = Math.floor(roll),
          f = roll - r,
          h = w.fs * 1.02,
          clip = [[0, 0.001, 1, 0.999], c.box];
        for (const [dd, dy] of [
          [n - r + 400, f * h],
          [n - r - 1 + 400, f * h - h],
        ])
          pieces.push({
            ...P,
            s: String(dd % 10),
            X: {
              ...X,
              clips: [...X.clips, clip],
              m: txtMul([1, 0, 0, 1, 0, dy], X.m || [1, 0, 0, 1, 0, 0]),
            },
          });
        continue;
      }
      if (ghost) pieces.push({ ...P, X: { ...X, clips: [], op: X.op * ghost }, faint: true });
      pieces.push(P);
    }
  }
  /** Sets the canvas up for one piece and draws it. */
  const put = (p, f, dx = 0, dy = 0) => {
    const X = p.X,
      w = p.word;
    g.save();
    g.globalAlpha *= X.op;
    if (X.soft > 0.0004) g.filter = `blur(${Math.max(0.2, X.soft * W * K * 0.5).toFixed(2)}px)`;
    for (const [c, B] of X.clips) {
      if (X.half) continue;
      const far = B.fs * 0.5,
        bw = B.x1 - B.x0,
        bh = B.y1 - B.y0,
        a = c[0] <= 0 ? B.x0 - far : B.x0 + bw * c[0],
        b = c[2] >= 1 ? B.x1 + far : B.x0 + bw * c[2],
        t = c[1] <= 0 ? B.y0 - far : B.y0 + bh * c[1],
        e = c[3] >= 1 ? B.y1 + far : B.y0 + bh * c[3];
      g.beginPath();
      g.rect(a, t, Math.max(0, b - a), Math.max(0, e - t));
      g.clip();
    }
    if (X.half) {
      g.beginPath();
      g.rect(-9e3, X.half < 0 ? X.cutAt - 9e3 : X.cutAt, 18e3, 9e3);
      g.clip();
    }
    if (X.m) g.transform(...X.m);
    g.translate(p.x + dx, p.y + dy);
    if (p.rot) {
      g.translate(p.w / 2, 0);
      g.rotate(p.rot);
      g.translate(-p.w / 2, 0);
    }
    if (w.slant) g.transform(1, 0, -Math.tan((w.slant * Math.PI) / 180), 1, 0, 0);
    if (w.wide !== 1) g.scale(w.wide, 1);
    g.font = txtFont(w.f, w.wt, w.ital, w.fs);
    let ch = X.ch ?? p.s,
      off = 0;
    if (X.ch || p.s.length !== 1) void 0;
    if (X.ch || o.centre) off = (p.w / w.wide - txtWide(w.m, ch) * w.fs) / 2;
    f(ch, off, p);
    g.restore();
  };
  const solid = pieces.filter((p) => !p.emoji),
    bare = (p) => p.col.hollow;
  txtBehind(g, it, s, L, o, nowW);
  for (const [D, fade] of [
    [s.long, true],
    [s.depth, false],
  ])
    if (D.on && D.len > 0) {
      const r = (D.ang * Math.PI) / 180,
        len = D.len * fs0,
        n = Math.min(fade ? 90 : 70, Math.ceil(len / Math.max(1.2, fs0 * 0.014)));
      g.save();
      if (fade) {
        const c = txtGrad(
          g,
          D.ang,
          D.c,
          txtAlpha(D.c, 0),
          -L.w / 2,
          -L.h / 2,
          L.w / 2 + Math.abs(Math.cos(r)) * len,
          L.h / 2 + Math.abs(Math.sin(r)) * len,
        );
        void c;
      }
      for (let i = n; i > 0; i--) {
        const a = (i / n) * len;
        g.fillStyle = g.strokeStyle = fade ? D.c : txtMixC(D.c, "#000000", (i / n) * 0.22);
        if (fade) g.globalAlpha = (D.op / Math.sqrt(n)) * 1.6 * (1 - i / n) ** 1.3;
        for (const p of solid)
          put(
            p,
            (c, x) => {
              if (bare(p)) {
                g.lineWidth = fs0 * 0.04;
                g.strokeText(c, x, 0);
              } else g.fillText(c, x, 0);
            },
            Math.cos(r) * a,
            Math.sin(r) * a,
          );
      }
      g.restore();
    }
  const outs = s.lines.filter((q) => q.on && q.w > 0),
    around = outs.filter((q) => q.pos !== "mid").sort((a, b) => b.w - a.w),
    mids = outs.filter((q) => q.pos === "mid"),
    most = around[0],
    ownBox = (p) => p.word.hi && /^(box|mark|slant|brush)$/.test(s.hi.kind);
  for (const h of s.shadows)
    if (h.on && h.op > 0) {
      const r = (h.ang * Math.PI) / 180,
        kk = K;
      g.save();
      for (const p of pieces)
        put(p, (c, x) => {
          if (p.faint || ownBox(p)) return;
          g.shadowColor = txtAlpha(h.c, h.op);
          g.shadowBlur = h.soft * fs0 * kk;
          g.shadowOffsetX = Math.cos(r) * h.dist * fs0 * kk;
          g.shadowOffsetY = Math.sin(r) * h.dist * fs0 * kk;
          if (most && !p.emoji && !ownBox(p)) {
            g.strokeStyle = most.c;
            g.lineWidth = most.w * p.word.fs * 2;
            g.strokeText(c, x, 0);
          } else if (bare(p)) {
            g.strokeStyle = mids[0]?.c || p.col.fill;
            g.lineWidth = (mids[0]?.w || 0.03) * p.word.fs;
            g.strokeText(c, x, 0);
          } else {
            g.fillStyle = p.col.fill;
            g.fillText(c, x, 0);
          }
        });
      g.restore();
    }
  for (const q of around)
    for (const p of solid)
      if (!p.faint && !ownBox(p))
        put(p, (c, x) => {
          g.strokeStyle = q.c;
          g.lineWidth = q.w * p.word.fs * 2;
          g.strokeText(c, x, 0);
        });
  const pic = s.pic ? txtPicture(g, s.pic, L) : null,
    paintOf = (p, c) => {
      const w = p.word,
        wd = w.wide,
        B = w.line.box || w.box;
      if (pic && !w.hi) {
        pic.setTransform?.(
          new DOMMatrix([
            pic._m[0] / wd,
            0,
            0,
            pic._m[0],
            (-pic._m[1] - p.x) / wd,
            -pic._m[2] - p.y,
          ]),
        );
        return pic;
      }
      return c.two
        ? txtGrad(
            g,
            s.fillAng,
            c.fill,
            c.fill2,
            ((L.arc ? -L.w / 2 : B.x0) - p.x) / wd,
            B.y0 + w.fs * 0.12 - w.y,
            ((L.arc ? L.w / 2 : B.x1) - p.x) / wd,
            B.y1 - w.fs * 0.2 - w.y,
          )
        : c.fill;
    };
  for (const p of pieces) {
    if (p.split && !p.emoji) {
      const d = p.split * fs0;
      g.save();
      for (const [c, x] of [
        ["#ff2d4b", -d],
        ["#17e0ff", d],
      ])
        put(
          p,
          (ch, off) => {
            g.globalAlpha *= 0.85;
            g.fillStyle = c;
            g.fillText(ch, off, 0);
          },
          x,
          0,
        );
      g.restore();
    }
    if (bare(p) && !p.emoji) {
      if (!mids.length)
        put(p, (c, x) => {
          g.strokeStyle = p.col.fill;
          g.lineWidth = p.word.fs * 0.028;
          g.strokeText(c, x, 0);
        });
      continue;
    }
    put(p, (c, x) => {
      g.fillStyle = paintOf(p, p.X.sweep != null ? { fill: s.cap.ahead || s.fill } : p.col);
      g.fillText(c, x, 0);
    });
    if (p.X.sweep != null) {
      const B = p.word.box,
        X = { ...p.X, clips: [...p.X.clips, [[0, 0, p.X.sweep, 1], B]] };
      put({ ...p, X }, (c, x) => {
        g.fillStyle = paintOf(p, p.col);
        g.fillText(c, x, 0);
      });
    }
  }
  for (const q of mids)
    for (const p of solid)
      put(p, (c, x) => {
        g.strokeStyle = p.col.hollow && p.word.hi ? p.col.fill : q.c;
        g.lineWidth = q.w * p.word.fs;
        g.strokeText(c, x, 0);
      });
  for (const act of acts)
    if (act.by === "all" && act.d.id === "shine") {
      const m = feel(act, L.all, 0, 1),
        c = L.all.x0 + L.w * m.shine,
        d = Math.max(fs0 * 0.7, L.w * 0.09);
      for (const p of solid)
        put(p, (ch, x) => {
          const q = g.createLinearGradient(
            (c - d - p.x) / p.word.wide,
            -p.word.fs,
            (c + d - p.x) / p.word.wide,
            0,
          );
          q.addColorStop(0, "rgba(255,255,255,0)");
          q.addColorStop(
            0.5,
            txtLum(p.col.fill) > 0.72 ? "rgba(57,217,138,.95)" : "rgba(255,255,255,.95)",
          );
          q.addColorStop(1, "rgba(255,255,255,0)");
          g.fillStyle = q;
          g.fillText(ch, x, 0);
        });
    }
  for (const act of acts)
    if (act.d.id === "barIn" || act.d.id === "barOut") {
      const seen = new Set();
      for (const w of L.words) {
        const B = act.by === "all" ? L.all : act.by === "line" ? w.line.box : w.box;
        if (seen.has(B)) continue;
        seen.add(B);
        const m = feel(act, B, B.n, L.n[act.by === "letter" ? "word" : act.by]);
        if (m.bar && m.bar[1] > m.bar[0]) {
          const bw = B.x1 - B.x0 + fs0 * 0.16;
          g.fillStyle = s.hi.c || "#00a86b";
          g.fillRect(
            B.x0 - fs0 * 0.08 + bw * m.bar[0],
            B.y0 + B.fs * 0.04,
            bw * (m.bar[1] - m.bar[0]),
            B.y1 - B.y0 - B.fs * 0.08,
          );
        }
      }
    }
  if (s.hi.w.length && ["ring", "strike", "cross"].includes(s.hi.kind)) txtHigh(g, s, L, o, true);
  if (o.cursor) {
    const vis = L.letters.filter((c) => {
        for (const a of acts)
          if (a.d.cursor) {
            const k = txtTurn(a.a, a.d, c.i, L.n.letter, a.t);
            if (a.out ? k > 0 : k <= 0) return false;
          }
        return true;
      }),
      c = vis[vis.length - 1],
      f = c || L.letters[0],
      typing = acts.some((a) => a.d.cursor);
    if (typing || l % 0.8 < 0.45) {
      g.fillStyle = s.hi.fill || s.fill;
      const fs = f.word.fs;
      g.fillRect(
        (c ? c.cx + c.w / 2 : f.cx - f.w / 2) + fs * 0.07,
        f.y - fs * 0.78,
        fs * 0.075,
        fs * 0.94,
      );
    }
  }
}
/** Counting: every digit on its own place, so the words never jump about. Zero counts down to itself. */
function txtCount(L, k) {
  const out = {},
    text = L.letters;
  let i = 0;
  while (i < text.length) {
    if (!/\d/.test(text[i].s)) {
      i++;
      continue;
    }
    let j = i;
    while (
      j < text.length &&
      /[\d.,]/.test(text[j].s) &&
      (j === i || text[j].word === text[j - 1].word)
    )
      j++;
    while (!/\d/.test(text[j - 1].s)) j--;
    const cells = text.slice(i, j),
      ds = cells.filter((c) => /\d/.test(c.s)),
      goal = +ds.map((c) => c.s).join(""),
      now = goal ? Math.round(goal * k) : Math.round((10 ** ds.length - 1) * (1 - k)),
      str = String(now).padStart(ds.length, "0");
    let lead = goal > 0 && k < 1,
      n = 0;
    for (const c of cells) {
      if (!/\d/.test(c.s)) {
        if (lead) out[c.i] = " ";
        continue;
      }
      const d = str[n++];
      if (d !== "0" || n === ds.length) lead = false;
      out[c.i] = lead ? " " : d;
    }
    i = j;
  }
  return out;
}
/** What lies behind the words, growing in with them and going out with them. */
function txtBehind(g, it, s, L, o, nowW) {
  const { l, W, H, acts, feel, fs0 } = o,
    whole = acts.filter((a) => a.by === "all"),
    a1 = acts.find((a) => !a.loop && !a.out && a.by !== "all"),
    a2 = acts.find((a) => a.out && a.by !== "all"),
    from = s.align === "center" ? "middle" : s.align,
    grow =
      o.grow ??
      (a1 ? txtE.out(clamp(l / Math.max(0.2, o.inD * 0.6), 0, 1)) : 1) *
        (a2 ? 1 - txtE.in(clamp((l - it.dur + o.outD * 0.55) / (o.outD * 0.45), 0, 1)) : 1);
  g.save();
  let op = 1,
    soft = 0,
    m = null;
  for (const a of whole) {
    const q = feel(a, L.all, 0, 1);
    op *= q.op ?? 1;
    soft += q.soft ?? 0;
    if (q.clip) {
      const c = q.clip,
        B = L.all;
      g.beginPath();
      g.rect(
        -W * 2 * (c[0] <= 0) + (c[0] > 0 ? B.x0 + L.w * c[0] : 0),
        -H * 2,
        c[2] >= 1 ? W * 4 : L.w * (c[2] - c[0]) + (c[0] <= 0 ? W * 2 + B.x0 : 0),
        H * 4,
      );
      g.clip();
    }
    m = txtMul(m, txtMove(q, L.all, W, H));
  }
  if (op <= 0.003) return void g.restore();
  g.globalAlpha *= op;
  if (soft > 0.0004) g.filter = `blur(${(soft * W * o.K * 0.5).toFixed(2)}px)`;
  if (m) g.transform(...m);
  const rect = (q, b, x0, x1, fs = q.fs) => ({
      x0: x0 - b.px * fs,
      x1: x1 + b.px * fs,
      y0: q.y - q.cap - b.py * fs,
      y1: q.y + q.low * 0.8 + b.py * fs,
    }),
    full = (b) => ({ op: 1, px: 0.36, py: 0.2, round: 0.2, c: "#0e1a13", ...b });
  const lay = (b, lines) => {
    if (!b || b.kind === "none" || !lines.length) return;
    b = full(b);
    g.save();
    g.globalAlpha *= b.op * Math.min(1, grow * 3);
    const fs = Math.max(...lines.map((q) => q.fs)),
      R = {
        x0: Math.min(...lines.map((q) => q.x0)) - b.px * fs,
        x1: Math.max(...lines.map((q) => q.x1)) + b.px * fs,
        ...(b.full != null ? { x0: -L.w / 2 - b.full * fs0, x1: L.w / 2 + b.full * fs0 } : {}),
        y0: lines[0].y - lines[0].cap - b.py * fs,
        y1: lines[lines.length - 1].y + lines[lines.length - 1].low * 0.8 + b.py * fs,
      };
    if (L.arc && !["bar", "frame"].includes(b.kind)) {
      const { R: r, dx, dy } = L.arc,
        f = lines[0],
        mid = f.y - f.cap * 0.5,
        rr = Math.abs(r - mid),
        cy = r + dy,
        half = ((f.w / 2 + b.px * fs) / Math.abs(r)) * grow,
        up = r > 0 ? -Math.PI / 2 : Math.PI / 2;
      g.strokeStyle = b.c;
      g.lineWidth = f.cap + b.py * 2 * fs;
      g.lineCap = b.round > 0.5 ? "round" : "butt";
      g.beginPath();
      g.arc(dx, cy, rr, up - half, up + half);
      g.stroke();
      g.restore();
      return;
    }
    if (["line", "under", "mark", "slant", "brush", "tape"].includes(b.kind)) {
      if (b.kind === "line") {
        g.fillStyle = b.c;
        g.beginPath();
        for (const q of lines) {
          const r = rect(q, b, q.x0, q.x1),
            w = (r.x1 - r.x0) * grow,
            x = from === "left" ? r.x0 : from === "right" ? r.x1 - w : (r.x0 + r.x1 - w) / 2;
          g.roundRect(x, r.y0, w, r.y1 - r.y0, b.round * (r.y1 - r.y0) * 0.5);
        }
        g.fill();
      } else
        for (const q of lines)
          txtPlate(
            g,
            b.kind,
            rect(q, b, q.x0, q.x1),
            b,
            q.fs,
            grow,
            from === "middle" ? "left" : from,
            q.i + 1,
          );
    } else if (b.kind === "word")
      for (const q of lines)
        for (const w of q.words) {
          const wa = acts.find((a) => a.by === "word" && !a.loop),
            f = wa ? feel(wa, w.box, w.box.n, L.n.word) : null;
          g.save();
          if (f) {
            g.globalAlpha *= f.op ?? 1;
            g.transform(...txtMove(f, w.box, W, H));
          }
          txtPlate(g, "box", rect(w.line, b, w.x0, w.x1, w.fs), b, w.fs, wa ? 1 : grow, "middle");
          g.restore();
        }
    else txtPlate(g, b.kind, R, b, fs, grow, from);
    g.restore();
  };
  const own = new Set();
  s.para.forEach((p, i) => {
    if (p.bg) {
      const q = L.lines.filter((x) => x.pi === i && x.words.length);
      if (q.length) {
        own.add(i);
        lay(p.bg, q);
      }
    }
  });
  lay(
    s.bg,
    L.lines.filter((q) => !own.has(q.pi) && q.words.length),
  );
  if (s.hi.w.length && !["none", "ring", "strike", "cross"].includes(s.hi.kind))
    txtHigh(g, s, L, o, false);
  if (o.cap?.bg && nowW >= 0) {
    const w = L.words.find((q) => q.i === nowW),
      p = L.words.find((q) => q.i === nowW - 1),
      b = { hs: txtLum(o.cap.fill || s.fill) < 0.3 ? 0.04 : 0.3, ...full(o.cap.bg) },
      t = it.words[nowW];
    if (w && t) {
      const e = o.cap.glide && p && p.line === w.line ? txtE.out(clamp((l - t.t) / 0.22, 0, 1)) : 1,
        A = rect(w.line, b, w.x0, w.x1, w.fs),
        B = p ? rect(p.line, b, p.x0, p.x1, p.fs) : A,
        R = { x0: lerp(B.x0, A.x0, e), x1: lerp(B.x1, A.x1, e), y0: A.y0, y1: A.y1 };
      g.globalAlpha *= b.op;
      txtPlate(
        g,
        b.kind,
        R,
        b,
        w.fs,
        o.cap.glide ? 1 : txtE.out(clamp((l - t.t) / 0.16, 0, 1)) * 0.3 + 0.7,
        "middle",
        nowW + 1,
      );
    }
  }
  g.restore();
}
/** The highlighted words' marker, box, line or ring. Words next to each other share one. */
function txtHigh(g, s, L, o, top) {
  const h = s.hi,
    runs = [];
  for (const w of L.words)
    if (w.hi) {
      const r = runs[runs.length - 1];
      if (r && r.last.n === w.n - 1 && r.last.line === w.line) {
        r.x1 = w.x1;
        r.last = w;
      } else runs.push({ x0: w.x0, x1: w.x1, last: w, w });
    }
  const fade =
    o.grow === 1
      ? 1
      : o.acts
          .filter((a) => a.out)
          .reduce((q, a) => q * (1 - txtE.soft(clamp(a.t / (o.outD * 0.7), 0, 1))), 1);
  runs.forEach((r, i) => {
    const w = r.w,
      k = o.hiK(i),
      fs = w.fs,
      R = { x0: r.x0, x1: r.x1, y0: w.y - w.cap, y1: w.y + w.low * 0.6 };
    g.save();
    g.globalAlpha *= fade;
    if (h.kind === "box" || h.kind === "mark" || h.kind === "slant" || h.kind === "brush") {
      const p = h.kind === "mark" ? [0.08, 0.06] : h.kind === "box" ? [0.11, 0.14] : [0.16, 0.15];
      txtPlate(
        g,
        h.kind === "box" ? "box" : h.kind,
        { x0: R.x0 - p[0] * fs, x1: R.x1 + p[0] * fs, y0: R.y0 - p[1] * fs, y1: R.y1 + p[1] * fs },
        { c: h.c, round: h.round ?? 0.25, hs: txtLum(h.fill || s.fill) < 0.3 ? 0.04 : 0.3 },
        fs,
        k,
        "left",
        i + 2,
      );
    } else if (h.kind === "under")
      txtPlate(g, "under", { ...R, y1: w.y + fs * 0.2 }, { c: h.c, round: 0 }, fs, k, "left");
    else txtDoodle(g, h.kind, R, h.c, fs, k, i + 1);
    g.restore();
  });
  void top;
}
DRAW.text = (g, it, l, W, H) => txtPaint(g, it, l, W, H, false);

/* ── Shapes ────────────────────────────────────────────────────────────
   txtShape(id, name, group, width, height, what differs from the plain style, draw(g, c), which settings it shows)
   c: w h (its size), s (style), k 0..1 how far it has drawn itself, l seconds in, d its length, v 0..1 the progress at the end, t seconds times pace. */
const TXT_SHAPES = {},
  TXT_SHAPE0 = {
    fill: "#00a86b",
    fillOn: true,
    two: false,
    fill2: "#0e1a13",
    fillAng: 90,
    line: "#0e1a13",
    lineOn: false,
    width: 10,
    round: 0.2,
    dash: 0,
    shade: 0,
    draw: 0,
    pace: 1,
    label: "",
    stars: 5,
    count: 5,
  };
const txtShape = (id, name, cat, w, h, style, draw, has = "fill line round") =>
  (TXT_SHAPES[id] = { id, name, cat, w, h, style, draw, has: has.split(" ") });
/** Fills and lines a path by the style of the shape. */
function txtFin(g, c, path, o = {}) {
  const s = c.s;
  g.beginPath();
  const P = path instanceof Path2D ? path : (path(), null),
    rule = o.rule || "nonzero";
  if ((o.fillOn ?? s.fillOn) !== false) {
    g.fillStyle =
      o.fill ||
      (s.two
        ? txtGrad(g, s.fillAng, s.fill, s.fill2, -c.w / 2, -c.h / 2, c.w / 2, c.h / 2)
        : s.fill);
    P ? g.fill(P, rule) : g.fill(rule);
  }
  if (o.lineOn ?? s.lineOn) {
    txtStroke(g, c, o);
    P ? g.stroke(P) : g.stroke();
    g.setLineDash([]);
  }
}
const txtStroke = (g, c, o = {}) => {
  const s = c.s;
  g.strokeStyle = o.line || s.line;
  g.lineWidth = o.width || s.width;
  g.lineCap = o.cap || "round";
  g.lineJoin = o.join || "round";
  g.setLineDash(
    s.dash > 0.05 ? [Math.max(0.1, (s.dash - 1) * s.width), s.width * (1.1 + s.dash * 0.7)] : [],
  );
};
const txtSeg2 = (a, b, x, y, n = 14) =>
    Array.from({ length: n + 1 }, (_, i) => [lerp(a, x, i / n), lerp(b, y, i / n)]),
  txtArc = (cx, cy, rx, ry, a, b, n = 56) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = lerp(a, b, i / n);
      return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry];
    }),
  txtBez = (a, b, c, d, n = 40) =>
    Array.from({ length: n + 1 }, (_, i) => [
      bez(a[0], b[0], c[0], d[0], i / n),
      bez(a[1], b[1], c[1], d[1], i / n),
    ]);
/** A line with the pressure of a real pen: thin where it starts, full in the middle, thin where it ends. */
function txtInk(g, P, k, w, col, ends = [0.25, 0.15]) {
  let all = 0;
  const D = P.map((p, i) => (all += i ? Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0)),
    lim = all * k;
  if (k <= 0.002) return;
  const A = [],
    B = [];
  let tip = P[0],
    ang = 0;
  for (let i = 0; i < P.length; i++) {
    let p = P[i];
    const over = D[i] > lim,
      q = P[i - 1];
    if (over && q) {
      const u = (lim - D[i - 1]) / Math.max(1e-6, D[i] - D[i - 1]);
      p = [lerp(q[0], p[0], u), lerp(q[1], p[1], u)];
    }
    const n = P[i + 1] || p,
      m = q || p;
    ang = Math.atan2(n[1] - m[1], n[0] - m[0]);
    const u = Math.min(D[i], lim) / all,
      pr = Math.min(1, ends[0] + u * 7, ends[1] + (1 - u) * 6) * (0.9 + 0.1 * Math.sin(u * 17)),
      r = (w / 2) * pr;
    A.push([p[0] - Math.sin(ang) * r, p[1] + Math.cos(ang) * r]);
    B.push([p[0] + Math.sin(ang) * r, p[1] - Math.cos(ang) * r]);
    tip = p;
    if (over) break;
  }
  g.fillStyle = col;
  g.beginPath();
  A.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
  g.arc(
    tip[0],
    tip[1],
    Math.hypot(A[A.length - 1][0] - tip[0], A[A.length - 1][1] - tip[1]),
    ang + Math.PI / 2,
    ang - Math.PI / 2,
    true,
  );
  for (let i = B.length - 1; i >= 0; i--) g.lineTo(...B[i]);
  g.closePath();
  g.fill();
  return { x: tip[0], y: tip[1], ang };
}
/** The head of an arrow at the tip of its line. */
function txtHead(g, c, tip, size, kind = "open", col, k = 1) {
  if (!tip || k <= 0) return;
  g.save();
  g.translate(tip.x, tip.y);
  g.rotate(tip.ang);
  g.scale(k, k);
  g.fillStyle = g.strokeStyle = col || c.s.line;
  g.setLineDash([]);
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  if (kind === "solid") {
    g.moveTo(size * 0.55, 0);
    g.lineTo(-size * 0.5, -size * 0.52);
    g.quadraticCurveTo(-size * 0.28, 0, -size * 0.5, size * 0.52);
    g.closePath();
    g.fill();
  } else {
    g.lineWidth = c.s.width;
    g.moveTo(-size * 0.72, -size * 0.6);
    g.lineTo(0, 0);
    g.lineTo(-size * 0.72, size * 0.6);
    g.stroke();
  }
  g.restore();
}
const txtPoly = (g, P) => {
    P.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
  },
  txtStarPts = (n, r, w, h, off = -Math.PI / 2) =>
    Array.from({ length: n * 2 }, (_, i) => {
      const a = off + (i * Math.PI) / n,
        q = i % 2 ? r : 1;
      return [(Math.cos(a) * w * q) / 2, (Math.sin(a) * h * q) / 2];
    });
/** A polygon with its corners rounded by r pixels. */
function txtRoundPoly(g, P, r) {
  const n = P.length;
  g.moveTo((P[0][0] + P[n - 1][0]) / 2, (P[0][1] + P[n - 1][1]) / 2);
  for (let i = 0; i < n; i++) {
    const p = P[i],
      q = P[(i + 1) % n],
      m = P[(i + n - 1) % n],
      lim =
        Math.min(Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(p[0] - m[0], p[1] - m[1])) * 0.45;
    g.arcTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.min(r, lim));
  }
  g.closePath();
}
/** Words inside a badge or tag, as large as fit. */
function txtLabel(g, text, w, h, col, y = 0, weight = 800, font = "archivo") {
  if (!text) return;
  const L = String(text).split("\n"),
    m = txtFont(font, weight, false, 200),
    fs = Math.min(...L.map((s) => w / Math.max(0.1, txtWide(m, s))), h / L.length / 0.98);
  g.fillStyle = col;
  g.font = txtFont(font, weight, false, fs);
  g.textAlign = "center";
  L.forEach((s, i) =>
    g.fillText(s, 0, y + (i - (L.length - 1) / 2) * fs * 0.98 + txtCap(m) * fs * 0.5),
  );
  g.textAlign = "left";
}
const txtInkOn = (h) => (txtLum(h) > 0.6 ? "#0e1a13" : "#ffffff");

/* Boxes */
txtShape("box", "Box", "Boxes", 520, 320, {}, (g, c) =>
  txtFin(g, c, () =>
    g.roundRect(-c.w / 2, -c.h / 2, c.w * c.k, c.h, c.s.round * Math.min(c.w, c.h) * 0.5),
  ),
);
txtShape(
  "circle",
  "Circle",
  "Boxes",
  380,
  380,
  {},
  (g, c) =>
    txtFin(g, c, () =>
      g.ellipse(0, 0, (c.w / 2) * txtE.back(c.k, 1.2), (c.h / 2) * txtE.back(c.k, 1.2), 0, 0, 7),
    ),
  "fill line",
);
txtShape(
  "pill",
  "Pill",
  "Boxes",
  560,
  150,
  { fill: "#f4f1e8" },
  (g, c) => txtFin(g, c, () => g.roundRect((-c.w / 2) * c.k, -c.h / 2, c.w * c.k, c.h, c.h / 2)),
  "fill line",
);
txtShape(
  "half",
  "Half circle",
  "Boxes",
  420,
  210,
  { fill: "#ffb703" },
  (g, c) =>
    txtFin(g, c, () => {
      g.ellipse(0, c.h / 2, c.w / 2, c.h * c.k, 0, Math.PI, 0);
      g.closePath();
    }),
  "fill line",
);
txtShape(
  "arch",
  "Arch",
  "Boxes",
  340,
  480,
  { fill: "#f2e2cc" },
  (g, c) =>
    txtFin(g, c, () => {
      const r = c.w / 2,
        y = c.h / 2 - c.h * c.k;
      g.moveTo(-r, c.h / 2);
      g.lineTo(-r, Math.min(c.h / 2, y + r));
      g.ellipse(0, Math.min(c.h / 2, y + r), r, Math.min(r, c.h * c.k), 0, Math.PI, 0);
      g.lineTo(r, c.h / 2);
      g.closePath();
    }),
  "fill line",
);
txtShape("slant", "Slanted bar", "Boxes", 620, 150, { fill: "#ff5a3c" }, (g, c) => {
  const q = c.h * (0.15 + c.s.round * 0.9),
    x = -c.w / 2 + c.w * c.k;
  txtFin(g, c, () =>
    txtPoly(g, [
      [-c.w / 2 + q, -c.h / 2],
      [Math.max(-c.w / 2 + q, x), -c.h / 2],
      [Math.max(-c.w / 2, x - q), c.h / 2],
      [-c.w / 2, c.h / 2],
    ]),
  );
});
txtShape("triangle", "Triangle", "Boxes", 380, 340, { fill: "#5b3fd6" }, (g, c) =>
  txtFin(g, c, () =>
    txtRoundPoly(
      g,
      [
        [0, -c.h / 2],
        [c.w / 2, c.h / 2],
        [-c.w / 2, c.h / 2],
      ],
      c.s.round * c.w * 0.3,
    ),
  ),
);
txtShape("diamond", "Diamond", "Boxes", 360, 360, { fill: "#1d4ed8" }, (g, c) =>
  txtFin(g, c, () =>
    txtRoundPoly(
      g,
      [
        [0, -c.h / 2],
        [c.w / 2, 0],
        [0, c.h / 2],
        [-c.w / 2, 0],
      ],
      c.s.round * c.w * 0.3,
    ),
  ),
);
txtShape("hexagon", "Hexagon", "Boxes", 380, 430, { fill: "#0b5c3c" }, (g, c) =>
  txtFin(g, c, () =>
    txtRoundPoly(
      g,
      Array.from({ length: 6 }, (_, i) => {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        return [(Math.cos(a) * c.w) / 1.732, (Math.sin(a) * c.h) / 2];
      }),
      c.s.round * c.w * 0.3,
    ),
  ),
);
txtShape("plus", "Plus", "Boxes", 300, 300, { fill: "#00a86b" }, (g, c) => {
  const a = c.w / 2,
    b = c.w * 0.16,
    d = c.h / 2,
    e = c.h * 0.16;
  txtFin(g, c, () =>
    txtRoundPoly(
      g,
      [
        [-b, -d],
        [b, -d],
        [b, -e],
        [a, -e],
        [a, e],
        [b, e],
        [b, d],
        [-b, d],
        [-b, e],
        [-a, e],
        [-a, -e],
        [-b, -e],
      ],
      c.s.round * c.w * 0.15,
    ),
  );
});
txtShape(
  "blob",
  "Soft blob",
  "Boxes",
  460,
  420,
  { fill: "#ffd1dc", pace: 0.6 },
  (g, c) =>
    txtFin(g, c, () => {
      const n = 7,
        P = Array.from({ length: n }, (_, i) => {
          const a = (i / n) * txtTau,
            r = 0.84 + 0.13 * Math.sin(c.t * 1.3 + i * 2.1);
          return [(Math.cos(a) * c.w * r) / 2, (Math.sin(a) * c.h * r) / 2];
        }),
        m = (i) => [(P[i % n][0] + P[(i + 1) % n][0]) / 2, (P[i % n][1] + P[(i + 1) % n][1]) / 2];
      g.moveTo(...m(n - 1));
      for (let i = 0; i < n; i++) g.quadraticCurveTo(P[i][0], P[i][1], ...m(i));
      g.closePath();
    }),
  "fill line pace",
);
txtShape(
  "paper",
  "Torn paper",
  "Boxes",
  620,
  300,
  { fill: "#f4f1e8", shade: 0.45 },
  (g, c) =>
    txtFin(g, c, () => {
      const n = 34,
        j = (i) => txtSign(i * 3.3) * 7 + txtSign(i * 0.7) * 6;
      for (let i = 0; i <= n; i++) g.lineTo(-c.w / 2 + (c.w * i) / n, -c.h / 2 + j(i));
      for (let i = 1; i <= 12; i++) g.lineTo(c.w / 2 + j(i + 60) * 0.4, -c.h / 2 + (c.h * i) / 12);
      for (let i = n; i >= 0; i--) g.lineTo(-c.w / 2 + (c.w * i) / n, c.h / 2 + j(i + 90));
      g.closePath();
    }),
  "fill line",
);
txtShape(
  "tape",
  "Strip of tape",
  "Boxes",
  460,
  116,
  { fill: "#ffe08a", shade: 0.25 },
  (g, c) => {
    g.globalAlpha *= 0.92;
    txtPlate(
      g,
      "tape",
      { x0: -c.w / 2, x1: c.w / 2, y0: -c.h / 2, y1: c.h / 2 },
      { c: c.s.fill },
      c.h,
      c.k,
      "left",
    );
  },
  "fill",
);
txtShape(
  "brushbar",
  "Brush stroke",
  "Boxes",
  660,
  170,
  { fill: "#00a86b", draw: 0.5 },
  (g, c) =>
    txtPlate(
      g,
      "brush",
      { x0: -c.w / 2 + c.h * 0.3, x1: c.w / 2 - c.h * 0.4, y0: -c.h / 2, y1: c.h / 2 },
      { c: c.s.fill },
      c.h * 0.7,
      c.k,
      "left",
      3,
    ),
  "fill",
);
txtShape(
  "ticket",
  "Ticket",
  "Boxes",
  620,
  270,
  { fill: "#ff5a3c", label: "" },
  (g, c) => {
    txtPlate(
      g,
      "ticket",
      { x0: -c.w / 2, x1: c.w / 2, y0: -c.h / 2, y1: c.h / 2 },
      { c: c.s.fill, round: c.s.round },
      c.h,
      1,
      "left",
    );
    g.strokeStyle = txtAlpha(txtInkOn(c.s.fill), 0.5);
    g.lineWidth = 4;
    g.setLineDash([10, 12]);
    g.beginPath();
    g.moveTo(c.w * 0.24, -c.h * 0.4);
    g.lineTo(c.w * 0.24, c.h * 0.4);
    g.stroke();
    g.setLineDash([]);
    g.save();
    g.translate(-c.w * 0.13, 0);
    txtLabel(g, c.s.label, c.w * 0.6, c.h * 0.5, txtInkOn(c.s.fill));
    g.restore();
  },
  "fill round label",
);

/* Arrows: 12 kinds */
const txtArrow = (id, name, w, h, style, f, has = "line draw") =>
  txtShape(
    id,
    name,
    "Arrows",
    w,
    h,
    { fillOn: false, lineOn: true, line: "#ffffff", width: 18, draw: 0.6, ...style },
    f,
    has,
  );
const txtLineArrow = (g, c, P, head, kind) => {
  txtStroke(g, c);
  const t = txtTrail(g, P, c.k);
  txtHead(g, c, t, head ?? c.s.width * 3, kind, null, txtOn(c.k, 5));
};
txtArrow(
  "arrow",
  "Straight arrow",
  460,
  90,
  {},
  (g, c) => txtLineArrow(g, c, txtSeg2(-c.w / 2, 0, c.w / 2 - 6, 0), c.h * 0.62),
  "line draw",
);
txtArrow(
  "arrowBlock",
  "Block arrow",
  440,
  230,
  { fillOn: true, fill: "#00a86b", lineOn: false, draw: 0.4 },
  (g, c) => {
    const x = -c.w / 2 + c.w * c.k,
      n = Math.max(-c.w / 2, x - c.h * 0.72),
      b = c.h * 0.21;
    txtFin(g, c, () =>
      txtRoundPoly(
        g,
        [
          [-c.w / 2, -b],
          [n, -b],
          [n, -c.h / 2],
          [x, 0],
          [n, c.h / 2],
          [n, b],
          [-c.w / 2, b],
        ],
        c.s.round * c.h * 0.2,
      ),
    );
  },
  "fill line round draw",
);
txtArrow("arrowTwo", "Both ways", 500, 90, { width: 14 }, (g, c) => {
  const e = c.k * (c.w / 2 - 6);
  txtStroke(g, c);
  g.beginPath();
  g.moveTo(-e, 0);
  g.lineTo(e, 0);
  g.stroke();
  for (const d of [1, -1])
    txtHead(
      g,
      c,
      { x: d * e, y: 0, ang: d > 0 ? 0 : Math.PI },
      c.h * 0.5,
      "open",
      null,
      txtOn(c.k, 5),
    );
});
txtArrow("arrowBend", "Round the corner", 340, 330, { width: 20 }, (g, c) => {
  const r = Math.min(c.w, c.h) * 0.3,
    x = c.w / 2 - 34;
  txtLineArrow(
    g,
    c,
    [
      ...txtSeg2(-c.w / 2, -c.h / 2, x - r, -c.h / 2),
      ...txtArc(x - r, -c.h / 2 + r, r, r, -Math.PI / 2, 0, 20),
      ...txtSeg2(x, -c.h / 2 + r, x, c.h / 2 - 6),
    ],
    62,
  );
});
txtArrow("arrowRound", "Once round", 360, 360, { width: 22, line: "#ffb703" }, (g, c) =>
  txtLineArrow(g, c, txtArc(0, 0, c.w * 0.42, c.h * 0.42, -2.5, 2.4), 66, "solid"),
);
txtArrow("arrowInk", "Hand-drawn curve", 400, 300, { width: 17, line: "#f4f1e8" }, (g, c) => {
  const P = txtBez(
      [-c.w / 2, -c.h * 0.42],
      [-c.w * 0.2, c.h * 0.4],
      [c.w * 0.16, c.h * 0.44],
      [c.w * 0.47, c.h * 0.16],
    ),
    t = txtInk(g, P, Math.min(1, c.k * 1.35), c.s.width, c.s.line, [0.35, 0.9]),
    q = clamp((c.k - 0.72) / 0.28, 0, 1);
  if (q > 0) {
    txtInk(
      g,
      txtBez([t.x - 82, t.y - 48], [t.x - 48, t.y - 34], [t.x - 20, t.y - 12], [t.x + 4, t.y]),
      Math.min(1, q * 2),
      c.s.width * 0.95,
      c.s.line,
      [0.5, 1],
    );
    txtInk(
      g,
      txtBez([t.x + 4, t.y], [t.x - 12, t.y + 26], [t.x - 26, t.y + 52], [t.x - 30, t.y + 84]),
      Math.max(0, q * 2 - 1),
      c.s.width * 0.95,
      c.s.line,
      [1, 0.4],
    );
  }
});
txtArrow(
  "arrowLoop",
  "Hand-drawn with a loop",
  480,
  300,
  { width: 15, line: "#ffe14d", draw: 0.9 },
  (g, c) => {
    const a = [-c.w / 2, c.h * 0.3],
      P = [
        ...txtBez(
          a,
          [-c.w * 0.25, c.h * 0.5],
          [c.w * 0.14, c.h * 0.2],
          [c.w * 0.06, -c.h * 0.2],
          28,
        ),
        ...txtBez(
          [c.w * 0.06, -c.h * 0.2],
          [0, -c.h * 0.52],
          [-c.w * 0.2, -c.h * 0.3],
          [-c.w * 0.1, -c.h * 0.02],
          24,
        ).slice(1),
        ...txtBez(
          [-c.w * 0.1, -c.h * 0.02],
          [0, c.h * 0.24],
          [c.w * 0.28, c.h * 0.2],
          [c.w * 0.46, -c.h * 0.14],
          28,
        ).slice(1),
      ],
      t = txtInk(g, P, Math.min(1, c.k * 1.2), c.s.width, c.s.line, [0.3, 1]),
      q = clamp((c.k - 0.82) / 0.18, 0, 1);
    if (q > 0) {
      txtInk(g, txtSeg2(t.x - 78, t.y - 14, t.x, t.y), q, c.s.width, c.s.line, [0.4, 1]);
      txtInk(g, txtSeg2(t.x, t.y, t.x - 14, t.y + 78), q, c.s.width, c.s.line, [1, 0.4]);
    }
  },
);
txtArrow(
  "arrowZig",
  "Scribbled zigzag",
  300,
  430,
  { width: 20, line: "#ff5a3c", draw: 0.7 },
  (g, c) => {
    const P = [
        [-0.34, -0.5],
        [0.3, -0.3],
        [-0.2, -0.08],
        [0.24, 0.08],
        [0.0, 0.44],
      ].flatMap(([x, y], i, a) =>
        i
          ? txtBez(
              [a[i - 1][0] * c.w, a[i - 1][1] * c.h],
              [(a[i - 1][0] * 0.5 + x * 0.5) * c.w, (a[i - 1][1] - 0.02) * c.h],
              [(a[i - 1][0] * 0.2 + x * 0.8) * c.w, (y - 0.06) * c.h],
              [x * c.w, y * c.h],
              12,
            )
          : [[x * c.w, y * c.h]],
      ),
      t = txtInk(g, P, Math.min(1, c.k * 1.2), c.s.width, c.s.line, [0.5, 1]),
      q = clamp((c.k - 0.8) / 0.2, 0, 1);
    if (q > 0) {
      txtInk(g, txtSeg2(t.x - 66, t.y - 44, t.x, t.y), q, c.s.width, c.s.line, [0.5, 1]);
      txtInk(g, txtSeg2(t.x, t.y, t.x + 62, t.y - 58), q, c.s.width, c.s.line, [1, 0.5]);
    }
  },
);
txtArrow("arrowSwoosh", "Swoosh", 560, 240, { width: 46, line: "#39d98a", draw: 0.5 }, (g, c) => {
  const P = txtBez(
      [-c.w / 2, c.h * 0.42],
      [-c.w * 0.1, c.h * 0.36],
      [c.w * 0.22, c.h * 0.1],
      [c.w * 0.36, -c.h * 0.24],
    ),
    t = txtInk(g, P, c.k, c.s.width, c.s.line, [0.02, 1]);
  txtHead(g, c, t && { ...t, ang: -0.95 }, c.s.width * 2.6, "solid", null, txtOn(c.k, 3));
});
txtArrow(
  "arrowDown",
  "Look down here",
  190,
  300,
  { width: 24, line: "#ffb703", draw: 0.35 },
  (g, c) => {
    const y = Math.sin(c.t * 6) * 0.5 * 18 * (c.k >= 1 ? 1 : 0);
    g.translate(0, y);
    txtLineArrow(g, c, txtSeg2(0, -c.h / 2 + 14, 0, c.h / 2 - 32), 88);
  },
  "line draw pace",
);
txtArrow(
  "arrowRow",
  "Running arrows",
  420,
  130,
  { width: 22, line: "#39d98a", draw: 0, count: 4 },
  (g, c) => {
    const n = Math.round(c.s.count),
      q = c.w / n,
      a = c.h * 0.36,
      z = Math.min(q * 0.42, a);
    for (let i = 0; i < n; i++) {
      const x = -c.w / 2 + q * (i + 0.5);
      g.save();
      g.globalAlpha *= 0.22 + 0.78 * Math.exp(-4 * ((((c.t * 1.3 - i / n) % 1) + 1) % 1));
      txtStroke(g, c);
      g.beginPath();
      g.moveTo(x - z * 0.5, -a);
      g.lineTo(x + z * 0.5, 0);
      g.lineTo(x - z * 0.5, a);
      g.stroke();
      g.restore();
    }
  },
  "line count pace",
);
txtArrow(
  "arrowDots",
  "Dotted path",
  460,
  260,
  { width: 15, line: "#ffffff", draw: 0.8, dash: 1 },
  (g, c) =>
    txtLineArrow(
      g,
      c,
      txtBez(
        [-c.w / 2, c.h * 0.4],
        [-c.w * 0.2, -c.h * 0.7],
        [c.w * 0.2, -c.h * 0.5],
        [c.w * 0.46, c.h * 0.3],
      ),
      62,
      "solid",
    ),
);
txtArrow(
  "callout",
  "Line to a spot",
  480,
  260,
  { width: 7, line: "#ffffff", fill: "#00a86b", draw: 0.6 },
  (g, c) => {
    const x = -c.w / 2 + 26,
      y = c.h / 2 - 26,
      r = 15 * txtE.back(txtOn(c.k, 3), 2.5),
      e = (c.t * 0.8) % 1;
    if (c.k >= 1) {
      g.save();
      g.globalAlpha *= 1 - e;
      g.strokeStyle = c.s.line;
      g.lineWidth = 4;
      g.beginPath();
      g.arc(x, y, 15 + e * 30, 0, 7);
      g.stroke();
      g.restore();
    }
    txtStroke(g, c, { join: "miter" });
    txtTrail(
      g,
      [...txtSeg2(x, y, -c.w * 0.14, -c.h / 2 + 8, 6), [c.w / 2, -c.h / 2 + 8]],
      clamp((c.k - 0.2) / 0.8, 0, 1),
    );
    g.fillStyle = c.s.fill;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = c.s.line;
    g.setLineDash([]);
    g.stroke();
  },
  "line fill draw",
);

/* Hand-drawn marks round and under things */
const txtHandy = (id, name, w, h, style, f, has = "line draw") =>
  txtShape(
    id,
    name,
    "Hand drawn",
    w,
    h,
    { fillOn: false, lineOn: true, line: "#ff5a3c", width: 14, draw: 0.6, ...style },
    f,
    has,
  );
txtHandy("scribble", "Ring round a thing", 480, 300, {}, (g, c) =>
  txtInk(
    g,
    Array.from({ length: 90 }, (_, i) => {
      const u = i / 89,
        a = -2.1 + u * 7.3,
        q = 0.43 + u * 0.05 + 0.012 * Math.sin(a * 2.3);
      return [Math.cos(a) * c.w * q, Math.sin(a) * c.h * (q + 0.01 * Math.cos(a * 1.4)) + u * 6];
    }),
    c.k,
    c.s.width,
    c.s.line,
  ),
);
txtHandy(
  "scribble2",
  "Ring, twice round",
  480,
  320,
  { line: "#ffe14d", width: 11, draw: 0.9 },
  (g, c) =>
    txtInk(
      g,
      Array.from({ length: 150 }, (_, i) => {
        const u = i / 149,
          a = -2.6 + u * 13.1,
          q = 0.47 - 0.045 * Math.sin(u * 9) - 0.03 * u;
        return [
          Math.cos(a + 0.05 * Math.sin(u * 20)) * c.w * q,
          Math.sin(a) * c.h * (q - 0.02 * Math.cos(u * 11)),
        ];
      }),
      c.k,
      c.s.width,
      c.s.line,
    ),
);
txtHandy(
  "handBox",
  "Hand-drawn box",
  500,
  320,
  { line: "#ffffff", width: 11, draw: 0.8 },
  (g, c) => {
    const x = c.w * 0.48,
      y = c.h * 0.46,
      S4 = [
        [
          [-x - 6, -y + 4],
          [x + 10, -y - 5],
        ],
        [
          [x, -y - 14],
          [x - 4, y + 10],
        ],
        [
          [x + 12, y],
          [-x - 8, y + 5],
        ],
        [
          [-x + 2, y + 14],
          [-x - 3, -y - 9],
        ],
      ];
    S4.forEach(([a, b], i) =>
      txtInk(
        g,
        txtBez(
          a,
          [lerp(a[0], b[0], 0.3) + (i % 2 ? 6 : 0), lerp(a[1], b[1], 0.3) + (i % 2 ? 0 : 7)],
          [lerp(a[0], b[0], 0.7) - (i % 2 ? 5 : 0), lerp(a[1], b[1], 0.7) - (i % 2 ? 0 : 4)],
          b,
          20,
        ),
        clamp(c.k * 4 - i, 0, 1),
        c.s.width,
        c.s.line,
        [0.4, 0.3],
      ),
    );
  },
);
txtHandy("under1", "Underline", 520, 50, { line: "#39d98a", width: 16, draw: 0.4 }, (g, c) =>
  txtInk(
    g,
    txtBez([-c.w / 2, 8], [-c.w * 0.2, -14], [c.w * 0.2, -10], [c.w / 2, 2]),
    c.k,
    c.s.width,
    c.s.line,
    [0.3, 0.1],
  ),
);
txtHandy(
  "under2",
  "Underline, there and back",
  520,
  80,
  { line: "#ffb703", width: 13, draw: 0.55 },
  (g, c) =>
    txtInk(
      g,
      [
        ...txtBez([-c.w / 2, -12], [-c.w * 0.2, -28], [c.w * 0.2, -26], [c.w / 2, -18]),
        ...txtBez([c.w / 2, -18], [c.w * 0.2, -6], [-c.w * 0.1, 2], [-c.w * 0.32, 18]).slice(1),
      ],
      c.k,
      c.s.width,
      c.s.line,
      [0.4, 0.1],
    ),
);
txtHandy(
  "underWave",
  "Wavy underline",
  520,
  60,
  { line: "#ff5a3c", width: 12, draw: 0.6 },
  (g, c) =>
    txtInk(
      g,
      Array.from({ length: 110 }, (_, i) => [
        -c.w / 2 + (c.w * i) / 109,
        Math.sin((i / 109) * txtTau * 6.5) * c.h * 0.24,
      ]),
      c.k,
      c.s.width,
      c.s.line,
      [0.5, 0.3],
    ),
);
txtHandy(
  "strikeOut",
  "Cross it out",
  520,
  110,
  { line: "#ff3b30", width: 17, draw: 0.35 },
  (g, c) =>
    txtInk(
      g,
      txtBez(
        [-c.w / 2, c.h * 0.34],
        [-c.w * 0.15, c.h * 0.06],
        [c.w * 0.2, -c.h * 0.02],
        [c.w / 2, -c.h * 0.38],
      ),
      c.k,
      c.s.width,
      c.s.line,
      [0.45, 0.1],
    ),
);
txtHandy("scrawl", "Scribbled over", 460, 220, { line: "#ffffff", width: 26, draw: 0.8 }, (g, c) =>
  txtInk(
    g,
    Array.from({ length: 11 }, (_, i) => [
      (-0.5 + i / 10) * c.w * 0.92,
      (i % 2 ? 0.42 : -0.42) * c.h * (0.85 + 0.15 * txtRnd(i)),
    ]).flatMap((p, i, a) => (i ? txtSeg2(...a[i - 1], ...p, 8) : [p])),
    c.k,
    c.s.width,
    c.s.line,
    [0.5, 0.4],
  ),
);
txtHandy(
  "rays",
  "Look at this rays",
  300,
  190,
  { line: "#ffe14d", width: 15, draw: 0.35, count: 5 },
  (g, c) => {
    const n = Math.round(c.s.count);
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1.12 + (0.76 * i) / Math.max(1, n - 1)),
        r0 = 0.44,
        r1 = i % 2 ? 0.98 : 0.84,
        p = (r) => [Math.cos(a) * (c.w / 2) * r, c.h / 2 + Math.sin(a) * c.h * r];
      txtInk(
        g,
        txtSeg2(...p(r0), ...p(r1), 8),
        clamp(c.k * 1.6 - i * 0.12, 0, 1),
        c.s.width,
        c.s.line,
        [1, 0.35],
      );
    }
  },
  "line draw count",
);
txtHandy("brace", "Bracket", 110, 420, { line: "#f4f1e8", width: 12, draw: 0.6 }, (g, c) => {
  const x = c.w / 2,
    y = c.h / 2,
    P = [
      ...txtBez([x, -y + 8], [-x * 0.3, -y], [x * 0.2, -14], [-x + 8, 0], 26),
      ...txtBez([-x + 8, 0], [x * 0.2, 14], [-x * 0.3, y], [x, y - 8], 26).slice(1),
    ];
  txtInk(g, P, c.k, c.s.width, c.s.line, [0.4, 0.4]);
});
txtHandy(
  "freehand",
  "Drawn by you",
  400,
  400,
  { line: "#ffe14d", width: 14, draw: 0.8 },
  (g, c) => {
    for (const P of c.it?.pts?.length
      ? c.it.pts
      : [txtBez([-0.5, 0.1], [-0.3, -0.6], [0, 0.7], [0.5, -0.2])])
      txtInk(
        g,
        P.map(([x, y]) => [x * c.w, y * c.h]),
        c.k,
        c.s.width,
        c.s.line,
        [0.6, 0.5],
      );
  },
);

/* Ticks, crosses, signs of yes and no */
const txtTickP = (w, h) => [
  ...txtSeg2(-w * 0.42, h * 0.04, -w * 0.12, h * 0.34, 8),
  ...txtSeg2(-w * 0.12, h * 0.34, w * 0.44, -h * 0.36, 14).slice(1),
];
txtShape(
  "tick",
  "Tick|video",
  "Yes and no",
  260,
  220,
  { fillOn: false, lineOn: true, line: "#39d98a", width: 40, draw: 0.35 },
  (g, c) => {
    txtStroke(g, c);
    txtTrail(g, txtTickP(c.w, c.h), c.k);
  },
  "line draw",
);
txtShape(
  "tickRound",
  "Tick in a circle",
  "Yes and no",
  300,
  300,
  { fill: "#00a86b", line: "#ffffff", width: 30, draw: 0.5 },
  (g, c) => {
    const a = txtE.back(txtOn(c.k, 2), 2);
    txtFin(g, c, () => g.ellipse(0, 0, (c.w / 2) * a, (c.h / 2) * a, 0, 0, 7), { lineOn: false });
    txtStroke(g, c);
    txtTrail(g, txtTickP(c.w * 0.56, c.h * 0.52), clamp(c.k * 2 - 1, 0, 1));
  },
  "fill line draw",
);
txtShape(
  "tickInk",
  "Tick by hand",
  "Yes and no",
  300,
  240,
  { fillOn: false, lineOn: true, line: "#39d98a", width: 30, draw: 0.4 },
  (g, c) =>
    txtInk(
      g,
      [
        ...txtBez(
          [-c.w * 0.44, c.h * 0.02],
          [-c.w * 0.3, c.h * 0.16],
          [-c.w * 0.2, c.h * 0.3],
          [-c.w * 0.14, c.h * 0.42],
          12,
        ),
        ...txtBez(
          [-c.w * 0.14, c.h * 0.42],
          [c.w * 0.02, c.h * 0.02],
          [c.w * 0.22, -c.h * 0.26],
          [c.w * 0.48, -c.h * 0.46],
          24,
        ).slice(1),
      ],
      c.k,
      c.s.width,
      c.s.line,
      [0.5, 0.15],
    ),
  "line draw",
);
txtShape(
  "cross",
  "Cross",
  "Yes and no",
  230,
  230,
  { fillOn: false, lineOn: true, line: "#ff3b30", width: 40, draw: 0.35 },
  (g, c) => {
    const a = c.w * 0.4,
      b = c.h * 0.4;
    txtStroke(g, c);
    txtTrail(g, txtSeg2(-a, -b, a, b), clamp(c.k * 2, 0, 1));
    txtTrail(g, txtSeg2(a, -b, -a, b), clamp(c.k * 2 - 1, 0, 1));
  },
  "line draw",
);
txtShape(
  "crossRound",
  "Cross in a circle",
  "Yes and no",
  300,
  300,
  { fill: "#ff3b30", line: "#ffffff", width: 30, draw: 0.5 },
  (g, c) => {
    const q = txtE.back(txtOn(c.k, 2), 2),
      a = c.w * 0.18,
      b = c.h * 0.18;
    txtFin(g, c, () => g.ellipse(0, 0, (c.w / 2) * q, (c.h / 2) * q, 0, 0, 7), { lineOn: false });
    txtStroke(g, c);
    txtTrail(g, txtSeg2(-a, -b, a, b), clamp(c.k * 4 - 2, 0, 1));
    txtTrail(g, txtSeg2(a, -b, -a, b), clamp(c.k * 4 - 3, 0, 1));
  },
  "fill line draw",
);
txtShape(
  "crossInk",
  "Cross by hand",
  "Yes and no",
  250,
  250,
  { fillOn: false, lineOn: true, line: "#ff3b30", width: 28, draw: 0.45 },
  (g, c) => {
    const x = c.w * 0.44,
      y = c.h * 0.44;
    txtInk(
      g,
      txtBez([-x, -y + 10], [-x * 0.3, -y * 0.4], [x * 0.3, y * 0.2], [x, y]),
      clamp(c.k * 2, 0, 1),
      c.s.width,
      c.s.line,
      [0.6, 0.15],
    );
    txtInk(
      g,
      txtBez([x - 8, -y], [x * 0.2, -y * 0.3], [-x * 0.3, y * 0.3], [-x + 6, y - 6]),
      clamp(c.k * 2 - 1, 0, 1),
      c.s.width,
      c.s.line,
      [0.6, 0.15],
    );
  },
  "line draw",
);
txtShape(
  "ban",
  "Not this",
  "Yes and no",
  300,
  300,
  { fillOn: false, lineOn: true, line: "#ff3b30", width: 32, draw: 0.5 },
  (g, c) => {
    const r = c.w / 2 - c.s.width / 2,
      q = c.h / 2 - c.s.width / 2;
    txtStroke(g, c);
    txtTrail(g, txtArc(0, 0, r, q, -Math.PI * 0.75, Math.PI * 1.25), clamp(c.k * 1.5, 0, 1));
    txtTrail(g, txtSeg2(-r * 0.7, -q * 0.7, r * 0.7, q * 0.7), clamp(c.k * 3 - 2, 0, 1));
  },
  "line draw",
);
txtShape(
  "mark1",
  "Exclamation mark",
  "Yes and no",
  110,
  330,
  { fill: "#ffb703" },
  (g, c) => {
    txtFin(g, c, () => {
      g.moveTo(-c.w * 0.44, -c.h * 0.42);
      g.quadraticCurveTo(-c.w * 0.44, -c.h / 2, 0, -c.h / 2);
      g.quadraticCurveTo(c.w * 0.44, -c.h / 2, c.w * 0.44, -c.h * 0.42);
      g.lineTo(c.w * 0.24, c.h * 0.14);
      g.quadraticCurveTo(0, c.h * 0.24, -c.w * 0.24, c.h * 0.14);
      g.closePath();
      g.moveTo(c.w * 0.4, c.h * 0.37);
      g.arc(0, c.h * 0.37, c.w * 0.4, 0, 7);
    });
  },
  "fill line",
);
txtShape(
  "mark2",
  "Question mark",
  "Yes and no",
  220,
  340,
  { fillOn: false, lineOn: true, line: "#ffffff", width: 48, draw: 0.5 },
  (g, c) => {
    txtStroke(g, c);
    txtTrail(
      g,
      [
        ...txtArc(0, -c.h * 0.2, c.w * 0.36, c.h * 0.21, -Math.PI * 1.02, Math.PI * 0.32, 34),
        ...txtBez(
          [
            c.w * 0.36 * Math.cos(Math.PI * 0.32),
            -c.h * 0.2 + c.h * 0.21 * Math.sin(Math.PI * 0.32),
          ],
          [c.w * 0.05, c.h * 0.05],
          [0, c.h * 0.07],
          [0, c.h * 0.17],
          12,
        ).slice(1),
      ],
      clamp(c.k * 1.25, 0, 1),
    );
    g.fillStyle = c.s.line;
    g.beginPath();
    g.arc(0, c.h * 0.4, c.s.width * 0.62 * txtOn(c.k - 0.8, 5), 0, 7);
    g.fill();
  },
  "line draw",
);

/* Stars, bursts and sparkle */
txtShape("star", "Star", "Stars and sparkle", 340, 330, { fill: "#ffb703" }, (g, c) =>
  txtFin(g, c, () => txtRoundPoly(g, txtStarPts(5, 0.46, c.w, c.h), c.s.round * c.w * 0.12)),
);
txtShape(
  "star8",
  "Eight points",
  "Stars and sparkle",
  340,
  340,
  { fill: "#39d98a" },
  (g, c) => {
    g.rotate(c.t * 0.25);
    txtFin(g, c, () => txtRoundPoly(g, txtStarPts(8, 0.58, c.w, c.h), c.s.round * c.w * 0.1));
  },
  "fill line round pace",
);
txtShape(
  "burst",
  "Price burst",
  "Stars and sparkle",
  420,
  420,
  { fill: "#ff5a3c", label: "NEW", count: 18, pace: 0 },
  (g, c) => {
    g.save();
    g.rotate(c.t * 0.3);
    txtFin(g, c, () =>
      txtRoundPoly(
        g,
        txtStarPts(Math.max(5, Math.round(c.s.count)), 0.84, c.w, c.h),
        c.s.round * 30,
      ),
    );
    g.restore();
    g.rotate(-0.12);
    txtLabel(g, c.s.label, c.w * 0.62, c.h * 0.42, txtInkOn(c.s.fill));
  },
  "fill line round count label pace",
);
txtShape(
  "burstLong",
  "Comic bang",
  "Stars and sparkle",
  560,
  400,
  { fill: "#ffe14d", lineOn: true, line: "#0e1a13", width: 12, label: "WOW" },
  (g, c) => {
    txtFin(
      g,
      c,
      () => {
        const n = 13;
        for (let i = 0; i < n * 2; i++) {
          const a = (i * Math.PI) / n - 1.4,
            q = i % 2 ? 0.66 : 0.84 + 0.16 * txtRnd(i * 3 + 1);
          g.lineTo((Math.cos(a) * c.w * q) / 2, (Math.sin(a) * c.h * q) / 2);
        }
        g.closePath();
      },
      { join: "miter" },
    );
    g.rotate(-0.1);
    txtLabel(g, c.s.label, c.w * 0.46, c.h * 0.36, c.s.line, 0, 800, "impact");
  },
  "fill line label",
);
txtShape(
  "flower",
  "Scalloped badge",
  "Stars and sparkle",
  380,
  380,
  { fill: "#0b5c3c", label: "NEW\nIN", count: 12, pace: 0 },
  (g, c) => {
    g.save();
    g.rotate(c.t * 0.25);
    txtFin(g, c, () => {
      const n = Math.max(5, Math.round(c.s.count)),
        r = 0.44;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * txtTau,
          b = ((i + 1) / n) * txtTau,
          m = (a + b) / 2,
          e = 0.56;
        if (!i) g.moveTo(Math.cos(a) * c.w * r, Math.sin(a) * c.h * r);
        g.quadraticCurveTo(
          Math.cos(m) * c.w * e,
          Math.sin(m) * c.h * e,
          Math.cos(b) * c.w * r,
          Math.sin(b) * c.h * r,
        );
      }
      g.closePath();
    });
    g.restore();
    txtLabel(g, c.s.label, c.w * 0.5, c.h * 0.42, txtInkOn(c.s.fill));
  },
  "fill line count label pace",
);
const txtGlint = (g, x, y, r) => {
  g.moveTo(x, y - r);
  g.quadraticCurveTo(x + r * 0.1, y - r * 0.1, x + r * 0.72, y);
  g.quadraticCurveTo(x + r * 0.1, y + r * 0.1, x, y + r);
  g.quadraticCurveTo(x - r * 0.1, y + r * 0.1, x - r * 0.72, y);
  g.quadraticCurveTo(x - r * 0.1, y - r * 0.1, x, y - r);
};
txtShape(
  "glint",
  "Glint",
  "Stars and sparkle",
  220,
  300,
  { fill: "#ffffff" },
  (g, c) => {
    const q = 0.82 + 0.18 * Math.sin(c.t * 4);
    txtFin(g, c, () => txtGlint(g, 0, 0, (c.h / 2) * q));
  },
  "fill line pace",
);
txtShape(
  "sparkles",
  "Sparkles",
  "Stars and sparkle",
  360,
  320,
  { fill: "#ffe08a" },
  (g, c) => {
    for (const [x, y, r, o] of [
      [-0.14, 0.06, 0.46, 0],
      [0.3, -0.26, 0.26, 0.35],
      [0.3, 0.28, 0.19, 0.62],
      [-0.38, -0.34, 0.16, 0.8],
    ]) {
      const q = Math.max(0, Math.sin(((c.t * 0.75 + o) % 1) * Math.PI));
      txtFin(g, c, () => txtGlint(g, x * c.w, y * c.h, r * c.h * (0.25 + 0.75 * q)), {
        lineOn: false,
      });
    }
  },
  "fill pace",
);
txtShape(
  "confetti",
  "Confetti",
  "Stars and sparkle",
  900,
  1100,
  { fill: "#00a86b", fill2: "#ffb703", two: true, count: 46 },
  (g, c) => {
    const C = [c.s.fill, c.s.fill2, "#ffffff", "#ff5a3c"];
    for (let i = 0; i < c.s.count; i++) {
      const t = Math.max(0, c.t - txtRnd(i) * 0.25),
        a = -Math.PI / 2 + txtSign(i + 30) * 1.05,
        v = 0.7 + txtRnd(i + 60) * 0.75,
        dr = 1 - Math.exp(-2.6 * t),
        x = Math.cos(a) * v * dr * c.w * 0.5 + Math.sin(t * 5 + i) * 12,
        y = c.h * 0.2 + Math.sin(a) * v * dr * c.h * 0.5 + t * t * c.h * 0.14;
      if (t <= 0) continue;
      g.save();
      g.globalAlpha *= clamp(3.4 - t, 0, 1);
      g.translate(x, y);
      g.rotate(t * 5 * txtSign(i + 9) + i);
      g.scale(1, Math.cos(t * 9 + i * 2));
      g.fillStyle = C[i % 4];
      const z = 11 + txtRnd(i + 3) * 12;
      if (i % 3) g.fillRect(-z, -z * 0.45, z * 2, z * 0.9);
      else {
        g.beginPath();
        g.arc(0, 0, z * 0.7, 0, 7);
        g.fill();
      }
      g.restore();
    }
  },
  "fill2 count pace",
);
txtShape(
  "firework",
  "Firework",
  "Stars and sparkle",
  460,
  460,
  { fillOn: false, lineOn: true, line: "#ffe14d", width: 12, count: 12 },
  (g, c) => {
    const q = (c.t * 0.9) % 1,
      n = Math.round(c.s.count),
      a = txtE.cubic(q),
      b = txtE.cubic(clamp(q * 1.25 - 0.25, 0, 1));
    txtStroke(g, c);
    for (let i = 0; i < n; i++) {
      const r = (i / n) * txtTau,
        z = i % 2 ? 0.34 : 0.48;
      if (a - b < 0.02) continue;
      g.beginPath();
      g.moveTo(
        Math.cos(r) * c.w * (0.1 + (z - 0.1) * b),
        Math.sin(r) * c.h * (0.1 + (z - 0.1) * b),
      );
      g.lineTo(
        Math.cos(r) * c.w * (0.1 + (z - 0.1) * a),
        Math.sin(r) * c.h * (0.1 + (z - 0.1) * a),
      );
      g.stroke();
    }
  },
  "line count pace",
);
/* Tags and badges: the words in them are the person's own */
txtShape(
  "tag",
  "Price tag",
  "Tags and badges",
  440,
  220,
  { fill: "#f4f1e8", label: "00 EUR", shade: 0.3 },
  (g, c) => {
    const w = c.w,
      h = c.h;
    txtFin(
      g,
      c,
      () => {
        txtRoundPoly(
          g,
          [
            [-w / 2, 0],
            [-w / 2 + h * 0.42, -h / 2],
            [w / 2, -h / 2],
            [w / 2, h / 2],
            [-w / 2 + h * 0.42, h / 2],
          ],
          c.s.round * h * 0.3,
        );
        g.moveTo(-w / 2 + h * 0.44, 0);
        g.arc(-w / 2 + h * 0.36, 0, h * 0.08, 0, 7, true);
      },
      { rule: "evenodd" },
    );
    g.translate(h * 0.17, 0);
    txtLabel(g, c.s.label, w * 0.6, h * 0.5, txtInkOn(c.s.fill));
  },
  "fill line round label",
);
txtShape(
  "tagHang",
  "Hanging tag",
  "Tags and badges",
  260,
  460,
  { fill: "#f2e2cc", line: "#3a1f14", width: 6, label: "Your\nprice", shade: 0.3 },
  (g, c) => {
    const w = c.w,
      h = c.h,
      y = -h * 0.28;
    g.translate(0, -h / 2);
    g.rotate(Math.sin(c.t * 2.2) * 0.07);
    g.translate(0, h / 2);
    txtStroke(g, c);
    txtTrail(
      g,
      txtBez([w * 0.1, -h / 2], [w * 0.16, -h * 0.4], [w * 0.04, -h * 0.3], [0, y + h * 0.07], 14),
      1,
    );
    txtFin(
      g,
      c,
      () => {
        txtRoundPoly(
          g,
          [
            [-w * 0.24, y],
            [w * 0.24, y],
            [w / 2, y + h * 0.13],
            [w / 2, h / 2],
            [-w / 2, h / 2],
            [-w / 2, y + h * 0.13],
          ],
          c.s.round * w * 0.2,
        );
        g.moveTo(h * 0.032, y + h * 0.075);
        g.arc(0, y + h * 0.075, h * 0.032, 0, 7, true);
      },
      { rule: "evenodd" },
    );
    g.translate(0, h * 0.15);
    txtLabel(g, c.s.label, w * 0.74, h * 0.32, txtInkOn(c.s.fill));
  },
  "fill line round label pace",
);
txtShape(
  "percent",
  "Percent badge",
  "Tags and badges",
  360,
  360,
  { fill: "#ff3b30", label: "%" },
  (g, c) => {
    const q = 1 + 0.045 * Math.sin(c.t * 5);
    g.scale(q, q);
    txtFin(g, c, () => g.ellipse(0, 0, c.w / 2, c.h / 2, 0, 0, 7));
    g.strokeStyle = txtAlpha(txtInkOn(c.s.fill), 0.75);
    g.lineWidth = 5;
    g.setLineDash([2, 13]);
    g.lineCap = "round";
    g.beginPath();
    g.ellipse(0, 0, c.w * 0.43, c.h * 0.43, 0, 0, 7);
    g.stroke();
    g.setLineDash([]);
    g.rotate(-0.16);
    txtLabel(g, c.s.label, c.w * 0.62, c.h * 0.48, txtInkOn(c.s.fill));
  },
  "fill line label pace",
);
txtShape(
  "saleTag",
  "Sale flag",
  "Tags and badges",
  460,
  190,
  { fill: "#ff5a3c", label: "SALE" },
  (g, c) => {
    const w = c.w,
      h = c.h,
      x = -w / 2 + w * c.k;
    txtFin(g, c, () =>
      txtPoly(g, [
        [-w / 2, -h / 2],
        [x, -h / 2],
        [Math.max(-w / 2, x - h * 0.34), 0],
        [x, h / 2],
        [-w / 2, h / 2],
      ]),
    );
    if (c.k > 0.6) {
      g.globalAlpha *= txtOn(c.k - 0.6, 3);
      g.translate(-h * 0.14, 0);
      txtLabel(g, c.s.label, w * 0.66, h * 0.58, txtInkOn(c.s.fill));
    }
  },
  "fill line label draw",
);
txtShape(
  "ribbon",
  "Ribbon",
  "Tags and badges",
  620,
  170,
  { fill: "#00a86b", label: "Made by hand" },
  (g, c) => {
    const w = c.w * c.k,
      h = c.h,
      e = Math.min(h * 0.62, w * 0.2),
      b = txtMixC(c.s.fill, "#000000", 0.28),
      d = txtMixC(c.s.fill, "#000000", 0.5);
    for (const q of [-1, 1]) {
      g.fillStyle = b;
      g.beginPath();
      txtPoly(g, [
        [(q * w) / 2, -h * 0.28],
        [q * (w / 2 - e * 1.5), -h * 0.28],
        [q * (w / 2 - e * 1.5), h / 2],
        [(q * w) / 2, h / 2],
        [q * (w / 2 - e * 0.5), h * 0.11],
      ]);
      g.fill();
      g.fillStyle = d;
      g.beginPath();
      txtPoly(g, [
        [q * (w / 2 - e), h * 0.28],
        [q * (w / 2 - e * 1.5), h * 0.28],
        [q * (w / 2 - e * 1.5), h / 2],
      ]);
      g.fill();
    }
    txtFin(g, c, () => g.rect(-w / 2 + e, -h / 2, w - e * 2, h * 0.78));
    g.globalAlpha *= txtOn(c.k - 0.7, 4);
    g.translate(0, -h * 0.11);
    txtLabel(g, c.s.label, c.w * 0.56, h * 0.42, txtInkOn(c.s.fill), 0, 700);
  },
  "fill label draw",
);
txtShape(
  "seal",
  "Seal with ribbons",
  "Tags and badges",
  320,
  420,
  { fill: "#ffb703", fill2: "#d98a00", label: "YOUR\nPROMISE" },
  (g, c) => {
    const w = c.w,
      r = w / 2,
      y = -c.h / 2 + r;
    g.fillStyle = c.s.fill2;
    for (const q of [-1, 1]) {
      g.beginPath();
      txtPoly(g, [
        [q * r * 0.1, y + r * 0.4],
        [q * r * 0.72, y + r * 0.5],
        [q * r * 0.82, c.h / 2],
        [q * r * 0.46, c.h / 2 - r * 0.24],
        [q * r * 0.16, c.h / 2],
      ]);
      g.fill();
    }
    g.translate(0, y);
    txtFin(g, c, () => txtPoly(g, txtStarPts(20, 0.9, w, w)), { fill: c.s.fill });
    g.strokeStyle = txtInkOn(c.s.fill);
    g.globalAlpha *= 0.9;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(0, 0, r * 0.74, 0, 7);
    g.stroke();
    txtLabel(g, c.s.label, w * 0.58, w * 0.34, txtInkOn(c.s.fill));
  },
  "fill fill2 label",
);
txtShape(
  "corner",
  "Corner band",
  "Tags and badges",
  420,
  420,
  { fill: "#00a86b", label: "NEW" },
  (g, c) => {
    g.beginPath();
    g.rect(-c.w / 2, -c.h / 2, c.w, c.h);
    g.clip();
    g.translate(c.w * 0.18, -c.h * 0.18);
    g.rotate(Math.PI / 4);
    g.translate((1 - c.k) * -c.w, 0);
    txtFin(g, c, () => g.rect(-c.w * 0.75, -c.h * 0.11, c.w * 1.5, c.h * 0.22));
    txtLabel(g, c.s.label, c.w * 0.5, c.h * 0.15, txtInkOn(c.s.fill));
  },
  "fill line label draw",
);
txtShape(
  "stampRound",
  "Rubber stamp",
  "Tags and badges",
  400,
  400,
  { fillOn: false, lineOn: true, line: "#ff3b30", width: 14, label: "CHECKED" },
  (g, c) => {
    g.rotate(-0.24);
    txtStroke(g, c);
    for (const r of [0.47, 0.37]) {
      g.lineWidth = r > 0.4 ? c.s.width : c.s.width * 0.45;
      g.beginPath();
      g.ellipse(0, 0, c.w * r, c.h * r, 0, 0, 7);
      g.stroke();
    }
    const fs = c.h * 0.19;
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.fillRect(-c.w * 0.5, -fs * 0.66, c.w, fs * 1.32);
    g.restore();
    txtLabel(g, c.s.label, c.w * 0.9, fs * 1.1, c.s.line);
    g.fillStyle = c.s.line;
    for (const y of [-1, 1])
      for (const x of [-1, 0, 1]) {
        g.beginPath();
        txtPoly(
          g,
          txtStarPts(5, 0.42, 26, 26).map((p) => [
            p[0] + x * 44,
            p[1] + y * c.h * 0.235 + Math.abs(x) * -y * 10,
          ]),
        );
        g.fill();
      }
  },
  "line label",
);

/* Speech bubbles */
const txtTail = (g, c, x, y) => {
  g.moveTo(x, y - 3);
  g.lineTo(x + c.h * 0.22, y - 3);
  g.quadraticCurveTo(x + c.h * 0.03, y + c.h * 0.1, x - c.h * 0.06, y + c.h * 0.2);
  g.quadraticCurveTo(x + c.h * 0.03, y + c.h * 0.06, x, y - 3);
  g.closePath();
};
txtShape(
  "bubble",
  "Speech bubble",
  "Bubbles",
  520,
  320,
  { fill: "#ffffff", label: "", round: 0.5 },
  (g, c) => {
    const H = c.h * 0.84;
    txtFin(g, c, () => {
      const x0 = -c.w / 2,
        y0 = -c.h / 2,
        r = Math.min(c.s.round * H * 0.5, H / 2),
        a = x0 + Math.max(r, c.w * 0.14),
        y = y0 + H;
      g.moveTo(x0 + r, y0);
      g.arcTo(c.w / 2, y0, c.w / 2, y, r);
      g.arcTo(c.w / 2, y, x0, y, r);
      g.lineTo(a + c.h * 0.2, y);
      g.quadraticCurveTo(a + c.h * 0.05, y + c.h * 0.05, a - c.h * 0.05, y + c.h * 0.16);
      g.quadraticCurveTo(a + c.h * 0.03, y + c.h * 0.05, a, y);
      g.arcTo(x0, y, x0, y0, r);
      g.arcTo(x0, y0, c.w / 2, y0, r);
      g.closePath();
    });
    g.translate(0, -c.h * 0.08);
    txtLabel(g, c.s.label, c.w * 0.78, c.h * 0.4, txtInkOn(c.s.fill), 0, 700);
  },
  "fill line round label",
);
txtShape(
  "bubbleType",
  "Someone is writing",
  "Bubbles",
  300,
  190,
  { fill: "#f4f1e8", fill2: "#00a86b" },
  (g, c) => {
    const H = c.h * 0.84;
    txtFin(g, c, () => {
      g.roundRect(-c.w / 2, -c.h / 2, c.w, H, H / 2);
      txtTail(g, c, -c.w * 0.3, -c.h / 2 + H);
    });
    for (let i = 0; i < 3; i++) {
      const q = Math.max(0, Math.sin(c.t * 6 - i * 0.9));
      g.fillStyle = txtMixC(txtInkOn(c.s.fill), c.s.fill2, q);
      g.globalAlpha = Math.min(g.globalAlpha, 1);
      g.beginPath();
      g.arc((i - 1) * c.w * 0.2, -c.h * 0.08 - q * c.h * 0.1, c.h * 0.075, 0, 7);
      g.fill();
    }
  },
  "fill fill2 pace",
);
txtShape(
  "bubbleThink",
  "Thought cloud",
  "Bubbles",
  520,
  370,
  { fill: "#ffffff" },
  (g, c) => {
    const w = c.w,
      h = c.h;
    txtFin(
      g,
      c,
      () => {
        for (const [x, y, r] of [
          [-0.3, -0.1, 0.19],
          [-0.12, -0.26, 0.2],
          [0.12, -0.28, 0.19],
          [0.31, -0.13, 0.18],
          [0.24, 0.08, 0.2],
          [0, 0.12, 0.22],
          [-0.22, 0.09, 0.19],
          [0, -0.08, 0.26],
        ]) {
          g.moveTo(x * w + r * w, y * h);
          g.ellipse(x * w, y * h, r * w, r * h * 1.15, 0, 0, 7);
        }
      },
      { lineOn: false },
    );
    const b = Math.sin(c.t * 2) * 4;
    for (const [x, y, r] of [
      [-0.3, 0.36, 0.05],
      [-0.39, 0.46, 0.028],
    ])
      txtFin(g, c, () => g.arc(x * w, y * h + b, r * w, 0, 7), { lineOn: false });
  },
  "fill pace",
);
txtShape(
  "bubbleShout",
  "Shouting",
  "Bubbles",
  560,
  380,
  { fill: "#ffe14d", lineOn: true, line: "#0e1a13", width: 10, label: "Look!" },
  (g, c) => {
    txtFin(
      g,
      c,
      () => {
        const n = 17;
        for (let i = 0; i < n * 2; i++) {
          const a = (i * Math.PI) / n + 0.1,
            tail = i === 22,
            q = tail ? 1.28 : i % 2 ? 0.74 : 0.93 + 0.05 * txtSign(i);
          g.lineTo((Math.cos(a) * c.w * q) / 2, (Math.sin(a) * c.h * q) / 2.1 - c.h * 0.03);
        }
        g.closePath();
      },
      { join: "miter" },
    );
    txtLabel(g, c.s.label, c.w * 0.5, c.h * 0.34, c.s.line);
  },
  "fill line label",
);
txtShape(
  "bubbleChat",
  "Two messages",
  "Bubbles",
  620,
  330,
  { fill: "#00a86b", fill2: "#f4f1e8", draw: 0.9, label: "Is it in stock?\nYes, it is" },
  (g, c) => {
    const L = String(c.s.label).split("\n"),
      h = c.h * 0.42,
      f = (i, col, x, al) => {
        const q = txtE.back(clamp(c.k * 2 - i, 0, 1), 1.6),
          w = c.w * 0.72;
        if (q <= 0.01) return;
        g.save();
        g.translate(x, (i ? 1 : -1) * c.h * 0.27);
        g.translate((al * -w) / 2, h / 2);
        g.scale(q, q);
        g.translate((al * w) / 2, -h / 2);
        g.fillStyle = col;
        g.beginPath();
        g.roundRect(
          -w / 2,
          -h / 2,
          w,
          h,
          al > 0 ? [h * 0.4, h * 0.4, h * 0.4, h * 0.08] : [h * 0.4, h * 0.4, h * 0.08, h * 0.4],
        );
        g.fill();
        txtLabel(g, L[i] || "", w * 0.8, h * 0.42, txtInkOn(col), 0, 600);
        g.restore();
      };
    f(0, c.s.fill2, -c.w * 0.14, 1);
    f(1, c.s.fill, c.w * 0.14, -1);
  },
  "fill fill2 label draw",
);

/* Progress and time: they fill over the length of the item */
const txtRun = (c) => clamp(c.l / Math.max(0.1, c.d - 0.1), 0, 1);
txtShape(
  "progress",
  "Progress bar",
  "Progress and time",
  760,
  44,
  { fill: "#39d98a", fill2: "#26392e", round: 1 },
  (g, c) => {
    const r = c.s.round * c.h * 0.5;
    g.fillStyle = c.s.fill2;
    g.beginPath();
    g.roundRect(-c.w / 2, -c.h / 2, c.w, c.h, r);
    g.fill();
    const w = c.w * txtRun(c) * c.v;
    if (w > 1) {
      g.save();
      g.clip();
      g.fillStyle = c.s.fill;
      g.beginPath();
      g.roundRect(-c.w / 2, -c.h / 2, w, c.h, r);
      g.fill();
      g.restore();
    }
  },
  "fill fill2 round value",
);
txtShape(
  "progressRing",
  "Progress ring",
  "Progress and time",
  320,
  320,
  { line: "#39d98a", fill2: "#26392e", width: 34, fill: "#ffffff" },
  (g, c) => {
    const r = c.w / 2 - c.s.width / 2,
      q = txtRun(c) * c.v;
    g.lineWidth = c.s.width;
    g.lineCap = "round";
    g.strokeStyle = c.s.fill2;
    g.beginPath();
    g.arc(0, 0, r, 0, 7);
    g.stroke();
    g.strokeStyle = c.s.line;
    g.beginPath();
    g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, q) * txtTau);
    g.stroke();
    txtLabel(g, Math.round(q * 100) + "%", r * 1.15, r * 0.62, c.s.fill);
  },
  "line fill fill2 value",
);
txtShape(
  "countdown",
  "Countdown ring",
  "Progress and time",
  340,
  340,
  { line: "#ffb703", fill2: "#26392e", width: 24, fill: "#ffffff" },
  (g, c) => {
    const r = c.w / 2 - c.s.width / 2,
      left = Math.max(0, c.d - c.l),
      f = left % 1;
    g.lineWidth = c.s.width;
    g.lineCap = "round";
    g.strokeStyle = c.s.fill2;
    g.beginPath();
    g.arc(0, 0, r, 0, 7);
    g.stroke();
    g.strokeStyle = c.s.line;
    g.beginPath();
    g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, left / c.d) * txtTau);
    g.stroke();
    const z = 1 + 0.18 * Math.max(0, f - 0.78) * 4.5;
    g.scale(z, z);
    txtLabel(g, String(Math.ceil(left - 1e-3)), r * 1.1, r * 1.05, c.s.fill);
  },
  "line fill fill2",
);
txtShape(
  "stopwatch",
  "Stopwatch",
  "Progress and time",
  320,
  380,
  { fill: "#f4f1e8", line: "#0e1a13", lineOn: true, width: 18, fill2: "#ff5a3c" },
  (g, c) => {
    const r = c.w * 0.45,
      y = c.h / 2 - r - 10,
      q = txtRun(c);
    g.fillStyle = c.s.line;
    g.fillRect(-c.w * 0.07, -c.h / 2 + 6, c.w * 0.14, c.h * 0.13);
    g.beginPath();
    g.roundRect(-c.w * 0.13, -c.h / 2, c.w * 0.26, c.h * 0.065, 8);
    g.fill();
    g.save();
    g.translate(0, y);
    g.rotate(0.72);
    g.fillRect(-c.w * 0.05, -r - c.h * 0.07, c.w * 0.1, c.h * 0.09);
    g.restore();
    g.translate(0, y);
    txtFin(g, c, () => g.arc(0, 0, r, 0, 7));
    g.fillStyle = c.s.fill2;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, r * 0.74, -Math.PI / 2, -Math.PI / 2 + q * txtTau);
    g.closePath();
    g.fill();
    g.strokeStyle = c.s.line;
    g.lineWidth = 7;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * txtTau;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8);
      g.lineTo(Math.cos(a) * r * 0.87, Math.sin(a) * r * 0.87);
      g.stroke();
    }
    g.lineWidth = 11;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.sin(q * txtTau) * r * 0.7, -Math.cos(q * txtTau) * r * 0.7);
    g.stroke();
    g.fillStyle = c.s.line;
    g.beginPath();
    g.arc(0, 0, 14, 0, 7);
    g.fill();
  },
  "fill line fill2",
);
txtShape(
  "hourglass",
  "Hourglass",
  "Progress and time",
  230,
  350,
  { fill: "#ffb703", line: "#f4f1e8", lineOn: true, width: 15 },
  (g, c) => {
    const w = c.w * 0.38,
      h = c.h * 0.42,
      q = txtRun(c),
      glass = () => {
        g.moveTo(-w, -h);
        g.lineTo(w, -h);
        g.bezierCurveTo(w, -h * 0.35, w * 0.12, -h * 0.25, w * 0.12, 0);
        g.bezierCurveTo(w * 0.12, h * 0.25, w, h * 0.35, w, h);
        g.lineTo(-w, h);
        g.bezierCurveTo(-w, h * 0.35, -w * 0.12, h * 0.25, -w * 0.12, 0);
        g.bezierCurveTo(-w * 0.12, -h * 0.25, -w, -h * 0.35, -w, -h);
        g.closePath();
      };
    g.save();
    g.beginPath();
    glass();
    g.clip();
    g.fillStyle = c.s.fill;
    g.fillRect(-w, -h * 0.82 * (1 - q), w * 2, h * 0.82 * (1 - q));
    g.beginPath();
    g.moveTo(-w * 1.3, h + 2);
    g.quadraticCurveTo(0, h - h * 1.25 * q, w * 1.3, h + 2);
    g.fill();
    if (q < 1) g.fillRect(-w * 0.05, 0, w * 0.1, h);
    g.restore();
    txtStroke(g, c);
    g.beginPath();
    glass();
    g.stroke();
    for (const y of [-1, 1]) {
      g.beginPath();
      g.moveTo(-w * 1.15, y * (h + c.s.width * 0.3));
      g.lineTo(w * 1.15, y * (h + c.s.width * 0.3));
      g.lineWidth = c.s.width * 1.5;
      g.stroke();
    }
  },
  "fill line",
);
txtShape(
  "storyBars",
  "Story bars",
  "Progress and time",
  960,
  12,
  { fill: "#ffffff", fill2: "#ffffff", count: 4, round: 1 },
  (g, c) => {
    const n = Math.round(c.s.count),
      gap = 12,
      w = (c.w - gap * (n - 1)) / n,
      q = txtRun(c) * n;
    for (let i = 0; i < n; i++) {
      const x = -c.w / 2 + i * (w + gap),
        r = (c.s.round * c.h) / 2;
      g.save();
      g.globalAlpha *= 0.35;
      g.fillStyle = c.s.fill2;
      g.beginPath();
      g.roundRect(x, -c.h / 2, w, c.h, r);
      g.fill();
      g.restore();
      const f = clamp(q - i, 0, 1);
      if (f > 0.01) {
        g.fillStyle = c.s.fill;
        g.beginPath();
        g.roundRect(x, -c.h / 2, w * f, c.h, r);
        g.fill();
      }
    }
  },
  "fill fill2 round count",
);
txtShape(
  "steps",
  "Step dots",
  "Progress and time",
  620,
  90,
  { fill: "#00a86b", fill2: "#f4f1e8", width: 10, count: 4 },
  (g, c) => {
    const n = Math.max(2, Math.round(c.s.count)),
      r = c.h / 2,
      q = txtRun(c) * c.v * (n - 1),
      x = (i) => -c.w / 2 + r + ((c.w - r * 2) * i) / (n - 1);
    g.lineWidth = c.s.width;
    g.lineCap = "butt";
    g.strokeStyle = c.s.fill2;
    g.beginPath();
    g.moveTo(x(0), 0);
    g.lineTo(x(n - 1), 0);
    g.stroke();
    g.strokeStyle = c.s.fill;
    g.beginPath();
    g.moveTo(x(0), 0);
    g.lineTo(x(q), 0);
    g.stroke();
    for (let i = 0; i < n; i++) {
      const on = q >= i - 0.02,
        z = on ? 1 + 0.2 * Math.exp(-6 * (q - i + 0.02) * 2) : 0.86;
      g.fillStyle = on ? c.s.fill : c.s.fill2;
      g.beginPath();
      g.arc(x(i), 0, r * z * 0.84, 0, 7);
      g.fill();
      g.save();
      g.translate(x(i), 0);
      txtLabel(g, String(i + 1), r, r * 0.86, txtInkOn(on ? c.s.fill : c.s.fill2));
      g.restore();
    }
  },
  "fill fill2 count value",
);
txtShape(
  "loadRing",
  "Loading ring",
  "Progress and time",
  220,
  220,
  { fillOn: false, lineOn: true, line: "#ffffff", width: 24 },
  (g, c) => {
    const r = c.w / 2 - c.s.width / 2,
      a = c.t * 5,
      e = 0.9 + 1.9 * (0.5 + 0.5 * Math.sin(c.t * 2.6));
    g.strokeStyle = txtAlpha(c.s.line, 0.2);
    g.lineWidth = c.s.width;
    g.beginPath();
    g.arc(0, 0, r, 0, 7);
    g.stroke();
    txtStroke(g, c);
    g.beginPath();
    g.arc(0, 0, r, a, a + e);
    g.stroke();
  },
  "line pace",
);
txtShape(
  "loadDots",
  "Loading dots",
  "Progress and time",
  300,
  90,
  { fill: "#ffffff", count: 3 },
  (g, c) => {
    const n = Math.round(c.s.count),
      q = c.w / n;
    for (let i = 0; i < n; i++) {
      const u = (((c.t * 1.1 - i * 0.16) % 1) + 1) % 1,
        y = u < 0.5 ? Math.sin(u * txtTau) : 0;
      txtFin(g, c, () =>
        g.arc(
          -c.w / 2 + q * (i + 0.5),
          -y * c.h * 0.24 + c.h * 0.1,
          Math.min(q * 0.3, c.h * 0.26),
          0,
          7,
        ),
      );
    }
  },
  "fill count pace",
);
txtShape(
  "rating",
  "Star rating",
  "Progress and time",
  640,
  120,
  { fill: "#ffb703", fill2: "#3b4a41", stars: 5, draw: 0.7 },
  (g, c) => {
    const q = c.w / 5,
      z = Math.min(q * 0.94, c.h),
      n = c.s.stars * 1;
    for (let i = 0; i < 5; i++) {
      const x = -c.w / 2 + q * (i + 0.5),
        P = txtStarPts(5, 0.45, z, z).map((p) => [p[0] + x, p[1]]),
        f = clamp(n - i, 0, 1),
        a = clamp(c.k * 2.2 - i * 0.26, 0, 1),
        e = txtE.back(a, 3);
      g.fillStyle = c.s.fill2;
      g.beginPath();
      txtRoundPoly(g, P, z * 0.03);
      g.fill();
      if (f > 0 && a > 0) {
        g.save();
        g.beginPath();
        g.rect(x - z, -z, z + z * (f - 0.5), z * 2);
        g.clip();
        g.translate(x, 0);
        g.scale(e, e);
        g.translate(-x, 0);
        g.fillStyle = c.s.fill;
        g.beginPath();
        txtRoundPoly(g, P, z * 0.03);
        g.fill();
        g.restore();
      }
    }
  },
  "fill fill2 stars draw",
);
txtShape(
  "bars",
  "Growing bars",
  "Progress and time",
  460,
  340,
  { fill: "#39d98a", fill2: "#26392e", count: 5, round: 0.2, draw: 1 },
  (g, c) => {
    const n = Math.round(c.s.count),
      q = c.w / n,
      w = q * 0.66;
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) : 1,
        h = c.h * (0.24 + 0.76 * u ** 1.2) * txtE.back(clamp(c.k * 1.7 - u * 0.7, 0, 1), 1.3);
      g.fillStyle = i === n - 1 ? c.s.fill : txtMixC(c.s.fill2, c.s.fill, 0.24 + u * 0.3);
      g.beginPath();
      g.roundRect(-c.w / 2 + q * i + (q - w) / 2, c.h / 2 - h, w, Math.max(0, h), [
        c.s.round * w * 0.5,
        c.s.round * w * 0.5,
        0,
        0,
      ]);
      g.fill();
    }
  },
  "fill fill2 round count draw",
);

/* Pointing at the picture */
const txtSvg = (id, name, cat, d, w, h, style, more) => {
  let P = null;
  txtShape(
    id,
    name,
    cat,
    w,
    h,
    style,
    (g, c) => {
      P ??= new Path2D(d);
      more?.before?.(g, c);
      const q = new Path2D();
      q.addPath(P, new DOMMatrix([c.w / 100, 0, 0, c.h / 100, -c.w / 2, -c.h / 2]));
      txtFin(g, c, q, { rule: "evenodd" });
      more?.after?.(g, c);
    },
    more?.has || "fill line",
  );
};
const txtRings = (g, c, x, y, r, col, n = 2) => {
  for (let i = 0; i < n; i++) {
    const q = (c.t * 0.75 + i / n) % 1;
    g.save();
    g.globalAlpha *= (1 - q) * 0.8;
    g.strokeStyle = col;
    g.lineWidth = Math.max(3, r * 0.1) * (1 - q * 0.5);
    g.beginPath();
    g.arc(x, y, r * (0.25 + q), 0, 7);
    g.stroke();
    g.restore();
  }
};
txtSvg(
  "pin",
  "Map pin",
  "Pointers",
  "M50 3C29 3 14 18 14 38c0 25 36 59 36 59s36-34 36-59C86 18 71 3 50 3zM50 25a13 13 0 1 1 0 26 13 13 0 0 1 0-26z",
  260,
  340,
  { fill: "#ff5a3c", draw: 0.5 },
  {
    has: "fill line draw",
    before: (g, c) => {
      const q = clamp(c.k * 1.6 - 0.5, 0, 1);
      g.save();
      g.globalAlpha *= 0.3 * q;
      g.fillStyle = "#000";
      g.beginPath();
      g.ellipse(0, c.h * 0.48, c.w * 0.2 * q, c.h * 0.035 * q, 0, 0, 7);
      g.fill();
      g.restore();
      g.translate(0, -(1 - txtE.bounce(c.k)) * c.h * 0.7);
      g.globalAlpha *= txtOn(c.k, 6);
    },
  },
);
txtSvg(
  "cursor",
  "Cursor click",
  "Pointers",
  "M18 4L84 58 54 61 71 92 57 99 41 67 18 86z",
  210,
  230,
  { fill: "#ffffff", lineOn: true, line: "#0e1a13", width: 10 },
  {
    has: "fill line pace",
    before: (g, c) => {
      const q = (c.t * 0.8) % 1,
        p = q < 0.14 ? Math.sin((q / 0.14) * Math.PI) : 0,
        r = clamp((q - 0.06) / 0.5, 0, 1),
        x = -c.w * 0.32,
        y = -c.h * 0.46;
      if (r > 0 && r < 1) {
        g.save();
        g.globalAlpha *= 1 - r;
        g.strokeStyle = c.s.fill;
        g.lineWidth = 9;
        g.beginPath();
        g.arc(x, y, r * c.w * 0.46, 0, 7);
        g.stroke();
        g.restore();
      }
      g.translate(x, y);
      g.scale(1 - p * 0.14, 1 - p * 0.14);
      g.translate(-x, -y);
    },
  },
);
txtSvg(
  "hand",
  "Tapping finger",
  "Pointers",
  "M37 6c5 0 8 4 8 8v28h3c1-5 5-7 9-6 3 1 5 3 6 6 2-2 5-3 8-2 4 1 6 3 6 7 5-1 10 2 10 9v13c0 17-10 27-25 27h-6c-9 0-15-4-20-12L17 58c-3-4-1-9 3-11 3-2 7-1 9 2V14c0-4 3-8 8-8z",
  270,
  300,
  { fill: "#ffffff", lineOn: true, line: "#0e1a13", width: 9 },
  {
    has: "fill line pace",
    before: (g, c) => {
      const q = (c.t * 0.85) % 1,
        x = -c.w * 0.13,
        y = -c.h * 0.42;
      if (q > 0.12) {
        const r = clamp((q - 0.12) / 0.55, 0, 1);
        g.save();
        g.globalAlpha *= 1 - r;
        g.strokeStyle = "#39d98a";
        g.lineWidth = 10;
        g.beginPath();
        g.arc(x, y, c.w * (0.08 + r * 0.34), 0, 7);
        g.stroke();
        g.restore();
      }
      const p = q < 0.24 ? Math.sin((q / 0.24) * Math.PI) : 0;
      g.translate((1 - p) * c.w * 0.05, (1 - p) * c.h * 0.07);
    },
  },
);
txtShape(
  "ripple",
  "Tap ripple",
  "Pointers",
  300,
  300,
  { fill: "#39d98a" },
  (g, c) => {
    txtRings(g, c, 0, 0, c.w * 0.38, c.s.fill, 3);
    txtFin(g, c, () => g.arc(0, 0, c.w * 0.1, 0, 7), { lineOn: false });
  },
  "fill pace",
);
txtShape(
  "hotspot",
  "Spot with a plus",
  "Pointers",
  180,
  180,
  { fill: "#ffffff", line: "#0e1a13", width: 9, count: 1 },
  (g, c) => {
    txtRings(g, c, 0, 0, c.w * 0.4, c.s.fill, 1);
    txtFin(g, c, () => g.arc(0, 0, c.w * 0.26, 0, 7), { lineOn: false });
    txtStroke(g, c);
    g.beginPath();
    const q = c.w * 0.11;
    g.moveTo(-q, 0);
    g.lineTo(q, 0);
    g.moveTo(0, -q);
    g.lineTo(0, q);
    g.stroke();
  },
  "fill line pace",
);
txtShape(
  "target",
  "Target",
  "Pointers",
  340,
  340,
  { fillOn: false, lineOn: true, line: "#39d98a", width: 9, draw: 0.5 },
  (g, c) => {
    g.rotate((1 - txtE.quint(c.k)) * 1.6);
    const z = 1 + (1 - txtE.quint(c.k)) * 0.5,
      r = c.w * 0.34 * z;
    txtStroke(g, c);
    g.beginPath();
    g.arc(0, 0, r, 0, 7);
    g.stroke();
    for (let i = 0; i < 4; i++) {
      g.save();
      g.rotate((i * Math.PI) / 2);
      g.beginPath();
      g.moveTo(r - c.w * 0.07, 0);
      g.lineTo(r + c.w * 0.12, 0);
      g.stroke();
      g.restore();
    }
    g.fillStyle = c.s.line;
    g.beginPath();
    g.arc(0, 0, c.s.width, 0, 7);
    g.fill();
  },
  "line draw",
);
txtShape(
  "lens",
  "Magnifier",
  "Pointers",
  320,
  340,
  { fill: "#ffffff", line: "#f4f1e8", width: 26, draw: 0.5 },
  (g, c) => {
    const a = c.t * 1.4;
    g.translate(Math.cos(a) * 7, Math.sin(a) * 7);
    const r = c.w * 0.33,
      x = -c.w * 0.1,
      y = -c.h * 0.12;
    g.save();
    g.globalAlpha *= 0.14;
    g.fillStyle = c.s.fill;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    g.restore();
    txtStroke(g, c);
    txtTrail(g, txtArc(x, y, r, r, 0.78, 0.78 + txtTau), clamp(c.k * 1.5, 0, 1));
    g.lineWidth = c.s.width * 1.5;
    txtTrail(
      g,
      txtSeg2(x + r * 0.82, y + r * 0.82, c.w * 0.4, c.h * 0.4, 6),
      clamp(c.k * 3 - 2, 0, 1),
    );
    g.lineWidth = c.s.width * 0.4;
    g.beginPath();
    g.arc(x, y, r * 0.7, -2.7, -1.9);
    g.stroke();
  },
  "line fill draw pace",
);

/* Lines and frames */
const txtLn = (id, name, w, h, style, f, has = "line draw") =>
  txtShape(
    id,
    name,
    "Lines and frames",
    w,
    h,
    { fillOn: false, lineOn: true, line: "#ffffff", width: 8, draw: 0.5, ...style },
    f,
    has,
  );
txtLn("line", "Line", 560, 12, {}, (g, c) => {
  txtStroke(g, c);
  g.beginPath();
  g.moveTo((-c.w / 2) * c.k, 0);
  g.lineTo((c.w / 2) * c.k, 0);
  g.stroke();
});
txtLn(
  "lineDash",
  "Dashed line",
  620,
  12,
  { dash: 2.4, width: 10, line: "#f4f1e8" },
  (g, c) => {
    txtStroke(g, c);
    g.lineDashOffset = -c.t * 30;
    txtTrail(
      g,
      [
        [-c.w / 2, 0],
        [c.w / 2, 0],
      ],
      c.k,
    );
    g.lineDashOffset = 0;
  },
  "line draw pace",
);
txtLn("splitV", "Split down the middle", 20, 1920, { width: 10 }, (g, c) => {
  txtStroke(g, c, { cap: "butt" });
  g.beginPath();
  g.moveTo(0, (-c.h / 2) * c.k);
  g.lineTo(0, (c.h / 2) * c.k);
  g.stroke();
});
txtLn("splitH", "Split across", 1080, 20, { width: 10 }, (g, c) => {
  txtStroke(g, c, { cap: "butt" });
  g.beginPath();
  g.moveTo((-c.w / 2) * c.k, 0);
  g.lineTo((c.w / 2) * c.k, 0);
  g.stroke();
});
txtLn(
  "slider",
  "Before and after handle",
  120,
  1920,
  { width: 8, fill: "#ffffff", line: "#ffffff" },
  (g, c) => {
    txtStroke(g, c, { cap: "butt" });
    g.beginPath();
    g.moveTo(0, (-c.h / 2) * c.k);
    g.lineTo(0, (c.h / 2) * c.k);
    g.stroke();
    const r = c.w * 0.46 * txtE.back(txtOn(c.k - 0.5, 2), 2);
    if (r > 1) {
      g.fillStyle = c.s.fill;
      g.beginPath();
      g.arc(0, 0, r, 0, 7);
      g.fill();
      g.strokeStyle = txtInkOn(c.s.fill);
      g.lineWidth = 8;
      g.setLineDash([]);
      for (const q of [-1, 1]) {
        g.beginPath();
        g.moveTo(q * r * 0.26, -r * 0.3);
        g.lineTo(q * r * 0.56, 0);
        g.lineTo(q * r * 0.26, r * 0.3);
        g.stroke();
      }
    }
  },
  "line fill draw",
);
txtLn(
  "frame",
  "Frame",
  900,
  1600,
  { width: 12, draw: 0.9, round: 0 },
  (g, c) => {
    const x = c.w / 2,
      y = c.h / 2,
      r = c.s.round * Math.min(x, y);
    txtStroke(g, c, { join: "miter", cap: "butt" });
    if (c.k >= 1) {
      g.beginPath();
      g.roundRect(-x, -y, c.w, c.h, r);
      g.stroke();
    } else
      txtTrail(
        g,
        [
          [-x + r, -y],
          ...txtSeg2(-x + r, -y, x - r, -y, 2),
          ...txtArc(x - r, -y + r, r, r, -Math.PI / 2, 0, 10),
          ...txtArc(x - r, y - r, r, r, 0, Math.PI / 2, 10),
          ...txtArc(-x + r, y - r, r, r, Math.PI / 2, Math.PI, 10),
          ...txtArc(-x + r, -y + r, r, r, Math.PI, Math.PI * 1.5, 10),
        ],
        c.k,
      );
  },
  "line round draw",
);
txtLn("corners", "Frame corners", 520, 520, { width: 14, line: "#39d98a", draw: 0.4 }, (g, c) => {
  const z = 1 + (1 - txtE.quint(c.k)) * 0.35,
    x = (c.w / 2) * z,
    y = (c.h / 2) * z,
    e = Math.min(c.w, c.h) * 0.2;
  g.globalAlpha *= txtOn(c.k, 3);
  txtStroke(g, c);
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    g.beginPath();
    g.moveTo(a * x, b * (y - e));
    g.lineTo(a * x, b * y);
    g.lineTo(a * (x - e), b * y);
    g.stroke();
  }
});
txtLn(
  "scan",
  "Scan line",
  620,
  620,
  { width: 6, line: "#39d98a", draw: 0 },
  (g, c) => {
    const q = 0.5 - 0.5 * Math.cos(c.t * 2.2),
      y = -c.h / 2 + c.h * q,
      up = Math.sin(c.t * 2.2) < 0 ? 1 : -1,
      b = c.h * 0.16;
    const G = g.createLinearGradient(0, y, 0, y + up * b);
    G.addColorStop(0, txtAlpha(c.s.line, 0.4));
    G.addColorStop(1, txtAlpha(c.s.line, 0));
    g.fillStyle = G;
    g.save();
    g.beginPath();
    g.rect(-c.w / 2, -c.h / 2, c.w, c.h);
    g.clip();
    g.fillRect(-c.w / 2, Math.min(y, y + up * b), c.w, b);
    g.restore();
    txtStroke(g, c);
    g.beginPath();
    g.moveTo(-c.w / 2, y);
    g.lineTo(c.w / 2, y);
    g.stroke();
  },
  "line pace",
);
txtLn(
  "recFrame",
  "Camera screen",
  940,
  1680,
  { width: 6, line: "#ffffff", fill: "#ff3b30", draw: 0 },
  (g, c) => {
    const x = c.w / 2,
      y = c.h / 2,
      e = 90;
    txtStroke(g, c, { cap: "butt", join: "miter" });
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      g.beginPath();
      g.moveTo(a * x, b * (y - e));
      g.lineTo(a * x, b * y);
      g.lineTo(a * (x - e), b * y);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(-26, 0);
    g.lineTo(26, 0);
    g.moveTo(0, -26);
    g.lineTo(0, 26);
    g.stroke();
    g.font = txtFont("archivo", 600, false, 38);
    g.textBaseline = "alphabetic";
    g.fillStyle = c.s.line;
    g.textAlign = "right";
    g.fillText(tc(c.l), x - 46, -y + 84);
    g.textAlign = "left";
    g.fillText(T("REC"), -x + 92, -y + 84);
    if (c.l % 1 < 0.6) {
      g.fillStyle = c.s.fill;
      g.beginPath();
      g.arc(-x + 62, -y + 70, 15, 0, 7);
      g.fill();
    }
  },
  "line fill",
);
txtLn(
  "measure",
  "Measuring line",
  560,
  90,
  { width: 7, line: "#ffe14d", label: "00 cm", fillOn: true, fill: "#0e1a13" },
  (g, c) => {
    const e = (c.w / 2) * c.k;
    txtStroke(g, c, { cap: "butt" });
    g.beginPath();
    g.moveTo(-e, 0);
    g.lineTo(e, 0);
    for (const q of [-e, e]) {
      g.moveTo(q, -c.h * 0.36);
      g.lineTo(q, c.h * 0.36);
    }
    g.stroke();
    if (c.k > 0.5 && c.s.label) {
      const w = c.h * 0.6 * txtWide(txtFont("archivo", 700, false, 200), c.s.label) + 30;
      g.globalAlpha *= txtOn(c.k - 0.5, 3);
      g.fillStyle = c.s.fill;
      g.beginPath();
      g.roundRect(-w / 2, -c.h * 0.42, w, c.h * 0.84, 10);
      g.fill();
      txtLabel(g, c.s.label, w - 24, c.h * 0.56, c.s.line, 0, 700);
    }
  },
  "line fill label draw",
);
txtLn(
  "waves",
  "Sound wave",
  560,
  170,
  { width: 16, line: "#39d98a", draw: 0, count: 17 },
  (g, c) => {
    const n = Math.round(c.s.count),
      q = c.w / n;
    txtStroke(g, c);
    for (let i = 0; i < n; i++) {
      const e = Math.sin(((i + 0.5) / n) * Math.PI),
        h =
          (c.h / 2 - c.s.width / 2) *
          e *
          (0.25 + 0.75 * Math.abs(Math.sin(c.t * (4 + txtRnd(i) * 4) + i * 1.7))),
        x = -c.w / 2 + q * (i + 0.5);
      g.beginPath();
      g.moveTo(x, -h);
      g.lineTo(x, h + 0.1);
      g.stroke();
    }
  },
  "line count pace",
);

/* Everyday signs, none of them any app's own */
const txtBeat = {
  has: "fill line pace",
  before: (g, c) => {
    const q = (c.t * 0.95) % 1,
      z =
        1 +
        0.13 * Math.exp(-((q - 0.1) ** 2) / 0.0024) +
        0.08 * Math.exp(-((q - 0.3) ** 2) / 0.003);
    g.scale(z, z);
  },
};
txtSvg(
  "heart",
  "Heart",
  "Signs",
  "M50 92C18 69 4 52 4 33 4 18 15 7 29 7c9 0 17 5 21 13C54 12 62 7 71 7c14 0 25 11 25 26 0 19-14 36-46 59z",
  320,
  300,
  { fill: "#ff3b5c" },
  txtBeat,
);
txtSvg(
  "thumb",
  "Thumbs up",
  "Signs",
  "M7 45h15a4 4 0 0 1 4 4v39a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V49a4 4 0 0 1 4-4zM32 49c10-7 16-18 17-33 0-6 4-9 9-9 7 0 11 6 11 14 0 6-1 12-3 17h20c6 0 11 5 10 11-1 3-2 5-4 6 2 2 3 5 2 8-1 4-3 5-5 6 1 2 2 5 1 8-1 3-3 5-6 6 1 2 1 4 0 6-1 3-4 5-9 5H52c-8 0-14-2-20-5z",
  320,
  320,
  { fill: "#ffb703" },
  {
    has: "fill line pace",
    before: (g, c) => {
      g.translate(-c.w * 0.3, c.h * 0.4);
      g.rotate(-Math.max(0, Math.sin(c.t * 3.2)) * 0.2);
      g.translate(c.w * 0.3, -c.h * 0.4);
    },
  },
);
txtSvg(
  "comment",
  "Comment",
  "Signs",
  "M50 9C24 9 4 25 4 46c0 13 7 23 18 30l-6 18 23-11c4 1 7 1 11 1 26 0 46-17 46-38S76 9 50 9z",
  320,
  310,
  { fill: "#ffffff", fill2: "#0e1a13" },
  {
    has: "fill line fill2",
    after: (g, c) => {
      g.fillStyle = c.s.fill2;
      for (const x of [-1, 0, 1]) {
        g.beginPath();
        g.arc(x * c.w * 0.17, -c.h * 0.04, c.w * 0.05, 0, 7);
        g.fill();
      }
    },
  },
);
txtSvg(
  "share",
  "Share",
  "Signs",
  "M55 10a3 3 0 0 1 5-2l36 36a5 5 0 0 1 0 7L60 87a3 3 0 0 1-5-2V66C33 65 17 71 5 88 6 57 23 34 55 31z",
  320,
  290,
  { fill: "#ffffff" },
);
txtSvg(
  "save",
  "Save",
  "Signs",
  "M22 5h56a6 6 0 0 1 6 6v82a2 2 0 0 1-3 2L50 73 19 95a2 2 0 0 1-3-2V11a6 6 0 0 1 6-6z",
  230,
  310,
  { fill: "#ffb703" },
);
txtShape(
  "play",
  "Play button",
  "Signs",
  280,
  280,
  { fill: "#ffffff", fill2: "#0e1a13" },
  (g, c) => {
    txtFin(g, c, () => g.ellipse(0, 0, c.w / 2, c.h / 2, 0, 0, 7));
    g.fillStyle = c.s.fill2;
    g.beginPath();
    txtRoundPoly(
      g,
      [
        [-c.w * 0.13, -c.h * 0.2],
        [c.w * 0.22, 0],
        [-c.w * 0.13, c.h * 0.2],
      ],
      c.w * 0.03,
    );
    g.fill();
  },
  "fill fill2 line",
);
txtSvg(
  "bell",
  "Bell",
  "Signs",
  "M50 3a7 7 0 0 1 7 7v3c14 3 24 15 24 30v17c0 7 3 10 9 14v6H10v-6c6-4 9-7 9-14V43c0-15 10-27 24-30v-3a7 7 0 0 1 7-7zM37 85h26a13 13 0 0 1-26 0z",
  280,
  310,
  { fill: "#ffe14d" },
  {
    has: "fill line pace",
    before: (g, c) => {
      const q = (c.t * 0.7) % 1;
      g.translate(0, -c.h * 0.46);
      g.rotate(q < 0.55 ? Math.sin(q * 46) * 0.26 * (1 - q / 0.55) : 0);
      g.translate(0, c.h * 0.46);
    },
  },
);
txtSvg(
  "bag",
  "Shopping bag",
  "Signs",
  "M19 31h62a4 4 0 0 1 4 4l6 54a7 7 0 0 1-7 8H16a7 7 0 0 1-7-8l6-54a4 4 0 0 1 4-4zM31 31v-6a19 19 0 0 1 38 0v6h-8v-6a11 11 0 0 0-22 0v6z",
  290,
  320,
  { fill: "#00a86b" },
  {
    has: "fill line",
    after: (g, c) => {
      g.strokeStyle = txtInkOn(c.s.fill);
      g.lineWidth = c.w * 0.055;
      g.lineCap = "round";
      g.beginPath();
      g.arc(0, c.h * 0.03, c.w * 0.17, 0.25, Math.PI - 0.25);
      g.stroke();
    },
  },
);
txtSvg(
  "cart",
  "Shopping cart",
  "Signs",
  "M5 9h12a5 5 0 0 1 5 4l2 10h66a5 5 0 0 1 5 6l-8 33a6 6 0 0 1-6 5H32l1 6h50a4 4 0 0 1 0 8H30a5 5 0 0 1-5-4L14 17H5a4 4 0 0 1 0-8zM36 85a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM76 85a7 7 0 1 1 0 14 7 7 0 0 1 0-14z",
  330,
  310,
  { fill: "#ffffff" },
);
txtSvg(
  "gift",
  "Gift",
  "Signs",
  "M8 31h38v17H8zM54 31h38v17H54zM13 53h33v43H18a5 5 0 0 1-5-5zM54 53h33v38a5 5 0 0 1-5 5H54zM47 28C33 28 21 23 23 13c2-9 15-9 20 2 2 4 3 8 4 13zM53 28c14 0 26-5 24-15-2-9-15-9-20 2-2 4-3 8-4 13z",
  320,
  320,
  { fill: "#ff5a3c" },
  {
    has: "fill line pace",
    before: (g, c) => {
      const q = (c.t * 0.8) % 1,
        a = q < 0.4 ? Math.sin(q * 52) * 0.06 : 0;
      g.rotate(a);
    },
  },
);
txtSvg(
  "truck",
  "Delivery van",
  "Signs",
  "M6 20h48a4 4 0 0 1 4 4v46H39a12 12 0 0 0-23 0H6a4 4 0 0 1-4-4V24a4 4 0 0 1 4-4zM62 34h17a4 4 0 0 1 3 1l15 17a4 4 0 0 1 1 3v12a3 3 0 0 1-3 3h-8a12 12 0 0 0-23 0h-2zM27.5 65a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM75.500 65a9 9 0 1 1 0 18 9 9 0 0 1 0-18z",
  400,
  330,
  { fill: "#39d98a" },
  {
    has: "fill line pace",
    before: (g, c) => {
      g.translate(0, Math.sin(c.t * 16) * 2.4);
      g.strokeStyle = txtAlpha(c.s.fill, 0.8);
      g.lineWidth = 9;
      g.lineCap = "round";
      for (const [y, o, z] of [
        [-0.2, 0, 0.16],
        [0, 0.4, 0.22],
        [0.17, 0.7, 0.13],
      ]) {
        const q = (c.t * 1.5 + o) % 1;
        g.save();
        g.globalAlpha *= 1 - q;
        g.beginPath();
        g.moveTo(-c.w * (0.55 + q * 0.16), y * c.h);
        g.lineTo(-c.w * (0.55 + q * 0.16 + z * 0.6), y * c.h);
        g.stroke();
        g.restore();
      }
    },
  },
);
txtSvg(
  "phone",
  "Phone",
  "Signs",
  "M21 5l15-2a5 5 0 0 1 5 3l7 20a5 5 0 0 1-1 5L36 40c5 10 13 18 24 24l9-11a5 5 0 0 1 5-1l20 7a5 5 0 0 1 3 5l-2 15c-1 9-8 15-16 15C40 93 8 61 6 22 6 13 12 6 21 5z",
  290,
  290,
  { fill: "#00a86b" },
  {
    has: "fill line pace",
    before: (g, c) => {
      const q = (c.t * 0.9) % 1;
      g.rotate(q < 0.5 ? Math.sin(q * 70) * 0.12 : 0);
    },
  },
);
txtSvg(
  "lock",
  "Safe to buy",
  "Signs",
  "M24 41V29a26 26 0 0 1 52 0v12h4a6 6 0 0 1 6 6v43a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6V47a6 6 0 0 1 6-6zM36 41h28V29a14 14 0 0 0-28 0zM50 57a8 8 0 0 1 4 15v10h-8V72a8 8 0 0 1 4-15z",
  260,
  310,
  { fill: "#f4f1e8" },
);
txtSvg(
  "leaf",
  "Leaf",
  "Signs",
  "M93 6C42 5 9 26 9 60c0 8 2 14 5 19L5 92a4 4 0 0 0 6 4l9-11c6 4 12 5 19 5 36 0 54-34 54-84zM27 75C38 54 52 42 70 33 54 47 42 60 34 79z",
  310,
  310,
  { fill: "#39d98a" },
  {
    has: "fill line pace",
    before: (g, c) => {
      g.translate(-c.w * 0.45, c.h * 0.45);
      g.rotate(Math.sin(c.t * 2) * 0.07);
      g.translate(c.w * 0.45, -c.h * 0.45);
    },
  },
);
txtSvg(
  "flame",
  "Flame",
  "Signs",
  "M54 3c3 20 29 29 29 57 0 21-15 37-33 37S17 82 17 61c0-14 8-23 15-31 1 9 4 13 9 15C39 29 43 13 54 3zM50 56c-6 9-12 13-12 22 0 8 5 13 12 13s12-5 12-13c0-9-8-13-12-22z",
  250,
  330,
  { fill: "#ff5a3c" },
  {
    has: "fill line pace",
    before: (g, c) => {
      const q = Math.sin(c.t * 9) * 0.03 + Math.sin(c.t * 15) * 0.02;
      g.translate(0, c.h / 2);
      g.scale(1 - q, 1 + q * 1.4);
      g.transform(1, 0, Math.sin(c.t * 5) * 0.05, 1, 0, 0);
      g.translate(0, -c.h / 2);
    },
  },
);
txtSvg(
  "bolt",
  "Lightning",
  "Signs",
  "M60 2L15 54a2 2 0 0 0 2 3h26l-7 38a2 2 0 0 0 4 2l45-54a2 2 0 0 0-2-3H57l7-36a2 2 0 0 0-4-2z",
  240,
  330,
  { fill: "#ffe14d" },
);
txtSvg(
  "shop",
  "Shop front",
  "Signs",
  "M15 6h70a4 4 0 0 1 4 3l8 25a12 12 0 0 1-23 4 12 12 0 0 1-24 0 12 12 0 0 1-24 0 12 12 0 0 1-23-4L11 9a4 4 0 0 1 4-3zM12 55h76v37a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4zM55 64v22h23V64zM22 64v32h22V64z",
  340,
  320,
  { fill: "#f4f1e8" },
);
txtSvg(
  "eye",
  "Eye",
  "Signs",
  "M50 18C24 18 8 38 2 50c6 12 22 32 48 32s42-20 48-32C92 38 76 18 50 18zM50 31a19 19 0 1 1 0 38 19 19 0 0 1 0-38zM50 41a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  360,
  340,
  { fill: "#ffffff" },
  {
    has: "fill line pace",
    before: (g, c) => {
      const q = (c.t * 0.45) % 1;
      g.scale(1, q < 0.06 ? Math.max(0.08, Math.abs(1 - q / 0.03)) : 1);
    },
  },
);

/** The size a shape has: what the person set, or its own. */
const txtShapeSize = (it, l) => {
  const d = TXT_SHAPES[it.shape] || TXT_SHAPES.box;
  return [
    it.sw == null && !it.keys?.sw ? d.w : val(it, "sw", l),
    it.sh == null && !it.keys?.sh ? d.h : val(it, "sh", l),
  ];
};
const txtShapeStyle = (it) => {
  const d = TXT_SHAPES[it.shape] || TXT_SHAPES.box,
    s = (it.style ??= {});
  if (!txtDone.has(s)) {
    // The word that comes with it is said in the person's language once, here. From then on it is theirs.
    for (const [k, v] of Object.entries({ ...TXT_SHAPE0, ...d.style }))
      s[k] ??= k === "label" ? T(v) : v;
    txtDone.add(s);
  }
  return s;
};
SIZE.shape = (it) => {
  const [w, h] = txtShapeSize(it, clamp(S.t - it.at, 0, it.dur));
  return [Math.max(w, 24), Math.max(h, 24)];
};
const txtSide = document.createElement("canvas");
/** A shape, with the canvas already at its place. A shadow is cast by the whole of it, so it is drawn aside first. */
DRAW.shape = (g, it, l) => {
  const d = TXT_SHAPES[it.shape] || TXT_SHAPES.box;
  txtShapeStyle(it);
  const s = txtNow(it, l),
    [w, h] = txtShapeSize(it, l),
    c = {
      w,
      h,
      s,
      l,
      d: it.dur,
      t: l * (s.pace ?? 1),
      v: val(it, "value", l),
      k: txtE.soft(s.draw > 0 ? clamp(l / s.draw, 0, 1) : 1) * val(it, "shown", l),
      it,
    };
  if (c.k <= 0) return;
  const paint = (q) => {
    q.save();
    q.textBaseline = "alphabetic";
    if (s.draw > 0 && !d.has.includes("draw")) {
      const z = txtE.back(c.k, 1.6);
      q.scale(Math.max(0.001, z), Math.max(0.001, z));
    }
    d.draw(q, c);
    q.restore();
  };
  if (!(s.shade > 0.01) && it.shape !== "stampRound") return paint(g);
  const M = g.getTransform(),
    C = g.canvas;
  if (txtSide.width !== C.width || txtSide.height !== C.height) {
    txtSide.width = C.width;
    txtSide.height = C.height;
  }
  const q = txtSide.getContext("2d"),
    K = Math.hypot(M.a, M.b);
  q.setTransform(1, 0, 0, 1, 0, 0);
  q.clearRect(0, 0, C.width, C.height);
  q.setTransform(M);
  paint(q);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (s.shade > 0.01) {
    g.shadowColor = `rgba(0,0,0,${0.25 + s.shade * 0.5})`;
    g.shadowBlur = (14 + s.shade * 40) * K;
    g.shadowOffsetY = (6 + s.shade * 18) * K;
  }
  g.drawImage(txtSide, 0, 0);
  g.restore();
};

/* ── Ready-made words ──────────────────────────────────────────────────
   Measures are in pixels of a 1080 wide frame; text.add fits them to the shape of the video. A set is several items placed around one point. */
const txtC = {
    green: "#00a86b",
    ink: "#0e1a13",
    paper: "#f4f1e8",
    mint: "#39d98a",
    leaf: "#0b5c3c",
    tomato: "#ff5a3c",
    cream: "#fff3df",
    brown: "#3a1f14",
    navy: "#14213d",
    sun: "#ffb703",
    berry: "#7a1f4b",
    pink: "#ffd1dc",
    sky: "#1d4ed8",
    ice: "#dbeafe",
    lemon: "#ffe14d",
    clay: "#c8553d",
    sand: "#f2e2cc",
    lilac: "#5b3fd6",
    lav: "#e9e2ff",
    red: "#ff3b30",
    black: "#111111",
    white: "#ffffff",
    grey: "#b9c4bd",
  },
  tC = txtC;
/** "pop/0.6/word/0.7" becomes {type, dur, by, overlap}. */
const txtAn = (a, b, c) => {
  const f = (s) => {
      const [type, dur, by, ov, order] = s.split("/");
      return {
        type,
        dur: +(dur || ANIMS[type].dur || 0.6),
        by: by || ANIMS[type].by,
        overlap: ov ? +ov : (ANIMS[type].overlap ?? 0.7),
        ...(order ? { order } : {}),
      };
    },
    o = {};
  if (a) o.in = f(a);
  if (b) o.out = f(b);
  if (c) {
    const [type, speed, by] = c.split("/");
    o.loop = { type, speed: +(speed || 1), by: by || ANIMS[type].by };
  }
  return o;
};
const txtSh = (op = 0.5, dist = 0.04, soft = 0.16, c = "#000000", ang = 90) => ({
    shadows: [
      { on: true, c, op, dist, ang, soft },
      ...(op >= 0.4 && soft > 0.1 && soft < 0.35
        ? [{ on: true, c, op: op * 0.75, dist: 0.02, ang, soft: 0.55 }]
        : []),
    ],
  }),
  txtOl = (...L) => ({ lines: L.map(([c, w, pos]) => ({ on: true, c, w, pos: pos || "out" })) }),
  txtBg = (kind, c, px, py, round = 0.2, op = 1) => ({
    bg: { kind, c, px: px ?? 0.36, py: py ?? 0.24, round, op },
  }),
  txtHi = (w, fill, more) => ({ hi: { w: [].concat(w), fill, ...more } });
const txtOneT = (id, name, cat, sub, text, geo, style, anim) =>
    (TEXTS[id] = {
      id,
      name,
      cat,
      sub,
      make: () => copyOf({ text, style, anim, x: 0, y: 0, ...geo }),
    }),
  txtSet = (id, name, cat, sub, geo, items) =>
    (TEXTS[id] = {
      id,
      name,
      cat,
      sub,
      set: true,
      make: () => copyOf({ x: 0, y: 0, ...geo, items }),
    });
const tw = (text, dx, dy, geo, style, anim) => ({ text, dx, dy, ...geo, style, anim }),
  ts = (shape, dx, dy, sw, sh, style, geo) => ({ shape, dx, dy, sw, sh, style, ...geo }),
  T1 = txtOneT,
  TS = txtSet,
  an = txtAn,
  sh = txtSh,
  ol = txtOl,
  bg = txtBg,
  hi = txtHi;

{
  const c = "Hooks";
  T1(
    "hookStop",
    "Stop and look",
    c,
    "green box on one word",
    "Stop.\nLook at this.",
    { size: 128, y: -0.2, lead: 1.02, tracking: -0.025 },
    { ...hi([1], tC.ink, { kind: "box", c: tC.mint, round: 0.12 }), ...sh(0.45) },
    an("maskUp/0.7/word/0.6", "sink/0.3/word"),
  );
  T1(
    "hookWrong",
    "Doing it wrong",
    c,
    "loud, tilted",
    "You're doing\nit wrong",
    { size: 168, y: -0.2, rot: -5, lead: 1 },
    {
      font: "impact",
      caps: "upper",
      fill: tC.lemon,
      ...ol([tC.black, 0.06]),
      ...sh(0.6, 0.09, 0.02),
      ...hi([3], tC.red, {}),
    },
    an("stamp/0.5/word/0.35", "popOut/0.3/word"),
  );
  T1(
    "hookNobody",
    "Nobody told me",
    c,
    "white line boxes",
    "Nobody told me\nit could be this easy",
    { size: 74, y: -0.24, lead: 1.42, tracking: -0.012 },
    { fill: tC.black, weight: 700, ...bg("line", tC.white, 0.34, 0.3, 0.36) },
    an("pop/0.45/line/0.5", "fadeOut/0.25"),
  );
  T1(
    "hookPov",
    "POV",
    c,
    "small and dry",
    "POV: you finally\nfound the right one",
    { size: 62, y: -0.28, lead: 1.3 },
    {
      font: "trebuchet",
      weight: 700,
      para: [{ size: 1 }],
      ...bg("box", tC.black, 0.5, 0.42, 0.24, 0.72),
      ...hi([0], tC.sun, {}),
    },
    an("type/0.9", "fadeOut/0.25"),
  );
  T1(
    "hookThree",
    "Three reasons",
    c,
    "giant figure",
    "3\nreasons to keep\none close by",
    { size: 88, y: -0.18, lead: 1.02, tracking: -0.03 },
    {
      align: "left",
      para: [
        { size: 4.2, fill: tC.tomato, track: -0.02 },
        { size: 1, gap: 0.1 },
      ],
      ...sh(0.35, 0.03, 0.2),
    },
    an("slideU/0.6/line/0.75", "wipeOut/0.35/line"),
  );
  TS("hookWait", "Wait for it", c, "handwritten, with an arrow", { y: -0.22 }, [
    tw(
      "wait for it…",
      -60,
      -60,
      { size: 120, rot: -6 },
      { font: "script", weight: 700, fill: tC.paper, ...sh(0.55, 0.04, 0.14) },
      an("type/0.8", "fadeOut/0.25"),
    ),
    ts(
      "arrowInk",
      210,
      150,
      290,
      230,
      { line: tC.sun, width: 15, draw: 0.6 },
      { rot: 38, wait: 0.7 },
    ),
  ]);
  T1(
    "hookSame",
    "The same mess",
    c,
    "italic, one word struck",
    "Every morning,\nthe same mess",
    { size: 112, y: -0.2, lead: 1.12, tracking: -0.02 },
    {
      font: "georgia",
      weight: 400,
      ital: true,
      ...hi([4], tC.white, { kind: "strike", c: tC.tomato }),
      ...sh(0.55, 0.03, 0.22),
    },
    an("blurIn/0.9/word/0.75", "blurOut/0.4/word"),
  );
  T1(
    "hookBefore",
    "Watch before you buy",
    c,
    "marker under it",
    "Watch this before\nyou buy one",
    { size: 104, y: -0.2, lead: 1.14, tracking: -0.03 },
    {
      align: "left",
      weight: 800,
      fill: tC.paper,
      ...hi([2], tC.paper, { kind: "under2", c: tC.mint }),
      ...sh(0.5),
    },
    an("rise/0.7/word/0.72", "lift/0.4/word/0.8"),
  );
  T1(
    "hookFix",
    "One small fix",
    c,
    "three stacked lines",
    "One\nsmall\nfix",
    { size: 200, y: -0.08, boxw: 0.72, lead: 0.93, tracking: -0.045 },
    {
      fit: true,
      caps: "upper",
      fill: tC.paper,
      para: [{ size: 1 }, { size: 1, fill: tC.mint }, { size: 1 }],
      ...sh(0.3, 0.02, 0.1),
    },
    an("barIn/0.9/line/0.6", "barOut/0.6/line/0.7"),
  );
}

{
  const c = "Titles";
  T1(
    "titleKicker",
    "Title with a small line",
    c,
    "green line over it",
    "New this week\nThe spring shelf",
    { size: 132, lead: 1.0, tracking: -0.035 },
    {
      align: "left",
      para: [
        { size: 0.3, fill: tC.mint, weight: 600, track: 0.035 },
        { size: 1, gap: 0.14 },
      ],
      ...sh(0.45),
    },
    an("maskUp/0.8/line/0.6", "fadeOut/0.35"),
  );
  T1(
    "titleHollow",
    "Hollow and solid",
    c,
    "outline turns to fill",
    "Made slow\nMade slow\nMade slow",
    { size: 150, lead: 0.98, tracking: -0.035 },
    {
      caps: "upper",
      para: [{ size: 1, hollow: true }, { size: 1 }, { size: 1, hollow: true }],
      ...sh(0.2, 0.01, 0.1),
    },
    an("slideL/0.7/line/0.7", "outR/0.45/line/0.7"),
  );
  T1(
    "titleAir",
    "Wide and quiet",
    c,
    "thin capitals",
    "Slow mornings",
    { size: 62, tracking: 0.42 },
    { weight: 400, caps: "upper", ...sh(0.5, 0.02, 0.3) },
    an("trackIn/1.3/letter/1", "trackOut/0.7/letter/1"),
  );
  T1(
    "titleDeep",
    "Solid block letters",
    c,
    "3D depth",
    "Open late",
    { size: 210, tracking: -0.02, rot: -4, lead: 0.95, boxw: 0.7 },
    { fill: tC.sun, depth: { on: true, c: "#b23a1e", len: 0.13, ang: 50 }, caps: "upper" },
    an("bounceIn/0.9/letter/0.8", "fallOff/0.6/letter/0.8"),
  );
  T1(
    "titleArch",
    "Bent over the top",
    c,
    "curved words",
    "Baked before sunrise",
    { size: 90, curve: 125, tracking: 0.03, boxw: 1.2 },
    { font: "georgia", weight: 700, fill: tC.cream, ...sh(0.5) },
    an("flipIn/0.9/letter/0.85", "fadeOut/0.3"),
  );
  T1(
    "titleFade",
    "Two colours",
    c,
    "green into lemon",
    "Fresh in",
    { size: 250, tracking: -0.05 },
    { two: true, fill: tC.mint, fill2: tC.lemon, fillAng: 90, ...sh(0.4, 0.03, 0.2) },
    an("inflate/1/letter/0.8", "popOut/0.35/letter/0.8", "breathe"),
  );
  TS("titleBar", "Title beside a bar", c, "bar grows first", {}, [
    ts(
      "box",
      -410,
      0,
      14,
      236,
      { fill: tC.green, round: 0, draw: 0 },
      { anim: an("rise/0.4", "fadeOut/0.25") },
    ),
    tw(
      "Our whole range,\none table",
      -370,
      0,
      { left: true, size: 98, wait: 0.2, lead: 1.06, tracking: -0.03 },
      { align: "left", ...sh(0.45) },
      an("wipeIn/0.7/line/0.7", "fadeOut/0.25"),
    ),
  ]);
  T1(
    "titleLong",
    "Long shadow",
    c,
    "flat poster look",
    "Market day",
    { size: 190, tracking: -0.03, lead: 0.96, boxw: 0.6 },
    {
      fill: tC.cream,
      long: { on: true, c: "#000000", op: 0.55, len: 1.6, ang: 45 },
      caps: "upper",
    },
    an("leanIn/0.7/line/0.6", "fadeOut/0.3"),
  );
}

{
  const c = "Captions";
  T1(
    "capPlain",
    "Clean white",
    c,
    "reads on anything",
    "Say it in one line",
    { size: 72, y: 0.22, tracking: -0.01 },
    { weight: 700, ...sh(0.7, 0.03, 0.2) },
    an("fade/0.2", "fadeOut/0.15"),
  );
  T1(
    "capBlack",
    "On a dark strip",
    c,
    "calm, like a film",
    "What the person is saying right now",
    { size: 54, y: 0.26, lead: 1.34 },
    { weight: 500, ...bg("line", tC.black, 0.42, 0.34, 0.16, 0.78) },
    an("fade/0.15", "fadeOut/0.15"),
  );
  T1(
    "capYellow",
    "Yellow with an edge",
    c,
    "strong on video",
    "This part is my favourite",
    { size: 84, y: 0.2, tracking: -0.01 },
    { fill: tC.lemon, ...ol([tC.black, 0.075]) },
    an("pop/0.3/word/0.5", "fadeOut/0.15"),
  );
  T1(
    "capGreen",
    "One word in green",
    c,
    "pick the word that counts",
    "It folds flat in seconds",
    { size: 82, y: 0.2, tracking: -0.02 },
    { ...hi([2], tC.mint, {}), ...sh(0.65, 0.03, 0.18) },
    an("rise/0.35/word/0.7", "fadeOut/0.15"),
  );
  T1(
    "capPaper",
    "Paper label",
    c,
    "soft and warm",
    "Every one is made by hand",
    { size: 60, y: 0.24, lead: 1.4 },
    { font: "georgia", weight: 400, fill: tC.brown, ...bg("line", tC.cream, 0.5, 0.4, 0.14) },
    an("wipeIn/0.4/line/0.6", "fadeOut/0.2"),
  );
}

{
  const c = "Prices and offers";
  T1(
    "priceWas",
    "Was and now",
    c,
    "old price struck out",
    "00 EUR\n00 EUR",
    { size: 210, tracking: -0.045, lead: 1 },
    {
      para: [
        { size: 0.42, weight: 500, fill: tC.grey, track: 0.03 },
        { size: 1, gap: 0.08 },
      ],
      ...hi([0, 1], tC.grey, { kind: "strike", c: tC.tomato }),
      ...sh(0.45),
    },
    an("rise/0.7/line/0.5", "fadeOut/0.3"),
  );
  TS("priceBurst", "Price in a burst", c, "turns slowly", {}, [
    ts(
      "burst",
      0,
      0,
      560,
      560,
      { fill: tC.red, label: "", count: 20, pace: 0.6, shade: 0.35 },
      { anim: an("pop/0.45", "popOut/0.3") },
    ),
    tw(
      "only\n00 EUR",
      0,
      6,
      { size: 130, rot: -8, wait: 0.18, tracking: -0.04 },
      {
        para: [
          { size: 0.42, weight: 600 },
          { size: 1, gap: -0.02 },
        ],
      },
      an("stamp/0.4/all", "popOut/0.25/all"),
    ),
  ]);
  T1(
    "priceGreen",
    "Price on green",
    c,
    "plain and sure",
    "Your price\n00 EUR",
    { size: 150, tracking: -0.04 },
    {
      align: "left",
      fill: tC.ink,
      para: [
        { size: 0.32, weight: 600, track: 0.04 },
        { size: 1, gap: 0.06 },
      ],
      ...bg("box", tC.mint, 0.36, 0.32, 0.1),
    },
    an("barIn/0.7/all", "barOut/0.5/all"),
  );
  T1(
    "offerTwo",
    "Take two",
    c,
    "yellow poster",
    "Take two,\nsave 00 EUR",
    { size: 128, rot: -3, tracking: -0.03, lead: 1.02 },
    {
      fill: tC.black,
      font: "arialblack",
      weight: 900,
      ...bg("slant", tC.lemon, 0.3, 0.24, 0),
      ...sh(0, 0, 0),
    },
    an("rushIn/0.6/line/0.7", "rushOut/0.45/line"),
  );
  T1(
    "offerToday",
    "Only until tonight",
    c,
    "red band",
    "Only until tonight",
    { size: 78, tracking: 0.01 },
    { weight: 700, ...bg("box", tC.red, 0.7, 0.42, 1) },
    an("elastic/0.8/all", "popOut/0.3/all", "pulse/0.7"),
  );
  TS("offerTicket", "Ticket with a code", c, "code from your shop", {}, [
    ts(
      "ticket",
      0,
      0,
      760,
      290,
      { fill: tC.cream, round: 0.12, shade: 0.35 },
      { anim: an("swingIn/0.9", "fallOff/0.5") },
    ),
    tw(
      "Your code\nYOURCODE",
      -98,
      0,
      { size: 84, wait: 0.35, tracking: 0.02, boxw: 1 },
      {
        font: "courier",
        weight: 700,
        fill: tC.brown,
        para: [
          { size: 0.44, font: "archivo", weight: 600, fill: tC.clay },
          { size: 1, gap: 0.16 },
        ],
      },
      an("type/0.7", "fadeOut/0.2"),
    ),
    tw(
      "00%",
      268,
      0,
      { size: 74, rot: -90, wait: 0.5, tracking: -0.03 },
      { fill: tC.tomato },
      an("fade/0.3", "fadeOut/0.2"),
    ),
  ]);
  T1(
    "offerShip",
    "Free delivery",
    c,
    "quiet and clear",
    "Free delivery\nfrom 00 EUR",
    { size: 108, tracking: -0.03, lead: 1.05 },
    {
      fill: tC.cream,
      para: [{ size: 1 }, { size: 0.5, weight: 500, gap: 0.1, track: 0.02 }],
      ...bg("bar", tC.sun, 0.34, 0.1, 0),
      align: "left",
      ...sh(0.4),
    },
    an("slideL/0.6/line/0.75", "outL/0.4/line"),
  );
  T1(
    "priceSplit",
    "Small, large, small",
    c,
    "price the eye lands on",
    "from\n00\nEUR each",
    { size: 330, tracking: -0.06, lead: 0.94 },
    {
      para: [
        { size: 0.2, weight: 500, track: 0.08, fill: tC.pink },
        { size: 1, fill: tC.white },
        { size: 0.24, weight: 700, track: 0.08, fill: tC.pink, gap: 0.05 },
      ],
      ...sh(0.35, 0.02, 0.16),
    },
    an("countUp/1.2", "sink/0.35/line"),
  );
}

{
  const c = "Lists and steps";
  T1(
    "listTicks",
    "Three ticks",
    c,
    "line by line",
    "✓ What it does\n✓ Who it's for\n✓ What it costs",
    { size: 78, lead: 1.55, tracking: -0.02 },
    { align: "left", weight: 700, ...hi([0, 4, 8], tC.mint, { weight: 800 }), ...sh(0.55) },
    an("slideL/1.1/line/0.35", "fadeOut/0.3"),
  );
  TS("listStep", "Step one", c, "number in a circle", { y: -0.24 }, [
    ts("circle", -330, 0, 170, 170, { fill: tC.green }, { anim: an("pop/0.4", "popOut/0.25") }),
    tw("1", -330, 0, { size: 104, wait: 0.12 }, {}, an("pop/0.35/all", "popOut/0.2/all")),
    tw(
      "Lay it flat\non the table",
      -215,
      0,
      { left: true, size: 86, wait: 0.2, lead: 1.08, tracking: -0.025 },
      { align: "left", ...sh(0.5) },
      an("maskUp/0.6/line/0.6", "fadeOut/0.25"),
    ),
  ]);
  T1(
    "listBig",
    "Big step number",
    c,
    "outlined figure",
    "01\nMeasure first",
    { size: 96, tracking: -0.02 },
    {
      align: "left",
      para: [
        { size: 3.2, hollow: true, fill: tC.sun, track: -0.03 },
        { size: 1, gap: 0.16 },
      ],
      ...sh(0.3, 0.02, 0.15),
    },
    an("maskUp/0.7/line/0.5", "maskOut/0.4/line"),
  );
  T1(
    "listCard",
    "Shopping list",
    c,
    "typed on paper",
    "To pack\n– the small one\n– the good one\n– the spare",
    { size: 66, lead: 1.5 },
    {
      font: "courier",
      weight: 700,
      align: "left",
      fill: tC.ink,
      para: [{ size: 1.1, font: "archivo", weight: 800, fill: tC.tomato }],
      ...bg("box", tC.paper, 0.8, 0.7, 0.04),
      ...sh(0, 0, 0),
    },
    an("type/2", "fadeOut/0.3"),
  );
  TS("listDots", "Steps along a line", c, "fills as it plays", { y: 0.24 }, [
    ts(
      "steps",
      0,
      0,
      760,
      88,
      { fill: tC.green, fill2: tC.paper, count: 4 },
      { anim: an("fade/0.3", "fadeOut/0.25") },
    ),
    tw(
      "Choose, pay, we pack, we send",
      0,
      96,
      { size: 42, wait: 0.15, boxw: 1.2 },
      { weight: 600, ...sh(0.6) },
      an("rise/0.9/word/0.4", "fadeOut/0.2"),
    ),
  ]);
  T1(
    "listWords",
    "One word per box",
    c,
    "pops in order",
    "Wash dry fold done",
    { size: 104, boxw: 0.5, lead: 1.5, tracking: -0.02 },
    {
      fill: tC.ink,
      caps: "title",
      ...bg("word", tC.lav, 0.24, 0.26, 0.3),
      ...hi([3], tC.lilac, {}),
    },
    an("pop/1.2/word/0.2", "popOut/0.4/word"),
  );
  T1(
    "listNot",
    "This, not that",
    c,
    "one struck, one kept",
    "a new one each year\none that lasts",
    { size: 84, lead: 1.4, tracking: -0.02, boxw: 1 },
    {
      para: [
        { size: 0.8, weight: 500, fill: tC.grey },
        { size: 1.14, fill: tC.white },
      ],
      ...hi([0, 1, 2, 3, 4], tC.grey, { kind: "strike", c: tC.red }),
      ...sh(0.55),
    },
    an("rise/0.9/line/0.2", "fadeOut/0.3"),
  );
}

{
  const c = "Names",
    at = { x: -0.14, y: 0.27 };
  TS("nameBar", "Name, green bar", c, "bar first, then the name", at, [
    ts(
      "box",
      -258,
      0,
      12,
      128,
      { fill: tC.green, round: 0 },
      { anim: an("slideU/0.01", "fadeOut/0.3") },
    ),
    tw(
      "Your name\nWhat you do",
      -226,
      0,
      { left: true, size: 66, tracking: -0.02, wait: 0.15 },
      {
        align: "left",
        para: [{ size: 1 }, { size: 0.6, weight: 600, fill: tC.paper, gap: 0.14, track: 0.01 }],
        ...sh(0.65),
      },
      an("wipeIn/0.5/line/0.7", "wipeOut/0.35/line"),
    ),
  ]);
  T1(
    "nameTwo",
    "Two-colour plate",
    c,
    "name over job",
    "Your name\nShop owner",
    { ...at, size: 64, lead: 1.5 },
    {
      align: "left",
      fill: tC.ink,
      para: [
        { size: 1, bg: { kind: "box", c: tC.paper, px: 0.4, py: 0.34, round: 0 } },
        {
          size: 0.58,
          weight: 600,
          fill: tC.white,
          gap: 0.36,
          bg: { kind: "box", c: tC.green, px: 0.6, py: 0.42, round: 0 },
        },
      ],
    },
    an("slideL/0.6/line/0.6", "outL/0.4/line"),
  );
  T1(
    "nameLine",
    "Thin line",
    c,
    "editorial",
    "Your name\nfounder",
    { ...at, size: 74, lead: 1.2 },
    {
      font: "georgia",
      weight: 400,
      align: "left",
      para: [
        { size: 1, bg: { kind: "under", c: tC.sand, px: 0, py: 0.26, round: 0 } },
        { size: 0.5, ital: true, fill: tC.sand, gap: 0.34 },
      ],
      ...sh(0.55, 0.02, 0.25),
    },
    an("rise/0.7/line/0.6", "fadeOut/0.3"),
  );
  T1(
    "nameTag",
    "Sticky label",
    c,
    "like a name sticker",
    "Hello, I'm\nYour name",
    { x: -0.16, y: 0.26, size: 88, rot: -4 },
    {
      font: "script",
      weight: 700,
      fill: tC.navy,
      para: [
        {
          size: 0.42,
          font: "archivo",
          weight: 800,
          fill: tC.white,
          caps: "upper",
          track: 0.04,
          bg: { kind: "box", c: tC.red, full: 0.5, py: 0.55, round: 0 },
        },
        { size: 1, gap: 0.3, bg: { kind: "box", c: tC.white, full: 0.5, py: 0.36, round: 0 } },
      ],
    },
    an("swingIn/0.9/all", "fallOff/0.5/all"),
  );
  T1(
    "nameSlant",
    "Sport plate",
    c,
    "fast and slanted",
    "Your name\nYour town",
    { ...at, size: 74, lead: 1.3 },
    {
      caps: "upper",
      slant: 10,
      align: "left",
      fill: tC.white,
      para: [
        { size: 1, bg: { kind: "slant", c: tC.sky, px: 0.34, py: 0.24, round: 0 } },
        {
          size: 0.5,
          fill: tC.navy,
          gap: 0.24,
          bg: { kind: "slant", c: tC.sun, px: 0.5, py: 0.34, round: 0 },
        },
      ],
    },
    an("rushIn/0.6/line/0.6", "rushOut/0.4/line"),
  );
  T1(
    "nameCorner",
    "Small and low",
    c,
    "stays out of the way",
    "Your name, your shop",
    { x: -0.2, y: 0.33, size: 40, boxw: 1 },
    { weight: 600, ...bg("box", tC.black, 0.6, 0.5, 1, 0.6) },
    an("fade/0.4", "fadeOut/0.3"),
  );
  TS("nameRing", "Name with a ring", c, "round mark, then words", at, [
    ts(
      "circle",
      -240,
      0,
      116,
      116,
      { fill: tC.berry, lineOn: true, line: tC.pink, width: 8 },
      { anim: an("spinIn/0.6", "popOut/0.3") },
    ),
    tw("YN", -240, 0, { size: 50, wait: 0.2 }, { fill: tC.pink }, an("fade/0.3", "fadeOut/0.2")),
    tw(
      "Your name\nsince the first day",
      -152,
      0,
      { left: true, size: 62, wait: 0.2, tracking: -0.015 },
      {
        align: "left",
        para: [
          { size: 1, weight: 700 },
          { size: 0.56, weight: 400, gap: 0.14, fill: tC.pink },
        ],
        ...sh(0.5),
      },
      an("maskUp/0.5/line/0.6", "fadeOut/0.25"),
    ),
  ]);
}

{
  const c = "Call to action";
  T1(
    "ctaShop",
    "Button",
    c,
    "green, ready to press",
    "Shop now",
    { size: 76, y: 0.26, tracking: -0.01 },
    { fill: tC.white, weight: 700, ...bg("box", tC.green, 0.8, 0.52, 1) },
    an("pop/0.45/all", "popOut/0.3/all", "pulse/0.55"),
  );
  TS("ctaTap", "Button with a finger", c, "finger taps it", { y: 0.24 }, [
    ts(
      "pill",
      0,
      0,
      520,
      150,
      { fill: tC.white, shade: 0.35 },
      { anim: an("pop/0.45", "popOut/0.3") },
    ),
    tw(
      "See it here",
      0,
      0,
      { size: 62, wait: 0.15, tracking: -0.01 },
      { fill: tC.ink, weight: 700 },
      an("fade/0.25", "fadeOut/0.2"),
    ),
    ts(
      "hand",
      190,
      104,
      150,
      168,
      { pace: 1 },
      { wait: 0.6, anim: an("rise/0.4", "fadeOut/0.25") },
    ),
  ]);
  TS("ctaLink", "Link is below", c, "arrow hops down", { y: 0.16 }, [
    tw(
      "The link is\nright below",
      0,
      -60,
      { size: 96, tracking: -0.03, lead: 1.04 },
      { ...hi([4], tC.sun, {}), ...sh(0.5) },
      an("rise/0.6/word/0.7", "fadeOut/0.25"),
    ),
    ts(
      "arrowDown",
      0,
      190,
      110,
      190,
      { line: tC.sun, width: 20 },
      { wait: 0.4, anim: an(null, "fadeOut/0.25") },
    ),
  ]);
  T1(
    "ctaVisit",
    "Come by",
    c,
    "address in two lines",
    "Come by\nYour street 0",
    { size: 128, tracking: -0.035 },
    {
      para: [
        { size: 1 },
        {
          size: 0.42,
          weight: 600,
          fill: tC.ink,
          gap: 0.3,
          bg: { kind: "box", c: tC.sun, px: 0.5, py: 0.42, round: 0.12 },
        },
      ],
      ...sh(0.4),
    },
    an("drop/0.6/word/0.6", "fadeOut/0.3"),
  );
  T1(
    "ctaWrite",
    "Write to us",
    c,
    "in a speech bubble",
    "Write to us,\na person answers",
    { size: 76, lead: 1.14, tracking: -0.02 },
    { fill: tC.ink, weight: 700, align: "left", ...bg("bubble", tC.white, 0.6, 0.54, 0.34) },
    an("unfold/0.6/all", "popOut/0.3/all"),
  );
  T1(
    "ctaOrder",
    "Order by Friday",
    c,
    "deadline in a box",
    "Order by Friday\nso it's there in time",
    { size: 116, tracking: -0.035, lead: 1.04 },
    {
      para: [{ size: 1 }, { size: 0.46, weight: 500, gap: 0.2, fill: tC.ice }],
      ...hi([2], tC.navy, { kind: "box", c: tC.ice, round: 0.12 }),
      ...sh(0.4),
    },
    an("maskUp/0.8/word/0.7", "fadeOut/0.3"),
  );
  TS("ctaFollow", "Follow along", c, "heart beats beside it", { y: 0.24 }, [
    ts("heart", -290, 0, 108, 102, { fill: tC.red }, { anim: an("pop/0.4", "popOut/0.25") }),
    tw(
      "Follow along\nfor the next one",
      -205,
      0,
      { left: true, size: 72, wait: 0.12, lead: 1.1, tracking: -0.02 },
      { align: "left", para: [{ size: 1 }, { size: 0.68, weight: 500 }], ...sh(0.55) },
      an("slideL/0.5/line/0.7", "fadeOut/0.25"),
    ),
  ]);
  T1(
    "ctaSave",
    "Save this",
    c,
    "lime note",
    "Save this for later",
    { size: 84, rot: -3, y: 0.2, tracking: -0.02 },
    { fill: tC.black, ...bg("tape", tC.lemon, 0.5, 0.34, 0) },
    an("wipeIn/0.45/all", "fadeOut/0.25", "sway/0.6"),
  );
}

{
  const c = "Quotes and reviews";
  T1(
    "quoteBig",
    "Large quote mark",
    c,
    "serif",
    "“\nWrite what a real\ncustomer told you.\nTheir first name",
    { size: 82, lead: 1.24 },
    {
      font: "georgia",
      weight: 400,
      align: "left",
      para: [
        { size: 3, fill: tC.mint, caps: "as" },
        { size: 1, gap: -1.5 },
        { size: 1 },
        { size: 0.46, font: "archivo", weight: 600, fill: tC.mint, gap: 0.5 },
      ],
      ...sh(0.5, 0.02, 0.22),
    },
    an("blurIn/1/line/0.6", "blurOut/0.5/line"),
  );
  TS("quoteStars", "Stars and a line", c, "set the stars yourself", {}, [
    ts(
      "rating",
      0,
      -150,
      420,
      78,
      { stars: 5, draw: 0.8, fill2: "#ffffff" },
      { anim: an(null, "fadeOut/0.3") },
    ),
    tw(
      "“In their own words,\none short line.”",
      0,
      10,
      { size: 78, wait: 0.4, lead: 1.16, tracking: -0.02 },
      { weight: 600, ...sh(0.5) },
      an("rise/0.7/word/0.8", "fadeOut/0.3"),
    ),
    tw(
      "First name, town",
      0,
      142,
      { size: 40, wait: 0.8 },
      { weight: 500, fill: tC.grey, ...sh(0.5) },
      an("fade/0.4", "fadeOut/0.25"),
    ),
  ]);
  T1(
    "quoteCard",
    "Review card",
    c,
    "on white",
    "Exactly what they wrote,\nword for word.\nFirst name, month",
    { size: 62, lead: 1.3, tracking: -0.01 },
    {
      align: "left",
      weight: 600,
      fill: tC.ink,
      para: [{ size: 1 }, { size: 1 }, { size: 0.64, weight: 500, fill: tC.green, gap: 0.4 }],
      ...bg("box", tC.white, 0.8, 0.8, 0.12),
    },
    an("slideU/0.6/all", "outD/0.5/all"),
  );
  T1(
    "quoteMark",
    "Marked words",
    c,
    "marker runs over them",
    "I use it every\nsingle day",
    { size: 120, tracking: -0.03, lead: 1.14 },
    { fill: tC.white, ...hi([4, 5], tC.ink, { kind: "mark", c: tC.lemon }), ...sh(0.35) },
    an("fade/0.4", "fadeOut/0.3"),
  );
  TS("quoteChat", "Message from a customer", c, "two chat bubbles", {}, [
    ts(
      "bubbleChat",
      0,
      0,
      780,
      400,
      {
        fill: tC.green,
        fill2: tC.white,
        label: "Write their question\nand your answer",
        draw: 1.2,
      },
      { anim: an(null, "fadeOut/0.3") },
    ),
  ]);
  T1(
    "quoteSide",
    "Quote by a line",
    c,
    "sand and clay",
    "They said it better\nthan we could.",
    { size: 88, lead: 1.2 },
    {
      font: "georgia",
      ital: true,
      weight: 400,
      align: "left",
      fill: tC.sand,
      ...bg("bar", tC.clay, 0.42, 0.26, 0),
      ...sh(0.5, 0.02, 0.2),
    },
    an("wipeIn/0.8/line/0.6", "fadeOut/0.35"),
  );
}

{
  const c = "Questions";
  T1(
    "askSimple",
    "A plain question",
    c,
    "last word in green",
    "What would you\nput in it?",
    { size: 124, tracking: -0.035, lead: 1.06 },
    { ...hi([5], tC.mint, {}), ...sh(0.5) },
    an("rise/0.7/word/0.65", "fadeOut/0.3"),
  );
  T1(
    "askBox",
    "Question sticker",
    c,
    "answer field below",
    "Which colour?\nWrite it below",
    { size: 74, lead: 1.2 },
    {
      fill: tC.white,
      para: [
        { size: 1, bg: { kind: "box", c: tC.lilac, full: 0.7, py: 0.5, round: 0.2 } },
        {
          size: 0.68,
          weight: 500,
          fill: "#7b748f",
          gap: 1.1,
          bg: { kind: "box", c: tC.white, full: 0.7, py: 0.7, round: 0.2 },
        },
      ],
    },
    an("pop/0.5/all", "popOut/0.3/all"),
  );
  TS("askMark", "Big question mark", c, "draws itself", {}, [
    ts(
      "mark2",
      0,
      -170,
      230,
      350,
      { line: tC.sun, width: 50, draw: 0.6 },
      { anim: an(null, "fadeOut/0.25") },
    ),
    tw(
      "Ever lost the small one?",
      0,
      120,
      { size: 92, wait: 0.4, boxw: 0.7, tracking: -0.03 },
      { ...sh(0.5) },
      an("rise/0.6/word/0.7", "fadeOut/0.25"),
    ),
  ]);
  T1(
    "askVote",
    "This one or that one",
    c,
    "two answers",
    "This one?\nor\nThat one?",
    { size: 108, lead: 1.3, tracking: -0.02 },
    {
      fill: tC.white,
      para: [
        { size: 1, bg: { kind: "box", c: tC.berry, px: 0.5, py: 0.3, round: 1 } },
        { size: 0.42, ital: true, font: "georgia", weight: 400, gap: 0.4 },
        {
          size: 1,
          fill: tC.berry,
          gap: 0.8,
          bg: { kind: "box", c: tC.pink, px: 0.5, py: 0.3, round: 1 },
        },
      ],
      ...sh(0.15, 0.02, 0.1),
    },
    an("pop/0.9/line/0.2", "popOut/0.35/line"),
  );
  T1(
    "askRing",
    "Circled word",
    c,
    "ring drawn by hand",
    "Do you really\nneed two?",
    { size: 118, tracking: -0.03, lead: 1.2 },
    { fill: tC.paper, ...hi([4], tC.paper, { kind: "ring", c: tC.tomato }), ...sh(0.45) },
    an("rise/0.6/word/0.7", "fadeOut/0.3"),
  );
}

{
  const c = "Before and after";
  TS("baLabels", "Two labels", c, "left and right of a line", {}, [
    ts(
      "splitV",
      0,
      0,
      12,
      1920,
      { line: tC.white, width: 8, draw: 0.6 },
      { anim: an(null, "fadeOut/0.3") },
    ),
    tw(
      "Before",
      -270,
      560,
      { size: 62, wait: 0.3 },
      { weight: 700, ...bg("box", tC.black, 0.5, 0.36, 0.2, 0.75) },
      an("slideR/0.01/all", "fadeOut/0.3"),
    ),
    tw(
      "After",
      270,
      560,
      { size: 62, wait: 0.45 },
      { weight: 700, fill: tC.ink, ...bg("box", tC.mint, 0.5, 0.36, 0.2) },
      an("pop/0.4/all", "fadeOut/0.3"),
    ),
  ]);
  T1(
    "baStack",
    "Before, then after",
    c,
    "one fades, one lands",
    "before\nAFTER",
    { size: 250, lead: 0.92, tracking: -0.04 },
    {
      para: [
        { size: 0.44, weight: 500, fill: tC.grey, track: 0.03 },
        { size: 1, fill: tC.mint },
      ],
      ...sh(0.4, 0.02, 0.14),
    },
    an("stamp/0.9/line/0.2", "fadeOut/0.3"),
  );
  TS("baHandle", "With a handle", c, "like a photo slider", {}, [
    ts("slider", 0, 0, 120, 1920, { draw: 0.7 }, { anim: an(null, "fadeOut/0.3") }),
    tw(
      "was",
      -250,
      -620,
      { size: 88, wait: 0.35 },
      { font: "georgia", ital: true, weight: 400, ...sh(0.6) },
      an("fade/0.4", "fadeOut/0.3"),
    ),
    tw(
      "is",
      250,
      -620,
      { size: 88, wait: 0.5 },
      { font: "georgia", ital: true, weight: 400, fill: tC.sun, ...sh(0.6) },
      an("fade/0.4", "fadeOut/0.3"),
    ),
  ]);
  T1(
    "baDay",
    "Day one, day thirty",
    c,
    "flip over",
    "Day 1\nDay 30",
    { size: 130, lead: 1.5, tracking: -0.03 },
    {
      font: "trebuchet",
      weight: 700,
      para: [
        { size: 0.7, fill: tC.ice, bg: { kind: "box", c: tC.navy, px: 0.5, py: 0.34, round: 0.3 } },
        {
          size: 1,
          gap: 0.3,
          fill: tC.navy,
          bg: { kind: "box", c: tC.ice, px: 0.5, py: 0.3, round: 0.3 },
        },
      ],
    },
    an("unfold/0.9/line/0.3", "foldOut/0.4/line"),
  );
  T1(
    "baArrow",
    "Old to new",
    c,
    "one line, one arrow",
    "old way → our way",
    { size: 86, boxw: 1, tracking: -0.02 },
    { weight: 700, fill: tC.grey, ...hi([2, 3, 4], tC.white, { weight: 800 }), ...sh(0.6) },
    an("wipeIn/0.8/all", "wipeOut/0.4/all"),
  );
}

{
  const c = "Numbers and counters";
  T1(
    "numCount",
    "Counting up",
    c,
    "type your real number",
    "00\norders packed this week",
    { size: 340, tracking: -0.05, lead: 0.95 },
    {
      para: [
        { size: 1, fill: tC.mint },
        { size: 0.19, weight: 600, track: 0.05, gap: 0.05 },
      ],
      ...sh(0.35, 0.02, 0.14),
    },
    an("countUp/1.4", "fadeOut/0.3"),
  );
  T1(
    "numRoll",
    "Rolling digits",
    c,
    "like a meter",
    "000",
    { size: 300, tracking: 0.06 },
    { font: "courier", weight: 700, fill: tC.ink, ...bg("word", tC.paper, 0.14, 0.12, 0.14) },
    an("rollDigits/1.6/letter/0.7", "fadeOut/0.3"),
  );
  T1(
    "numLeft",
    "Seconds to go",
    c,
    "counts down for real",
    "{left}\nseconds to go",
    { size: 420, lead: 0.92, tracking: -0.05 },
    {
      para: [{ size: 1 }, { size: 0.14, weight: 600, track: 0.06, fill: tC.sun }],
      ...sh(0.4, 0.02, 0.14),
    },
    an("zoomFar/0.5/all", "fadeOut/0.2"),
  );
  T1(
    "numClock",
    "Running clock",
    c,
    "shows the time of the item",
    "{clock}",
    { size: 96, y: -0.36, tracking: 0.02 },
    { font: "courier", weight: 700, fill: tC.mint, ...bg("box", tC.black, 0.5, 0.36, 0.1, 0.8) },
    an("fade/0.2", "fadeOut/0.2"),
  );
  TS("numRing", "Countdown ring", c, "ring empties", {}, [
    ts(
      "countdown",
      0,
      -60,
      420,
      420,
      { line: tC.tomato, width: 30 },
      { anim: an("pop/0.4", "popOut/0.25") },
    ),
    tw(
      "until we open the box",
      0,
      210,
      { size: 58, wait: 0.2 },
      { weight: 600, ...sh(0.5) },
      an("rise/0.5/word/0.7", "fadeOut/0.25"),
    ),
  ]);
  T1(
    "numOf",
    "One of a few",
    c,
    "figure in the line",
    "1 of 00 made\nand then it's gone",
    { size: 128, tracking: -0.035, lead: 1.06 },
    {
      font: "georgia",
      weight: 700,
      fill: tC.sand,
      para: [{ size: 1 }, { size: 0.46, weight: 400, ital: true, gap: 0.16 }],
      ...hi([0], tC.tomato, {}),
      ...sh(0.5),
    },
    an("rise/0.7/line/0.6", "fadeOut/0.3"),
  );
  TS("numBar", "How far along", c, "bar fills with the video", { y: 0.3 }, [
    tw(
      "Almost there",
      -380,
      -60,
      { left: true, size: 52 },
      { weight: 700, ...sh(0.5) },
      an("fade/0.3", "fadeOut/0.25"),
    ),
    ts("progress", 0, 0, 760, 34, { fill: tC.mint }, { anim: an("wipeIn/0.4", "fadeOut/0.25") }),
  ]);
}

{
  const c = "Announcements";
  T1(
    "newIn",
    "New in",
    c,
    "huge, two lines",
    "New\nin",
    { size: 400, lead: 0.84, tracking: -0.06 },
    {
      align: "left",
      fill: tC.tomato,
      para: [{ size: 1 }, { size: 1, fill: tC.cream }],
      ...sh(0.25, 0.01, 0.1),
    },
    an("maskUp/0.9/line/0.5", "maskOutUp/0.5/line"),
  );
  T1(
    "newBack",
    "Back again",
    c,
    "stamp",
    "Back\nin stock",
    { size: 128, rot: -7, tracking: 0.01, lead: 1.02 },
    {
      caps: "upper",
      fill: tC.red,
      font: "arialblack",
      weight: 900,
      ...bg("frame", tC.red, 0.34, 0.3, 0.16),
      align: "center",
    },
    an("stamp/0.45/all", "fadeOut/0.3"),
  );
  T1(
    "newOpen",
    "We are open",
    c,
    "sign on a door",
    "Come in,\nwe're open",
    { size: 120, lead: 1.06, rot: 0 },
    {
      font: "georgia",
      weight: 700,
      ital: true,
      fill: tC.cream,
      ...bg("box", tC.leaf, 0.62, 0.52, 0.16),
    },
    an("swingIn/1.1/all", "outU/0.5/all", "sway/0.7"),
  );
  T1(
    "newSoon",
    "Coming soon",
    c,
    "letters light up",
    "Coming soon",
    { size: 108, tracking: 0.12, boxw: 1 },
    {
      font: "arialblack",
      weight: 900,
      caps: "upper",
      hollow: true,
      fill: tC.lemon,
      ...ol([tC.lemon, 0.05, "mid"]),
    },
    an("flickOn/1.2/letter/0.8", "flickOff/0.5/letter"),
  );
  T1(
    "newDate",
    "A date to keep",
    c,
    "day, large",
    "Saturday\n00\nat the shop",
    { size: 320, lead: 0.92, tracking: -0.05 },
    {
      fill: tC.navy,
      para: [
        { size: 0.2, fill: tC.sky, weight: 700, track: 0.06 },
        { size: 1 },
        { size: 0.17, weight: 600, track: 0.06, gap: 0.06 },
      ],
      ...bg("box", tC.ice, 0.22, 0.16, 0.08),
    },
    an("flipIn/0.7/line/0.5", "foldOut/0.4/all"),
  );
  T1(
    "newTape",
    "Across the picture",
    c,
    "runs edge to edge",
    "New colours are here · New colours are here",
    { size: 70, rot: -8, boxw: 3, tracking: -0.01 },
    { fill: tC.black, ...bg("box", tC.mint, 1, 0.36, 0) },
    an("slideL/0.7/all", "outR/0.5/all", "drift/1"),
  );
}

{
  const c = "Minimal";
  T1(
    "minSmall",
    "Small, in the middle",
    c,
    "nothing else",
    "made here",
    { size: 48, tracking: 0.02 },
    { weight: 500, ...sh(0.5, 0.02, 0.4) },
    an("fade/0.9", "fadeOut/0.7"),
  );
  T1(
    "minLow",
    "Low left",
    c,
    "two quiet lines",
    "Linen, washed\nThree sizes",
    { size: 50, x: -0.24, y: 0.34, lead: 1.24, tracking: -0.005 },
    {
      align: "left",
      weight: 500,
      para: [
        { size: 1, weight: 700 },
        { size: 1, weight: 400 },
      ],
      ...sh(0.5, 0.02, 0.35),
    },
    an("maskUp/0.7/line/0.6", "fadeOut/0.5"),
  );
  T1(
    "minSerif",
    "One serif word",
    c,
    "calm",
    "Quiet.",
    { size: 168, tracking: -0.02 },
    { font: "georgia", weight: 400, fill: tC.paper, ...sh(0.35, 0.02, 0.3) },
    an("blurIn/1.3/all", "blurOut/0.8/all"),
  );
  T1(
    "minDot",
    "Light and heavy",
    c,
    "two weights, one line",
    "Less is plenty",
    { size: 104, tracking: -0.035 },
    { weight: 400, ...hi([2], tC.white, { weight: 800 }), ...sh(0.35, 0.02, 0.25) },
    an("maskUp/0.7/word/0.4", "fadeOut/0.4"),
  );
  TS("minLine", "Word under a line", c, "line opens first", {}, [
    ts(
      "line",
      0,
      -52,
      300,
      8,
      { width: 3, line: tC.white, draw: 0.6 },
      { anim: an(null, "fadeOut/0.4") },
    ),
    tw(
      "The details",
      0,
      20,
      { size: 64, wait: 0.35, tracking: 0.01 },
      { weight: 400, ...sh(0.5, 0.02, 0.35) },
      an("maskDown/0.7/all", "fadeOut/0.4"),
    ),
  ]);
  T1(
    "minCaps",
    "Spaced capitals",
    c,
    "two weights",
    "No rush\nno fuss",
    { size: 46, tracking: 0.3, lead: 1.7 },
    {
      caps: "upper",
      weight: 700,
      para: [{ size: 1 }, { size: 1, weight: 400 }],
      ...sh(0.5, 0.02, 0.4),
    },
    an("trackOpen/1/letter/1", "fadeOut/0.5"),
  );
  T1(
    "minNumber",
    "Small index",
    c,
    "top corner",
    "No. 00",
    { size: 44, x: -0.34, y: -0.38, tracking: 0.02 },
    { weight: 600, ...sh(0.5, 0.02, 0.4) },
    an("decode/0.7", "fadeOut/0.4"),
  );
}

{
  const c = "Bold social";
  T1(
    "socStack",
    "Stacked and tight",
    c,
    "fills the width",
    "This is\nwhy we\nmake it",
    { size: 180, boxw: 0.86, lead: 0.9, tracking: -0.05 },
    {
      fit: true,
      caps: "upper",
      font: "impact",
      fill: tC.white,
      para: [{ size: 1 }, { size: 1, fill: tC.lemon }, { size: 1 }],
      ...sh(0.35, 0.02, 0.1),
    },
    an("rushIn/0.7/line/0.6", "rushOut/0.45/line"),
  );
  T1(
    "socTriple",
    "Three outlines",
    c,
    "sticker letters",
    "So good",
    { size: 250, rot: -6, lead: 0.9, tracking: 0 },
    {
      font: "arialblack",
      weight: 900,
      fill: tC.pink,
      ...ol([tC.berry, 0.05], [tC.white, 0.11], [tC.berry, 0.15]),
    },
    an("inflate/0.9/letter/0.75", "popOut/0.35/letter", "jelly/0.6"),
  );
  T1(
    "socBoxes",
    "Loose boxes",
    c,
    "each word its own",
    "Small shop big care",
    { size: 120, boxw: 0.66, lead: 1.44, tracking: -0.03 },
    {
      caps: "upper",
      fill: tC.white,
      ...bg("word", tC.black, 0.18, 0.2, 0),
      ...hi([2, 3], tC.lemon, {}),
    },
    an("drop/0.9/word/0.5", "fallOff/0.5/word"),
  );
  T1(
    "socShake",
    "Loud and shaking",
    c,
    "buzzes the whole time",
    "It's here!",
    { size: 210, tracking: -0.02, slant: 8 },
    {
      font: "impact",
      fill: tC.lemon,
      caps: "upper",
      ...ol([tC.red, 0.05]),
      ...sh(1, 0.1, 0, tC.black, 50),
    },
    an("stamp/0.4/all", "blowUp/0.35/all", "buzz"),
  );
  T1(
    "socGlitch",
    "Broken signal",
    c,
    "red and blue edges",
    "Not normal",
    { size: 168, lead: 0.96, boxw: 0.6, tracking: -0.03 },
    { caps: "upper" },
    an("glitchIn/0.7/all", "glitchOut/0.45/all", "glitch"),
  );
  T1(
    "socBrush",
    "On a brush stroke",
    c,
    "paint behind the words",
    "Hand made",
    { size: 148, rot: -4, tracking: -0.02 },
    { fill: tC.white, ...bg("brush", tC.tomato, 0.5, 0.34, 0) },
    an("wipeIn/0.6/all", "wipeOut/0.4/all"),
  );
  T1(
    "socWave",
    "Dancing letters",
    c,
    "moves like a wave",
    "Happy Friday",
    { size: 150, lead: 1, tracking: 0, boxw: 0.7 },
    { two: true, fill: tC.sun, fill2: tC.tomato, ...ol([tC.cream, 0.05]), ...sh(0.45, 0.08, 0.06) },
    an("waveIn/1/letter/0.8", "fadeOut/0.3", "wave"),
  );
  T1(
    "socSlice",
    "Cut in two",
    c,
    "halves slide together",
    "Look twice",
    { size: 200, caps: "upper", lead: 0.95, tracking: -0.04, boxw: 0.6 },
    { caps: "upper", fill: tC.ice, ...sh(0.5, 0.02, 0.1) },
    an("sliceIn/0.6/all", "sliceOut/0.5/all"),
  );
}

{
  const c = "Editorial";
  T1(
    "edMix",
    "Roman and italic",
    c,
    "magazine cover",
    "The art of\nkeeping things",
    { size: 128, lead: 1.06, tracking: -0.025 },
    { font: "times", weight: 400, ...hi([3], tC.sand, { ital: true }), ...sh(0.45, 0.02, 0.24) },
    an("rise/0.9/line/0.5", "fadeOut/0.5"),
  );
  T1(
    "edIssue",
    "Issue and title",
    c,
    "small line, big line",
    "Number 00\nWinter\ntable",
    { size: 220, lead: 0.92, tracking: -0.04 },
    {
      font: "georgia",
      weight: 400,
      align: "left",
      fill: tC.cream,
      para: [
        { size: 0.16, font: "archivo", weight: 600, track: 0.1, caps: "upper" },
        { size: 1, gap: 0.1 },
        { size: 1, ital: true },
      ],
      ...sh(0.35, 0.02, 0.2),
    },
    an("maskUp/1/line/0.6", "fadeOut/0.5"),
  );
  T1(
    "edDrop",
    "Large first letter",
    c,
    "story opening",
    "A\nmorning at\nthe workshop",
    { size: 104, lead: 1.06 },
    {
      font: "times",
      weight: 400,
      align: "left",
      para: [{ size: 3, fill: tC.clay, weight: 700 }, { size: 1, gap: 0.05 }, { size: 1 }],
      ...sh(0.4, 0.02, 0.22),
    },
    an("blurIn/1/line/0.6", "blurOut/0.5/line"),
  );
  T1(
    "edRule",
    "Between two lines",
    c,
    "like a menu",
    "Soup of the day",
    { size: 92 },
    { font: "times", weight: 400, ital: true, fill: tC.brown, ...bg("box", tC.cream, 0.7, 0.6, 0) },
    an("wipeIn/0.8/all", "fadeOut/0.4"),
  );
  T1(
    "edWide",
    "Wide serif capitals",
    c,
    "like an old house",
    "Maison\nyour name",
    { size: 112, tracking: 0.16, lead: 1.2 },
    {
      font: "times",
      caps: "upper",
      weight: 400,
      fill: tC.sand,
      para: [{ size: 1 }, { size: 0.36, track: 0.16, gap: 0.14 }],
      ...sh(0.45, 0.02, 0.28),
    },
    an("trackIn/1.4/letter/1", "fadeOut/0.6"),
  );
  T1(
    "edAmp",
    "Salt & something",
    c,
    "one large sign",
    "this\n&\nthat",
    { size: 120, lead: 0.96 },
    {
      font: "georgia",
      weight: 400,
      ital: true,
      fill: tC.paper,
      para: [{ size: 1 }, { size: 2.3, fill: tC.sun }, { size: 1 }],
      ...sh(0.4, 0.02, 0.24),
    },
    an("fade/1", "fadeOut/0.5"),
  );
  T1(
    "edLead",
    "A full sentence",
    c,
    "for slow shots",
    "Say in one calm\nsentence how you\nmake it, and why.",
    { size: 70, lead: 1.34 },
    {
      font: "georgia",
      weight: 400,
      align: "left",
      ...hi([2, 3, 4], tC.white, { ital: true, kind: "squig", c: tC.sun }),
      ...sh(0.55, 0.02, 0.3),
    },
    an("fade/1.4/line", "fadeOut/0.5"),
  );
}

{
  const c = "Handwritten";
  T1(
    "handNote",
    "Note by hand",
    c,
    "writes itself",
    "made with\nour own hands",
    { size: 110, rot: -4, lead: 1.24 },
    { font: "script", weight: 400, fill: tC.paper, ...sh(0.55, 0.03, 0.16) },
    an("type/1.4", "fadeOut/0.3"),
  );
  T1(
    "handUnder",
    "Underlined twice",
    c,
    "pen line under it",
    "the good one",
    { size: 132, rot: -3 },
    {
      font: "script",
      weight: 700,
      fill: tC.lemon,
      ...hi([1, 2], tC.lemon, { kind: "under2", c: tC.tomato }),
      ...sh(0.5, 0.03, 0.14),
    },
    an("wipeIn/0.8/all", "fadeOut/0.3"),
  );
  T1(
    "handBrush",
    "Brush lettering",
    c,
    "thick and quick",
    "So fresh",
    { size: 260, rot: -7, tracking: -0.01, lead: 0.9 },
    { font: "brush", weight: 400, fill: tC.white, ...sh(0.5, 0.03, 0.14) },
    an("wipeIn/0.7/all", "wipeOut/0.4/all"),
  );
  T1(
    "handPaper",
    "Scrap of paper",
    c,
    "taped to the picture",
    "Don't forget:\nbring a bag",
    { size: 82, rot: 3, lead: 1.3 },
    {
      font: "script",
      weight: 400,
      fill: tC.navy,
      ...bg("box", "#fff7c2", 0.6, 0.6, 0),
      ...hi([3, 4], tC.red, {}),
    },
    an("drop/0.6/all", "fallOff/0.5/all", "sway/0.4"),
  );
  TS("handPoint", "This one!", c, "arrow with a loop", {}, [
    tw(
      "this one!",
      -130,
      -140,
      { size: 124, rot: -8 },
      { font: "script", weight: 700, fill: tC.white, ...sh(0.55, 0.03, 0.14) },
      an("pop/0.5/all", "fadeOut/0.25"),
    ),
    ts(
      "arrowLoop",
      80,
      110,
      420,
      270,
      { line: tC.white, width: 14, draw: 0.9 },
      { rot: 22, wait: 0.35, anim: an(null, "fadeOut/0.25") },
    ),
  ]);
  T1(
    "handCross",
    "Crossed out",
    c,
    "said, then corrected",
    "perfect\ngood enough, by hand",
    { size: 130, rot: -2, lead: 1.1 },
    {
      font: "script",
      weight: 400,
      para: [
        { size: 1, fill: tC.grey },
        { size: 0.62, weight: 700, gap: 0.2, fill: tC.mint },
      ],
      ...hi([0], tC.grey, { kind: "strike", c: tC.red }),
      ...sh(0.55, 0.03, 0.14),
    },
    an("type/1.5", "fadeOut/0.3"),
  );
}

{
  const c = "Retro";
  T1(
    "retShadow",
    "Seventies stripes",
    c,
    "three colours behind",
    "Good days",
    { size: 200, lead: 0.92, tracking: -0.02, boxw: 0.6 },
    {
      font: "arialblack",
      weight: 900,
      fill: tC.cream,
      shadows: [
        { on: true, c: "#c8553d", op: 1, dist: 0.055, ang: 45, soft: 0 },
        { on: true, c: "#ffb703", op: 1, dist: 0.11, ang: 45, soft: 0 },
      ],
      depth: { on: true, c: "#7a2e1d", len: 0.16, ang: 45 },
    },
    an("leanIn/0.8/line/0.6", "fadeOut/0.3"),
  );
  T1(
    "retScreen",
    "Green screen",
    c,
    "old computer",
    "> hello\n> what do you need?",
    { size: 74, lead: 1.5 },
    {
      font: "courier",
      weight: 700,
      align: "left",
      fill: "#7dffb0",
      ...bg("box", "#061a0e", 0.7, 0.6, 0.08),
    },
    an("type/1.3", "untype/0.5"),
  );
  T1(
    "retPrice",
    "Supermarket sign",
    c,
    "red on yellow",
    "SPECIAL\n00 EUR\na piece",
    { size: 220, lead: 0.94, tracking: -0.02 },
    {
      font: "impact",
      fill: tC.red,
      para: [
        {
          size: 0.34,
          fill: tC.lemon,
          track: 0.06,
          bg: { kind: "box", c: tC.red, full: 0.2, py: 0.22, round: 0 },
        },
        { size: 1, gap: 0.22 },
        { size: 0.28, fill: tC.black, gap: 0.02 },
      ],
      ...bg("box", tC.lemon, 0.2, 0.16, 0),
    },
    an("slideD/0.6/all", "outU/0.45/all"),
  );
  T1(
    "retFilm",
    "Silent film card",
    c,
    "white on black",
    "Meanwhile,\nback at the shop…",
    { size: 84, lead: 1.3 },
    { font: "times", ital: true, weight: 400, fill: tC.cream, ...bg("box", "#0b0b0b", 1, 0.9, 0) },
    an("fade/0.6", "fadeOut/0.5", "flicker/0.7"),
  );
  T1(
    "retSticker",
    "Fruit sticker",
    c,
    "oval and bent",
    "First pick of the day",
    { size: 76, curve: 210, tracking: 0.04, boxw: 1.2 },
    {
      font: "trebuchet",
      weight: 700,
      caps: "upper",
      fill: tC.cream,
      ...bg("line", tC.leaf, 0.3, 0.38, 1),
    },
    an("spinIn/0.8/all", "popOut/0.3/all"),
  );
  T1(
    "retPixel",
    "Type in blocks",
    c,
    "like a till receipt",
    "TOTAL    00 EUR\nTHANK YOU",
    { size: 62, lead: 1.5 },
    { font: "courier", weight: 700, fill: tC.black, ...bg("box", tC.white, 0.8, 0.7, 0) },
    an("maskDown/0.9/line/0.3", "fadeOut/0.3"),
  );
  T1(
    "retPoster",
    "Travel poster",
    c,
    "sun and sea colours",
    "Visit\nour little shop",
    { size: 210, lead: 0.96, tracking: 0 },
    {
      font: "georgia",
      weight: 700,
      two: true,
      fill: "#ffd166",
      fill2: "#ef6351",
      para: [{ size: 1 }, { size: 0.4, fill: tC.cream, gap: 0.1 }],
      ...ol(["#14213d", 0.045]),
      ...sh(0.7, 0.05, 0, "#14213d", 60),
    },
    an("squashIn/0.8/line/0.5", "fadeOut/0.3"),
  );
}

{
  const c = "Labels and arrows";
  TS("labLine", "Label on a line", c, "points at a detail", {}, [
    ts(
      "callout",
      -60,
      60,
      480,
      250,
      { line: tC.white, fill: tC.green },
      { anim: an(null, "fadeOut/0.25") },
    ),
    tw(
      "Look at the seam",
      120,
      -106,
      { size: 48, wait: 0.45, boxw: 1 },
      { weight: 700, ...sh(0.6) },
      an("wipeIn/0.4/all", "fadeOut/0.2"),
    ),
  ]);
  TS("labHand", "Arrow by hand", c, "look at this part", {}, [
    tw(
      "look here",
      -150,
      -120,
      { size: 92, rot: -6 },
      { font: "script", weight: 700, ...sh(0.55) },
      an("type/0.5", "fadeOut/0.2"),
    ),
    ts(
      "arrowInk",
      90,
      70,
      330,
      250,
      { line: tC.white, width: 15 },
      { wait: 0.4, anim: an(null, "fadeOut/0.25") },
    ),
  ]);
  TS("labRing", "Ring and a word", c, "circle round the part", {}, [
    ts(
      "scribble",
      0,
      60,
      420,
      330,
      { line: tC.tomato, width: 15, draw: 0.7 },
      { anim: an(null, "fadeOut/0.25") },
    ),
    tw(
      "this bit",
      190,
      -170,
      { size: 74, rot: 4, wait: 0.5 },
      { font: "trebuchet", weight: 700, ...bg("box", tC.tomato, 0.36, 0.26, 0.3) },
      an("pop/0.4/all", "popOut/0.25/all"),
    ),
  ]);
  TS("labSpot", "Spot you can tap", c, "plus sign and a card", {}, [
    ts("hotspot", -190, 0, 130, 130, {}, { anim: an("pop/0.4", "popOut/0.25") }),
    tw(
      "What it's made of\nand why it matters",
      -72,
      0,
      { left: true, size: 46, wait: 0.3, lead: 1.26 },
      {
        align: "left",
        fill: tC.ink,
        para: [
          { size: 1, weight: 800 },
          { size: 0.78, weight: 500 },
        ],
        ...bg("box", tC.white, 0.6, 0.56, 0.16),
      },
      an("unfold/0.5/all", "popOut/0.25/all"),
    ),
  ]);
  TS("labSize", "Measured", c, "put your size in", {}, [
    ts("measure", 0, 0, 620, 96, { label: "00 cm", draw: 0.6 }, { anim: an(null, "fadeOut/0.25") }),
    tw(
      "fits most shelves",
      0,
      88,
      { size: 46, wait: 0.5 },
      { weight: 600, ...sh(0.6) },
      an("rise/0.4/all", "fadeOut/0.2"),
    ),
  ]);
  T1(
    "labPill",
    "Small tag",
    c,
    "stick it on anything",
    "New colour",
    { size: 46 },
    { weight: 700, fill: tC.ink, ...bg("box", tC.mint, 0.6, 0.48, 1) },
    an("pop/0.4/all", "popOut/0.25/all"),
  );
  TS("labPrice", "Price on the product", c, "hanging tag", {}, [
    ts(
      "tag",
      0,
      0,
      440,
      200,
      { label: "00 EUR", fill: tC.sun },
      { rot: -6, anim: an("swingIn/0.9", "fallOff/0.45") },
    ),
  ]);
  TS("labBrace", "All of this", c, "bracket round a group", {}, [
    ts(
      "brace",
      -150,
      0,
      90,
      440,
      { line: tC.lemon, width: 13 },
      { flipX: true, anim: an(null, "fadeOut/0.25") },
    ),
    tw(
      "all of this\nin one box",
      -80,
      0,
      { left: true, size: 74, wait: 0.45, lead: 1.14, tracking: -0.02 },
      { align: "left", ...sh(0.55) },
      an("slideR/0.01/line", "fadeOut/0.25"),
    ),
  ]);
}

{
  const c = "Chapters";
  TS("chapNumber", "Chapter one", c, "line across", {}, [
    ts(
      "line",
      0,
      0,
      760,
      8,
      { width: 4, line: tC.paper, draw: 0.7 },
      { anim: an(null, "fadeOut/0.3") },
    ),
    tw(
      "Part one",
      0,
      -50,
      { size: 44, wait: 0.3, tracking: 0.08 },
      { weight: 500, fill: tC.paper, ...sh(0.5) },
      an("maskUp/0.5/all", "fadeOut/0.25"),
    ),
    tw(
      "The cut",
      0,
      82,
      { size: 124, wait: 0.4, tracking: -0.03 },
      { fill: tC.paper, ...sh(0.5) },
      an("maskDown/0.6/all", "fadeOut/0.25"),
    ),
  ]);
  T1(
    "chapBlock",
    "Number on a block",
    c,
    "fills the corner",
    "2",
    { size: 420, x: -0.24, y: -0.24, tracking: -0.04 },
    { fill: tC.lav, ...bg("box", tC.lilac, 0.28, 0.16, 0.06) },
    an("slideL/0.55/all", "outL/0.45/all"),
  );
  T1(
    "chapTime",
    "Time of day",
    c,
    "documentary",
    "06:00\nThe oven goes on",
    { size: 130, x: 0, tracking: -0.02 },
    {
      align: "left",
      font: "courier",
      weight: 700,
      para: [{ size: 1 }, { size: 0.42, font: "archivo", weight: 600, gap: 0.24, fill: tC.sun }],
      ...sh(0.5),
    },
    an("decode/0.9/letter/0.6", "fadeOut/0.35"),
  );
  T1(
    "chapPlace",
    "Where we are",
    c,
    "white strip",
    "The back room",
    { size: 64, x: -0.18, y: 0.3, tracking: -0.01 },
    { fill: tC.black, weight: 700, ...bg("box", tC.white, 0.5, 0.38, 0) },
    an("barIn/0.7/all", "barOut/0.5/all"),
  );
  T1(
    "chapRoman",
    "Roman number",
    c,
    "serif and centred",
    "III\nFinishing",
    { size: 250, lead: 1 },
    {
      font: "times",
      weight: 400,
      fill: tC.sand,
      para: [
        { size: 1, track: 0.06 },
        { size: 0.36, ital: true, gap: 0.06 },
      ],
      ...sh(0.45, 0.02, 0.22),
    },
    an("fade/0.8/line", "fadeOut/0.5"),
  );
}

{
  const c = "End cards";
  TS("endShop", "Name, web address, button", c, "fills the last seconds", {}, [
    ts(
      "box",
      0,
      0,
      1080,
      1920,
      { fill: tC.leaf, round: 0 },
      { anim: an("slideU/0.6", "fadeOut/0.3"), over: true },
    ),
    tw(
      "Your shop",
      0,
      -120,
      { size: 168, wait: 0.35, tracking: -0.045 },
      { fill: tC.paper },
      an("maskUp/0.7/word/0.6", "fadeOut/0.3"),
    ),
    tw(
      "yourshop.com",
      0,
      10,
      { size: 56, wait: 0.55 },
      { weight: 500, fill: tC.mint },
      an("fade/0.5", "fadeOut/0.3"),
    ),
    tw(
      "Order today",
      0,
      190,
      { size: 60, wait: 0.8 },
      { weight: 700, fill: tC.ink, ...bg("box", tC.mint, 0.8, 0.52, 1) },
      an("pop/0.45/all", "fadeOut/0.3", "pulse/0.6"),
    ),
  ]);
  TS("endThanks", "Thank you", c, "warm and short", {}, [
    ts(
      "box",
      0,
      0,
      1080,
      1920,
      { fill: tC.cream, round: 0 },
      { anim: an("fade/0.4", "fadeOut/0.3"), over: true },
    ),
    tw(
      "Thank you\nfor watching",
      0,
      -40,
      { size: 138, wait: 0.25, lead: 1.08 },
      { font: "georgia", weight: 400, ital: true, fill: tC.brown },
      an("blurIn/0.9/line/0.6", "fadeOut/0.3"),
    ),
    ts(
      "under1",
      0,
      140,
      420,
      40,
      { line: tC.tomato, width: 14 },
      { wait: 0.8, anim: an(null, "fadeOut/0.3") },
    ),
  ]);
  TS("endHours", "Opening hours", c, "fill in your times", {}, [
    ts(
      "box",
      0,
      0,
      860,
      720,
      { fill: tC.navy, round: 0.06 },
      { anim: an("pop/0.5", "popOut/0.3") },
    ),
    tw(
      "Come and see us\nMon to Fri   00:00 to 00:00\nSat   00:00 to 00:00\nYour street 0, your town",
      0,
      0,
      { size: 104, wait: 0.25, boxw: 1, lead: 1.1, tracking: -0.02 },
      {
        align: "left",
        para: [
          { size: 0.92, fill: tC.sun },
          { size: 0.44, weight: 500, gap: 0.5, fill: tC.ice },
          { size: 0.44, weight: 500, gap: 0.16, fill: tC.ice },
          { size: 0.44, weight: 700, gap: 0.5, fill: tC.white },
        ],
      },
      an("rise/0.9/line/0.5", "fadeOut/0.25"),
    ),
  ]);
  TS("endNext", "What comes next", c, "two frames for videos", {}, [
    tw(
      "Watch next",
      0,
      -560,
      { size: 96, tracking: -0.03 },
      { ...sh(0.5) },
      an("rise/0.5/word", "fadeOut/0.3"),
    ),
    ts(
      "corners",
      0,
      -230,
      760,
      430,
      { line: tC.white, width: 10 },
      { wait: 0.15, anim: an(null, "fadeOut/0.3") },
    ),
    ts(
      "corners",
      0,
      290,
      760,
      430,
      { line: tC.white, width: 10 },
      { wait: 0.3, anim: an(null, "fadeOut/0.3") },
    ),
  ]);
  T1(
    "endLogo",
    "Name only",
    c,
    "last thing they see",
    "your shop\nyourshop.com",
    { size: 140, tracking: -0.05 },
    {
      para: [{ size: 1 }, { size: 0.3, weight: 500, track: 0.06, gap: 0.16 }],
      ...sh(0.45, 0.02, 0.24),
    },
    an("settle/0.9/all", "fadeOut/0.5", "creep"),
  );
  TS("endSocial", "Where to find us", c, "three plain lines", {}, [
    ts("bag", 0, -300, 190, 210, { fill: tC.mint }, { anim: an("drop/0.5", "fadeOut/0.25") }),
    tw(
      "yourshop.com\n@yourshop\nYour street 0",
      0,
      20,
      { size: 84, wait: 0.25, lead: 1.5, tracking: -0.02 },
      { weight: 700, ...sh(0.5) },
      an("maskUp/0.9/line/0.4", "fadeOut/0.3"),
    ),
  ]);
}

{
  const c = "Credits";
  T1(
    "credRoll",
    "Rolling credits",
    c,
    "moves up the whole time",
    "Made by\nYour name\n \nFilmed in\nYour town\n \nMusic\nName of the track\n \nThank you to\nevery single customer",
    { size: 76, roll: "up", dur: 8, lead: 1.34, boxw: 1 },
    {
      weight: 700,
      para: [0, 3, 6, 9].reduce(
        (a, i) => ((a[i] = { size: 0.56, weight: 500, fill: tC.grey }), a),
        Array.from({ length: 11 }, () => ({ size: 1 })),
      ),
      ...sh(0.6),
    },
    {},
  );
  T1(
    "credCrawl",
    "News line",
    c,
    "runs along the bottom",
    "Your shop is open today · New things on the shelf · Come and say hello",
    { size: 54, y: 0.4, roll: "left", dur: 8, boxw: 3 },
    { weight: 600, ...bg("box", tC.red, 6, 0.44, 0) },
    {},
  );
  T1(
    "credTwo",
    "Two roles",
    c,
    "left and right",
    "Words     Your name\nPictures     Your name\nHands     Your name",
    { size: 54, lead: 1.7, boxw: 1 },
    {
      font: "georgia",
      weight: 400,
      align: "center",
      ...hi([0, 3, 6], tC.sand, { ital: true }),
      ...sh(0.6, 0.02, 0.3),
    },
    an("fade/1.4/line", "fadeOut/0.5"),
  );
  T1(
    "credSmall",
    "Small print",
    c,
    "music and permissions",
    "Music: name of the track, by its maker\nFilmed at our own shop",
    { size: 30, y: 0.42, lead: 1.4, boxw: 1 },
    { weight: 500, ...sh(0.7, 0.02, 0.4) },
    an("fade/0.5", "fadeOut/0.5"),
  );
}

/* ── Captions: how they look. cap says what happens to the word being said:
   mode all | one | build, fill (its colour), done / ahead (colours before and after), rest (how much the others show), bg, glide, pop, scale, sweep. ── */
const TXT_CAPS = {};
const txtCapS = (id, name, cat, sub, geo, style, cap) =>
  (TXT_CAPS[id] = {
    id,
    name,
    cat,
    sub,
    geo,
    style: { ...style, cap: { mode: "all", fill: "", scale: 1, rest: 1, pop: "none", ...cap } },
  });
{
  const Q = txtCapS,
    w8 = { weight: 800 };
  Q(
    "clean",
    "Clean white",
    "Calm",
    "nothing moves",
    { size: 66, per: 6 },
    { weight: 700, ...sh(0.7, 0.03, 0.2) },
    {},
  );
  Q(
    "film",
    "Film strip",
    "Calm",
    "dark strip behind",
    { size: 52, per: 8, lead: 1.36 },
    { weight: 500, ...bg("line", tC.black, 0.42, 0.34, 0.14, 0.78) },
    {},
  );
  Q(
    "dim",
    "Others step back",
    "Calm",
    "spoken word is bright",
    { size: 70, per: 5 },
    { weight: 700, ...sh(0.6, 0.03, 0.22) },
    { rest: 0.42 },
  );
  Q(
    "serif",
    "Quiet serif",
    "Calm",
    "fades in word by word",
    { size: 74, per: 5, lead: 1.2 },
    { font: "georgia", weight: 400, ...sh(0.6, 0.02, 0.28) },
    { mode: "build", pop: "blur", take: 0.35 },
  );
  Q(
    "paper",
    "On paper",
    "Calm",
    "brown on cream",
    { size: 56, per: 6, lead: 1.46 },
    { font: "georgia", weight: 400, fill: "#9a7f6d", ...bg("line", tC.cream, 0.5, 0.4, 0.12) },
    { fill: tC.brown },
  );
  Q(
    "small",
    "Small and low",
    "Calm",
    "for slow pictures",
    { size: 40, per: 9, y: 0.33 },
    { weight: 500, ...sh(0.75, 0.03, 0.3) },
    {},
  );
  Q(
    "green",
    "Green word",
    "Word by word",
    "colour on the spoken word",
    { size: 82, per: 4, tracking: -0.02 },
    { ...w8, ...sh(0.65, 0.03, 0.16) },
    { fill: tC.mint },
  );
  Q(
    "glide",
    "Sliding box",
    "Word by word",
    "a box glides along",
    { size: 76, per: 4, lead: 1.4, tracking: -0.01 },
    { ...w8, ...sh(0.5, 0.03, 0.16) },
    { glide: true, fill: tC.ink, bg: { kind: "box", c: tC.mint, px: 0.18, py: 0.2, round: 0.3 } },
  );
  Q(
    "marker",
    "Marker",
    "Word by word",
    "marker on each word",
    { size: 78, per: 4, lead: 1.3, tracking: -0.02 },
    { ...w8, ...sh(0.45, 0.03, 0.16) },
    { fill: tC.black, bg: { kind: "mark", c: tC.lemon, px: 0.07, py: 0.14, round: 0 } },
  );
  Q(
    "under",
    "Running underline",
    "Word by word",
    "a line under each word",
    { size: 76, per: 4, lead: 1.34 },
    { weight: 700, ...sh(0.6, 0.03, 0.2) },
    { glide: true, fill: tC.sun, bg: { kind: "under", c: tC.sun, px: 0, py: 0.18, round: 0 } },
  );
  Q(
    "jump",
    "Jumping word",
    "Word by word",
    "the spoken word hops",
    { size: 84, per: 4, tracking: -0.01 },
    { font: "trebuchet", weight: 700, ...ol([tC.ink, 0.075]) },
    { fill: tC.sun, pop: "jump", scale: 1.08 },
  );
  Q(
    "brushed",
    "Painted word",
    "Word by word",
    "brush stroke behind",
    { size: 80, per: 3, lead: 1.4 },
    { ...w8, ...sh(0.5, 0.03, 0.16) },
    { bg: { kind: "brush", c: tC.tomato, px: 0.2, py: 0.16, round: 0 } },
  );
  Q(
    "hollow",
    "Hollow, then full",
    "Word by word",
    "fills when it's said",
    { size: 96, per: 3, tracking: 0 },
    { ...w8, caps: "upper", hollow: true, ...sh(0.6, 0.02, 0.14) },
    { solid: true },
  );
  Q(
    "duo",
    "Two-colour word",
    "Word by word",
    "sunrise colours",
    { size: 88, per: 3, tracking: -0.02 },
    { font: "arialblack", weight: 900, ...ol([tC.black, 0.06]) },
    { fill: "#ffe14d", two: true, fill2: "#ff5a3c", scale: 1.06, pop: "pop" },
  );
  Q(
    "sing",
    "Karaoke, yellow",
    "Karaoke",
    "colour runs through",
    { size: 78, per: 5, tracking: -0.01 },
    { ...w8, ...ol([tC.black, 0.065]) },
    { sweep: true, fill: tC.lemon, done: tC.lemon, ahead: "#ffffff" },
  );
  Q(
    "singGreen",
    "Karaoke, green on dark",
    "Karaoke",
    "on a soft box",
    { size: 62, per: 6, lead: 1.34 },
    { weight: 700, ...bg("box", tC.ink, 0.6, 0.5, 0.24, 0.86) },
    { sweep: true, fill: tC.mint, done: tC.mint, ahead: "#7f9589" },
  );
  Q(
    "singPink",
    "Karaoke, party",
    "Karaoke",
    "pink edge, white fill",
    { size: 92, per: 4 },
    { font: "arialblack", weight: 900, ...ol([tC.berry, 0.07], [tC.white, 0.11]) },
    { sweep: true, fill: "#ff8fb3", done: "#ff8fb3", ahead: "#ffffff" },
  );
  Q(
    "one",
    "One at a time",
    "One word",
    "big, in the middle",
    { size: 170, per: 1, y: 0.06, tracking: -0.04 },
    { ...w8, ...sh(0.55, 0.02, 0.14) },
    { mode: "one", pop: "pop" },
  );
  Q(
    "oneBox",
    "One, in a yellow box",
    "One word",
    "tips left and right",
    { size: 128, per: 1, y: 0.1, tracking: -0.03 },
    { ...w8, fill: tC.black, ...bg("box", tC.lemon, 0.34, 0.26, 0.14) },
    { mode: "one", pop: "tilt" },
  );
  Q(
    "oneLoud",
    "One, slammed down",
    "One word",
    "heavy capitals",
    { size: 230, per: 1, y: 0.04 },
    { font: "impact", caps: "upper", ...ol([tC.black, 0.04]), ...sh(0.5, 0.06, 0.02) },
    { mode: "one", pop: "slam" },
  );
  Q(
    "oneSerif",
    "One, in italics",
    "One word",
    "soft, like a thought",
    { size: 150, per: 1, y: 0.1 },
    { font: "georgia", ital: true, weight: 400, fill: tC.cream, ...sh(0.5, 0.02, 0.24) },
    { mode: "one", pop: "blur", take: 0.25 },
  );
  Q(
    "oneDeep",
    "One, solid letters",
    "One word",
    "3D and sunny",
    { size: 180, per: 1, y: 0.06 },
    { ...w8, caps: "upper", fill: tC.sun, depth: { on: true, c: "#b23a1e", len: 0.11, ang: 60 } },
    { mode: "one", pop: "pop" },
  );
  Q(
    "build",
    "Builds as you speak",
    "Builds up",
    "words land one by one",
    { size: 90, per: 5, tracking: -0.03, lead: 1.02 },
    { ...w8, ...sh(0.55, 0.03, 0.16) },
    { mode: "build", pop: "pop" },
  );
  Q(
    "buildUp",
    "Rises as you speak",
    "Builds up",
    "the newest in green",
    { size: 84, per: 6, tracking: -0.02, lead: 1.1 },
    { weight: 700, align: "left", ...sh(0.55, 0.03, 0.18) },
    { mode: "build", pop: "rise", fill: tC.mint, take: 0.25 },
  );
  Q(
    "buildStack",
    "Stacked blocks",
    "Builds up",
    "fills the width",
    { size: 110, per: 4, boxw: 0.62, lead: 0.96 },
    { font: "impact", fit: true, caps: "upper", ...ol([tC.black, 0.035]), ...sh(0.4, 0.04, 0.02) },
    { mode: "build", pop: "slam", fill: tC.lemon },
  );
  Q(
    "type",
    "Typed out",
    "Builds up",
    "old typewriter",
    { size: 60, per: 7, lead: 1.4 },
    {
      font: "courier",
      weight: 700,
      fill: "#eafff2",
      ...bg("line", "#07160d", 0.4, 0.3, 0.06, 0.88),
    },
    { mode: "build", take: 0.01 },
  );
  Q(
    "bubble",
    "In a speech bubble",
    "Playful",
    "lilac, yellow word",
    { size: 62, per: 6, lead: 1.24 },
    { weight: 700, ...bg("bubble", tC.lilac, 0.6, 0.5, 0.4) },
    { fill: tC.lemon },
  );
  Q(
    "cut",
    "Cut-out boxes",
    "Playful",
    "every word a scrap",
    { size: 84, per: 3, lead: 1.5, tracking: -0.02 },
    { ...w8, fill: tC.white, ...bg("word", tC.black, 0.18, 0.2, 0) },
    { fill: tC.mint, pop: "tilt", scale: 1.05 },
  );
  Q(
    "hand",
    "Handwritten",
    "Playful",
    "as if noted down",
    { size: 74, per: 5, lead: 1.3 },
    { font: "script", weight: 700, fill: tC.paper, ...sh(0.6, 0.03, 0.14) },
    { mode: "build", pop: "rise", fill: tC.lemon },
  );
  Q(
    "sport",
    "Sport plate",
    "Playful",
    "fast and slanted",
    { size: 82, per: 3, lead: 1.5 },
    { ...w8, slant: 10, caps: "upper", ...bg("slant", tC.sky, 0.3, 0.22, 0) },
    { fill: tC.sun, pop: "pop" },
  );
  Q(
    "outline",
    "Loud capitals",
    "Playful",
    "red word, black edge",
    { size: 104, per: 3 },
    { font: "impact", caps: "upper", ...ol([tC.black, 0.065]) },
    { fill: "#ff4b3a", scale: 1.1, pop: "pop" },
  );
  Q(
    "news",
    "News strip",
    "Playful",
    "bar at the side",
    { size: 54, per: 8, lead: 1.24, x: -0.03 },
    { weight: 700, align: "left", fill: tC.ink, ...bg("box", tC.white, 0.5, 0.42, 0) },
    { fill: tC.red },
  );
}

/* ── Who says what when ────────────────────────────────────────────── */
const txtSplit = (s) => String(s).replace(/\s+/g, " ").trim().split(" ").filter(Boolean),
  txtWeight = (w) =>
    1.6 +
    txtLetters(w.replace(/[^\p{L}\p{N}]/gu, "")).length +
    (/[.!?…]["”']?$/.test(w) ? 4.5 : /[,;:–]$/.test(w) ? 2 : 0);
/** Shares a stretch of time (or several) out over words by their length. Gives [{w, t, d}] in seconds of the video. */
function txtSpread(words, spans) {
  const total = spans.reduce((n, [a, b]) => n + b - a, 0),
    W = words.map(txtWeight),
    sum = W.reduce((a, b) => a + b, 0) || 1;
  let run = 0;
  const at = (q) => {
    for (const [a, b] of spans) {
      if (q <= b - a + 1e-6) return a + q;
      q -= b - a;
    }
    return spans[spans.length - 1][1];
  };
  return words.map((w, i) => {
    const a = (run / sum) * total,
      say = W[i] - (/[.!?…,;:–]["”']?$/.test(w) ? 1.6 : 0);
    run += W[i];
    const t = at(a + 1e-5),
      e = at(Math.min(total, a + (say / sum) * total));
    return { w, t, d: Math.max(0.05, e > t ? e - t : 0.12) };
  });
}
/** Where someone speaks: recorded voices first, else the sound of the clips, as stretches louder than the quiet around them. */
function txtSpeech() {
  const voices = S.items.filter(
      (i) =>
        i.kind === "sound" &&
        !track(i.tr)?.mute &&
        src(i.src)?.wave &&
        (src(i.src).voice || src(i.src).bin === "Recorded"),
    ),
    list = voices.length ? voices : S.items.filter((i) => i.kind === "clip" && src(i.src)?.wave),
    out = [];
  for (const a of list) {
    const m = src(a.src),
      lv = [];
    for (let t = 0; t < a.dur; t += 0.04) {
      const f = a.kind === "clip" ? fileTime(a, t) : a.in + t;
      let p = 0;
      for (let k = -3; k <= 3; k++) p = Math.max(p, m.wave[Math.floor((f + k * 0.02) * 50)] || 0);
      lv.push(p);
    }
    const s = [...lv].sort((x, y) => x - y),
      lo = s[Math.floor(s.length * 0.15)] || 0,
      hi2 = s[Math.floor(s.length * 0.92)] || 0,
      cut = Math.max(0.02, lo + (hi2 - lo) * 0.22);
    if (hi2 < 0.03) continue;
    let on = null;
    lv.forEach((v, i) => {
      if (v > cut && on == null) on = i;
      if ((v <= cut || i === lv.length - 1) && on != null) {
        out.push([a.at + on * 0.04, a.at + Math.min(a.dur, (i + 1) * 0.04)]);
        on = null;
      }
    });
  }
  out.sort((a, b) => a[0] - b[0]);
  const L = [];
  for (const q of out) {
    const p = L[L.length - 1];
    if (p && q[0] - p[1] < 0.28) p[1] = Math.max(p[1], q[1]);
    else L.push([...q]);
  }
  return L.filter((q) => q[1] - q[0] > 0.12);
}
const txtClock = (s) => {
  const p = s.trim().replace(",", ".").split(":").map(Number);
  return p.reduce((a, b) => a * 60 + b, 0);
};
/** Reads the text of an .srt or .vtt file. Word times inside a .vtt are kept. Gives [{t, e, text, words}]. */
function txtReadSubs(s) {
  const out = [];
  for (const b of s
    .replace(/\r/g, "")
    .replace(/^\uFEFF/, "")
    .split(/\n\s*\n/)) {
    const L = b.split("\n"),
      i = L.findIndex((q) => q.includes("-->"));
    if (i < 0) continue;
    const [a, z] = L[i].split("-->"),
      t = txtClock(a),
      e = txtClock(z.trim().split(/\s/)[0]),
      raw = L.slice(i + 1).join("\n");
    if (!isFinite(t) || !isFinite(e) || e <= t) continue;
    let words = null;
    if (/<\d+:\d/.test(raw)) {
      words = [];
      let now = t;
      for (const q of raw.replace(/<\/?[a-z][^>]*>/gi, "").split(/(<[\d:.]+>)/))
        if (/^<[\d:.]+>$/.test(q)) now = txtClock(q.slice(1, -1));
        else for (const w of txtSplit(q)) words.push({ w, t: now });
      words.forEach((w, k) => (w.d = Math.max(0.05, (words[k + 1]?.t ?? e) - w.t)));
      for (let k = 1; k < words.length; k++) if (words[k].t === words[k - 1].t) words[k].d = 0.05;
    }
    const text = raw
      .replace(/<[^>]+>/g, "")
      .replace(/\{\\[^}]+\}/g, "")
      .trim();
    if (text)
      out.push({ t, e, text, words: words?.length ? words : txtSpread(txtSplit(text), [[t, e]]) });
  }
  return out;
}
const txtStamp = (t, dot = ",") => {
  const ms = Math.round(Math.max(0, t) * 1000);
  return (
    two(Math.floor(ms / 3600000)) +
    ":" +
    two(Math.floor(ms / 60000) % 60) +
    ":" +
    two(Math.floor(ms / 1000) % 60) +
    dot +
    String(ms % 1000).padStart(3, "0")
  );
};
const txtCapsNow = () =>
  S.items.filter((i) => i.kind === "text" && i.cap).sort((a, b) => a.at - b.at);
/** How wide an item's words are, in parts of its own size. */
const txtSpan = (it) =>
  txtLayout(it.id, it.text, txtFull(it), txtSizes(it, 0), S.w).w *
  (it.scale ?? 1) *
  Math.cos(((it.rot || 0) * Math.PI) / 180);
/** Gives an item new words. Times stay when the number of words stays, else they are shared out again. */
/** A title marks one word. In other words that is the same word when it is still there, or else the longest. */
function txtMark(it, was) {
  const w = it.style?.hi?.w,
    ws = txtSplit(it.text),
    old = txtSplit(was);
  if (!w?.length || ws.length === old.length) return;
  const kept = w.map((n) => ws.indexOf(old[n])).filter((n) => n >= 0),
    long = ws.reduce((a, q, i) => (txtLetters(q).length >= txtLetters(ws[a]).length ? i : a), 0);
  it.style.hi.w = kept.length ? [...new Set(kept)] : ws.length ? [long] : w;
}
function txtSetText(it, text) {
  const al = it.style?.align,
    pin = !it.words && (al === "left" || al === "right") && !it.keys?.x?.length,
    was = pin && txtSpan(it);
  const old = it.text;
  it.text = String(text);
  if (!it.words) txtMark(it, old);
  if (pin) it.x = (it.x ?? 0) + ((txtSpan(it) - was) / 2 / S.w) * (al === "left" ? 1 : -1);
  if (!it.words) return it;
  const ws = txtSplit(it.text);
  if (ws.length === it.words.length) ws.forEach((w, i) => (it.words[i].w = w));
  else it.words = ws.length ? txtSpread(ws, [[0, it.dur]]) : [];
  return it;
}
/** Cuts a run of timed words into captions. Sentences and waits always end one; inside a sentence the breaks that read best win: even lengths, after a comma, never one lost word or a loose "the". */
function txtChunk(words, per, letters) {
  const out = [],
    runs = [[]];
  words.forEach((w, i) => {
    const p = words[i - 1];
    if (p && (w.line !== p.line || /[.!?…]["”']?$/.test(p.w) || w.t - p.t - p.d > 0.7))
      runs.push([]);
    runs[runs.length - 1].push(w);
  });
  if (per <= 1) return words.map((w) => [w]);
  for (const R of runs) {
    const n = R.length,
      best = [0],
      from = [0],
      ideal = n / Math.ceil(n / per);
    for (let e = 1; e <= n; e++) {
      best[e] = 1e9;
      for (let a = e - 1; a >= 0 && e - a <= per + 1; a--) {
        const c = R.slice(a, e),
          len = c.reduce((q, w) => q + w.w.length + 1, 0);
        if (len > letters && e - a > 1) break;
        const last = c[c.length - 1].w,
          cost =
            best[a] +
            (e - a - ideal) ** 2 +
            (e - a > per ? 1.5 : 0) +
            (e - a === 1 && n > 1 && len < 9 ? 5 : 0) +
            (e < n ? (/[,;:–]$/.test(last) ? -1.6 : txtLetters(last).length <= 3 ? 1.3 : 0) : 0);
        if (cost < best[e]) {
          best[e] = cost;
          from[e] = a;
        }
      }
    }
    const cuts = [];
    for (let e = n; e > 0; e = from[e]) cuts.unshift(R.slice(from[e], e));
    out.push(...cuts.filter((c) => c.length));
  }
  return out;
}
function txtCapTrack() {
  let t = S.tracks.find((q) => q.cap && q.kind === "text");
  if (!t) {
    t = addTrack("text", "Captions");
    t.cap = true;
  }
  return t;
}
/** The size things need for this shape of video: presets are drawn for 1080 wide. */
const txtFit = () => clamp(Math.min(S.w / 1080, S.h / 1350), 0.5, 1.8);
function txtCapLook(it, id) {
  const C = TXT_CAPS[id];
  if (!C) throw new Error(T("No caption style called {1}", id));
  const { per, x, y, ...g } = C.geo;
  void per;
  it.style = copyOf(C.style);
  it.capStyle = id;
  for (const k of ["size", "tracking", "lead", "boxw"]) delete it[k];
  Object.assign(it, { size: 70, ...g });
  it.size = Math.round(it.size * txtFit());
  it.x = x ?? 0;
  it.y = y ?? 0.22;
  txtFull(it);
  return it;
}
const txtCapOpts = { text: "", over: "video", style: "green", per: 0, lines: 2, letters: 0 };

cmd(
  "caption.make",
  "Write captions from text. The words are spread over the speech or the video, or keep the times of an .srt or .vtt",
  {
    text: "s the words, or the whole text of an .srt or .vtt file",
    over: "s? speech, video, playhead, or shots (line 1 on shot 1, line 2 on shot 2); video when left out. A new line always starts a new caption",
    from: "n? first second",
    to: "n? last second",
    style: "s? caption style: " + Object.keys(TXT_CAPS).join(", "),
    per: "n? most words at once; the style decides when left out",
    lines: "n? 1 or 2 lines",
    keep: "b? true keeps the captions there are",
  },
  ({ text, over = "video", from, to, style = txtCapOpts.style, per, lines = 2, keep: stay }) => {
    if (!String(text || "").trim()) throw new Error(T("Type or paste the words first"));
    const C = TXT_CAPS[style];
    if (!C) throw new Error(T("No caption style called {1}", style));
    const subs = text.includes("-->") ? txtReadSubs(text) : null;
    if (subs && !subs.length) throw new Error(T("No captions found in that file"));
    let chunks;
    if (subs)
      chunks =
        per || C.geo.per === 1
          ? txtChunk(
              subs.flatMap((q) => q.words),
              per || 3,
              lines < 2 ? 20 : 38,
            )
          : subs.map((q) => Object.assign(q.words, { end: q.e }));
    else {
      const a = from ?? (over === "playhead" ? S.t : 0),
        b = to ?? length();
      if (b - a < 0.3) throw new Error(T("There's no video to put them on yet"));
      let spans = [[a, b]];
      if (over === "speech") {
        spans = txtSpeech()
          .map(([p, q]) => [Math.max(a, p), Math.min(b, q)])
          .filter(([p, q]) => q > p);
        if (!spans.length)
          throw new Error(
            T("No speech found in the sound. Spread them over the whole video instead"),
          );
      }
      const rows = String(text)
          .split(/\n+/)
          .map(txtSplit)
          .filter((q) => q.length),
        words = rows.flat(),
        rowOf = rows.flatMap((q, i) => q.map(() => i)),
        need = words.length * 0.16,
        room = spans.reduce((n, [p, q]) => n + q - p, 0);
      if (room < need) note(T("That's a lot of words for {1}. They go by fast", secs(room)));
      const shots =
        over === "shots" ? on(mainTrack().id).filter((q) => q.at > a - 0.02 && q.at < b - 0.2) : [];
      if (over === "shots" && !shots.length)
        throw new Error(T("There are no shots to put them on yet"));
      const timed =
        over === "shots"
          ? rows
              .slice(0, shots.length)
              .flatMap((q, i) =>
                txtSpread(q, [
                  [shots[i].at + 0.06, Math.min(b, shots[i].at + shots[i].dur) - 0.04],
                ]),
              )
          : txtSpread(words, spans);
      timed.forEach((w, i) => (w.line = rowOf[i]));
      if (over === "shots" && rows.length > shots.length)
        note(
          T(
            "{1} lines left over: there are only {2} shots",
            rows.length - shots.length,
            shots.length,
          ),
        );
      chunks = txtChunk(timed, per || Math.max(1, C.geo.per), lines < 2 ? 20 : 38);
      if (over === "shots")
        chunks.forEach((c, i) => {
          if (chunks[i + 1]?.[0].line !== c[0].line)
            c.end = shots[c[0].line].at + shots[c[0].line].dur - 0.02;
        });
    }
    if (!stay) S.items = S.items.filter((i) => !i.cap);
    const full2 = S.items.length && !subs ? length() : 1e9,
      tr = txtCapTrack(),
      made = [];
    chunks.forEach((c, i) => {
      const at = c[0].t,
        last = c[c.length - 1],
        next = chunks[i + 1]?.[0].t,
        end =
          c.end ?? (next != null && next - last.t - last.d < 0.35 ? next : last.t + last.d + 0.25),
        dur = Math.max(0.12, Math.min(end, next ?? full2, full2) - at),
        it = make("text", tr.id, at, dur, {
          text: c.map((w) => w.w).join(" "),
          cap: true,
          words: c.map((w) => ({ w: w.w, t: +(w.t - at).toFixed(3), d: +w.d.toFixed(3) })),
        });
      txtCapLook(it, style);
      if (lines < 2) it.boxw = 1.4;
      else if (S.h / S.w > 1.5) it.boxw = Math.min(it.boxw ?? 0.84, 0.7);
      made.push(it);
    });
    /* All captions stand on one line and share one size, clear of the buttons of the apps. */
    if (S.h / S.w > 1.5) {
      const E = made.map((i) => txtEdges([i])).filter(Boolean),
        r = Math.max(...E.map((e) => e.r)),
        k = r > 0.35 ? clamp(0.35 / r, 0.7, 1) : 1,
        low = Math.max(...E.map((e, n) => made[n].y + (e.b - made[n].y) * k)),
        by = low > TXT_FLOOR ? TXT_FLOOR - low : 0;
      for (const i of made) {
        if (k < 1) i.size = Math.round(i.size * k);
        i.y = +(i.y + by).toFixed(4);
      }
    }
    S.sel = [made[0].id];
    return made[0];
  },
  { label: "Captions" },
);
CMD["caption.make"].hidden = true;
cmd("caption.open", "Open the captions", {}, () => show("captions"), {
  menu: "Clip",
  label: "Captions",
  quiet: true,
});
cmd(
  "caption.style",
  "Give the captions another look",
  {
    style: "s " + Object.keys(TXT_CAPS).join(", "),
    id: "s? only this caption; all of them when left out",
  },
  ({ style, id }) => {
    const L = id ? [theId({ id })] : txtCapsNow();
    txtCapOpts.style = style;
    if (!TXT_CAPS[style]) throw new Error(T("No caption style called {1}", style));
    if (!L.length) throw new Error(T("There are no captions yet"));
    for (const i of L) {
      const y = i.capStyle ? i.y : null,
        x = i.x,
        was = TXT_CAPS[i.capStyle]?.geo;
      txtCapLook(i, style);
      if (y != null && was && Math.abs(y - (was.y ?? 0.22)) > 0.004) {
        i.y = y;
        i.x = x;
      }
      if (!i.words) i.words = txtSpread(txtSplit(i.text), [[0, i.dur]]);
    }
    return L[0];
  },
);
cmd(
  "caption.place",
  "Move all captions to another height",
  { y: "n -0.5 is the top of the picture, 0 the middle, 0.5 the bottom" },
  ({ y }) => {
    for (const i of txtCapsNow()) i.y = clamp(y, -0.5, 0.5);
    return txtCapsNow()[0];
  },
);
cmd(
  "caption.split",
  "Cut a caption in two",
  {
    id: "s? caption",
    word: "n? the second one starts at this word, counted from 1; the playhead or the middle when left out",
  },
  ({ id, word } = {}) => {
    const a = theId({ id });
    if (!a.words) a.words = txtSpread(txtSplit(a.text), [[0, a.dur]]);
    if (a.words.length < 2) throw new Error(T("One word can't be cut in two"));
    const l = S.t - a.at;
    let k =
      word != null
        ? word - 1
        : l > 0 && l < a.dur
          ? a.words.findIndex((w) => w.t > l)
          : Math.ceil(a.words.length / 2);
    k = clamp(k < 1 ? Math.ceil(a.words.length / 2) : Math.round(k), 1, a.words.length - 1);
    const cut = a.words[k].t,
      b = copyOf(a);
    b.id = nid("t");
    b.at = a.at + cut;
    b.dur = a.dur - cut;
    b.words = b.words.slice(k).map((w) => ({ ...w, t: w.t - cut }));
    b.text = b.words.map((w) => w.w).join(" ");
    a.words = a.words.slice(0, k);
    a.text = a.words.map((w) => w.w).join(" ");
    a.dur = cut;
    S.items.push(b);
    return b;
  },
);
cmd("caption.join", "Join a caption with the next one", { id: "s? caption" }, ({ id } = {}) => {
  const a = theId({ id }),
    b = on(a.tr).find((q) => q.at > a.at && q.kind === "text");
  if (!b) throw new Error(T("There's no caption after it"));
  const W = (q) => q.words || txtSpread(txtSplit(q.text), [[0, q.dur]]),
    d = b.at - a.at;
  a.words = [...W(a), ...W(b).map((w) => ({ ...w, t: w.t + d }))];
  a.text = a.words.map((w) => w.w).join(" ");
  a.dur = b.at + b.dur - a.at;
  S.items = S.items.filter((q) => q !== b);
  return a;
});
cmd(
  "caption.shift",
  "Move captions earlier or later",
  {
    by: "n seconds; less than 0 is earlier",
    id: "s? only this one; all when left out",
    from: "n? only those that start after this second",
  },
  ({ by, id, from }) => {
    const L = id ? [theId({ id })] : txtCapsNow().filter((i) => from == null || i.at >= from);
    if (!L.length) throw new Error(T("There are no captions yet"));
    const d = Math.max(by, -Math.min(...L.map((i) => i.at)));
    for (const i of L) i.at += d;
    return L[0];
  },
);
cmd("caption.clear", "Take all captions away", {}, () => {
  S.items = S.items.filter((i) => !i.cap);
  S.sel = S.sel.filter(item);
});
cmd(
  "captions.srt",
  "The captions as the text of an .srt file, or .vtt",
  { kind: "s? srt or vtt" },
  ({ kind } = {}) => {
    const L = txtCapsNow(),
      vtt = kind === "vtt";
    if (!L.length) throw new Error(T("There are no captions yet"));
    return (
      (vtt ? "WEBVTT\n\n" : "") +
      L.map(
        (i, n) =>
          `${vtt ? "" : n + 1 + "\n"}${txtStamp(i.at, vtt ? "." : ",")} --> ${txtStamp(i.at + i.dur, vtt ? "." : ",")}\n${i.text}\n`,
      ).join("\n")
    );
  },
  { quiet: true },
);
cmd(
  "text.replace",
  "Find words in every title and caption and change them",
  { find: "s what to look for", with: "s what to put there" },
  ({ find, with: w = "" }) => {
    if (!find) throw new Error(T("Say what to look for"));
    const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    let n = 0;
    for (const i of S.items)
      if (i.kind === "text" && re.test(i.text)) {
        re.lastIndex = 0;
        txtSetText(
          i,
          i.text.replace(re, () => (n++, w)),
        );
      }
    note(n === 1 ? T("1 place changed") : n ? T("{1} places changed", n) : T("Nothing says that"));
    return n;
  },
);

/* ── Adding and changing words and shapes ──────────────────────────── */
/** The editor's own font comes in parts, by letter: the one with ő and ű is only fetched for a text that has them. So it is asked for with the letters these words really use, and waited for. */
const lettersGot = new Set();
async function lettersIn(items, more = "") {
  const all = items.map((i) => `${i.text || ""}${i.style?.label || ""}`).join("") + more,
    need = [...new Set(all + all.toLocaleUpperCase() + all.toLocaleLowerCase())].filter(
      (c) => !lettersGot.has(c),
    );
  if (!need.length || !document.fonts?.load) return;
  await document.fonts.load("800 40px Archivo", need.join("")).then(
    () => need.forEach((c) => lettersGot.add(c)),
    () => {},
  );
}
/** Ready-made words in the person's language, as they are put in. Marks on words that it doesn't have go. */
function txtSaid(q) {
  const s = q.style;
  if (q.text) q.text = T(q.text);
  if (s?.label) s.label = T(s.label);
  if (q.text && s?.hi?.w) s.hi.w = s.hi.w.filter((n) => n < txtSplit(q.text).length);
  return q;
}
/** A ready-made title as plain parts: what they are, where, and when they start. What a person kept stays as they wrote it. */
function txtParts(P) {
  const m = P.make(),
    L = m.items || [{ ...m, x: 0, y: 0, dx: 0, dy: 0 }];
  return {
    m,
    parts: L.map((q) => ({
      kind: q.shape ? "shape" : "text",
      dx: 0,
      dy: 0,
      wait: 0,
      ...(P.kept ? q : txtSaid(q)),
    })),
  };
}
const TXT_TOP = [
  "size",
  "tracking",
  "lead",
  "boxw",
  "curve",
  "shown",
  "x",
  "y",
  "rot",
  "scale",
  "op",
  "blend",
  "sw",
  "sh",
  "value",
  "name",
  "flipX",
  "flipY",
];
/** Puts settings on words or a shape: {size: 120, fill: "#fff", "bg.kind": "box", hi: {w: [1]}}. */
function txtApply(it, set) {
  const s = it.kind === "shape" ? txtShapeStyle(it) : txtFull(it);
  for (const k in set) {
    const v = set[k];
    if (v === undefined) continue;
    if (k === "text") txtSetText(it, v);
    else if (k === "style") txtApply(it, v);
    else if (TXT_TOP.includes(k)) it[k] = v;
    else if (k === "font") {
      const f = Object.keys(TXT_FONTS).find(
        (q) =>
          q === String(v).toLowerCase() ||
          TXT_FONTS[q].name.toLowerCase() === String(v).toLowerCase(),
      );
      if (!f) throw new Error(T("No letters called {1}", v));
      s.font = f;
    } else {
      const p = k.split("."),
        last = p.pop(),
        o = p.reduce((q, n) => (q[n] ??= {}), s);
      if (v && typeof v === "object" && !Array.isArray(v) && o[last] && typeof o[last] === "object")
        Object.assign(o[last], v);
      else o[last] = v;
    }
  }
  txtDone.delete(s);
  it.kind === "shape" ? txtShapeStyle(it) : txtFull(it);
  return it;
}
/** Movements never take longer than the item has. */
function txtTidyAnim(it) {
  const A = it.anim,
    q = txtPace(it);
  if (A?.in) A.in.dur = Math.max(0.05, (A.in.dur ?? 0.5) * q);
  if (A?.out) A.out.dur = Math.max(0.05, (A.out.dur ?? 0.4) * q);
}
cmd(
  "text.add",
  "Add words: plain, or one of the ready-made titles",
  {
    preset: "s? id of a ready-made title (find: titles)",
    text: "s? the words; new lines are kept",
    at: "n? seconds on the timeline",
    dur: "n? seconds",
    set: "o? settings, for example {size: 120, y: -0.2, fill: '#ffffff', font: 'georgia'}",
  },
  ({ preset, text, at = S.t, dur, set, tr } = {}) => {
    const P = preset ? TEXTS[preset] : null;
    if (preset && !P) throw new Error(T("No ready-made title called {1}", preset));
    const { m, parts } = P
      ? txtParts(P)
      : {
          m: { x: 0, y: 0.2 },
          parts: [
            {
              kind: "text",
              text: T("Your words"),
              size: 124,
              lead: 1,
              tracking: -0.03,
              dx: 0,
              dy: 0,
              wait: 0,
              style: { weight: 800, ...txtSh(0.6, 0.03, 0.2) },
              anim: txtAn("rise/0.45/word/0.72", "fadeOut/0.2"),
            },
          ],
        };
    const k = txtFit(),
      D = Math.max(0.2, dur ?? m.dur ?? 3),
      last = Math.max(...parts.map((p) => p.wait)),
      rush = last > D * 0.5 ? (D * 0.5) / last : 1,
      gid = parts.length > 1 ? nid("g") : null,
      made = [],
      words = parts.filter((p) => p.kind === "text"),
      main = words
        .slice()
        .sort(
          (a, b) =>
            b.size * (1 + Math.max(0, ...(b.style.para || []).map((q) => (q.size || 1) - 1))) -
            a.size,
        )[0];
    for (const p of parts) {
      const {
        kind,
        dx,
        dy,
        wait,
        style,
        anim,
        text: tx,
        shape,
        x,
        y,
        roll,
        over,
        left,
        dur: dd,
        ...geo
      } = p;
      void left;
      void x;
      void y;
      void dd;
      const w = wait * rush,
        t0 = at + w,
        d = D - w,
        tk =
          kind === "text"
            ? freeTrack("text", t0, d, track(tr)?.kind === "text" ? tr : undefined)
            : txtPicTrack(t0, d, made),
        it = make(kind, tk, t0, d, {
          ...geo,
          ...(kind === "text" ? { text: tx } : { shape, name: TXT_SHAPES[shape].name }),
          style,
          ...(anim && Object.keys(anim).length ? { anim } : {}),
          ...(gid ? { set: gid } : {}),
        });
      it.x = m.x + (dx * k) / S.w;
      it.y = m.y + (dy * k) / S.h;
      if (kind === "text") it.size = Math.round(it.size * k);
      else {
        const full = it.sh >= 1900;
        if (full && it.sw >= 1000) {
          it.sw = S.w;
          it.sh = S.h;
        } else {
          it.sw *= k;
          it.sh = full ? S.h : it.sh * k;
        }
        it.style.width &&= it.style.width * k;
      }
      if (kind === "text") txtFull(it);
      else txtShapeStyle(it);
      txtTidyAnim(it);
      if (p === main || !words.length) {
        if (text != null && kind === "text") {
          const was = it.text,
            old = was.split("\n");
          if (old.length > 1 && !String(text).includes("\n")) {
            const q = old.map((_, i) => it.style.para[i]?.size ?? 1),
              b = Math.max(...q),
              same = q.filter((v) => v > b * 0.72).length;
            if (same > 1) {
              it.text = String(text);
              it.style.para = [it.style.para[q.indexOf(b)]];
            } else {
              old[q.indexOf(b)] = String(text);
              it.text = old.join("\n");
            }
          } else it.text = String(text);
          txtMark(it, was);
          it.style.hi.w = it.style.hi.w.filter((n) => n < txtSplit(it.text).length);
        }
        if (set) txtApply(it, set);
        made.main = it;
      }
      if (kind === "text" && !roll) {
        const h = txtLayout(it.id, it.text, txtFull(it), txtSizes(it, 0), S.w).h,
          q = (S.h * 0.8) / h;
        if (q < 1)
          it.style.fit ? (it.boxw = (it.boxw ?? 0.84) * q) : (it.size = Math.round(it.size * q));
      }
      if (p.left) it.x = m.x + (dx * k + txtSpan(it) / 2) / S.w;
      if (roll) {
        const L = txtLayout(it.id, it.text, txtFull(it), txtSizes(it, 0), S.w);
        if (roll === "up") {
          const a = 0.5 + L.h / S.h / 2 + 0.02;
          it.keys.y = [{ ...key(0, a), kind: "linear" }, key(d, -a)];
        } else {
          const a = 0.5 + L.w / S.w / 2;
          it.keys.x = [{ ...key(0, a), kind: "linear" }, key(d, -a)];
        }
      }
      made.push(it);
    }
    if (set?.y == null) txtClear(made);
    const r = made.main || made[0];
    S.sel = [...made.filter((i) => i !== r).map((i) => i.id), r.id];
    return r;
  },
  { key: "t", menu: "Clip", label: "Add words" },
);
/** In a tall video the apps lay their own things over it: names along the top, text along the bottom, buttons down the right from about 40% of the height. New words move, and shrink a little if they must, until they are clear. `made` moves as one piece. */
const TXT_ROOF = -0.35,
  TXT_FLOOR = 0.235,
  TXT_BUTTONS = -0.1;
function txtEdges(made) {
  const was = S.t,
    e = { a: 1, b: -1, l: 1, r: -1 };
  try {
    for (const i of made) {
      S.t = i.at + i.dur / 2;
      const [w, h] = i.kind === "text" ? SIZE.text(i) : [i.sw, i.sh],
        k = i.scale ?? 1,
        p = (w * k) / S.w / 2,
        q = (h * k) / S.h / 2;
      e.a = Math.min(e.a, i.y - q);
      e.b = Math.max(e.b, i.y + q);
      e.l = Math.min(e.l, i.x - p);
      e.r = Math.max(e.r, i.x + p);
    }
    return e;
  } catch {
    return null;
  } finally {
    S.t = was;
  }
}
function txtClear(made) {
  if (
    S.h / S.w < 1.5 ||
    made.some(
      (i) =>
        i.keys?.y?.length ||
        i.keys?.x?.length ||
        (i.kind === "shape" && (i.sh > S.h * 0.5 || i.sw > S.w * 0.97)),
    )
  )
    return;
  /* Where captions run at the same time, they are the floor. */
  const caps = S.items.filter(
      (i) =>
        i.cap &&
        !made.includes(i) &&
        made.some((m) => i.at < m.at + m.dur - 0.05 && i.at + i.dur > m.at + 0.05),
    ),
    top = caps.length ? Math.min(...caps.map((i) => txtEdges([i])?.a ?? 1)) - 0.015 : 1,
    floor = Math.min(TXT_FLOOR, top);
  for (let n = 0; n < 2; n++) {
    const e = txtEdges(made);
    if (!e || e.b - e.a > floor - TXT_ROOF) return;
    const by = e.b > floor ? floor - e.b : e.a < TXT_ROOF ? TXT_ROOF - e.a : 0;
    if (by) for (const i of made) i.y = +(i.y + by).toFixed(4);
    const lim = e.b + by > TXT_BUTTONS ? 0.35 : 0.44,
      cx = (e.l + e.r) / 2,
      cy = (e.a + e.b) / 2 + by,
      k = (lim - cx) / (e.r - cx);
    if (e.r <= lim || k < 0.72) return;
    for (const i of made) {
      i.scale = +((i.scale ?? 1) * k).toFixed(4);
      i.x = +(cx + (i.x - cx) * k).toFixed(4);
      i.y = +(cy + (i.y - cy) * k).toFixed(4);
    }
  }
}
/** A free picture track above the last thing of the same set. */
function txtPicTrack(at, dur, above = []) {
  const low = above.filter((i) => i.kind === "shape").pop(),
    lim = low ? S.tracks.findIndex((t) => t.id === low.tr) : S.tracks.length,
    free = S.tracks
      .filter(
        (t, i) =>
          t.kind === "video" &&
          !t.main &&
          !t.lock &&
          i < lim &&
          S.items.every(
            (q) => q.tr !== t.id || q.at >= at + dur - 1e-3 || q.at + q.dur <= at + 1e-3,
          ),
      )
      .pop();
  return (free || addTrack("video")).id;
}
cmd(
  "text.style",
  "Change how words look or what they say",
  {
    id: "s? item",
    set: "o for example {text: '…', size: 120, tracking: -0.02, font: 'impact', weight: 800, fill: '#ffe14d', align: 'left', caps: 'upper', 'bg.kind': 'box', 'bg.c': '#111111', 'lines.0': {on: true, c: '#000000', w: 0.07}, 'shadows.0': {on: true, op: 0.5}, hi: {w: [1], fill: '#39d98a', kind: 'mark'}, curve: 120}. Shares like w and px are parts of the letter size",
  },
  ({ id, set }) => {
    const i = theId({ id });
    if (i.kind !== "text") throw new Error(T("Pick some words first"));
    return txtApply(i, set || {});
  },
);
cmd(
  "text.same",
  "Give all words in the video the look of these",
  { id: "s? item" },
  ({ id } = {}) => {
    const a = theId({ id });
    if (a.kind !== "text") throw new Error(T("Pick some words first"));
    let n = 0;
    for (const i of S.items)
      if (i !== a && i.kind === "text" && !i.cap === !a.cap) {
        const hw = txtFull(i).hi.w;
        i.style = copyOf(txtFull(a));
        i.style.hi.w = hw;
        for (const k of ["size", "tracking", "lead", "boxw", "curve"])
          if (a[k] != null) i[k] = a[k];
          else delete i[k];
        if (a.anim) {
          i.anim = copyOf(a.anim);
          txtTidyAnim(i);
        }
        n++;
      }
    note(n === 1 ? T("1 other piece changed") : T("{1} other pieces changed", n));
    return a;
  },
);
const keepTitle = (id, name, kept) =>
  (TEXTS[id] = { id, name, cat: "Yours", sub: T("kept by you"), kept, make: () => copyOf(kept) });
cmd(
  "text.keep",
  "Keep the look of these words as a ready-made title of your own",
  { id: "s? item", name: "s? name" },
  ({ id, name } = {}) => {
    const a = theId({ id });
    if (a.kind !== "text") throw new Error(T("Pick some words first"));
    roomToKeep();
    const k = "mine" + nid(""),
      { text, x, y, rot, size, tracking, lead, boxw, curve } = a,
      n = Object.values(TEXTS).filter((q) => q.cat === "Yours").length + 1,
      kept = copyOf({
        text,
        x,
        y,
        rot,
        size: (size ?? 96) / txtFit(),
        tracking,
        lead,
        boxw,
        curve,
        style: txtFull(a),
        anim: a.anim,
      });
    keepTitle(k, name || T("My style {1}", n), kept);
    note(T("Kept under Words, Yours"));
    return a;
  },
);
cmd(
  "text.set",
  "Pick every part of a ready-made set",
  { id: "s? one of its items" },
  ({ id } = {}) => {
    const a = theId({ id });
    if (!a.set) throw new Error(T("This stands on its own"));
    S.sel = [...S.items.filter((i) => i.set === a.set && i !== a).map((i) => i.id), a.id];
    return a;
  },
);
cmd(
  "shape.add",
  "Add a shape, arrow, sticker or sign",
  {
    shape: "s " + Object.keys(TXT_SHAPES).join(", "),
    at: "n? seconds on the timeline",
    dur: "n? seconds",
    set: "o? for example {x: 0.2, y: -0.1, scale: 0.8, rot: 20, sw: 400, sh: 300, fill: '#00a86b', line: '#ffffff', width: 12, label: 'NEW', stars: 4}",
  },
  ({ shape, at = S.t, dur = 3, set } = {}) => {
    const d = TXT_SHAPES[shape];
    if (!d) throw new Error(T("No shape called {1}", shape));
    const k = txtFit(),
      it = make("shape", txtPicTrack(at, dur), at, dur, {
        shape,
        name: d.name,
        sw: d.h >= 1900 && d.w > 1000 ? S.w : d.w * k,
        sh: d.h >= 1900 ? S.h : d.h * k,
        style: {},
      });
    if (shape === "splitH") it.sw = S.w;
    txtShapeStyle(it);
    if (set) txtApply(it, set);
    S.sel = [it.id];
    return it;
  },
  { label: "Add a shape" },
);
CMD["shape.add"].hidden = true;
cmd("shape.open", "Open the shapes", {}, () => show("stickers"), {
  menu: "Clip",
  label: "Add a shape",
  quiet: true,
});
cmd(
  "shape.style",
  "Change how a shape looks",
  {
    id: "s? item",
    set: "o fill, line, width, round, dash, label, stars, count, pace, draw (seconds it takes to draw itself), shade, sw, sh, value",
  },
  ({ id, set }) => {
    const i = theId({ id });
    if (i.kind !== "shape") throw new Error(T("Pick a shape first"));
    return txtApply(i, set || {});
  },
);
cmd(
  "shape.swap",
  "Turn a shape into another one and keep its place",
  { id: "s? item", shape: "s shape id" },
  ({ id, shape }) => {
    const i = theId({ id }),
      d = TXT_SHAPES[shape];
    if (!d || i.kind !== "shape") throw new Error(T("No shape called {1}", shape));
    i.shape = shape;
    i.name = d.name;
    i.style = {};
    i.sw = d.w;
    i.sh = d.h;
    txtShapeStyle(i);
    return i;
  },
);
cmd(
  "anim.set",
  "How something comes in, goes out, or moves the whole time",
  {
    id: "s? item",
    when: "s in, out or loop",
    type: "s movement id (find: movements), or none",
    dur: "n? seconds, for in and out",
    by: "s? letter, word, line or all; only words",
    overlap: "n? 0 one after the other, 1 all together",
    speed: "n? pace of a loop, 1 is normal",
    order: "s? start, end, middle, edges or random: who goes first",
  },
  ({ id, when, type, dur, by, overlap, speed, order }) => {
    const i = theId({ id });
    if (!["in", "out", "loop"].includes(when)) throw new Error(T("Say in, out or loop"));
    i.anim ??= {};
    const was = i.anim[when];
    if (type === "none") {
      delete i.anim[when];
      if (!Object.keys(i.anim).length) delete i.anim;
      return i;
    }
    const d = ANIMS[type || was?.type];
    if (!d) throw new Error(T("No movement called {1}", type));
    if (d.cat.toLowerCase() !== when)
      throw new Error(
        T(
          "{1} is a movement for {2}",
          T(d.name),
          { In: T("coming in"), Out: T("going out"), Loop: T("the whole time") }[d.cat],
        ),
      );
    if (d.words && i.kind !== "text") throw new Error(T("{1} only works on words", T(d.name)));
    const fresh = type && type !== was?.type;
    i.anim[when] =
      when === "loop"
        ? {
            type: d.id,
            speed: clamp(speed ?? was?.speed ?? 1, 0.05, 6),
            by: by || (fresh ? d.by : was?.by) || d.by,
          }
        : {
            type: d.id,
            dur: clamp(dur ?? was?.dur ?? d.dur ?? 0.6, 0.05, i.dur),
            by: by || (fresh ? d.by : was?.by) || d.by,
            overlap: clamp(overlap ?? (fresh ? d.overlap : was?.overlap) ?? d.overlap ?? 0.7, 0, 1),
            order: order || (fresh ? d.order : was?.order) || "start",
          };
    return i;
  },
);
/** For the general cut tool: a was cut k seconds in and b is its second half. Each keeps its own words, and nothing moves in or out at the cut. */
function txtCut(a, b, k) {
  if (a.anim) delete a.anim.out;
  if (b.anim) delete b.anim.in;
  if (!a.words?.length) return;
  const W = a.words;
  a.words = W.filter((w) => w.t < k - 0.02);
  b.words = W.filter((w) => w.t >= k - 0.02).map((w) => ({ ...w, t: +(w.t - k).toFixed(3) }));
  if (!b.words.length) b.words = [{ ...W[W.length - 1], t: 0 }];
  for (const q of [a, b]) q.text = q.words.map((w) => w.w).join(" ");
}

/* ── Cards: the real thing, drawn small ────────────────────────────── */
const txtCards = new Map();
/** The parts of a ready-made title as items that only live on a card, with the room they take. */
function txtCardOf(id) {
  const kept = txtCards.get(id);
  if (kept && kept.at === txtFontsAt) return kept;
  const { m, parts } = txtParts(TEXTS[id]),
    dur = 9,
    items = parts.map((p, i) => {
      const { style, anim, text, shape, kind, dx, dy, wait, ...geo } = p;
      return {
        id: "card:" + id + ":" + i,
        kind,
        text,
        shape,
        at: 0,
        dur,
        keys: {},
        op: 1,
        ...geo,
        rot: geo.rot || 0,
        style: copyOf(style || {}),
        anim,
        dx,
        dy,
        wait,
      };
    });
  let x0 = 1e9,
    x1 = -1e9,
    y0 = 1e9,
    y1 = -1e9,
    T = 0;
  for (const it of items) {
    let w, h;
    if (it.kind === "text") {
      const s = txtFull(it),
        L = txtLayout(it.id, txtLive(it, 1), s, txtSizes(it, 0), 1080),
        f = Math.max(...L.lines.map((q) => q.fs)),
        pad = [...s.para.map((q) => q.bg), s.bg]
          .filter((b) => b && b.kind !== "none")
          .reduce(
            (a, b) => [
              Math.max(a[0], b.full != null ? b.full * it.size : (b.px ?? 0.3) * f),
              Math.max(a[1], (b.py ?? 0.2) * f),
            ],
            [f * 0.1, f * 0.08],
          );
      w = Math.min(1080, L.w + pad[0] * 2);
      h = L.h + pad[1] * 2;
      if (it.left) it.dx += L.w / 2;
    } else {
      txtShapeStyle(it);
      [w, h] = txtShapeSize(it, 0);
      if (h >= 1900) {
        it.huge = true;
        w = Math.min(w, 860);
        h = 300;
      }
    }
    const r = (it.rot * Math.PI) / 180,
      W = Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r)),
      H = Math.abs(h * Math.cos(r)) + Math.abs(w * Math.sin(r));
    if (!it.huge || items.length === 1) {
      x0 = Math.min(x0, it.dx - W / 2);
      x1 = Math.max(x1, it.dx + W / 2);
      y0 = Math.min(y0, it.dy - H / 2);
      y1 = Math.max(y1, it.dy + H / 2);
    }
    T = Math.max(T, it.wait + Math.max(it.anim?.in?.dur || 0, it.style.draw || 0));
  }
  const out = {
    at: txtFontsAt,
    items,
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    w: x1 - x0,
    h: y1 - y0,
    T: Math.min(T, 4),
    roll: m.roll || parts[0].roll,
  };
  txtCards.set(id, out);
  return out;
}
/** What a shape or a clip does at l because of its movements; words see to their own. */
function txtMoveOf(it, l) {
  const o = { x: 0, y: 0, rot: 0, scale: 1, op: 1, soft: 0 },
    A = it.anim || {},
    add = (m) => {
      o.x += m.x ?? 0;
      o.y += m.y ?? 0;
      o.rot += m.rot ?? 0;
      o.scale *= m.scale ?? 1;
      o.op *= m.op ?? 1;
      o.soft += m.soft ?? 0;
    };
  if (A.in && l < A.in.dur) add(ANIMS[A.in.type].f(l / A.in.dur, {}));
  if (A.out && l > it.dur - A.out.dur)
    add(ANIMS[A.out.type].f((l - it.dur + A.out.dur) / A.out.dur, {}));
  if (A.loop) add(ANIMS[A.loop.type].f(l, { speed: A.loop.speed }));
  return o;
}
/** Draws a card item at l. The canvas is already at the middle of the frame, W by H big. */
function txtCardItem(g, it, l, W, H) {
  if (l < 0) return;
  g.save();
  if (it.kind === "text") {
    g.translate(it.dx || 0, it.dy || 0);
    g.rotate(((it.rot || 0) * Math.PI) / 180);
    txtPaint(g, it, l, W, H, true);
  } else {
    const m = txtMoveOf(it, l);
    g.translate((it.dx || 0) + m.x * W, (it.dy || 0) + m.y * H);
    g.rotate((((it.rot || 0) + m.rot) * Math.PI) / 180);
    g.scale(m.scale * (it.flipX ? -1 : 1), m.scale);
    g.globalAlpha *= clamp(m.op, 0, 1);
    DRAW.shape(g, it, l);
  }
  g.restore();
}
/** The picture behind a card: the shot under the playhead, held back so the words lead. */
function txtGround(c, dim = 0.42) {
  const g = c.getContext("2d"),
    w = c.width,
    h = c.height;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.filter = "none";
  g.drawImage(sample(w, h), 0, 0, w, h);
  g.fillStyle = `rgba(8,18,12,${dim})`;
  g.fillRect(0, 0, w, h);
  return g;
}
THUMB.words = (c, id, k) => {
  if (!TEXTS[id]) return;
  const P = txtCardOf(id),
    w = c.width,
    h = c.height,
    g = txtGround(c),
    q = Math.min((w * 0.88) / P.w, (h * 0.84) / P.h, h / 330),
    T = P.T + 0.45,
    l = k == null ? P.T + 1 : k * Math.max(1.6, T * 1.15);
  g.setTransform(q, 0, 0, q, w / 2 - P.x * q, h / 2 - P.y * q);
  if (P.roll && k != null)
    g.translate(
      P.roll === "left" ? 540 - k * (P.w + 500) + P.w / 2 : 0,
      P.roll === "up" ? (0.5 - k) * P.h * 0.9 : 0,
    );
  if (P.roll) {
    const big = P.roll === "up" ? w / 900 : h / 260;
    g.setTransform(
      big,
      0,
      0,
      big,
      w / 2 +
        (P.roll === "left"
          ? ((k ?? 0) * -900 + Math.min(0, P.w / 2 - 560) * 0 + P.w / 2 - 480) * big
          : 0),
      h / 2 + (P.roll === "up" ? (k == null ? 0.18 : 0.55 - k) * P.h * big : 0),
    );
  }
  for (const it of P.items) txtCardItem(g, it, l - it.wait, 1080, 1920);
};
THUMB.stickers = (c, id, k) => {
  const d = TXT_SHAPES[id];
  if (!d) return;
  const g = txtGround(c, 0.6),
    w = c.width,
    h = c.height,
    it = txtCards.get("shape:" + id) || {
      id: "card:shape:" + id,
      kind: "shape",
      shape: id,
      at: 0,
      dur: 3,
      keys: {},
      style: {},
      sw: d.h >= 1900 && d.w < 300 ? d.w * 2.4 : d.w,
      sh: d.h >= 1900 ? 560 : d.h,
    };
  txtCards.set("shape:" + id, it);
  const q = Math.min((w * 0.78) / Math.max(it.sw, 60), (h * 0.76) / Math.max(it.sh, 60), h / 170);
  g.setTransform(q, 0, 0, q, w / 2, h / 2);
  DRAW.shape(g, it, k == null ? (/^(confetti|firework)$/.test(id) ? 0.55 : 1.35) : k * 1.6 + 0.02);
};
/** The same five words in every caption style, one word after the other. */
THUMB.captions = (c, id, k) => {
  const C = TXT_CAPS[id];
  if (!C) return;
  const g = txtGround(c),
    w = c.width,
    h = c.height,
    one = C.geo.per === 1,
    text = one
      ? T("Folds flat right here")
      : C.geo.per <= 3
        ? T("it folds flat")
        : T("it folds flat in seconds"),
    key2 = "cap:" + id;
  let it = txtCards.get(key2);
  if (!it) {
    const ws = text.split(" "),
      { per, x, y, ...geo } = C.geo;
    void per;
    void x;
    void y;
    it = {
      id: "card:" + key2,
      kind: "text",
      text,
      at: 0,
      dur: 1.6,
      keys: {},
      ...geo,
      boxw: one
        ? 1
        : ((TXT_FONTS[C.style.font || "archivo"].w[0] === 900 ? 0.4 : 0.36) * C.geo.size) / 72,
      rot: 0,
      style: copyOf(C.style),
      words: ws.map((v, i) => ({ w: v, t: (i * 1.45) / ws.length, d: 1.3 / ws.length })),
    };
    txtFull(it);
    txtCards.set(key2, it);
  }
  const n = it.words.length,
    l =
      k == null
        ? it.words[C.style.cap.mode === "build" ? n - 1 : one ? 1 : n > 3 ? 2 : 1].t + 0.17
        : k * 1.6,
    s = txtFull(it),
    L = txtLayout(it.id + "q", one ? it.words[0].w : text, s, txtSizes(it, 0), 1080),
    f = L.lines[0].fs,
    b = s.bg.kind !== "none" ? s.bg : { px: 0.15, py: 0.15 },
    q = Math.min((w * 0.86) / (L.w + b.px * 2 * f), (h * 0.74) / (L.h + b.py * 2 * f), h / 190);
  g.setTransform(q, 0, 0, q, w / 2, h / 2);
  txtPaint(g, it, l, 1080, 1920, true);
};
/** A movement on two short lines, or on a plain card for things that are not words. Written "pop" or "pop:box". */
THUMB.moves = (c, id, k) => {
  const [type, what] = id.split(":"),
    d = ANIMS[type],
    g = c.getContext("2d"),
    w = c.width,
    h = c.height;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.filter = "none";
  g.fillStyle = "#0c1610";
  g.fillRect(0, 0, w, h);
  if (!d) return;
  const W = 420,
    H = (W * h) / w,
    q = w / W,
    dur = clamp(d.dur ?? 0.6, 0.45, 1.25),
    run1 = 1.6,
    kind = d.cat.toLowerCase(),
    a =
      kind === "loop"
        ? { type, speed: 1, by: d.by }
        : { type, dur, by: d.by, overlap: d.overlap ?? 0.7, order: d.order };
  g.setTransform(q, 0, 0, q, w / 2, h / 2);
  const l =
      k == null
        ? kind === "in"
          ? dur * (d.by === "letter" ? 0.5 : 0.27)
          : kind === "out"
            ? run1 - dur * (d.by === "letter" ? 0.55 : 0.4)
            : 0.34
        : k * run1,
    it = {
      id: "card:mv:" + type,
      kind: what ? "shape" : "text",
      text: d.id === "countUp" || d.id === "rollDigits" ? "2048" : T("your\nwords"),
      at: 0,
      dur: run1,
      keys: {},
      anim: { [kind]: a },
      size: d.id === "countUp" || d.id === "rollDigits" ? 120 : 84,
      lead: 0.98,
      tracking: -0.02,
      boxw: 1,
      style: { weight: 800, fill: "#f2f7f4" },
    };
  if (what) {
    const m = txtMoveOf(it, l);
    g.translate(m.x * W, m.y * H);
    g.rotate((m.rot * Math.PI) / 180);
    g.scale(m.scale, m.scale);
    g.globalAlpha = clamp(m.op, 0, 1);
    if (m.soft > 0.0005) g.filter = `blur(${(m.soft * W * q * 0.5).toFixed(1)}px)`;
    const s = sample(150, 104);
    g.drawImage(s, -105, -73, 210, 146);
    g.filter = "none";
    return;
  }
  txtPaint(g, it, l, W, H, true);
};

/* ── Panels on the left ────────────────────────────────────────────── */
let txtStop =
  null; /** Plays from one moment to another once, so a person sees what they just picked. */
function txtPlay(from, to) {
  toggle(false);
  seek(Math.max(0, from));
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return seek(to);
  txtStop = { from: S.t - 0.1, to };
  toggle(true);
}
ticks.push(() => {
  if (!txtStop) return;
  if (!S.playing || S.t < txtStop.from) txtStop = null;
  else if (S.t >= txtStop.to) {
    const to = txtStop.to;
    txtStop = null;
    toggle(false);
    seek(to);
  }
});
const txtList = { n: 0, list: [] },
  txtCardsAll = () => {
    const n = Object.keys(TEXTS).length;
    if (txtList.n !== n) {
      txtList.n = n;
      const L = Object.values(TEXTS).map((t) => ({
        id: t.id,
        name: t.kept ? own(t.name) : t.name,
        cat: t.cat,
        sub: t.sub,
        tags:
          (t.sub || "") +
          " " +
          txtParts(t)
            .parts.map((p) => p.text || "")
            .join(" "),
      }));
      txtList.list = [...L.filter((q) => q.cat === "Yours"), ...L.filter((q) => q.cat !== "Yours")];
    }
    return txtList.list;
  };
panel({
  id: "words",
  name: "Words",
  icon: I.text,
  where: "left",
  order: 30,
  html: () =>
    `<div class="txp txbig"><div class="row tight top"><button class="go" data-act="txt-plain">${T("Add plain words")}</button><button data-act="txt-find">${T("Find and replace")}</button></div>${shelf("words", txtCardsAll(), { act: "txt-add", drag: (preset) => ({ cmd: "text.add", args: { preset } }), find: T("Search {1} titles", txtCardsAll().length) })}</div>`,
});
/** Adds it, then plays it until every part has arrived. */
const txtAdded = (r) => {
  if (!r) return;
  const L = S.sel.map(item).filter(Boolean),
    at = Math.min(...L.map((i) => i.at)),
    end = Math.min(...L.map((i) => i.at + i.dur - (i.anim?.out?.dur || 0))),
    in2 = Math.max(...L.map((i) => i.at + Math.max(i.anim?.in?.dur || 0, i.style?.draw || 0)));
  txtPlay(
    at,
    r.keys.y?.length || r.keys.x?.length
      ? r.at + r.dur * 0.5
      : clamp(in2 + 0.35, at, Math.max(at, end - 0.04)),
  );
  if (UI.sheet && phone.matches) {
    UI.sheet = null;
    changed();
  }
};
act("txt-add", (el) => txtAdded(run("text.add", { preset: el.dataset.id })));
act("txt-plain", () => {
  const r = run("text.add", {});
  if (!r) return;
  txtAdded(r);
  txtEdit();
});
act("txt-find", () => {
  const d = dialog(
    `<h2>${T("Find and replace")}</h2><p>${T("Changes words in every title and caption.")}</p><div class="txfr"><label>${T("Find")}<input id="txfr-a" autocomplete="off"></label><label>${T("Put there")}<input id="txfr-b" autocomplete="off"></label><button class="go" data-act="txt-swap">${T("Change them all")}</button></div>`,
  );
  d.className = "finder";
  $("#txfr-a").focus();
});
act("txt-swap", () => {
  const n = run("text.replace", { find: $("#txfr-a").value, with: $("#txfr-b").value });
  if (n) $("#dlg").close();
});
const txtShapeList = Object.values(TXT_SHAPES).map(({ id, name, cat }) => ({ id, name, cat }));
panel({
  id: "stickers",
  name: "Shapes",
  icon: I.shape,
  where: "left",
  order: 40,
  html: () =>
    `<div class="txp"><div class="row tight top"><button data-act="txt-hand" class="tog" aria-pressed="${!!txtHand.on}">${txtHand.on ? T("Done drawing") : T("Draw by hand")}</button></div>${txtHand.on ? `<p class="fact">${T("Draw on the picture. Every line joins the same drawing until you press Done.")}</p>` : ""}${shelf("stickers", txtShapeList, { act: "shape-add", drag: (shape) => ({ cmd: "shape.add", args: { shape } }), find: T("Search {1} shapes", txtShapeList.length) })}</div>`,
});
act("shape-add", (el) => txtAdded(run("shape.add", { shape: el.dataset.id })));
/* Drawing by hand: every stroke is a list of points in the picture; the item is the box around them. */
const txtHand = { on: false, id: null, raw: [] };
act("txt-hand", () => {
  txtHand.on = !txtHand.on;
  txtHand.id = null;
  txtHand.raw = [];
  if (txtHand.on) toggle(false);
  if (phone.matches && txtHand.on) UI.sheet = null;
  changed();
});
OVER_DOWN.unshift((x, y) => {
  if (!txtHand.on) return null;
  hold(T("Draw by hand"));
  let it = txtHand.id && item(txtHand.id);
  if (!it || S.t < it.at || S.t >= it.at + it.dur) {
    it = CMD["shape.add"].f({ shape: "freehand", at: S.t, dur: 3 });
    it.style.draw = 0;
    txtHand.id = it.id;
    txtHand.raw = [];
  }
  const line = [[x * S.w, y * S.h]];
  txtHand.raw.push(line);
  const lay = () => {
    const P = txtHand.raw.flat(),
      a = Math.min(...P.map((p) => p[0])),
      b = Math.max(...P.map((p) => p[0])),
      c = Math.min(...P.map((p) => p[1])),
      d = Math.max(...P.map((p) => p[1])),
      w = Math.max(24, b - a),
      h = Math.max(24, d - c);
    it.sw = w;
    it.sh = h;
    it.x = (a + b) / 2 / S.w;
    it.y = (c + d) / 2 / S.h;
    it.pts = txtHand.raw.map((s) =>
      s.map((p) => [
        +((p[0] - (a + b) / 2) / w).toFixed(4),
        +((p[1] - (c + d) / 2) / h).toFixed(4),
      ]),
    );
    S.dirty = true;
  };
  lay();
  return {
    f: (q, r) => {
      const z = line[line.length - 1],
        n = [q * S.w, r * S.h];
      if (Math.hypot(n[0] - z[0], n[1] - z[1]) > 5) {
        line.push(n);
        lay();
      }
    },
  };
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && txtHand.on) ACT["txt-hand"]();
});

/* Captions: type or bring the words, pick a look, put single ones right. */
const txtCapCards = Object.values(TXT_CAPS).map(({ id, name, cat, sub }) => ({
  id,
  name,
  cat,
  sub,
}));
panel({
  id: "captions",
  name: "Captions",
  icon: I.caption,
  where: "left",
  order: 35,
  html() {
    const L = txtCapsNow(),
      o = txtCapOpts,
      sel = selected(),
      now =
        L[0]?.capStyle && L.every((i) => i.capStyle === L[0].capStyle)
          ? L[0].capStyle
          : L.length
            ? null
            : o.style,
      opt = (k, v, n) =>
        `<button data-act="cap-opt" data-k="${k}" data-v="${v}" aria-pressed="${String(o[k]) === String(v)}" class="tog">${T(n)}</button>`;
    const write = `<textarea id="cap-in" rows="4" placeholder="${T("Type or paste what is said")}" aria-label="${T("What is said")}">${esc(o.text)}</textarea><p class="fact">${T("Type or paste what is said, or use a caption file. Each line finds its place under the voice.")}</p><div class="row tight">${opt("over", "speech", "Over the speech")}${opt("over", "video", "Over the video")}${opt("over", "playhead", "From here on")}${opt("over", "shots", "One line a shot")}</div><div class="row tight">${[
      [0, "Style decides"],
      [1, "1 word"],
      [3, "3 words"],
      [6, "6 words"],
    ]
      .map(([v, n]) => opt("per", v, n))
      .join(
        "",
      )}</div><div class="row tight"><button class="go" data-act="cap-make">${L.length ? T("Make them again") : T("Make captions")}</button><button data-act="cap-file">${T("Use a .srt or .vtt file")}</button></div>`;
    const list = L.length
      ? `<ol class="caplist" data-scroll="caps">${L.map((i) => `<li class="${i === sel ? "on" : ""}" data-cap="${i.id}"><button class="t" data-act="cap-go" data-id="${i.id}" aria-label="${T("Go to {1}", fmt(i.at))}">${fmt(i.at)}</button><input id="cap-${i.id}" data-capw="${i.id}" value="${esc(i.text)}" aria-label="${T("Words at {1}", fmt(i.at))}"></li>`).join("")}</ol><div class="row tight">${btn("Cut in two", "caption.split", {})}${btn("Join with next", "caption.join", {})}${btn("All 0.1 s earlier", "caption.shift", { by: -0.1 })}${btn("0.1 s later", "caption.shift", { by: 0.1 })}</div><div class="row tight"><button data-act="cap-save" data-kind="srt">${T("Save .srt")}</button><button data-act="cap-save" data-kind="vtt">${T("Save .vtt")}</button>${btn("Take all away", "caption.clear", {})}</div>`
      : "";
    return `<div class="txp capp">${fold("cap-write", L.length ? T("Write them again") : T("What is said"), write, !L.length)}${L.length ? fold("cap-list", L.length === 1 ? T("1 caption") : T("{1} captions", L.length), list, true) : ""}${shelf("captions", txtCapCards, { act: "cap-style", on: now, find: T("Search {1} looks", txtCapCards.length) })}</div>`;
  },
});
act("cap-opt", (el) => {
  txtCapOpts[el.dataset.k] = el.dataset.k === "per" ? +el.dataset.v : el.dataset.v;
  changed();
});
act("cap-make", () => {
  const o = txtCapOpts,
    r = run("caption.make", {
      text: o.text,
      over: o.over,
      style: o.style,
      ...(o.per ? { per: o.per } : {}),
    });
  if (r) {
    UI.open["cap-write"] = false;
    $("#left") && ($("#left")._h = null);
    changed();
    txtPlay(r.at, Math.min(length() - 0.05, r.at + 2.5));
  }
});
act("cap-style", (el) => {
  txtCapOpts.style = el.dataset.id;
  if (txtCapsNow().length) {
    run("caption.style", { style: el.dataset.id });
    const c = txtCapsNow().find((i) => S.t >= i.at && S.t < i.at + i.dur) || txtCapsNow()[0];
    txtPlay(c.at, c.at + Math.min(c.dur - 0.04, 1.6));
  } else changed();
});
act("cap-go", (el) => {
  const i = item(el.dataset.id);
  toggle(false);
  seek(i.at + Math.min(0.15, i.dur / 2));
  pick(i.id);
});
act("cap-save", (el) => {
  const s = run("captions.srt", { kind: el.dataset.kind });
  if (s) saveAs("captions." + el.dataset.kind, s);
});
/** Asks for a file from this computer and hands it over. */
function txtAsk(accept, f) {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = accept;
  i.onchange = () => i.files[0] && f(i.files[0]);
  i.click();
}
const txtSubs = async (f) => {
  const s = await f.text(),
    r = run("caption.make", { text: s, style: txtCapOpts.style });
  if (r) {
    txtCapOpts.text = txtReadSubs(s)
      .map((q) => q.text.replace(/\n/g, " "))
      .join("\n");
    if (UI.left !== "captions" && wide.matches) show("captions");
    note(T("{1} captions from {2}", txtCapsNow().length, f.name));
  }
};
act("cap-file", () => txtAsk(".srt,.vtt,text/vtt", txtSubs));
document.addEventListener("otherfile", (e) => {
  if (/\.(srt|vtt)$/i.test(e.detail.name)) txtSubs(e.detail);
});
document.addEventListener("drop", (e) => {
  const f = [...(e.dataTransfer?.files || [])].find((q) => /\.(srt|vtt)$/i.test(q.name));
  if (f) {
    e.preventDefault();
    txtSubs(f);
  }
});

/* ── Settings of the picked words ──────────────────────────────────── */
const isText = (a) => a.kind === "text",
  txtColour = (name, path, v) =>
    `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><input type="color" data-path="${path}" value="${esc(v)}"></label></div>`;
const txtPal = {
  "#ffffff": "White",
  "#f4f1e8": "Off white",
  "#fff3df": "Cream",
  "#dbeafe": "Pale blue",
  "#ffd1dc": "Pale pink",
  "#ffe14d": "Yellow",
  "#ffb703": "Amber",
  "#39d98a": "Light green",
  "#00a86b": "Green",
  "#0b5c3c": "Dark green",
  "#1d4ed8": "Blue",
  "#5b3fd6": "Violet",
  "#ff5a3c": "Orange",
  "#ff3b30": "Red",
  "#7a1f4b": "Wine",
  "#3a1f14": "Brown",
  "#14213d": "Navy",
  "#0e1a13": "Near black",
};
/** Ready colours, with the one in use marked. */
const txtSwatch = (a, path, v) =>
  `<div class="sw" role="group" aria-label="${T("Ready colours")}">${Object.entries(txtPal)
    .map(
      ([c, n]) =>
        `<button style="--c:${c}" data-run="${a.kind === "shape" ? "shape.style" : "text.style"}" data-args="${attr({ id: a.id, set: { [path]: c } })}" aria-pressed="${String(v).toLowerCase() === c}" aria-label="${T(n)}" title="${T(n)}"></button>`,
    )
    .join("")}</div>`;
const txtPicks = (a, path, v, list) =>
    `<div class="seg" role="group">${list.map(([k, n, l]) => `<button class="tog" data-run="${a.kind === "shape" ? "shape.style" : "text.style"}" data-args="${attr({ id: a.id, set: { [path]: k } })}" aria-pressed="${v === k}"${l ? ` aria-label="${T(l)}"` : ""}>${n[0] === "<" ? n : T(n)}</button>`).join("")}</div>`,
  txtRow = (name, body) =>
    `<div class="kr"><div class="sl"><span>${T(name)}</span>${body}</div></div>`;
const txtAl = (w) =>
  `<svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><path d="${w === "left" ? "M3 5h14M3 10h8M3 15h11" : w === "right" ? "M3 5h14M9 10h8M6 15h11" : "M3 5h14M6 10h8M4.500 15h11"}"/></svg>`;
/** Every word as a small button; on says which are marked. */
const txtChips = (a, on2, act2) =>
  `<div class="chips">${txtSplit(a.text)
    .slice(0, 60)
    .map(
      (w, i) =>
        `<button data-act="${act2}" data-i="${i}" class="tog" aria-pressed="${on2(i)}">${esc(w)}</button>`,
    )
    .join("")}</div>`;
let txtPickW = 0;
inspect({
  order: 2,
  for: isText,
  html(a) {
    const s = txtFull(a),
      live = /\{(left|clock|count)\}/.test(a.text);
    return (
      `<div class="txs"><textarea id="txt-in" rows="${clamp(a.text.split("\n").length, 2, 6)}" aria-label="${T("The words")}">${esc(a.text)}</textarea>${
        a.words
          ? ""
          : `<p class="fact">${T("Put in a number that runs by itself")}</p><div class="row tight">${[
              ["{left}", "Seconds to go"],
              ["{count}", "Seconds gone"],
              ["{clock}", "Clock"],
            ]
              .map(([t, n]) => `<button data-act="txt-token" data-t="${t}">${T(n)}</button>`)
              .join(
                "",
              )}</div>${live ? `<p class="fact">${T("The part in brackets changes by itself while the video plays.")}</p>` : ""}`
      }${a.set && S.items.filter((i) => i.set === a.set).length > 1 ? `<div class="row tight">${btn("Pick the whole set", "text.set", { id: a.id })}</div>` : ""}</div>` +
      (a.words?.length
        ? `<div class="txs">${fold("txt-time", "When each word is said", `${txtChips(a, (i) => i === txtPickW, "cap-word")}<div class="row tight">${btn("It starts here", "caption.word", { id: a.id, word: Math.min(txtPickW, a.words.length - 1) + 1 })}<button data-act="cap-hear">${T("Play this caption")}</button></div>`, false)}</div>`
        : "")
    );
  },
  paint(root, a) {
    if (a.words) {
      const n = txtWord(a, S.t - a.at);
      root
        .querySelectorAll('[data-act="cap-word"]')
        .forEach((b, i) => b.classList.toggle("now", i === n && S.t >= a.at && S.t < a.at + a.dur));
    }
  },
});
cmd(
  "caption.word",
  "Say when a word of a caption starts",
  {
    id: "s? caption",
    word: "n which word, counted from 1",
    at: "n? second of the video; the playhead when left out",
  },
  ({ id, word, at = S.t }) => {
    const a = theId({ id }),
      w = a.words?.[word - 1];
    if (!w) throw new Error(T("There's no word {1}", word));
    const lo = word > 1 ? a.words[word - 2].t + 0.03 : 0,
      hi2 = a.words[word] ? a.words[word].t - 0.03 : a.dur - 0.03,
      end = w.t + w.d;
    w.t = +clamp(at - a.at, lo, Math.max(lo, hi2)).toFixed(3);
    w.d = Math.max(0.05, end - w.t);
    if (a.words[word - 2])
      a.words[word - 2].d = Math.min(a.words[word - 2].d, w.t - a.words[word - 2].t);
    return a;
  },
);
act("cap-word", (el) => {
  const a = selected();
  txtPickW = +el.dataset.i;
  toggle(false);
  seek(a.at + a.words[txtPickW].t + 0.01);
  changed();
});
act("cap-hear", () => {
  const a = selected();
  txtPlay(a.at, a.at + a.dur - 0.04);
});
act("txt-token", (el) => {
  const a = selected();
  run("text.style", {
    id: a.id,
    set: {
      text: /\{\w+\}/.test(a.text)
        ? a.text.replace(/\{\w+\}/, el.dataset.t)
        : a.text.trim()
          ? a.text + " " + el.dataset.t
          : el.dataset.t,
    },
  });
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "cap-in") {
    txtCapOpts.text = t.value;
    typing = t;
    return;
  }
  const a = t.id === "txt-in" ? selected() : t.dataset.capw ? item(t.dataset.capw) : null;
  if (a) {
    hold(T("Words"));
    typing = t;
    txtSetText(a, t.value);
    light();
  }
});
/** Opens the settings with the cursor in the words. */
function txtEdit() {
  if (!selected() || selected().kind !== "text") return;
  if (
    wide.matches
      ? UI.right !== "set"
      : phone.matches
        ? UI.sheet !== "set"
        : (UI.sheet || UI.right) !== "set"
  )
    show("set");
  setTimeout(() => {
    const t = $("#txt-in");
    if (t) {
      t.focus();
      t.select();
    }
  }, 60);
}
$("#over").addEventListener("dblclick", () => {
  toggle(false);
  txtEdit();
});

inspect({
  order: 3,
  for: isText,
  html(a) {
    const s = txtFull(a),
      lines = a.text.split("\n"),
      F = TXT_FONTS[s.font] || TXT_FONTS.archivo;
    return (
      `<div class="txs">${fold(
        "txt-font",
        "Letters",
        `<div class="fonts">${Object.entries(TXT_FONTS)
          .map(
            ([k, f]) =>
              `<button class="tog" data-run="text.style" data-args="${attr({ id: a.id, set: { font: k } })}" aria-pressed="${s.font === k}"><span style="font:${Math.max(...f.w.filter((w) => w <= 800), f.w[0])} 17px ${esc(f.css)}">${T("Aa")}</span><small>${esc(f.own ? f.name : T(f.name))}</small></button>`,
          )
          .join(
            "",
          )}<button data-act="txt-own"><span>+</span><small>${T("From a file")}</small></button></div>` +
          row(a, "size") +
          (F.w.length > 1
            ? pickRow(
                "Weight",
                "style.weight",
                F.w.map((w) => [
                  w,
                  {
                    400: "Regular",
                    500: "Medium",
                    600: "Semibold",
                    700: "Bold",
                    800: "Extra bold",
                    900: "Black",
                  }[w],
                ]),
                s.weight,
              )
            : "") +
          txtRow(
            "Lined up",
            txtPicks(a, "align", s.align, [
              ["left", txtAl("left"), "Left"],
              ["center", txtAl("center"), "Middle"],
              ["right", txtAl("right"), "Right"],
            ]),
          ) +
          txtRow(
            "Capitals",
            txtPicks(a, "caps", s.caps, [
              ["as", "As typed"],
              ["upper", "AA"],
              ["lower", "aa"],
              ["title", "Aa"],
            ]),
          ) +
          row(a, "tracking") +
          row(a, "lead") +
          row(a, "boxw") +
          `<div class="cks">${checkRow("Italic", "style.ital", s.ital)}${checkRow("Each line as wide as the box", "style.fit", s.fit)}</div>` +
          row(a, "style.wide") +
          row(a, "style.slant") +
          row(a, "curve") +
          row(a, "shown"),
      )}` +
      (lines.length > 1 && !a.words
        ? fold(
            "txt-lines",
            "Line by line",
            lines
              .slice(0, 12)
              .map((t, i) => {
                const P = s.para[i];
                return t.trim()
                  ? `<div class="ln"><b>${esc(t)}</b>${row(a, `style.para.${i}.size`, "Size")}${txtColour("Colour", `style.para.${i}.fill`, P.fill || s.fill)}</div>`
                  : "";
              })
              .join(""),
            false,
          )
        : "") +
      "</div>"
    );
  },
});
act("txt-own", () =>
  txtAsk(".ttf,.otf,.woff,.woff2", async (f) => {
    try {
      const k = "own" + nid(""),
        name = f.name.replace(/\.\w+$/, ""),
        face = new FontFace("txt-" + k, await f.arrayBuffer());
      await face.load();
      document.fonts.add(face);
      TXT_FONTS[k] = {
        name,
        own: true,
        css: `"txt-${k}", Archivo, sans-serif`,
        w: [400, 500, 600, 700, 800],
      };
      run("text.style", { id: selected().id, set: { font: k } });
      note(T("{1} is ready until you close this page", name));
    } catch {
      note(T("That file isn't a font this browser can read"));
    }
  }),
);
inspect({
  order: 4,
  for: isText,
  html(a) {
    const s = txtFull(a),
      pics = media.filter((m) => m.kind === "image" || m.strip),
      B = s.bg,
      H = s.hi,
      on2 = s.lines.filter((q) => q.on).length,
      sh2 = s.shadows.filter((q) => q.on).length + s.depth.on + s.long.on,
      kinds = [
        ["none", "None"],
        ["box", "Box"],
        ["line", "Each line"],
        ["word", "Each word"],
        ["under", "Underline"],
        ["mark", "Marker"],
        ["bubble", "Bubble"],
        ["bar", "Side bar"],
        ["frame", "Frame"],
        ["tape", "Tape"],
        ["brush", "Brush"],
        ["ticket", "Ticket"],
        ["slant", "Slanted"],
      ];
    return (
      `<div class="txs">${fold("txt-fill", "Colour", txtSwatch(a, "fill", s.fill) + txtColour("Colour", "style.fill", s.fill) + `<div class="cks">${checkRow("Two colours", "style.two", s.two)}${checkRow("Only the edge", "style.hollow", s.hollow)}</div>` + (s.two ? txtColour("Into", "style.fill2", s.fill2) + row(a, "style.fillAng") : "") + pickRow("A picture inside", "style.pic", [["", "None"], ...pics.map((m) => [m.id, own(fileName(m))])], s.pic))}` +
      fold(
        "txt-line",
        on2 ? T("Outlines, {1}", on2) : T("Outlines"),
        s.lines
          .map(
            (q, i) =>
              `<div class="ln">${checkRow(["First line around", "Second, outside it", "Third, outside that"][i], `style.lines.${i}.on`, q.on)}${
                q.on
                  ? txtColour("Colour", `style.lines.${i}.c`, q.c) +
                    row(a, `style.lines.${i}.w`) +
                    pickRow(
                      "Sits",
                      `style.lines.${i}.pos`,
                      [
                        ["out", "Outside the letters"],
                        ["mid", "On their edge"],
                      ],
                      q.pos,
                    )
                  : ""
              }</div>`,
          )
          .join(""),
        !!on2,
      ) +
      fold(
        "txt-shadow",
        sh2 ? T("Shadow and depth, {1}", sh2) : T("Shadow and depth"),
        s.shadows
          .map(
            (q, i) =>
              `<div class="ln">${checkRow(i ? T("Second shadow") : T("Shadow"), `style.shadows.${i}.on`, q.on)}${q.on ? txtColour("Colour", `style.shadows.${i}.c`, q.c) + ["op", "dist", "ang", "soft"].map((k) => row(a, `style.shadows.${i}.${k}`)).join("") : ""}</div>`,
          )
          .join("") +
          `<div class="ln">${checkRow("Solid, like cut from wood", "style.depth.on", s.depth.on)}${s.depth.on ? txtColour("Colour", "style.depth.c", s.depth.c) + row(a, "style.depth.len") + row(a, "style.depth.ang") : ""}</div><div class="ln">${checkRow("Long shadow", "style.long.on", s.long.on)}${s.long.on ? txtColour("Colour", "style.long.c", s.long.c) + row(a, "style.long.len") + row(a, "style.long.ang") + row(a, "style.long.op") : ""}</div>`,
        false,
      ) +
      fold(
        "txt-bg",
        "Behind the words",
        `<div class="kinds">${kinds.map(([k, n]) => `<button class="tog" data-run="text.style" data-args="${attr({ id: a.id, set: { "bg.kind": k } })}" aria-pressed="${B.kind === k}">${T(n)}</button>`).join("")}</div>${B.kind === "none" ? "" : txtSwatch(a, "bg.c", B.c) + txtColour("Colour", "style.bg.c", B.c) + row(a, "style.bg.op") + row(a, "style.bg.px") + row(a, "style.bg.py") + row(a, "style.bg.round")}`,
        B.kind !== "none",
      ) +
      (s.cap
        ? fold(
            "txt-cap",
            "The spoken word",
            txtColour("Colour", "style.cap.fill", s.cap.fill || s.fill) +
              row(a, "style.cap.scale") +
              row(a, "style.cap.rest") +
              pickRow(
                "It",
                "style.cap.pop",
                [
                  ["none", "stays still"],
                  ["pop", "pops"],
                  ["rise", "rises"],
                  ["jump", "hops"],
                  ["tilt", "tips"],
                  ["slam", "slams down"],
                  ["blur", "comes into focus"],
                ],
                s.cap.pop,
              ) +
              pickRow(
                "Words show",
                "style.cap.mode",
                [
                  ["all", "all at once"],
                  ["build", "one after the other"],
                  ["one", "one at a time"],
                ],
                s.cap.mode,
              ) +
              `<div class="row tight">${btn("Give all captions this look", "text.same", { id: a.id })}</div>`,
          )
        : fold(
            "txt-hi",
            H.w.length ? T("Marked words, {1}", H.w.length) : T("Mark some words"),
            `<p class="fact">${T("Tap the words that count.")}</p>${txtChips(a, (i) => H.w.includes(i), "txt-mark")}${
              H.w.length
                ? txtColour("Colour", "style.hi.fill", H.fill || s.fill) +
                  pickRow(
                    "Around them",
                    "style.hi.kind",
                    [
                      ["none", "Nothing"],
                      ["box", "Box"],
                      ["mark", "Marker"],
                      ["slant", "Slanted box"],
                      ["brush", "Brush stroke"],
                      ["under", "Line under"],
                      ["under2", "Pen line under"],
                      ["squig", "Wavy line"],
                      ["ring", "Ring"],
                      ["strike", "Struck out"],
                      ["cross", "Crossed out"],
                    ],
                    H.kind,
                  ) +
                  (H.kind === "none" ? "" : txtColour("Its colour", "style.hi.c", H.c)) +
                  row(a, "style.hi.size") +
                  `<div class="cks">${checkRow("Italic", "style.hi.ital", H.ital)}</div>`
                : ""
            }`,
            H.w.length > 0,
          )) +
      `<div class="row tight keepit">${btn("Keep this look", "text.keep", { id: a.id })}${s.cap ? "" : btn("Same look for all words", "text.same", { id: a.id })}</div></div>`
    );
  },
});
act("txt-mark", (el) => {
  const a = selected(),
    w = txtFull(a).hi.w,
    i = +el.dataset.i;
  run("text.style", {
    id: a.id,
    set: { "hi.w": w.includes(i) ? w.filter((q) => q !== i) : [...w, i].sort((p, q) => p - q) },
  });
});

/* ── Settings of a shape ───────────────────────────────────────────── */
inspect({
  order: 3,
  for: (a) => a.kind === "shape",
  html(a) {
    const d = TXT_SHAPES[a.shape] || TXT_SHAPES.box,
      s = txtShapeStyle(a),
      has = new Set(d.has.split ? d.has.split(" ") : d.has),
      r = (k) => row(a, "style." + k);
    return `<div class="txs">${fold(
      "shape-look",
      d.name,
      `${has.has("label") ? `<div class="kr"><label class="sl"><span>${T("Words on it")}</span><textarea rows="${String(s.label || "").includes("\n") ? 3 : 1}" data-path="style.label">${esc(s.label || "")}</textarea></label></div>` : ""}${has.has("fill") ? txtSwatch(a, "fill", s.fill) + txtColour("Colour", "style.fill", s.fill) + (has.has("line") ? `<div class="cks">${checkRow("Filled", "style.fillOn", s.fillOn)}${checkRow("Two colours", "style.two", s.two)}</div>` : "") : ""}${has.has("fill2") || s.two ? txtColour("Second colour", "style.fill2", s.fill2) : ""}${s.two ? r("fillAng") : ""}${has.has("line") ? (has.has("fill") ? `<div class="cks">${checkRow("With an edge", "style.lineOn", s.lineOn)}</div>` : txtSwatch(a, "line", s.line)) + (s.lineOn || !has.has("fill") ? txtColour("Line", "style.line", s.line) + r("width") + r("dash") : "") : ""}${[
        "round",
        "stars",
        "count",
        "pace",
        "draw",
      ]
        .filter((k) => has.has(k))
        .map(r)
        .join(
          "",
        )}${has.has("value") ? row(a, "value") : ""}${row(a, "sw")}${row(a, "sh")}${r("shade")}${row(a, "shown")}`,
    )}</div>`;
  },
});

/* ── Movement, for everything that is seen ─────────────────────────── */
const txtMvTab = { when: "in" },
  txtMvList = Object.values(ANIMS);
inspect({
  order: 50,
  for: (a) => isVisual(a) && a.kind !== "adjust",
  html(a) {
    const w = txtMvTab.when,
      A = a.anim?.[w],
      text = a.kind === "text",
      L = txtMvList.filter((d) => d.cat.toLowerCase() === w && (text || !d.words)),
      d = A && ANIMS[A.type],
      used = ["in", "out", "loop"].filter((q) => a.anim?.[q]).length;
    return `<div class="txs">${fold(
      "moves",
      used ? T("Movement, {1}", used) : T("Movement"),
      `<div class="tabs mvt" role="tablist">${[
        ["in", "Comes in"],
        ["out", "Goes out"],
        ["loop", "All the time"],
      ]
        .map(
          ([k, n]) =>
            `<button role="tab" data-act="mv-tab" data-w="${k}" aria-selected="${w === k}">${T(n)}${a.anim?.[k] ? `<small>${esc(T(ANIMS[a.anim[k].type]?.name || ""))}</small>` : ""}</button>`,
        )
        .join(
          "",
        )}</div><ul class="cards mv" data-scroll="mv-${w}"><li class="card no${A ? "" : " on"}"><button class="face" data-act="mv-set" data-id="none">${T("None")}</button></li>${L.map((q) => `<li class="card${A?.type === q.id ? " on" : ""}"><button class="face" data-act="mv-set" data-id="${q.id}" aria-label="${esc(T(q.name))}"><canvas data-thumb="moves:${q.id}${text ? "" : ":box"}"></canvas></button><span class="nm">${esc(T(q.name))}</span></li>`).join("")}</ul>${
        A
          ? (w === "loop" ? row(a, "anim.loop.speed") : row(a, `anim.${w}.dur`)) +
            (text && d && !d.words
              ? pickRow(
                  "Moves",
                  `anim.${w}.by`,
                  [
                    ["letter", "letter by letter"],
                    ["word", "word by word"],
                    ["line", "line by line"],
                    ["all", "all in one"],
                  ],
                  A.by || d.by,
                )
              : "") +
            (text && w !== "loop" && (A.by || d.by) !== "all"
              ? row(a, `anim.${w}.overlap`) +
                pickRow(
                  "First",
                  `anim.${w}.order`,
                  [
                    ["start", "the first one"],
                    ["end", "the last one"],
                    ["middle", "the middle"],
                    ["edges", "both ends"],
                    ["random", "any order"],
                  ],
                  A.order || "start",
                )
              : "") +
            `<div class="row tight"><button data-act="mv-play">${T("Play it")}</button>${S.sel.length > 1 ? `<button data-act="mv-all">${T("Give it to all {1}", S.sel.length)}</button>` : ""}</div>`
          : ""
      }`,
      true,
    )}</div>`;
  },
});
act("mv-tab", (el) => {
  txtMvTab.when = el.dataset.w;
  changed();
});
const txtMvPlay = (a) => {
  const w = txtMvTab.when,
    A = a.anim?.[w];
  if (!A) return;
  if (w === "in") txtPlay(a.at, Math.min(a.at + A.dur + 0.35, a.at + a.dur - 0.04));
  else if (w === "out") txtPlay(Math.max(a.at, a.at + a.dur - A.dur - 0.35), a.at + a.dur + 0.1);
  else {
    const from = a.at + Math.min(a.anim.in?.dur || 0, a.dur * 0.5);
    txtPlay(from, Math.min(from + 1.8, a.at + a.dur - 0.04));
  }
};
act("mv-set", (el) => {
  const d = ANIMS[el.dataset.id];
  if (d) txtMvTab.when = d.cat.toLowerCase();
  const a = run("anim.set", { id: selected().id, when: txtMvTab.when, type: el.dataset.id });
  if (a) txtMvPlay(a);
});
act("mv-play", () => txtMvPlay(selected()));
act("mv-all", () => {
  const a = selected(),
    w = txtMvTab.when,
    A = a.anim[w];
  hold(T("Movement for all"));
  for (const i of picked())
    if (
      i !== a &&
      isVisual(i) &&
      i.kind !== "adjust" &&
      (i.kind === "text" || !ANIMS[A.type].words)
    ) {
      (i.anim ??= {})[w] = copyOf(A);
      if (i.kind === "text") txtTidyAnim(i);
    }
  keep();
});
document.addEventListener(
  "wheel",
  (e) => {
    const c = e.target.closest?.(".cats");
    if (c && !e.deltaX && c.scrollWidth > c.clientWidth) {
      c.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  },
  { passive: false },
);
