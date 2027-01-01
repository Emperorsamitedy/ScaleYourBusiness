// The library: files are read in the browser. Picture strip, sound wave, movement and beats are measured from the file itself.
const AC = window.AudioContext || window.webkitAudioContext; let ac = null;
const audio = () => (ac ??= new AC({ latencyHint: "interactive" }));
const SAMPLES = [["mess", "Gate, cables loose", 5.2, 360, 640, "problem"], ["above", "Pouch from above", 6, 360, 640, "product"], ["tidy", "Gate, all in place", 5.2, 360, 640, "result"], ["case", "Case, opening it", 8, 640, 360, "product"], ["hands", "Case, filling it", 7, 640, 360, "hands"], ["set", "The whole set", 8, 640, 360, "product"]];
for (const [id, name, dur, w, h, tag] of SAMPLES) media.push({ id, name, kind: "video", dur, w, h, url: null, wave: null, strip: null, move: null, best: [], bin: "Shoot", tags: [tag], rating: 0, fps: 30, added: 1 });
media.push({ id: "music", name: "Soft house, 20 s", kind: "audio", music: true, dur: 20, url: null, wave: null, best: [], bin: "Music", tags: ["music"], rating: 0, added: 1 });

/** 50 peaks a second from decoded sound. */
function peaks(b) { const c = b.getChannelData(0), d = b.numberOfChannels > 1 ? b.getChannelData(1) : c, n = Math.ceil(b.duration * 50), w = c.length / n; return Array.from({ length: n }, (_, i) => { let p = 0; for (let k = Math.floor(i * w); k < (i + 1) * w; k += 3) p = Math.max(p, Math.abs(c[k] ?? 0), Math.abs(d[k] ?? 0)); return p; }); }
async function readWave(m, buf) { try { const b = await audio().decodeAudioData(buf); m.buf = b; m.wave = peaks(b); if (Math.max(...m.wave) < 0.002) m.wave = null; if (m.kind === "audio") { m.beats = beats(b.getChannelData(0), b.sampleRate); m.bpm = tempo(m.beats); } } catch { m.wave = null; } changed(); }
/** Where the music hits: jumps in the low end, at least a third of a second apart. */
function beats(c, rate) {
  const w = Math.floor(rate / 50), e = []; let lp = 0; const k = 1 - Math.exp((-2 * Math.PI * 150) / rate);
  for (let i = 0; i + w < c.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) { lp += k * (c[j] - lp); s += lp * lp; } e.push(Math.sqrt(s / w)); }
  const d = e.map((v, i) => Math.max(0, v - (e[i - 1] ?? 0))), out = [];
  for (let i = 1; i < d.length - 1; i++) { const near = d.slice(Math.max(0, i - 40), i + 40), mean = near.reduce((a, b) => a + b, 0) / near.length; if (d[i] >= d[i - 1] && d[i] > d[i + 1] && d[i] > mean * 2.2 && (!out.length || i / 50 - out[out.length - 1] > 0.34)) out.push(i / 50); }
  return out;
}
const tempo = (b) => { if (b.length < 4) return null; const g = b.slice(1).map((v, i) => v - b[i]).sort((x, y) => x - y)[Math.floor((b.length - 1) / 2)]; let t = 60 / g; while (t < 70) t *= 2; while (t > 180) t /= 2; return Math.round(t); };
/** Movement between two frames of the strip, and the two or three steadiest lively stretches. */
function readMove(m) {
  const { img, tw, n, step } = m.strip, c = document.createElement("canvas"); c.width = c.height = 24; const g = c.getContext("2d", { willReadFrequently: true }); let prev = null; const mv = []; let light = 0;
  for (let i = 0; i < n; i++) { g.drawImage(img, i * tw, 0, tw, img.height, 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data; let s = 0; for (let k = 0; k < d.length; k += 4) { light += d[k + 1]; if (prev) s += Math.abs(d[k + 1] - prev[k + 1]); } mv.push(s / 576 / 60); prev = d; }
  mv[0] = mv[1] ?? 0; m.move = mv.map((v) => clamp(v, 0, 1)); m.step = step; m.light = light / n / 576 / 255;
  const score = mv.map((v, i) => [Math.min(v, 0.45) - Math.max(0, v - 0.7), i]).sort((a, b) => b[0] - a[0]), got = []; for (const [, i] of score) { if (got.length === 3) break; if (got.every((q) => Math.abs(q - i) * step > 1.4)) got.push(i); }
  m.best = got.sort((a, b) => a - b).map((i) => [Math.max(0, i * step - 0.5), Math.min(m.dur, i * step + 0.7)]);
}
const image = (url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
/** The sample clips come packed in script files, the one way every viewer's frame lets a page load them. */
const packed = (id) => new Promise((ok, no) => { const t = document.createElement("script"); t.src = "m/" + id + ".js"; t.onload = () => ok(window.PACK[id]); t.onerror = no; document.head.append(t); });
const unpack = (b64, type) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type }); };
async function loadLibrary(progress) {
  let done = 0; const list = [...media];
  await Promise.all(list.map(async (m) => { try { const p = await packed(m.id), b = unpack(p.file, m.kind === "audio" ? "audio/mpeg" : "video/mp4"); m.url = URL.createObjectURL(b); m.size = b.size; if (m.kind === "video") { const img = await image("data:image/jpeg;base64," + p.strip); m.strip = { img, tw: img.width / 16, n: Math.min(16, Math.floor(m.dur * 2)), step: 0.5 }; readMove(m); } m.late = b.arrayBuffer().then((q) => readWave(m, q)); delete window.PACK[m.id]; } catch (e) { m.lost = true; console.error(m.id, e); } progress(++done, list.length); changed(); }));
}
const kindOf = (f) => (f.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(f.name || "") ? "audio" : f.type.startsWith("image/") ? "image" : "video");
/** A picture strip for a still, so it looks like any other clip. */
function still(m, img) { const c = document.createElement("canvas"), k = 72 / img.height; c.width = Math.max(1, Math.round(img.width * k)); c.height = 72; c.getContext("2d").drawImage(img, 0, 0, c.width, 72); m.strip = { img: c, tw: c.width, n: 1, step: 1 }; m.w = img.width; m.h = img.height; }
/** A person's own file: opened in the browser, never sent anywhere from this page. */
async function importFile(file, more = {}) {
  const kind = kindOf(file), m = { id: nid("f"), name: (file.name || "New file").replace(/\.[^.]+$/, "").slice(0, 60), kind, dur: 0, url: URL.createObjectURL(file), size: file.size, best: [], wave: null, bin: more.bin || { audio: "Sound", image: "Pictures", video: "Shoot" }[kind], tags: [], rating: 0, added: Date.now(), busy: "Reading it", ...more }; media.unshift(m); changed();
  try {
    if (kind === "image") { const img = await image(m.url); still(m, img); m.dur = 0; m.el = img; }
    else if (kind === "audio") { await readWave(m, await file.arrayBuffer()); if (!m.buf) throw new Error("no sound"); m.dur = m.buf.duration; m.music ??= m.dur > 12 && !more.voice; }
    else {
      const el = document.createElement("video"); el.muted = true; el.playsInline = true; el.preload = "auto"; el.src = m.url; await new Promise((ok, no) => { el.onloadeddata = ok; el.onerror = no; setTimeout(no, 15000); }); if (!isFinite(el.duration)) { el.currentTime = 1e6; await new Promise((r) => { el.onseeked = r; setTimeout(r, 2500); }); }
      m.dur = isFinite(el.duration) ? el.duration : el.currentTime; m.w = el.videoWidth; m.h = el.videoHeight; const n = clamp(Math.round(m.dur * 2), 8, 48), c = document.createElement("canvas"), tw = Math.round((72 * m.w) / m.h); c.width = tw * n; c.height = 72; const g = c.getContext("2d");
      for (let i = 0; i < n; i++) { m.busy = "Watching it, " + Math.round((i / n) * 100) + "%"; if (i % 4 === 0) changed(); el.currentTime = Math.min(m.dur - 0.05, (i * m.dur) / n); await new Promise((r) => { el.onseeked = r; setTimeout(r, 1500); }); g.drawImage(el, i * tw, 0, tw, 72); } m.strip = { img: c, tw, n, step: m.dur / n }; readMove(m); el.src = ""; if (file.size < 300e6) await readWave(m, await file.arrayBuffer());
    } m.busy = null;
  } catch (e) { m.busy = null; m.lost = true; note(m.name + " couldn't be read here"); } changed(); return m;
}
/** Anything drawn on a canvas becomes a picture in the library. */
function madePicture(name, w, h, paint, more = {}) { const c = document.createElement("canvas"); c.width = w; c.height = h; paint(c.getContext("2d"), w, h); const m = { id: nid("g"), name, kind: "image", dur: 0, url: c.toDataURL("image/png"), best: [], bin: "Made here", tags: ["made"], rating: 0, added: Date.now(), ...more }; still(m, c); m.el = c; media.unshift(m); changed(); return m; }
/** Sound made here, or a recording, as a library file. */
function madeSound(name, buf, more = {}) { const m = { id: nid("g"), name, kind: "audio", dur: buf.duration, buf, wave: peaks(buf), best: [], bin: "Sound", tags: [], rating: 0, added: Date.now(), ...more }; if (m.music) { m.beats ??= beats(buf.getChannelData(0), buf.sampleRate); m.bpm ??= tempo(m.beats); } media.unshift(m); changed(); return m; }

const MAKES = {
  solid: ["Plain colour", (g, w, h, c) => { g.fillStyle = c[0]; g.fillRect(0, 0, w, h); }], fade: ["Two colours", (g, w, h, c) => { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, c[0]); q.addColorStop(1, c[1]); g.fillStyle = q; g.fillRect(0, 0, w, h); }], glow: ["Soft light", (g, w, h, c) => { g.fillStyle = c[1]; g.fillRect(0, 0, w, h); const q = g.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.4, w * 0.9); q.addColorStop(0, c[0]); q.addColorStop(1, c[1]); g.fillStyle = q; g.fillRect(0, 0, w, h); }], grid: ["Grid", (g, w, h, c) => { g.fillStyle = c[1]; g.fillRect(0, 0, w, h); g.strokeStyle = c[0]; g.lineWidth = w / 400; const s = w / 12; for (let x = s / 2; x < w; x += s) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = s / 2; y < h; y += s) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } }],
  dots: ["Dots", (g, w, h, c) => { g.fillStyle = c[1]; g.fillRect(0, 0, w, h); g.fillStyle = c[0]; const s = w / 16; for (let y = s / 2; y < h; y += s) for (let x = s / 2; x < w; x += s) { g.beginPath(); g.arc(x, y, s * 0.12, 0, 7); g.fill(); } }], stripes: ["Stripes", (g, w, h, c) => { g.fillStyle = c[1]; g.fillRect(0, 0, w, h); g.fillStyle = c[0]; const s = w / 9; g.rotate(-0.5); for (let x = -h; x < w + h; x += s * 2) g.fillRect(x, -h, s, h * 4); }], paper: ["Paper", (g, w, h, c) => { g.fillStyle = c[0]; g.fillRect(0, 0, w, h); for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1); } }],
  bars: ["Test bars", (g, w, h) => { ["#bfbfbf", "#bfbf00", "#00bfbf", "#00bf00", "#bf00bf", "#bf0000", "#0000bf"].forEach((c, i) => { g.fillStyle = c; g.fillRect((i * w) / 7, 0, w / 7 + 1, h * 0.75); }); for (let i = 0; i < 16; i++) { g.fillStyle = `rgb(${i * 17},${i * 17},${i * 17})`; g.fillRect((i * w) / 16, h * 0.75, w / 16 + 1, h * 0.25); } }],
};
cmd("media.make", "Make a background: a plain colour, a fade, a pattern or test bars", { kind: "s " + Object.keys(MAKES).join(", "), colours: "a? two colours like #145530" }, ({ kind, colours = ["#145530", "#0e1a13"] }) => { const [n, f] = MAKES[kind]; return madePicture(n, S.w, S.h, (g, w, h) => f(g, w, h, [colours[0], colours[1] || "#0e1a13"]), { made: kind }); });
cmd("media.set", "Rate, tag, rename or move a library file to a folder", { src: "s library id", set: "o {rating: 0 to 5} {tags: [..]} {name: '…'} {bin: '…'} {colour: '#…'} {note: 'what it shows'}" }, ({ src: s, set }) => void Object.assign(src(s), set));
cmd("media.remove", "Take a file out of the library", { src: "s library id" }, ({ src: s }) => { if (S.items.some((i) => i.src === s)) throw new Error("It's on the timeline. Delete it there first"); media.splice(media.findIndex((m) => m.id === s), 1); });

/* Recording: a voice over the video, the screen, or the camera. Nothing leaves the page. */
const Rec = { on: null, since: 0 };
async function record(what) {
  if (Rec.on) return Rec.on.stop(); let stream; try { stream = what === "screen" ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }) : await navigator.mediaDevices.getUserMedia(what === "camera" ? { video: { width: 1280 }, audio: true } : { audio: { echoCancellation: false, noiseSuppression: true } }); } catch { return note({ voice: "The microphone isn't open here", screen: "Screen recording isn't open here", camera: "The camera isn't open here" }[what]); }
  const r = new MediaRecorder(stream), got = [], from = S.t; r.ondataavailable = (e) => got.push(e.data); r.onstop = async () => { stream.getTracks().forEach((t) => t.stop()); Rec.on = null; toggle(false); const b = new Blob(got, { type: r.mimeType }); b.name = { voice: "Voice ", screen: "Screen ", camera: "Camera " }[what] + new Date().toTimeString().slice(0, 5); const m = await importFile(b, { bin: "Recorded", voice: what === "voice" }); if (what === "voice" && m.dur) { const i = run("item.add", { src: m.id, at: from, tr: freeTrack("audio", from, m.dur) }); pick(i.id); } changed(); };
  Rec.on = r; Rec.what = what; Rec.since = performance.now(); r.start(250); if (what === "voice" && length()) toggle(true); changed();
}
