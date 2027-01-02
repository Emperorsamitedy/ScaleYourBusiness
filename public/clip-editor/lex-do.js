// Lex at the same desk: the facts it is given, and its edits. An edit is a list of changes, each one of the editor's own
// commands. All of them are made or none: an id, a setting or a rule of the craft that is wrong takes the whole list back
// and says what was wrong and what would work. One request of a person is one step in History, however many edits it took.
const LEX_MAX = { changes: 40, say: 140, text: 2000, wait: 20_000 },
  lexR = (v) => Math.round(v * 100) / 100;
/** What a file shows, one card a clip, told by the server: {file id: {speech, shots: [{from, to, shows, product, text}]}}. */
let lexCards = {};
class LexNo extends Error {}
const lexNo = (s) => {
  throw new LexNo(s);
};

/* ── Names the person gave ── */
/* Names of files, tracks and markers, tags and notes can say more than the clips do (a customer, a street), and the edit
   doesn't need them: a file is "clip 3" to Lex. A name goes along once the person has used it in a request themselves. */
const lexSaid = () =>
    lexLog
      .filter((m) => m.who === "you")
      .map((m) => m.text)
      .join("\n")
      .toLowerCase(),
  lexSpoken = (name, said) => {
    const s = String(name || "")
      .toLowerCase()
      .replace(/\.[a-z0-9]{2,4}$/, "")
      .trim();
    return s.length > 2 && said.includes(s);
  },
  LEX_TRACKS = new Set(["Words", "Over", "Main", "Clip sound", "Effects", "Music"]),
  lexKind = (m) => ({ image: "picture", audio: "sound" })[m.kind] || "clip",
  /** Made in the editor: its name is ours. */
  lexOurs = (m) => !!(m.sound || m.made);
function lexName(m, said) {
  if (!m || lexOurs(m) || lexSpoken(m.name, said)) return m?.name;
  const same = media.filter((q) => !lexOurs(q) && lexKind(q) === lexKind(m));
  return `${lexKind(m)} ${same.indexOf(m) + 1}`;
}

/* ── The video as the rules see it ── */
const lexTagged = (m) => !!m?.tags?.some((t) => /^(product|term[eé]k)$/i.test(t));
/** True when a stretch of a file shows the product: its card says so, or the person tagged it. */
function lexProduct(i) {
  const m = src(i.src);
  if (lexTagged(m)) return true;
  if (m?.kind === "image") return !!lexCards[i.src]?.shots?.some((s) => s.product);
  const to = i.in + Math.max(0.05, used(i));
  return !!lexCards[i.src]?.shots?.some((s) => s.product && s.from < to && s.to > i.in);
}
function lexFacts() {
  const main = mainTrack().id,
    hide = new Set(S.tracks.filter((t) => t.hide).map((t) => t.id)),
    layers = S.items.filter((i) => i.kind === "adjust" && !i.off && !hide.has(i.tr) && i.grade),
    steps = (i) => (i.grade && i.grade.on !== false ? i.grade.nodes : []),
    waves = {};
  const items = S.items
    .filter((i) => !hide.has(i.tr))
    .map((i) => {
      const m = i.src ? src(i.src) : null,
        o = { id: i.id, kind: i.kind, main: i.tr === main, off: !!i.off, at: i.at, dur: i.dur };
      if (m && m.kind !== "image") {
        if (m.wave) waves[i.src] = m.wave;
        Object.assign(o, {
          src: i.src,
          in: i.in ?? 0,
          used: used(i),
          talks: !!(m.voice || lexCards[i.src]?.speech) && !m.music,
          mute: (i.vol ?? 1) === 0 || !!track(i.tr)?.mute || m.quiet === true,
          back: !!i.back,
          freeze: !!i.freeze,
          ...(m.dur ? { file: m.dur } : {}),
        });
      }
      if (i.kind === "text") {
        const e = txtEdges([i]);
        Object.assign(o, {
          text: i.text,
          cap: !!i.cap,
          one: !!i.cap && TXT_CAPS[i.capStyle]?.geo.per === 1,
          heard: i.cap && i.real ? i.words : null,
          ...(e && [e.a, e.b, e.l, e.r].every(Number.isFinite) ? { box: e } : {}),
        });
      }
      if (isPicture(i)) {
        o.join = i.join && i.join.type !== "cut" ? i.join.type : null;
        o.fx = !!i.fx?.some((f) => f.on !== false);
        o.product = lexProduct(i);
        if (o.product)
          o.grade = [
            ...steps(i),
            ...layers.filter((a) => a.at < i.at + i.dur && a.at + a.dur > i.at).flatMap(steps),
          ];
      }
      if (isVisual(i))
        o.moves = Object.values(i.keys || {}).flatMap((k) => (k.length > 1 ? [k[1].t] : []));
      return o;
    });
  return { w: S.w, h: S.h, limit: S.master.limit, ceil: S.master.ceil, waves, items };
}
/** A fault keeps its name while other things move, so only what an edit itself caused is refused. */
const lexFault = (f) => [f.rule, f.id, f.n.side ?? f.n.setting ?? ""].join("|");

/** Everything Lex reads before it acts: short, and with the ids the commands take. */
function lexTimeline() {
  const d = describe(),
    f = lexFacts(),
    said = lexSaid();
  delete d.library;
  delete d.playhead;
  delete d.selected;
  for (const o of d.tracks) {
    if (!LEX_TRACKS.has(o.name) && !lexSpoken(o.name, said)) delete o.name;
    if (track(o.id).lock) o.locked = 1;
  }
  d.markers = S.markers.map((m) => ({
    id: m.id,
    at: lexR(m.at),
    ...(m.name === T("Speech joined here") || lexSpoken(m.name, said) ? { name: m.name } : {}),
  }));
  for (const o of d.items) {
    const i = item(o.id);
    if (i.src) o.name = lexName(src(i.src), said);
    if (i.kind === "text") {
      o.says = String(i.text).slice(0, 200);
      o.y = lexR(i.y ?? 0);
      if (i.size) o.size = Math.round(i.size);
      if (i.cap) o.caption = i.capStyle || true;
      delete o.name;
    }
    for (const [k, base] of [
      ["speed", 1],
      ["vol", 1],
      ["op", 1],
      ["rot", 0],
      ["x", 0],
    ])
      if (typeof i[k] === "number" && Math.abs(i[k] - base) > 1e-3) o[k] = lexR(i[k]);
    if (i.off) o.off = 1;
    if (i.back) o.backwards = 1;
    if (i.masks?.length) o.masks = i.masks.length;
    const look = i.grade?.nodes?.find((n) => n.look);
    if (look) o.look = look.look;
  }
  const faults = LEX_RULES.faults(f);
  return {
    ...d,
    sound: {
      vol: S.master.vol ?? 1,
      limiter: S.master.limit !== false,
      ...(sndWhole?.got
        ? {
            loudness: lexR(sndWhole.got.integrated),
            peak: lexR(sndWhole.got.truePeak),
            measured: sndWhole.at === sndMixKey() ? "now" : "before the last change",
          }
        : {}),
    },
    numbers: LEX_RULES.numbers(f),
    ...(faults.length ? { faults: faults.slice(0, 12).map((x) => x.say) } : {}),
  };
}

/* ── Settings, read strictly ── */
/** The names closest to a wrong one, so the next try is right. */
function lexNear(list, v) {
  const q = String(v ?? "").toLowerCase(),
    parts = q.match(/[a-z]{3,}|\d+/g) || [q];
  const hit = list.filter((k) => parts.some((p) => k.toLowerCase().includes(p.slice(0, 5))));
  return (hit.length ? hit : list).slice(0, 8).join(", ");
}
const lexOne = (what, R, v) =>
  Object.hasOwn(R, v)
    ? v
    : lexNo(`there is no ${what} called "${v}". Close: ${lexNear(Object.keys(R), v)}`);
const lexList = (v) =>
  Array.isArray(v)
    ? v
    : String(v)
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
const lexNum = (k, v, lo = -1e5, hi = 1e5) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) lexNo(`${k} takes a number`);
  if (n < lo - 1e-9 || n > hi + 1e-9)
    lexNo(`${k} goes from ${lo} to ${hi}, and ${n} is outside it`);
  return n;
};
const lexYes = (k, v) =>
  v === true || v === "true"
    ? true
    : v === false || v === "false"
      ? false
      : lexNo(`${k} is true or false`);
/** A value by the definition of its setting: a range, a list to pick from, yes or no, a colour, or words. */
function lexBy(k, d, v) {
  if (d.options) {
    const L = d.options.map((o) => (Array.isArray(o) ? o[0] : o)),
      hit = L.find((o) => String(o) === String(v));
    return hit ?? lexNo(`${k} is one of ${L.slice(0, 30).join(", ")}`);
  }
  if (typeof d.base === "boolean") return lexYes(k, v);
  if (typeof d.base === "string") {
    if (d.base[0] !== "#") return String(v).slice(0, 200);
    return /^#[0-9a-f]{6}$/i.test(v) ? v : lexNo(`${k} is a colour such as #1a2b3c`);
  }
  return lexNum(k, v, d.min, d.max);
}
const lexColour = (k, v) =>
  /^#[0-9a-f]{6}$/i.test(v) ? v : lexNo(`${k} is a colour such as #1a2b3c`);
const LEX_PLAIN = [
    ...["scale", "x", "y", "rot", "op", "speed", "vol", "pan", "round", "blurMove"],
    ...["crop.0", "crop.1", "crop.2", "crop.3"],
  ],
  LEX_MASK = ["x", "y", "w", "h", "rot", "soft", "round"],
  LEX_CURVES = /^(curve[RGB]?|hv[hsl]|lvs|svs)$/;
/** A setting of words or of a shape: its place in the style is checked against what a style holds. */
function lexStyle(it, k, v) {
  if (k === "text" || k === "label") return String(v).slice(0, LEX_MAX.text);
  if (k === "font") return String(v);
  if (k === "hi.w") return lexList(v).map((n) => lexNum(k, n, 0, 999));
  const p = PARAM[k] || PARAM["style." + k];
  if (p) return lexNum(k, v, p.min, p.max);
  const style = it?.kind === "shape" ? txtShapeStyle(it) : it ? txtFull(it) : TXT_BASE,
    was = k
      .split(".")
      .reduce((o, q) => (o && Object.hasOwn(Object(o), q) ? o[q] : undefined), style);
  if (/^(line|label|value|stars|count|draw|pace|sw|sh)$/.test(k) && was === undefined)
    return typeof v === "string" && /^#/.test(v) ? lexColour(k, v) : v;
  if (was === undefined || (was && typeof was === "object"))
    lexNo(
      `there is no setting "${k}" on this. It has ${Object.keys(style).slice(0, 24).join(", ")}`,
    );
  if (typeof was === "boolean") return lexYes(k, v);
  if (typeof was === "number") return lexNum(k, v, -1000, 4000);
  return was?.[0] === "#" ? lexColour(k, v) : String(v).slice(0, 200);
}
/** The settings inside a change, command by command. */
function lexSetting(name, a, k, v) {
  const it = item(a.id);
  if (name === "item.set") {
    if (!LEX_PLAIN.includes(k)) lexNo(`item.set has ${LEX_PLAIN.join(", ")}, and no "${k}"`);
    return lexNum(k, v, PARAM[k].min, PARAM[k].max);
  }
  if (/^(text|shape)\./.test(name)) return lexStyle(name.endsWith(".add") ? null : it, k, v);
  if (name.startsWith("mask.")) {
    if (k === "inv" || k === "on") return lexYes(k, v);
    if (!LEX_MASK.includes(k)) lexNo(`a mask has ${LEX_MASK.join(", ")}, inv and on`);
    return lexNum(k, v, PARAM["mask." + k].min, PARAM["mask." + k].max);
  }
  if (name.startsWith("fx.")) {
    const type = a.type ?? it?.fx?.find((e) => String(e.id) === String(a.fx))?.type,
      d = FX[type]?.params?.[k];
    return d
      ? lexBy(k, d, v)
      : lexNo(`${type} has the settings ${Object.keys(FX[type]?.params || {}).join(", ")}`);
  }
  if (name.startsWith("join.")) {
    const d = JOINS[a.type]?.params?.[k];
    return d
      ? lexBy(k, d, v)
      : lexNo(
          `${a.type} has the settings ${Object.keys(JOINS[a.type]?.params || {}).join(", ") || "none"}`,
        );
  }
  if (name.startsWith("desk.")) {
    const row = a.on === "master" ? S.master.fx : track(a.on)?.fx,
      type = a.type ?? row?.[a.fx]?.type,
      d = SFX[type]?.params?.[k];
    return d
      ? lexBy(k, d, v)
      : lexNo(`${type} has the settings ${Object.keys(SFX[type]?.params || {}).join(", ")}`);
  }
  if (name === "grade.set") {
    if (k === "bw" || k === "on") return lexYes(k, v);
    if (k === "cam") return lexOne("camera", CAMERA, v);
    if (LEX_CURVES.test(k)) {
      const L = String(v)
        .trim()
        .split(/[\s,]+/)
        .map((q) => q.split("/").map(Number));
      return L.length > 1 && L.every((q) => q.length === 2 && q.every((n) => n >= -1 && n <= 1))
        ? L
        : lexNo(`${k} is a list of points, such as 0/0 0.5/0.55 1/1`);
    }
    const d = PARAM["grade." + k];
    return d ? lexNum(k, v, d.min, d.max) : lexNo(`there is no colour setting "${k}"`);
  }
  if (name === "grade.select")
    return /^(inv|show|on)$/.test(k)
      ? lexYes(k, v)
      : /^([hsl][01]|soft)$/.test(k)
        ? lexNum(k, v, 0, 1)
        : lexNo("grade.select has h0, h1, s0, s1, l0, l1, soft, inv, show and on");
  if (name === "grade.window")
    return /^w_(x|y|w|h|rot|soft)$/.test(k)
      ? lexNum(k, v, PARAM["grade." + k]?.min ?? -360, PARAM["grade." + k]?.max ?? 360)
      : lexNo("grade.window has w_x, w_y, w_w, w_h, w_rot and w_soft");
  const own = {
    "track.set": { hide: 1, mute: 1, solo: 1, vol: [0, 2], pan: [-1, 1], name: "" },
    "marker.set": { name: "", colour: "#", at: [0, 1e4] },
    "media.set": { rating: [0, 5], tags: [], name: "", bin: "", colour: "#", note: "" },
    "master.set": { vol: [0, 2], lift: [-24, 24], limit: 1, ceil: [-12, 0] },
  }[name];
  if (!own || !Object.hasOwn(own, k))
    lexNo(`${name} has ${Object.keys(own || {}).join(", ")}, and no "${k}"`);
  const d = own[k];
  return d === 1
    ? lexYes(k, v)
    : d === "#"
      ? lexColour(k, v)
      : d === ""
        ? String(v).slice(0, 200)
        : d.length
          ? lexNum(k, v, ...d)
          : lexList(v).slice(0, 20);
}
/** Lists a command picks from, by the name of its setting. */
const lexKinds = (name, k) =>
  ({
    "fx.type": ["effect", FX],
    "join.type": ["transition", { cut: 1, ...JOINS }],
    "join.types": ["transition", JOINS],
    "desk.type": ["sound effect", SFX],
    "anim.type": ["movement", { none: 1, ...ANIMS }],
    "look.look": ["look", LOOKS],
    "text.preset": ["title", TEXTS],
    "shape.shape": ["shape", TXT_SHAPES],
    "caption.style": ["caption style", TXT_CAPS],
    "sound.id": name === "sound.add" ? ["sound", SOUNDS] : null,
    "mask.shape": ["mask", MASKS],
  })[name.split(".")[0] + "." + k];
/** When the item may be left out: the command then works on all of them, or on a second. */
const LEX_ALL = new Set(
    "join.clear join.put caption.style caption.shift sound.duck sound.fit fx.put fx.clear".split(
      " ",
    ),
  ),
  /** Commands that go on for seconds after they are called. They are made alone. */
  LEX_SLOW = new Set("clip.steady follow.item grade.follow master.level master.measure".split(" "));

/** One change as it came, as the arguments of its command. Refuses anything that isn't there, or is out of range. */
function lexArgs(tool, c) {
  const name = c?.do,
    line =
      Object.hasOwn(LEX.EDITS, tool) && Object.hasOwn(LEX.EDITS[tool], name)
        ? LEX.EDITS[tool][name]
        : null,
    def = CMD[name];
  if (line == null || !def) lexNo(`${tool} has no change called "${name}"`);
  const takes = LEX.argsOf(line),
    a = {},
    raw = [...(Array.isArray(c.args) ? c.args : [])];
  if (c.id && !raw.some((x) => x?.k === "id")) raw.unshift({ k: "id", v: c.id });
  for (const x of raw) {
    if (typeof x?.k !== "string" || !["string", "number", "boolean"].includes(typeof x.v))
      lexNo("a setting needs a name and a value");
    const [k, ...rest] = x.k.split(".");
    if (!Object.hasOwn(takes, k))
      lexNo(`${name} has no setting "${k}". It has ${Object.keys(takes).join(", ") || "none"}`);
    const type = (def.args[k] || (k === "playhead" ? "n" : "s")).split(" ")[0][0];
    if (type === "o") {
      if (!rest.length) lexNo(`name the setting inside ${k}, such as ${k}.scale`);
      if (rest.some((q) => /^(__proto__|constructor|prototype)$/.test(q))) lexNo("no such setting");
      (a[k] ??= {})[rest.join(".")] = x.v;
      continue;
    }
    if (rest.length) lexNo(`${k} has nothing inside it`);
    a[k] =
      type === "n"
        ? lexNum(k, x.v)
        : type === "b"
          ? lexYes(k, x.v)
          : type === "a"
            ? lexList(x.v)
            : String(x.v).slice(0, name === "caption.make" && k === "text" ? 20_000 : LEX_MAX.text);
  }
  if ("points" in takes)
    a.points = (Array.isArray(c.points) ? c.points : []).map((p) => ({
      t: lexNum("t", p.t),
      v: lexNum("v", p.v),
      h: lexNum("h", p.h ?? 0.3, 0, 1),
      ...(p.kind === "linear" || p.kind === "hold" ? { kind: p.kind } : {}),
    }));
  // Ids: an item, a file, a track, a marker. One that isn't here is never guessed at.
  const isItem = "id" in takes && !["sound.add", "marker.set"].includes(name);
  if (a.id === "") delete a.id;
  if (isItem && a.id == null && !a.ids && !LEX_ALL.has(name) && !a.all)
    lexNo(`${name} needs the id of an item`);
  if (isItem && a.id != null) {
    const i =
      item(a.id) ||
      lexNo(
        `there is no item "${a.id}". Items: ${lexNear(
          S.items.map((q) => q.id),
          a.id,
        )}`,
      );
    if (track(i.tr)?.lock) lexNo(`${a.id} is on the track ${i.tr}, which the person has locked`);
  }
  for (const q of a.ids || []) {
    if (!item(q)) lexNo(`there is no item "${q}"`);
    if (track(item(q).tr)?.lock)
      lexNo(`${q} is on the track ${item(q).tr}, which the person has locked`);
  }
  if (a.like != null && !item(a.like)) lexNo(`there is no item "${a.like}"`);
  if (name === "follow.item" && a.on != null && !item(a.on)) lexNo(`there is no item "${a.on}"`);
  if (name === "marker.set" && !S.markers.some((m) => m.id === a.id))
    lexNo(`there is no marker "${a.id}"`);
  if (a.src != null) {
    const m = src(a.src) || lexNo(`there is no file "${a.src}". Ask read_media for files`);
    if (m.lost || m.refused) lexNo(`the file "${a.src}" isn't there any more`);
    if (a.in != null && m.dur && a.in > m.dur)
      lexNo(`that file is ${lexR(m.dur)} s long, and ${a.in} is after its end`);
  }
  if (a.tr != null && !track(a.tr))
    lexNo(`there is no track "${a.tr}". Tracks: ${S.tracks.map((t) => t.id).join(", ")}`);
  if (name.startsWith("desk.") && a.on !== "master" && !track(a.on))
    lexNo(`on is a track id, or master`);
  if (
    a.fx != null &&
    name.startsWith("fx.") &&
    !item(a.id)?.fx?.some((e) => String(e.id) === String(a.fx))
  )
    lexNo(
      `${a.id} has no effect ${a.fx}. It has ${
        item(a.id)
          ?.fx?.map((e) => `${e.id} ${e.type}`)
          .join(", ") || "none"
      }`,
    );
  if (name.startsWith("graph.") && a.path) {
    const i = item(a.id);
    if (!/^(fx|masks|grade|style)\./.test(a.path) && !PARAM[a.path])
      lexNo(`there is no graph of "${a.path}"`);
    for (const p of a.points || []) {
      const m = meta(i, a.path);
      if (p.t < -0.01 || p.t > i.dur + 0.01)
        lexNo(`${a.id} is ${lexR(i.dur)} s long, and a point at ${p.t} is outside it`);
      lexNum(a.path, p.v, m.min, m.max);
    }
  }
  for (const k in a) {
    const few = LEX.PICKS.has(`${name}.${k}`) && LEX.picks(line, k);
    if (few && !few.includes(a[k])) lexNo(`${k} is one of ${few.join(", ")}`);
    const R = lexKinds(name, k);
    if (R) for (const v of lexList(a[k])) lexOne(R[0], R[1], v);
    if (def.args[k]?.split(" ")[0][0] === "o")
      for (const q in a[k]) a[k][q] = lexSetting(name, a, q, a[k][q]);
  }
  for (const k in takes)
    if (takes[k] && a[k] == null && !(def.args[k] || "").startsWith("o"))
      lexNo(`${name} needs ${k}`);
  for (const k in takes)
    if (takes[k] && def.args[k]?.startsWith("o")) a[k] ??= lexNo(`${name} needs something in ${k}`);
  return a;
}

/* ── Who changed what ── */
/** Everything a person does leaves a step in History, so this moves when they change something, and not when a picture is drawn. */
const lexMark = () =>
  [past.length, past.at(-1)?.at, past.at(-1)?.name, future.length, held == null].join("|");
/** Puts what was done in History: one step for the whole request, unless the person changed something in between. */
function lexStore(turn, was) {
  if (snap() === was) return;
  if (past.at(-1)?.lex !== turn.key) {
    past.push({ name: turn.name, was, at: Date.now(), lex: turn.key });
    if (past.length > 300) past.shift();
  }
  future.length = 0;
}
/** The person changed something: what Lex did before that is theirs now, and Lex starts from what is there. */
function lexFresh(turn) {
  turn.seen = lexMark();
  turn.undo = [];
  turn.redo = [];
}
const lexUntil = async (is, most) => {
  for (const end = Date.now() + most; !is();) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
  return true;
};
/** Runs a command that goes on by itself, waits for its end, and takes its own step out of History again. */
async function lexSlow(name, a) {
  const steps = past.length,
    top = past.at(-1),
    was0 = snap(),
    look = follow1,
    steady = steadyJob;
  let job = null,
    before = null,
    got;
  follow1 = (...q) => (job = look(...q).then((r) => ((before = snap()), r)));
  steadyJob = (...q) => (job = steady(...q));
  try {
    got = call(name, a);
  } finally {
    follow1 = look;
    steadyJob = steady;
  }
  const r = await (job || got);
  // What the command does after its wait happens first.
  for (let n = 0; n < 5; n++) await null;
  const names = ["Follow", T("Steady {1}", nameOf(item(a.id))), T("Set the loudness")],
    own = past.length > steps && names.includes(past.at(-1).name) ? past.pop() : null;
  return {
    r: job ? item(a.id) : r,
    was: before ?? own?.was ?? was0,
    mixed: past.length !== steps || past.at(-1) !== top,
  };
}
// Captions from a file carry the real times of the words, so a cut can keep clear of them. Spread ones are only a guess.
{
  const c = CMD["caption.make"],
    f = c.f;
  c.f = (a) => {
    const had = new Set(S.items),
      r = f(a);
    if (/-->/.test(a?.text || "")) for (const i of S.items) if (i.cap && !had.has(i)) i.real = true;
    return r;
  };
}

/* ── What an edit may leave behind ── */
/** The track the person locked that isn't as it was, of two snap()s, or undefined. Some commands reach every item there is. */
function lexUnlocked(was, now) {
  const a = JSON.parse(was),
    b = JSON.parse(now),
    all = (d, id) =>
      JSON.stringify([
        d.tracks.find((t) => t.id === id),
        d.items.filter((i) => i.tr === id).sort((p, q) => (p.id < q.id ? -1 : 1)),
      ]);
  return a.tracks.find((t) => t.lock && all(a, t.id) !== all(b, t.id))?.id;
}
/** What the server refuses to keep (lib/clips/document.ts): an edit that can't be saved isn't made. */
const LEX_KEEPS = {
  seconds: 1800,
  counts: { tracks: 60, items: 3000, markers: 1000, presets: 200 },
  ...{ scale: [0, 20], x: [-20, 20], y: [-20, 20], rot: [-36000, 36000] },
  ...{ op: [0, 1], speed: [0.01, 32], vol: [0, 10], pan: [-1, 1] },
};
function lexUnkept(now) {
  const d = JSON.parse(now),
    most = LEX_KEEPS.seconds,
    is = (v, [lo, hi]) => typeof v === "number" && v >= lo && v <= hi;
  for (const [k, n] of Object.entries(LEX_KEEPS.counts))
    if ((d[k] || []).length > n) return `a video has ${n} ${k} at most`;
  for (const k of ["in", "out"])
    if (d[k] != null && !is(d[k], [0, most])) return `the chosen part lies between 0 and ${most} s`;
  for (const i of d.items) {
    if (!is(i.at, [0, most]) || !is(i.dur, [1 / 120, most]) || i.at + i.dur > most)
      return `${i.id} would run from ${i.at} s for ${i.dur} s. A video starts at 0 and is ${most} s long at most`;
    if (i.in !== undefined && !is(i.in, [-1, most]))
      return `${i.id} would start at ${i.in} s of its file`;
    for (const k of ["scale", "x", "y", "rot", "op", "speed", "vol", "pan"]) {
      const [lo, hi] = LEX_KEEPS[k];
      if (
        (i[k] !== undefined && !is(i[k], [lo, hi])) ||
        (i.keys?.[k] || []).some((p) => !is(p.v, [lo, hi]))
      )
        return `${k} of ${i.id} goes from ${lo} to ${hi}`;
    }
  }
  return null;
}

/* ── An edit ── */
/** True while the person is at work themselves: then nothing moves under their hands. */
let lexHands = 0;
for (const e of ["pointerdown", "keydown", "wheel"])
  document.addEventListener(
    e,
    (q) => {
      if (!q.target?.closest?.("#say, .asks, .log")) lexHands = Date.now();
    },
    { capture: true, passive: true },
  );
function lexShow(i, t) {
  if (S.playing || Date.now() - lexHands < 4000) return;
  if (i && item(i.id)) S.sel = [i.id];
  S.t = clamp(t, 0, Math.max(0, length() - 0.05));
}
/** What came back from a command, in a few words Lex can use. */
const lexGave = (r) => {
  const one = (i) => ({ id: i.id, at: lexR(i.at ?? 0), dur: lexR(i.dur ?? 0) });
  if (r && typeof r === "object") {
    if (r.id && r.at != null) return one(r);
    if (r.id) return { id: r.id };
    if (Number.isFinite(r.integrated))
      return { loudness: lexR(r.integrated), peak: lexR(r.truePeak), range: lexR(r.range) };
  }
  return typeof r === "number" || typeof r === "string" ? { result: r } : {};
};
/**
 * All the changes of one call, or none. Gives back an object for Lex: {done: [...], numbers} or {refused, nothing_changed}.
 * turn: {key, name, seen, steps, undo, stop}; `seen` is lexMark() as it was when Lex last read or changed the video.
 */
async function lexEdit(turn, tool, input) {
  const L = Array.isArray(input?.changes) ? input.changes : [],
    no = (why, more = {}) => ({ refused: why, nothing_changed: true, ...more });
  if (!L.length) return no("there is no change in it");
  if (L.length > LEX_MAX.changes) return no(`${LEX_MAX.changes} changes at most in one go`);
  if (!Store.can.edit) return no("this person may look at the project, not change it");
  if (!(await lexUntil(() => held == null, LEX_MAX.wait)))
    return no("the person is moving something right now. Try again");
  if (turn.stop) return no("stopped");
  if (turn.seen !== lexMark()) {
    lexFresh(turn);
    return no("the person changed the video since you last read it. Work from this", {
      timeline: lexTimeline(),
    });
  }
  if (L.some((c) => LEX_SLOW.has(c?.do)))
    return L.length > 1
      ? no(
          `${L.find((c) => LEX_SLOW.has(c?.do)).do} takes some seconds: send it as the only change`,
        )
      : lexAlone(turn, tool, L[0], no);
  const files = L.filter((c) => /^media\./.test(c?.do)).length;
  if (files && files < L.length)
    return no("changes to files go in a call of their own: the ids they give are for the next one");
  const was = snap(),
    at = { sel: [...S.sel], t: S.t, magnet: S.magnet, clip: clipboard },
    old = new Set(LEX_RULES.faults(lexFacts()).map(lexFault)),
    cut = new Set(LEX_RULES.joined(lexFacts()).map((j) => j.id)),
    done = [],
    steps = [];
  let n = 0;
  const back = () => {
    Object.assign(S, { magnet: at.magnet, t: at.t });
    S.sel = at.sel;
    clipboard = at.clip;
    restore(was);
  };
  try {
    for (const c of L) {
      n++;
      const a = lexArgs(tool, c);
      if (a.playhead != null) S.t = clamp(a.playhead, 0, length());
      const own = { ...a };
      delete own.playhead;
      if (a.id != null && item(a.id)) S.sel = [a.id];
      if (!("id" in CMD[c.do].args)) delete own.id;
      const r = call(c.do, own),
        i = (r?.id && item(r.id)) || item(a.id);
      done.push({ do: c.do, ...lexGave(r) });
      steps.push({
        what:
          String(c.say || "")
            .trim()
            .slice(0, LEX_MAX.say) || T(CMD[c.do].label || CMD[c.do].about),
        id: i?.id,
        t: i ? i.at : (a.at ?? S.t),
      });
    }
    n = 0;
    const now = snap(),
      shut = lexUnlocked(was, now),
      never = shut
        ? `this changes the track ${shut}, which the person has locked. Nothing on it may change`
        : lexUnkept(now);
    if (never) {
      back();
      return no(never);
    }
    const f = lexFacts(),
      bad = LEX_RULES.faults(f).filter((x) => !old.has(lexFault(x)));
    if (bad.length) {
      back();
      return no(bad.slice(0, 6).map((x) => x.say));
    }
    const marks = LEX_RULES.joined(f).filter((j) => !cut.has(j.id));
    for (const j of marks.slice(0, 20))
      call("marker.add", { at: j.t, name: T("Speech joined here") });
    lexStore(turn, was);
    if (snap() !== was) {
      turn.undo.push(was);
      turn.redo = [];
    }
    turn.changes += L.length;
    turn.steps.push(...steps);
    clipboard = at.clip;
    if (at.sel.length) S.sel = at.sel.filter(item);
    const s = steps.at(-1);
    S.t = at.t;
    lexShow(s.id && item(s.id), s.t + 0.05);
    changed();
    turn.seen = lexMark();
    return {
      done,
      numbers: LEX_RULES.numbers(f),
      ...(marks.length
        ? {
            joined_speech: marks.map((j) => j.t),
            note: "Two parts of what somebody said now run on. A marker stands at each. Check the meaning is the same.",
          }
        : {}),
    };
  } catch (e) {
    back();
    if (!(e instanceof LexNo) && !(e instanceof Error && e.message)) console.error(e);
    return no(e.message || "that didn't work", {
      ...(n ? { change: n } : {}),
      ...(files && done.length ? { nothing_changed: false, done } : {}),
    });
  }
}
/** The ones that take seconds: the person may go on working meanwhile, and what they did stays theirs. */
async function lexAlone(turn, tool, c, no) {
  const hands = { sel: [...S.sel], t: S.t };
  try {
    const a = lexArgs(tool, c);
    if (a.playhead != null) S.t = clamp(a.playhead, 0, length());
    const own = { ...a };
    delete own.playhead;
    if (c.do === "master.measure") {
      const g = await sndMeasure();
      return { done: [{ do: c.do, ...lexGave(g) }] };
    }
    const { r, was, mixed } = await lexSlow(c.do, own),
      i = item(a.id);
    lexStore(turn, was);
    if (mixed) turn.undo = [];
    turn.undo.push(was);
    turn.redo = [];
    turn.changes++;
    turn.steps.push({
      what:
        String(c.say || "")
          .trim()
          .slice(0, LEX_MAX.say) || T(CMD[c.do].label || CMD[c.do].about),
      id: i?.id,
      t: i ? i.at : 0,
    });
    if (!mixed) turn.seen = lexMark();
    changed();
    return {
      done: [{ do: c.do, ...lexGave(c.do === "master.level" ? sndWhole.got : r) }],
      ...(mixed
        ? {
            note: "The person changed something meanwhile. Read the timeline before the next edit.",
          }
        : {}),
    };
  } catch (e) {
    S.t = hands.t;
    S.sel = hands.sel.filter(item);
    changed();
    return no(e?.message || "that didn't work on this clip");
  }
}
/** Undo and redo of Lex's own edits, and keeping a version. What the person did is never taken back. */
async function lexHistory(turn, input) {
  const L = Array.isArray(input?.changes) ? input.changes.slice(0, 10) : [],
    done = [];
  await lexUntil(() => held == null, LEX_MAX.wait);
  if (turn.stop) return { refused: "stopped", nothing_changed: true };
  if (held != null || turn.seen !== lexMark()) {
    lexFresh(turn);
    return {
      refused: "the person changed the video since you last read it",
      nothing_changed: true,
      timeline: lexTimeline(),
    };
  }
  for (const c of L) {
    let a;
    try {
      a = lexArgs("history", { ...c, id: "" });
    } catch (e) {
      return { refused: e.message, done };
    }
    if (c.do === "edit.undo" || c.do === "edit.redo") {
      const back = c.do === "edit.undo",
        [from, to] = back ? [turn.undo, turn.redo] : [turn.redo, turn.undo];
      if (from.length) {
        const was = snap();
        to.push(was);
        restore(from.pop());
        // With nothing of this request left, its step leaves History; put back, it is there again.
        if (!turn.undo.length && past.at(-1)?.lex === turn.key) past.pop();
        else if (!back) lexStore(turn, was);
      } else if (back && past.at(-1)?.lex) undo();
      else return { refused: "there is no edit of yours to take", done };
      turn.steps.push({
        what: c.do === "edit.undo" ? T("Took the last edit back") : T("Put the edit back"),
        t: S.t,
      });
      turn.seen = lexMark();
    } else if (c.do === "version.keep") await saveNow(String(a.name).slice(0, 80));
    else await saveNow();
    done.push(c.do);
  }
  return { done, numbers: LEX_RULES.numbers(lexFacts()) };
}
