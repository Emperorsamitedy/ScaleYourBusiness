// How Lex sees: real frames of the finished video or of a clip, as one small JPEG, with numbers measured from the same
// pixels. And what there is to work with: the files, and the lists of effects, titles, sounds and the rest.
const LEX_PIC = { sheet: [12, 6, 168], cut: [6, 6, 200], frame: [1, 1, 540], clip: [6, 6, 180] };

/** Light, colour and sharpness of a picture, 0 to 1, from every pixel given. */
function lexMeasure({ data: d, w, h }) {
  const n = w * h,
    y = new Float32Array(n);
  let r = 0,
    g = 0,
    b = 0,
    strong = 0,
    edge = 0;
  for (let i = 0; i < n; i++) {
    const p = d[i * 4],
      q = d[i * 4 + 1],
      s = d[i * 4 + 2];
    r += p;
    g += q;
    b += s;
    y[i] = (p * 0.2126 + q * 0.7152 + s * 0.0722) / 255;
    strong += (Math.max(p, q, s) - Math.min(p, q, s)) / 255;
  }
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < w - 1; i++) {
      const k = j * w + i;
      edge += Math.abs(4 * y[k] - y[k - 1] - y[k + 1] - y[k - w] - y[k + w]);
    }
  const o = Float32Array.from(y).sort(),
    f = (v) => +(v / n / 255).toFixed(2);
  return {
    light: +(y.reduce((p, q) => p + q, 0) / n).toFixed(2),
    dark5: +o[Math.floor(n * 0.05)].toFixed(2),
    bright95: +o[Math.floor(n * 0.95)].toFixed(2),
    red: f(r),
    green: f(g),
    blue: f(b),
    colour: +(strong / n).toFixed(2),
    sharp: +(edge / Math.max(1, (w - 2) * (h - 2))).toFixed(3),
  };
}
const lexCell = (g, x, y, text) => {
  g.fillStyle = "rgba(0,0,0,.75)";
  g.fillRect(x, y, 9 + text.length * 7, 17);
  g.fillStyle = "#fff";
  g.font = "12px Archivo, sans-serif";
  g.fillText(text, x + 4, y + 13);
};
/** A canvas as base64 JPEG, without the front of the address. */
const lexJpeg = (c) => c.toDataURL("image/jpeg", 0.8).split(",")[1] || "";

/** Frames of the finished video at these seconds, in one picture, and what was measured on each. */
async function lexFrames(times, cols, w, alive = () => true) {
  const h = Math.round((w * S.h) / S.w),
    c = document.createElement("canvas"),
    was = S.t,
    facts = [];
  c.width = cols * w;
  c.height = Math.ceil(times.length / cols) * h;
  const g = c.getContext("2d");
  if (S.playing) toggle(false);
  S.busy = true;
  try {
    for (const [i, t] of times.entries()) {
      if (!alive()) break;
      await Pic.settle(t, 1500);
      const x = (i % cols) * w,
        y = Math.floor(i / cols) * h,
        p = Pic.probe(64);
      g.drawImage(Pic.canvas, x, y, w, h);
      if (times.length > 1) lexCell(g, x, y, num(t, 2) + " s");
      if (p) facts.push({ t: lexR(t), ...lexMeasure(p) });
    }
  } finally {
    S.busy = false;
    S.t = was;
    S.dirty = true;
  }
  return { picture: lexJpeg(c), facts };
}
/** Moments of a file: sharp ones from the video itself, or from its strip when it doesn't open. */
async function lexMoments(m, times, cols, w) {
  const h = Math.round((w * (m.h || 16)) / (m.w || 9)),
    c = document.createElement("canvas");
  c.width = cols * w;
  c.height = Math.ceil(times.length / cols) * h;
  const g = c.getContext("2d");
  let el = null;
  if (m.kind === "video" && m.url) {
    el = document.createElement("video");
    Object.assign(el, { crossOrigin: "anonymous", muted: true, playsInline: true, src: m.url });
    const ok = await new Promise((r) => {
      el.onloadeddata = () => r(true);
      el.onerror = () => r(false);
      setTimeout(() => r(false), 8000);
    });
    if (!ok) el = null;
  }
  for (const [i, t] of times.entries()) {
    const x = (i % cols) * w,
      y = Math.floor(i / cols) * h;
    if (el) {
      el.currentTime = clamp(t, 0, Math.max(0, m.dur - 0.05));
      await new Promise((r) => {
        el.onseeked = r;
        setTimeout(r, 1200);
      });
      g.drawImage(el, x, y, w, h);
    } else if (m.strip) {
      const s = m.strip,
        k = clamp(Math.floor(t / (s.step || 1)), 0, s.n - 1);
      g.drawImage(s.img, k * s.tw, 0, s.tw, s.img.height, x, y, w, h);
    }
    if (times.length > 1) lexCell(g, x, y, num(t, 1) + " s");
  }
  if (el) el.src = "";
  return lexJpeg(c);
}
const lexSpread = (n, a, b) => Array.from({ length: n }, (_, i) => a + ((i + 0.5) / n) * (b - a));

/** look: {text, picture} or {refused}. */
async function lexLook(turn, q) {
  const V = LEX_PIC[q?.view];
  if (!V) return { refused: `view is one of ${LEX.VIEWS.join(", ")}` };
  const [n, cols, w] = V,
    L = length();
  if (q.view === "clip") {
    const m = src(q.id);
    if (!m) return { refused: `there is no file "${q.id}". Ask read_media for files` };
    if (m.kind === "audio") return { refused: "that file is a sound: there is nothing to see" };
    const a = clamp(q.from ?? 0, 0, m.dur || 0),
      b = clamp(q.to ?? (m.dur || 0), a, m.dur || 0);
    const at = m.kind === "image" ? [0] : lexSpread(n, a, b > a ? b : a + 0.1);
    return {
      file: m.id,
      moments: at.map(lexR),
      picture: await lexMoments(m, at, at.length > 1 ? cols : 1, at.length > 1 ? w : 360),
    };
  }
  if (!L) return { refused: "there is nothing on the timeline yet" };
  let at;
  if (q.view === "sheet") at = lexSpread(n, 0, L);
  else {
    const t = Number(q.at);
    if (!Number.isFinite(t) || q.at === null || t < 0 || t > L)
      return { refused: `at is a second between 0 and ${lexR(L)}` };
    at =
      q.view === "frame"
        ? [Math.min(t, L - 0.02)]
        : [-5, -3, -1, 0, 2, 4].map((k) => clamp(t + (k + 0.5) / FPS, 0, L - 0.02));
  }
  const r = await lexFrames(at, cols, w, () => !turn.stop);
  return { view: q.view, measured: r.facts, picture: r.picture };
}

/* ── What there is ── */
const lexSets = (params) =>
  Object.fromEntries(
    Object.entries(params || {}).map(([k, d]) => [
      k,
      d.options
        ? d.options.map((o) => (Array.isArray(o) ? o[0] : o)).slice(0, 12)
        : typeof d.base === "number"
          ? [d.min, d.max, d.base]
          : d.base,
    ]),
  );
function lexFiles() {
  const times = (id) => S.items.filter((i) => i.src === id).length,
    said = lexSaid();
  return media
    .filter((m) => !m.lost && !m.refused)
    .slice(0, 80)
    .map((m) => ({
      id: m.id,
      name: lexName(m, said),
      kind: m.music ? "music" : m.kind,
      ...(m.dur ? { dur: lexR(m.dur) } : {}),
      ...(m.w ? { shape: m.w > m.h ? "wide" : m.w === m.h ? "square" : "tall" } : {}),
      ...(m.of ? { part_of: m.of } : {}),
      used: times(m.id),
      ...(m.best?.length ? { lively: m.best.map((b) => b.map(lexR)) } : {}),
      ...(m.rating ? { rating: m.rating } : {}),
      ...(lexTagged(m) ? { product: true } : {}),
      ...(m.tags?.some((t) => lexSpoken(t, said))
        ? { tags: m.tags.filter((t) => lexSpoken(t, said)) }
        : {}),
      ...(m.quiet ? { silent: true } : {}),
      ...(m.busy ? { not_ready: true } : {}),
      ...(lexCards[m.id] ? { card: lexCards[m.id] } : {}),
    }));
}
/** read_media: files, or one of the lists, narrowed by the words of a search. */
function lexMedia({ what, search } = {}) {
  if (what === "files") return { files: lexFiles() };
  const R = {
    effects: FX,
    transitions: JOINS,
    looks: LOOKS,
    titles: TEXTS,
    movements: ANIMS,
    sounds: SOUNDS,
    "sound effects": SFX,
    "caption styles": TXT_CAPS,
    shapes: TXT_SHAPES,
    letters: TXT_FONTS,
  }[what];
  if (!R) return { refused: `what is one of ${LEX.MEDIA.join(", ")}` };
  const q = String(search || "")
      .toLowerCase()
      .split(/[\s,]+/)
      .filter((x) => x.length > 1),
    all = Object.entries(R).map(([id, x]) => ({
      id,
      name: x.name,
      group: x.cat,
      hay: `${id} ${x.name} ${x.cat || ""} ${x.sub || ""} ${x.about || ""} ${x.tags || ""}`.toLowerCase(),
      params: x.params,
    })),
    hits = q.length ? all.filter((x) => q.some((v) => x.hay.includes(v))) : all;
  // A narrow answer carries the settings; a wide one only the ids, so reading costs little.
  const few = hits.length <= 12;
  return {
    found: hits.length,
    ...(few
      ? {
          list: hits.map((x) => ({
            id: x.id,
            name: x.name,
            group: x.group,
            ...(x.params ? { settings: lexSets(x.params) } : {}),
          })),
        }
      : {
          groups: hits.reduce((o, x) => {
            (o[x.group || "all"] ??= []).push(x.id);
            return o;
          }, {}),
          note: "Search for one to get its settings.",
        }),
  };
}

/** Runs one tool call of Lex. Gives {text, picture?, error?}: text is what goes back, as JSON. */
async function lexTool(turn, name, input) {
  let r;
  try {
    if (name === "read_timeline") {
      if (turn.seen !== lexMark()) lexFresh(turn);
      r = lexTimeline();
    } else if (name === "read_media") r = lexMedia(input);
    else if (name === "look") r = await lexLook(turn, input || {});
    else if (name === "history") r = await lexHistory(turn, input);
    else if (Object.hasOwn(LEX.EDITS, name)) r = await lexEdit(turn, name, input);
    else r = { refused: `there is no tool called ${name}` };
  } catch (e) {
    console.error(name, e);
    r = { refused: e?.message || "that didn't work" };
  }
  const { picture, ...rest } = r;
  return {
    text: JSON.stringify(rest),
    ...(picture ? { picture } : {}),
    ...(r.refused ? { error: true } : {}),
  };
}

/* ── The cards: one small sheet a clip, made when the person first asks Lex here ── */
const LEX_SHEETS = { files: 24, moments: 6 };
/** The clips nobody has a card of yet, each as {id, at: seconds, picture}. */
async function* lexSheets(known, alive) {
  let n = 0;
  for (const m of media) {
    if (!alive() || n >= LEX_SHEETS.files) return;
    if (known.has(m.id) || m.kind === "audio" || m.of || m.local || m.lost || m.refused) continue;
    if (!m.strip && !m.url) continue;
    n++;
    const k = m.kind === "image" ? 1 : clamp(Math.ceil((m.dur || 1) / 2), 2, LEX_SHEETS.moments),
      at = m.kind === "image" ? [0] : lexSpread(k, 0, m.dur || 1);
    try {
      const picture = await lexMoments(m, at, Math.min(3, k), 200);
      if (picture) yield { id: m.id, at: at.map(lexR), dur: lexR(m.dur || 0), picture };
    } catch (e) {
      console.error("sheet", m.id, e);
    }
  }
}
