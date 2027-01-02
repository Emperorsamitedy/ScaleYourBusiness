// The library: files are read in the browser. Picture strip, sound wave, movement and beats are measured from the file itself.
const AC = window.AudioContext || window.webkitAudioContext;
let ac = null;
const audio = () => (ac ??= new AC({ latencyHint: "interactive" }));
/** 50 peaks a second from decoded sound. */
function peaks(b) {
  const c = b.getChannelData(0),
    d = b.numberOfChannels > 1 ? b.getChannelData(1) : c,
    n = Math.ceil(b.duration * 50),
    w = c.length / n;
  return Array.from({ length: n }, (_, i) => {
    let p = 0;
    for (let k = Math.floor(i * w); k < (i + 1) * w; k += 3)
      p = Math.max(p, Math.abs(c[k] ?? 0), Math.abs(d[k] ?? 0));
    return p;
  });
}
async function readWave(m, buf) {
  try {
    const b = await audio().decodeAudioData(buf);
    m.buf = b;
    m.wave = peaks(b);
    if (Math.max(...m.wave) < 0.002) m.wave = null;
    if (m.kind === "audio") {
      m.beats = beats(b.getChannelData(0), b.sampleRate);
      m.bpm = tempo(m.beats);
    }
  } catch {
    m.wave = null;
  }
  changed();
}
/** Where the music's beats are. The pulse is found first, then the row of beats that fits it best from the first to the last: a bass note between two drums is never taken for a beat, and a bar without drums keeps its own. Empty when there is no steady pulse, as in speech. */
function beats(c, rate) {
  const w = Math.floor(rate / 100),
    n = Math.floor(c.length / w),
    d = new Float32Array(n),
    k = 1 - Math.exp((-2 * Math.PI * 130) / rate);
  let lp = 0,
    low0 = 0,
    all0 = 0,
    sum = 0,
    first = -1;
  for (let i = 0; i < n; i++) {
    let low = 0,
      all = 0;
    for (let j = i * w; j < (i + 1) * w; j++) {
      lp += k * (c[j] - lp);
      low += lp * lp;
      all += (c[j] - lp) ** 2;
    }
    low = Math.sqrt(low / w);
    all = Math.sqrt(all / w);
    if (first < 0 && low + all > 0.01) first = i;
    d[i] = Math.max(0, low - low0) + 0.4 * Math.max(0, all - all0);
    sum += d[i] * d[i];
    low0 = low;
    all0 = all;
  }
  if (n < 400 || !sum) return [];
  const q = Math.sqrt(sum / n);
  for (let i = 0; i < n; i++) d[i] = Math.min(d[i] / q, 8);
  // A hit a hundredth of a second early or late still counts as the same pulse.
  const s = d.map((v, i) => v + 0.5 * ((d[i - 1] || 0) + (d[i + 1] || 0))),
    mean = s.reduce((a, b) => a + b, 0) / n,
    like = (lag) => {
      let t = 0;
      for (let i = lag; i < n; i++) t += (s[i] - mean) * (s[i - lag] - mean);
      return t / (n - lag);
    },
    own = like(0);
  let gap = 0,
    best = 0;
  for (let lag = 33; lag <= 100; lag++) {
    const v =
      (like(lag) + 0.5 * like(2 * lag) + 0.25 * like(4 * lag)) *
      Math.exp(-0.5 * (Math.log2(lag / 50) / 0.9) ** 2);
    if (v > best) {
      best = v;
      gap = lag;
    }
  }
  if (best < own * 0.25) return [];
  const score = new Float32Array(n),
    from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let top = 0;
    for (let j = Math.max(0, i - 2 * gap); j <= i - gap / 2; j++) {
      const v = score[j] - 100 * Math.log((i - j) / gap) ** 2;
      if (v > top) {
        top = v;
        from[i] = j;
      }
    }
    score[i] = s[i] + top;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - gap); i < n; i++) if (score[i] > score[end]) end = i;
  const out = [];
  for (let i = end; i >= 0; i = from[i]) out.push(i / 100);
  return out.reverse().filter((t) => t * 100 > first - 2);
}
const tempo = (b) => {
  if (b.length < 4) return null;
  const g = (b[b.length - 1] - b[0]) / (b.length - 1);
  let t = 60 / g;
  while (t < 70) t *= 2;
  while (t > 180) t /= 2;
  return Math.round(t);
};
/** Movement between two frames of the strip, and the two or three steadiest lively stretches. */
function readMove(m) {
  const { img, tw, n, step } = m.strip,
    c = document.createElement("canvas");
  c.width = c.height = 24;
  const g = c.getContext("2d", { willReadFrequently: true });
  let prev = null;
  const mv = [];
  let light = 0;
  for (let i = 0; i < n; i++) {
    g.drawImage(img, i * tw, 0, tw, img.height, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    let s = 0;
    for (let k = 0; k < d.length; k += 4) {
      light += d[k + 1];
      if (prev) s += Math.abs(d[k + 1] - prev[k + 1]);
    }
    mv.push(s / 576 / 60);
    prev = d;
  }
  mv[0] = mv[1] ?? 0;
  m.move = mv.map((v) => clamp(v, 0, 1));
  m.step = step;
  m.light = light / n / 576 / 255;
  const score = mv
      .map((v, i) => [Math.min(v, 0.45) - Math.max(0, v - 0.7), i])
      .sort((a, b) => b[0] - a[0]),
    got = [];
  for (const [, i] of score) {
    if (got.length === 3) break;
    if (got.every((q) => Math.abs(q - i) * step > 1.4)) got.push(i);
  }
  const part = (i) => {
    const a = clamp(i * step - 0.5, 0, Math.max(0, m.dur - 1.2));
    return [a, Math.min(m.dur, a + 1.2)];
  };
  m.peak = got.length ? part(got[0]) : null;
  m.best = got.sort((a, b) => a - b).map(part);
}
const image = (url) =>
  new Promise((ok, no) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => ok(i);
    i.onerror = no;
    i.src = url;
  });
const kindOf = (f) =>
  f.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(f.name || "")
    ? "audio"
    : f.type.startsWith("image/")
      ? "image"
      : "video";
/** A picture strip for a still, so it looks like any other clip. */
function still(m, img, sized) {
  const c = document.createElement("canvas"),
    k = 72 / img.height;
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = 72;
  c.getContext("2d").drawImage(img, 0, 0, c.width, 72);
  m.strip = { img: c, tw: c.width, n: 1, step: 1 };
  if (sized) return;
  m.w = img.width;
  m.h = img.height;
}
/** How long a film or sound is, from its first bytes. 0 when this browser can't tell. */
const lengthOf = (url, kind) =>
  new Promise((ok) => {
    const el = document.createElement(kind),
      done = () => {
        clearTimeout(id);
        const d = el.duration;
        el.onloadedmetadata = el.onerror = null;
        el.removeAttribute("src");
        el.load();
        ok(isFinite(d) ? d : 0);
      },
      id = setTimeout(done, 4000);
    el.preload = "metadata";
    el.onloadedmetadata = el.onerror = done;
    el.src = url;
  });
/** At most n at a time, in the order they came. */
function lane(n) {
  const q = [];
  let on1 = 0;
  const next = () => {
    while (on1 < n && q.length) {
      const [f, ok, no] = q.shift();
      on1++;
      Promise.resolve()
        .then(f)
        .then(ok, no)
        .finally(() => {
          on1--;
          next();
        });
    }
  };
  return (f) =>
    new Promise((ok, no) => {
      q.push([f, ok, no]);
      next();
    });
}
/** Files are looked at one after the other (two on a computer): twenty at once are twenty films and their whole sound in memory. */
const READERS = matchMedia("(max-width: 700px)").matches ? 1 : 2,
  measuring = lane(READERS),
  reading = lane(READERS),
  /** The sound of a film up to this size is read at once, of a larger one when it is needed. */
  EAR = READERS === 1 ? 40e6 : 150e6;
/** A person's own file: usable here at once, and on its way to the project at the same time. */
async function importFile(file, more = {}) {
  const kind = kindOf(file),
    no = refuse(file, kind);
  if (no) {
    note(no);
    return { name: file.name || "", lost: true };
  }
  const m = {
    id: newId(),
    name: (file.name || T("New file")).replace(/\.[^.]+$/, "").slice(0, 60),
    kind,
    dur: 0,
    url: URL.createObjectURL(file),
    file,
    size: file.size,
    best: [],
    wave: null,
    bin: more.bin || FOLDER[kind],
    tags: [],
    rating: 0,
    added: Date.now(),
    busy: T("Reading it"),
    ...more,
  };
  m.local = true;
  media.unshift(m);
  changed();
  // Said before a large file is read and sent for nothing.
  const over =
    kind !== "image" && refuseLong({ ...m, dur: await measuring(() => lengthOf(m.url, kind)) });
  if (over) {
    note(over);
    if (media.includes(m)) media.splice(media.indexOf(m), 1);
    URL.revokeObjectURL(m.url);
    changed();
    return { name: m.name, lost: true };
  }
  if (!media.includes(m)) return { name: m.name, lost: true };
  sendFile(m, file);
  await readFile(m, file);
  const long = !m.lost && m.dur && refuseLong(m);
  if (long) {
    note(long);
    m.refused = true;
    m.why = long;
    m.lost = true;
    removeFile(m);
    changed();
  }
  return m;
}
const refuseLong = (m) => {
  const L = Store.limits?.[m.kind];
  return L?.seconds && m.dur > L.seconds + 1
    ? T("{1} is too long. {2} minutes is the most", m.name, Math.round(L.seconds / 60))
    : null;
};
/** Length, size, strip, movement and sound of a file, measured here. What this browser can't open waits for the copy the server makes. */
const readFile = (m, file) => reading(() => readOne(m, file));
async function readOne(m, file) {
  const { kind } = m;
  // Taken out again while it waited for its turn.
  if (!media.includes(m)) return m;
  try {
    if (kind === "image") {
      const img = await image(m.url);
      still(m, img);
      m.dur = 0;
      m.el = img;
    } else if (kind === "audio") {
      await readWave(m, await file.arrayBuffer());
      if (!m.buf) throw new Error("no sound");
      m.ready = true;
      m.dur = m.buf.duration;
      if (m.music === undefined) {
        m.music = m.dur > 12 && !m.voice;
        m.looked = true;
        tellMarks(m);
      }
    } else {
      const el = document.createElement("video");
      el.muted = true;
      el.playsInline = true;
      el.preload = "auto";
      el.src = m.url;
      await new Promise((ok, no) => {
        el.onloadeddata = ok;
        el.onerror = no;
        setTimeout(no, 15000);
      });
      if (!el.videoWidth) throw new Error("no picture");
      if (!isFinite(el.duration)) {
        el.currentTime = 1e6;
        await new Promise((r) => {
          el.onseeked = r;
          setTimeout(r, 2500);
        });
      }
      m.dur = isFinite(el.duration) ? el.duration : el.currentTime;
      m.w = el.videoWidth;
      m.h = el.videoHeight;
      const n = clamp(Math.round(m.dur * 2), 8, 48),
        c = document.createElement("canvas"),
        tw = Math.round((72 * m.w) / m.h);
      c.width = tw * n;
      c.height = 72;
      const g = c.getContext("2d");
      for (let i = 0; i < n; i++) {
        m.busy = T("Watching it, {1}%", Math.round((i / n) * 100));
        if (i % 4 === 0) changed();
        el.currentTime = Math.min(m.dur - 0.05, (i * m.dur) / n);
        await new Promise((r) => {
          el.onseeked = r;
          setTimeout(r, 1500);
        });
        g.drawImage(el, i * tw, 0, tw, 72);
      }
      m.strip = { img: c, tw, n, step: m.dur / n };
      readMove(m);
      el.removeAttribute("src");
      el.load();
      if (file.size < EAR) {
        await readWave(m, await file.arrayBuffer());
        m.ready = true;
        soundRoom(m);
      } else m.unheard = true;
    }
    m.busy = null;
  } catch {
    URL.revokeObjectURL(m.url);
    m.file = null;
    m.url = m.small || m.full || null;
    m.busy =
      m.url || m.lost ? null : T("This browser can't open it. ScaleX is making a copy that it can");
  }
  changed();
  return m;
}
/** Anything drawn on a canvas becomes a picture in the library. */
function madePicture(name, w, h, paint, more = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  const m = {
    id: newId(),
    name,
    kind: "image",
    dur: 0,
    url: c.toDataURL("image/png"),
    best: [],
    bin: "Made here",
    tags: ["made"],
    rating: 0,
    added: Date.now(),
    ...more,
  };
  still(m, c);
  m.el = c;
  media.unshift(m);
  c.toBlob((b) => b && sendFile(m, b), "image/png");
  m.local = true;
  changed();
  return m;
}
/** Sound made here, or a recording, as a library file. */
function madeSound(name, buf, more = {}) {
  const m = {
    id: newId(),
    name,
    kind: "audio",
    dur: buf.duration,
    buf,
    wave: peaks(buf),
    best: [],
    bin: "Sound",
    tags: [],
    rating: 0,
    added: Date.now(),
    ...more,
  };
  if (m.music) {
    m.beats ??= beats(buf.getChannelData(0), buf.sampleRate);
    m.bpm ??= tempo(m.beats);
  }
  media.unshift(m);
  m.local = true;
  m.looked = true;
  if (!more.later) sendSound(m);
  changed();
  return m;
}
/** A sound made here goes to the project as a WAV file. */
function sendSound(m) {
  const chs = Array.from({ length: m.buf.numberOfChannels }, (_, i) => m.buf.getChannelData(i));
  sendFile(m, expWav(chs, m.buf.sampleRate, 16));
}

const MAKES = {
  solid: [
    "Plain colour",
    (g, w, h, c) => {
      g.fillStyle = c[0];
      g.fillRect(0, 0, w, h);
    },
  ],
  fade: [
    "Two colours",
    (g, w, h, c) => {
      const q = g.createLinearGradient(0, 0, w, h);
      q.addColorStop(0, c[0]);
      q.addColorStop(1, c[1]);
      g.fillStyle = q;
      g.fillRect(0, 0, w, h);
    },
  ],
  glow: [
    "Soft light",
    (g, w, h, c) => {
      g.fillStyle = c[1];
      g.fillRect(0, 0, w, h);
      const q = g.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.4, w * 0.9);
      q.addColorStop(0, c[0]);
      q.addColorStop(1, c[1]);
      g.fillStyle = q;
      g.fillRect(0, 0, w, h);
    },
  ],
  grid: [
    "Grid",
    (g, w, h, c) => {
      g.fillStyle = c[1];
      g.fillRect(0, 0, w, h);
      g.strokeStyle = c[0];
      g.lineWidth = w / 400;
      const s = w / 12;
      for (let x = s / 2; x < w; x += s) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, h);
        g.stroke();
      }
      for (let y = s / 2; y < h; y += s) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(w, y);
        g.stroke();
      }
    },
  ],
  dots: [
    "Dots",
    (g, w, h, c) => {
      g.fillStyle = c[1];
      g.fillRect(0, 0, w, h);
      g.fillStyle = c[0];
      const s = w / 16;
      for (let y = s / 2; y < h; y += s)
        for (let x = s / 2; x < w; x += s) {
          g.beginPath();
          g.arc(x, y, s * 0.12, 0, 7);
          g.fill();
        }
    },
  ],
  stripes: [
    "Stripes",
    (g, w, h, c) => {
      g.fillStyle = c[1];
      g.fillRect(0, 0, w, h);
      g.fillStyle = c[0];
      const s = w / 9;
      g.rotate(-0.5);
      for (let x = -h; x < w + h; x += s * 2) g.fillRect(x, -h, s, h * 4);
    },
  ],
  paper: [
    "Paper",
    (g, w, h, c) => {
      g.fillStyle = c[0];
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 26000; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${Math.random() * 0.05})`;
        g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1);
      }
    },
  ],
  bars: [
    "Test bars",
    (g, w, h) => {
      ["#bfbfbf", "#bfbf00", "#00bfbf", "#00bf00", "#bf00bf", "#bf0000", "#0000bf"].forEach(
        (c, i) => {
          g.fillStyle = c;
          g.fillRect((i * w) / 7, 0, w / 7 + 1, h * 0.75);
        },
      );
      for (let i = 0; i < 16; i++) {
        g.fillStyle = `rgb(${i * 17},${i * 17},${i * 17})`;
        g.fillRect((i * w) / 16, h * 0.75, w / 16 + 1, h * 0.25);
      }
    },
  ],
};
cmd(
  "media.make",
  "Make a background: a plain colour, a fade, a pattern or test bars",
  { kind: "s " + Object.keys(MAKES).join(", "), colours: "a? two colours like #145530" },
  ({ kind, colours = ["#145530", "#0e1a13"] }) => {
    const [n, f] = MAKES[kind];
    return madePicture(
      T(n),
      S.w,
      S.h,
      (g, w, h) => f(g, w, h, [colours[0], colours[1] || "#0e1a13"]),
      { made: kind },
    );
  },
);
cmd(
  "media.set",
  "Rate, tag, rename or move a library file to a folder",
  {
    src: "s library id",
    set: "o {rating: 0 to 5} {tags: [..]} {name: '…'} {bin: '…'} {colour: '#…'} {note: 'what it shows'} {ai: true when AI made it}",
  },
  ({ src: s, set }) => {
    const m = src(s);
    if (!m) throw new Error(T("That file isn't in the library"));
    Object.assign(m, set);
    setFile(m, set);
  },
);
cmd("media.remove", "Take a file out of the library", { src: "s library id" }, ({ src: s }) => {
  const m = src(s);
  if (!m) throw new Error(T("That file isn't in the library"));
  if (!m.of && S.items.some((i) => src(i.src) === m || i.style?.pic === m.id))
    throw new Error(T("It's on the timeline. Delete it there first"));
  letOut(m);
  removeFile(m);
});

/* Recording: a voice over the video, the screen, or the camera. It becomes a file of the project like any other. */
const Rec = { on: null, since: 0 };
async function record(what) {
  if (Rec.on) return Rec.on.stop();
  if (noneNow()) return note(noneNow());
  // The browser is still asking, or the camera is still opening.
  if (Rec.opening) return;
  Rec.opening = true;
  let stream;
  try {
    stream =
      what === "screen"
        ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        : await navigator.mediaDevices.getUserMedia(
            what === "camera"
              ? { video: { width: 1280 }, audio: true }
              : { audio: { echoCancellation: false, noiseSuppression: true } },
          );
  } catch {
    return note(
      {
        voice: T("The microphone isn't open here"),
        screen: T("Screen recording isn't open here"),
        camera: T("The camera isn't open here"),
      }[what],
    );
  } finally {
    Rec.opening = false;
  }
  const wants = (
      what === "voice"
        ? ["audio/webm;codecs=opus", "audio/mp4"]
        : ["video/webm;codecs=vp8,opus", "video/mp4", "video/webm"]
    ).find((t) => MediaRecorder.isTypeSupported?.(t)),
    r = new MediaRecorder(stream, wants ? { mimeType: wants } : {}),
    got = [],
    from = S.t;
  for (const t of stream.getVideoTracks()) t.onended = () => Rec.on === r && r.stop();
  r.ondataavailable = (e) => got.push(e.data);
  r.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    Rec.on = null;
    toggle(false);
    if (!got.some((d) => d.size)) {
      note(T("Nothing was recorded. Try again"));
      return changed();
    }
    const b = new Blob(got, { type: r.mimeType });
    b.name =
      T({ voice: "Voice", screen: "Screen", camera: "Camera" }[what]) + " " + hour(Date.now());
    const m = await importFile(b, { bin: "Recorded", voice: what === "voice" });
    if (what === "voice" && m.dur) {
      const i = run("item.add", { src: m.id, at: from, tr: freeTrack("audio", from, m.dur) });
      pick(i.id);
    }
    changed();
  };
  Rec.on = r;
  Rec.what = what;
  Rec.stream = stream;
  Rec.since = performance.now();
  r.start(250);
  // A longer take would be refused afterwards, and the recording lost.
  const most = Store.limits?.[what === "voice" ? "audio" : "video"]?.seconds;
  if (most)
    setTimeout(() => {
      if (Rec.on !== r) return;
      r.stop();
      note(T("{1} minutes is the most for one take. It stopped there, and it is kept", most / 60));
    }, most * 1000);
  if (what === "voice" && length()) toggle(true);
  changed();
}
