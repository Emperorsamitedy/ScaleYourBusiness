// Playing: video elements give the pictures, the sound desk (Mix, in sound.js) gives all sound and the clock.
const players = new Map();
let frameNo = 0;
/** While a file is made the full copies play, on the screen the small ones. export.js turns it on. */
const Fine = { on: false };
/** How many films may be open at once: each holds a decoder and a full picture on the graphics chip. A phone has few. */
const FILMS = matchMedia("(pointer: coarse)").matches ? 6 : 14;
const letGo = (p) => {
  if (p.still) return;
  p.el.pause();
  p.el.removeAttribute("src");
  p.el.load();
};
/** Closes the films that were asked for longest ago. Those of the picture on show were just asked for, so they stay. */
function makeRoom() {
  const now = performance.now(),
    L = [...players].filter(([, p]) => !p.still);
  if (L.length < FILMS) return;
  L.sort((a, b) => a[1].asked - b[1].asked);
  for (const [id, p] of L.slice(0, L.length - FILMS + 1))
    if (now - p.asked > 250) {
      letGo(p);
      players.delete(id);
      Pic.forget(id);
    }
}
function player(it) {
  const m = src(it.src),
    url = m && ((Fine.on && m.fullUrl) || m.url),
    pic = m?.kind === "image" && ((Fine.on && m.fullEl) || m.el);
  if (!m || m.lost || (!url && !pic)) return null;
  let p = players.get(it.id);
  if (p) p.asked = performance.now();
  if (p && p.src === m.id && p.from === (pic || url)) return p;
  const old = p;
  if (m.kind === "image") {
    let el = pic;
    if (!el) {
      el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => (S.dirty = true);
      el.src = url;
    }
    p = { el, src: m.id, from: pic || url, still: true };
    if (p.el instanceof HTMLCanvasElement) p.el.complete = true;
  } else {
    if (!old && !Fine.on) makeRoom();
    const el = document.createElement("video");
    el.crossOrigin = "anonymous";
    el.src = url;
    el.playsInline = true;
    el.preload = "auto";
    el.muted = true;
    p = { el, src: m.id, from: url, asked: performance.now() };
    el.addEventListener("seeked", () => (S.dirty = true));
    el.addEventListener("loadeddata", () => (S.dirty = true));
  }
  if (old) {
    letGo(old);
    Pic.forget(it.id);
  }
  players.set(it.id, p);
  return p;
}
setInterval(() => {
  for (const [id, p] of players)
    if (!item(id)) {
      letGo(p);
      players.delete(id);
      Pic.forget(id);
    }
}, 4000);
/** Brings an item's picture to second l of it. gpu.js calls this for every visible layer. */
function sync(it, l, live) {
  const p = player(it);
  if (!p) return null;
  p.used = frameNo;
  if (p.still) return p;
  const { el } = p,
    want = clamp(fileTime(it, l), 0, src(it.src).dur - 0.03),
    sp = it.back || it.freeze ? 0 : val(it, "speed", l) * S.rate;
  if (live && sp > 0.06 && sp <= 8) {
    p.to = null;
    const r = clamp(sp, 0.0625, 8);
    if (Math.abs(el.playbackRate - r) > 0.01) el.playbackRate = r;
    if (Math.abs(el.currentTime - want) > 0.2 && !el.seeking) el.currentTime = want;
    if (el.paused) el.play().catch(() => {});
  } else {
    if (!el.paused) el.pause();
    // Some browsers answer a jump with the start of the frame and not with the time asked for. Asking again would never end.
    const off = Math.abs(el.currentTime - want);
    if (!el.seeking && off > 0.015 && !(p.to === want && off < 0.05)) el.currentTime = p.to = want;
  }
  return p;
}
const seek = (t) => {
  S.t = clamp(t, 0, Math.max(0, length() - 1 / FPS));
  if (S.playing) Mix.start(S.t);
  S.dirty = true;
};
function toggle(v = !S.playing, rate = 1) {
  if (
    v &&
    (S.t >= (S.loop && S.out ? S.out : length()) - 0.05 || (S.loop && S.in != null && S.t < S.in))
  )
    S.t = S.loop ? (S.in ?? 0) : 0;
  S.playing = v;
  S.rate = rate;
  lastT = performance.now();
  if (v) Mix.start(S.t);
  else Mix.stop();
  S.dirty = true;
  $("#play").setAttribute("aria-label", v ? T("Pause") : T("Play"));
  $("#play").classList.toggle("on", v);
}
/** The second of the file a shot is first seen at: with a transition that is a little before its start. */
const firstFrame = (i) =>
  clamp(fileTime(i, i.join ? -joinSpan(i).lead : 0), 0.001, Math.max(0.001, src(i.src).dur - 0.03));
/** Gets the first frames of the shots from here on ready, as many as may be open at once. The loop below opens the later ones in time. */
function warmUp() {
  const L = S.items.filter((i) => i.kind === "clip" && !i.off && i.at + i.dur > S.t);
  for (const a of L.sort((p, q) => p.at - q.at).slice(0, FILMS - 2)) {
    const p = player(a);
    if (p && !p.still && p.el.currentTime === 0) p.el.currentTime = firstFrame(a);
  }
}
const drawn = [],
  ticks = [];
let lastT = 0,
  lastDrawn = 0;
function loop(now) {
  const dt = Math.min(1, (now - lastT) / 1000);
  lastT = now;
  if (S.playing) {
    S.t = Mix.time?.() ?? S.t + dt * S.rate;
    const end = S.loop && S.out ? S.out : length();
    if (S.t >= end || S.t < 0) {
      if (S.loop) {
        S.t = S.in ?? 0;
        Mix.start(S.t);
      } else {
        S.t = clamp(S.t, 0, Math.max(0, end - 0.001));
        toggle(false);
      }
    }
    S.dirty = true;
    follow();
  }
  if (S.dirty && !S.busy) {
    S.dirty = false;
    frameNo++;
    if (Pic.draw(S.t, S.playing)) setTimeout(() => (S.dirty = true), 60);
    if (S.playing)
      for (const n of S.items)
        if (n.kind === "clip" && n.at > S.t && n.at < S.t + 2.5) {
          const p = player(n);
          if (
            p &&
            !p.still &&
            p.used !== frameNo &&
            p.el.paused &&
            !p.el.seeking &&
            Math.abs(p.el.currentTime - firstFrame(n)) > 0.05
          )
            p.el.currentTime = firstFrame(n);
        }
    for (const p of players.values())
      if (!p.still && p.used !== frameNo && !p.el.paused) p.el.pause();
    drawTimeline();
    drawOver();
    $("#now").textContent = tc(S.t);
    $("#all").textContent = tc(length());
    if (now - lastDrawn > (S.playing ? 100 : 24)) {
      lastDrawn = now;
      for (const f of drawn)
        try {
          f();
        } catch (e) {
          console.error(e);
        }
    } else setTimeout(() => (S.dirty = true), 70);
  }
  for (const f of ticks) f(now);
  requestAnimationFrame(loop);
}
/** Guides and the handles of the picked layer, drawn above the picture and never in the finished file. */
function drawOver() {
  const c = $("#over"),
    W = c.clientWidth,
    H = c.clientHeight,
    r = devicePixelRatio || 1;
  if (!W) return;
  if (c.width !== Math.round(W * r)) c.width = Math.round(W * r);
  if (c.height !== Math.round(H * r)) c.height = Math.round(H * r);
  const g = c.getContext("2d");
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, W, H);
  g.lineWidth = 1;
  const G = S.guides;
  g.strokeStyle = "rgba(255,255,255,.55)";
  const line = (a, b, x, y) => {
    g.beginPath();
    g.moveTo(a, b);
    g.lineTo(x, y);
    g.stroke();
  };
  if (G.thirds)
    for (const k of [1 / 3, 2 / 3]) {
      line(W * k, 0, W * k, H);
      line(0, H * k, W, H * k);
    }
  if (G.centre) {
    line(W / 2, 0, W / 2, H);
    line(0, H / 2, W, H / 2);
  }
  if (G.safe) {
    g.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
    g.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
  }
  if (G.apps && S.ratio === "9:16") {
    g.fillStyle = "rgba(255,106,77,.24)";
    g.fillRect(0, 0, W, H * 0.11);
    g.fillRect(0, H * 0.79, W, H * 0.21);
    g.fillRect(W * 0.86, H * 0.42, W * 0.14, H * 0.37);
    g.fillStyle = "#fff";
    g.font = "600 12px Archivo";
    g.fillText(T("The apps cover these parts"), 8, H * 0.11 - 6);
  }
  const a = selected();
  if (
    !a ||
    !isVisual(a) ||
    a.kind === "adjust" ||
    S.playing ||
    S.t < a.at ||
    S.t >= a.at + a.dur ||
    S.work === "export"
  )
    return;
  const b = boxOf(a);
  if (!b) return;
  g.save();
  g.translate(W * (0.5 + b.x), H * (0.5 + b.y));
  g.rotate((b.rot * Math.PI) / 180);
  const k = W / S.w,
    w = b.w * k,
    h = b.h * k;
  g.strokeStyle = "#39d98a";
  g.lineWidth = 1.5;
  g.strokeRect(-w / 2, -h / 2, w, h);
  g.fillStyle = "#fff";
  for (const [x, y] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    g.beginPath();
    g.arc((x * w) / 2, (y * h) / 2, 5, 0, 7);
    g.fill();
  }
  line(0, -h / 2, 0, -h / 2 - 18);
  g.beginPath();
  g.arc(0, -h / 2 - 18, 5, 0, 7);
  g.fill();
  g.restore();
  for (const m of a.masks || [])
    if (m.on !== false) {
      g.save();
      g.translate(W * (0.5 + m.x), H * (0.5 + m.y));
      g.rotate((m.rot * Math.PI) / 180);
      Pic.shapePath(g, m, W, H);
      g.strokeStyle = "#f2b84b";
      g.setLineDash([5, 4]);
      g.stroke();
      g.restore();
    }
  for (const f of OVER) f(g, W, H, a);
}
const OVER = [];
/** The middle, size and turn of a layer, in the project's own pixels. */
function boxOf(a) {
  const l = S.t - a.at,
    s = val(a, "scale", l),
    at = { x: val(a, "x", l), y: val(a, "y", l), rot: val(a, "rot", l) };
  if (a.kind === "clip") {
    const m = src(a.src);
    if (!m?.w) return null;
    const q = m.w / m.h,
      A = S.w / S.h;
    let w = S.w,
      h = S.h;
    if (a.fit !== "stretch") {
      if (q > A === (a.fit === "fill")) w = h * q;
      else h = w / q;
    }
    return { ...at, w: w * s, h: h * s };
  }
  const d = SIZE[a.kind]?.(a) || [300, 120];
  return { ...at, w: d[0] * s, h: d[1] * s };
}
/** kind -> (item) => [width, height] in project pixels before its size setting. text.js fills words and shapes. */
const SIZE = {};
/* Moving, sizing and turning the picked layer on the picture itself. */
{
  const c = $("#over");
  let d = null;
  const at = (e) => {
    const r = c.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5];
  };
  const local = (a, b, x, y) => {
    const W = c.clientWidth,
      H = c.clientHeight,
      dx = (x - b.x) * W,
      dy = (y - b.y) * H,
      r = (-b.rot * Math.PI) / 180;
    return [dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r)];
  };
  c.addEventListener("pointerdown", (e) => {
    const [x, y] = at(e),
      k = c.clientWidth / S.w;
    c.setPointerCapture(e.pointerId);
    toggle(false);
    for (const f of OVER_DOWN) if ((d = f(x, y, e))) return hold(T("Move"));
    const a = selected(),
      b = a && isVisual(a) && a.kind !== "adjust" && S.t >= a.at && S.t < a.at + a.dur && boxOf(a);
    if (b) {
      const [lx, ly] = local(a, b, x, y),
        w = (b.w * k) / 2,
        h = (b.h * k) / 2;
      if (Math.hypot(lx, ly + h + 18) < 14) d = { kind: "turn", a };
      else if (Math.abs(Math.abs(lx) - w) < 14 && Math.abs(Math.abs(ly) - h) < 14)
        d = { kind: "size", a, s: val(a, "scale", S.t - a.at), r: Math.hypot(lx, ly) };
      else if (
        Math.abs(lx) < w &&
        Math.abs(ly) < h &&
        !(
          a.tr === mainTrack().id &&
          a.fit === "fill" &&
          b.w * k < c.clientWidth * 1.01 &&
          stackAt(x, y) !== a
        )
      )
        d = { kind: "move", a, x, y, px: b.x, py: b.y };
      if (d) return hold(T("Move {1}", nameOf(a)));
    }
    const t = stackAt(x, y);
    if (t) {
      const q = boxOf(t);
      pick(t.id);
      d = { kind: "move", a: t, x, y, px: q?.x ?? 0, py: q?.y ?? 0 };
      hold(T("Move {1}", nameOf(t)));
    } else toggle();
  });
  const stackAt = (x, y) =>
    [...S.tracks]
      .filter((t) => (t.kind === "video" || t.kind === "text") && !t.hide && !t.lock)
      .flatMap((t) =>
        on(t.id).filter((i) => S.t >= i.at && S.t < i.at + i.dur && i.kind !== "adjust"),
      )
      .find((i) => {
        const b = boxOf(i);
        if (!b) return false;
        const [lx, ly] = local(i, b, x, y),
          k = c.clientWidth / S.w;
        return Math.abs(lx) < (b.w * k) / 2 && Math.abs(ly) < (b.h * k) / 2;
      });
  c.addEventListener("pointermove", (e) => {
    if (!d) return;
    const [x, y] = at(e);
    if (d.f) return void (d.f(x, y, e), (S.dirty = true));
    const { a } = d,
      l = S.t - a.at;
    if (d.kind === "move") {
      let nx = d.px + x - d.x,
        ny = d.py + y - d.y;
      if (S.snap && !e.altKey) {
        if (Math.abs(nx) < 0.012) nx = 0;
        if (Math.abs(ny) < 0.008) ny = 0;
      }
      tweak(a, "x", nx);
      tweak(a, "y", ny);
    }
    if (d.kind === "size") {
      const b = boxOf(a),
        [lx, ly] = local(a, b, x, y);
      tweak(a, "scale", clamp((d.s * Math.hypot(lx, ly)) / d.r, 0.02, 8));
    }
    if (d.kind === "turn") {
      const b = boxOf(a);
      let r =
        (Math.atan2((y - b.y) * c.clientHeight, (x - b.x) * c.clientWidth) * 180) / Math.PI + 90;
      if (r > 180) r -= 360;
      if (S.snap) for (const q of [0, 90, -90, 180, 45, -45]) if (Math.abs(r - q) < 2.5) r = q;
      tweak(a, "rot", r);
    }
    S.dirty = true;
    light();
  });
  for (const n of ["pointerup", "pointercancel"])
    c.addEventListener(n, () => {
      if (d) {
        d = null;
        keep();
      }
    });
}
const OVER_DOWN = [];
cmd("play.toggle", "Play or pause", {}, () => toggle(), { key: " ", menu: "View", quiet: true });
cmd("play.seek", "Go to a time", { at: "n seconds" }, ({ at }) => seek(at), { quiet: true });
for (const [n, k, t, d] of [
  ["play.back", "ArrowLeft", "One frame back", -1],
  ["play.on", "ArrowRight", "One frame on", 1],
  ["play.back10", "shift+ArrowLeft", "Ten frames back", -10],
  ["play.on10", "shift+ArrowRight", "Ten frames on", 10],
])
  cmd(
    n,
    t,
    {},
    () => {
      toggle(false);
      seek(S.t + d / FPS);
    },
    { key: k, menu: "View", quiet: true },
  );
cmd("play.start", "Go to the start", {}, () => seek(0), { key: "Home", menu: "View", quiet: true });
cmd("play.end", "Go to the end", {}, () => seek(1e9), { key: "End", menu: "View", quiet: true });
const edges = () =>
  [
    ...new Set(S.items.flatMap((i) => [i.at, i.at + i.dur]).map((t) => Math.round(t * FPS) / FPS)),
  ].sort((a, b) => a - b);
cmd(
  "play.prev",
  "Go to the cut before",
  {},
  () =>
    seek(
      edges()
        .filter((t) => t < S.t - 0.02)
        .pop() ?? 0,
    ),
  { key: "ArrowUp", menu: "View", quiet: true },
);
cmd("play.next", "Go to the next cut", {}, () => seek(edges().find((t) => t > S.t + 0.02) ?? 1e9), {
  key: "ArrowDown",
  menu: "View",
  quiet: true,
});
cmd(
  "play.fast",
  "Play faster each press",
  {},
  () => toggle(true, S.playing ? Math.min(4, S.rate * 2) : 1),
  { key: "l", menu: "View", quiet: true },
);
cmd("play.pause", "Pause", {}, () => toggle(false), { key: "k", menu: "View", quiet: true });
cmd("play.loop", "Play the chosen part again and again", {}, () => void (S.loop = !S.loop), {
  key: "shift+l",
  menu: "View",
  quiet: true,
});
cmd(
  "mark.in",
  "Start the chosen part here",
  { at: "n? seconds" },
  (a) => void ((S.in = a?.at ?? S.t), S.out != null && S.out <= S.in && (S.out = null)),
  { key: "i", menu: "Mark" },
);
cmd(
  "mark.out",
  "End the chosen part here",
  { at: "n? seconds" },
  (a) => void ((S.out = a?.at ?? S.t), S.in == null && (S.in = 0)),
  { key: "o", menu: "Mark" },
);
cmd("mark.clear", "Forget the chosen part", {}, () => void (S.in = S.out = null), {
  key: "alt+x",
  menu: "Mark",
});
