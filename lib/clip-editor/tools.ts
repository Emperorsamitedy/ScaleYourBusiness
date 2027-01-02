// Every tool of the clip editor, by the name of its command: what stands on
// the timeline before, what is pressed, and how to see that it did what its
// name says. tools.test.ts goes through the list without a browser, and the
// same list can be run in a real one. A command that isn't in here fails the
// test, so none is skipped quietly.
//
// The texts are lines of the editor's own language, run in its own scope.

import { TEST_FILES } from "./stage";

/** The project every tool starts from, and short names for what is in it. */
export const START = (files: { video: string; photo: string; song: string }): string => `
globalThis.$F = ${JSON.stringify(files)};
globalThis.r2 = (x) => Math.round(x * 100) / 100;
globalThis.near = (a, b, e = 0.03) => Math.abs(a - b) <= e;
globalThis.shots = () => on(mainTrack().id).map((a) => [src(a.src).id === $F.video ? "v" : "p", r2(a.at), r2(a.dur), r2(a.in)]);
globalThis.is = (a, b) => JSON.stringify(a) === JSON.stringify(b);
globalThis.caps = () => txtCapsNow().map((i) => [i.text, r2(i.at), r2(i.dur)]);
globalThis.$b = (n) => on(mainTrack().id)[n];
/** A sound of this many seconds, loud except between the two times given. */
globalThis.noise = (secs1, a = 0, b = 0) => {
  const rate = 8000, d = Float32Array.from({ length: secs1 * rate }, (_, i) => (i / rate >= a && i / rate < b ? 0 : 0.3 * Math.sin(i * 0.35)));
  return { numberOfChannels: 1, sampleRate: rate, length: d.length, duration: secs1, getChannelData: () => d };
};
S.items = []; S.markers = []; S.sel = []; S.in = S.out = null; S.presets = []; S.magnet = true; S.snap = true;
S.master = { vol: 1, lift: 0, limit: true, ceil: -1, fx: [] };
{
  const mk = (args) => call("item.add", args).id;
  globalThis.$id = {
    v: mk({ src: $F.video, at: 0, in: 1, dur: 6 }),
    p: mk({ src: $F.photo, at: 1e9, dur: 3 }),
    m: mk({ src: $F.song, at: 0, in: 0, dur: 9 }),
  };
  item($id.m).tr = "m1";
  $id.w = call("text.add", { text: "Now open", at: 1, dur: 3 }).id;
  const song = src($F.song);
  song.music = true;
  song.beats ??= Array.from({ length: 24 }, (_, i) => i * 0.5);
}
for (const [k, n] of [["$v", "v"], ["$p", "p"], ["$m", "m"], ["$w", "w"]])
  Object.defineProperty(globalThis, k, { configurable: true, get: () => item($id[n]) });
S.sel = []; S.t = 2; past.length = future.length = 0; changed();
globalThis.$start = snap();
`;

/** Back to that project between two tools. */
export const AGAIN = `
restore($start); S.sel = []; S.t = 2; S.magnet = true; S.snap = true; S.loop = false; S.tool = "select"; S.lane = null;
S.compare = null; stills.length = EX.mine.length = 0;
for (const k in TEXTS) if (TEXTS[k].kept) delete TEXTS[k];
for (const m of media.filter((q) => q.of)) media.splice(media.indexOf(m), 1);
past.length = future.length = 0; held = null; changed();
`;

export interface Tool {
  /** Done first, in the same scope. Not a part of the step that is undone. */
  before?: string;
  /** What is handed to the command, or the whole line when it starts with "do:". */
  args?: string;
  /** True when it did what it says. R is what the command gave back; W is the project before, as it is saved. */
  see: string;
  /** It changes what is on the screen and nothing in the project. */
  view?: true;
  /** Pressed in the editor as a part of a longer step, which makes the undo. */
  part?: true;
}

const AREA = `call("mask.add", { id: $id.v, shape: "box", set: { w: 0.5 } });`;
const GRADED = `call("grade.set", { id: $id.v, set: { exp: 0.4 } });`;
const FX1 = `call("fx.add", { id: $id.v, type: "blur" }); globalThis.$e = $v.fx[0].id;`;
const CAPS = `call("caption.make", { text: "Fresh bread today\\nWe open at seven" }); S.sel = [];`;
const SOUND = `src($F.song).buf = noise(12);`;

export const TOOLS: Readonly<Record<string, Tool>> = {
  "edit.undo": {
    before: `run("item.split", { id: $id.v, at: 2 });`,
    see: `shots().length === 2 && future.length === 1`,
    view: true,
  },
  "edit.redo": {
    before: `run("item.split", { id: $id.v, at: 2 }); run("edit.undo");`,
    see: `shots().length === 3 && past.length === 1`,
    view: true,
  },

  // Putting things on the timeline, and moving them
  "item.add": {
    args: `{ src: $F.photo, at: 6, dur: 2 }`,
    see: `is(shots(), [["v", 0, 6, 1], ["p", 6, 2, 0], ["p", 8, 3, 0]])`,
  },
  "item.remove": { args: `{ id: $id.v }`, see: `is(shots(), [["p", 0, 3, 0]])` },
  "item.copy": {
    args: `{ id: $id.v }`,
    see: `is(shots(), [["v", 0, 6, 1], ["v", 6, 6, 1], ["p", 12, 3, 0]])`,
  },
  "item.split": {
    args: `{}`,
    see: `is(shots(), [["v", 0, 2, 1], ["v", 2, 4, 3], ["p", 6, 3, 0]])`,
  },
  "item.closer": {
    before: `run("item.closer", { at: 2 });`,
    args: `{ at: 4 }`,
    // Closer from 2, and at 4 back to what it was.
    see: `near($b(1).scale, $b(0).scale * 1.15) && near($b(2).scale, $b(0).scale) && shots().length === 4`,
  },
  "item.move": {
    args: `{ id: $id.p, at: 0 }`,
    see: `is(shots(), [["p", 0, 3, 0], ["v", 3, 6, 1]])`,
  },
  "item.set": {
    args: `{ id: $id.v, set: { scale: 1.2, x: 0.1 } }`,
    see: `$v.scale === 1.2 && $v.x === 0.1`,
  },
  "item.trim": {
    args: `{ id: $id.v, side: "start", to: 1 }`,
    see: `is(shots(), [["v", 0, 5, 2], ["p", 5, 3, 0]])`,
  },
  "item.slip": { args: `{ id: $id.v, in: 3 }`, see: `is(shots()[0], ["v", 0, 6, 3])` },
  "item.roll": {
    args: `{ id: $id.v, to: 5 }`,
    see: `is(shots(), [["v", 0, 5, 1], ["p", 5, 4, 0]])`,
  },
  "item.slide": {
    before: `call("item.add", { src: $F.video, at: 1e9, in: 4, dur: 3 });`,
    args: `{ id: $id.p, by: 0.5 }`,
    see: `is(shots(), [["v", 0, 6.5, 1], ["p", 6.5, 3, 0], ["v", 9.5, 2.5, 4.5]])`,
  },
  "item.stretch": {
    args: `{ id: $id.v, dur: 3 }`,
    see: `near($v.speed, 2) && near($v.dur, 3) && near(used($v), 6, 0.05) && $p.at === $v.dur`,
  },
  "item.back": { args: `{ id: $id.v }`, see: `$v.back && fileTime($v, 0.1) > fileTime($v, 5)` },
  "item.freeze": {
    before: `Object.assign($v, { masks: [], fit: "fit", flipX: true, op: 0.5, blend: "screen" }); call("mask.add", { id: $id.v, shape: "box" });`,
    args: `{}`,
    see: `(() => { const f = $b(1); return f.freeze && near(f.at, 2) && near(f.dur, 1) && near(f.in, 3) && near($b(2).in, 3)
      && f.masks.length === 1 && f.fit === "fit" && f.flipX === true && f.op === 0.5 && f.blend === "screen"; })()`,
  },
  "item.off": { args: `{ id: $id.v }`, see: `$v.off === true && shots().length === 2` },
  "item.adjust": {
    args: `{ at: 1, dur: 2 }`,
    see: `R.kind === "adjust" && R.at === 1 && R.dur === 2`,
  },
  "item.detach": {
    before: `$v.vol = 0.5; $v.keys.vol = [key(0, 0.2), key(2, 0.8)];`,
    args: `{ id: $id.v }`,
    see: `$v.vol === 0 && !$v.keys.vol && R.kind === "sound" && near(R.in, 1) && near(R.dur, 6) && is(R.keys.vol, W.items.find((i) => i.id === $id.v).keys.vol)`,
  },
  "item.select": { args: `{ ids: [$id.v, $id.p] }`, see: `is(S.sel, [$id.v, $id.p])`, view: true },
  "edit.all": { see: `S.sel.length === S.items.length`, view: true },
  "edit.copy": {
    before: `S.sel = [$id.v];`,
    see: `clipboard.length === 1 && clipboard[0].dur === 6`,
    view: true,
  },
  "edit.cut": { before: `S.sel = [$id.v];`, see: `shots().length === 1 && clipboard.length === 1` },
  "edit.paste": {
    before: `S.sel = [$id.w]; call("edit.copy"); S.t = 5;`,
    see: `S.items.filter((i) => i.kind === "text").length === 2 && near(item(S.sel[0]).at, 5)`,
  },
  "edit.pasteLook": {
    before: `${FX1} ${GRADED} $v.scale = 1.5; S.sel = [$id.v]; call("edit.copy"); S.sel = [$id.p];`,
    see: `$p.fx.length === 1 && $p.scale === 1.5 && $p.grade.nodes[0].exp === 0.4 && $p.src === $F.photo && $p.dur === 3`,
  },
  "item.lift": {
    before: `S.sel = [$id.v];`,
    see: `is(shots(), [["p", 6, 3, 0]]) && !S.magnet && (undo(), S.magnet) && (redo(), !S.magnet)`,
  },
  "item.close": {
    before: `S.magnet = false; $p.at = 8;`,
    see: `near($p.at, 6) && S.magnet === false`,
  },
  "item.trimHere": {
    args: `{ side: "end" }`,
    see: `is(shots(), [["v", 0, 2, 1], ["p", 2, 3, 0]])`,
  },
  "item.nudge": {
    before: `S.sel = [$id.w];`,
    args: `{ by: 3 }`,
    see: `near($w.at, 1 + 3 / FPS, 1e-6)`,
  },
  "item.onBeat": {
    before: `$v.dur = 5.8; pack();`,
    see: `R === 1 && $b(1).at > 5.4 && src($F.song).beats.some((b) => near(b, $b(1).at, 0.04))`,
  },
  "item.insert": {
    args: `{ src: $F.photo, in: 0, dur: 1, at: 2 }`,
    see: `is(shots(), [["v", 0, 2, 1], ["p", 2, 1, 0], ["v", 3, 4, 3], ["p", 7, 3, 0]])`,
  },
  "item.overwrite": {
    args: `{ src: $F.photo, in: 0, dur: 1, at: 2 }`,
    see: `is(shots(), [["v", 0, 2, 1], ["p", 2, 1, 0], ["v", 3, 3, 4], ["p", 6, 3, 0]])`,
  },
  "item.replace": {
    before: `$v.scale = 1.3;`,
    args: `{ id: $id.v, src: $F.photo }`,
    see: `$v.src === $F.photo && $v.scale === 1.3 && $v.dur === 6`,
  },

  // Graphs
  "graph.set": {
    args: `{ id: $id.v, path: "scale", points: [{ t: 0, v: 1 }, { t: 2, v: 2, kind: "linear" }] }`,
    see: `near(val($v, "scale", 0), 1) && near(val($v, "scale", 2), 2) && val($v, "scale", 1) > 1.1`,
  },
  "graph.point": {
    args: `{ id: $id.v, path: "scale", at: 2 }`,
    see: `$v.keys.scale.length === 1 && near($v.keys.scale[0].t, 2)`,
  },
  "graph.ease": {
    before: `call("graph.set", { id: $id.v, path: "scale", points: [{ t: 0, v: 1 }, { t: 2, v: 2 }] });`,
    args: `{ id: $id.v, path: "scale", kind: "hold" }`,
    see: `near(val($v, "scale", 1.9), 1) && near(val($v, "scale", 2), 2)`,
  },
  "speed.ramp": {
    args: `{ id: $id.v, kind: "Ease in" }`,
    see: `val($v, "speed", 0.05) > 1.8 && val($v, "speed", 3.3) < 1 && $v.in + used($v) <= src($v.src).dur + 0.01`,
  },

  // Effects
  "fx.add": {
    args: `{ id: $id.v, type: "blur" }`,
    see: `$v.fx.length === 1 && $v.fx[0].type === "blur" && $v.fx[0].on`,
  },
  "fx.put": { args: `{ type: "blur" }`, see: `$v.fx.length === 1 && S.sel[0] === $id.v` },
  "fx.set": {
    before: `${FX1} call("fx.add", { id: $id.v, type: "glow" });`,
    args: `{ id: $id.v, fx: $e, p: { size: 12 }, on: false, to: 1 }`,
    see: `$v.fx[1].id === $e && $v.fx[1].p.size === 12 && $v.fx[1].on === false`,
  },
  "fx.remove": {
    // The graphs of effect 12 are not those of effect 1.
    before: `${FX1} $v.fx[0].id = 1; $v.fx.push({ ...copyOf($v.fx[0]), id: 12 }); $v.keys["fx.1.size"] = [key(0, 1)]; $v.keys["fx.12.size"] = [key(0, 2)];`,
    args: `{ id: $id.v, fx: 1 }`,
    see: `is($v.fx.map((e) => e.id), [12]) && !$v.keys["fx.1.size"] && !!$v.keys["fx.12.size"]`,
  },
  "fx.everywhere": { args: `{ type: "glow" }`, see: `$v.fx.length === 1 && $p.fx.length === 1` },
  "fx.spread": {
    before: FX1,
    args: `{ id: $id.v }`,
    see: `$p.fx.length === 1 && $p.fx[0].type === "blur" && $p.fx[0].id !== $e`,
  },
  "fx.clear": {
    before: `${FX1} call("fx.add", { id: $id.v, type: "glow" });`,
    args: `{ id: $id.v }`,
    see: `!$v.fx.length`,
  },
  "fx.reset": {
    before: `${FX1} globalThis.$s = $v.fx[0].p.size; $v.fx[0].p.size = 77;`,
    args: `{ id: $id.v, fx: $e }`,
    see: `$v.fx[0].p.size === $s`,
  },
  "fx.random": {
    before: FX1,
    args: `{ id: $id.v, fx: $e }`,
    see: `Object.entries($v.fx[0].p).some(([k, v]) => v !== FX.blur.params[k].base) && Object.entries($v.fx[0].p).every(([k, v]) => { const q = FX.blur.params[k]; return q.options || typeof q.base === "string" || (v >= q.min && v <= q.max); })`,
  },
  "fx.save": {
    before: FX1,
    args: `{ id: $id.v, name: "Mine" }`,
    see: `S.presets.length === 1 && S.presets[0].name === "Mine" && S.presets[0].fx[0].type === "blur"`,
  },
  "fx.preset": {
    args: `{ id: $id.v, name: "Film look" }`,
    see: `is($v.fx.map((e) => e.type), fxSets["Film look"].map((e) => e[0]))`,
  },
  "fx.unsave": {
    before: `${FX1} call("fx.save", { id: $id.v, name: "Mine" });`,
    args: `{ name: "Mine" }`,
    see: `!S.presets.length`,
  },

  // Transitions
  "join.set": {
    args: `{ id: $id.p, type: "fade", dur: 0.5 }`,
    see: `$p.join.type === "fade" && $p.join.dur === 0.5`,
  },
  "join.put": {
    before: `S.t = 5.5;`,
    args: `{ type: "slide" }`,
    see: `$p.join?.type === "slide" && !$v.join`,
  },
  "join.everywhere": {
    before: `call("item.split", { id: $id.v, at: 3 });`,
    args: `{ types: ["fade", "slide"] }`,
    see: `!$v.join && $b(1).join.type === "fade" && $b(2).join.type === "slide"`,
  },
  "join.clear": { before: `call("join.set", { id: $id.p, type: "fade" });`, see: `!$p.join` },
  "join.play": {
    before: `call("join.set", { id: $id.p, type: "fade" });`,
    args: `{ id: $id.p }`,
    see: `S.playing && near(S.t, 6 - joinSpan($p).lead - 0.4, 0.1)`,
    view: true,
  },

  // Masks
  "mask.add": {
    args: `{ id: $id.v, shape: "ellipse", set: { soft: 0.2 } }`,
    see: `$v.masks.length === 1 && $v.masks[0].shape === "ellipse" && $v.masks[0].soft === 0.2`,
  },
  "mask.set": {
    before: AREA,
    args: `{ id: $id.v, n: 0, set: { inv: true } }`,
    see: `$v.masks[0].inv === true && $v.masks[0].w === 0.5`,
  },
  "mask.remove": {
    // The graph of the second mask stays with it when the first goes.
    before: `${AREA} call("mask.add", { id: $id.v, shape: "star" }); $v.keys["masks.0.x"] = [key(0, 0.1)]; $v.keys["masks.1.x"] = [key(0, 0.3)];`,
    args: `{ id: $id.v, n: 0 }`,
    see: `$v.masks.length === 1 && $v.masks[0].shape === "star" && $v.keys["masks.0.x"]?.[0].v === 0.3 && !$v.keys["masks.1.x"]`,
  },

  // Colour
  "grade.set": {
    args: `{ id: $id.v, set: { exp: 0.3, bw: true } }`,
    see: `$v.grade.nodes[0].exp === 0.3 && $v.grade.nodes[0].bw`,
    part: true,
  },
  "grade.step": {
    before: GRADED,
    args: `{ id: $id.v }`,
    see: `$v.grade.nodes.length === 2 && $v.grade.pick === 1`,
  },
  "grade.pick": {
    before: `${GRADED} call("grade.step", { id: $id.v });`,
    args: `{ id: $id.v, step: 0 }`,
    see: `$v.grade.pick === 0`,
    part: true,
  },
  "grade.drop": {
    before: `${GRADED} call("grade.step", { id: $id.v });`,
    args: `{ id: $id.v, step: 0 }`,
    see: `$v.grade.nodes.length === 1 && $v.grade.nodes[0].exp === undefined`,
  },
  "grade.off": { before: GRADED, args: `{ id: $id.v }`, see: `$v.grade.on === false` },
  "grade.reset": { before: GRADED, args: `{ id: $id.v }`, see: `$v.grade == null` },
  "grade.all": {
    before: GRADED,
    args: `{ id: $id.v }`,
    see: `$p.grade.nodes[0].exp === 0.4 && $p.grade.nodes[0].id !== $v.grade.nodes[0].id`,
  },
  "grade.over": {
    see: `R.kind === "adjust" && R.at === 0 && near(R.dur, 9) && R.grade.nodes.length === 1`,
  },
  "look.set": {
    args: `{ id: $id.v, look: "clean", amount: 0.6 }`,
    see: `$v.grade.nodes.some((n) => n.look === "clean" && n.amount === 0.6 && n.con === 0.14)`,
  },
  "look.off": {
    before: `call("look.set", { id: $id.v, look: "clean" });`,
    args: `{ id: $id.v }`,
    see: `!$v.grade?.nodes.some((n) => n.look)`,
  },
  "grade.select": {
    args: `{ id: $id.v, set: { h0: 0.1, h1: 0.3 } }`,
    see: `$v.grade.nodes[0].qual.on && $v.grade.nodes[0].qual.h1 === 0.3`,
    part: true,
  },
  "grade.window": {
    args: `{ id: $id.v, shape: "box", set: { w_x: 0.3 } }`,
    see: `$v.grade.nodes[0].win.shape === "box" && $v.grade.nodes[0].w_x === 0.3`,
    part: true,
  },
  "view.compare": { see: `S.compare != null`, view: true },

  // Captions
  "caption.make": {
    args: `{ text: "Fresh bread today\\nWe open at seven", over: "video" }`,
    see: `caps().map((c) => c[0]).join(" ") === "Fresh bread today We open at seven" && caps().every((c, i, L) => c[2] > 0.1 && (!i || c[1] >= L[i - 1][1] + L[i - 1][2] - 0.01)) && caps().at(-1)[1] + caps().at(-1)[2] <= 9.01`,
  },
  "caption.open": {
    see: `UI.left === "captions" || UI.sheet === "captions" || UI.right === "captions"`,
    view: true,
  },
  "caption.style": {
    before: CAPS,
    args: `{ style: "marker" }`,
    see: `txtCapsNow().every((i) => i.capStyle === "marker") && is(caps(), W.items.filter((i) => i.cap).sort((a, b) => a.at - b.at).map((i) => [i.text, r2(i.at), r2(i.dur)]))`,
  },
  "caption.place": {
    before: CAPS,
    args: `{ y: -0.3 }`,
    see: `txtCapsNow().every((i) => i.y === -0.3)`,
  },
  "caption.split": {
    before: `${CAPS} globalThis.$c = txtCapsNow()[0].id;`,
    args: `{ id: $c, word: 2 }`,
    see: `caps()[0][0] === "Fresh" && near(caps()[0][1] + caps()[0][2], caps()[1][1]) && caps()[1][0] === "bread today"`,
  },
  "caption.join": {
    before: `${CAPS} globalThis.$c = txtCapsNow()[0].id; globalThis.$n = txtCapsNow().length;`,
    args: `{ id: $c }`,
    see: `caps().length === $n - 1 && caps()[0][0].startsWith("Fresh bread today We")`,
  },
  "caption.shift": {
    before: `${CAPS} for (const i of txtCapsNow()) i.at += 1;`,
    args: `{ by: -0.5 }`,
    see: `txtCapsNow().every((i) => near(i.at, W.items.find((q) => q.id === i.id).at - 0.5, 1e-6))`,
  },
  "caption.clear": { before: CAPS, see: `!txtCapsNow().length && !!$w` },
  "caption.word": {
    before: `${CAPS} globalThis.$c = txtCapsNow()[0];`,
    args: `{ id: $c.id, word: 2, at: $c.at + $c.words[1].t + 0.1 }`,
    see: `near(item($c.id).words[1].t, W.items.find((q) => q.id === $c.id).words[1].t + 0.1, 0.002)`,
  },
  "captions.srt": {
    before: CAPS,
    args: `{ kind: "vtt" }`,
    see: `R.startsWith("WEBVTT") && is(txtReadSubs(R).map((q) => q.text.replace(/\\n/g, " ")), caps().map((c) => c[0]))`,
    view: true,
  },

  // Words and shapes
  "text.add": {
    args: `{ text: "Hello", at: 5, dur: 2, set: { size: 120, fill: "#00a86b" } }`,
    see: `R.text === "Hello" && R.at === 5 && R.dur === 2 && R.size === 120 && R.style.fill === "#00a86b"`,
  },
  "text.style": {
    args: `{ id: $id.w, set: { text: "Closed", font: "georgia", "bg.kind": "box", hi: { w: [0] } } }`,
    see: `$w.text === "Closed" && $w.style.font === "georgia" && $w.style.bg.kind === "box" && is($w.style.hi.w, [0])`,
  },
  "text.same": {
    before: `call("text.add", { text: "Other", at: 5 }); txtApply($w, { fill: "#ff3b30", size: 140 });`,
    args: `{ id: $id.w }`,
    see: `(() => { const o = S.items.find((i) => i.text === "Other"); return o.style.fill === "#ff3b30" && o.size === 140; })()`,
  },
  "text.replace": {
    args: `{ find: "OPEN", with: "closed" }`,
    see: `R === 1 && $w.text === "Now closed"`,
  },
  "text.keep": {
    before: `txtApply($w, { fill: "#ff3b30" });`,
    args: `{ id: $id.w, name: "My red" }`,
    see: `(() => { const k = Object.values(TEXTS).find((t) => t.name === "My red"), i = call("text.add", { preset: k.id, at: 6 }); S.items = S.items.filter((q) => q !== i); S.sel = []; delete TEXTS[k.id]; return i.style.fill === "#ff3b30"; })()`,
    view: true,
  },
  "text.set": {
    before: `globalThis.$t = Object.keys(TEXTS).find((k) => txtParts(TEXTS[k]).parts.length > 2); call("text.add", { preset: $t }); globalThis.$g = item(S.sel[0]).set; S.sel = [];`,
    args: `{ id: S.items.find((i) => i.set === $g).id }`,
    see: `S.sel.length === S.items.filter((i) => i.set === $g).length && S.sel.length > 2`,
    view: true,
  },
  "shape.add": {
    args: `{ shape: "circle", at: 5, set: { fill: "#00a86b", x: 0.2 } }`,
    see: `R.shape === "circle" && R.at === 5 && R.x === 0.2 && R.style.fill === "#00a86b"`,
  },
  "shape.open": { see: `[UI.left, UI.sheet, UI.right].includes("stickers")`, view: true },
  "shape.style": {
    before: `globalThis.$s = call("shape.add", { shape: "box" }).id;`,
    args: `{ id: $s, set: { fill: "#ff3b30", sw: 300 } }`,
    see: `item($s).style.fill === "#ff3b30" && item($s).sw === 300`,
  },
  "shape.swap": {
    before: `globalThis.$s = call("shape.add", { shape: "box", set: { x: 0.2 } }).id;`,
    args: `{ id: $s, shape: "circle" }`,
    see: `item($s).shape === "circle" && item($s).x === 0.2`,
  },
  "anim.set": {
    args: `{ id: $id.v, when: "in", type: "fade", dur: 0.8 }`,
    see: `$v.anim.in.type === "fade" && $v.anim.in.dur === 0.8`,
  },

  // Sound
  "sound.add": {
    args: `{ id: "click-tick", at: 3 }`,
    see: `R.kind === "sound" && R.at === 3 && R.dur > 0.02 && track(R.tr).kind === "audio"`,
  },
  "sound.duck": {
    before: `src($F.video).wave = Array.from({ length: 600 }, (_, i) => (i > 100 && i < 200 ? 0.6 : 0.001));`,
    args: `{ by: 12 }`,
    see: `near(val($m, "vol", 1.5) / val($m, "vol", 5), 10 ** (-12 / 20), 0.02)`,
  },
  "sound.fades": {
    before: SOUND,
    args: `{ id: $id.m, in: 1, out: 2 }`,
    see: `$m.fadeIn === 1 && $m.fadeOut === 2`,
  },
  "sound.level": {
    before: SOUND,
    args: `{ id: $id.m, lufs: -26 }`,
    see: `near(sndItemLufs($m) + sndDb($m.vol), -26, 0.3)`,
  },
  "sound.silence": {
    before: `src($F.song).buf = noise(12, 3, 5);`,
    args: `{ id: $id.m }`,
    see: `(() => { const L = S.items.filter((i) => i.kind === "sound").sort((a, b) => a.at - b.at); return L.length === 2 && near(L[0].dur, 3.08, 0.06) && near(L[1].at, L[0].at + L[0].dur) && near(L[1].in, 4.95, 0.06); })()`,
  },
  "sound.toPicture": {
    before: `call("join.set", { id: $id.p, type: "slide" });`,
    see: `(() => { const s = S.items.filter((i) => i.auto === "picture"); return s.length === 1 && s[0].at < 6.4 && s[0].at + s[0].dur > 6; })()`,
  },
  "beat.make": {
    args: `{ style: "lofi", replace: true }`,
    see: `R.kind === "sound" && R.at === 0 && near(R.dur, 9, 1) && !$m`,
  },
  "sound.loop": {
    before: `src($F.song).buf = noise(4); $m.dur = 4;`,
    args: `{ id: $id.m }`,
    see: `(() => { const L = S.items.filter((i) => i.kind === "sound").sort((a, b) => a.at - b.at); return L.length === 3 && near(L[1].at, 4) && near(L[2].at + L[2].dur, 9); })()`,
  },
  "sound.fit": {
    before: `${SOUND} $m.dur = 12;`,
    args: `{ id: $id.m }`,
    see: `near($m.at + $m.dur, 9) && near($m.fadeOut, 1.5)`,
  },
  "sound.clean": {
    before: SOUND,
    args: `{ id: $id.m, amount: 0.7 }`,
    see: `is($m.fx.map((e) => e.type), ["denoise", "lowcut", "clear"])`,
  },
  "sound.reset": {
    before: `${SOUND} call("sound.clean", { id: $id.m, amount: 0.5 }); Object.assign($m, { vol: 0.3, pan: -1, fadeIn: 2 });`,
    args: `{ id: $id.m }`,
    see: `$m.vol === 1 && $m.pan === 0 && !$m.fadeIn && !$m.fx.length`,
  },
  "desk.add": {
    args: `{ on: "master", type: "reverb" }`,
    see: `S.master.fx.length === 1 && S.master.fx[0].type === "reverb"`,
  },
  "desk.set": {
    before: `call("desk.add", { on: "m1", type: "reverb" }); call("desk.add", { on: "m1", type: "lowcut" }); globalThis.$e = track("m1").fx[0].id;`,
    args: `{ on: "m1", fx: $e, is: false, to: 1 }`,
    see: `track("m1").fx[1].id === $e && track("m1").fx[1].on === false`,
  },
  "desk.remove": {
    before: `call("desk.add", { on: "master", type: "reverb" });`,
    args: `{ on: "master", fx: S.master.fx[0].id }`,
    see: `!S.master.fx.length`,
  },
  "master.set": {
    args: `{ set: { vol: 0.5, lift: 3, limit: false, ceil: -2 } }`,
    see: `S.master.vol === 0.5 && S.master.lift === 3 && S.master.limit === false && S.master.ceil === -2`,
  },

  // Tracks, markers, the chosen part
  "track.add": { args: `{ kind: "video" }`, see: `S.tracks.length === W.tracks.length + 1` },
  "track.set": {
    args: `{ tr: "m1", set: { mute: true, vol: 0.5, name: "Song" } }`,
    see: `track("m1").mute && track("m1").vol === 0.5 && track("m1").name === "Song"`,
  },
  "track.remove": { args: `{ tr: "m1" }`, see: `!track("m1") && !$m && !!$v` },
  "marker.add": {
    args: `{ at: 3, name: "here" }`,
    see: `S.markers.length === 1 && S.markers[0].at === 3 && S.markers[0].name === "here"`,
  },
  "marker.set": {
    before: `call("marker.add", { at: 3 });`,
    args: `{ id: S.markers[0].id, set: { name: "x", colour: "#ffffff" } }`,
    see: `S.markers[0].name === "x" && S.markers[0].colour === "#ffffff"`,
  },
  "marker.clear": { before: `call("marker.add", { at: 3 });`, see: `!S.markers.length` },
  "marker.beats": {
    // Pressed again, there is still one on each beat.
    before: `call("marker.beats"); globalThis.$n = S.markers.length; S.markers.splice(3, 2);`,
    see: `$n > 5 && S.markers.length === $n`,
  },
  "mark.in": { see: `S.in === 2` },
  "mark.out": { see: `S.out === 2 && S.in === 0` },
  "mark.clear": { before: `S.in = 1; S.out = 3;`, see: `S.in === null && S.out === null` },
  "project.shape": {
    args: `{ ratio: "16:9" }`,
    see: `S.ratio === "16:9" && S.w === 1920 && S.h === 1080`,
  },

  // Playing and looking
  "play.toggle": { see: `S.playing`, view: true },
  "play.seek": { args: `{ at: 4 }`, see: `near(S.t, 4, 0.001)`, view: true },
  "play.back": { see: `near(S.t, 2 - 1 / FPS, 0.002)`, view: true },
  "play.on": { see: `near(S.t, 2 + 1 / FPS, 0.002)`, view: true },
  "play.back10": { see: `near(S.t, 2 - 10 / FPS, 0.002)`, view: true },
  "play.on10": { see: `near(S.t, 2 + 10 / FPS, 0.002)`, view: true },
  "play.start": { see: `S.t === 0`, view: true },
  "play.end": { see: `near(S.t, 9, 0.05)`, view: true },
  "play.prev": { see: `near(S.t, 1, 0.002)`, view: true },
  "play.next": { see: `near(S.t, 4, 0.002)`, view: true },
  "play.fast": { before: `run("play.fast");`, see: `S.playing && S.rate === 2`, view: true },
  "play.pause": { before: `toggle(true);`, see: `!S.playing`, view: true },
  "play.loop": { see: `S.loop === true`, view: true },
  "tool.set": { args: `{ tool: "blade" }`, see: `S.tool === "blade"`, view: true },
  "view.snap": { see: `S.snap === false`, view: true },
  "view.magnet": { see: `S.magnet === false`, view: true },
  "view.fit": { before: `S.px = 5;`, see: `S.px > 20`, view: true },
  "view.in": { before: `globalThis.$n = S.px;`, see: `near(S.px / $n, 1.25, 0.01)`, view: true },
  "view.out": { before: `S.px = 80;`, see: `near(S.px, 64, 0.5)`, view: true },
  "view.graph": { args: `{ path: "scale" }`, see: `S.lane === "scale"`, view: true },
  "view.guide": {
    before: `globalThis.$n = !!S.guides.thirds;`,
    args: `{ kind: "thirds" }`,
    see: `!!S.guides.thirds === !$n`,
    view: true,
  },
  "open.edit": { see: `S.work === "edit"`, view: true },
  "open.colour": { see: `S.work === "colour"`, view: true },
  "open.sound": { see: `S.work === "sound"`, view: true },
  "open.export": { see: `S.work === "export"`, view: true },
  "help.find": { see: `$("#find-list").innerHTML.length > 100`, view: true },
  "help.keys": { see: `KEYS.every(([k]) => $("#dlg").innerHTML.includes(keyName(k)))`, view: true },

  // The library and the clip viewer
  "media.set": {
    args: `{ src: $F.video, set: { rating: 4, tags: ["bread"] } }`,
    see: `src($F.video).rating === 4 && is(src($F.video).tags, ["bread"])`,
    view: true,
  },
  "media.part": {
    args: `{ src: $F.video, in: 2, out: 4, name: "Oven" }`,
    see: `(() => { const m = media.find((q) => q.name === "Oven"); return m.of === $F.video && near(m.best[0][0], 2) && near(m.best[0][1], 4); })()`,
    view: true,
  },
  "source.find": {
    before: `S.sel = [$id.v];`,
    see: `lib.pick === $F.video && near(lib.in, 1) && near(lib.out, 7)`,
    view: true,
  },
  "source.in": {
    before: `openClip($F.video); sv.currentTime = 2; lib.out = 5;`,
    see: `near(lib.in, 2, 0.05)`,
    view: true,
  },
  "source.out": {
    before: `openClip($F.video); lib.in = 1; sv.currentTime = 4;`,
    see: `near(lib.out, 4, 0.05)`,
    view: true,
  },
  "source.insert": {
    before: `openClip($F.photo); lib.in = 0; lib.out = 1;`,
    args: `do: run("source.insert")`,
    see: `is(shots().map((s) => s[0]), ["v", "p", "v", "p"]) && near(shots()[1][2], 1)`,
  },
  "source.over": {
    before: `openClip($F.photo); lib.in = 0; lib.out = 1;`,
    args: `do: run("source.over")`,
    see: `is(shots().map((s) => s[0]), ["v", "p", "v", "p"]) && near($b(3).at, 6)`,
  },
  "source.part": {
    before: `openClip($F.video); lib.in = 2; lib.out = 3;`,
    see: `media.some((m) => m.of === $F.video && near(m.best[0][0], 2) && near(m.best[0][1], 3))`,
    view: true,
  },

  // Export: what the page is set to. The files themselves are made in a browser.
  "export.set": {
    args: `{ set: { size: "720", fps: "25" } }`,
    see: `EX.o.size === "720" && EX.o.fps === "25"`,
    view: true,
  },
  "export.ready": {
    args: `{ preset: "gif" }`,
    see: `EX.ready === "gif" && EX.o.format === "gif" && EX.o.w === 480`,
    view: true,
  },
  "export.add": {
    before: `EX.jobs.length = 0;`,
    args: `{ preset: "reel" }`,
    see: `EX.jobs.length === 1 && R.added[0].size === "1080x1920" && near(R.added[0].seconds, 9)`,
    view: true,
  },
  "export.pause": { before: `EX.hold = false;`, see: `EX.hold === true`, view: true },
  "export.stop": {
    before: `EX.jobs.length = 0; call("export.add", { preset: "reel" });`,
    args: `{ id: EX.jobs[0].id }`,
    see: `EX.jobs[0].state === "stopped"`,
    view: true,
  },
  "export.remove": {
    before: `EX.jobs.length = 0; call("export.add", { preset: "reel" });`,
    args: `{ id: EX.jobs[0].id }`,
    see: `!EX.jobs.length`,
    view: true,
  },
  "export.keep": {
    before: `EX.mine.length = 0; call("export.set", { set: { size: "720" } });`,
    args: `{ name: "Small" }`,
    see: `EX.mine.length === 1 && EX.mine[0].name === "Small" && EX.mine[0].set.size === "720" && EX.ready === EX.mine[0].id`,
    view: true,
  },
  "export.forget": {
    before: `EX.mine = []; call("export.keep", { name: "Small" });`,
    args: `{ name: "Small" }`,
    see: `!EX.mine.length && expReady(EX.ready)`,
    view: true,
  },
  "length.fit": {
    before: `call("item.split", { id: $id.v, at: 4.5 }); call("export.ready", { preset: "reel" });`,
    args: `{ seconds: 5, how: "cut" }`,
    see: `near(R.seconds, 4.5, 0.05)`,
    view: true,
  },
};

/** These need a picture, a sound desk, a file or a microphone. They are tried in a real browser. */
export const IN_A_BROWSER: readonly string[] = [
  ...["media.make", "media.remove", "file.add", "file.voice", "file.screen", "file.make"],
  ...["follow.item", "clip.steady", "version.keep", "project.keep", "grade.auto", "grade.match"],
  ...["grade.matchAll", "grade.keep", "grade.save", "grade.follow", "sound.hear", "master.measure"],
  ...["master.level", "sound.mixdown", "export.start", "export.save", "export.watch"],
  ...["export.check", "export.still", "export.captions", "export.edl", "export.fcpxml"],
  ...["export.wav", "project.save", "project.open", "view.full"],
];

export const STAGE_FILES = {
  video: TEST_FILES[0]!.id,
  photo: TEST_FILES[1]!.id,
  song: TEST_FILES[2]!.id,
};

/** Keys a browser keeps for itself or that a person presses to leave the page: none of ours may stand there. */
export const BROWSER_KEYS: readonly string[] = [
  ...["ctrl+t", "ctrl+n", "ctrl+w", "ctrl+r", "ctrl+l", "ctrl+p", "ctrl+f", "ctrl+h", "ctrl+j"],
  ...["ctrl+u", "ctrl+Tab", "ctrl+shift+n", "ctrl+shift+t", "ctrl+shift+w", "ctrl+shift+r"],
  ...["ctrl+shift+i", "ctrl+shift+j", "ctrl+shift+c", "ctrl+shift+p", "F5", "F11", "F12", "F6"],
  ...["alt+ArrowLeft", "alt+ArrowRight", "alt+d", "alt+f", "alt+e", "ctrl+0", "ctrl+-", "ctrl+="],
];

/** What came of trying one tool: nothing wrong when `wrong` is empty. */
export interface Tried {
  wrong: string;
  /** The project after it, as it is saved. */
  saved: string;
}

/**
 * One line that does a tool and looks at what came of it: it says what it did,
 * one step back gives exactly the project that was, and one step on the one it
 * made. Comes to a Tried as JSON.
 */
export const trying = (name: string, tool: Tool): string => `(() => {
  const same = (a, b) => {
    const sort = (v) => v && typeof v === "object" ? (Array.isArray(v) ? v.map(sort) : Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])]))) : v;
    return JSON.stringify(sort(JSON.parse(a))) === JSON.stringify(sort(JSON.parse(b)));
  };
  const wrong = [], was = console.error;
  console.error = (...a) => wrong.push("it said: " + a.map((x) => (x && x.message) || x).join(" "));
  let saved = "";
  try {
    { ${tool.before ?? ""} }
    ${tool.view ? "" : "past.length = future.length = 0; held = null;"}
    const a0 = docNow().text, W = JSON.parse(a0), steps = past.length;
    ${tool.part ? `hold("A longer step");` : ""}
    const R = ${tool.args?.startsWith("do:") ? tool.args.slice(3) : `run(${JSON.stringify(name)}, ${tool.args ?? "{}"})`};
    ${tool.part ? "keep();" : ""}
    void W; void R;
    if (!(${tool.see})) wrong.push("it didn't do what it says");
    saved = docNow().text;
    ${
      tool.view
        ? ""
        : `if (past.length !== steps + 1) wrong.push("it made " + (past.length - steps) + " steps to undo");
    if (same(saved, a0)) wrong.push("nothing changed in the project");
    undo();
    if (!same(docNow().text, a0)) wrong.push("undo doesn't give back what was");
    redo();
    if (!same(docNow().text, saved)) wrong.push("redo doesn't give back what it made");`
    }
  } catch (e) {
    wrong.push("it broke: " + e.message);
  } finally {
    console.error = was;
    if (S.playing) toggle(false);
  }
  return JSON.stringify({ wrong: wrong.join("; "), saved });
})()`;
