// The timeline: one drawn surface, so hundreds of pieces move as smoothly as three. Every drag ends in a command from core.js.
const tl = $("#tl"),
  tg = tl.getContext("2d"),
  RULER = 26,
  GAP = 2;
let rows = {},
  selKey = null,
  sy = 0,
  snapLine = null,
  whole = true;
const X = (t) => t * S.px - S.sx,
  secAt = (x) => (x + S.sx) / S.px;
const LANES = ["scale", "x", "y", "rot", "op", "speed", "vol", "pan"];
/** The graph shows on the Edit page, and on the Sound page when it is about sound. */
const laneOn = () =>
  !!S.lane &&
  S.work !== "colour" &&
  (selected()?.kind !== "sound" || /^(vol|pan|sfx|speed|pitch)/.test(S.lane)) &&
  (S.work !== "sound" || /^(vol|pan|sfx)/.test(S.lane));
function plan() {
  let y = RULER + GAP - sy;
  rows = {};
  const k = innerHeight < 760 || innerWidth < 700 ? 0.8 : S.work === "sound" ? 1.15 : 1;
  const only = S.work === "colour";
  if (only) y = RULER + GAP;
  for (const t of S.tracks) {
    if (
      (only && !t.main) ||
      (S.work === "sound" && !t.main && t.kind !== "audio" && t.kind !== "linked")
    ) {
      rows[t.id] = { y: -1e4, h: 0, t };
      continue;
    }
    const h = only ? Math.max(30, tl.clientHeight - RULER - 6) : Math.round(t.h * k);
    rows[t.id] = { y, h, t };
    y += h + GAP;
  }
  const need = y + sy + 6,
    H = tl.clientHeight,
    lane = laneOn(),
    lh = lane ? clamp(H - need, 84, 150) : 0;
  rows.lane = { y: lane ? Math.max(Math.min(y + 4, 1e4), H - lh) : 1e5, h: lh - 6 };
  if (lane && rows.lane.y > H - 60) rows.lane.y = H - lh;
  rows.need = need + lh;
}
const COL = {
  ground: "#101c15",
  row: "#17271e",
  ink: "#e9f3ed",
  dim: "#8fa79a",
  line: "rgba(205,226,214,.13)",
  clip: "#2c4a3a",
  image: "#3d4a2c",
  over: "#3a4763",
  text: "#7b5a24",
  shape: "#6b3f52",
  adjust: "#4d4d5e",
  linked: "#1f4a44",
  sound: "#25484f",
  music: "#4a3560",
  head: "#ff6a4d",
};
const box = (g, x, y, w, h, r) => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
};
/** A place whose file is gone: slanted lines, so it can't be taken for a dark shot. */
function gapIn(g, x, q, w) {
  g.fillStyle = "#3a211b";
  g.fillRect(x, q.y, w, q.h);
  g.strokeStyle = "rgba(255,106,77,.5)";
  g.lineWidth = 2;
  g.beginPath();
  const a = Math.max(x, 0),
    b = Math.min(x + w, tl.clientWidth);
  for (let k = a - q.h - ((a - x) % 12); k < b; k += 12) {
    g.moveTo(k, q.y + q.h);
    g.lineTo(k + q.h, q.y);
  }
  g.stroke();
}
function label(g, s, x, y, w) {
  if (w < 20) return;
  g.save();
  g.beginPath();
  g.rect(x, y - 12, w - 4, 20);
  g.clip();
  g.fillText(s, x + 6, y);
  g.restore();
}
const waveAt = (m, t) => m?.wave?.[Math.floor(t * 50)] ?? 0;
function wave(g, m, at, y, w, h, tt, lev, col) {
  if (!m?.wave) return;
  g.fillStyle = col;
  const a = Math.max(0, -at),
    b = Math.min(w, tl.clientWidth - at);
  for (let x = a - (a % 2); x < b; x += 2) {
    const t = x / S.px,
      v = Math.min(1, waveAt(m, tt(t)) * lev(t)),
      k = Math.max(0.6, v * (h - 4) * 0.5);
    g.fillRect(at + x, y + h / 2 - k, 1.3, k * 2);
  }
}
function levelLine(g, a, x, q, w) {
  g.strokeStyle = "#f2b84b";
  g.lineWidth = 1.2;
  g.beginPath();
  for (let i = Math.max(0, -x); i <= Math.min(w, tl.clientWidth - x); i += 4) {
    const yy = q.y + 3 + (1 - Math.min(1, val(a, "vol", i / S.px) / 1.4)) * (q.h - 6);
    i === Math.max(0, -x) ? g.moveTo(x + i, yy) : g.lineTo(x + i, yy);
  }
  g.stroke();
  for (const k of a.keys?.vol || []) {
    const kx = x + k.t * S.px,
      ky = q.y + 3 + (1 - Math.min(1, k.v / 1.4)) * (q.h - 6);
    g.fillStyle = "#f2b84b";
    g.fillRect(kx - 2.5, ky - 2.5, 5, 5);
  }
}
function drawTimeline() {
  const r = devicePixelRatio || 1,
    W = tl.clientWidth,
    H = tl.clientHeight;
  if (!W) return;
  if (tl.width !== Math.round(W * r) || tl.height !== Math.round(H * r)) {
    tl.width = Math.round(W * r);
    tl.height = Math.round(H * r);
  }
  plan();
  const g = tg;
  g.setTransform(r, 0, 0, r, 0, 0);
  g.fillStyle = COL.ground;
  g.fillRect(0, 0, W, H);
  g.textBaseline = "alphabetic";
  const M = mainTrack().id;
  for (const t of S.tracks) {
    const q = rows[t.id];
    if (q.y > H || q.y + q.h < 0) continue;
    g.fillStyle = COL.row;
    g.fillRect(0, q.y, W, q.h);
  }
  if (S.in != null) {
    const a = X(S.in),
      b = X(S.out ?? length());
    g.fillStyle = "rgba(57,217,138,.09)";
    g.fillRect(a, RULER, b - a, H);
  }
  const music = S.items.filter(
    (i) => i.kind === "sound" && src(i.src)?.beats?.length && src(i.src).music,
  );
  g.strokeStyle = "rgba(190,150,235,.26)";
  g.lineWidth = 1;
  for (const a of music)
    for (const b of src(a.src).beats) {
      const t = a.at + b - a.in;
      if (t < a.at || t > a.at + a.dur) continue;
      const x = Math.round(X(t)) + 0.5;
      if (x < 0 || x > W) continue;
      g.beginPath();
      g.moveTo(x, RULER);
      g.lineTo(x, Math.min(H, rows[a.tr].y + rows[a.tr].h));
      g.stroke();
    }
  for (const a of S.items) {
    const q = rows[a.tr];
    if (!q || q.y > H || q.y + q.h < RULER) continue;
    const x = X(a.at),
      w = a.dur * S.px;
    if (x > W || x + w < 0) continue;
    const t = q.t,
      m = a.src ? src(a.src) : null;
    g.globalAlpha = t.hide || t.mute || a.off ? 0.35 : 1;
    g.save();
    box(g, x + 0.5, q.y, Math.max(2, w - 1), q.h, 3);
    g.fillStyle =
      a.colour ||
      (a.kind === "clip"
        ? a.tr === M
          ? m?.kind === "image"
            ? COL.image
            : COL.clip
          : COL.over
        : a.kind === "sound"
          ? m?.music
            ? COL.music
            : COL.sound
          : COL[a.kind]);
    g.fill();
    g.clip();
    g.font = "600 12px Archivo";
    if (a.kind === "clip" && m?.strip) {
      const top = q.h > 44 ? 17 : 0,
        h = q.h - top,
        tw = Math.max(14, (m.strip.tw / m.strip.img.height) * h);
      for (let k = Math.max(0, Math.floor(-x / tw)); k * tw < w && x + k * tw < W; k++) {
        const f = clamp(
          Math.floor(fileTime(a, Math.min(a.dur, ((k + 0.5) * tw) / S.px)) / m.strip.step),
          0,
          m.strip.n - 1,
        );
        g.drawImage(
          m.strip.img,
          f * m.strip.tw,
          0,
          m.strip.tw,
          m.strip.img.height,
          x + k * tw,
          q.y + top,
          tw + 0.5,
          h,
        );
      }
      if (!top) {
        g.fillStyle = "rgba(16,28,21,.74)";
        g.fillRect(x, q.y, Math.min(w, g.measureText(nameOf(a)).width + 14), 17);
      }
    }
    const lost1 = a.src && (!m || m.lost);
    if (lost1) gapIn(g, x, q, w);
    if (a.kind === "sound" && !lost1) {
      wave(
        g,
        m,
        x,
        q.y + (q.h > 32 ? 12 : 0),
        w,
        q.h - (q.h > 32 ? 12 : 0),
        (s) => a.in + s * (a.speed ?? 1),
        (s) => val(a, "vol", s),
        m?.music ? "#c5a4ea" : "#7fc6d6",
      );
      levelLine(g, a, x, q, w);
      g.fillStyle = "rgba(10,18,13,.6)";
      if (a.fadeIn) {
        g.beginPath();
        g.moveTo(x, q.y);
        g.lineTo(x + a.fadeIn * S.px, q.y);
        g.lineTo(x, q.y + q.h);
        g.fill();
      }
      if (a.fadeOut) {
        g.beginPath();
        g.moveTo(x + w, q.y);
        g.lineTo(x + w - a.fadeOut * S.px, q.y);
        g.lineTo(x + w, q.y + q.h);
        g.fill();
      }
    }
    if (a.kind === "sound" && q.h <= 32) {
      g.fillStyle = "rgba(16,28,21,.7)";
      g.fillRect(x, q.y, Math.min(w, g.measureText(nameOf(a)).width + 12), q.h > 24 ? 16 : q.h);
    }
    const bits = lost1
      ? T("missing, add it again")
      : a.kind === "clip"
        ? [
            a.freeze ? T("freeze") : a.back ? T("backwards") : "",
            a.keys.speed?.length
              ? T("speed graph")
              : (a.speed ?? 1) !== 1
                ? num(a.speed, 2) + "x"
                : "",
            a.fx?.length ? T("{1} fx", a.fx.length) : "",
            a.grade ? T("graded") : "",
          ]
            .filter(Boolean)
            .join(", ")
        : "";
    g.fillStyle = a.kind === "text" ? "#ffeccb" : COL.ink;
    const ty = q.y + (a.kind === "sound" ? 12 : a.kind === "clip" ? 13 : q.h / 2 + 4);
    label(
      g,
      nameOf(a) +
        (bits && g.measureText(nameOf(a) + "   " + bits).width < x + w - Math.max(x, 0) - 14
          ? "   " + bits
          : ""),
      Math.max(x, 0),
      ty,
      x + w - Math.max(x, 0),
    );
    if (a.join && w > 12) {
      const J = joinSpan(a),
        jx = x - J.lead * S.px,
        jw = Math.max(10, J.dur * S.px),
        jn = JOINS[a.join.type]?.name || a.join.type;
      g.fillStyle = "rgba(242,247,244,.9)";
      g.beginPath();
      g.moveTo(jx, q.y + q.h);
      g.lineTo(jx + jw, q.y + (q.h > 44 ? 17 : 0));
      g.lineTo(jx + jw, q.y + q.h);
      g.fill();
      g.fillStyle = "#132119";
      g.font = "600 11px Archivo";
      const nw = g.measureText(jn).width;
      if (jw > nw * 1.6) g.fillText(jn, jx + jw - nw - 3, q.y + q.h - 4);
    }
    const dots = Object.entries(a.keys || {})
      .filter(([k]) => k !== "vol")
      .flatMap(([, v]) => v);
    if (dots.length && q.h > 22) {
      g.fillStyle = "#f2b84b";
      for (const k of dots) {
        const kx = X(a.at + k.t),
          ky = q.y + q.h - 6;
        g.beginPath();
        g.moveTo(kx, ky - 4);
        g.lineTo(kx + 4, ky);
        g.lineTo(kx, ky + 4);
        g.lineTo(kx - 4, ky);
        g.fill();
      }
    }
    g.restore();
    if (S.sel.includes(a.id)) {
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      box(g, x + 1, q.y + 1, Math.max(3, w - 2), q.h - 2, 3);
      g.stroke();
      g.fillStyle = "#fff";
      g.fillRect(x + 1, q.y + q.h / 2 - 8, 3, 16);
      g.fillRect(x + w - 4, q.y + q.h / 2 - 8, 3, 16);
    }
    if (glow[a.id] > performance.now()) {
      g.strokeStyle = "#39d98a";
      g.lineWidth = 3;
      box(g, x, q.y, w, q.h, 3);
      g.stroke();
      S.dirty = true;
    }
    g.globalAlpha = 1;
  }
  for (const t of S.tracks)
    if (t.kind === "linked")
      for (const a of on(M)) {
        const m = src(a.src),
          q = rows[t.id],
          x = X(a.at),
          w = a.dur * S.px;
        if (!m || x > W || x + w < 0) continue;
        g.globalAlpha = t.mute ? 0.35 : 1;
        g.save();
        box(g, x + 0.5, q.y, w - 1, q.h, 3);
        g.fillStyle = m.wave ? COL.linked : "rgba(31,74,68,.35)";
        g.fill();
        g.clip();
        if (m.wave) {
          wave(
            g,
            m,
            x,
            q.y,
            w,
            q.h,
            (s) => fileTime(a, s),
            (s) => val(a, "vol", s),
            "#74d3b6",
          );
          levelLine(g, a, x, q, w);
        } else {
          g.fillStyle = COL.dim;
          g.font = "12px Archivo";
          if (!m.lost) label(g, T("no sound"), x, q.y + q.h / 2 + 4, w);
        }
        g.restore();
        if (S.sel.includes(a.id)) {
          g.strokeStyle = "rgba(255,255,255,.6)";
          g.lineWidth = 1;
          box(g, x + 1, q.y + 1, w - 2, q.h - 2, 3);
          g.stroke();
        }
        g.globalAlpha = 1;
      }
  drawLane(g, W);
  g.fillStyle = "#0c1610";
  g.fillRect(0, 0, W, RULER);
  const step =
      [1 / FPS, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * S.px > 62) || 300,
    sub = step > 0.05 ? step / 5 : step;
  g.font = "12px Archivo";
  g.fillStyle = COL.dim;
  g.strokeStyle = "rgba(205,226,214,.34)";
  g.lineWidth = 1;
  for (let t = Math.floor(secAt(0) / sub) * sub; t < secAt(W); t += sub) {
    const x = Math.round(X(t)) + 0.5,
      big = Math.abs(t / step - Math.round(t / step)) < 1e-3;
    g.beginPath();
    g.moveTo(x, RULER);
    g.lineTo(x, RULER - (big ? 9 : 4));
    g.stroke();
    if (big && t >= -1e-6) g.fillText(tc(t), x + 4, 13);
  }
  if (S.in != null) {
    const a = X(S.in),
      b = X(S.out ?? length());
    g.fillStyle = "#39d98a";
    g.fillRect(a, RULER - 4, b - a, 4);
  }
  for (const m of S.markers) {
    const x = X(m.at);
    g.fillStyle = m.colour;
    g.beginPath();
    g.moveTo(x - 5, 1);
    g.lineTo(x + 5, 1);
    g.lineTo(x + 5, 9);
    g.lineTo(x, 15);
    g.lineTo(x - 5, 9);
    g.fill();
    g.globalAlpha = 0.6;
    g.fillRect(x - 0.5, 15, 1, H);
    g.globalAlpha = 1;
    if (m.name) {
      g.font = "600 11px Archivo";
      g.fillText(m.name, x + 7, RULER - 3);
    }
  }
  if (snapLine != null) {
    g.strokeStyle = "#39d98a";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(X(snapLine), RULER);
    g.lineTo(X(snapLine), H);
    g.stroke();
  }
  if (drag?.kind === "lasso") {
    g.fillStyle = "rgba(242,247,244,.12)";
    g.strokeStyle = "#f2f7f4";
    g.lineWidth = 1;
    g.fillRect(drag.x, drag.y, drag.nx - drag.x, drag.ny - drag.y);
    g.strokeRect(drag.x, drag.y, drag.nx - drag.x, drag.ny - drag.y);
  }
  const x = X(S.t);
  g.strokeStyle = COL.head;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(x, 10);
  g.lineTo(x, H);
  g.stroke();
  g.fillStyle = COL.head;
  g.beginPath();
  g.moveTo(x - 7, 2);
  g.lineTo(x + 7, 2);
  g.lineTo(x + 7, 12);
  g.lineTo(x, 20);
  g.lineTo(x - 7, 12);
  g.fill();
  if (S.lexAt) {
    const q = rows[S.lexAt.tr] || rows[M],
      lx = X(S.lexAt.t);
    g.fillStyle = "#39d98a";
    g.beginPath();
    g.moveTo(lx, q.y + 8);
    g.lineTo(lx + 13, q.y + 20);
    g.lineTo(lx + 5, q.y + 21);
    g.lineTo(lx + 1, q.y + 28);
    g.fill();
    g.font = "700 12px Archivo";
    box(g, lx + 13, q.y + 18, 32, 17, 3);
    g.fill();
    g.fillStyle = "#0e1a13";
    g.fillText(T("Lex"), lx + 19, q.y + 31);
  }
  for (const e of $$("#heads [data-tr]")) {
    const q = rows[e.dataset.tr];
    e.style.cssText =
      q && q.h && q.y < rows.lane.y ? `top:${q.y}px;height:${q.h}px` : "display:none";
  }
  const ln = $("#lane-head");
  if (ln)
    ln.style.cssText = laneOn()
      ? `top:${rows.lane.y - 4}px;height:${rows.lane.h + 10}px`
      : "display:none";
}
const glow = {};
/* The graph under the tracks: any setting of the picked item, effects and colour included. */
const laneItem = () => {
  const a = selected();
  return a && a.keys ? a : shotAt(S.t);
};
const span = (a) => {
  const m = meta(a, S.lane),
    s = m.soft || [m.min, m.max];
  let [lo, hi] = s;
  for (const k of a.keys?.[S.lane] || []) {
    lo = Math.min(lo, k.v);
    hi = Math.max(hi, k.v);
  }
  return [lo, hi];
};
const laneY = (v, a) => {
    const [lo, hi] = span(a),
      q = rows.lane;
    return q.y + 10 + (1 - (v - lo) / (hi - lo)) * (q.h - 20);
  },
  laneV = (y, a) => {
    const [lo, hi] = span(a),
      q = rows.lane,
      m = meta(a, S.lane);
    return clamp(hi - ((y - q.y - 10) / (q.h - 20)) * (hi - lo), m.min, m.max);
  };
function drawLane(g, W) {
  if (!laneOn()) return;
  const q = rows.lane,
    a = laneItem();
  g.fillStyle = "#0c1610";
  g.fillRect(0, q.y - 4, W, q.h + 12);
  if (!a) return;
  const m = meta(a, S.lane),
    [lo, hi] = span(a);
  g.save();
  g.beginPath();
  g.rect(0, q.y - 2, W, q.h + 4);
  g.clip();
  g.font = "11px Archivo";
  for (let i = 0; i <= 4; i++) {
    const v = lerp(lo, hi, i / 4),
      y = laneY(v, a);
    g.strokeStyle = COL.line;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
    if (i % 2 === 0) {
      g.fillStyle = COL.dim;
      g.fillText(m.unit(v), 4, y + (i === 4 ? 11 : -3));
    }
  }
  const list = on(a.tr).filter((b) => b.kind === a.kind);
  for (const b of list) {
    const me = b === a;
    if (!me && S.lane.startsWith("fx.")) continue;
    const x = X(b.at),
      w = b.dur * S.px;
    if (x > W || x + w < 0) continue;
    if (me) {
      g.fillStyle = "rgba(233,243,237,.05)";
      g.fillRect(x, q.y - 2, w, q.h + 4);
    }
    g.beginPath();
    for (let i = Math.max(0, -x); i <= Math.min(w, W - x) + 2; i += 2) {
      const yy = laneY(val(b, S.lane, Math.min(i, w) / S.px), a);
      i === Math.max(0, -x) ? g.moveTo(x + i, yy) : g.lineTo(x + Math.min(i, w), yy);
    }
    g.strokeStyle = "#8fb0ff";
    g.globalAlpha = me ? 1 : 0.3;
    g.lineWidth = me ? 2.2 : 1.2;
    g.stroke();
    g.globalAlpha = 1;
    if (me)
      (a.keys[S.lane] || []).forEach((k, i, ks) => {
        const kx = X(a.at + k.t),
          ky = laneY(k.v, a),
          hot = selKey === i;
        if (hot && !k.kind)
          for (const [hx, hy, ok] of handles(a, ks, i))
            if (ok) {
              g.strokeStyle = "#e9f3ed";
              g.lineWidth = 1;
              g.beginPath();
              g.moveTo(kx, ky);
              g.lineTo(hx, hy);
              g.stroke();
              g.fillStyle = "#e9f3ed";
              g.beginPath();
              g.arc(hx, hy, 4, 0, 7);
              g.fill();
            }
        g.fillStyle = hot ? "#fff" : "#8fb0ff";
        g.beginPath();
        if (k.kind === "hold") g.rect(kx - 5, ky - 5, 10, 10);
        else {
          g.moveTo(kx, ky - 6);
          g.lineTo(kx + 6, ky);
          g.lineTo(kx, ky + 6);
          g.lineTo(kx - 6, ky);
        }
        g.fill();
        if (hot) {
          g.font = "600 12px Archivo";
          g.fillStyle = COL.ink;
          g.fillText(m.unit(k.v), kx + 10, clamp(ky - 8, q.y + 12, q.y + q.h));
        }
      });
  }
  g.restore();
}
function handles(a, ks, i) {
  const k = ks[i],
    p = ks[i - 1],
    n = ks[i + 1];
  return [
    [X(a.at + k.t - (p ? Math.min(k.ix, k.t - p.t) : 0)), laneY(k.v + k.iy, a), !!p, "i"],
    [X(a.at + k.t + (n ? Math.min(k.ox, n.t - k.t) : 0)), laneY(k.v + k.oy, a), !!n, "o"],
  ];
}
const EASES = {
  smooth: [0.33, 0, 0.33, 0],
  out: [0, 0, 0.6, 0],
  in: [0.6, 0, 0, 0],
  sharp: [0.75, 0, 0.75, 0],
  over: [0.3, 0.35, 0.4, 0],
};
cmd(
  "graph.ease",
  "Shape a graph between its points: smooth, out, in, sharp, over, linear or hold",
  {
    id: "s? item",
    path: "s setting",
    kind: "s smooth, out, in, sharp, over, linear, hold",
    point: "n? only from this point on, counted from 0",
  },
  ({ id, path, kind, point }) => {
    const i = theId({ id }),
      ks = i.keys[path] || [];
    ks.forEach((k, n) => {
      if (point != null && n !== point) return;
      const b = ks[n + 1];
      if (!b) return;
      delete k.kind;
      if (kind === "linear" || kind === "hold") return void (k.kind = kind);
      const L = b.t - k.t,
        [o, oy, c, iy] = EASES[kind] || EASES.smooth,
        d = b.v - k.v;
      k.ox = o * L;
      k.oy = oy * d;
      b.ix = c * L;
      b.iy = iy * d;
      if (kind === "over") b.iy = 0.3 * d;
    });
    return i;
  },
);

/* The editing tools. Each is a command too. */
cmd(
  "item.trim",
  "Move the start or end of an item",
  { id: "s item", side: "s start or end", to: "n seconds on the timeline" },
  ({ id, side, to }) => {
    const a = theId({ id }),
      m = a.src && src(a.src),
      lim = m && m.kind !== "image" && !a.freeze;
    if (side === "end") {
      a.dur = Math.max(2 / FPS, to - a.at);
      if (m?.kind === "audio") a.dur = Math.min(a.dur, (m.dur - a.in) / (a.speed ?? 1));
      else if (lim) fitFile(a);
    } else {
      const d = clamp(
          to - a.at,
          -a.at - (a.tr === mainTrack().id && S.magnet ? 1e6 : 0),
          a.dur - 2 / FPS,
        ),
        sp = a.kind === "clip" ? (a.back ? 0 : val(a, "speed", 0)) : (a.speed ?? 1),
        ni = a.in + d * sp;
      const e = lim && ni < 0 ? -a.in / sp : d;
      if (lim) {
        if (a.back) {
          const u = used(a);
          a.dur -= e;
          for (const n in a.keys) a.keys[n] = a.keys[n].map((k) => ({ ...k, t: k.t - e }));
          if (a.in + used(a) > m.dur) a.dur += e;
          void u;
        } else {
          a.in += e * sp;
          a.dur -= e;
        }
      } else a.dur -= e;
      if (!a.back)
        for (const n in a.keys)
          a.keys[n] = a.keys[n]
            .map((k) => ({ ...k, t: k.t - e }))
            .filter((k) => k.t > -0.5 || a.keys[n].length === 1)
            .map((k) => ({ ...k, t: Math.max(0, k.t) }));
      if (!(a.tr === mainTrack().id && S.magnet)) a.at += e;
    }
    for (const n in a.keys) a.keys[n] = a.keys[n].filter((k) => k.t <= a.dur + 0.5);
    if (a.tr === mainTrack().id) pack();
    return a;
  },
);
cmd(
  "item.slip",
  "Show another moment of the same file, without moving the item",
  { id: "s item", in: "n start inside the file, seconds" },
  ({ id, in: i }) => {
    const a = theId({ id }),
      m = src(a.src);
    a.in = clamp(i, 0, Math.max(0, m.dur - (a.kind === "clip" ? used(a) : a.dur) - 0.02));
    return a;
  },
);
cmd(
  "item.roll",
  "Move the cut between two shots, keeping the length of the video",
  { id: "s the shot before the cut", to: "n seconds on the timeline" },
  ({ id, to }) => {
    const a = theId({ id }),
      b = on(a.tr).find((q) => Math.abs(q.at - a.at - a.dur) < 0.03);
    if (!b) throw new Error(T("There's no shot right after it"));
    const e = a.at + a.dur,
      d = clamp(to - e, -(a.dur - 0.1), b.dur - 0.1),
      was = a.dur;
    a.dur += d;
    fitFile(a);
    const real = a.dur - was;
    const sp = val(b, "speed", 0);
    if (b.src && src(b.src).kind !== "image" && b.in + real * sp < 0) {
      a.dur = was;
      return a;
    }
    b.in += src(b.src)?.kind === "image" ? 0 : real * sp;
    b.dur -= real;
    b.at += real;
    pack();
    return a;
  },
);
cmd(
  "item.slide",
  "Move a shot between its neighbours, which give and take the time",
  { id: "s item", by: "n seconds" },
  ({ id, by }) => {
    const a = theId({ id }),
      L = on(a.tr),
      i = L.indexOf(a),
      p = L[i - 1],
      n = L[i + 1];
    if (!p || !n) throw new Error(T("It needs a shot on both sides"));
    const d = clamp(by, -(p.dur - 0.1), n.dur - 0.1),
      was = p.dur;
    p.dur += d;
    fitFile(p);
    const r = p.dur - was,
      sp = val(n, "speed", 0);
    if (n.in + r * sp < 0) {
      p.dur = was;
      return a;
    }
    n.in += r * sp;
    n.dur -= r;
    n.at += r;
    a.at += r;
    pack();
    return a;
  },
);
cmd(
  "item.stretch",
  "Fit the same part of a clip into another length by changing its speed",
  { id: "s item", dur: "n seconds" },
  ({ id, dur }) => {
    const a = theId({ id });
    const u = a.kind === "clip" ? used(a) : a.dur * (a.speed ?? 1);
    if (!u) throw new Error(T("A still has no speed"));
    a.speed = clamp(u / dur, 0.1, 8);
    const k = u / a.speed / a.dur;
    for (const n in a.keys)
      a.keys[n] = a.keys[n].map((q) => ({ ...q, t: q.t * k, ox: q.ox * k, ix: q.ix * k }));
    delete a.keys.speed;
    a.dur = u / a.speed;
    if (a.tr === mainTrack().id) pack();
    return a;
  },
);
cmd(
  "item.back",
  "Play backwards, or forwards again",
  { id: "s? item" },
  (q) => {
    const a = theId(q);
    a.back = !a.back;
    return a;
  },
  { menu: "Clip", key: "shift+r" },
);
cmd(
  "item.freeze",
  "Freeze the frame at the playhead",
  { id: "s? item", dur: "n? seconds, 1 when left out" },
  (q) => {
    const a = q?.id ? theId(q) : shotAt(S.t);
    if (!a || a.kind !== "clip") throw new Error(T("Put the playhead on a clip first"));
    const l = S.t - a.at,
      f = fileTime(a, clamp(l, 0, a.dur)),
      // It looks as the shot does at this moment: what has a graph stands still at the value it has here.
      was = copyOf(a),
      now = Object.keys(a.keys)
        .filter((k) => k !== "speed" && a.keys[k].length)
        .map((k) => [k, val(a, k, l)]),
      b = l > 0.1 && a.dur - l > 0.1 ? call("item.split", { id: a.id, at: S.t }) : null,
      n = make("clip", a.tr, b ? b.at - 0.001 : a.at + a.dur - 0.001, q?.dur ?? 1, {});
    for (const k of ["id", "at", "dur", "join", "anim", "back", "speed"]) delete was[k];
    Object.assign(n, was, { in: f, freeze: true, keys: {} });
    for (const [k, v] of now) setBase(n, k, v);
    pack();
    return n;
  },
  { menu: "Clip", key: "shift+f" },
);
cmd(
  "item.closer",
  "Cut in closer at the playhead, or back out again",
  { id: "s? shot", at: "n? seconds on the timeline", by: "n? how much closer, 1.15 when left out" },
  (q) => {
    const at = q?.at ?? S.t,
      a = q?.id ? theId(q) : shotAt(at);
    if (!a || a.kind !== "clip") throw new Error(T("Nothing under the playhead to cut"));
    const b = call("item.split", { id: a.id, at: clamp(at, a.at, a.at + a.dur) }),
      was = b === a ? on(a.tr).find((p) => p !== a && Math.abs(p.at + p.dur - a.at) < 0.05) : a,
      wide = on(b.tr)
        .filter((p) => p.src === b.src && p.at < b.at - 0.01 && p !== was)
        .pop(),
      now = val(b, "scale", 0),
      // Closer already: the next cut goes back to where the same film was before.
      k =
        was &&
        wide &&
        was.src === b.src &&
        val(was, "scale", was.dur) > val(wide, "scale", 0) * 1.05
          ? val(wide, "scale", 0) / now
          : (q?.by ?? 1.15);
    if (b.keys.scale?.length) for (const p of b.keys.scale) p.v *= k;
    else b.scale = now * k;
    S.sel = [b.id];
    return b;
  },
  { menu: "Clip", key: "c" },
);
cmd(
  "item.off",
  "Switch an item off without deleting it, or on again",
  { id: "s? item" },
  (q) => {
    for (const a of q?.id ? [theId(q)] : picked()) a.off = !a.off;
  },
  { menu: "Clip", key: "shift+e" },
);
cmd(
  "item.adjust",
  "Add an adjustment layer: its effects and colour change everything under it",
  { at: "n? seconds", dur: "n? seconds" },
  (q) => {
    const at = q?.at ?? S.t,
      d = q?.dur ?? 3,
      n = make("adjust", freeTrack("video", at, d), at, d);
    S.sel = [n.id];
    return n;
  },
  { menu: "Clip" },
);
cmd(
  "item.detach",
  "Take the sound of a clip out as an item of its own",
  { id: "s? item" },
  (q) => {
    const a = theId(q),
      m = src(a.src);
    if (a.kind !== "clip" || !m.wave) throw new Error(T("This clip has no sound"));
    const n = make("sound", freeTrack("audio", a.at, a.dur), a.at, a.dur, {
      src: a.src,
      in: a.in,
      vol: a.vol,
      speed: a.speed,
      name: T("{1}, sound", fileName(m)),
    });
    // It goes on sounding the same: its graphs, its effects and the way it runs come along.
    const like = copyOf(a);
    for (const k of ["pan", "pitch", "back", "fadeIn", "fadeOut", "fadeShape"])
      if (like[k] != null) n[k] = like[k];
    n.fx = like.fx.filter((e) => SFX[e.type]);
    for (const k in like.keys)
      if (/^(vol|pan|speed)$/.test(k) || n.fx.some((e) => k.startsWith(`fx.${e.id}.`)))
        n.keys[k] = like.keys[k];
    a.vol = 0;
    delete a.keys.vol;
    return n;
  },
  { menu: "Clip" },
);
cmd(
  "item.select",
  "Pick items",
  { ids: "a item ids" },
  ({ ids }) => void (S.sel = ids.filter(item)),
  { quiet: true },
);
cmd("edit.all", "Pick everything", {}, () => void (S.sel = S.items.map((i) => i.id)), {
  key: "ctrl+a",
  menu: "Edit",
  quiet: true,
});
let clipboard = [];
cmd("edit.copy", "Copy", {}, () => void (clipboard = copyOf(picked())), {
  key: "ctrl+c",
  menu: "Edit",
  quiet: true,
});
cmd(
  "edit.cut",
  "Cut",
  {},
  () => {
    clipboard = copyOf(picked());
    call("item.remove", {});
  },
  { key: "ctrl+x", menu: "Edit" },
);
cmd(
  "edit.paste",
  "Paste at the playhead",
  {},
  () => {
    if (!clipboard.length) throw new Error(T("Nothing copied yet"));
    const o = Math.min(...clipboard.map((i) => i.at));
    S.sel = clipboard.map((c) => {
      const n = { ...copyOf(c), id: nid(c.kind[0]), at: S.t + c.at - o };
      if (n.tr !== mainTrack().id || !S.magnet)
        n.tr =
          track(n.tr) && n.tr !== mainTrack().id
            ? freeTrack(track(n.tr).kind, n.at, n.dur, n.tr)
            : freeTrack("video", n.at, n.dur);
      S.items.push(n);
      return n.id;
    });
    pack();
  },
  { key: "ctrl+v", menu: "Edit" },
);
const LOOKS_OF = [
  "grade",
  "fx",
  "scale",
  "x",
  "y",
  "rot",
  "op",
  "blend",
  "crop",
  "round",
  "masks",
  "anim",
  "style",
  "fit",
  "flipX",
  "flipY",
  "blurMove",
];
cmd(
  "edit.pasteLook",
  "Paste only the look: effects, colour, size and place",
  {},
  () => {
    const c = clipboard[0];
    if (!c) throw new Error(T("Nothing copied yet"));
    for (const a of picked())
      for (const k of LOOKS_OF)
        if (k in c && (k in a || k === "grade" || k === "anim")) a[k] = copyOf(c[k]);
  },
  { key: "ctrl+alt+v", menu: "Edit" },
);
cmd(
  "item.lift",
  "Delete and leave the hole",
  {},
  () => {
    // The hole would close with the next change, so closing holes goes off. Undo puts it back on.
    if (S.magnet) S.lifted = true;
    S.magnet = false;
    S.items = S.items.filter((i) => !S.sel.includes(i.id) || track(i.tr)?.lock);
    S.sel = S.sel.filter(item);
  },
  { key: "shift+Delete", menu: "Edit" },
);
cmd(
  "item.close",
  "Close every hole on the main track",
  {},
  () => {
    const m = S.magnet;
    S.magnet = true;
    pack();
    S.magnet = m;
  },
  { menu: "Clip" },
);
cmd(
  "item.trimHere",
  "Cut off everything before or after the playhead",
  { side: "s start or end" },
  ({ side }) => {
    const a =
      selected() && S.t > selected().at && S.t < selected().at + selected().dur
        ? selected()
        : shotAt(S.t);
    if (a) {
      const n = call("item.trim", { id: a.id, side, to: S.t });
      if (side === "start") S.t = n.at;
      return n;
    }
  },
);
KEYS.push(["q", "item.trimHere", { side: "start" }], ["w", "item.trimHere", { side: "end" }]);
cmd("item.nudge", "Move the picked items by frames", { by: "n frames" }, ({ by }) => {
  for (const a of picked())
    if (a.tr !== mainTrack().id || !S.magnet) a.at = Math.max(0, a.at + by / FPS);
});
KEYS.push(
  ["ctrl+ArrowLeft", "item.nudge", { by: -1 }],
  ["ctrl+ArrowRight", "item.nudge", { by: 1 }],
);
cmd(
  "item.onBeat",
  "Move every cut to the nearest beat of the music",
  { within: "n? most seconds a cut may move, 0.4 when left out" },
  (q) => {
    const w = q?.within ?? 0.4;
    if (nearBeat(0) == null) throw new Error(T("There's no beat here yet. Put music in first"));
    let n = 0;
    for (const a of on(mainTrack().id).slice(0, -1)) {
      const e = a.at + a.dur,
        b = nearBeat(e);
      if (b == null || Math.abs(b - e) < 0.02 || Math.abs(b - e) > w || b - a.at < 0.4) continue;
      call("item.trim", { id: a.id, side: "end", to: b });
      n++;
    }
    note(
      n
        ? n === 1
          ? T("1 cut moved to a beat")
          : T("{1} cuts moved to beats", n)
        : T("Every cut is already on a beat"),
    );
    return n;
  },
  { menu: "Clip" },
);
const nearBeat = (t) => {
  let b = null;
  for (const a of S.items)
    if (a.kind === "sound")
      for (const q of src(a.src)?.beats || []) {
        const k = a.at + q - a.in;
        if (k >= a.at && k <= a.at + a.dur && (b == null || Math.abs(k - t) < Math.abs(b - t)))
          b = k;
      }
  return b;
};
cmd(
  "marker.beats",
  "Put a marker on every beat",
  {},
  () => {
    const deaf = S.items.map((a) => src(a.src)).filter((m) => m?.music && !m.beats && !m.lost);
    if (deaf.length) {
      deaf.forEach(soundOf);
      throw new Error(T("The music is being read. Try again in a moment"));
    }
    for (const a of S.items)
      if (a.kind === "sound" && src(a.src)?.music)
        for (const q of src(a.src).beats || [])
          if (
            q >= a.in &&
            q <= a.in + a.dur &&
            !S.markers.some((m) => Math.abs(m.at - (a.at + q - a.in)) < 0.5 / FPS)
          )
            S.markers.push({ id: nid("n"), at: a.at + q - a.in, name: "", colour: "#c5a4ea" });
  },
  { menu: "Mark" },
);
cmd("marker.clear", "Remove all markers", {}, () => void (S.markers = []), { menu: "Mark" });
cmd(
  "marker.set",
  "Rename or colour a marker",
  { id: "s marker", set: "o {name, colour, at}" },
  ({ id, set }) => void Object.assign(S.markers.find((m) => m.id === id) || {}, set),
);

const TOOLS = [
  ["select", "Pick and move", "v", "sel"],
  ["blade", "Cut", "b", "cut"],
  ["ripple", "Trim and close the hole", "r", "ripple"],
  ["roll", "Move a cut", "n", "roll"],
  ["slip", "Slip: another moment of the file", "y", "slip"],
  ["slide", "Slide between neighbours", "u", "slide"],
  ["stretch", "Stretch: change speed by length", "x", "stretch"],
  ["graph", "Draw on the graph", "p", "graph"],
  ["hand", "Move the view", "h", "hand"],
];
cmd(
  "tool.set",
  "Choose the timeline tool",
  { tool: "s " + TOOLS.map((t) => t[0]).join(", ") },
  ({ tool }) => void (S.tool = tool),
  { quiet: true },
);
for (const t of TOOLS) KEYS.push([t[2], "tool.set", { tool: t[0] }]);
for (const [n, k, t, f] of [
  ["view.snap", "shift+n", "Snap to cuts and beats", () => (S.snap = !S.snap)],
  [
    "view.magnet",
    "shift+m",
    "Keep the main track without holes",
    () => {
      S.magnet = !S.magnet;
      if (S.magnet) pack();
    },
  ],
  ["view.fit", "shift+z", "Show the whole video", () => fit()],
  ["view.in", "=", "Zoom in", () => zoom(S.px * 1.25)],
  ["view.out", "-", "Zoom out", () => zoom(S.px / 1.25)],
])
  // Closing the holes moves shots, so that one is a step that can be undone.
  cmd(n, t, {}, () => void f(), { key: k, menu: "View", quiet: n !== "view.magnet" });
cmd(
  "view.graph",
  "Show the graph of a setting",
  { path: "s setting, or empty to close" },
  ({ path }) => void ((S.lane = path || ""), (selKey = null)),
  { quiet: true },
);
/** The ready shapes a graph can take after a point. */
const EASE_NAMES = [
  ["smooth", "Smooth"],
  ["out", "Ease out"],
  ["in", "Ease in"],
  ["sharp", "Sharp"],
  ["over", "Overshoot"],
  ["linear", "Linear"],
  ["hold", "Hold"],
];
function paintTools() {
  S.dirty = true;
  const st = (b) => `aria-pressed="${!!b}"`,
    a = laneItem(),
    fx = (a?.fx || []).flatMap((e) =>
      Object.entries(FX[e.type]?.params || {})
        .filter(([, d]) => typeof d.base === "number" && !d.options)
        .map(([k, d]) => [`fx.${e.id}.${k}`, own(T(FX[e.type].name) + ": " + T(d.name))]),
    ),
    more =
      S.lane && !LANES.includes(S.lane) && !fx.some((f) => f[0] === S.lane)
        ? [[S.lane, a ? meta(a, S.lane).name : S.lane]]
        : [];
  fill(
    $("#tools"),
    `<div class="seg" role="group" aria-label="${T("Tool")}">${TOOLS.map(([k, n, q, i]) => `<button data-run="tool.set" data-args="${attr({ tool: k })}" ${st(S.tool === k)} aria-label="${T(n)}" title="${T(n)} (${q.toUpperCase()})">${I[i]}</button>`).join("")}</div><button class="ic" data-run="item.split" aria-label="${T("Split at the playhead")}" title="${T("Split (S)")}">${I.split}</button><button class="ic" data-run="item.remove" aria-label="${T("Delete")}" title="${T("Delete")}">${I.del}</button><button class="ic" data-run="item.freeze" aria-label="${T("Freeze this frame")}" title="${T("Freeze this frame")}">${I.freeze}</button><button class="ic" data-run="item.back" aria-label="${T("Play backwards")}" title="${T("Play backwards")}">${I.reverse}</button><button class="ic" data-run="item.adjust" aria-label="${T("Add an adjustment layer")}" title="${T("Adjustment layer")}">${I.layer}</button><button class="ic" data-run="marker.add" aria-label="${T("Add a marker")}" title="${T("Marker (M)")}">${I.mark}</button><button class="ic tog" data-run="view.snap" ${st(S.snap)} aria-label="${T("Snap to cuts and beats")}" title="${T("Snap (Shift+N)")}">${I.snap}</button><button class="ic tog" data-run="view.magnet" ${st(S.magnet)} aria-label="${T("Keep the main track without holes")}" title="${T("No holes (Shift+M)")}">${I.link}</button><button data-run="item.onBeat" class="txt">${T("Cuts to beats")}</button><label class="pick">${T("Graph")}<select id="lane"><option value="">${T("Off")}</option>${[...LANES.filter((k) => a?.kind !== "sound" || ["vol", "pan", "speed"].includes(k)).map((k) => [k, PARAM[k].name]), ...fx, ...more].map(([k, n]) => `<option value="${k}"${S.lane === k ? " selected" : ""}>${esc(T(n))}</option>`).join("")}</select></label>${S.lane && a?.keys?.[S.lane]?.length ? `<select id="ease" aria-label="${T("Shape of the graph")}"><option value="">${T("Shape")}</option>${EASE_NAMES.map(([k, n]) => `<option value="${k}">${T(n)}</option>`).join("")}</select>` : ""}<span class="grow"></span><button class="ic" data-run="view.fit" aria-label="${T("Show the whole video")}" title="${T("Show all (Shift+Z)")}">${I.fit}</button><input type="range" id="zoom" min="1" max="7.2" step="0.01" value="${Math.log(S.px).toFixed(2)}" aria-label="${T("Zoom the timeline")}">`,
  );
  fill(
    $("#heads"),
    `<div class="corner"><button class="ic" data-act="add-track" aria-label="${T("Add a track")}">${I.plus}</button></div>` +
      S.tracks
        .map(
          (t) =>
            `<div data-tr="${t.id}" class="${t.h < 34 ? "low" : ""}"><b title="${esc(trackName(t))}">${esc(trackName(t))}</b><span>${t.kind === "audio" || t.kind === "linked" ? `<button data-run="track.set" data-args="${attr({ tr: t.id, set: { mute: !t.mute } })}" ${st(t.mute)} aria-label="${T("Mute {1}", esc(trackName(t)))}">${I.ear}</button><button data-run="track.set" data-args="${attr({ tr: t.id, set: { solo: !t.solo } })}" ${st(t.solo)} aria-label="${T("Hear only {1}", esc(trackName(t)))}">${I.solo}</button>` : `<button data-run="track.set" data-args="${attr({ tr: t.id, set: { hide: !t.hide } })}" ${st(t.hide)} aria-label="${T("Hide {1}", esc(trackName(t)))}">${I.eye}</button>`}<button data-run="track.set" data-args="${attr({ tr: t.id, set: { lock: !t.lock } })}" ${st(t.lock)} aria-label="${T("Lock {1}", esc(trackName(t)))}">${I.lock}</button></span></div>`,
        )
        .join("") +
      `<div id="lane-head"><b>${S.lane && a ? esc(T(meta(a, S.lane).name)) : ""}</b><small>${S.lane && a ? esc(nameOf(a)) : ""}</small>${S.lane && a && selKey != null && a.keys[S.lane]?.[selKey] ? `<button data-act="key-del">${T("Remove point")}</button>` : ""}</div>`,
  );
}
act("add-track", (el) => {
  const d = dialog(
    `<h2>${T("Add a track")}</h2><div class="row">${btn("Words", "track.add", { kind: "text" })}${btn("Picture over", "track.add", { kind: "video" })}${btn("Sound", "track.add", { kind: "audio" })}</div><h3>${T("Remove a track")}</h3><div class="row">${S.tracks
      .filter((t) => !t.main && t.kind !== "linked")
      .map((t) => btn(own(esc(trackName(t))), "track.remove", { tr: t.id }))
      .join("")}</div>`,
  );
  d.className = "";
  d.onclick = (e) => {
    if (e.target.closest("[data-run]")) setTimeout(() => d.close());
  };
});
const dropKey = () => {
  const a = laneItem(),
    ks = a?.keys[S.lane];
  if (!ks || selKey == null) return false;
  run("graph.set", { id: a.id, path: S.lane, points: ks.filter((_, i) => i !== selKey) });
  selKey = null;
  changed();
  return true;
};
act("key-del", dropKey);

function snapTo(t, skip) {
  if (!S.snap) return t;
  const pts = [0, S.t, ...S.markers.map((m) => m.at)];
  for (const i of S.items) {
    if (skip !== i.id && !skip?.includes?.(i.id)) pts.push(i.at, i.at + i.dur);
    if (i.kind === "sound" && src(i.src)?.music)
      for (const b of src(i.src).beats || [])
        if (b >= i.in && b <= i.in + i.dur) pts.push(i.at + b - i.in);
  }
  let best = null;
  for (const p of pts)
    if (Math.abs(p - t) * S.px < 8 && (best == null || Math.abs(p - t) < Math.abs(best - t)))
      best = p;
  snapLine = best;
  return best ?? Math.round(t * FPS) / FPS;
}
const rowAt = (y) => S.tracks.find((t) => y >= rows[t.id].y && y <= rows[t.id].y + rows[t.id].h);
function hit(x, y, touch) {
  const e = touch ? 15 : 7;
  if (y < RULER) return { kind: "ruler" };
  if (S.lane && y > rows.lane.y - 4) return { kind: "lane" };
  const t = rowAt(y);
  if (!t) return { kind: "empty" };
  if (t.kind === "linked") {
    const a = on(mainTrack().id).find((v) => x >= X(v.at) && x <= X(v.at + v.dur));
    return a ? { kind: "item", a, sound: true } : { kind: "empty", t };
  }
  for (const a of on(t.id).sort((p, q) => S.sel.includes(q.id) - S.sel.includes(p.id))) {
    const l = X(a.at),
      r = X(a.at + a.dur),
      ed = Math.min(e, (r - l) / 3),
      q = rows[t.id];
    if (a.kind === "sound" && S.sel.includes(a.id) && y < q.y + 10) {
      if (Math.abs(x - l - (a.fadeIn || 0) * S.px) < 7) return { kind: "fade", side: "fadeIn", a };
      if (Math.abs(x - r + (a.fadeOut || 0) * S.px) < 7)
        return { kind: "fade", side: "fadeOut", a };
    }
    if (x > l - 2 && x < l + ed) return { kind: "trim", side: "start", a };
    if (x > r - ed && x < r + 2) return { kind: "trim", side: "end", a };
    if (x >= l && x <= r) return { kind: "item", a };
  }
  return { kind: "empty", t };
}
const at = (e) => {
  const r = tl.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
let drag = null;
const fingers = new Map();
tl.addEventListener("pointerdown", (e) => {
  tl.focus({ preventScroll: true });
  tl.setPointerCapture(e.pointerId);
  const touch = e.pointerType === "touch",
    [x, y] = at(e),
    h = hit(x, y, touch);
  fingers.set(e.pointerId, x);
  closeMenu();
  if (e.button === 2) return;
  if (fingers.size === 2) {
    const v = [...fingers.values()];
    if (held != null) {
      restore(held);
      held = null;
    }
    drag = {
      kind: "pinch",
      d: Math.abs(v[0] - v[1]),
      px: S.px,
      t: secAt((v[0] + v[1]) / 2),
      c: (v[0] + v[1]) / 2,
    };
    return;
  }
  const scrub = () => {
    drag = { kind: "scrub", play: S.playing };
    toggle(false);
    seek(secAt(x));
  };
  if (e.button === 1 || S.tool === "hand") return void (drag = { kind: "pan", x, y, sx: S.sx, sy });
  if (h.kind === "ruler") return scrub();
  if (h.kind === "empty") {
    if (touch) return void (drag = { kind: "pan", x, y, sx: S.sx, sy, tap: true });
    drag = { kind: "lasso", x, y, nx: x, ny: y, was: e.shiftKey ? [...S.sel] : [] };
    return;
  }
  if (h.kind === "lane") {
    const a = laneItem();
    if (!a) return scrub();
    const ks = a.keys[S.lane] || [],
      near = (px, py) => Math.hypot(px - x, py - y) < (touch ? 18 : 10);
    if (selKey != null && ks[selKey] && !ks[selKey].kind)
      for (const [hx, hy, ok, side] of handles(a, ks, selKey))
        if (ok && near(hx, hy)) {
          hold(T("Shape the graph"));
          drag = { kind: "handle", a, i: selKey, side };
          return;
        }
    let i = ks.findIndex((k) => near(X(a.at + k.t), laneY(k.v, a)));
    if (!S.sel.includes(a.id)) S.sel = [a.id];
    const lt = secAt(x) - a.at;
    if (i < 0) {
      if (
        lt < 0 ||
        lt > a.dur ||
        (S.tool !== "graph" && Math.abs(laneY(val(a, S.lane, lt), a) - y) > 14)
      ) {
        selKey = null;
        const o = on(a.tr).find((v) => secAt(x) >= v.at && secAt(x) < v.at + v.dur);
        if (o && o !== a) {
          pick(o.id);
          return;
        }
        return scrub();
      }
      hold(T("Graph: {1}", T(meta(a, S.lane).name)));
      const v0 = S.tool === "graph" ? laneV(y, a) : val(a, S.lane, lt),
        nk = [...ks];
      if (!nk.length && lt > 0.1) nk.push(key(0, val(a, S.lane, 0)));
      nk.push(key(lt, v0));
      nk.sort((p, q) => p.t - q.t);
      i = nk.findIndex((k) => k.t === lt);
      a.keys[S.lane] = nk;
    } else hold(T("Graph: {1}", T(meta(a, S.lane).name)));
    selKey = i;
    drag = { kind: "key", a, i, draw: S.tool === "graph", last: lt };
    changed();
    return;
  }
  const { a } = h;
  if (track(a.tr).lock) return note(T("{1} is locked", trackName(track(a.tr))));
  if (S.tool === "blade") {
    const t = snapTo(secAt(x), a.id);
    snapLine = null;
    if (e.shiftKey) {
      hold(T("Cut everything here"));
      for (const i of S.items.filter((q) => t > q.at && t < q.at + q.dur))
        call("item.split", { id: i.id, at: t });
      return keep();
    }
    run("item.split", { id: a.id, at: t });
    return;
  }
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    S.sel = S.sel.includes(a.id) ? S.sel.filter((i) => i !== a.id) : [...S.sel, a.id];
    return changed();
  }
  if (!S.sel.includes(a.id)) S.sel = [a.id];
  else S.sel = [...S.sel.filter((i) => i !== a.id), a.id];
  selKey = null;
  toggle(false);
  const L = on(a.tr),
    n = L.indexOf(a);
  const k = h.kind === "trim" ? h.side : null;
  if (h.kind === "fade") {
    hold(T("Fade"));
    drag = { kind: "fade", a, side: h.side };
  } else if (S.tool === "roll" || (k && S.tool === "roll")) {
    const p = secAt(x) > a.at + a.dur / 2 ? a : L[n - 1];
    if (p) {
      hold(T("Move the cut"));
      drag = { kind: "roll", a: p };
    }
  } else if (S.tool === "slip" || (e.altKey && h.kind === "item" && a.src)) {
    hold(T("Slip"));
    drag = { kind: "slip", a, x, in: a.in };
  } else if (S.tool === "slide") {
    hold(T("Slide"));
    drag = { kind: "slide", a, x };
  } else if (S.tool === "stretch") {
    hold(T("Stretch"));
    drag = { kind: "stretch", a };
  } else if (k) {
    hold(T("Trim {1}", nameOf(a)));
    drag = {
      kind: "trim",
      a,
      side: k,
      ripple: S.tool === "ripple" && a.tr !== mainTrack().id,
      was: a.at + a.dur,
      lx: x,
    };
  } else {
    hold(T("Move {1}", nameOf(a)));
    drag = {
      kind: "move",
      a,
      off: secAt(x) - a.at,
      x,
      y,
      go: false,
      all: S.sel.length > 1 ? picked().map((i) => [i, i.at]) : null,
      was: a.at,
    };
  }
  changed();
  say(a);
});
tl.addEventListener("pointermove", (e) => {
  const [x, y] = at(e);
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, x);
  if (!drag) {
    const h = hit(x, y);
    tl.style.cursor =
      S.tool === "hand"
        ? "grab"
        : h.kind === "ruler"
          ? "col-resize"
          : h.kind === "trim" || h.kind === "fade"
            ? "ew-resize"
            : {
                  blade: "crosshair",
                  slip: "ew-resize",
                  roll: "col-resize",
                  slide: "ew-resize",
                  stretch: "ew-resize",
                }[S.tool] && h.a
              ? { blade: "crosshair" }[S.tool] || "ew-resize"
              : h.kind === "item"
                ? "grab"
                : "default";
    return;
  }
  const { a } = drag;
  switch (drag.kind) {
    case "pinch": {
      const v = [...fingers.values()];
      if (v.length > 1)
        zoom(drag.px * (Math.abs(v[0] - v[1]) / Math.max(20, drag.d)), drag.c, drag.t);
      return;
    }
    case "pan":
      if (Math.hypot(x - drag.x, y - drag.y) > 6) drag.tap = false;
      S.sx = clamp(drag.sx + drag.x - x, 0, maxX());
      sy = clamp(drag.sy + drag.y - y, 0, maxY());
      S.dirty = true;
      return;
    case "scrub":
      return seek(S.snap && !e.altKey ? snapTo(secAt(x)) : secAt(x));
    case "lasso": {
      drag.nx = x;
      drag.ny = y;
      const [l, r, t, b] = [
        Math.min(x, drag.x),
        Math.max(x, drag.x),
        Math.min(y, drag.y),
        Math.max(y, drag.y),
      ];
      if (r - l > 4) {
        S.sel = [
          ...new Set([
            ...drag.was,
            ...S.items
              .filter((i) => {
                const q = rows[i.tr];
                return X(i.at + i.dur) > l && X(i.at) < r && q.y + q.h > t && q.y < b;
              })
              .map((i) => i.id),
          ]),
        ];
      }
      S.dirty = true;
      return;
    }
    case "trim":
      if (a.tr === mainTrack().id && S.magnet && drag.side === "start") {
        const d = (x - drag.lx) / S.px;
        drag.lx = x;
        call("item.trim", { id: a.id, side: "start", to: a.at + d });
      } else {
        const end0 = a.at + a.dur;
        call("item.trim", { id: a.id, side: drag.side, to: snapTo(secAt(x), a.id) });
        if (drag.ripple && drag.side === "end") {
          const d = a.at + a.dur - end0;
          for (const q of on(a.tr)) if (q !== a && q.at >= end0 - 0.01) q.at += d;
        }
      }
      S.t = drag.side === "end" ? a.at + a.dur - 1 / FPS : a.at;
      break;
    case "move": {
      if (!drag.go && Math.hypot(x - drag.x, y - drag.y) < 5) return;
      drag.go = true;
      if (drag.all) {
        const d = snapTo(secAt(x) - drag.off, S.sel) - drag.was;
        for (const [i, w] of drag.all)
          if (i.tr !== mainTrack().id || !S.magnet) i.at = Math.max(0, w + d);
        break;
      }
      const to =
        a.tr === mainTrack().id && S.magnet
          ? secAt(x)
          : Math.max(0, snapTo(secAt(x) - drag.off, a.id));
      const end =
        S.snap && snapLine == null ? snapTo(secAt(x) - drag.off + a.dur, a.id) - a.dur : to;
      call("item.move", {
        id: a.id,
        at:
          snapLine != null && a.tr !== mainTrack().id
            ? Math.max(0, Math.abs(end - to) < 0.3 ? end : to)
            : to,
        tr: rowAt(y)?.id,
      });
      break;
    }
    case "slip":
      call("item.slip", {
        id: a.id,
        in: drag.in - ((x - drag.x) / S.px) * (a.kind === "clip" ? val(a, "speed", 0) : 1),
      });
      S.t = clamp(S.t, a.at, a.at + a.dur - 0.03);
      break;
    case "roll":
      try {
        call("item.roll", { id: a.id, to: snapTo(secAt(x), a.id) });
      } catch {}
      S.t = a.at + a.dur;
      break;
    case "slide":
      try {
        call("item.slide", { id: a.id, by: (x - drag.x) / S.px });
        drag.x = x;
      } catch (q) {
        note(T(q.message));
        drag = null;
      }
      break;
    case "stretch":
      try {
        call("item.stretch", { id: a.id, dur: Math.max(0.1, snapTo(secAt(x), a.id) - a.at) });
      } catch {}
      break;
    case "fade":
      a[drag.side] = clamp(
        drag.side === "fadeIn" ? secAt(x) - a.at : a.at + a.dur - secAt(x),
        0,
        a.dur,
      );
      break;
    case "key": {
      const ks = a.keys[S.lane];
      if (drag.draw && Math.abs(secAt(x) - a.at - drag.last) > 0.12) {
        const lt = clamp(secAt(x) - a.at, 0, a.dur);
        const old = ks.findIndex((k) => Math.abs(k.t - lt) < 0.06);
        if (old >= 0) ks.splice(old, 1);
        ks.push(key(lt, laneV(y, a), 0.05));
        ks.sort((p, q) => p.t - q.t);
        drag.last = lt;
        break;
      }
      if (drag.draw) break;
      const k = ks[drag.i];
      k.v = laneV(y, a);
      k.t = clamp(
        secAt(x) - a.at,
        (ks[drag.i - 1]?.t ?? -0.03) + 0.03,
        (ks[drag.i + 1]?.t ?? a.dur + 0.03) - 0.03,
      );
      if (S.lane === "speed") fitFile(a);
      break;
    }
    case "handle": {
      const ks = a.keys[S.lane],
        k = ks[drag.i],
        d = Math.abs(secAt(x) - a.at - k.t),
        v = laneV(y, a) - k.v;
      if (drag.side === "o") {
        k.ox = d;
        k.oy = v;
        if (!e.altKey && k.ix > 0) k.iy = (-v * k.ix) / Math.max(0.05, d);
      } else {
        k.ix = d;
        k.iy = v;
        if (!e.altKey && k.ox > 0) k.oy = (-v * k.ox) / Math.max(0.05, d);
      }
      break;
    }
  }
  S.dirty = true;
  light();
});
const end = (e) => {
  fingers.delete(e.pointerId);
  snapLine = null;
  const d = drag;
  drag = null;
  if (!d) return;
  if (d.kind === "pan" && d.tap) {
    S.sel = [];
    seek(secAt(d.x));
    return changed();
  }
  if (d.kind === "lasso") {
    if (Math.abs(d.nx - d.x) < 5) {
      S.sel = [];
      selKey = null;
      seek(secAt(d.x));
    }
    return changed();
  }
  if (!["scrub", "pan", "pinch"].includes(d.kind)) keep();
  S.dirty = true;
};
tl.addEventListener("pointerup", end);
tl.addEventListener("pointercancel", end);
tl.addEventListener("dblclick", (e) => {
  const [x, y] = at(e),
    h = hit(x, y);
  if (h.a) {
    pick(h.a.id);
    show("set");
  }
});
tl.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const [x, y] = at(e),
    h = hit(x, y);
  if (!h.a) return;
  if (!S.sel.includes(h.a.id)) pick(h.a.id);
  closeMenu();
  menu = document.createElement("div");
  menu.className = "menu";
  menu.dataset.name = "here";
  menu.innerHTML = [
    "item.split",
    "item.copy",
    "edit.copy",
    "edit.paste",
    "edit.pasteLook",
    "item.freeze",
    "item.back",
    "item.detach",
    "item.off",
    "item.remove",
    "item.lift",
  ]
    .map(
      (c) =>
        `<button data-run="${c}"><span>${esc(T(CMD[c].label || CMD[c].about))}</span><small>${keyOf(c)}</small></button>`,
    )
    .join("");
  document.body.append(menu);
  menu.style.left = clamp(e.clientX, 4, innerWidth - menu.offsetWidth - 4) + "px";
  menu.style.top = clamp(e.clientY, 4, innerHeight - menu.offsetHeight - 4) + "px";
});
const maxX = () => Math.max(0, (length() + 4) * S.px - tl.clientWidth),
  maxY = () => Math.max(0, rows.need - tl.clientHeight);
function zoom(px, cx = X(S.t), t = secAt(cx)) {
  whole = false;
  S.px = clamp(px, 3, 1300);
  S.sx = clamp(t * S.px - cx, 0, maxX());
  const z = $("#zoom");
  if (z) z.value = Math.log(S.px);
  S.dirty = true;
}
function fit() {
  whole = true;
  S.px = clamp((tl.clientWidth - 30) / Math.max(2, length()), 3, 1300);
  S.sx = 0;
  const z = $("#zoom");
  if (z) z.value = Math.log(S.px);
  S.dirty = true;
}
function follow() {
  const x = X(S.t);
  if (x > tl.clientWidth - 60 || x < 0) S.sx = clamp(S.t * S.px - tl.clientWidth * 0.2, 0, maxX());
}
tl.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const [x] = at(e);
    if (e.ctrlKey || e.metaKey || e.altKey) zoom(S.px * Math.exp(-e.deltaY * 0.004), x);
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !maxY())
      S.sx = clamp(S.sx + (e.deltaX || e.deltaY), 0, maxX());
    else sy = clamp(sy + e.deltaY, 0, maxY());
    S.dirty = true;
  },
  { passive: false },
);
document.addEventListener("input", (e) => {
  if (e.target.id === "zoom") zoom(Math.exp(+e.target.value));
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "lane") {
    S.lane = t.value;
    selKey = null;
    changed();
  }
  if (t.id === "ease" && t.value)
    run("graph.ease", { id: laneItem().id, path: S.lane, kind: t.value });
});
/* Anything dropped from the library: a clip, a sound, an effect, a look, words or a file from the computer. */
tl.addEventListener("dragover", (e) => {
  e.preventDefault();
  const [x] = at(e);
  snapLine = null;
  snapLine = snapTo(Math.max(0, secAt(x)));
  S.dirty = true;
});
tl.addEventListener("dragleave", () => {
  snapLine = null;
  S.dirty = true;
});
tl.addEventListener("drop", async (e) => {
  e.preventDefault();
  e.stopPropagation();
  const [x, y] = at(e),
    t = snapTo(Math.max(0, secAt(x))),
    tr = rowAt(y)?.id,
    h = hit(x, y);
  snapLine = null;
  if (e.dataTransfer.files.length) {
    for (const f of [...e.dataTransfer.files]) {
      const m = await importFile(f);
      if (!m.lost) run("item.add", { src: m.id, at: t, tr });
    }
    return;
  }
  const raw = e.dataTransfer.getData("text/x-do");
  if (!raw) return;
  const { cmd: c, args } = JSON.parse(raw);
  const n = run(c, { ...args, ...(h.a && !args.src ? { id: h.a.id } : {}), at: t, tr });
  if (n?.id) pick(n.id);
});
function say(a) {
  tl.setAttribute(
    "aria-label",
    T("Timeline. {1}, {2}, starts at {3}", nameOf(a), secs(a.dur), tc(a.at)),
  );
}
new ResizeObserver(() => {
  if (whole && S.items.length) fit();
  S.dirty = true;
}).observe(tl);
