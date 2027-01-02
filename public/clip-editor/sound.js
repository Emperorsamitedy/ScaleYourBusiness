// Sound: everything is made here in code. Kit, sounds, drums, the band and its music, effects, the desk, commands, shelf, mixer and settings.
// All sound: effects, music and places made in code, the sound effects stack, the desk that mixes live and for export, and its screens.
const SND_SR = 44100,
  SND_TAU = Math.PI * 2,
  sndGain = (d) => Math.pow(10, d / 20),
  sndDb = (g) => 20 * Math.log10(Math.max(g, 1e-9));

/* ══ 1. The kit: chance, oscillators, filters, loudness, room ══ */
/** Chance that always falls the same way for the same name, so a sound is the same sound every time. */
function sndRng(s) {
  let a =
    typeof s === "number"
      ? s >>> 0
      : [...String(s)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let sndWhite = null;
const sndNoise = () => {
  if (!sndWhite) {
    const r = sndRng(77);
    sndWhite = new Float32Array(524287);
    for (let i = 0; i < 524287; i++) sndWhite[i] = r() * 2 - 1;
  }
  return sndWhite;
};
/** One filter with three outputs: lp, bp, hp (sample, hertz, sharpness). */
class SndF {
  constructor() {
    this.a = this.b = 0;
    this.f = this.q = -1;
  }
  run(x, f, q) {
    if (f !== this.f || q !== this.q) {
      this.f = f;
      this.q = q;
      const g = Math.tan((Math.PI * Math.min(Math.max(f, 8), 20000)) / SND_SR);
      this.g = g;
      this.k = 1 / q;
      this.h = 1 / (1 + g * (g + this.k));
    }
    const H = (x + 1e-18 - (this.k + this.g) * this.a - this.b) * this.h,
      v = this.g * H,
      B = v + this.a;
    this.a = v + B;
    const w = this.g * B,
      L = w + this.b;
    this.b = w + L;
    this.H = H;
    this.B = B;
    return L;
  }
  lp(x, f, q = 0.707) {
    return this.run(x, f, q);
  }
  hp(x, f, q = 0.707) {
    this.run(x, f, q);
    return this.H;
  }
  bp(x, f, q = 1) {
    this.run(x, f, q);
    return this.B * this.k;
  }
}
/** An oscillator without digital edges: sin, tri, saw or sq. Call it with the pitch for every sample. */
function sndOsc(shape = "sin", ph = 0) {
  if (shape === "sin")
    return (hz) => {
      ph += hz / SND_SR;
      if (ph > 1) ph -= Math.floor(ph);
      return Math.sin(SND_TAU * ph);
    };
  if (shape === "tri")
    return (hz) => {
      ph += hz / SND_SR;
      if (ph > 1) ph -= Math.floor(ph);
      return 4 * Math.abs(ph - 0.5) - 1;
    };
  const bl = (t, d) => {
    if (t < d) {
      t /= d;
      return t + t - t * t - 1;
    }
    if (t > 1 - d) {
      t = (t - 1) / d;
      return t * t + t + t + 1;
    }
    return 0;
  };
  if (shape === "saw")
    return (hz) => {
      const d = hz / SND_SR;
      ph += d;
      if (ph > 1) ph -= Math.floor(ph);
      return 2 * ph - 1 - bl(ph, d);
    };
  return (hz, w = 0.5) => {
    const d = hz / SND_SR;
    ph += d;
    if (ph > 1) ph -= Math.floor(ph);
    let q = ph + 1 - w;
    if (q >= 1) q -= 1;
    return (ph < w ? 1 : -1) + bl(ph, d) - bl(q, d) - (2 * w - 1);
  };
}
const sndAD = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d)),
  sndGlide = (a, b, k) => a * Math.pow(b / a, k),
  sndMidi = (m) => 440 * Math.pow(2, (m - 69) / 12);
/** Loudness weighting of ITU-R BS.1770 for any sample rate: a shelf, then a low cut. */
function sndKCoef(fs) {
  const a = (() => {
    const f = 1681.974450955533,
      G = 3.999843853973347,
      Q = 0.7071752369554196,
      K = Math.tan((Math.PI * f) / fs),
      V = Math.pow(10, G / 20),
      B = Math.pow(V, 0.4996667741545416),
      n = 1 + K / Q + K * K;
    return [
      (V + (B * K) / Q + K * K) / n,
      (2 * (K * K - V)) / n,
      (V - (B * K) / Q + K * K) / n,
      (2 * (K * K - 1)) / n,
      (1 - K / Q + K * K) / n,
    ];
  })();
  const f = 38.13547087602444,
    Q = 0.5003270373238773,
    K = Math.tan((Math.PI * f) / fs),
    n = 1 + K / Q + K * K;
  return [a, [1, -2, 1, (2 * (K * K - 1)) / n, (1 - K / Q + K * K) / n]];
}
/** Weighted power of every tenth of a second, both ears added. */
function sndPower(chs, fs) {
  const hop = Math.round(fs / 10),
    n = Math.max(1, Math.ceil(chs[0].length / hop)),
    out = new Float64Array(n),
    [p, h] = sndKCoef(fs),
    twice = chs.length === 1 ? 1 : 1;
  for (const x of chs) {
    let a1 = 0,
      a2 = 0,
      b1 = 0,
      b2 = 0,
      c1 = 0,
      c2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i] + 1e-15,
        y = p[0] * v + p[1] * a1 + p[2] * a2 - p[3] * b1 - p[4] * b2;
      a2 = a1;
      a1 = v;
      const z = y - 2 * b1 + b2 - h[3] * c1 - h[4] * c2;
      b2 = b1;
      b1 = y;
      c2 = c1;
      c1 = z;
      out[(i / hop) | 0] += z * z * twice;
    }
  }
  for (let i = 0; i < n; i++) out[i] /= hop;
  return out;
}
const sndLu = (p) => (p > 1e-12 ? -0.691 + 10 * Math.log10(p) : -120);
/** Whole-programme loudness with both gates, and the loudness range (EBU Tech 3342). */
function sndLoud(chs, fs) {
  const P = sndPower(chs, fs),
    run = (w, step = 1) => {
      const o = [];
      for (let i = 0; i + w <= P.length; i += step) {
        let s = 0;
        for (let k = 0; k < w; k++) s += P[i + k];
        o.push(s / w);
      }
      if (!o.length) {
        let s = 0;
        for (const v of P) s += v;
        o.push(s / w);
      }
      return o;
    };
  const M = run(4),
    abs = Math.pow(10, (-70 + 0.691) / 10),
    mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length),
    g1 = M.filter((v) => v > abs),
    rel = mean(g1) * 0.1,
    g2 = g1.filter((v) => v > rel),
    st = run(30),
    s1 = st.filter((v) => v > abs),
    sr = mean(s1) * 0.01,
    s2 = s1
      .filter((v) => v > sr)
      .map(sndLu)
      .sort((a, b) => a - b),
    at = (k) => s2[Math.min(s2.length - 1, Math.round(k * (s2.length - 1)))];
  return {
    integrated: sndLu(mean(g2)),
    momentary: sndLu(Math.max(...M)),
    short: sndLu(Math.max(...st)),
    range: s2.length > 1 ? at(0.95) - at(0.1) : 0,
  };
}
/** The true peak between the samples: four times oversampled around every sample that could hold it. */
const SND_TPF = [1, 2, 3].map((p) =>
  Array.from({ length: 24 }, (_, i) => {
    const x = i - 11 - p / 4,
      w = 0.5 + 0.5 * Math.cos((Math.PI * x) / 12);
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * w;
  }),
);
function sndTP(chs) {
  let m = 0;
  for (const x of chs)
    for (let i = 0; i < x.length; i++) {
      const a = Math.abs(x[i]);
      if (a > m) m = a;
    }
  const lim = m * 0.7;
  for (const x of chs)
    for (let i = 12; i < x.length - 13; i++) {
      if (Math.abs(x[i]) < lim && Math.abs(x[i + 1]) < lim) continue;
      for (const f of SND_TPF) {
        let s = 0;
        for (let k = 0; k < 24; k++) s += x[i - 11 + k] * f[k];
        s = Math.abs(s);
        if (s > m) m = s;
      }
    }
  return m;
}
/** A room of eight echo lines feeding each other. ring: the sound joins end to start, so its tail comes back at the front. */
function sndRoom(
  chs,
  { t60 = 1.2, damp = 5000, size = 1, pre = 0.01, low = 120, ring = false } = {},
  fs = SND_SR,
) {
  const D = [1031, 1327, 1523, 1871, 2053, 2311, 2677, 3001].map((d) =>
      Math.round((d * size * fs) / 44100),
    ),
    g = D.map((d) => Math.pow(10, (-3 * d) / (t60 * fs))),
    B = D.map((d) => new Float32Array(d)),
    P = new Int32Array(8),
    L = new Float64Array(8),
    k = 1 - Math.exp((-SND_TAU * Math.min(damp, fs * 0.45)) / fs),
    hk = 1 - Math.exp((-SND_TAU * low) / fs);
  const A = [
      [142, 379, 107, 277],
      [151, 389, 113, 263],
    ].map((r) => r.map((d) => ({ b: new Float32Array(Math.round((d * fs) / 44100)), p: 0 }))),
    N = chs[0].length,
    out = [new Float32Array(N), new Float32Array(N)],
    R = chs[1] || chs[0],
    pd = Math.round(pre * fs),
    warm = ring ? Math.min(N, Math.round(t60 * 1.3 * fs)) : 0,
    y = new Float64Array(8);
  let h0 = 0,
    h1 = 0;
  for (let i = -warm; i < N; i++) {
    const j = i - pd,
      q = j < 0 ? (ring ? ((j % N) + N) % N : -1) : j;
    let a = q < 0 ? 0 : chs[0][q],
      b = q < 0 ? 0 : R[q];
    h0 += hk * (a - h0);
    h1 += hk * (b - h1);
    a -= h0;
    b -= h1;
    for (const u of A[0]) {
      const v = u.b[u.p],
        w = a + v * 0.62;
      u.b[u.p] = w;
      a = v - w * 0.62;
      if (++u.p === u.b.length) u.p = 0;
    }
    for (const u of A[1]) {
      const v = u.b[u.p],
        w = b + v * 0.62;
      u.b[u.p] = w;
      b = v - w * 0.62;
      if (++u.p === u.b.length) u.p = 0;
    }
    let s = 0;
    for (let n = 0; n < 8; n++) {
      const v = B[n][P[n]];
      L[n] += k * (v - L[n]);
      y[n] = L[n] * g[n];
      s += y[n];
    }
    s *= 0.25;
    for (let n = 0; n < 8; n++) {
      B[n][P[n]] = y[n] - s + (n & 1 ? b : a) * 0.5 + 1e-20;
      if (++P[n] === D[n]) P[n] = 0;
    }
    if (i >= 0) {
      out[0][i] = (y[0] - y[2] + y[4] - y[6]) * 0.7 + (y[1] - y[5]) * 0.2;
      out[1][i] = (y[1] - y[3] + y[5] - y[7]) * 0.7 + (y[2] - y[6]) * 0.2;
    }
  }
  return out;
}
/** Keeps every peak under a ceiling, looking five thousandths of a second ahead. The gain is smoothed, so nothing is clipped. ring: joins end to start. */
function sndLimit(chs, ceil = -1, ring = false, fs = SND_SR) {
  const N = chs[0].length,
    c = sndGain(ceil),
    W = Math.max(8, Math.round(fs * 0.005)),
    rel = Math.exp(-1 / (fs * 0.09)),
    need = new Float32Array(N);
  let any = false;
  for (let i = 0; i < N; i++) {
    let m = 0;
    for (const x of chs) {
      const a = Math.abs(x[i]);
      if (a > m) m = a;
    }
    need[i] = m > c ? c / m : 1;
    if (m > c) any = true;
  }
  if (!any) return chs;
  // lowest gain in the window ahead, released slowly, then averaged over the window
  const min = new Float32Array(N),
    dq = new Int32Array(N + W + 4);
  let h = 0,
    t = 0;
  const at = (i) => (i < N ? need[i] : ring ? need[i - N] : 1);
  for (let i = 0; i < N + W; i++) {
    while (t > h && at(dq[t - 1]) >= at(i)) t--;
    dq[t++] = i;
    if (i >= W) {
      while (dq[h] < i - W) h++;
      min[i - W] = at(dq[h]);
    }
  }
  let g = 1;
  for (let lap = ring ? 0 : 1; lap < 2; lap++)
    for (let i = 0; i < N; i++) {
      g = Math.min(min[i], 1 - (1 - g) * rel);
      if (lap) min[i] = g;
    }
  let s = 0;
  const G = (i) => (i >= 0 ? min[i] : ring ? min[i + N] : min[0]);
  for (let i = -W; i < 0; i++) s += G(i);
  for (let i = 0; i < N; i++) {
    s += min[i] - G(i - W);
    need[i] = s / W;
  }
  for (const x of chs)
    for (let i = 0; i < N; i++) {
      const v = x[i] * need[i];
      x[i] = v > c ? c : v < -c ? -c : v;
    }
  return chs;
}
const sndBuffer = (chs, fs = SND_SR) => {
  const b = new AudioBuffer({
    length: chs[0].length,
    numberOfChannels: chs.length,
    sampleRate: fs,
  });
  chs.forEach((x, i) => b.getChannelData(i).set(x));
  return b;
};
const sndChans = (b) => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));

/** Layers [start, length, level, build, ear -1..1] written into two ears. build({c, r, n, dur}) gives a function of seconds: c is the ear, r shared chance, n fresh noise. */
function* sndLayer(id, dur, layers) {
  const N = Math.ceil(dur * SND_SR),
    out = [new Float32Array(N), new Float32Array(N)],
    W = sndNoise(),
    M = W.length;
  let q = -1;
  for (const [at, len, g, build, ear = 0] of layers) {
    q++;
    const a = Math.round(at * SND_SR),
      m = Math.min(N - a, Math.ceil(len * SND_SR)),
      end = Math.min(200, m >> 1),
      s0 = sndRng(id + q);
    if (m < 2) continue;
    const o1 = Math.floor(s0() * M),
      o2 = Math.floor(s0() * M);
    for (let c = 0; c < 2; c++) {
      let i1 = o1,
        i2 = (o2 + c * 90001) % M;
      const n = () => {
          if (++i1 >= M) i1 = 0;
          if (++i2 >= M) i2 = 0;
          return W[i1] * 0.62 + W[i2] * 0.78;
        },
        f = build({ c, r: sndRng(id + "r" + q), n, dur: len }),
        ge = g * (c ? Math.min(1, 1 + ear) : Math.min(1, 1 - ear)),
        x = out[c];
      const part = (i, z) => {
        for (; i < z; i++) {
          const k = i < 24 ? i / 24 : i > m - end ? (m - i) / end : 1;
          x[a + i] += f(i / SND_SR) * ge * k;
        }
      };
      for (let i = 0; i < m; i += 12000) {
        part(i, Math.min(m, i + 12000));
        yield;
      }
    }
  }
  return out;
}
const sndLay = (...a) => sndDone(sndLayer(...a));
/** Runs a worker that gives way, to its end, at once. */
const sndDone = (g) => {
  let q = g.next();
  while (!q.done) q = g.next();
  return q.value;
};
/** Cleans, rooms, levels and fades a sound: no rumble, no clicks at its ends, a fitting loudness, peaks under the ceiling. */
function sndFinish(chs, o = {}) {
  if (o.verb) {
    const [t60, mix, damp = 5000, size = 1] = o.verb,
      w = sndRoom(chs, { t60, damp, size, pre: 0.006 * size });
    for (let c = 0; c < 2; c++)
      for (let i = 0; i < chs[c].length; i++) chs[c][i] += w[c][i] * mix * 2.2;
  }
  const N = chs[0].length;
  for (const x of chs) {
    let m = 0,
      y = 0;
    const k = 1 - Math.exp((-SND_TAU * (o.low ?? 18)) / SND_SR);
    for (let i = 0; i < N; i++) {
      m += k * (x[i] - m);
      y += k * (x[i] - m - y);
      x[i] = x[i] - m - y;
    }
  }
  let p = 1e-9;
  for (const x of chs)
    for (let i = 0; i < N; i++) {
      const a = Math.abs(x[i]);
      if (a > p) p = a;
    }
  if (o.sat) {
    for (const x of chs) for (let i = 0; i < N; i++) x[i] = Math.tanh((x[i] / p) * o.sat);
    p = Math.tanh(o.sat);
  }
  if (!o.loop) {
    const a = Math.round((o.in ?? 0.0008) * SND_SR),
      b = Math.min(N >> 1, Math.round((o.out ?? Math.min(0.06, (N / SND_SR) * 0.15)) * SND_SR));
    for (const x of chs) {
      for (let i = 0; i < a; i++) x[i] *= i / a;
      for (let i = 0; i < b; i++) {
        const k = i / b;
        x[N - 1 - i] *= k * k * (3 - 2 * k);
      }
    }
  }
  const L = sndLoud(chs, SND_SR),
    lu = o.loop ? L.integrated : L.momentary,
    g = Math.min(
      sndGain((o.loud ?? -16) - lu),
      (sndGain(o.peak ?? -1.5) / p) * (o.press ? 1.9 : 1),
    );
  for (const x of chs) for (let i = 0; i < N; i++) x[i] *= g;
  return sndLimit(chs, o.peak ?? -1.5, !!o.loop);
}
/** A long sound that joins: its end is folded over its start. */
function sndFold(chs, dur) {
  const N = Math.round(dur * SND_SR),
    F = chs[0].length - N;
  return chs.map((x) => {
    const y = x.slice(0, N);
    for (let i = 0; i < F; i++) {
      const k = ((i + 0.5) / F) * Math.PI * 0.5;
      y[i] = x[i] * Math.sin(k) + x[N + i] * Math.cos(k);
    }
    return y;
  });
}

/* ══ 2. Ways of making a noise. Each gives a build function for sndLay. ══ */
/** Air rushing past: noise through a moving filter, louder and brighter as it comes near. */
const sndAir =
  (o) =>
  ({ c, n, r, dur }) => {
    const a = new SndF(),
      b = new SndF(),
      d = new SndF(),
      pk = (o.at ?? 0.5) * dur,
      ring = (o.metal || []).map((f) => [f * (c ? 1.004 : 1), r() * 6]),
      tone = o.tone && sndOsc(o.toneShape || "saw"),
      tf = new SndF();
    return (t) => {
      const k = t < pk ? t / pk : Math.max(0, 1 - (t - pk) / (dur - pk)),
        e = Math.pow(k, t < pk ? (o.rise ?? 2.2) : (o.fall ?? 1.8)),
        m = Math.pow(k, 0.9),
        x = n();
      let s =
        a.bp(x, sndGlide(o.lo ?? 300, o.hi ?? 3000, m), o.q ?? 1.1) * 1.7 +
        b.lp(x, (o.sub ?? 180) + 120 * m, 0.8) * (o.low ?? 0.35) * 1.8 +
        d.hp(x, 6000, 0.7) * (o.air ?? 0.12) * e;
      for (const [f, p] of ring)
        s += Math.sin(SND_TAU * f * (1 + 0.012 * (k - 0.5)) * t + p) * 0.09 * (o.ring ?? 1);
      if (tone)
        s +=
          tf.lp(tone(sndGlide(o.tone[0], o.tone[1], t / dur)), o.tone[2] ?? 900, 1) *
          (o.tone[3] ?? 0.3);
      if (o.flut)
        s *=
          1 -
          (o.deep ?? 0.6) *
            (0.5 +
              0.5 *
                Math.sin(
                  SND_TAU *
                    (typeof o.flut === "number"
                      ? o.flut * t
                      : (o.flut[0] + ((o.flut[1] - o.flut[0]) * t) / dur / 2) * t) +
                    (c ? 0.5 : 0),
                ));
      const w = o.pan ?? 0.7,
        g = o.still
          ? 1
          : c
            ? 1 - w + w * Math.sin((t / dur) * Math.PI * 0.5) * 1.3
            : 1 - w + w * Math.cos((t / dur) * Math.PI * 0.5) * 1.3;
      return s * e * g;
    };
  };
/** Something struck: a set of ringing tones [hertz, level, seconds] and the noise of the strike. */
const sndStruck =
  (parts, o = {}) =>
  ({ c, n, r }) => {
    const P = parts.map(([f, a, d]) => {
        const det = 1 + (c ? 1 : -1) * (o.wide ?? 0.0006) * r();
        return [SND_TAU * f * det, a, d, r() * (o.ph ?? 0.6)];
      }),
      b = new SndF(),
      bend = o.bend || 0;
    return (t) => {
      let s = 0;
      for (const [w, a, d, p] of P)
        s += a * Math.exp(-t / d) * Math.sin(w * (t + bend * (1 - Math.exp(-t / 0.05)) * 0.05) + p);
      if (o.soft) s *= Math.min(1, t / o.soft);
      return (
        s +
        (o.n ? b.bp(n(), o.nf ?? 3000, o.nq ?? 0.9) * o.n * Math.exp(-t / (o.nd ?? 0.006)) * 2 : 0)
      );
    };
  };
/** A body hit: a low tone that drops fast. */
const sndThump =
  (o) =>
  ({ n }) => {
    let ph = o.ph ?? 0;
    const f = new SndF(),
      h = new SndF();
    return (t) => {
      ph += (o.f1 + (o.f0 - o.f1) * Math.exp(-t / (o.drop ?? 0.03))) / SND_SR;
      let s = Math.sin(SND_TAU * ph) * sndAD(t, o.a ?? 0.001, o.d ?? 0.18);
      if (o.drive) s = Math.tanh(s * o.drive) / Math.tanh(o.drive);
      if (o.click)
        s += h.hp(f.lp(n(), o.cf ?? 5000, 0.8), 900) * o.click * Math.exp(-t / (o.cd ?? 0.004));
      return s;
    };
  };
/** A burst of filtered noise. */
const sndPuff =
  (o) =>
  ({ n, dur }) => {
    const a = new SndF(),
      b = new SndF();
    return (t) => {
      const f = o.f2 ? sndGlide(o.f, o.f2, Math.min(1, t / (o.ft ?? dur))) : o.f,
        x = n();
      let s =
        o.t === "lp"
          ? a.lp(x, f, o.q ?? 0.7)
          : o.t === "hp"
            ? a.hp(x, f, o.q ?? 0.7)
            : a.bp(x, f, o.q ?? 1) * 1.6;
      if (o.hp) s = b.hp(s, o.hp);
      const e = o.env ? o.env(t / dur, t) : sndAD(t, o.a ?? 0.001, o.d ?? 0.05);
      return s * e;
    };
  };
/** A plain note that can slide, shake and fade. */
const sndNote =
  (o) =>
  ({ c, dur }) => {
    const w = sndOsc(o.s || "sin"),
      w2 = o.two ? sndOsc(o.s || "sin", 0.3) : null,
      f = o.lp ? new SndF() : null;
    return (t) => {
      const u = Math.min(1, t / (o.ft ?? dur));
      let hz = o.f2
        ? o.bend === "lin"
          ? lerp(o.f, o.f2, u)
          : sndGlide(o.f, o.f2, o.pow ? Math.pow(u, o.pow) : u)
        : o.f;
      if (o.vib) hz *= 1 + o.vib * Math.sin(SND_TAU * (o.vr ?? 6) * t);
      let s = w(hz * (c ? 1.0005 : 1), o.w ?? 0.5);
      if (w2) s = (s + w2(hz * o.two)) * 0.6;
      if (o.trem) s *= 1 - o.trem * (0.5 + 0.5 * Math.sin(SND_TAU * o.tr * t));
      if (f) s = f.lp(s, o.lp, o.lq ?? 0.8);
      const e = o.env
        ? o.env(t / dur, t)
        : o.d
          ? sndAD(t, o.a ?? 0.002, o.d)
          : Math.min(1, t / (o.a ?? 0.003), (dur - t) / (o.z ?? 0.01));
      return s * Math.max(0, e) * (o.am ?? 1);
    };
  };
/** Bell-like tones from one wave shaking another. */
const sndFm =
  (o) =>
  ({ c }) => {
    let a = 0,
      b = 0;
    return (t) => {
      a += (o.f * o.ratio) / SND_SR;
      b += (o.f * (c ? 1.0007 : 1)) / SND_SR;
      return (
        Math.sin(SND_TAU * b + o.idx * Math.exp(-t / (o.id ?? 0.2)) * Math.sin(SND_TAU * a)) *
        sndAD(t, o.a ?? 0.002, o.d ?? 0.6)
      );
    };
  };
/** Many small random knocks: paper, fire, gravel, rain. */
const sndBits =
  (o) =>
  ({ c, n, r, dur }) => {
    const f = new SndF(),
      g = new SndF(),
      q = sndRng(r() * 1e9 + c * (o.same ? 0 : 7));
    let e = 0,
      hz = o.f[0],
      A = 0;
    const k = Math.exp(-1 / (SND_SR * (o.d ?? 0.002)));
    return (t) => {
      const u = t / dur,
        ra = typeof o.rate === "function" ? o.rate(u) : o.rate;
      if (q() < ra / SND_SR) {
        A = Math.pow(q(), o.rare ?? 2.5);
        e = Math.max(e, A);
        hz = sndGlide(o.f[0], o.f[1], q());
      }
      e *= k;
      let s = f.bp(n() * e, hz, o.q ?? 1.2) * 2;
      if (o.bed) s += g.bp(n(), o.bf ?? 2500, 0.6) * o.bed;
      return s * (o.env ? Math.max(0, o.env(u, t)) : 1);
    };
  };
/** Steady knocks whose speed changes: zips, ratchets, reels, engines. */
const sndTeeth =
  (o) =>
  ({ n, dur }) => {
    const f = new SndF(),
      g = new SndF();
    let p = 0,
      e = 0;
    const k = Math.exp(-1 / (SND_SR * (o.d ?? 0.0025)));
    return (t) => {
      const u = t / dur;
      p += (typeof o.rate === "function" ? o.rate(u) : o.rate) / SND_SR;
      if (p >= 1) {
        p -= 1;
        e = 1;
      }
      e *= k;
      const fr = o.f2 ? sndGlide(o.f, o.f2, u) : o.f;
      return (
        (f.bp(n() * e, fr, o.q ?? 1.5) * 2.2 + (o.bed ? g.bp(n(), fr * 1.5, 0.7) * o.bed : 0)) *
        (o.env ? Math.max(0, o.env(u, t)) : 1)
      );
    };
  };
/** Drops and bubbles: small ringing tones that rise as they fade. */
const sndDrops =
  (o) =>
  ({ c, r, dur }) => {
    const q = sndRng(r() * 1e9 + c * 3),
      V = [];
    return (t) => {
      const u = t / dur,
        ra = typeof o.rate === "function" ? o.rate(u) : o.rate;
      if (q() < ra / SND_SR && V.length < 14) {
        const f = sndGlide(o.f[0], o.f[1], q());
        V.push([
          0,
          f,
          0.25 + 0.75 * q(),
          (o.d ?? 0.02) * Math.pow(800 / f, 0.5) * (0.6 + q()),
          (o.up ?? 6) * (0.3 + q()),
          0,
        ]);
      }
      let s = 0;
      for (let i = V.length - 1; i >= 0; i--) {
        const v = V[i];
        v[5] += 1 / SND_SR;
        v[0] += (v[1] * (1 + v[4] * v[5])) / SND_SR;
        const e = Math.exp(-v[5] / v[3]);
        s += Math.sin(SND_TAU * v[0]) * e * v[2] * Math.min(1, v[5] * 1500);
        if (e < 0.002) V.splice(i, 1);
      }
      return s * (o.env ? Math.max(0, o.env(u, t)) : 1);
    };
  };
/** Slow movement for places: a smooth line of chance between 0 and 1. */
const sndDrift = (r, hz) => {
  const p = Array.from({ length: 64 }, r);
  return (t) => {
    const x = t * hz,
      i = Math.floor(x),
      f = x - i,
      k = f * f * (3 - 2 * f);
    return lerp(p[i & 63], p[(i + 1) & 63], k);
  };
};
/** A big low brass chord of film trailers. */
const sndBrass =
  (o) =>
  ({ c, r, dur }) => {
    const V = [];
    for (const f of o.f)
      for (let i = 0; i < 5; i++)
        V.push([sndOsc("saw", r()), f * (1 + (i - 2) * 0.0045 * (c ? 1.15 : 0.85))]);
    const l = new SndF(),
      h = new SndF();
    return (t) => {
      let s = 0;
      for (const [w, f] of V) s += w(f * (1 - (o.dip ?? 0.02) * Math.exp(-t / 0.06)));
      s /= V.length * 0.45;
      const e =
        Math.min(1, t / (o.a ?? 0.03)) *
        (t < (o.hold ?? 0.6) ? 1 : Math.exp(-(t - (o.hold ?? 0.6)) / (o.d ?? 0.6)));
      s = l.lp(
        s,
        (o.dark ?? 250) + (o.open ?? 1800) * Math.exp(-t / (o.ot ?? 0.5)) * Math.min(1, t / 0.05),
        1.1,
      );
      s =
        Math.tanh(s * (o.drive ?? 2.4)) *
        (1 - (o.growl ?? 0.2) * (0.5 + 0.5 * Math.sin(SND_TAU * 31 * t)));
      return h.hp(s, 30) * e;
    };
  };
/** Plays a finished array as a layer. */
const sndPlayed =
  (x) =>
  ({ c }) => {
    const y = Array.isArray(x) ? x[c] : x;
    let i = 0;
    return () => y[i++] || 0;
  };

/* ══ 3. Drums, used by the shelf and by the music ══ */
/** One ear only, peak 1: a drum or a note. */
function sndMono(id, dur, build, o = {}) {
  const N = Math.ceil(dur * SND_SR),
    x = new Float32Array(N),
    W = sndNoise(),
    r = sndRng(id);
  let i1 = Math.floor(r() * W.length);
  const n = () => {
      if (++i1 >= W.length) i1 = 0;
      return W[i1];
    },
    fs = (Array.isArray(build) ? build : [[1, build]]).map(([g, f]) => [g, f({ c: 0, n, r, dur })]),
    end = Math.min(400, N >> 2);
  let p = 1e-9;
  for (let i = 0; i < N; i++) {
    const t = i / SND_SR;
    let s = 0;
    for (const [g, f] of fs) s += f(t) * g;
    if (o.sat) s = Math.tanh(s * o.sat);
    s *= i < 12 ? i / 12 : i > N - end ? (N - i) / end : 1;
    x[i] = s;
    const a = Math.abs(s);
    if (a > p) p = a;
  }
  for (let i = 0; i < N; i++) x[i] /= p;
  return x;
}
/** The metal sound of a cymbal: six clashing square tones and noise, high part only. */
const sndMetal =
  (o) =>
  ({ n }) => {
    const F = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => [sndOsc("sq"), f * (o.k ?? 2)]),
      h = new SndF(),
      b = new SndF(),
      h2 = new SndF();
    return (t) => {
      let s = 0;
      for (const [w, f] of F) s += w(f);
      s = s * 0.14 * (1 - (o.noise ?? 0.5)) + n() * (o.noise ?? 0.5);
      s = h.hp(s, o.hp ?? 7000, 0.8) + b.bp(s, o.bp ?? 9500, 1.2) * 0.8;
      s = h2.hp(s, (o.hp ?? 7000) * 0.7);
      return s * (o.env ? o.env(t) : sndAD(t, o.a ?? 0.0008, o.d ?? 0.04));
    };
  };
const SND_DRUM = {
  kickHouse: (v) =>
    sndMono("kh" + v, 0.42, [
      [1, sndThump({ f0: 190, f1: 48, drop: 0.022, d: 0.15, drive: 1.7, click: 0.35, cf: 4200 })],
      [0.18, sndPuff({ t: "lp", f: 900, d: 0.012 })],
    ]),
  kickDeep: (v) =>
    sndMono(
      "kd" + v,
      0.5,
      sndThump({ f0: 130, f1: 43, drop: 0.035, d: 0.2, drive: 1.3, click: 0.14, cf: 2200 }),
    ),
  kick808: (v) =>
    sndMono(
      "k8" + v,
      0.95,
      sndThump({ f0: 150, f1: 46, drop: 0.028, d: 0.34, drive: 1.5, click: 0.2, cf: 3000 }),
    ),
  kickPunch: (v) =>
    sndMono("kp" + v, 0.34, [
      [1, sndThump({ f0: 320, f1: 55, drop: 0.014, d: 0.1, drive: 2.2, click: 0.5, cf: 6500 })],
      [0.3, sndStruck([[118, 1, 0.05]])],
    ]),
  kickRoom: (v) =>
    sndMono("kr" + v, 0.38, [
      [1, sndThump({ f0: 150, f1: 58, drop: 0.018, d: 0.11, click: 0.45, cf: 3600 })],
      [
        0.35,
        sndStruck([
          [88, 1, 0.07],
          [176, 0.35, 0.04],
          [262, 0.2, 0.03],
        ]),
      ],
      [0.12, sndPuff({ f: 2600, q: 0.8, d: 0.018 })],
    ]),
  kickDusty: (v) =>
    sndMono(
      "kl" + v,
      0.34,
      [[1, sndThump({ f0: 125, f1: 54, drop: 0.022, d: 0.11, drive: 2.6, click: 0.2, cf: 1500 })]],
      { sat: 1.5 },
    ),
  kickHard: (v) =>
    sndMono(
      "kt" + v,
      0.4,
      [
        [1, sndThump({ f0: 240, f1: 49, drop: 0.02, d: 0.15, drive: 4, click: 0.5, cf: 5200 })],
        [0.16, sndThump({ f0: 90, f1: 45, drop: 0.05, d: 0.25 })],
      ],
      { sat: 1.6 },
    ),
  snareTight: (v) =>
    sndMono("st" + v, 0.24, [
      [
        0.8,
        sndStruck([
          [186, 1, 0.05],
          [331, 0.55, 0.035],
        ]),
      ],
      [0.8, sndPuff({ f: 4200, q: 0.5, hp: 900, d: 0.055 })],
      [0.4, sndPuff({ t: "hp", f: 6500, d: 0.03 })],
    ]),
  snareFat: (v) =>
    sndMono(
      "sf" + v,
      0.42,
      [
        [
          1,
          sndStruck([
            [162, 1, 0.09],
            [243, 0.5, 0.06],
            [318, 0.4, 0.05],
          ]),
        ],
        [0.75, sndPuff({ f: 2600, q: 0.45, hp: 400, d: 0.11 })],
        [0.35, sndPuff({ t: "hp", f: 5200, d: 0.07 })],
      ],
      { sat: 1.4 },
    ),
  snareTrap: (v) =>
    sndMono(
      "sp" + v,
      0.3,
      [
        [
          0.6,
          sndStruck([
            [218, 1, 0.04],
            [402, 0.6, 0.025],
          ]),
        ],
        [1, sndPuff({ f: 5200, q: 0.5, hp: 1500, d: 0.075 })],
        [0.5, sndPuff({ t: "hp", f: 8500, d: 0.05 })],
      ],
      { sat: 1.8 },
    ),
  snareRoom: (v) =>
    sndMono("sr" + v, 0.36, [
      [
        0.9,
        sndStruck([
          [196, 1, 0.07],
          [288, 0.5, 0.05],
          [422, 0.35, 0.04],
          [610, 0.2, 0.03],
        ]),
      ],
      [0.8, sndPuff({ f: 3400, q: 0.5, hp: 600, d: 0.085 })],
    ]),
  snareDusty: (v) =>
    sndMono(
      "sd" + v,
      0.26,
      [
        [
          1,
          sndStruck([
            [176, 1, 0.05],
            [270, 0.5, 0.04],
          ]),
        ],
        [0.8, sndPuff({ t: "lp", f: 4800, hp: 500, d: 0.06 })],
      ],
      { sat: 2.2 },
    ),
  brush: (v) =>
    sndMono(
      "br" + v,
      0.3,
      sndPuff({ f: 3600, q: 0.4, hp: 900, env: (u) => Math.min(1, u * 14) * Math.pow(1 - u, 2.6) }),
    ),
  brushTap: (v) =>
    sndMono("bt" + v, 0.2, [
      [0.4, sndStruck([[208, 1, 0.03]])],
      [1, sndPuff({ f: 3000, q: 0.5, hp: 700, d: 0.035 })],
    ]),
  clap: (v) =>
    sndMono(
      "cl" + v,
      0.4,
      sndPuff({
        f: 1250,
        q: 0.9,
        hp: 500,
        env: (u, t) => {
          let e = 0;
          for (const [d, a] of [
            [0, 0.7],
            [0.0105 + v * 0.0006, 0.8],
            [0.0215, 1],
          ])
            if (t >= d) e = Math.max(e, a * Math.exp(-(t - d) / (d > 0.02 ? 0.075 : 0.0045)));
          return e;
        },
      }),
    ),
  clapWide: (v) =>
    sndMono("cw" + v, 0.5, [
      [
        1,
        sndPuff({
          f: 1500,
          q: 0.6,
          hp: 600,
          env: (u, t) => {
            let e = 0;
            for (const [d, a] of [
              [0, 0.5],
              [0.008, 0.7],
              [0.017, 0.75],
              [0.029, 1],
            ])
              if (t >= d) e = Math.max(e, a * Math.exp(-(t - d) / (d > 0.025 ? 0.11 : 0.005)));
            return e;
          },
        }),
      ],
      [0.3, sndPuff({ t: "hp", f: 5200, a: 0.03, d: 0.06 })],
    ]),
  clapSmall: (v) =>
    sndMono(
      "cs" + v,
      0.2,
      sndPuff({
        f: 1900,
        q: 1.2,
        hp: 800,
        env: (u, t) =>
          Math.max(Math.exp(-t / 0.003) * 0.7, t > 0.009 ? Math.exp(-(t - 0.009) / 0.03) : 0),
      }),
    ),
  snap: (v) =>
    sndMono("sn" + v, 0.22, [
      [1, sndPuff({ f: 2350 + v * 120, q: 2.2, d: 0.016 })],
      [
        0.6,
        sndStruck([
          [2100, 1, 0.012],
          [2980, 0.6, 0.009],
        ]),
      ],
      [0.25, sndPuff({ f: 1400, q: 1, a: 0.004, d: 0.05 })],
    ]),
  hat: (v) => sndMono("hc" + v, 0.1, sndMetal({ d: 0.018 + v * 0.004, noise: 0.5 })),
  hatSoft: (v) => sndMono("hs" + v, 0.09, sndMetal({ d: 0.014, noise: 0.75, hp: 8200 + v * 300 })),
  hatOpen: (v) => sndMono("ho" + v, 0.5, sndMetal({ d: 0.15, noise: 0.45 })),
  hatPedal: (v) => sndMono("hp" + v, 0.16, sndMetal({ d: 0.045, noise: 0.6, hp: 6200 })),
  hatDust: (v) => sndMono("hd" + v, 0.1, sndMetal({ d: 0.02, noise: 0.7, hp: 4800, bp: 6500 })),
  ride: (v) =>
    sndMono("rd" + v, 1.4, [
      [1, sndMetal({ d: 0.5, noise: 0.25, hp: 5200, k: 2.35 })],
      [
        0.35,
        sndStruck([
          [3170, 1, 0.5],
          [4390, 0.8, 0.4],
          [5620, 0.6, 0.3],
          [7040, 0.5, 0.25],
        ]),
      ],
    ]),
  rideSoft: (v) =>
    sndMono("rs" + v, 0.9, [
      [1, sndMetal({ d: 0.28, noise: 0.35, hp: 6000, k: 2.5 })],
      [
        0.3,
        sndStruck([
          [3480, 1, 0.3],
          [5150, 0.7, 0.2],
        ]),
      ],
    ]),
  crash: (v) =>
    sndMono("cr" + v, 2.4, [
      [
        1,
        sndMetal({
          noise: 0.7,
          hp: 3000,
          bp: 6000,
          k: 2.1,
          env: (t) => 0.4 * Math.exp(-t / 0.05) + 0.6 * Math.exp(-t / 0.75),
        }),
      ],
      [0.25, sndPuff({ f: 900, q: 0.6, d: 0.3 })],
    ]),
  splash: (v) => sndMono("sl" + v, 1, sndMetal({ noise: 0.65, hp: 4200, d: 0.25, k: 2.9 })),
  shaker: (v) =>
    sndMono(
      "sh" + v,
      0.13,
      sndPuff({
        f: 6200 + v * 400,
        q: 0.9,
        hp: 3500,
        env: (u) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, 0.7))), 2),
      }),
    ),
  cabasa: (v) =>
    sndMono(
      "cb" + v,
      0.09,
      sndBits({
        rate: 2600,
        f: [5200, 9000],
        d: 0.0012,
        q: 1.5,
        rare: 0.7,
        env: (u) => Math.pow(1 - u, 1.2) * Math.min(1, u * 12),
      }),
    ),
  tamb: (v) =>
    sndMono("tb" + v, 0.3, [
      [1, sndMetal({ d: 0.07, noise: 0.35, hp: 6000, k: 3.3 })],
      [
        0.5,
        sndStruck([
          [5230, 1, 0.08],
          [6810, 0.9, 0.07],
          [8120, 0.7, 0.06],
          [9440, 0.5, 0.05],
        ]),
      ],
    ]),
  sleigh: (v) =>
    sndMono("sg" + v, 0.34, [
      [
        1,
        sndStruck(
          [
            [4120, 1, 0.07],
            [5310, 1, 0.08],
            [6480, 0.9, 0.07],
            [7230, 0.8, 0.06],
            [8890, 0.6, 0.05],
          ],
          { soft: 0.004 },
        ),
      ],
      [0.3, sndBits({ rate: 300, f: [5000, 9000], d: 0.004, q: 6, env: (u) => 1 - u })],
    ]),
  rim: (v) =>
    sndMono("rm" + v, 0.1, [
      [
        1,
        sndStruck([
          [480, 0.6, 0.012],
          [1720, 1, 0.01],
          [2510, 0.5, 0.006],
        ]),
      ],
      [0.3, sndPuff({ f: 3200, d: 0.004 })],
    ]),
  clave: (v) =>
    sndMono(
      "cv" + v,
      0.16,
      sndStruck([
        [2480, 1, 0.03],
        [5010, 0.15, 0.01],
      ]),
    ),
  block: (v) =>
    sndMono("wb" + v, 0.16, [
      [
        1,
        sndStruck([
          [820 + v * 180, 1, 0.022],
          [1390 + v * 260, 0.6, 0.014],
          [2210, 0.3, 0.008],
        ]),
      ],
      [0.2, sndPuff({ f: 2500, d: 0.003 })],
    ]),
  cowbell: (v) =>
    sndMono("cowb" + v, 0.36, ({}) => {
      const a = sndOsc("sq"),
        b = sndOsc("sq"),
        f = new SndF();
      return (t) =>
        f.bp(a(562) + b(845), 1100, 1.3) * (0.6 * Math.exp(-t / 0.012) + 0.4 * Math.exp(-t / 0.09));
    }),
  tomLow: (v) =>
    sndMono("tl" + v, 0.6, [
      [1, sndThump({ f0: 130, f1: 82, drop: 0.05, d: 0.2, click: 0.25, cf: 3000 })],
      [0.2, sndStruck([[132, 1, 0.09]])],
    ]),
  tomMid: (v) =>
    sndMono("tm" + v, 0.5, [
      [1, sndThump({ f0: 185, f1: 122, drop: 0.045, d: 0.16, click: 0.25, cf: 3500 })],
      [0.2, sndStruck([[196, 1, 0.07]])],
    ]),
  tomHigh: (v) =>
    sndMono("th" + v, 0.42, [
      [1, sndThump({ f0: 265, f1: 178, drop: 0.04, d: 0.13, click: 0.25, cf: 4200 })],
      [0.2, sndStruck([[286, 1, 0.05]])],
    ]),
  congaHigh: (v) =>
    sndMono("gh" + v, 0.3, [
      [1, sndThump({ f0: 360, f1: 322 + v * 6, drop: 0.02, d: 0.075, click: 0.35, cf: 3500 })],
      [
        0.3,
        sndStruck([
          [640, 1, 0.03],
          [985, 0.5, 0.02],
        ]),
      ],
    ]),
  congaLow: (v) =>
    sndMono("gl" + v, 0.4, [
      [1, sndThump({ f0: 250, f1: 212, drop: 0.02, d: 0.11, click: 0.25, cf: 2600 })],
      [0.25, sndStruck([[428, 1, 0.04]])],
    ]),
  congaSlap: (v) =>
    sndMono("gs" + v, 0.16, [
      [
        0.7,
        sndStruck([
          [345, 1, 0.025],
          [1010, 0.7, 0.02],
          [1630, 0.5, 0.012],
        ]),
      ],
      [0.7, sndPuff({ f: 2700, q: 0.8, d: 0.01 })],
    ]),
  bongo: (v) =>
    sndMono("bg" + v, 0.22, [
      [
        1,
        sndThump({
          f0: 560 - v * 130,
          f1: 505 - v * 130,
          drop: 0.012,
          d: 0.045,
          click: 0.4,
          cf: 5000,
        }),
      ],
      [0.25, sndStruck([[1180, 1, 0.014]])],
    ]),
  surdo: (v) =>
    sndMono("su" + v, 0.7, [
      [1, sndThump({ f0: 92, f1: 64, drop: 0.05, d: 0.24, click: 0.12, cf: 1200 })],
    ]),
  taiko: (v) =>
    sndMono(
      "tk" + v,
      1.3,
      [
        [1, sndThump({ f0: 128, f1: 62, drop: 0.04, d: 0.36, click: 0.5, cf: 1800 })],
        [
          0.4,
          sndStruck([
            [98, 1, 0.3],
            [147, 0.6, 0.2],
            [211, 0.4, 0.14],
            [283, 0.25, 0.1],
          ]),
        ],
        [0.2, sndPuff({ f: 700, q: 0.6, d: 0.05 })],
      ],
      { sat: 1.3 },
    ),
  gran: (v) =>
    sndMono("gc" + v, 2, [
      [1, sndThump({ f0: 72, f1: 38, drop: 0.08, d: 0.6, click: 0.15, cf: 800 })],
      [
        0.3,
        sndStruck([
          [57, 1, 0.7],
          [84, 0.5, 0.5],
        ]),
      ],
    ]),
  triangle: (v) =>
    sndMono(
      "tr" + v,
      1.3,
      sndStruck([
        [4200, 1, 0.45],
        [6890, 0.7, 0.35],
        [9120, 0.5, 0.25],
        [11800, 0.3, 0.2],
      ]),
    ),
  guiro: (v) =>
    sndMono(
      "gu" + v,
      0.22,
      sndTeeth({
        rate: (u) => 70 + 70 * u,
        f: 2600,
        f2: 3600,
        d: 0.003,
        q: 2,
        env: (u) => Math.sin(Math.PI * Math.pow(u, 0.6)),
      }),
    ),
  boom: (v) =>
    sndMono("bm" + v, 1.8, sndThump({ f0: 110, f1: 36, drop: 0.06, d: 0.55, drive: 1.6 })),
  stompy: (v) =>
    sndMono("sy" + v, 0.4, [
      [1, sndThump({ f0: 105, f1: 62, drop: 0.02, d: 0.09 })],
      [0.5, sndPuff({ t: "lp", f: 700, d: 0.05 })],
    ]),
};
const sndDrumKept = new Map();
const sndDrum = (n, v = 0) => {
  const k = n + v;
  let x = sndDrumKept.get(k);
  if (!x) {
    x = SND_DRUM[n](v);
    sndDrumKept.set(k, x);
  }
  return x;
};

/* ══ 4. The shelf of sounds ══ */
const sndDefs = [];
/** Adds a group. Each line: [id, name, words to find it by, seconds, layers or (r) => layers, finish]. */
const sndGroup = (cat, loud, rows) => {
  for (const [id, name, tags, dur, lay, o = {}] of rows)
    sndDefs.push({ id, name, cat, tags, dur, lay, o: { loud, ...o } });
};
{
  const A = (d, o, g = 1, at = 0, ear = 0) => [at, d, g, sndAir({ ...o }), ear],
    sndD = (n, at = 0, g = 1, ear = 0, v = 0) => [
      at,
      SND_DRUM[n] ? sndDrum(n, v).length / SND_SR : 0.1,
      g,
      (q) => sndPlayed(sndDrum(n, v))(q),
      ear,
    ],
    L = (at, d, g, f, ear = 0) => [at, d, g, f, ear];

  sndGroup("Whooshes", -19, [
    [
      "whoosh-quick",
      "Quick whoosh",
      "short fast pass swipe",
      0.4,
      () => [A(0.4, { at: 0.42, lo: 500, hi: 3600, q: 0.9, rise: 2.6 })],
    ],
    [
      "whoosh-long",
      "Long whoosh",
      "slow pass wide",
      1.5,
      () => [
        A(1.5, { at: 0.55, lo: 220, hi: 2400, q: 0.8, rise: 2, fall: 2.4, low: 0.5, pan: 0.9 }),
      ],
      { verb: [1, 0.12, 5000, 1] },
    ],
    [
      "whoosh-deep",
      "Deep whoosh",
      "low heavy big",
      1,
      () => [
        A(1, { at: 0.48, lo: 70, hi: 620, q: 0.7, low: 1.4, sub: 70, air: 0.03 }),
        L(0.25, 0.7, 0.5, sndNote({ f: 52, f2: 38, env: (u) => Math.sin(Math.PI * u) ** 2 })),
      ],
      { loud: -17 },
    ],
    [
      "whoosh-air",
      "Airy whoosh",
      "light breath soft",
      0.8,
      () => [A(0.8, { at: 0.5, lo: 2200, hi: 7800, q: 0.5, low: 0, air: 0.7, rise: 1.8, fall: 2 })],
      { loud: -23 },
    ],
    [
      "whoosh-metal",
      "Metal whoosh",
      "blade ring steel",
      0.9,
      () => [
        A(0.9, {
          at: 0.35,
          lo: 900,
          hi: 5200,
          q: 1.4,
          low: 0.1,
          metal: [1840, 2710, 3390, 4480, 6120],
          ring: 1.3,
          fall: 2.6,
        }),
      ],
      { verb: [0.9, 0.14, 7000, 0.8] },
    ],
    [
      "whoosh-back",
      "Backwards whoosh",
      "reverse suck in",
      0.9,
      () => [A(0.9, { at: 0.95, lo: 260, hi: 4800, q: 0.8, rise: 3.2, fall: 1, pan: 0.2 })],
    ],
    [
      "whoosh-double",
      "Double whoosh",
      "two twice",
      0.75,
      () => [
        A(0.36, { at: 0.45, lo: 600, hi: 3200, pan: 0.9 }, 0.8),
        A(0.42, { at: 0.45, lo: 420, hi: 4400, pan: -0.9 }, 1, 0.3),
      ],
    ],
    [
      "whoosh-past",
      "Fly past",
      "car plane doppler",
      1.3,
      () => [
        A(1.3, {
          at: 0.5,
          lo: 240,
          hi: 1900,
          q: 0.7,
          tone: [235, 148, 1300, 0.5],
          pan: 1,
          rise: 2.8,
          fall: 2.8,
        }),
      ],
      { verb: [0.8, 0.1, 4000, 1] },
    ],
    [
      "whoosh-whip",
      "Whip",
      "rope crack snap",
      0.42,
      () => [
        A(0.3, { at: 0.9, lo: 900, hi: 7000, q: 1.6, rise: 3.5, fall: 1, low: 0.05 }, 0.55),
        L(0.26, 0.12, 1.4, sndPuff({ t: "hp", f: 1800, d: 0.008 })),
        L(0.262, 0.15, 0.5, sndPuff({ f: 1400, q: 0.7, d: 0.03 })),
      ],
      { verb: [0.5, 0.1, 6000, 0.7], peak: -2 },
    ],
    [
      "whoosh-blade",
      "Blade through air",
      "sword slice",
      0.5,
      () => [
        A(0.34, { at: 0.5, lo: 1800, hi: 6200, q: 2.6, low: 0, air: 0.3, rise: 3 }),
        L(
          0.14,
          0.36,
          0.2,
          sndStruck(
            [
              [3120, 1, 0.12],
              [4870, 0.8, 0.1],
              [7230, 0.5, 0.07],
            ],
            { soft: 0.02 },
          ),
        ),
      ],
    ],
    [
      "whoosh-flag",
      "Flag in the wind",
      "flutter cloth",
      0.95,
      () => [
        A(0.95, { at: 0.45, lo: 180, hi: 1300, q: 0.7, flut: [17, 30], deep: 0.85, low: 0.6 }),
      ],
    ],
    [
      "whoosh-soft",
      "Soft slide",
      "ui menu gentle",
      0.3,
      () => [
        A(0.3, { at: 0.35, lo: 900, hi: 2600, q: 0.7, low: 0.05, air: 0.1, rise: 1.5, pan: 0.3 }),
      ],
      { loud: -25 },
    ],
    [
      "whoosh-jet",
      "Jet",
      "engine plane power",
      1.8,
      () => [
        A(1.8, {
          at: 0.5,
          lo: 300,
          hi: 2600,
          q: 0.6,
          tone: [1900, 1250, 4200, 0.16],
          toneShape: "saw",
          low: 0.7,
          pan: 1,
        }),
        A(1.8, { at: 0.52, lo: 80, hi: 300, q: 0.7, low: 1.2, pan: 1 }, 0.7),
      ],
      { verb: [1.2, 0.12, 4000, 1.2] },
    ],
    [
      "whoosh-land",
      "Whoosh and land",
      "hit arrive logo",
      1.1,
      () => [
        A(0.5, { at: 0.92, lo: 300, hi: 3800, q: 0.8, rise: 2.8, fall: 1, pan: 0.3 }, 0.7),
        L(0.46, 0.6, 1, sndThump({ f0: 130, f1: 46, drop: 0.03, d: 0.16, click: 0.4, drive: 1.6 })),
      ],
      { verb: [0.9, 0.12, 4000, 1], loud: -15 },
    ],
    [
      "whoosh-fire",
      "Fire whoosh",
      "flame burst",
      1.1,
      () => [
        A(1.1, {
          at: 0.3,
          lo: 150,
          hi: 1100,
          q: 0.5,
          low: 1,
          flut: [23, 14],
          deep: 0.35,
          fall: 1.5,
        }),
        L(
          0.15,
          0.95,
          0.5,
          sndBits({ rate: 130, f: [900, 4200], d: 0.0018, env: (u) => Math.pow(1 - u, 1.4) }),
        ),
      ],
    ],
    [
      "whoosh-spin",
      "Spinning pass",
      "helicopter rotor",
      1.2,
      () => [A(1.2, { at: 0.55, lo: 320, hi: 1900, q: 0.9, flut: [7, 22], deep: 0.95, low: 0.5 })],
    ],
    [
      "whoosh-magic",
      "Magic pass",
      "shimmer sparkle fairy",
      1.4,
      (r) => [
        A(0.9, { at: 0.5, lo: 1600, hi: 6200, q: 0.8, low: 0, air: 0.3 }, 0.4),
        ...Array.from({ length: 16 }, (_, i) =>
          L(
            0.12 + i * 0.045 + r() * 0.03,
            0.7,
            0.12,
            sndStruck([
              [sndMidi(84 + [0, 2, 4, 7, 9][i % 5] + 12 * Math.floor(i / 5) * 0.5), 1, 0.16],
            ]),
            r() * 1.4 - 0.7,
          ),
        ),
      ],
      { verb: [1.6, 0.25, 8000, 1], loud: -22 },
    ],
    [
      "whoosh-scifi",
      "Space pass",
      "laser future synth",
      0.9,
      () => [
        A(0.9, {
          at: 0.5,
          lo: 400,
          hi: 2800,
          q: 3.4,
          tone: [620, 90, 2400, 0.7],
          toneShape: "sq",
          low: 0.1,
        }),
      ],
      { verb: [1.1, 0.16, 6000, 1.1] },
    ],
  ]);
  sndGroup("Hits", -13, [
    [
      "hit-subdrop",
      "Sub drop",
      "bass low fall",
      1.9,
      () => [
        L(0, 1.9, 1, ({}) => {
          let p = 0;
          return (t) => {
            p += (88 * Math.exp(-t / 0.55) + 28) / SND_SR;
            const s = Math.sin(SND_TAU * p);
            return (
              Math.tanh(s * 1.7) * Math.min(1, t / 0.006) * Math.exp(-Math.max(0, t - 0.5) / 0.45)
            );
          };
        }),
      ],
      { loud: -17 },
    ],
    [
      "hit-boom",
      "Deep boom",
      "explosion low big",
      2.4,
      () => [
        L(
          0,
          2.2,
          1,
          sndThump({ f0: 105, f1: 34, drop: 0.07, d: 0.5, drive: 2, click: 0.5, cf: 1800 }),
        ),
        L(0, 1.8, 0.5, sndPuff({ t: "lp", f: 900, f2: 120, d: 0.35 })),
      ],
      { verb: [2, 0.2, 2500, 1.4] },
    ],
    [
      "hit-far",
      "Boom far away",
      "distant cannon thunder",
      2.6,
      () => [
        L(0, 2, 0.8, sndPuff({ t: "lp", f: 320, f2: 90, a: 0.02, d: 0.5 })),
        L(0, 1.6, 0.8, sndThump({ f0: 70, f1: 36, drop: 0.1, d: 0.45, a: 0.02 })),
      ],
      { verb: [3, 0.55, 900, 1.8], loud: -18 },
    ],
    [
      "hit-slam",
      "Slam",
      "door heavy shut",
      1,
      () => [
        L(0, 0.5, 1, sndThump({ f0: 150, f1: 62, drop: 0.02, d: 0.09, click: 0.7, cf: 3200 })),
        L(
          0,
          0.5,
          0.8,
          sndStruck(
            [
              [171, 1, 0.07],
              [283, 0.7, 0.05],
              [412, 0.5, 0.04],
              [655, 0.35, 0.03],
            ],
            { n: 0.6, nf: 1800 },
          ),
        ),
        L(0.018, 0.2, 0.4, sndPuff({ f: 2300, d: 0.02 })),
      ],
      { verb: [0.9, 0.22, 3500, 1] },
    ],
    [
      "hit-punch",
      "Punch",
      "fight body smack",
      0.42,
      () => [
        L(0, 0.35, 1, sndThump({ f0: 210, f1: 72, drop: 0.016, d: 0.06, drive: 2 })),
        L(0, 0.2, 0.9, sndPuff({ f: 1300, q: 0.6, d: 0.022 })),
        L(0.004, 0.12, 0.5, sndPuff({ f: 3600, q: 0.7, d: 0.008 })),
      ],
      { press: 1 },
    ],
    [
      "hit-punch-big",
      "Heavy punch",
      "fight film knock",
      0.75,
      () => [
        L(0, 0.6, 1, sndThump({ f0: 170, f1: 48, drop: 0.03, d: 0.13, drive: 2.6 })),
        L(0, 0.3, 0.9, sndPuff({ f: 850, q: 0.5, d: 0.045 })),
        L(
          0.006,
          0.3,
          0.5,
          sndBits({ rate: 900, f: [1200, 3800], d: 0.002, env: (u) => Math.pow(1 - u, 4) }),
        ),
      ],
      { verb: [0.5, 0.12, 3000, 0.8], press: 1 },
    ],
    [
      "hit-stomp",
      "Stomp",
      "foot boot floor",
      0.6,
      () => [
        L(0, 0.4, 1, sndThump({ f0: 100, f1: 56, drop: 0.02, d: 0.08 })),
        L(0, 0.3, 0.6, sndPuff({ t: "lp", f: 1500, d: 0.03 })),
        L(0.03, 0.2, 0.2, sndPuff({ f: 2600, d: 0.02 })),
      ],
      { verb: [0.6, 0.18, 3000, 0.9] },
    ],
    [
      "hit-metal",
      "Metal clang",
      "pipe steel bang",
      1.6,
      () => [
        L(
          0,
          1.6,
          1,
          sndStruck(
            [
              [412, 0.8, 0.5],
              [687, 1, 0.42],
              [1093, 0.8, 0.36],
              [1571, 0.7, 0.28],
              [2214, 0.6, 0.2],
              [3120, 0.5, 0.14],
              [4405, 0.35, 0.09],
            ],
            { n: 0.8, nf: 3500 },
          ),
        ),
      ],
      { verb: [1.1, 0.14, 7000, 1] },
    ],
    [
      "hit-sheet",
      "Sheet metal",
      "thunder plate rattle",
      1.5,
      () => [
        L(
          0,
          1.5,
          1,
          sndStruck(
            [
              [93, 1, 0.5],
              [167, 0.9, 0.5],
              [254, 0.9, 0.45],
              [371, 0.8, 0.4],
              [528, 0.7, 0.34],
              [803, 0.5, 0.25],
              [1240, 0.4, 0.2],
            ],
            { n: 0.5, bend: 0.3 },
          ),
        ),
        L(
          0.01,
          1,
          0.3,
          sndTeeth({ rate: (u) => 46 - 14 * u, f: 1900, d: 0.006, env: (u) => Math.pow(1 - u, 2) }),
        ),
      ],
      { verb: [1, 0.12, 5000, 1] },
    ],
    [
      "hit-glass",
      "Glass break",
      "smash shatter window",
      1.5,
      (r) => [
        L(0, 0.15, 1, sndPuff({ t: "hp", f: 2200, d: 0.02 })),
        L(
          0,
          0.5,
          0.5,
          sndStruck([
            [2310, 1, 0.1],
            [3680, 0.8, 0.08],
            [5240, 0.7, 0.06],
          ]),
        ),
        ...Array.from({ length: 34 }, () => {
          const t = Math.pow(r(), 1.8) * 1.05,
            f = 2600 + r() * 7000;
          return L(
            0.01 + t,
            0.3,
            0.3 * (1 - t * 0.7) * (0.3 + r()),
            sndStruck([
              [f, 1, 0.02 + r() * 0.05],
              [f * 1.47, 0.6, 0.03],
              [f * 2.1, 0.3, 0.015],
            ]),
            r() * 1.6 - 0.8,
          );
        }),
        L(
          0,
          1.2,
          0.35,
          sndBits({ rate: (u) => 420 * Math.pow(1 - u, 2), f: [4000, 11000], d: 0.0015, q: 3 }),
        ),
      ],
      { verb: [0.7, 0.1, 9000, 0.8], loud: -16 },
    ],
    [
      "hit-glass-tap",
      "Glass tap",
      "clink touch",
      0.5,
      () => [
        L(
          0,
          0.5,
          1,
          sndStruck(
            [
              [1680, 0.9, 0.09],
              [3570, 1, 0.07],
              [5930, 0.6, 0.05],
              [8410, 0.3, 0.03],
            ],
            { n: 0.15, nf: 6000, nd: 0.002 },
          ),
        ),
      ],
      { loud: -22, peak: -4 },
    ],
    [
      "hit-wood",
      "Wood knock",
      "block table",
      0.35,
      () => [
        L(
          0,
          0.35,
          1,
          sndStruck(
            [
              [238, 1, 0.045],
              [517, 0.8, 0.03],
              [871, 0.6, 0.022],
              [1490, 0.35, 0.014],
            ],
            { n: 0.5, nf: 2200, nd: 0.003 },
          ),
        ),
      ],
      { verb: [0.4, 0.1, 3500, 0.7], loud: -17 },
    ],
    [
      "hit-crack",
      "Wood crack",
      "snap break branch",
      0.6,
      () => [
        L(0, 0.1, 1, sndPuff({ f: 2600, q: 0.6, d: 0.006 })),
        L(
          0.018,
          0.3,
          0.9,
          sndStruck(
            [
              [690, 1, 0.02],
              [1320, 0.8, 0.015],
              [2480, 0.6, 0.01],
            ],
            { n: 1, nf: 3200 },
          ),
        ),
        L(
          0.02,
          0.5,
          0.5,
          sndBits({ rate: (u) => 240 * Math.pow(1 - u, 2), f: [900, 4200], d: 0.003, q: 2 }),
        ),
      ],
      { loud: -17, verb: [0.5, 0.08, 4000, 0.8] },
    ],
    [
      "hit-braam",
      "Braam",
      "trailer brass epic inception",
      3,
      () => [
        L(
          0,
          2.9,
          1,
          sndBrass({
            f: [55, 82.4, 110, 164.8],
            open: 2400,
            ot: 0.7,
            hold: 1.1,
            d: 0.55,
            drive: 3,
          }),
        ),
        L(0, 1.5, 0.7, sndThump({ f0: 90, f1: 41, drop: 0.05, d: 0.5 })),
      ],
      { verb: [2.6, 0.24, 3500, 1.6], loud: -12 },
    ],
    [
      "hit-braam-dark",
      "Dark braam",
      "low trailer growl",
      3.4,
      () => [
        L(
          0,
          3.3,
          1,
          sndBrass({
            f: [36.7, 55, 73.4, 77.8],
            open: 900,
            ot: 1,
            hold: 1.3,
            d: 0.7,
            a: 0.12,
            growl: 0.45,
            drive: 4,
            dip: 0.05,
          }),
        ),
      ],
      { verb: [3, 0.28, 2200, 1.7], loud: -13 },
    ],
    [
      "hit-film",
      "Trailer hit",
      "cinematic impact epic",
      2.8,
      () => [
        L(
          0,
          2,
          1,
          sndThump({ f0: 140, f1: 37, drop: 0.05, d: 0.5, drive: 2.4, click: 0.8, cf: 2800 }),
        ),
        L(0, 1.6, 0.5, sndBrass({ f: [55, 110, 165], open: 1500, hold: 0.25, d: 0.4 })),
        L(0, 2.4, 0.16, sndPlayed(sndDrum("crash"))),
      ],
      { verb: [2.4, 0.3, 4200, 1.5], press: 1 },
    ],
    [
      "hit-thunder",
      "Thunder crack",
      "storm lightning",
      3.6,
      (r) => [
        L(
          0,
          0.5,
          1,
          sndBits({
            rate: 1500,
            f: [600, 5000],
            d: 0.004,
            q: 0.7,
            env: (u) => Math.pow(1 - u, 2.4),
          }),
        ),
        L(0.05, 3.4, 1.2, ({ n, r: q }) => {
          const f = new SndF(),
            d = sndDrift(q, 7);
          return (t) =>
            f.lp(n(), 900 * Math.exp(-t / 0.6) + 90, 0.8) * (0.25 + d(t)) * Math.exp(-t / 1) * 2;
        }),
      ],
      { verb: [2.8, 0.25, 2200, 1.8], loud: -15 },
    ],
    [
      "hit-thud",
      "Body thud",
      "fall drop floor",
      0.7,
      () => [
        L(0, 0.5, 1, sndThump({ f0: 84, f1: 47, drop: 0.03, d: 0.1, a: 0.003 })),
        L(0, 0.3, 0.5, sndPuff({ t: "lp", f: 620, a: 0.003, d: 0.045 })),
        L(0.07, 0.4, 0.35, sndThump({ f0: 70, f1: 50, drop: 0.03, d: 0.07 })),
      ],
      { verb: [0.5, 0.15, 1800, 0.9], loud: -17 },
    ],
    [
      "hit-stone",
      "Stone drop",
      "rock brick",
      0.8,
      () => [
        L(
          0,
          0.3,
          1,
          sndStruck(
            [
              [310, 1, 0.022],
              [740, 0.9, 0.018],
              [1560, 0.7, 0.012],
              [2900, 0.5, 0.007],
            ],
            { n: 1.1, nf: 1900, nd: 0.008 },
          ),
        ),
        L(
          0.14,
          0.2,
          0.45,
          sndStruck(
            [
              [350, 1, 0.018],
              [830, 0.8, 0.012],
            ],
            { n: 0.8, nf: 2100 },
          ),
        ),
        L(
          0.24,
          0.3,
          0.25,
          sndBits({ rate: 120, f: [800, 3000], d: 0.003, q: 2, env: (u) => 1 - u }),
        ),
      ],
      { verb: [0.7, 0.14, 4000, 1], loud: -17 },
    ],
    [
      "hit-sparks",
      "Electric hit",
      "shock spark zap",
      0.9,
      () => [
        L(
          0,
          0.8,
          1,
          sndTeeth({
            rate: (u) => 120 - 40 * u,
            f: 3800,
            f2: 1500,
            d: 0.002,
            q: 0.9,
            env: (u) => Math.pow(1 - u, 2),
          }),
        ),
        L(0, 0.4, 0.8, sndThump({ f0: 180, f1: 50, drop: 0.02, d: 0.1, drive: 2 })),
        L(0.05, 0.8, 0.5, sndBits({ rate: (u) => 90 * (1 - u), f: [3000, 9000], d: 0.0015 })),
      ],
      { loud: -15 },
    ],
    [
      "hit-stack",
      "Stadium hit",
      "crowd floor stomp clap",
      1.1,
      () => [
        sndD("stompy", 0, 1),
        sndD("stompy", 0.012, 0.6, -0.5),
        sndD("stompy", 0.02, 0.5, 0.6),
        sndD("clapWide", 0.006, 0.4),
        L(0, 0.6, 0.6, sndThump({ f0: 90, f1: 50, drop: 0.03, d: 0.12 })),
      ],
      { verb: [1.5, 0.35, 3800, 1.5] },
    ],
    [
      "hit-short",
      "Tight impact",
      "title card cut",
      0.5,
      () => [
        L(
          0,
          0.45,
          1,
          sndThump({ f0: 260, f1: 52, drop: 0.018, d: 0.11, drive: 3, click: 0.9, cf: 7000 }),
        ),
        L(0, 0.15, 0.35, sndPuff({ t: "hp", f: 4200, d: 0.02 })),
      ],
      { press: 1 },
    ],
  ]);
  sndGroup("Risers and falls", -17, [
    [
      "rise-noise",
      "Noise riser",
      "build up tension",
      3,
      () => [
        L(0, 3, 1, sndPuff({ f: 250, f2: 9000, q: 1.3, env: (u) => Math.pow(u, 2.2) })),
        L(0, 3, 0.25, sndPuff({ t: "hp", f: 6000, env: (u) => Math.pow(u, 4) })),
      ],
      { out: 0.02 },
    ],
    [
      "rise-synth",
      "Synth riser",
      "edm build saw",
      4,
      () => [
        L(
          0,
          4,
          0.6,
          sndNote({
            s: "saw",
            f: 110,
            f2: 880,
            two: 1.007,
            lp: 5000,
            env: (u) => Math.pow(u, 1.6),
          }),
        ),
        L(0, 4, 0.6, sndPuff({ f: 600, f2: 8000, q: 0.9, env: (u) => Math.pow(u, 3) })),
      ],
      { out: 0.02, verb: [1.4, 0.12, 7000, 1] },
    ],
    [
      "rise-endless",
      "Endless riser",
      "shepard illusion never ends",
      5,
      () => [
        L(0, 5, 1, ({}) => {
          const P = new Float64Array(8);
          return (t) => {
            let s = 0;
            for (let i = 0; i < 8; i++) {
              const x = (i + t * 0.28) % 8,
                w = Math.sin((Math.PI * x) / 8) ** 2;
              P[i] += (55 * Math.pow(2, x)) / SND_SR;
              s += Math.sin(SND_TAU * P[i]) * w;
            }
            return s * (0.35 + 0.65 * (t / 5));
          };
        }),
      ],
      { out: 0.03, loud: -19 },
    ],
    [
      "rise-roll",
      "Drum roll riser",
      "snare build",
      2.6,
      () => {
        const o = [];
        let t = 0,
          i = 0;
        while (t < 2.5) {
          o.push(
            sndD(
              "snareTight",
              t,
              0.15 + 0.85 * Math.pow(t / 2.5, 1.6),
              i % 2 ? 0.15 : -0.15,
              i % 2,
            ),
          );
          t += 0.16 * Math.pow(0.28, t / 2.5);
          i++;
        }
        return o;
      },
      { verb: [0.8, 0.12, 6000, 1] },
    ],
    [
      "rise-reverse",
      "Reversed chord",
      "piano swell suck",
      2.4,
      () => {
        const d = 2.4,
          x = sndLay(
            "rrv",
            d,
            [220, 277.2, 329.6, 440, 659.3].map((f, i) =>
              L(
                0,
                d,
                0.3,
                sndStruck([
                  [f, 1, 0.7],
                  [f * 2, 0.5, 0.45],
                  [f * 3, 0.25, 0.3],
                  [f * 4, 0.12, 0.2],
                ]),
                (i - 2) * 0.3,
              ),
            ),
          );
        return [
          L(
            0,
            d,
            1,
            sndPlayed(
              sndRoom(x, { t60: 2, damp: 6000 }).map((w, c) =>
                w.map((v, i) => v + x[c][i]).reverse(),
              ),
            ),
          ),
        ];
      },
      { out: 0.01 },
    ],
    [
      "rise-siren",
      "Siren riser",
      "alarm rave",
      3,
      () => [
        L(0, 3, 1, ({}) => {
          const a = sndOsc("sq"),
            f = new SndF();
          return (t) => {
            const u = t / 3,
              hz = sndGlide(300, 1400, u) * (1 + 0.16 * Math.sin(SND_TAU * (2 + 9 * u * u) * t));
            return f.lp(a(hz), 1200 + 5000 * u, 1.2) * Math.pow(u, 1.2);
          };
        }),
      ],
      { out: 0.02, verb: [1.2, 0.16, 6000, 1.1], loud: -18 },
    ],
    [
      "rise-sub",
      "Sub rise",
      "low rumble grow",
      3,
      () => [
        L(0, 3, 1, sndNote({ f: 28, f2: 92, env: (u) => Math.pow(u, 1.5) })),
        L(0, 3, 0.3, sndPuff({ t: "lp", f: 90, f2: 380, env: (u) => Math.pow(u, 2) })),
      ],
      { sat: 1.6, out: 0.03, loud: -19 },
    ],
    [
      "rise-strings",
      "Nervous strings",
      "horror tension violin",
      4,
      () =>
        [0, 1, 6, 7, 13].map((m, i) =>
          L(
            0,
            4,
            0.35,
            sndNote({
              s: "saw",
              f: sndMidi(62 + m),
              f2: sndMidi(66 + m),
              lp: 3800,
              vib: 0.006,
              vr: 5 + i * 0.6,
              trem: 0.75,
              tr: 11 + i * 0.7,
              env: (u) => Math.pow(u, 1.7),
            }),
            (i - 2) * 0.4,
          ),
        ),
      { out: 0.02, verb: [1.6, 0.2, 5000, 1.2], loud: -18 },
    ],
    [
      "rise-short",
      "Quick lift",
      "short up transition",
      0.9,
      () => [
        L(0, 0.9, 1, sndPuff({ f: 500, f2: 7000, q: 1, env: (u) => Math.pow(u, 2.5) })),
        L(0, 0.9, 0.3, sndNote({ s: "tri", f: 220, f2: 1320, env: (u) => u * u })),
      ],
      { out: 0.01 },
    ],
    [
      "rise-air",
      "Breath in",
      "soft inhale air",
      1.4,
      () => [
        L(
          0,
          1.4,
          1,
          sndPuff({
            f: 900,
            f2: 3800,
            q: 0.6,
            env: (u) => Math.sin((Math.PI * Math.pow(u, 1.8)) / 1.08) ** 1.4,
          }),
        ),
      ],
      { loud: -24 },
    ],
    [
      "fall-noise",
      "Noise fall",
      "down sweep release",
      2.4,
      () => [
        L(0, 2.4, 1, sndPuff({ f: 9000, f2: 200, q: 1, env: (u) => Math.pow(1 - u, 1.8) })),
        L(0, 0.8, 0.5, sndThump({ f0: 110, f1: 44, drop: 0.04, d: 0.18 })),
      ],
      { verb: [1.6, 0.14, 5000, 1.2] },
    ],
    [
      "fall-pitch",
      "Cartoon fall",
      "slide whistle drop",
      1.3,
      () => [
        L(
          0,
          1.3,
          1,
          sndNote({
            s: "sin",
            f: 1900,
            f2: 190,
            pow: 1.3,
            vib: 0.012,
            vr: 9,
            env: (u) => Math.min(1, u * 30) * Math.pow(1 - u, 0.35),
          }),
        ),
        L(0, 1.3, 0.1, sndPuff({ f: 3200, q: 2, env: (u) => (1 - u) * 0.6 })),
      ],
      { loud: -19 },
    ],
    [
      "fall-sub",
      "Long sub fall",
      "808 dive low",
      2.6,
      () => [
        L(
          0,
          2.6,
          1,
          sndNote({
            f: 160,
            f2: 24,
            pow: 0.6,
            env: (u) => Math.min(1, u * 60) * Math.pow(1 - u, 1.1),
          }),
        ),
      ],
      { sat: 1.7, loud: -17 },
    ],
    [
      "fall-power",
      "Power down",
      "machine off stop",
      1.9,
      () => [
        L(
          0,
          1.9,
          1,
          sndNote({
            s: "saw",
            f: 420,
            f2: 32,
            two: 1.5,
            lp: 1800,
            pow: 0.7,
            env: (u) => Math.min(1, u * 40) * Math.pow(1 - u, 0.8),
          }),
        ),
        L(0, 1.9, 0.2, sndPuff({ f: 2400, f2: 160, q: 2, env: (u) => 1 - u })),
      ],
      { verb: [0.9, 0.1, 3500, 1], loud: -18 },
    ],
    [
      "rise-power",
      "Power up",
      "machine on start",
      1.7,
      () => [
        L(
          0,
          1.7,
          1,
          sndNote({
            s: "saw",
            f: 44,
            f2: 520,
            two: 1.498,
            lp: 2600,
            pow: 1.5,
            env: (u) => Math.min(1, u * 8) * (u < 0.9 ? 1 : (1 - u) * 10),
          }),
        ),
        L(
          1.45,
          0.25,
          0.4,
          sndStruck([
            [1040, 1, 0.07],
            [1560, 0.6, 0.05],
          ]),
        ),
      ],
      { verb: [0.9, 0.12, 5000, 1], loud: -18 },
    ],
  ]);
  sndGroup("Clicks and taps", -27, [
    [
      "click-mouse",
      "Mouse click",
      "computer button ui",
      0.12,
      () => [
        L(
          0,
          0.03,
          1,
          sndStruck(
            [
              [2900, 1, 0.0022],
              [4700, 0.7, 0.0016],
              [1350, 0.4, 0.003],
            ],
            { n: 0.8, nf: 4200, nd: 0.0012 },
          ),
        ),
        L(
          0.062,
          0.03,
          0.6,
          sndStruck(
            [
              [3400, 1, 0.002],
              [5400, 0.6, 0.0014],
            ],
            { n: 0.7, nf: 5000, nd: 0.001 },
          ),
        ),
      ],
    ],
    [
      "click-mouse-2",
      "Double click",
      "computer open",
      0.28,
      () =>
        [0, 0.13].flatMap((t) => [
          L(
            t,
            0.03,
            1,
            sndStruck(
              [
                [2900, 1, 0.0022],
                [4700, 0.7, 0.0016],
              ],
              { n: 0.8, nf: 4200, nd: 0.0012 },
            ),
          ),
          L(t + 0.05, 0.03, 0.55, sndStruck([[3400, 1, 0.002]], { n: 0.7, nf: 5000, nd: 0.001 })),
        ]),
    ],
    [
      "click-soft",
      "Soft tap",
      "ui gentle touch",
      0.1,
      () => [
        L(
          0,
          0.1,
          1,
          sndStruck(
            [
              [620, 1, 0.011],
              [1180, 0.35, 0.006],
            ],
            { soft: 0.0012 },
          ),
        ),
      ],
      { loud: -28 },
    ],
    [
      "click-switch-on",
      "Switch on",
      "light wall",
      0.16,
      () => [
        L(0, 0.05, 0.5, sndStruck([[1700, 1, 0.004]], { n: 0.8, nf: 3000, nd: 0.002 })),
        L(
          0.028,
          0.12,
          1,
          sndStruck(
            [
              [820, 1, 0.008],
              [2150, 0.8, 0.005],
              [3900, 0.5, 0.003],
            ],
            { n: 1, nf: 3600, nd: 0.0025 },
          ),
        ),
      ],
    ],
    [
      "click-switch-off",
      "Switch off",
      "light wall",
      0.16,
      () => [
        L(0, 0.05, 0.45, sndStruck([[1300, 1, 0.005]], { n: 0.7, nf: 2400, nd: 0.002 })),
        L(
          0.024,
          0.12,
          1,
          sndStruck(
            [
              [540, 1, 0.01],
              [1480, 0.8, 0.006],
              [2800, 0.4, 0.003],
            ],
            { n: 0.9, nf: 2500, nd: 0.003 },
          ),
        ),
      ],
    ],
    [
      "click-toggle",
      "Toggle",
      "app switch ui",
      0.14,
      () => [
        L(0, 0.06, 0.8, sndNote({ f: 880, d: 0.008, a: 0.001 })),
        L(0.045, 0.09, 1, sndNote({ f: 1320, d: 0.014, a: 0.001 })),
      ],
    ],
    [
      "click-latch",
      "Latch",
      "lock case metal",
      0.3,
      () => [
        L(
          0,
          0.05,
          0.6,
          sndStruck(
            [
              [1250, 1, 0.006],
              [2600, 0.8, 0.005],
            ],
            { n: 0.8 },
          ),
        ),
        L(
          0.07,
          0.22,
          1,
          sndStruck(
            [
              [680, 1, 0.014],
              [1730, 0.9, 0.018],
              [3310, 0.6, 0.014],
              [5120, 0.4, 0.01],
            ],
            { n: 1, nf: 2800, nd: 0.004 },
          ),
        ),
      ],
      { loud: -24 },
    ],
    [
      "click-snap",
      "Finger snap",
      "hand",
      0.3,
      () => [sndD("snap", 0, 1)],
      { verb: [0.45, 0.12, 6000, 0.7], loud: -23 },
    ],
    [
      "click-tick",
      "Tick",
      "clock ui small",
      0.06,
      () => [
        L(
          0,
          0.06,
          1,
          sndStruck(
            [
              [3800, 1, 0.003],
              [6100, 0.5, 0.002],
            ],
            { n: 0.3, nf: 7000, nd: 0.001 },
          ),
        ),
      ],
      { loud: -32 },
    ],
    [
      "click-clock",
      "Clock, tick and tock",
      "time wait",
      1,
      () => [
        L(
          0,
          0.1,
          1,
          sndStruck(
            [
              [2350, 1, 0.006],
              [3900, 0.7, 0.004],
              [840, 0.3, 0.012],
            ],
            { n: 0.6, nf: 4200, nd: 0.0015 },
          ),
        ),
        L(
          0.5,
          0.1,
          0.85,
          sndStruck(
            [
              [1780, 1, 0.007],
              [3050, 0.6, 0.005],
              [690, 0.35, 0.014],
            ],
            { n: 0.5, nf: 3200, nd: 0.0015 },
          ),
        ),
      ],
      { verb: [0.3, 0.08, 4000, 0.6] },
    ],
    [
      "click-key",
      "Key press",
      "keyboard type",
      0.16,
      () => [
        L(
          0,
          0.05,
          0.9,
          sndStruck(
            [
              [1850, 1, 0.004],
              [3300, 0.6, 0.003],
              [420, 0.7, 0.01],
            ],
            { n: 1, nf: 3000, nd: 0.003 },
          ),
        ),
        L(
          0.082,
          0.05,
          0.5,
          sndStruck(
            [
              [2400, 1, 0.003],
              [560, 0.5, 0.008],
            ],
            { n: 0.8, nf: 3800, nd: 0.002 },
          ),
        ),
      ],
    ],
    [
      "click-typing",
      "Fast typing",
      "keyboard write office",
      2.4,
      (r) => {
        const o = [];
        let t = 0.02;
        while (t < 2.25) {
          const k = 0.9 + r() * 0.25,
            big = r() < 0.14,
            g = 0.55 + r() * 0.45,
            e = r() * 0.8 - 0.4;
          o.push(
            L(
              t,
              0.06,
              g,
              sndStruck(
                [
                  [1850 * k, 1, 0.004],
                  [3300 * k, 0.6, 0.003],
                  [(big ? 240 : 430) * k, big ? 1.1 : 0.6, 0.012],
                ],
                { n: 1, nf: 3000 * k, nd: 0.003 },
              ),
              e,
            ),
            L(
              t + 0.06 + r() * 0.02,
              0.05,
              g * 0.4,
              sndStruck([[2500 * k, 1, 0.003]], { n: 0.8, nf: 3800, nd: 0.002 }),
              e,
            ),
          );
          t += 0.075 + r() * 0.1 + (r() < 0.12 ? 0.2 : 0);
        }
        return o;
      },
      { verb: [0.3, 0.05, 4000, 0.6] },
    ],
    [
      "click-shutter",
      "Camera shutter",
      "photo picture",
      0.32,
      () => [
        L(
          0,
          0.06,
          1,
          sndStruck(
            [
              [1100, 1, 0.006],
              [2700, 0.9, 0.005],
              [4300, 0.6, 0.004],
            ],
            { n: 1.3, nf: 3200, nd: 0.005 },
          ),
        ),
        L(
          0.03,
          0.09,
          0.25,
          sndPuff({ f: 2600, f2: 4800, q: 2, env: (u) => Math.sin(Math.PI * u) }),
        ),
        L(
          0.115,
          0.18,
          0.9,
          sndStruck(
            [
              [760, 1, 0.01],
              [2100, 0.9, 0.007],
              [5100, 0.5, 0.004],
            ],
            { n: 1.2, nf: 2600, nd: 0.006 },
          ),
        ),
      ],
      { loud: -22 },
    ],
    [
      "click-burst",
      "Shutter burst",
      "photo press paparazzi",
      1,
      () =>
        Array.from({ length: 7 }, (_, i) => [
          L(
            i * 0.13,
            0.05,
            1,
            sndStruck(
              [
                [1100, 1, 0.005],
                [2700, 0.9, 0.004],
              ],
              { n: 1.3, nf: 3200, nd: 0.004 },
            ),
          ),
          L(
            i * 0.13 + 0.052,
            0.07,
            0.8,
            sndStruck(
              [
                [820, 1, 0.008],
                [2200, 0.9, 0.006],
              ],
              { n: 1.1, nf: 2600, nd: 0.005 },
            ),
          ),
        ]).flat(),
      { loud: -21 },
    ],
    [
      "click-pen",
      "Pen click",
      "office button",
      0.3,
      () => [
        L(
          0,
          0.05,
          0.8,
          sndStruck(
            [
              [2600, 1, 0.005],
              [4100, 0.8, 0.004],
            ],
            { n: 0.7, nf: 5200, nd: 0.0015 },
          ),
        ),
        L(
          0.17,
          0.08,
          1,
          sndStruck(
            [
              [1900, 1, 0.006],
              [3500, 0.9, 0.006],
              [5900, 0.4, 0.003],
            ],
            { n: 0.7, nf: 4200, nd: 0.0015 },
          ),
        ),
      ],
    ],
    [
      "click-dial",
      "Dial turning",
      "ratchet knob safe",
      0.9,
      () => [
        L(
          0,
          0.9,
          1,
          sndTeeth({
            rate: (u) => 30 - 16 * u,
            f: 2900,
            d: 0.0016,
            q: 2.2,
            env: (u) => (u < 0.96 ? 0.8 : 1),
          }),
        ),
      ],
    ],
    [
      "click-screen",
      "Tap on a screen",
      "phone touch glass",
      0.12,
      () => [
        L(0, 0.1, 1, sndThump({ f0: 320, f1: 190, drop: 0.006, d: 0.012 })),
        L(0, 0.04, 0.35, sndStruck([[2300, 1, 0.003]], { n: 0.5, nf: 3500, nd: 0.0015 })),
      ],
    ],
    [
      "click-button",
      "Big button",
      "arcade press game",
      0.34,
      () => [
        L(
          0,
          0.14,
          1,
          sndStruck(
            [
              [310, 1, 0.014],
              [740, 0.8, 0.01],
              [1720, 0.5, 0.006],
            ],
            { n: 0.9, nf: 1900, nd: 0.004 },
          ),
        ),
        L(
          0.15,
          0.16,
          0.7,
          sndStruck(
            [
              [390, 1, 0.012],
              [910, 0.8, 0.008],
            ],
            { n: 0.8, nf: 2300, nd: 0.003 },
          ),
        ),
      ],
      { loud: -23 },
    ],
    [
      "click-stapler",
      "Stapler",
      "office paper",
      0.4,
      () => [
        L(0, 0.08, 0.6, sndTeeth({ rate: 110, f: 2200, d: 0.003, env: (u) => 1 - u * 0.5 })),
        L(
          0.085,
          0.3,
          1,
          sndStruck(
            [
              [530, 1, 0.014],
              [1420, 1, 0.012],
              [2950, 0.7, 0.009],
              [4700, 0.5, 0.006],
            ],
            { n: 1.3, nf: 2700, nd: 0.006 },
          ),
        ),
      ],
      { loud: -21 },
    ],
  ]);
  sndGroup("Pops and bubbles", -21, [
    [
      "pop",
      "Pop",
      "ui show appear",
      0.14,
      () => [L(0, 0.14, 1, sndNote({ f: 320, f2: 920, ft: 0.05, d: 0.024, a: 0.0015 }))],
    ],
    [
      "pop-soft",
      "Soft pop",
      "gentle small",
      0.18,
      () => [L(0, 0.18, 1, sndNote({ f: 480, f2: 300, ft: 0.06, d: 0.03, a: 0.005 }))],
      { loud: -24 },
    ],
    [
      "pop-cork",
      "Cork",
      "bottle wine champagne open",
      0.6,
      () => [
        L(0, 0.2, 0.25, sndTeeth({ rate: (u) => 60 + 80 * u, f: 1100, d: 0.003, env: (u) => u })),
        L(0.19, 0.3, 1, sndThump({ f0: 260, f1: 420, drop: 0.012, d: 0.032 })),
        L(0.19, 0.2, 0.7, sndPuff({ f: 1500, q: 0.7, d: 0.012 })),
        L(0.2, 0.4, 0.12, sndPuff({ t: "hp", f: 4200, d: 0.12 })),
      ],
      { verb: [0.6, 0.12, 5000, 0.8] },
    ],
    [
      "pop-bubble",
      "Bubble",
      "water fish blub",
      0.26,
      () => [L(0, 0.26, 1, sndNote({ f: 420, f2: 1150, ft: 0.16, pow: 1.5, d: 0.05, a: 0.004 }))],
    ],
    [
      "pop-bubbles",
      "Bubbles rising",
      "water fizz aquarium",
      1.7,
      () => [
        L(
          0,
          1.7,
          1,
          sndDrops({
            rate: (u) => 34 * (1 - u * 0.7),
            f: [380, 1700],
            d: 0.028,
            up: 7,
            env: (u) => Math.min(1, u * 8) * Math.pow(1 - u, 0.7),
          }),
        ),
      ],
    ],
    [
      "pop-lips",
      "Lip pop",
      "mouth cartoon",
      0.14,
      () => [
        L(
          0,
          0.14,
          1,
          sndStruck(
            [
              [560, 1, 0.014],
              [1240, 0.6, 0.008],
              [2450, 0.3, 0.005],
            ],
            { bend: -0.5, n: 0.3, nf: 1800, nd: 0.003 },
          ),
        ),
      ],
    ],
    [
      "pop-blop",
      "Blop",
      "cartoon low drop",
      0.32,
      () => [
        L(0, 0.32, 1, ({}) => {
          let p = 0;
          return (t) => {
            p += (170 + 420 * Math.pow(Math.min(1, t / 0.16), 2.2)) / SND_SR;
            return Math.sin(SND_TAU * p) * Math.min(1, t / 0.006) * Math.exp(-t / 0.075);
          };
        }),
      ],
    ],
    [
      "pop-balloon",
      "Balloon burst",
      "party bang",
      0.5,
      () => [
        L(0, 0.08, 1.2, sndPuff({ t: "hp", f: 700, d: 0.006 })),
        L(0, 0.3, 0.9, sndThump({ f0: 300, f1: 110, drop: 0.01, d: 0.03 })),
      ],
      { verb: [0.6, 0.2, 5000, 0.9], loud: -15, press: 1 },
    ],
    [
      "pop-plop",
      "Plop into water",
      "stone drop splash",
      0.7,
      () => [
        L(0, 0.4, 1, sndNote({ f: 210, f2: 560, ft: 0.13, pow: 1.8, d: 0.06, a: 0.003 })),
        L(0.01, 0.3, 0.3, sndPuff({ f: 2400, q: 0.6, d: 0.04 })),
        L(0.13, 0.5, 0.5, sndDrops({ rate: (u) => 30 * (1 - u), f: [500, 1900], d: 0.02 })),
      ],
    ],
    [
      "pop-three",
      "Three pops",
      "list points appear",
      0.52,
      () =>
        [0, 4, 7].map((m, i) =>
          L(
            i * 0.14,
            0.16,
            1,
            sndNote({
              f: 330 * Math.pow(2, m / 12),
              f2: 900 * Math.pow(2, m / 12),
              ft: 0.05,
              d: 0.026,
              a: 0.0015,
            }),
            (i - 1) * 0.35,
          ),
        ),
    ],
    [
      "pop-wrap",
      "Bubble wrap",
      "packing plastic",
      1,
      (r) =>
        [0.02, 0.2, 0.31, 0.55, 0.64, 0.83].flatMap((t) => {
          const k = 0.85 + r() * 0.35,
            e = r() - 0.5;
          return [
            L(
              t,
              0.06,
              1,
              sndStruck(
                [
                  [900 * k, 1, 0.006],
                  [2100 * k, 0.7, 0.004],
                ],
                { n: 1, nf: 2900 * k, nd: 0.003 },
              ),
              e,
            ),
            L(t + 0.01, 0.08, 0.15, sndPuff({ t: "hp", f: 4500, d: 0.02 }), e),
          ];
        }),
      { loud: -23 },
    ],
    [
      "pop-squeak",
      "Squeak",
      "rubber toy duck",
      0.4,
      () => [
        L(
          0,
          0.17,
          1,
          sndNote({ s: "tri", f: 820, f2: 1500, lp: 5000, pow: 0.5, vib: 0.02, vr: 38 }),
        ),
        L(0.2, 0.18, 0.8, sndNote({ s: "tri", f: 1350, f2: 760, lp: 4500, vib: 0.02, vr: 34 })),
      ],
      { loud: -22 },
    ],
  ]);
  sndGroup("Swipes and paper", -23, [
    [
      "swipe",
      "Swipe",
      "finger phone ui",
      0.26,
      () => [
        L(
          0,
          0.26,
          1,
          sndPuff({
            f: 1400,
            f2: 4200,
            q: 0.8,
            env: (u) => Math.sin(Math.PI * Math.pow(u, 0.7)) ** 2,
          }),
        ),
      ],
    ],
    [
      "swipe-away",
      "Swipe away",
      "dismiss delete ui",
      0.34,
      () => [
        L(
          0,
          0.34,
          1,
          sndPuff({
            f: 4200,
            f2: 900,
            q: 0.9,
            env: (u) => Math.pow(1 - u, 1.6) * Math.min(1, u * 14),
          }),
        ),
        L(0, 0.2, 0.25, sndNote({ f: 700, f2: 260, d: 0.05 })),
      ],
    ],
    [
      "paper-page",
      "Page turn",
      "book leaf",
      0.75,
      () => [
        L(
          0,
          0.72,
          1,
          sndPuff({
            f: 1700,
            f2: 4200,
            q: 0.5,
            env: (u) => Math.sin(Math.PI * Math.pow(u, 1.3)) ** 2.4,
          }),
        ),
        L(
          0.1,
          0.6,
          0.8,
          sndBits({ rate: (u) => 420 * Math.sin(Math.PI * u), f: [1500, 7000], d: 0.0016, q: 1 }),
        ),
        L(0.58, 0.15, 0.6, sndPuff({ f: 1300, q: 0.6, d: 0.02 })),
      ],
    ],
    [
      "paper-flick",
      "Fast pages",
      "flip book through",
      1.1,
      () => [
        L(
          0,
          1.1,
          1,
          sndTeeth({
            rate: (u) => 18 + 34 * Math.sin(Math.PI * u),
            f: 1900,
            f2: 2900,
            d: 0.009,
            q: 0.6,
            bed: 0.06,
            env: (u) => Math.min(1, u * 9) * Math.min(1, (1 - u) * 7),
          }),
        ),
      ],
    ],
    [
      "paper-tear",
      "Paper tear",
      "rip open",
      0.8,
      () => [
        L(
          0,
          0.8,
          1,
          sndTeeth({
            rate: (u) => 190 + 260 * u,
            f: 2300,
            f2: 4600,
            d: 0.0022,
            q: 0.55,
            bed: 0.16,
            env: (u) => Math.min(1, u * 12) * (0.55 + 0.45 * u) * Math.min(1, (1 - u) * 14),
          }),
        ),
      ],
    ],
    [
      "paper-crumple",
      "Crumpled paper",
      "ball throw away",
      1.3,
      () => [
        L(
          0,
          1.3,
          1,
          sndBits({
            rate: (u) => 130 + 260 * Math.sin(Math.PI * u),
            f: [900, 7500],
            d: 0.0026,
            q: 0.9,
            rare: 3,
            bed: 0.02,
            env: (u) => Math.min(1, u * 8) * Math.pow(1 - u, 0.5),
          }),
        ),
      ],
    ],
    [
      "cloth-swish",
      "Cloth swish",
      "fabric coat sleeve",
      0.5,
      () => [
        L(
          0,
          0.5,
          1,
          sndPuff({
            t: "lp",
            f: 900,
            f2: 2600,
            hp: 250,
            env: (u) => Math.sin(Math.PI * Math.pow(u, 0.8)) ** 2,
          }),
        ),
        L(
          0,
          0.5,
          0.2,
          sndBits({ rate: 500, f: [1800, 5200], d: 0.0012, env: (u) => Math.sin(Math.PI * u) }),
        ),
      ],
    ],
    [
      "cloth-flap",
      "Cloth flap",
      "shake blanket sheet",
      0.6,
      () => [
        L(0, 0.2, 0.5, sndPuff({ f: 700, f2: 1700, q: 0.6, env: (u) => u * u })),
        L(
          0.19,
          0.3,
          1,
          sndThump({ f0: 190, f1: 90, drop: 0.012, d: 0.03, click: 0.9, cf: 2200, cd: 0.018 }),
        ),
        L(0.2, 0.35, 0.35, sndPuff({ f: 2100, q: 0.5, d: 0.07 })),
      ],
    ],
    [
      "zip-open",
      "Zip open",
      "bag jacket case",
      0.7,
      () => [
        L(
          0,
          0.7,
          1,
          sndTeeth({
            rate: (u) => 90 + 190 * u,
            f: 3000,
            f2: 5600,
            d: 0.0017,
            q: 1.3,
            bed: 0.07,
            env: (u) => Math.min(1, u * 15) * (0.6 + 0.4 * u),
          }),
        ),
      ],
    ],
    [
      "zip-close",
      "Zip closed",
      "bag jacket case",
      0.75,
      () => [
        L(
          0,
          0.66,
          1,
          sndTeeth({
            rate: (u) => 260 - 150 * u,
            f: 5400,
            f2: 2700,
            d: 0.0018,
            q: 1.3,
            bed: 0.07,
            env: (u) => Math.min(1, u * 15),
          }),
        ),
        L(
          0.66,
          0.08,
          0.9,
          sndStruck(
            [
              [2200, 1, 0.007],
              [3900, 0.7, 0.005],
            ],
            { n: 0.7 },
          ),
        ),
      ],
    ],
    [
      "box-slide",
      "Cardboard slide",
      "parcel box drag",
      0.9,
      () => [
        L(0, 0.9, 1, sndPuff({ f: 620, f2: 980, q: 0.6, env: (u) => Math.sin(Math.PI * u) * 0.9 })),
        L(
          0,
          0.9,
          0.5,
          sndBits({ rate: 340, f: [500, 2200], d: 0.003, env: (u) => Math.sin(Math.PI * u) }),
        ),
      ],
    ],
    [
      "card-deal",
      "Card dealt",
      "playing card throw",
      0.24,
      () => [
        L(0, 0.15, 0.7, sndPuff({ f: 2600, f2: 4300, q: 0.9, env: (u) => u ** 1.5 })),
        L(0.14, 0.1, 1, sndPuff({ f: 1700, q: 0.7, d: 0.01 })),
      ],
    ],
    [
      "pencil",
      "Pencil writing",
      "draw sketch note",
      1.6,
      () =>
        [0, 0.34, 0.6, 1, 1.28].map((t, i) =>
          L(
            t,
            [0.28, 0.2, 0.34, 0.22, 0.28][i],
            0.8 + 0.1 * (i % 3),
            sndBits({
              rate: 2400,
              f: [2400, 5600],
              d: 0.0009,
              q: 1,
              rare: 1.2,
              env: (u) => Math.sin(Math.PI * Math.pow(u, 0.6)) * (0.7 + 0.3 * Math.sin(u * 22)),
            }),
          ),
        ),
    ],
    [
      "marker-line",
      "Marker line",
      "highlighter pen stroke",
      0.6,
      () => [
        L(
          0,
          0.6,
          1,
          sndPuff({
            f: 1900,
            f2: 2700,
            q: 1.8,
            env: (u) => Math.min(1, u * 10) * Math.min(1, (1 - u) * 8),
          }),
        ),
        L(0.05, 0.5, 0.12, sndNote({ s: "tri", f: 1500, f2: 1900, vib: 0.03, vr: 27 })),
      ],
    ],
  ]);
  /** A few struck notes one after another: [seconds, note, level]. */
  const sndTune = (list, parts, d = 0.9, o = {}) =>
    list.map(([t, m, g = 1], i) =>
      L(
        t,
        d,
        g,
        sndStruck(
          parts.map(([k, a, s]) => [sndMidi(m) * k, a, s]),
          o,
        ),
        (i - (list.length - 1) / 2) * 0.12,
      ),
    );
  const SND_BELL = [
      [1, 1, 0.5],
      [2.76, 0.45, 0.25],
      [5.4, 0.22, 0.12],
      [8.9, 0.08, 0.06],
    ],
    SND_SOFT = [
      [1, 1, 0.28],
      [2, 0.22, 0.15],
      [3, 0.08, 0.08],
    ],
    SND_WOOD = [
      [1, 1, 0.12],
      [3.93, 0.35, 0.04],
      [9.3, 0.12, 0.015],
    ];
  sndGroup("Pings and bells", -20, [
    [
      "ding",
      "Ding",
      "bell one note",
      1.2,
      () => sndTune([[0, 88]], SND_BELL, 1.2),
      { verb: [0.9, 0.1, 8000, 0.9] },
    ],
    [
      "ding-soft",
      "Soft ding",
      "gentle message",
      0.8,
      () => sndTune([[0, 81]], SND_SOFT, 0.8, { soft: 0.004 }),
    ],
    [
      "chime",
      "Three chimes",
      "start station announcement",
      1.9,
      () =>
        sndTune(
          [
            [0, 76],
            [0.22, 80],
            [0.44, 83],
          ],
          SND_BELL,
          1.4,
        ),
      { verb: [1.3, 0.14, 7000, 1] },
    ],
    [
      "success",
      "Success",
      "correct yes right done",
      0.9,
      () =>
        sndTune(
          [
            [0, 79],
            [0.11, 84],
          ],
          SND_SOFT,
          0.75,
          { soft: 0.002 },
        ),
      { verb: [0.6, 0.08, 8000, 0.8] },
    ],
    [
      "success-big",
      "Big success",
      "win fanfare complete",
      1.8,
      () => [
        ...sndTune(
          [
            [0, 72],
            [0.1, 76],
            [0.2, 79],
            [0.3, 84, 1.2],
            [0.3, 88, 0.7],
          ],
          SND_SOFT,
          1.3,
        ),
        L(0.3, 1.4, 0.35, sndNote({ s: "saw", f: 523.3, two: 1.5, lp: 3200, d: 0.4, a: 0.01 })),
      ],
      { verb: [1.2, 0.14, 8000, 1] },
    ],
    [
      "error",
      "Error",
      "wrong no buzz fail",
      0.5,
      () => [0, 0.19].map((t) => L(t, 0.15, 1, sndNote({ s: "sq", f: 156, two: 1.06, lp: 1600 }))),
      { loud: -21 },
    ],
    [
      "error-soft",
      "Soft error",
      "no denied ui",
      0.55,
      () =>
        sndTune(
          [
            [0, 68],
            [0.13, 63],
          ],
          [
            [1, 1, 0.14],
            [2, 0.3, 0.08],
            [3, 0.16, 0.05],
          ],
          0.4,
          { soft: 0.003 },
        ),
    ],
    [
      "notice",
      "Notice",
      "notification phone alert",
      0.7,
      () => [
        L(0, 0.55, 1, sndFm({ f: 1174.7, ratio: 2, idx: 1.2, id: 0.05, d: 0.12 })),
        L(0.09, 0.6, 1, sndFm({ f: 1760, ratio: 2, idx: 1, id: 0.05, d: 0.15 })),
      ],
    ],
    [
      "message",
      "Message arrives",
      "chat text inbox",
      0.45,
      () => [
        L(0, 0.16, 0.8, sndNote({ f: 620, f2: 940, ft: 0.07, d: 0.04 })),
        L(0.085, 0.34, 1, sndNote({ f: 930, f2: 1240, ft: 0.06, d: 0.07 })),
      ],
    ],
    [
      "message-sent",
      "Message sent",
      "chat send away",
      0.4,
      () => [
        L(
          0,
          0.3,
          0.7,
          sndPuff({ f: 900, f2: 4800, q: 1.1, env: (u) => Math.sin(Math.PI * u) ** 1.5 }),
        ),
        L(0.1, 0.26, 1, sndNote({ f: 720, f2: 1500, ft: 0.15, d: 0.06, a: 0.01 })),
      ],
    ],
    [
      "coin",
      "Coin",
      "money game collect",
      0.7,
      () => [
        L(0, 0.09, 0.8, sndNote({ s: "sq", f: 987.8, lp: 6000 })),
        L(0.08, 0.6, 0.8, sndNote({ s: "sq", f: 1318.5, lp: 6000, d: 0.16 })),
      ],
    ],
    [
      "coins",
      "Coins falling",
      "money change drop",
      1.6,
      (r) =>
        Array.from({ length: 17 }, () => {
          const t = Math.pow(r(), 1.3) * 1.15,
            k = 0.85 + r() * 0.4;
          return L(
            t,
            0.4,
            0.5 + r() * 0.5,
            sndStruck(
              [
                [4300 * k, 1, 0.06],
                [6900 * k, 0.8, 0.05],
                [9350 * k, 0.6, 0.035],
                [2350 * k, 0.3, 0.03],
              ],
              { n: 0.3, nf: 7000, nd: 0.001 },
            ),
            r() * 1.4 - 0.7,
          );
        }),
      { verb: [0.5, 0.08, 9000, 0.8] },
    ],
    [
      "cash",
      "Till opening",
      "cash register sale money shop",
      1.5,
      () => [
        L(
          0,
          0.05,
          0.9,
          sndStruck(
            [
              [1300, 1, 0.006],
              [2700, 0.7, 0.005],
            ],
            { n: 1 },
          ),
        ),
        L(
          0.075,
          0.08,
          0.9,
          sndStruck(
            [
              [900, 1, 0.01],
              [2100, 0.7, 0.006],
            ],
            { n: 1 },
          ),
        ),
        ...sndTune(
          [
            [0.16, 93],
            [0.21, 97, 0.5],
          ],
          SND_BELL,
          1.1,
        ),
        L(0.2, 0.3, 0.35, sndTeeth({ rate: 75, f: 1500, d: 0.005, env: (u) => 1 - u * 0.4 })),
        L(
          0.5,
          0.25,
          0.7,
          sndStruck(
            [
              [330, 1, 0.03],
              [780, 0.7, 0.02],
              [1900, 0.5, 0.012],
            ],
            { n: 0.8, nf: 1700 },
          ),
        ),
      ],
      { verb: [0.5, 0.08, 6000, 0.8] },
    ],
    [
      "bell-church",
      "Church bell",
      "tower toll big",
      4.5,
      () => [
        L(
          0,
          4.5,
          1,
          sndStruck(
            [
              [110, 0.7, 2.2],
              [220, 1, 1.7],
              [264, 0.9, 1.3],
              [330, 0.5, 1.1],
              [440, 0.9, 0.9],
              [586, 0.4, 0.6],
              [740, 0.35, 0.45],
              [1175, 0.25, 0.25],
            ],
            { n: 0.35, nf: 1800, wide: 0.0025 },
          ),
        ),
      ],
      { verb: [3, 0.16, 4000, 1.7] },
    ],
    [
      "bell-bike",
      "Bicycle bell",
      "ring street",
      1.1,
      () => [
        L(0, 0.5, 1, sndTeeth({ rate: 26, f: 3900, d: 0.004, q: 3 })),
        ...Array.from({ length: 12 }, (_, i) =>
          L(
            i * 0.04,
            0.6,
            0.5,
            sndStruck([
              [2640, 1, 0.14],
              [2694, 0.9, 0.14],
              [5320, 0.5, 0.08],
              [7900, 0.25, 0.04],
            ]),
          ),
        ),
      ],
    ],
    [
      "bell-desk",
      "Desk bell",
      "hotel counter service",
      1.6,
      () => [
        L(
          0,
          1.6,
          1,
          sndStruck(
            [
              [2093, 1, 0.55],
              [4210, 0.5, 0.3],
              [5940, 0.4, 0.2],
              [8800, 0.2, 0.09],
            ],
            { n: 0.5, nf: 3000, nd: 0.002 },
          ),
        ),
        L(0, 0.06, 0.4, sndStruck([[700, 1, 0.006]], { n: 0.6 })),
      ],
    ],
    [
      "bell-door",
      "Doorbell",
      "ding dong home",
      2,
      () =>
        sndTune(
          [
            [0, 76],
            [0.55, 72],
          ],
          [
            [1, 1, 0.55],
            [2, 0.3, 0.35],
            [3.01, 0.22, 0.2],
            [5.1, 0.1, 0.08],
          ],
          1.4,
        ),
      { verb: [0.7, 0.12, 5000, 0.9] },
    ],
    [
      "sparkle",
      "Sparkle",
      "shine clean magic star",
      1.3,
      (r) =>
        Array.from({ length: 22 }, (_, i) =>
          L(
            Math.pow(i / 22, 1.2) * 0.75,
            0.5,
            0.3 + 0.5 * r(),
            sndStruck([
              [
                sndMidi(96 + [0, 2, 4, 7, 9, 12, 14, 16][Math.floor(r() * 8)]),
                1,
                0.07 + r() * 0.06,
              ],
            ]),
            r() * 1.6 - 0.8,
          ),
        ),
      { verb: [1.3, 0.2, 10000, 1], loud: -24 },
    ],
    [
      "level-up",
      "Level up",
      "game progress better",
      1,
      () =>
        [60, 64, 67, 72, 76, 79, 84].map((m, i) =>
          L(
            i * 0.065,
            i === 6 ? 0.5 : 0.1,
            0.8,
            sndNote({
              s: "sq",
              w: 0.25,
              f: sndMidi(m + 12),
              lp: 7000,
              ...(i === 6 ? { d: 0.15 } : {}),
            }),
          ),
        ),
    ],
    [
      "timer",
      "Timer done",
      "alarm kitchen time up",
      1.3,
      () =>
        [0, 0.14, 0.28, 0.7, 0.84, 0.98].map((t) =>
          L(t, 0.085, 1, sndNote({ s: "sq", f: 2093, lp: 6500, a: 0.002, z: 0.004 })),
        ),
      { loud: -22 },
    ],
    [
      "glocken",
      "Little run of bells",
      "glockenspiel christmas fairy",
      1.7,
      () =>
        sndTune(
          [72, 76, 79, 83, 84, 88, 91].map((m, i) => [i * 0.085, m + 12, 0.7 + i * 0.05]),
          SND_BELL,
          1.1,
        ),
      { verb: [1.2, 0.15, 9000, 1] },
    ],
    [
      "bowl",
      "Singing bowl",
      "calm yoga gong",
      5,
      () => [
        L(
          0,
          5,
          1,
          sndStruck(
            [
              [196, 1, 2.4],
              [197.1, 0.7, 2.4],
              [541, 0.5, 1.5],
              [543, 0.35, 1.5],
              [1030, 0.25, 0.8],
              [1630, 0.1, 0.4],
            ],
            { soft: 0.02, wide: 0.003 },
          ),
        ),
      ],
      { verb: [2, 0.12, 4000, 1.3], loud: -22 },
    ],
    [
      "marimba-up",
      "Wooden notes",
      "marimba friendly ui",
      0.9,
      () =>
        sndTune(
          [
            [0, 67],
            [0.1, 72],
            [0.2, 76],
          ],
          SND_WOOD,
          0.6,
          { n: 0.1, nf: 1800 },
        ),
    ],
  ]);
  sndGroup("Glitch and digital", -21, [
    [
      "glitch",
      "Glitch",
      "digital broken error",
      0.6,
      (r) =>
        Array.from({ length: 11 }, (_, i) => {
          const t = i * 0.05 + r() * 0.015,
            k = r();
          return k < 0.45
            ? L(
                t,
                0.02 + r() * 0.03,
                0.8,
                sndNote({ s: "sq", f: 120 * Math.pow(2, r() * 5), a: 0.0005, z: 0.0005 }),
                r() - 0.5,
              )
            : L(
                t,
                0.015 + r() * 0.03,
                0.9,
                sndPuff({ f: 800 + r() * 6000, q: 1.5, env: () => 1 }),
                r() - 0.5,
              );
        }),
    ],
    [
      "glitch-stutter",
      "Stutter",
      "repeat freeze skip",
      0.8,
      () => {
        let t = 0;
        const o = [];
        for (let i = 0; i < 12; i++) {
          const d = i < 4 ? 0.11 : i < 8 ? 0.055 : 0.026;
          o.push(
            L(
              t,
              d * 0.7,
              1,
              sndNote({ s: "saw", f: 164.8, two: 1.5, lp: 2600, a: 0.001, z: 0.002 }),
            ),
            L(t, 0.012, 0.6, sndPuff({ f: 2800, d: 0.004 })),
          );
          t += d;
        }
        return o;
      },
    ],
    [
      "glitch-data",
      "Data burst",
      "computer code transfer",
      0.9,
      () => [
        L(0, 0.9, 1, ({ r }) => {
          const w = sndOsc("sq"),
            f = new SndF();
          let hz = 800,
            i = -1;
          return (t) => {
            const k = Math.floor(t * 90);
            if (k !== i) {
              i = k;
              hz = [0, 600, 900, 1200, 1800, 2400, 3600][Math.floor(r() * 7)];
            }
            return hz ? f.lp(w(hz), 6500) : 0;
          };
        }),
      ],
      { loud: -24 },
    ],
    [
      "glitch-bits",
      "Falling bits",
      "8 bit game crumble",
      1,
      () => [
        L(0, 1, 1, ({ n }) => {
          const w = sndOsc("sq");
          let h = 0,
            c = 0;
          return (t) => {
            const rate = 12000 * Math.pow(0.03, t);
            c += rate / SND_SR;
            if (c >= 1) {
              c -= 1;
              h =
                Math.round((w((700 * Math.pow(0.1, t) * SND_SR) / rate) * 0.7 + n() * 0.3) * 4) / 4;
            }
            return h * (1 - t);
          };
        }),
      ],
    ],
    [
      "static",
      "Static burst",
      "tv radio noise",
      0.7,
      () => [
        L(
          0,
          0.7,
          1,
          sndPuff({
            f: 4200,
            q: 0.3,
            env: (u, t) =>
              (Math.sin(t * 210) + Math.sin(t * 77) > -0.5 ? 1 : 0.25) * Math.min(1, (1 - u) * 20),
          }),
        ),
      ],
      { loud: -24 },
    ],
    [
      "interference",
      "Interference",
      "phone near speaker signal",
      1.3,
      () =>
        [0, 0.17, 0.34, 0.6, 0.77, 0.94].map((t) =>
          L(t, 0.12, 1, sndNote({ s: "sq", w: 0.12, f: 217, lp: 3200, a: 0.001, z: 0.002 })),
        ),
      { loud: -24 },
    ],
    [
      "zap",
      "Zap",
      "laser shoot game",
      0.35,
      () => [
        L(
          0,
          0.35,
          1,
          sndNote({
            s: "saw",
            f: 3200,
            f2: 110,
            pow: 0.45,
            lp: 7000,
            env: (u) => Math.pow(1 - u, 1.3),
          }),
        ),
      ],
    ],
    [
      "laser",
      "Laser gun",
      "space shot",
      0.5,
      () =>
        [0, 0.12, 0.24].map((t, i) =>
          L(
            t,
            0.22,
            1 - i * 0.2,
            sndNote({ s: "sq", w: 0.3, f: 1900, f2: 220, pow: 0.6, lp: 6000, d: 0.07 }),
            (i - 1) * 0.4,
          ),
        ),
    ],
    [
      "modem",
      "Old modem",
      "internet dial connect 90s",
      2.4,
      () => [
        ...[941, 697, 852].map((f, i) =>
          L(i * 0.13, 0.09, 0.5, ({}) => {
            const a = sndOsc(),
              b = sndOsc();
            return () => a(f) + b([1336, 1209, 1477][i]);
          }),
        ),
        L(0.5, 0.6, 0.6, sndNote({ f: 2100 })),
        L(1.1, 1.25, 0.8, ({ n, r }) => {
          const a = sndOsc(),
            f = new SndF();
          let hz = 1200,
            i = -1;
          return (t) => {
            const k = Math.floor(t * 300);
            if (k !== i) {
              i = k;
              hz = r() < 0.5 ? 1200 : 2200;
            }
            return a(hz) * 0.6 + f.bp(n(), 1800, 0.8) * (t > 0.5 ? 1 : 0.1);
          };
        }),
      ],
      { loud: -25 },
    ],
    [
      "scan",
      "Scanner",
      "search read analyse",
      1.3,
      () => [
        L(
          0,
          1.3,
          1,
          sndNote({
            f: 900,
            f2: 2400,
            bend: "lin",
            trem: 0.9,
            tr: 26,
            env: (u) => Math.sin(Math.PI * u),
          }),
        ),
        L(0, 1.3, 0.25, sndPuff({ f: 2000, f2: 5200, q: 5, env: (u) => Math.sin(Math.PI * u) })),
        L(1.14, 0.1, 0.9, sndNote({ f: 2637, a: 0.002 })),
      ],
      { loud: -24 },
    ],
    [
      "hologram",
      "Hologram on",
      "future screen open",
      1.2,
      () => [
        L(0, 1.2, 0.7, sndFm({ f: 220, ratio: 3.01, idx: 5, id: 0.35, d: 0.45, a: 0.05 })),
        L(
          0,
          0.7,
          0.4,
          sndNote({
            s: "tri",
            f: 300,
            f2: 1800,
            trem: 0.6,
            tr: 40,
            env: (u) => Math.sin(Math.PI * u),
          }),
        ),
      ],
      { verb: [1.1, 0.16, 7000, 1] },
    ],
    [
      "servo",
      "Robot arm",
      "motor machine move",
      1,
      () => [
        L(
          0,
          0.55,
          1,
          sndNote({ s: "saw", f: 340, f2: 620, lp: 2600, lq: 2, pow: 0.6, vib: 0.01, vr: 50 }),
        ),
        L(
          0.6,
          0.36,
          0.9,
          sndNote({ s: "saw", f: 560, f2: 310, lp: 2200, lq: 2, vib: 0.01, vr: 50 }),
        ),
        L(0.96, 0.04, 1, sndStruck([[1400, 1, 0.005]], { n: 0.8 })),
      ],
      { loud: -24 },
    ],
    [
      "game-jump",
      "Game jump",
      "8 bit retro",
      0.3,
      () => [
        L(
          0,
          0.3,
          1,
          sndNote({
            s: "sq",
            w: 0.25,
            f: 230,
            f2: 820,
            pow: 0.7,
            lp: 8000,
            env: (u) => 1 - u * 0.8,
          }),
        ),
      ],
    ],
    [
      "game-over",
      "Game over",
      "8 bit lose sad",
      1.5,
      () =>
        [
          [0, 67],
          [0.2, 64],
          [0.4, 60],
          [0.6, 55],
        ].map(([t, m], i) =>
          L(
            t,
            i === 3 ? 0.8 : 0.17,
            1,
            sndNote({
              s: "sq",
              w: 0.25,
              f: sndMidi(m),
              lp: 5000,
              ...(i === 3 ? { f2: sndMidi(48), d: 0.35, vib: 0.02 } : {}),
            }),
          ),
        ),
    ],
    [
      "tv-off",
      "Old screen off",
      "tube tv shut",
      0.7,
      () => [
        L(
          0,
          0.05,
          0.9,
          sndStruck(
            [
              [800, 1, 0.006],
              [2100, 0.7, 0.005],
            ],
            { n: 1 },
          ),
        ),
        L(0.01, 0.6, 0.35, sndNote({ f: 7800, f2: 900, pow: 0.4, env: (u) => Math.pow(1 - u, 2) })),
        L(0.01, 0.25, 0.7, sndThump({ f0: 160, f1: 60, drop: 0.03, d: 0.05 })),
        L(0.02, 0.5, 0.15, sndBits({ rate: 160, f: [3000, 8000], d: 0.001, env: (u) => 1 - u })),
      ],
    ],
    [
      "radio-tune",
      "Turning a radio dial",
      "stations search noise",
      2.2,
      () => [
        L(0, 2.2, 0.7, ({ n, r }) => {
          const f = new SndF(),
            d = sndDrift(r, 5);
          return (t) => f.bp(n(), 900 + 2600 * d(t), 0.9) * (0.35 + 0.65 * d(t + 9));
        }),
        L(0.3, 0.5, 0.35, sndNote({ f: 2600, f2: 420, env: (u) => Math.sin(Math.PI * u) })),
        L(1.1, 0.7, 0.35, sndNote({ f: 380, f2: 3100, env: (u) => Math.sin(Math.PI * u) })),
      ],
      { loud: -24 },
    ],
  ]);
  /** The reading of a recorded groove at a changing speed: tape and record effects. */
  const sndGroove = () =>
    (sndGroove.x ??= (() => {
      const N = SND_SR * 2,
        x = new Float32Array(N),
        put = (b, t, g) => {
          const a = Math.round(t * SND_SR);
          for (let i = 0; i < b.length && a + i < N; i++) x[a + i] += b[i] * g;
        };
      for (let i = 0; i < 4; i++) {
        put(sndDrum("kickHouse"), i * 0.5, 0.9);
        put(sndDrum("hat"), i * 0.5 + 0.25, 0.3);
        if (i % 2) put(sndDrum("snareFat"), i * 0.5, 0.5);
      }
      for (const m of [45, 57, 60, 64, 67])
        put(
          sndMono("gr" + m, 2, sndNote({ s: "saw", f: sndMidi(m), lp: 1800, two: 1.006 })),
          0,
          0.16,
        );
      return x;
    })());
  const sndTape =
    (speed, o = {}) =>
    ({ n }) => {
      const g = sndGroove(),
        N = g.length,
        f = new SndF();
      let p = o.from ?? 0;
      return (t) => {
        const v = speed(t);
        p = (((p + v) % N) + N) % N;
        const i = Math.floor(p),
          k = p - i,
          s = g[i] * (1 - k) + g[(i + 1) % N] * k;
        return (
          f.lp(s, clamp(Math.abs(v) * 15000, 60, 18000)) * Math.min(1, Math.abs(v) * 3) +
          n() * (o.hiss ?? 0.004)
        );
      };
    };
  sndGroup("Transitions", -17, [
    [
      "tape-stop",
      "Tape stop",
      "slow down stop music",
      1.1,
      () => [
        L(
          0,
          1.1,
          1,
          sndTape((t) => Math.max(0, 1 - Math.pow(t / 1, 0.8))),
        ),
      ],
    ],
    [
      "tape-start",
      "Tape start",
      "speed up begin",
      0.9,
      () => [
        L(
          0,
          0.9,
          1,
          sndTape((t) => Math.min(1, Math.pow(t / 0.7, 1.4))),
        ),
      ],
    ],
    [
      "rewind",
      "Rewind",
      "back cassette video",
      1.4,
      () => [
        L(
          0,
          1.4,
          1,
          sndTape(
            (t) => -(1.5 + 5 * Math.min(1, t / 0.5)) * (t > 1.2 ? Math.max(0, (1.4 - t) / 0.2) : 1),
            { from: 60000 },
          ),
        ),
        L(
          0,
          1.35,
          0.4,
          sndTeeth({
            rate: (u) => 40 + 110 * u,
            f: 2600,
            f2: 4800,
            d: 0.002,
            env: (u) => Math.min(1, u * 8),
          }),
        ),
        L(
          1.33,
          0.06,
          1,
          sndStruck(
            [
              [700, 1, 0.01],
              [1900, 0.7, 0.006],
            ],
            { n: 1 },
          ),
        ),
      ],
      { loud: -19 },
    ],
    [
      "forward",
      "Fast forward",
      "skip cassette",
      1.2,
      () => [
        L(
          0,
          1.2,
          1,
          sndTape((t) => 1 + 5 * Math.min(1, t / 0.4)),
        ),
        L(0, 1.2, 0.3, sndPuff({ f: 1500, f2: 5200, q: 1.5, env: (u) => u })),
      ],
      { loud: -19 },
    ],
    [
      "scratch",
      "Record scratch",
      "vinyl stop dj wait",
      0.75,
      () => [
        L(
          0,
          0.75,
          1,
          sndTape(
            (t) =>
              t < 0.12
                ? -3.5 * Math.sin((Math.PI * t) / 0.12)
                : t < 0.3
                  ? 4.5 * Math.sin((Math.PI * (t - 0.12)) / 0.18)
                  : t < 0.55
                    ? -5 * Math.sin((Math.PI * (t - 0.3)) / 0.25)
                    : 0,
            { from: 30000 },
          ),
        ),
        L(0, 0.56, 0.5, sndPuff({ f: 1700, q: 1.6, env: (u, t) => Math.abs(Math.sin(t * 17)) })),
      ],
    ],
    [
      "scratch-baby",
      "Short scratches",
      "dj vinyl rhythm",
      0.9,
      () => [
        L(
          0,
          0.9,
          1,
          sndTape((t) => 4 * Math.sin(SND_TAU * 4.5 * t) * (t < 0.86 ? 1 : 0), { from: 22500 }),
        ),
        L(
          0,
          0.9,
          0.35,
          sndPuff({ f: 2100, q: 1.4, env: (u, t) => Math.abs(Math.sin(SND_TAU * 4.5 * t)) }),
        ),
      ],
    ],
    [
      "cymbal-back",
      "Reverse cymbal",
      "swell build crash",
      1.9,
      () => [
        L(
          0,
          1.9,
          1,
          sndPlayed(
            sndDrum("crash")
              .slice(0, Math.round(1.9 * SND_SR))
              .reverse(),
          ),
        ),
      ],
      { out: 0.008, loud: -19 },
    ],
    [
      "film-roll",
      "Film projector",
      "cinema reel old",
      2.4,
      () => [
        L(
          0,
          2.4,
          1,
          sndTeeth({
            rate: 24,
            f: 1500,
            d: 0.005,
            q: 0.8,
            bed: 0.04,
            env: (u) => Math.min(1, u * 12) * Math.min(1, (1 - u) * 6),
          }),
        ),
        L(
          0,
          2.4,
          0.4,
          sndTeeth({
            rate: 48,
            f: 3900,
            d: 0.0015,
            env: (u) => Math.min(1, u * 12) * Math.min(1, (1 - u) * 6),
          }),
        ),
        L(0, 2.4, 0.12, sndNote({ s: "saw", f: 96, lp: 500, a: 0.2, z: 0.3 })),
      ],
      { loud: -24 },
    ],
    [
      "slide-click",
      "Slide change",
      "projector photo show",
      0.6,
      () => [
        L(
          0,
          0.08,
          0.9,
          sndStruck(
            [
              [620, 1, 0.012],
              [1500, 0.7, 0.008],
            ],
            { n: 1, nf: 2200, nd: 0.005 },
          ),
        ),
        L(
          0.07,
          0.3,
          0.35,
          sndPuff({ f: 1300, f2: 2600, q: 0.8, env: (u) => Math.sin(Math.PI * u) }),
        ),
        L(
          0.37,
          0.2,
          1,
          sndStruck(
            [
              [430, 1, 0.018],
              [1120, 0.8, 0.012],
              [2700, 0.5, 0.006],
            ],
            { n: 1.1, nf: 1900, nd: 0.006 },
          ),
        ),
      ],
      { loud: -21 },
    ],
    [
      "time-slow",
      "Time slows",
      "slow motion bass",
      2,
      () => [
        L(
          0,
          2,
          1,
          sndNote({ f: 170, f2: 34, pow: 0.5, env: (u) => Math.min(1, u * 30) * (1 - u) }),
        ),
        L(
          0,
          2,
          0.5,
          sndPuff({ f: 3200, f2: 120, q: 1, ft: 1.3, env: (u) => Math.pow(1 - u, 1.5) }),
        ),
      ],
      { verb: [2, 0.25, 2200, 1.5] },
    ],
    [
      "suck-boom",
      "Suck in, boom",
      "drop cut black",
      2.4,
      () => [
        A(0.9, { at: 0.97, lo: 200, hi: 6000, q: 0.8, rise: 3.4, fall: 1, pan: 0.1 }, 0.7),
        L(0.94, 1.4, 1, sndThump({ f0: 130, f1: 35, drop: 0.06, d: 0.4, drive: 2, click: 0.6 })),
      ],
      { verb: [1.8, 0.2, 3000, 1.4], loud: -15 },
    ],
    [
      "heart",
      "Heartbeat",
      "pulse tense chest",
      1.7,
      () =>
        [0, 0.85].flatMap((t) => [
          L(t, 0.3, 1, sndThump({ f0: 82, f1: 44, drop: 0.03, d: 0.06, a: 0.006 })),
          L(t + 0.24, 0.3, 0.75, sndThump({ f0: 96, f1: 52, drop: 0.025, d: 0.045, a: 0.006 })),
        ]),
      { verb: [0.4, 0.1, 900, 0.9], loud: -20 },
    ],
  ]);
  const sndHitRow = (id, name, tags, drum, o = {}) => [
    "drum-" + id,
    name,
    tags,
    sndDrum.len[drum] + (o.verb ? 0.35 : 0),
    () => [sndD(drum, 0, 1)],
    o,
  ];
  sndDrum.len = {
    kickHouse: 0.42,
    kickDeep: 0.5,
    kick808: 0.95,
    kickPunch: 0.34,
    kickRoom: 0.38,
    kickHard: 0.4,
    snareTight: 0.24,
    snareFat: 0.42,
    snareTrap: 0.3,
    snareRoom: 0.36,
    brush: 0.3,
    clap: 0.4,
    clapWide: 0.5,
    clapSmall: 0.2,
    hat: 0.1,
    hatOpen: 0.5,
    hatPedal: 0.16,
    ride: 1.4,
    crash: 2.4,
    splash: 1,
    shaker: 0.13,
    tamb: 0.3,
    sleigh: 0.34,
    rim: 0.1,
    clave: 0.16,
    block: 0.16,
    cowbell: 0.36,
    tomLow: 0.6,
    tomMid: 0.5,
    tomHigh: 0.42,
    congaHigh: 0.3,
    congaLow: 0.4,
    bongo: 0.22,
    taiko: 1.3,
    gran: 2,
    triangle: 1.3,
    guiro: 0.22,
  };
  sndGroup("Drums", -16, [
    sndHitRow("kick-house", "Kick, round", "bass drum house", "kickHouse"),
    sndHitRow("kick-deep", "Kick, soft and deep", "bass drum", "kickDeep"),
    sndHitRow("kick-808", "Kick, long 808", "bass drum trap", "kick808"),
    sndHitRow("kick-punch", "Kick, punchy", "bass drum pop", "kickPunch"),
    sndHitRow("kick-room", "Kick, real kit", "bass drum acoustic", "kickRoom", {
      verb: [0.5, 0.12, 4000, 0.8],
    }),
    sndHitRow("kick-hard", "Kick, hard", "bass drum techno", "kickHard"),
    sndHitRow("snare-tight", "Snare, tight", "pop", "snareTight"),
    sndHitRow("snare-fat", "Snare, fat", "rock", "snareFat"),
    sndHitRow("snare-trap", "Snare, sharp", "trap hip hop", "snareTrap"),
    sndHitRow("snare-room", "Snare, in a room", "acoustic", "snareRoom", {
      verb: [0.7, 0.2, 6000, 0.9],
    }),
    sndHitRow("brush", "Brush on a snare", "jazz soft", "brush", { loud: -24 }),
    sndHitRow("clap", "Clap", "hands dance", "clap"),
    sndHitRow("clap-wide", "Clap, crowd", "hands many", "clapWide", { verb: [0.8, 0.15, 6000, 1] }),
    sndHitRow("clap-small", "Clap, dry", "hands one", "clapSmall"),
    sndHitRow("hat", "Hi-hat, closed", "cymbal", "hat", { loud: -25 }),
    sndHitRow("hat-open", "Hi-hat, open", "cymbal", "hatOpen", { loud: -22 }),
    sndHitRow("hat-pedal", "Hi-hat, foot", "cymbal", "hatPedal", { loud: -25 }),
    sndHitRow("ride", "Ride cymbal", "jazz", "ride", { loud: -23 }),
    sndHitRow("crash", "Crash cymbal", "big", "crash", { loud: -19 }),
    sndHitRow("splash", "Splash cymbal", "small", "splash", { loud: -21 }),
    sndHitRow("tom-low", "Tom, low", "floor", "tomLow"),
    sndHitRow("tom-mid", "Tom, middle", "", "tomMid"),
    sndHitRow("tom-high", "Tom, high", "", "tomHigh"),
    sndHitRow("shaker", "Shaker", "egg", "shaker", { loud: -26 }),
    sndHitRow("tamb", "Tambourine", "jingle", "tamb", { loud: -23 }),
    sndHitRow("sleigh", "Sleigh bells", "christmas winter", "sleigh", { loud: -24 }),
    sndHitRow("rim", "Rim", "side stick", "rim", { loud: -21 }),
    sndHitRow("clave", "Clave", "latin wood", "clave", { loud: -22 }),
    sndHitRow("block", "Wood block", "", "block", { loud: -21 }),
    sndHitRow("cowbell", "Cowbell", "", "cowbell", { loud: -20 }),
    sndHitRow("conga-high", "Conga, high", "latin", "congaHigh"),
    sndHitRow("conga-low", "Conga, low", "latin", "congaLow"),
    sndHitRow("bongo", "Bongo", "latin", "bongo"),
    sndHitRow("guiro", "Guiro", "scrape latin", "guiro", { loud: -23 }),
    sndHitRow("triangle", "Triangle", "", "triangle", { loud: -25 }),
    sndHitRow("taiko", "Taiko", "big film", "taiko", { verb: [1.4, 0.2, 3000, 1.3], loud: -14 }),
    sndHitRow("gran", "Concert bass drum", "film low", "gran", {
      verb: [2, 0.25, 2500, 1.5],
      loud: -15,
    }),
    [
      "drum-fill",
      "Drum fill",
      "toms roll into",
      1.1,
      () =>
        [
          [0, "snareTight", 0.8],
          [0.125, "snareTight", 0.6],
          [0.25, "tomHigh", 0.9],
          [0.375, "tomHigh", 0.7],
          [0.5, "tomMid", 0.9],
          [0.625, "tomLow", 1],
          [0.75, "kickPunch", 1],
          [0.75, "crash", 0.35],
        ].map(([t, n, g], i) => [
          t,
          n === "crash" ? 0.35 : 0.34,
          g,
          sndPlayed(sndDrum(n)),
          (i - 3) * 0.1,
        ]),
      { verb: [0.6, 0.12, 6000, 0.9] },
    ],
    [
      "drum-joke",
      "Joke drums",
      "ba dum tss comedy",
      1.9,
      () =>
        [
          [0, "snareTight", 0.9],
          [0.2, "tomLow", 1],
          [0.48, "splash", 0.8],
          [0.48, "kickRoom", 0.8],
        ].map(([t, n, g]) => [t, 1, g, sndPlayed(sndDrum(n)), 0]),
      { verb: [0.6, 0.12, 6000, 0.9] },
    ],
  ]);
  const sndStep = (floor, t, k, e) =>
    ({
      wood: [
        L(
          t,
          0.2,
          1,
          sndStruck(
            [
              [128 * k, 1, 0.03],
              [262 * k, 0.6, 0.02],
              [610 * k, 0.3, 0.01],
            ],
            { n: 0.35, nf: 1500, nd: 0.006 },
          ),
          e,
        ),
        L(t + 0.09, 0.12, 0.45, sndPuff({ f: 1100 * k, q: 0.6, d: 0.018 }), e),
      ],
      stone: [
        L(t, 0.12, 1, sndPuff({ f: 1900 * k, q: 0.7, d: 0.01 }), e),
        L(t, 0.15, 0.6, sndThump({ f0: 190, f1: 110, drop: 0.01, d: 0.022 }), e),
        L(
          t + 0.075,
          0.14,
          0.4,
          sndBits({ rate: 900, f: [1800, 5200], d: 0.0014, env: (u) => 1 - u }),
          e,
        ),
      ],
      gravel: [
        L(
          t,
          0.3,
          1,
          sndBits({
            rate: (u) => 1500 * (1 - u) + 150,
            f: [900, 5600],
            d: 0.0024,
            q: 1,
            rare: 1.8,
            env: (u) => Math.min(1, u * 14) * Math.pow(1 - u, 1.3),
          }),
          e,
        ),
        L(t + 0.02, 0.2, 0.25, sndThump({ f0: 120, f1: 70, drop: 0.02, d: 0.04 }), e),
      ],
    })[floor];
  const sndSteps = (floor) => (r) =>
    [0, 1, 2, 3].flatMap((i) =>
      sndStep(floor, 0.03 + i * 0.52 + r() * 0.03, 0.92 + r() * 0.16, i % 2 ? 0.2 : -0.2),
    );
  sndGroup("Everyday sounds", -22, [
    [
      "door-open",
      "Door opens",
      "creak handle",
      1.5,
      () => [
        L(
          0,
          0.12,
          0.9,
          sndStruck(
            [
              [640, 1, 0.014],
              [1700, 0.8, 0.01],
            ],
            { n: 1, nf: 2300, nd: 0.004 },
          ),
        ),
        L(
          0.2,
          1.2,
          0.8,
          sndTeeth({
            rate: (u) => 46 + 60 * Math.sin(Math.PI * u),
            f: 780,
            f2: 1180,
            d: 0.006,
            q: 5,
            env: (u) => Math.sin(Math.PI * u) ** 1.3,
          }),
        ),
        L(0.2, 1.2, 0.15, sndPuff({ f: 700, q: 0.6, env: (u) => Math.sin(Math.PI * u) })),
      ],
      { verb: [0.6, 0.12, 3500, 0.9] },
    ],
    [
      "door-close",
      "Door closes",
      "shut room",
      0.8,
      () => [
        L(0, 0.5, 1, sndThump({ f0: 130, f1: 70, drop: 0.015, d: 0.07, click: 0.5, cf: 1800 })),
        L(
          0,
          0.3,
          0.6,
          sndStruck([
            [205, 1, 0.05],
            [355, 0.7, 0.03],
            [690, 0.4, 0.02],
          ]),
        ),
        L(
          0.055,
          0.12,
          0.45,
          sndStruck(
            [
              [1150, 1, 0.01],
              [2350, 0.8, 0.008],
            ],
            { n: 0.8 },
          ),
        ),
      ],
      { verb: [0.7, 0.16, 3000, 1], loud: -19 },
    ],
    [
      "door-knock",
      "Knock on a door",
      "three visit",
      1,
      () =>
        [0, 0.2, 0.4].map((t, i) =>
          L(
            t,
            0.3,
            [0.9, 0.85, 1][i],
            sndStruck(
              [
                [172, 1, 0.045],
                [318, 0.8, 0.03],
                [540, 0.5, 0.018],
                [905, 0.3, 0.01],
              ],
              { n: 0.5, nf: 1700, nd: 0.004 },
            ),
          ),
        ),
      { verb: [0.5, 0.12, 2800, 0.9], loud: -20 },
    ],
    [
      "steps-wood",
      "Footsteps, wood",
      "walk floor indoors",
      2.2,
      sndSteps("wood"),
      { verb: [0.5, 0.1, 3000, 0.9] },
    ],
    [
      "steps-stone",
      "Footsteps, street",
      "walk concrete shoes",
      2.2,
      sndSteps("stone"),
      { verb: [0.4, 0.06, 4500, 1] },
    ],
    ["steps-gravel", "Footsteps, gravel", "walk path stones", 2.3, sndSteps("gravel")],
    [
      "cup",
      "Cup put down",
      "coffee table ceramic",
      0.5,
      () => [
        L(
          0,
          0.4,
          1,
          sndStruck(
            [
              [905, 0.9, 0.03],
              [2280, 1, 0.045],
              [3970, 0.6, 0.03],
              [6150, 0.3, 0.018],
            ],
            { n: 0.5, nf: 2600, nd: 0.003 },
          ),
        ),
        L(0, 0.15, 0.7, sndThump({ f0: 240, f1: 150, drop: 0.01, d: 0.02 })),
        L(
          0.05,
          0.3,
          0.35,
          sndStruck([
            [2310, 1, 0.03],
            [4020, 0.6, 0.02],
          ]),
        ),
      ],
    ],
    [
      "cup-stir",
      "Stirring a cup",
      "spoon tea coffee",
      1.7,
      (r) =>
        Array.from({ length: 9 }, (_, i) =>
          L(
            0.02 + i * 0.18 + r() * 0.025,
            0.22,
            0.6 + r() * 0.4,
            sndStruck(
              [
                [3350 + r() * 260, 1, 0.045],
                [5480, 0.7, 0.03],
                [8300, 0.35, 0.02],
              ],
              { n: 0.25, nf: 6000, nd: 0.002 },
            ),
            Math.sin(i) * 0.3,
          ),
        ),
      { loud: -25 },
    ],
    [
      "drop",
      "Water drop",
      "drip tap cave",
      0.7,
      () => [
        L(0, 0.05, 0.3, sndStruck([[2900, 1, 0.006]])),
        L(0.03, 0.4, 1, sndNote({ f: 780, f2: 1950, ft: 0.08, pow: 1.4, d: 0.035, a: 0.002 })),
      ],
      { verb: [1, 0.2, 6000, 1.1] },
    ],
    [
      "pour",
      "Pouring a drink",
      "glass water fill",
      2.8,
      () => [
        L(
          0,
          2.8,
          1,
          sndDrops({
            rate: (u) => 150 + 90 * u,
            f: [420, 2600],
            d: 0.014,
            up: 5,
            env: (u) => Math.min(1, u * 10) * Math.min(1, (1 - u) * 9),
          }),
        ),
        L(0, 2.8, 0.5, ({ n }) => {
          const f = new SndF(),
            g = new SndF();
          return (t) => {
            const u = t / 2.8,
              e = Math.min(1, u * 10) * Math.min(1, (1 - u) * 9);
            return (f.bp(n(), 420 + 1100 * u * u, 4) * 1.4 + g.bp(n(), 3200, 0.7) * 0.3) * e;
          };
        }),
      ],
    ],
    [
      "fizz",
      "Fizzy drink",
      "soda sparkling bubbles",
      2.4,
      () => [
        L(
          0,
          2.4,
          1,
          sndBits({
            rate: (u) => 2600 * Math.exp(-u * 2.2),
            f: [3600, 11000],
            d: 0.0008,
            q: 2,
            rare: 3,
            env: (u) => Math.min(1, u * 20) * Math.min(1, (1 - u) * 5),
          }),
        ),
        L(0, 2.4, 0.16, sndPuff({ t: "hp", f: 5200, d: 0.9, a: 0.03 })),
      ],
      { loud: -28 },
    ],
    [
      "can-open",
      "Can opening",
      "soda beer tab drink",
      1.3,
      () => [
        L(
          0,
          0.06,
          0.8,
          sndStruck(
            [
              [2100, 1, 0.008],
              [3900, 0.9, 0.007],
            ],
            { n: 1, nf: 3600 },
          ),
        ),
        L(0.1, 0.14, 1.1, sndPuff({ f: 2600, q: 0.5, d: 0.03 })),
        L(
          0.1,
          0.25,
          0.7,
          sndStruck([
            [880, 1, 0.02],
            [1750, 0.8, 0.016],
            [3200, 0.5, 0.01],
          ]),
        ),
        L(0.14, 1.1, 0.5, sndPuff({ t: "hp", f: 4600, d: 0.25, a: 0.01 })),
        L(0.2, 1, 0.4, sndBits({ rate: (u) => 900 * (1 - u), f: [4000, 11000], d: 0.0008, q: 2 })),
      ],
    ],
    [
      "ice",
      "Ice in a glass",
      "drink cold clink",
      1,
      (r) =>
        [0.02, 0.1, 0.16, 0.34, 0.41, 0.6].map((t) => {
          const k = 0.9 + r() * 0.3;
          return L(
            t,
            0.3,
            0.6 + r() * 0.5,
            sndStruck(
              [
                [1920 * k, 1, 0.05],
                [3310 * k, 0.9, 0.04],
                [5620 * k, 0.5, 0.025],
                [960 * k, 0.5, 0.02],
              ],
              { n: 0.3, nf: 5000, nd: 0.002 },
            ),
            r() - 0.5,
          );
        }),
    ],
    [
      "cutlery",
      "Cutlery",
      "fork knife plate eat",
      1.1,
      (r) =>
        [0.01, 0.09, 0.3, 0.37, 0.62, 0.7].map((t) => {
          const k = 0.85 + r() * 0.4;
          return L(
            t,
            0.35,
            0.5 + r() * 0.5,
            sndStruck(
              [
                [2650 * k, 1, 0.06],
                [4480 * k, 0.9, 0.05],
                [6900 * k, 0.6, 0.035],
                [1180 * k, 0.3, 0.02],
              ],
              { n: 0.4, nf: 5500, nd: 0.0015 },
            ),
            r() - 0.5,
          );
        }),
    ],
    [
      "coffee",
      "Coffee machine",
      "espresso steam cafe",
      3.4,
      () => [
        L(
          0,
          3.2,
          0.8,
          sndTeeth({
            rate: 50,
            f: 260,
            d: 0.006,
            q: 0.7,
            bed: 0.1,
            env: (u) => Math.min(1, u * 9) * Math.min(1, (1 - u) * 10),
          }),
        ),
        L(0, 3.2, 0.3, sndNote({ s: "saw", f: 100, lp: 900, a: 0.2, z: 0.3, vib: 0.01, vr: 3 })),
        L(
          1.1,
          2.2,
          0.55,
          sndPuff({ f: 4300, q: 0.5, env: (u) => Math.min(1, u * 6) * Math.min(1, (1 - u) * 6) }),
        ),
        L(
          0.9,
          2.3,
          0.4,
          sndDrops({ rate: 60, f: [500, 1800], d: 0.012, env: (u) => Math.sin(Math.PI * u) }),
        ),
      ],
      { loud: -24 },
    ],
    [
      "steam",
      "Steam",
      "kettle iron hiss",
      1.8,
      () => [
        L(
          0,
          1.8,
          1,
          sndPuff({
            f: 5200,
            f2: 3800,
            q: 0.45,
            env: (u) => Math.min(1, u * 14) * Math.pow(1 - u, 0.8),
          }),
        ),
      ],
      { loud: -26 },
    ],
    [
      "sizzle",
      "Frying pan",
      "cook sizzle oil kitchen",
      2.6,
      () => [
        L(
          0,
          2.6,
          1,
          sndBits({
            rate: 1500,
            f: [2400, 9500],
            d: 0.0013,
            q: 1.2,
            rare: 4,
            bed: 0.06,
            bf: 6000,
            env: (u) =>
              Math.min(1, u * 10) * Math.min(1, (1 - u) * 5) * (0.8 + 0.2 * Math.sin(u * 30)),
          }),
        ),
      ],
      { loud: -25 },
    ],
    [
      "cutter",
      "Box cutter",
      "knife slit parcel open unboxing",
      1.1,
      () => [
        L(0, 0.24, 0.7, sndTeeth({ rate: 46, f: 3400, d: 0.0016, q: 2.4 })),
        L(
          0.34,
          0.72,
          1,
          sndPuff({
            f: 2500,
            f2: 4300,
            q: 1,
            env: (u) =>
              Math.min(1, u * 9) * (0.7 + 0.3 * Math.sin(u * 60)) * Math.min(1, (1 - u) * 8),
          }),
        ),
        L(
          0.34,
          0.72,
          0.4,
          sndBits({ rate: 700, f: [1200, 4000], d: 0.002, env: (u) => Math.sin(Math.PI * u) }),
        ),
      ],
    ],
    [
      "tape",
      "Packing tape",
      "parcel roll pull close",
      1.3,
      () => [
        L(
          0,
          1.05,
          1,
          sndTeeth({
            rate: (u) => 210 + 190 * Math.sin(Math.PI * u),
            f: 1700,
            f2: 2900,
            d: 0.0028,
            q: 0.6,
            bed: 0.16,
            env: (u) => Math.min(1, u * 14) * Math.min(1, (1 - u) * 16),
          }),
        ),
        L(
          1.1,
          0.16,
          0.8,
          sndStruck(
            [
              [1200, 1, 0.008],
              [2900, 0.7, 0.006],
            ],
            { n: 1.2, nf: 2600, nd: 0.006 },
          ),
        ),
      ],
    ],
    [
      "box-open",
      "Box opening",
      "unboxing flap cardboard",
      1,
      () => [
        L(
          0,
          0.35,
          0.9,
          sndPuff({ f: 520, f2: 1250, q: 0.6, env: (u) => Math.sin(Math.PI * u) ** 1.4 }),
        ),
        L(
          0.3,
          0.3,
          1,
          sndStruck(
            [
              [142, 1, 0.035],
              [310, 0.8, 0.024],
              [590, 0.5, 0.015],
            ],
            { n: 0.9, nf: 1100, nd: 0.014 },
          ),
        ),
        L(0.45, 0.5, 0.4, sndBits({ rate: 240, f: [600, 2800], d: 0.003, env: (u) => 1 - u })),
        L(
          0.62,
          0.25,
          0.6,
          sndStruck(
            [
              [168, 1, 0.03],
              [365, 0.7, 0.02],
            ],
            { n: 0.7, nf: 1200, nd: 0.012 },
          ),
        ),
      ],
    ],
    [
      "bag",
      "Bag rustle",
      "plastic crisps shopping",
      1.3,
      () => [
        L(
          0,
          1.3,
          1,
          sndBits({
            rate: (u) => 500 + 700 * Math.sin(u * 15) ** 2,
            f: [1900, 8500],
            d: 0.0014,
            q: 1,
            rare: 2.2,
            bed: 0.04,
            bf: 4800,
            env: (u) => Math.min(1, u * 9) * Math.pow(1 - u, 0.5),
          }),
        ),
      ],
      { loud: -25 },
    ],
    [
      "keys",
      "Keys",
      "jingle car home",
      1,
      (r) =>
        Array.from({ length: 19 }, () => {
          const k = 0.8 + r() * 0.5;
          return L(
            r() * 0.78,
            0.2,
            0.35 + r() * 0.65,
            sndStruck(
              [
                [3900 * k, 1, 0.022],
                [5750 * k, 0.9, 0.018],
                [8200 * k, 0.6, 0.012],
              ],
              { n: 0.25, nf: 7000, nd: 0.001 },
            ),
            r() * 1.2 - 0.6,
          );
        }),
      { loud: -25 },
    ],
    [
      "scissors",
      "Scissors",
      "cut paper hair",
      0.7,
      () =>
        [0, 0.34].flatMap((t) => [
          L(t, 0.14, 1, sndPuff({ f: 4200, f2: 6800, q: 1.6, env: (u) => u ** 1.3 })),
          L(
            t + 0.14,
            0.12,
            0.9,
            sndStruck(
              [
                [3300, 1, 0.016],
                [5900, 0.8, 0.012],
                [8700, 0.5, 0.008],
              ],
              { n: 0.7, nf: 5200, nd: 0.002 },
            ),
          ),
        ]),
      { loud: -25 },
    ],
    [
      "vibrate",
      "Phone vibrating",
      "call table buzz",
      1.4,
      () =>
        [0, 0.75].flatMap((t) => [
          L(
            t,
            0.55,
            1,
            sndNote({ s: "saw", f: 168, lp: 900, trem: 0.25, tr: 31, a: 0.02, z: 0.03 }),
          ),
          L(
            t,
            0.55,
            0.35,
            sndTeeth({
              rate: 168,
              f: 1500,
              d: 0.0015,
              env: (u) => Math.min(1, u * 20) * Math.min(1, (1 - u) * 15),
            }),
          ),
        ]),
      { loud: -25 },
    ],
    [
      "match",
      "Match lit",
      "fire candle strike",
      1.3,
      () => [
        L(0, 0.2, 0.8, sndPuff({ f: 3000, f2: 5000, q: 0.8, env: (u) => Math.sin(Math.PI * u) })),
        L(0.17, 1.1, 1, sndPuff({ f: 1800, f2: 650, q: 0.4, a: 0.05, d: 0.28 })),
        L(0.2, 1, 0.4, sndBits({ rate: 90, f: [1400, 5200], d: 0.002, env: (u) => 1 - u })),
      ],
    ],
    [
      "spray",
      "Spray",
      "bottle clean perfume",
      0.5,
      () => [
        L(0, 0.05, 0.3, sndStruck([[900, 1, 0.006]], { n: 0.8 })),
        L(
          0.03,
          0.4,
          1,
          sndPuff({ f: 5600, q: 0.45, env: (u) => Math.min(1, u * 12) * Math.pow(1 - u, 1.1) }),
        ),
      ],
      { loud: -25 },
    ],
    [
      "drawer",
      "Drawer",
      "slide kitchen cabinet",
      1,
      () => [
        L(
          0,
          0.75,
          1,
          sndPuff({ f: 420, f2: 760, q: 0.7, env: (u) => Math.sin(Math.PI * Math.pow(u, 1.4)) }),
        ),
        L(
          0,
          0.75,
          0.5,
          sndTeeth({
            rate: (u) => 30 + 40 * u,
            f: 1300,
            d: 0.003,
            env: (u) => Math.sin(Math.PI * u),
          }),
        ),
        L(
          0.74,
          0.24,
          1,
          sndStruck(
            [
              [190, 1, 0.03],
              [430, 0.8, 0.02],
              [1250, 0.4, 0.01],
            ],
            { n: 0.8, nf: 1400 },
          ),
        ),
      ],
      { verb: [0.4, 0.07, 3000, 0.8] },
    ],
    [
      "applause",
      "Applause",
      "clapping crowd hands",
      3.2,
      (r) =>
        Array.from({ length: 230 }, () =>
          L(
            Math.pow(r(), 0.85) * 2.9,
            0.06,
            0.25 + 0.75 * r() * r(),
            sndPuff({ f: 900 + r() * 1500, q: 1.1, d: 0.007 + r() * 0.009 }),
            r() * 1.8 - 0.9,
          ),
        ),
      { verb: [1, 0.22, 5000, 1.3], in: 0.15, out: 0.9, loud: -20 },
    ],
  ]);
  /* Places: twelve seconds that join end to start. */
  const sndPlace = (id, name, tags, loud, lay, o = {}) => [
      id,
      name,
      tags,
      12,
      lay,
      { loud, loop: true, peak: -3, ...o },
    ],
    P13 = (g, f, e = 0) => [0, 13, g, f, e];
  const sndBed0 =
    (o) =>
    ({ n, r }) => {
      const a = new SndF(),
        b = new SndF(),
        d = sndDrift(r, o.hz ?? 0.4);
      return (t) => {
        const k = d(t);
        let s = o.hp
          ? a.hp(b.lp(n(), sndGlide(o.f, o.f2 ?? o.f, k), o.q ?? 0.7), o.hp)
          : b.lp(n(), sndGlide(o.f, o.f2 ?? o.f, k), o.q ?? 0.7);
        return s * (1 - (o.sway ?? 0.3) * (1 - k));
      };
    };
  /** Talk-like noise of a room: voices' pitch and mouth sounds without a single word. */
  const sndMurmur =
    (o = {}) =>
    ({ c, r }) => {
      const V = Array.from({ length: o.many ?? 7 }, (_, i) => ({
        w: sndOsc("saw", r()),
        f: (i % 2 ? 190 : 112) * (0.85 + r() * 0.35),
        a: new SndF(),
        b: new SndF(),
        d: sndDrift(r, 2.6 + r() * 2),
        m: sndDrift(r, 3.4 + r() * 1.6),
        p: sndDrift(r, 1.1),
        q: sndDrift(r, 0.35 + r() * 0.2),
        g: 0.5 + 0.5 * (c ? r() : 1 - r()),
      }));
      return (t) => {
        let s = 0;
        for (const v of V) {
          const on = clamp((v.q(t) - 0.35) * 4, 0, 1);
          if (on <= 0) {
            v.w(v.f);
            continue;
          }
          const x = v.w(v.f * (0.88 + 0.28 * v.p(t))),
            m = v.m(t);
          s +=
            (v.a.bp(x, 320 + 480 * m, 4) * 1.3 + v.b.bp(x, 950 + 1300 * v.p(t + 3), 5) * 0.7) *
            Math.pow(v.d(t), 2) *
            on *
            v.g;
        }
        return s;
      };
    };
  const sndRandomly = (r, n, f) =>
    Array.from({ length: n }, (_, i) => f(0.15 + ((i + r() * 0.8) / n) * 12.2, r, i)).flat();
  sndGroup("Places", -28, [
    sndPlace("place-room", "Quiet room", "room tone silence air", -42, () => [
      P13(1, sndBed0({ f: 320, f2: 420, sway: 0.12 })),
      P13(0.05, sndPuff({ f: 2600, q: 0.3, env: () => 1 })),
    ]),
    sndPlace("place-shop", "Shop hum", "store fridge light", -32, (r) => [
      P13(0.8, sndBed0({ f: 260, f2: 340, sway: 0.15 })),
      P13(0.16, sndNote({ s: "saw", f: 100, lp: 420, a: 0.01 })),
      P13(0.05, sndNote({ f: 200.6, a: 0.01 })),
      P13(0.35, sndMurmur({ many: 3 })),
      ...sndRandomly(r, 4, (t) => [
        L(
          t,
          0.5,
          0.12,
          sndStruck([
            [2600 + r() * 900, 1, 0.03],
            [4700, 0.5, 0.02],
          ]),
          r() - 0.5,
        ),
      ]),
    ]),
    sndPlace(
      "place-street",
      "City street",
      "traffic cars town",
      -25,
      (r) => [
        P13(1, sndBed0({ f: 260, f2: 620, hz: 0.3, sway: 0.5 })),
        P13(0.16, sndBed0({ f: 2600, hp: 700, hz: 0.5, sway: 0.6 })),
        ...sndRandomly(r, 4, (t, q, i) => [
          L(
            Math.min(t, 9.2),
            3.6,
            1.3,
            sndAir({
              at: 0.5,
              lo: 150,
              hi: 900,
              q: 0.5,
              low: 1,
              air: 0.05,
              rise: 2.4,
              fall: 2.2,
              tone: [92 + q() * 30, 70, 420, 0.35],
              pan: i % 2 ? 1 : -1,
            }),
          ),
        ]),
        ...sndRandomly(r, 1, () => [
          L(
            6.1,
            0.35,
            0.2,
            sndNote({ s: "sq", f: 392, two: 1.26, lp: 1600, a: 0.02, z: 0.06 }),
            0.6,
          ),
        ]),
      ],
      { verb: [0.8, 0.1, 3000, 1.4] },
    ),
    sndPlace("place-rain", "Rain", "weather drops window", -27, () => [
      P13(1, sndBits({ rate: 3600, f: [1800, 8800], d: 0.0009, q: 0.9, rare: 3 })),
      P13(0.28, sndBed0({ f: 6500, hp: 900, sway: 0.25, hz: 0.5 })),
      P13(0.35, sndDrops({ rate: 16, f: [700, 2600], d: 0.012 })),
    ]),
    sndPlace("place-roof", "Heavy rain on a roof", "storm tin", -24, () => [
      P13(1, sndBits({ rate: 2400, f: [380, 2600], d: 0.0026, q: 0.9, rare: 2.2 })),
      P13(0.5, sndBed0({ f: 3800, hp: 300, sway: 0.3, hz: 0.6 })),
      P13(0.35, sndBits({ rate: 190, f: [240, 560], d: 0.012, q: 3 })),
    ]),
    sndPlace(
      "place-storm",
      "Thunderstorm",
      "rain thunder lightning",
      -23,
      () => [
        P13(0.55, sndBits({ rate: 3200, f: [1300, 7200], d: 0.0011, q: 0.9 })),
        P13(0.28, sndBed0({ f: 4200, hp: 400, sway: 0.45 })),
        ...[
          [1.2, 5, 1.6],
          [6.7, 5.6, 2.4],
        ].map(([t, d, g]) =>
          L(t, d, g, ({ n, r }) => {
            const f = new SndF(),
              k = sndDrift(r, 5);
            return (q) =>
              f.lp(n(), 70 + 420 * Math.exp(-q / 0.9), 0.8) *
              (0.2 + k(q)) *
              Math.min(1, q / 0.06) *
              Math.exp(-q / 1.4) *
              2;
          }),
        ),
      ],
      { verb: [2, 0.12, 2000, 1.8] },
    ),
    sndPlace("place-wind", "Wind", "weather cold mountain", -27, () => [
      P13(1, ({ n, r }) => {
        const a = new SndF(),
          b = new SndF(),
          d = sndDrift(r, 0.45),
          e = sndDrift(r, 1.3);
        return (t) => {
          const k = d(t) * 0.75 + e(t) * 0.25;
          return (
            a.bp(n(), 220 + 620 * k, 2.2) * (0.25 + k) + b.bp(n(), 640 + 900 * k, 7) * k * k * 0.5
          );
        };
      }),
    ]),
    sndPlace("place-sea", "Sea", "waves beach water", -25, () => [
      P13(0.3, sndBed0({ f: 500, f2: 900, sway: 0.3 })),
      ...[
        [0, 6.2],
        [4.3, 6.4],
        [7.4, 5.6],
      ].map(([t, d], i) =>
        L(t, d, 1, ({ n, c }) => {
          const f = new SndF(),
            h = new SndF();
          return (q) => {
            const u = clamp(q / d + (c ? 0.02 : 0) * (i % 2 ? 1 : -1), 0, 1),
              e =
                u < 0.42
                  ? Math.pow(u / 0.42, 2.2)
                  : Math.pow(Math.max(0, 1 - (u - 0.42) / 0.58), 1.7);
            return (f.lp(n(), 400 + 4200 * e, 0.6) * 0.9 + h.hp(n(), 3600) * 0.22 * e) * e;
          };
        }),
      ),
    ]),
    sndPlace("place-stream", "Stream", "river brook water nature", -27, () => [
      P13(1, sndDrops({ rate: 110, f: [340, 2400], d: 0.017, up: 5 })),
      P13(0.22, sndBed0({ f: 3800, hp: 500, sway: 0.3, hz: 1 })),
    ]),
    sndPlace("place-fire", "Fireplace", "crackle warm wood", -27, () => [
      P13(0.9, sndBits({ rate: 26, f: [900, 5600], d: 0.0026, q: 1.1, rare: 3.4 })),
      P13(0.45, sndBed0({ f: 180, f2: 420, hz: 2.2, sway: 0.6 })),
      P13(0.06, sndBits({ rate: 420, f: [2400, 8000], d: 0.0008 })),
    ]),
    sndPlace(
      "place-forest",
      "Forest birds",
      "nature morning park",
      -29,
      (r) => [
        P13(0.3, sndBed0({ f: 900, f2: 1700, hp: 150, hz: 0.35, sway: 0.5 })),
        ...sndRandomly(r, 13, (t, q, i) => {
          const e = q() * 1.6 - 0.8,
            k = i % 4,
            f = [2900, 3900, 2300, 4700][k] * (0.94 + q() * 0.12),
            g = 0.18 + q() * 0.34;
          return k === 0
            ? [0, 0.11, 0.22].map((d) =>
                L(
                  t + d,
                  0.09,
                  g,
                  sndNote({ f, f2: f * 1.35, env: (u) => Math.sin(Math.PI * u) }),
                  e,
                ),
              )
            : k === 1
              ? Array.from({ length: 7 }, (_, j) =>
                  L(
                    t + j * 0.055,
                    0.04,
                    g * 0.8,
                    sndNote({ f: f * 1.1, f2: f * 0.9, env: (u) => Math.sin(Math.PI * u) }),
                    e,
                  ),
                )
              : k === 2
                ? [
                    L(
                      t,
                      0.24,
                      g,
                      sndNote({ f: f * 1.2, f2: f, env: (u) => Math.sin(Math.PI * u) }),
                      e,
                    ),
                    L(
                      t + 0.3,
                      0.34,
                      g,
                      sndNote({ f: f * 0.94, f2: f * 0.86, env: (u) => Math.sin(Math.PI * u) }),
                      e,
                    ),
                  ]
                : [
                    L(
                      t,
                      0.5,
                      g * 0.7,
                      sndNote({ f, vib: 0.06, vr: 24, env: (u) => Math.sin(Math.PI * u) }),
                      e,
                    ),
                  ];
        }),
      ],
      { verb: [1.4, 0.16, 6000, 1.6] },
    ),
    sndPlace("place-night", "Summer night", "crickets insects garden", -31, () => [
      P13(0.35, sndBed0({ f: 420, f2: 700, sway: 0.2 })),
      ...[
        [4350, 19, 1.4, -0.5],
        [4720, 23, 1.05, 0.55],
        [3980, 16, 1.9, 0.1],
      ].map(([f, tr, per, e]) =>
        P13(
          0.2,
          ({}) => {
            const w = sndOsc();
            return (t) => {
              const x = (t % per) / per;
              return x < 0.5
                ? w(f) * Math.max(0, Math.sin(SND_TAU * tr * t)) * Math.sin(Math.PI * x * 2)
                : (w(f), 0);
            };
          },
          e,
        ),
      ),
    ]),
    sndPlace(
      "place-cafe",
      "Café",
      "people talk cups restaurant",
      -25,
      (r) => [
        P13(1, sndMurmur({ many: 11 })),
        P13(0.1, sndBed0({ f: 700, sway: 0.2 })),
        ...sndRandomly(r, 9, (t, q) => {
          const k = 0.9 + q() * 0.3;
          return [
            L(
              t,
              0.35,
              0.03 + q() * 0.07,
              sndStruck(
                [
                  [2300 * k, 1, 0.04],
                  [3950 * k, 0.8, 0.03],
                  [6200 * k, 0.4, 0.02],
                ],
                { n: 0.3 },
              ),
              q() * 1.6 - 0.8,
            ),
          ];
        }),
      ],
      { verb: [0.9, 0.35, 4000, 1.3] },
    ),
    sndPlace(
      "place-market",
      "Market hall",
      "crowd people busy",
      -24,
      (r) => [
        P13(1, sndMurmur({ many: 18 })),
        P13(0.16, sndBed0({ f: 1400, hp: 150, sway: 0.3 })),
        ...sndRandomly(r, 6, (t, q) => [
          L(
            t,
            0.3,
            0.14,
            sndStruck(
              [
                [210 + q() * 120, 1, 0.04],
                [520, 0.6, 0.02],
              ],
              { n: 0.7, nf: 1500 },
            ),
            q() * 1.6 - 0.8,
          ),
        ]),
      ],
      { verb: [1.9, 0.5, 3000, 1.8] },
    ),
    sndPlace(
      "place-office",
      "Office",
      "keyboard computer work",
      -33,
      (r) => [
        P13(0.9, sndBed0({ f: 300, f2: 380, sway: 0.1 })),
        P13(0.14, sndMurmur({ many: 2 })),
        ...sndRandomly(r, 46, (t, q) => [
          L(
            t,
            0.04,
            0.03 + q() * 0.05,
            sndStruck(
              [
                [1900 + q() * 500, 1, 0.004],
                [430, 0.6, 0.009],
              ],
              { n: 1, nf: 3000, nd: 0.003 },
            ),
            q() < 0.5 ? -0.5 : 0.6,
          ),
        ]),
      ],
      { verb: [0.5, 0.15, 3500, 1] },
    ),
    sndPlace(
      "place-train",
      "Train",
      "rails ride travel inside",
      -25,
      () => [
        P13(1, sndBed0({ f: 190, f2: 330, hz: 0.8, sway: 0.3 })),
        P13(0.14, sndBed0({ f: 1700, hp: 400, hz: 0.6, sway: 0.4 })),
        ...Array.from({ length: 11 }, (_, i) =>
          [0, 0.17].map((d, j) =>
            L(
              0.2 + i * 1.2 + d,
              0.3,
              j ? 0.9 : 1.1,
              sndThump({ f0: 130, f1: 72, drop: 0.02, d: 0.045, click: 0.7, cf: 1500, cd: 0.012 }),
              0.15,
            ),
          ),
        ).flat(),
      ],
      { verb: [0.5, 0.12, 1800, 1] },
    ),
    sndPlace("place-plane", "Plane cabin", "flight travel engine", -26, () => [
      P13(1, sndBed0({ f: 420, f2: 480, sway: 0.08 })),
      P13(0.3, sndBed0({ f: 2200, hp: 500, sway: 0.1 })),
      P13(0.08, sndNote({ f: 118, a: 0.01 })),
      P13(0.07, sndNote({ f: 120.5, a: 0.01 })),
    ]),
    sndPlace(
      "place-warehouse",
      "Warehouse",
      "hall big work echo",
      -30,
      (r) => [
        P13(0.8, sndBed0({ f: 180, f2: 260, sway: 0.2 })),
        P13(0.05, sndNote({ s: "saw", f: 50, lp: 260, a: 0.01 })),
        ...sndRandomly(r, 5, (t, q, i) => [
          L(
            t,
            0.6,
            0.16 + q() * 0.14,
            i % 2
              ? sndStruck(
                  [
                    [310 + q() * 200, 1, 0.1],
                    [880, 0.7, 0.08],
                    [1740, 0.4, 0.05],
                  ],
                  { n: 0.6 },
                )
              : sndThump({ f0: 120, f1: 65, drop: 0.02, d: 0.06, click: 0.4, cf: 1500 }),
            q() * 1.4 - 0.7,
          ),
        ]),
      ],
      { verb: [3, 0.6, 2400, 2] },
    ),
    sndPlace(
      "place-under",
      "Under water",
      "dive deep sea",
      -28,
      () => [
        P13(1, sndBed0({ f: 130, f2: 300, hz: 0.3, sway: 0.4 })),
        P13(0.35, sndDrops({ rate: 7, f: [180, 720], d: 0.03, up: 5 })),
      ],
      { verb: [1.6, 0.2, 700, 1.5] },
    ),
  ]);
  sndGroup("Tones", -23, [
    [
      "tone-test",
      "Test tone, 1 kHz",
      "level check",
      5,
      () => [L(0, 5, 1, sndNote({ f: 1000, a: 0.005 }))],
      { in: 0.005, loud: -23 },
    ],
    [
      "tone-beep",
      "Bleep",
      "censor cover word",
      1,
      () => [L(0, 1, 1, sndNote({ f: 1000, a: 0.002, z: 0.003 }))],
      { loud: -18, out: 0.004, in: 0.003 },
    ],
    [
      "tone-a",
      "Tuning note, A",
      "440 music",
      3,
      () => [L(0, 3, 1, sndNote({ f: 440, a: 0.01, z: 0.05 }))],
    ],
    [
      "tone-low",
      "Low test tone",
      "subwoofer 50 hz",
      4,
      () => [L(0, 4, 1, sndNote({ f: 50, a: 0.02, z: 0.05 }))],
    ],
    [
      "tone-sweep",
      "Sweep, low to high",
      "20 hz 20 khz speaker test",
      8,
      () => [L(0, 8, 1, sndNote({ f: 20, f2: 20000, a: 0.02, z: 0.02 }))],
    ],
    [
      "tone-pink",
      "Pink noise",
      "speaker test level",
      6,
      () => [
        L(0, 6, 1, ({ n }) => {
          let a = 0,
            b = 0,
            c = 0;
          return () => {
            const w = n();
            a = 0.99765 * a + w * 0.099046;
            b = 0.963 * b + w * 0.2965164;
            c = 0.57 * c + w * 1.0526913;
            return (a + b + c + w * 0.1848) * 0.2;
          };
        }),
      ],
      { in: 0.01 },
    ],
    [
      "tone-white",
      "White noise",
      "hiss test",
      6,
      () => [L(0, 6, 1, ({ n }) => n)],
      { in: 0.01, loud: -27 },
    ],
    [
      "tone-count",
      "Countdown, 3 2 1 go",
      "race start beep",
      3.7,
      () => [
        ...[0, 1, 2].map((t) => L(t, 0.14, 0.8, sndNote({ f: 660, a: 0.003 }))),
        L(3, 0.6, 1, sndNote({ f: 1320, a: 0.003, z: 0.05 })),
      ],
    ],
    [
      "tone-two",
      "Two-tone pip",
      "sync leader film",
      0.1,
      () => [L(0, 0.1, 1, sndNote({ f: 1000, a: 0.001, z: 0.002 }))],
      { out: 0.002 },
    ],
    ["tone-silence", "Silence", "quiet empty gap", 2, () => []],
  ]);
}

/* ══ 5. Music: instruments, a band that plays chords, and a mixing desk of its own ══ */
/** Instruments: (hertz, seconds held) gives one ear, or two for wide ones. */
const SND_PLAY = {
  piano: (f, d) => {
    const P = [];
    for (let n = 1; n <= 16; n++) {
      const fn = f * n * Math.sqrt(1 + 0.0004 * n * n);
      if (fn > 13000) break;
      P.push([
        fn,
        (Math.abs(Math.sin((n * Math.PI) / 7.3)) + 0.12) / Math.pow(n, 1.15 + f / 2200),
        (1.9 * Math.pow(220 / f, 0.45)) / (1 + 0.3 * n),
      ]);
    }
    const k = Math.min(1.6, d + 0.9);
    return sndMono("pi" + f, k, ({ n, r }) => {
      const h = new SndF(),
        V = P.map(([w, a, s]) => [SND_TAU * w, SND_TAU * w * 1.0009, a, s, r() * 0.5]);
      return (t) => {
        let s = 0;
        const off = t > d ? Math.exp(-(t - d) / 0.12) : 1;
        for (const [w, w2, a, q, p] of V)
          s +=
            a *
            (0.72 * Math.exp(-t / (q * 0.55)) * Math.sin(w * t + p) +
              0.4 * Math.exp(-t / (q * 1.5)) * Math.sin(w2 * t));
        return s * off + h.bp(n(), 1100, 0.7) * 0.22 * Math.exp(-t / 0.009);
      };
    });
  },
  felt: (f, d) => {
    const k = Math.min(2.2, d + 1);
    return sndMono("fe" + f, k, ({ n }) => {
      const h = new SndF(),
        P = [
          [1, 1, 1.3],
          [2, 0.3, 0.7],
          [3, 0.12, 0.45],
          [4, 0.05, 0.3],
          [5, 0.025, 0.2],
        ].map(([m, a, s]) => [
          SND_TAU * f * m * (1 + 0.0002 * m * m),
          a,
          s * Math.pow(220 / f, 0.35),
        ]);
      return (t) => {
        let s = 0;
        for (const [w, a, q] of P) s += a * Math.exp(-t / q) * Math.sin(w * t);
        return (
          s * Math.min(1, t / 0.008) * (t > d ? Math.exp(-(t - d) / 0.2) : 1) +
          h.lp(n(), 500, 0.7) * 0.14 * Math.exp(-t / 0.03)
        );
      };
    });
  },
  ep: (f, d) =>
    sndMono("ep" + f, d + 0.35, () => {
      let a = 0,
        b = 0,
        c = 0;
      return (t) => {
        a += f / SND_SR;
        b += f / SND_SR;
        c += (f * 14) / SND_SR;
        const i = (f < 500 ? 1.5 : 0.9) * Math.exp(-t / 0.35) + 0.35;
        return (
          Math.sin(
            SND_TAU * a +
              i * Math.sin(SND_TAU * b) +
              0.22 * Math.exp(-t / 0.05) * Math.sin(SND_TAU * c),
          ) *
          sndAD(t, 0.003, 1.1) *
          (t > d ? Math.exp(-(t - d) / 0.07) : 1)
        );
      };
    }),
  organ: (f, d) =>
    sndMono("or" + f, d + 0.06, ({ n }) => {
      const W = [
        [0.5, 0.5],
        [1, 1],
        [1.5, 0.35],
        [2, 0.55],
        [3, 0.3],
        [4, 0.2],
      ].map(([m, a]) => [f * m, a]);
      return (t) => {
        let s = 0;
        const v = 1 + (0.0035 * Math.sin(SND_TAU * 6.1 * t)) / 1;
        for (const [w, a] of W)
          s += a * Math.sin(SND_TAU * w * t + 0.0035 * w * Math.sin(SND_TAU * 6.1 * t) * 0.16);
        return (
          (s * v + n() * 0.4 * Math.exp(-t / 0.002)) *
          Math.min(1, t / 0.005) *
          (t > d ? Math.exp(-(t - d) / 0.015) : 1) *
          (1 + 0.1 * Math.sin(SND_TAU * 6.1 * t))
        );
      };
    }),
  stab: (f, d) =>
    [0, 1].map((c) =>
      sndMono("sb" + f + c, d + 0.25, ({ r }) => {
        const V = [-9, -5, -1.5, 2, 5.5, 9].map((q) => [
            sndOsc("saw", r()),
            f * Math.pow(2, (q * (c ? 1 : -1.07)) / 1200),
          ]),
          l = new SndF();
        return (t) => {
          let s = 0;
          for (const [w, h] of V) s += w(h);
          return (
            l.lp(s / 6, 700 + 5200 * Math.exp(-t / 0.11), 0.9) *
            Math.min(1, t / 0.003) *
            (t > d ? Math.exp(-(t - d) / 0.06) : 1)
          );
        };
      }),
    ),
  super: (f, d) =>
    [0, 1].map((c) =>
      sndMono("su" + f + c, d + 0.4, ({ r }) => {
        const V = [-14, -8, -3, 1, 6, 11, 16].map((q) => [
            sndOsc("saw", r()),
            f * Math.pow(2, (q * (c ? 1 : -1.05)) / 1200),
          ]),
          l = new SndF(),
          h = new SndF();
        return (t) => {
          let s = 0;
          for (const [w, q] of V) s += w(q);
          return (
            h.hp(l.lp(s / 7, 6500, 0.7), f * 0.8) *
            Math.min(1, t / 0.012) *
            (t > d ? Math.exp(-(t - d) / 0.12) : 1)
          );
        };
      }),
    ),
  pad: (f, d) =>
    [0, 1].map((c) =>
      sndMono("pa" + f + c, d + 0.9, ({ r }) => {
        const V = [-7, 0, 6].map((q) => [
            sndOsc("saw", r()),
            f * Math.pow(2, (q * (c ? 1 : -1)) / 1200),
          ]),
          l = new SndF();
        return (t) => {
          let s = 0;
          for (const [w, q] of V) s += w(q);
          return (
            l.lp(s / 3, 900 + 500 * Math.sin(1.1 * t + c), 0.7) *
            Math.min(1, t / Math.min(0.45, d * 0.4)) *
            (t > d ? Math.exp(-(t - d) / 0.28) : 1)
          );
        };
      }),
    ),
  air: (f, d) =>
    [0, 1].map((c) =>
      sndMono("ai" + f + c, d + 1.2, ({ r, n }) => {
        const a = sndOsc("tri", r()),
          b = sndOsc("sin", r()),
          e = sndOsc("sin", r()),
          g = new SndF();
        return (t) =>
          (a(f * (c ? 1.003 : 0.997)) * 0.5 +
            b(f * 2.004) * 0.2 * (0.6 + 0.4 * Math.sin(0.9 * t + c * 2)) +
            e(f * 0.5) * 0.3 +
            g.bp(n(), f * 3, 6) * 0.16) *
          Math.min(1, t / Math.min(0.9, d * 0.5)) *
          (t > d ? Math.exp(-(t - d) / 0.4) : 1);
      }),
    ),
  strings: (f, d) =>
    [0, 1].map((c) =>
      sndMono("st" + f + c, d + 0.45, ({ r }) => {
        const V = [0, 1, 2].map((i) => [
            sndOsc("saw", r()),
            f * (1 + (i - 1) * 0.003 * (c ? 1 : -1)),
            4.8 + r() * 1.2,
            r() * 6,
          ]),
          l = new SndF(),
          p = new SndF();
        return (t) => {
          let s = 0;
          for (const [w, q, v, h] of V)
            s += w(q * (1 + 0.0035 * Math.min(1, t * 2) * Math.sin(SND_TAU * v * t + h)));
          s /= 3;
          return (
            (l.lp(s, 3000, 0.7) + p.bp(s, 1300, 1.5) * 0.4) *
            Math.min(1, t / Math.min(0.16, d * 0.35)) *
            (t > d ? Math.exp(-(t - d) / 0.13) : 1)
          );
        };
      }),
    ),
  short: (f, d) => SND_PLAY.strings(f, Math.min(0.16, d)),
  brass: (f, d) =>
    [0, 1].map((c) =>
      sndMono("bs" + f + c, d + 0.15, ({ r }) => {
        const V = [-4, 0, 5].map((q) => [
            sndOsc("saw", r()),
            f * Math.pow(2, (q * (c ? 1 : -1)) / 1200),
          ]),
          l = new SndF();
        return (t) => {
          let s = 0;
          for (const [w, q] of V) s += w(q * (1 - 0.02 * Math.exp(-t / 0.025)));
          return (
            Math.tanh(
              l.lp(
                s / 3,
                f * 1.5 + 3200 * Math.min(1, t / 0.05) * (0.45 + 0.55 * Math.exp(-t / 0.25)),
                0.9,
              ) * 1.4,
            ) *
            Math.min(1, t / 0.018) *
            (t > d ? Math.exp(-(t - d) / 0.05) : 1)
          );
        };
      }),
    ),
  string: (f, d, o = {}) => {
    const k = Math.min(2.4, d + (o.ring ?? 0.5)),
      N = Math.ceil(k * SND_SR),
      x = new Float32Array(N),
      D = SND_SR / f - 0.5,
      n = Math.floor(D),
      fr = D - n,
      B = new Float32Array(n + 1),
      r = sndRng("ks" + f),
      q = new SndF(),
      ex = o.bright ?? 4200;
    let m = 0,
      last = 0;
    for (let i = 0; i <= n; i++) B[i] = q.lp(r() * 2 - 1, ex);
    const pk = Math.max(1, Math.floor(n * (o.pick ?? 0.13))),
      C = B.slice();
    for (let i = 0; i <= n; i++) B[i] = C[i] - C[(i + pk) % (n + 1)] * 0.9;
    const g = Math.pow(0.001, 1 / (f * (o.t ?? 2.4)));
    let p = 0,
      off = 1;
    const bd = new SndF(),
      bd2 = new SndF();
    for (let i = 0; i < N; i++) {
      const a = B[p],
        b = B[(p + 1) % (n + 1)],
        v = a + (b - a) * fr,
        y = (v * (o.tone ?? 0.6) + last * (1 - (o.tone ?? 0.6))) * g;
      last = v;
      B[p] = y;
      if (++p > n) p = 0;
      if (i > d * SND_SR) off *= 0.9994;
      const s = v * off;
      x[i] = s + bd.bp(s, 110, 1.5) * (o.body ?? 0.5) + bd2.bp(s, 230, 2) * (o.body ?? 0.5) * 0.6;
      const e = Math.abs(x[i]);
      if (e > m) m = e;
    }
    for (let i = 0; i < N; i++) x[i] = (x[i] / m) * (i > N - 800 ? (N - i) / 800 : 1);
    return x;
  },
  steel: (f, d) => SND_PLAY.string(f, d, { bright: 8000, tone: 0.72, t: 2.6, pick: 0.11 }),
  nylon: (f, d) => SND_PLAY.string(f, d, { bright: 2600, tone: 0.55, t: 2, pick: 0.2, body: 0.8 }),
  harp: (f, d) =>
    SND_PLAY.string(f, d + 0.6, {
      bright: 3800,
      tone: 0.6,
      t: 2.6,
      pick: 0.4,
      body: 0.3,
      ring: 0.9,
    }),
  muted: (f, d) =>
    SND_PLAY.string(f, Math.min(d, 0.07), {
      bright: 7000,
      tone: 0.75,
      t: 1.2,
      pick: 0.09,
      ring: 0.06,
    }),
  funk: (f, d) =>
    SND_PLAY.string(f, Math.min(d, 0.16), {
      bright: 9000,
      tone: 0.82,
      t: 1.6,
      pick: 0.07,
      ring: 0.08,
      body: 0.1,
    }),
  pluck: (f, d) =>
    [0, 1].map((c) =>
      sndMono("pk" + f + c, 0.5, ({ r }) => {
        const a = sndOsc("saw", r()),
          b = sndOsc("sq", r()),
          l = new SndF();
        return (t) =>
          l.lp(
            a(f * (c ? 1.004 : 0.996)) * 0.6 + b(f) * 0.35,
            f + 4200 * Math.exp(-t / 0.045),
            1.6,
          ) * sndAD(t, 0.002, 0.13);
      }),
    ),
  marimba: (f) =>
    sndMono(
      "ma" + f,
      0.7,
      sndStruck(
        [
          [f, 1, 0.26 * Math.pow(300 / f, 0.5)],
          [f * 3.93, 0.3, 0.06],
          [f * 9.2, 0.1, 0.02],
        ],
        { n: 0.16, nf: 1600, nd: 0.004, ph: 0 },
      ),
    ),
  bell: (f) =>
    sndMono(
      "be" + f,
      1.6,
      sndStruck(
        [
          [f, 1, 0.6],
          [f * 2.76, 0.35, 0.28],
          [f * 5.4, 0.16, 0.12],
          [f * 8.9, 0.06, 0.05],
        ],
        { ph: 0 },
      ),
    ),
  box: (f) =>
    sndMono(
      "bo" + f,
      1.2,
      sndStruck(
        [
          [f, 1, 0.42],
          [f * 2, 0.2, 0.25],
          [f * 5.95, 0.22, 0.09],
          [f * 10.2, 0.08, 0.03],
        ],
        { n: 0.12, nf: 5200, nd: 0.002, ph: 0 },
      ),
    ),
  vibes: (f, d) =>
    sndMono(
      "vi" + f,
      Math.min(2, d + 0.7),
      ({}) =>
        (t) =>
          (Math.sin(SND_TAU * f * t) * Math.exp(-t / 0.9) +
            0.22 * Math.sin(SND_TAU * f * 4 * t) * Math.exp(-t / 0.16) +
            0.06 * Math.sin(SND_TAU * f * 9.9 * t) * Math.exp(-t / 0.04)) *
          (1 - 0.22 * (0.5 + 0.5 * Math.sin(SND_TAU * 5.2 * t))) *
          Math.min(1, t / 0.002),
    ),
  lead: (f, d) =>
    [0, 1].map((c) =>
      sndMono("le" + f + c, d + 0.15, ({ r }) => {
        const a = sndOsc("saw", r()),
          b = sndOsc("sq", r()),
          l = new SndF();
        return (t) => {
          const v =
            1 + 0.006 * Math.min(1, Math.max(0, t - 0.18) * 4) * Math.sin(SND_TAU * 5.4 * t);
          return (
            l.lp(
              a(f * v * (c ? 1.003 : 0.997)) * 0.6 + b(f * v * 1.001, 0.42) * 0.3,
              2600 + 1800 * Math.exp(-t / 0.1),
              1,
            ) *
            Math.min(1, t / 0.008) *
            (t > d ? Math.exp(-(t - d) / 0.05) : 1)
          );
        };
      }),
    ),
  soft: (f, d) =>
    sndMono("so" + f, d + 0.2, ({ n }) => {
      const g = new SndF();
      return (t) => {
        const v =
          0.005 * f * Math.min(1, Math.max(0, t - 0.15) * 3) * Math.sin(SND_TAU * 5 * t) * 0.03;
        return (
          (Math.sin(SND_TAU * f * t + v * 6) +
            0.16 * Math.sin(SND_TAU * 2 * f * t) +
            0.07 * Math.sin(SND_TAU * 3 * f * t) +
            g.bp(n(), f * 2, 5) * 0.07) *
          Math.min(1, t / 0.03) *
          (t > d ? Math.exp(-(t - d) / 0.07) : 1)
        );
      };
    }),
  chip: (f, d) =>
    sndMono("ch" + f, d + 0.03, () => {
      const a = sndOsc("sq");
      return (t) => a(f, 0.25) * Math.exp(-t / 0.5) * (t > d ? Math.max(0, 1 - (t - d) / 0.02) : 1);
    }),
  steelpan: (f) =>
    sndMono(
      "sp" + f,
      0.9,
      sndStruck(
        [
          [f, 1, 0.3],
          [f * 2.003, 0.7, 0.22],
          [f * 3.01, 0.25, 0.12],
          [f * 4.02, 0.16, 0.07],
        ],
        { soft: 0.004, ph: 0, n: 0.08 },
      ),
    ),
  reed: (f, d) =>
    [0, 1].map((c) =>
      sndMono("re" + f + c, d + 0.08, ({ r }) => {
        const a = sndOsc("sq", r()),
          b = sndOsc("sq", r()),
          l = new SndF(),
          p = new SndF();
        return (t) => {
          const s = a(f, 0.3) * 0.5 + b(f * (c ? 1.006 : 0.9945), 0.34) * 0.5;
          return (
            (l.lp(s, 3200, 0.7) * 0.7 + p.bp(s, 1500, 1.2) * 0.5) *
            Math.min(1, t / 0.03) *
            (t > d ? Math.exp(-(t - d) / 0.025) : 1)
          );
        };
      }),
    ),
  // basses
  sub: (f, d) =>
    sndMono("bu" + f, d + 0.05, () => {
      const a = sndOsc();
      return (t) =>
        Math.tanh(a(f) * 1.5) * Math.min(1, t / 0.006) * (t > d ? Math.exp(-(t - d) / 0.015) : 1);
    }),
  round: (f, d) =>
    sndMono("bd" + f, d + 0.08, () => {
      const a = sndOsc("tri"),
        b = sndOsc("saw"),
        l = new SndF();
      return (t) =>
        (a(f) * 0.8 + l.lp(b(f), 260 + 900 * Math.exp(-t / 0.09), 1.1) * 0.7) *
        Math.min(1, t / 0.004) *
        (t > d ? Math.exp(-(t - d) / 0.025) : 1);
    }),
  saw: (f, d) =>
    sndMono("bw" + f, d + 0.06, () => {
      const a = sndOsc("saw"),
        b = sndOsc("saw", 0.4),
        c = sndOsc(),
        l = new SndF();
      return (t) =>
        Math.tanh(
          l.lp(a(f) * 0.5 + b(f * 1.006) * 0.5, 320 + 1700 * Math.exp(-t / 0.12), 1.2) * 1.5 +
            c(f) * 0.5,
        ) *
        Math.min(1, t / 0.004) *
        (t > d ? Math.exp(-(t - d) / 0.02) : 1);
    }),
  reese: (f, d) =>
    sndMono("br" + f, d + 0.06, () => {
      const V = [0.992, 1, 1.009].map((k, i) => [sndOsc("saw", i * 0.3), f * k]),
        c = sndOsc(),
        l = new SndF();
      return (t) => {
        let s = 0;
        for (const [w, q] of V) s += w(q);
        return (
          Math.tanh(l.lp(s / 3, 480 + 380 * Math.sin(SND_TAU * 0.7 * t), 1.3) * 2 + c(f) * 0.7) *
          Math.min(1, t / 0.008) *
          (t > d ? Math.exp(-(t - d) / 0.02) : 1)
        );
      };
    }),
  long808: (f, d) =>
    sndMono("b8" + f, d + 0.1, () => {
      let p = 0;
      return (t) => {
        p += (f * (1 + 1.4 * Math.exp(-t / 0.018))) / SND_SR;
        return (
          Math.tanh(Math.sin(SND_TAU * p) * 2.2) *
          Math.exp(-t / 0.9) *
          Math.min(1, t / 0.002) *
          (t > d ? Math.exp(-(t - d) / 0.03) : 1)
        );
      };
    }),
  upright: (f, d) => {
    const x = SND_PLAY.string(f, d, {
        bright: 1300,
        tone: 0.52,
        t: 1.5,
        pick: 0.25,
        body: 1.2,
        ring: 0.12,
      }),
      N = x.length;
    for (let i = 0; i < N; i++) {
      const t = i / SND_SR;
      x[i] =
        x[i] * 0.7 +
        0.6 *
          Math.sin(SND_TAU * f * t) *
          Math.exp(-t / 0.5) *
          Math.min(1, t / 0.006) *
          (t > d ? Math.exp(-(t - d) / 0.03) : 1);
    }
    return x;
  },
  finger: (f, d) => {
    const x = SND_PLAY.string(f, d, {
        bright: 2400,
        tone: 0.6,
        t: 1.8,
        pick: 0.16,
        body: 0.6,
        ring: 0.06,
      }),
      N = x.length;
    for (let i = 0; i < N; i++) {
      const t = i / SND_SR;
      x[i] = Math.tanh(
        (x[i] * 0.8 +
          0.5 *
            Math.sin(SND_TAU * f * t) *
            Math.exp(-t / 0.7) *
            Math.min(1, t / 0.005) *
            (t > d ? Math.exp(-(t - d) / 0.02) : 1)) *
          1.3,
      );
    }
    return x;
  },
  log: (f, d) =>
    sndMono("lg" + f, Math.min(1.1, d + 0.25), () => {
      let p = 0,
        q = 0;
      return (t) => {
        const h = f * (1 + 0.9 * Math.exp(-t / 0.022));
        p += h / SND_SR;
        q += (h * 2.01) / SND_SR;
        return (
          Math.tanh(
            Math.sin(SND_TAU * p + 0.9 * Math.exp(-t / 0.07) * Math.sin(SND_TAU * q)) * 1.7,
          ) *
          sndAD(t, 0.002, 0.3) *
          (t > d ? Math.exp(-(t - d) / 0.06) : 1)
        );
      };
    }),
  acid: (f, d) =>
    sndMono("ac" + f, d + 0.05, () => {
      const a = sndOsc("saw"),
        l = new SndF();
      return (t) =>
        Math.tanh(l.lp(a(f), 240 + 1900 * Math.exp(-t / 0.075), 5) * 1.3) *
        Math.min(1, t / 0.003) *
        (t > d ? Math.exp(-(t - d) / 0.012) : 1);
    }),
  pick: (f, d) =>
    sndMono("bp" + f, Math.min(d, 0.3) + 0.1, () => {
      const a = sndOsc("sq"),
        c = sndOsc(),
        l = new SndF();
      return (t) =>
        (l.lp(a(f), 300 + 1500 * Math.exp(-t / 0.04), 1.4) * 0.7 + c(f) * 0.6) *
        sndAD(t, 0.003, 0.16);
    }),
};
const SND_CHORD = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  6: [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  9: [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  dim: [0, 3, 6],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
  11: [0, 5, 7, 10, 14],
  m11: [0, 3, 7, 10, 17],
  13: [0, 4, 10, 14, 21],
  "7b9": [0, 4, 7, 10, 13],
  5: [0, 7, 12],
};
const SND_NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 },
  SND_MODE = {
    major: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    mixo: [0, 2, 4, 5, 7, 9, 10],
    harm: [0, 2, 3, 5, 7, 8, 11],
    phryg: [0, 1, 3, 5, 7, 8, 10],
  };
/** "Am7" or "C/E" as {root, bass, tones}. */
const sndChord = (s) => {
  const m = /^([A-G])([#b]?)([^/]*)(?:\/([A-G])([#b]?))?$/.exec(s),
    pc = (n, a) => (SND_NOTE[n] + (a === "#" ? 1 : a === "b" ? 11 : 0)) % 12;
  return {
    root: pc(m[1], m[2]),
    bass: m[4] ? pc(m[4], m[5]) : pc(m[1], m[2]),
    tones: SND_CHORD[m[3]] || SND_CHORD[""],
  };
};
/** The same chord laid out close to the hand of the one before, around a middle note. */
function sndVoice(c, before, mid, wide) {
  let best = null,
    cost = 1e9;
  const T = c.tones,
    n = T.length;
  for (let inv = 0; inv < n; inv++)
    for (const o of [-24, -12, 0, 12]) {
      const v = T.map(
        (x, i) => c.root + 48 + o + (x % 12) + (i < inv ? 12 : 0) + (x >= 12 && n < 5 ? 0 : 0),
      ).sort((a, b) => a - b);
      if (wide && v.length > 2) ((v[1] += 12), v.sort((a, b) => a - b));
      const m = v.reduce((a, b) => a + b, 0) / n;
      let k = Math.abs(m - mid) * 0.8;
      if (before) v.forEach((x) => (k += Math.min(...before.map((y) => Math.abs(x - y))) * 0.6));
      if (v.some((x, i) => i && x - v[i - 1] === 1 && i === v.length - 1)) k += 4;
      if (k < cost) {
        cost = k;
        best = v;
      }
    }
  return best;
}
const SND_FULL = "xxxx";
/** A group on the desk: low cut, top cut, the opening filter of the arrangement and its width. Starts with the end of the ring, so the join is smooth. */
function sndTrim(x, lo, hi, open, qs, warm, wide) {
  const N = x[0].length,
    F = [0, 1].map(() => [new SndF(), new SndF(), new SndF()]);
  let f = 12000;
  if (wide !== 1)
    for (let i = 0; i < N; i++) {
      const m = (x[0][i] + x[1][i]) * 0.5,
        s = (x[0][i] - x[1][i]) * 0.5 * wide;
      x[0][i] = m + s;
      x[1][i] = m - s;
    }
  for (let c = 0; c < 2; c++) {
    const [h, l, o] = F[c],
      y = x[c],
      tail = y.slice(N - warm);
    for (let i = -warm; i < N; i++) {
      let v = h.hp(i < 0 ? tail[i + warm] : y[i], lo);
      if (hi) v = l.lp(v, hi);
      if (open) {
        if (!(i & 15)) {
          const p = qs ? i / qs : 9;
          f =
            p < 1 && p >= 0
              ? sndGlide(open, 12000, Math.pow(p, 1.4))
              : p >= 2 && p < 3
                ? sndGlide(open * 2, 12000, Math.pow(p - 2, 1.6))
                : 12000;
        }
        v = o.lp(v, f, 0.8);
      }
      if (i >= 0) y[i] = v;
    }
  }
}
function sndAddTo(mix, send, x, g, se, duck) {
  const N = x[0].length;
  for (let c = 0; c < 2; c++) {
    const a = mix[c],
      b = send[c],
      y = x[c];
    for (let i = 0; i < N; i++) {
      const v = y[i] * g * (duck ? duck[i] : 1);
      a[i] += v;
      b[i] += v * se;
    }
  }
}
/** Glue: a slow, gentle squeeze of the whole band, a little air on top, and warmth. */
function sndGlue(mix, dr, ring, air) {
  const N = mix[0].length,
    thr = sndGain(-15),
    atk = 1 - Math.exp(-1 / (0.018 * SND_SR)),
    rel = 1 - Math.exp(-1 / (0.16 * SND_SR)),
    [a, b] = mix,
    k = 1 - Math.exp((-SND_TAU * 4500) / SND_SR),
    k2 = 1 - Math.exp((-SND_TAU * 30) / SND_SR),
    q = [0, 0],
    z = [0, 0];
  let e = 0,
    g = 1;
  for (let i = ring ? -30000 : 0; i < N; i++) {
    const j = i < 0 ? i + N : i,
      v = Math.max(Math.abs(a[j]), Math.abs(b[j])) * 2;
    e += (v > e ? atk : rel) * (v - e);
    if (!(i & 7)) g = e > thr ? Math.pow(thr / e, 0.35) : 1;
    for (let c = 0; c < 2; c++) {
      const x = mix[c][j];
      q[c] += k * (x - q[c]) + 1e-20;
      z[c] += k2 * (x - z[c]);
      if (i >= 0) mix[c][j] = Math.tanh((x - z[c] * 0.5 + (x - q[c]) * air) * g * dr * 1.6) / 1.6;
    }
  }
}
/** Plays one style. It gives way between its steps (yield), so the page stays alive while it works. bars, bpm and ends ("loop" or "stop") can be asked for. */
function* sndBand(st, o = {}) {
  const bars = o.bars ?? st.bars,
    per = st.steps ?? 16,
    beat = st.beat ?? 4,
    bpm = o.bpm ?? st.bpm,
    step = 60 / bpm / beat,
    play = o.stop ? bars - 1 : bars,
    N = Math.round(bars * per * step * SND_SR),
    r = sndRng(st.id + "play"),
    stem = {},
    hum = (st.hum ?? 4) / 1000,
    sw = st.swing ?? 0;
  const ring = (n) => (stem[n] ??= [new Float32Array(N), new Float32Array(N)]),
    part = (b) =>
      o.parts ? o.parts[Math.min(b, o.parts.length - 1)] : Math.min(3, Math.floor((b * 4) / play)),
    gateOf = (on, b) => ({ x: 1, o: 0.55, ".": 0 })[(on || SND_FULL)[part(b)]];
  const put = (n, x, sec, g, ear = 0) => {
    const out = ring(n),
      a0 = Math.round(sec * SND_SR),
      two = Array.isArray(x),
      M = (two ? x[0] : x).length;
    for (let c = 0; c < 2; c++) {
      const y = two ? x[c] : x,
        e = g * (c ? Math.min(1, 1 + ear) : Math.min(1, 1 - ear)),
        q = out[c];
      let j = ((a0 % N) + N) % N;
      const lim = o.stop ? Math.min(M, N - j) : M;
      for (let i = 0; i < lim; i++) {
        q[j] += y[i] * e;
        if (++j === N) j = 0;
      }
    }
  };
  const when = (b, s) => (b * per + s + (s % 2 ? sw : 0)) * step,
    kept = new Map(),
    note = (i, m, d) => {
      const q = Math.max(0.03, Math.round(d * 200) / 200),
        k = i + m + "|" + q;
      let x = kept.get(k);
      if (!x) {
        x = SND_PLAY[i](sndMidi(m), q);
        const two = Array.isArray(x) ? x : [x];
        let e = 0,
          n = Math.min(two[0].length, Math.round(0.25 * SND_SR));
        for (const y of two) for (let j = 0; j < n; j++) e += y[j] * y[j];
        const g = 0.12 / Math.sqrt(e / n / two.length + 1e-9);
        for (const y of two) for (let j = 0; j < y.length; j++) y[j] *= g;
        kept.set(k, x);
      }
      return x;
    };
  const prog = st.prog.split(" ").map((b) => b.split(",").map(sndChord)),
    at = (b, s) => {
      const P = prog[b % prog.length];
      return P[Math.min(P.length - 1, Math.floor((s * P.length) / per))];
    },
    held = (p, s) => {
      let n = 1;
      while (s + n < p.length && p[s + n] === "-") n++;
      return n;
    },
    pat = (p, b) => {
      const L = p.replace(/[| ]/g, ""),
        k = Math.floor(L.length / per);
      return L.slice((b % k) * per, (b % k) * per + per);
    };
  const kicks = [],
    last = (b) => b === play - 1,
    edge = (b) => b + 1 < play && part(b + 1) !== part(b);
  // drums
  const LV = { X: 1, x: 0.82, o: 0.42, ".": 0, r: 0.6, 2: 0.7, 3: 0.65 };
  for (const [name, p, on, g = 1, ear = 0, group] of st.drums || []) {
    const to =
      group ||
      (/kick|surdo|boom|stompy|gran/.test(name)
        ? "kick"
        : /snare|clap|snap|rim|brush/.test(name)
          ? "snare"
          : /hat|ride|shak|caba|tamb|sleigh|crash|splash/.test(name)
            ? "hats"
            : "perc");
    for (let b = 0; b < play; b++) {
      const q = pat(p, b),
        G = gateOf(on, b);
      if (!G) continue;
      const cut =
        st.fill && (last(b) || (edge(b) && part(b) === 1)) && to !== "hats"
          ? per - (st.fill === "stop" ? beat : beat)
          : per;
      for (let s = 0; s < per; s++) {
        const c = q[s];
        if (!c || c === "." || s >= cut) continue;
        const n = c === "r" || c === "3" ? 3 : c === "2" ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const t = when(b, s) + (k * step) / n + (to === "kick" ? 0 : (r() - 0.5) * hum),
            x = sndDrum(name, (b * per + s) % 3 === 2 ? 1 : 0);
          put(
            to,
            x,
            Math.max(0, t),
            G * g * (LV[c] ?? 0.8) * (0.92 + r() * 0.16) * (1 - k * 0.15),
            ear,
          );
          if (to === "kick" && !k && G > 0.5) kicks.push(t);
        }
      }
    }
  }
  if (st.fill)
    for (let b = 0; b < play; b++)
      if (last(b) || (edge(b) && part(b) === 1)) {
        const F =
          {
            snare: [
              ["snare", 0, 0.5],
              ["snare", 1, 0.6],
              ["snare", 2, 0.75],
              ["snare", 2.5, 0.7],
              ["snare", 3, 0.95],
              ["snare", 3.5, 0.85],
            ],
            toms: [
              ["tomHigh", 0, 0.9],
              ["tomHigh", 1, 0.7],
              ["tomMid", 2, 0.9],
              ["tomLow", 3, 1],
            ],
            stop: [],
            clap: [
              ["clapWide", 0, 0.7],
              ["clapWide", 2, 0.9],
              ["clapWide", 3, 1],
            ],
            roll: Array.from({ length: 8 }, (_, i) => ["snare", i / 2, 0.3 + i * 0.09]),
            perc: [
              ["congaHigh", 0, 0.8],
              ["congaHigh", 1, 0.6],
              ["congaLow", 2, 0.9],
              ["congaSlap", 3, 1],
            ],
          }[st.fill] || [];
        for (const [n, s, g] of F)
          put(
            "snare",
            sndDrum(n === "snare" ? st.snare || "snareTight" : n),
            when(b, per - beat) + (s * beat * step) / 4,
            g * 0.9,
            n === "tomHigh" ? -0.3 : n === "tomLow" ? 0.3 : 0,
          );
      }
  if (st.rise !== false && !st.calm)
    for (let b = 0; b < play; b++) {
      if (b && part(b) !== part(b - 1) && "13".includes(String(part(b)))) {
        put("fx", sndDrum("crash"), when(b, 0), 0.5);
      }
      if (edge(b) && "02".includes(String(part(b)))) {
        const d = per * step,
          W = sndMono(
            "rz" + d,
            d,
            sndPuff({ f: 500, f2: 7500, q: 0.9, env: (u) => Math.pow(u, 2.4) }),
          );
        put("fx", W, when(b, 0), 0.6);
      }
    }
  yield 0.25;
  // bass
  if (st.bass) {
    const [ins, p, on, lo = 33] = st.bass;
    for (let b = 0; b < play; b++) {
      const G = gateOf(on, b),
        q = pat(p, b);
      if (!G) continue;
      for (let s = 0; s < per; s++) {
        const c = q[s];
        if (c === "." || c === "-" || !c) continue;
        const C = at(b, s),
          nx = at(s + held(q, s) >= per ? b + 1 : b, (s + held(q, s)) % per),
          root = lo + ((((C.bass - lo) % 12) + 12) % 12),
          T = C.tones,
          m =
            {
              R: root,
              g: root,
              O: root + 12,
              5: root + (T.includes(6) ? 6 : T.includes(8) && !T.includes(7) ? 8 : 7),
              3: root + (T[1] > 2 && T[1] < 5 ? T[1] : 4),
              7: root + (T.includes(11) ? 11 : 10),
              6: root + 9,
              4: root + 5,
              d: root - 5,
              a: lo + ((((nx.bass - lo) % 12) + 12) % 12) - 1,
            }[c] ?? root,
          n = held(q, s);
        put(
          "bass",
          note(ins, m, n * step * (c === "g" ? 0.45 : (st.tight ?? 0.92))),
          when(b, s) + 0.001,
          G * (c === "g" ? 0.5 : 1) * (0.94 + r() * 0.12),
        );
      }
    }
    yield 0.4;
  }
  // chords, pads, runs
  const voiced = [];
  {
    let v = null;
    for (let b = 0; b < play; b++) {
      voiced[b] = prog[b % prog.length].map((c) => (v = sndVoice(c, v, st.mid ?? 62, st.wide)));
    }
  }
  const vAt = (b, s) => {
    const V = voiced[b % play];
    return V[Math.min(V.length - 1, Math.floor((s * V.length) / per))];
  };
  for (const [ins, p, on, g = 1, sh = 0, str = 0] of st.keys || []) {
    for (let b = 0; b < play; b++) {
      const G = gateOf(on, b),
        q = pat(p, b);
      if (!G) continue;
      for (let s = 0; s < per; s++) {
        const c = q[s];
        if (!c || c === "." || c === "-") continue;
        const V = vAt(b, s),
          n = held(q, s);
        V.forEach((m, i) =>
          put(
            ins === "pad" || ins === "air" || ins === "strings" ? "pad" : "keys",
            note(ins, m + sh, n * step * 0.96),
            Math.max(
              0,
              when(b, s) + (c === "u" ? V.length - 1 - i : i) * str + (r() - 0.5) * hum * 0.5,
            ),
            ((G * g * (c === "o" ? 0.6 : 1) * (0.9 + r() * 0.2)) / Math.sqrt(V.length)) * 1.6,
            V.length > 1 ? (i / (V.length - 1) - 0.5) * 0.7 : 0,
          ),
        );
      }
      if (b % 3 === 2) yield 0.5;
    }
  }
  for (const [ins, p, on, g = 1, sh = 0] of st.runs || [])
    for (let b = 0; b < play; b++) {
      const G = gateOf(on, b),
        q = pat(p, b);
      if (!G) continue;
      for (let s = 0; s < per; s++) {
        const c = q[s];
        if (!c || c === "." || c === "-") continue;
        const V = vAt(b, s),
          i = parseInt(c, 36),
          m = V[i % V.length] + 12 * Math.floor(i / V.length) + sh;
        put(
          "runs",
          note(ins, m, held(q, s) * step * 0.95),
          Math.max(0, when(b, s) + (r() - 0.5) * hum),
          G * g * (s % beat ? 0.78 : 1) * (0.9 + r() * 0.2),
          0.45 * Math.sin(s * 1.7 + b),
        );
      }
    }
  yield 0.65;
  // tune: degrees of the scale; long notes on strong beats lean to the nearest note of the chord
  for (const [ins, tune, on, g = 1, sh = 0] of st.tune || []) {
    const key = SND_NOTE[st.key[0]] + (st.key[1] === "#" ? 1 : st.key[1] === "b" ? -1 : 0),
      sc = SND_MODE[st.mode || "major"];
    for (let b = 0; b < play; b++) {
      const G = gateOf(on, b),
        q = pat(tune, b);
      if (!G) continue;
      for (let s = 0; s < per; s++) {
        const c = q[s];
        if (!c || c === "." || c === "-") continue;
        const oct = /[a-g]/.test(c) ? -1 : /[A-G]/.test(c) ? 1 : 0,
          dg = oct ? "abcdefg".indexOf(c.toLowerCase()) : +c - 1,
          up = Math.floor(dg / 7),
          n = held(q, s);
        let m = 60 + key + sc[dg % 7] + 12 * (oct + up) + sh;
        const C = at(b, s);
        if (n >= beat / 2 && s % beat === 0) {
          let bd = 9,
            bm = m;
          for (const d of [0, 1, -1, 2, -2])
            if (
              C.tones.some((x) => (((m + d - C.root - x) % 12) + 12) % 12 === 0) &&
              Math.abs(d) < bd
            ) {
              bd = Math.abs(d);
              bm = m + d;
            }
          m = bm;
        }
        put(
          "tune",
          note(ins, m, n * step * 0.93),
          Math.max(0, when(b, s) + (r() - 0.5) * hum),
          G * g * (s % (beat * 2) ? 0.86 : 1) * (0.93 + r() * 0.14),
          0.08,
        );
      }
    }
  }
  // the last chord of a piece that stops
  if (o.stop) {
    const t = when(play, 0),
      C = prog[0][0],
      V = sndVoice(C, voiced[play - 1].at(-1), st.mid ?? 62, st.wide),
      d = Math.min(per * step * 0.8, 3);
    if (!st.calm) {
      put(
        "kick",
        sndDrum((st.drums || []).find((q) => /kick/.test(q[0]))?.[0] || "kickDeep"),
        t,
        1,
      );
      put("fx", sndDrum("crash"), t, 0.6);
    }
    if (st.bass)
      put(
        "bass",
        note(
          st.bass[0],
          (st.bass[3] ?? 33) + ((((C.bass - (st.bass[3] ?? 33)) % 12) + 12) % 12),
          d * 0.7,
        ),
        t,
        1,
      );
    const ins = (st.keys || st.runs || [["ep"]])[0][0];
    V.forEach((m, i) =>
      put(
        "keys",
        note(["funk", "muted", "stab", "short"].includes(ins) ? "ep" : ins, m, d),
        t + i * 0.006,
        1 / Math.sqrt(V.length),
        (i / V.length - 0.4) * 0.6,
      ),
    );
    kicks.push(t);
  }
  yield 0.75;
  /* The desk: every group is set to a measured loudness, ducked under the kick, given space, then mastered. */
  const TARGET = {
      kick: -19.5,
      snare: -20,
      hats: -26.5,
      perc: -25,
      bass: -21,
      keys: -21.5,
      pad: -26,
      runs: -24,
      tune: -20.5,
      fx: -30,
      ...st.mix,
    },
    mix = [new Float32Array(N), new Float32Array(N)],
    send = [new Float32Array(N), new Float32Array(N)],
    dep = st.pump ?? 0,
    duck = new Float32Array(N).fill(1);
  if (dep) {
    const L = Math.round(Math.min(0.32, beat * step * 0.8) * SND_SR);
    for (const k of kicks) {
      const a = Math.round(k * SND_SR);
      for (let i = -60; i < L; i++) {
        const j = (((a + i) % N) + N) % N,
          g = i < 0 ? 1 - (dep * (i + 60)) / 60 : 1 - dep * Math.pow(1 - i / L, 1.6);
        if (g < duck[j]) duck[j] = g;
      }
    }
  }
  const SEND = {
      kick: 0,
      snare: 0.16,
      hats: 0.06,
      perc: 0.16,
      bass: 0,
      keys: 0.18,
      pad: 0.3,
      runs: 0.3,
      tune: 0.24,
      fx: 0.25,
      ...st.send,
    },
    LOW = {
      kick: 25,
      snare: 130,
      hats: 2500,
      perc: 110,
      bass: 28,
      keys: 150,
      pad: 190,
      runs: 210,
      tune: 180,
      fx: 250,
      ...st.low,
    },
    TOP = { hats: 14500, bass: 5200, pad: 6500, keys: 11000, ...st.top };
  for (const n in stem) {
    const x = stem[n],
      hp = [new SndF(), new SndF()],
      lp = [new SndF(), new SndF()],
      lo = LOW[n] ?? 100,
      hi = TOP[n],
      warm = Math.min(N, 9000),
      open = st.open && ["keys", "pad", "runs"].includes(n),
      bar = per * step * SND_SR,
      qs = o.parts ? null : (play / 4) * bar;
    if (n === "bass" || n === "kick")
      for (let i = 0; i < N; i++) {
        const m = (x[0][i] + x[1][i]) * 0.5;
        x[0][i] = x[1][i] = m;
      }
    if (st.echo && (n === "tune" || n === "runs")) {
      const D = Math.round(step * (st.echo[0] ?? 3) * SND_SR),
        g0 = st.echo[1] ?? 0.3,
        src0 = x.map((q) => q.slice());
      for (let k = 1; k <= 3; k++) {
        const g = Math.pow(g0, k) * 1.1,
          sd = k % 2;
        for (let i = o.stop ? D * k : 0; i < N; i++) {
          const j = (((i - D * k) % N) + N) % N,
            v = (src0[0][j] + src0[1][j]) * 0.5 * g;
          x[sd][i] += v;
          x[1 - sd][i] += v * 0.25;
        }
      }
    }
    sndTrim(x, lo, hi, open, qs, warm, ["keys", "pad", "runs"].includes(n) ? 1.5 : 1);
    const L = sndLoud(x, SND_SR).integrated;
    if (L < -90) {
      delete stem[n];
      continue;
    }
    const g = sndGain(TARGET[n] - L),
      dk = dep && ["bass", "keys", "pad", "runs", "fx"].includes(n),
      se = SEND[n] ?? 0;
    sndAddTo(mix, send, x, g, se, dk ? duck : null);
    delete stem[n];
    yield 0.8;
  }
  yield 0.88;
  const W = sndRoom(send, {
    t60: st.room?.[0] ?? 1.3,
    damp: st.room?.[1] ?? 5500,
    size: st.room?.[2] ?? 1.1,
    pre: 0.018,
    low: 220,
    ring: !o.stop,
  });
  for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) mix[c][i] += W[c][i] * 2.4;
  yield 0.95;
  if (st.dust) {
    const n = sndMono("dust", 3.1, [
      [0.35, sndBits({ rate: 11, f: [1200, 5200], d: 0.0009, q: 1, rare: 3 })],
      [0.05, sndPuff({ f: 2600, q: 0.3, env: () => 1 })],
    ]);
    for (let c = 0; c < 2; c++)
      for (let i = 0; i < N; i++) {
        const p = i % (n.length - 2000);
        mix[c][i] +=
          n[p + (c ? 1000 : 0)] * st.dust * (o.stop ? 1 : Math.min(1, (N - i) / 300, i / 300));
      }
  }
  // glue: a slow, gentle squeeze of the whole band, warmth, then the loudness
  sndGlue(mix, st.warm ?? 1.25, !o.stop, st.bright ?? 1);
  yield 0.97;
  const goal = o.lufs ?? -14;
  for (let n = 0; n < 4; n++) {
    const d = goal - sndLoud(mix, SND_SR).integrated;
    if (Math.abs(d) < 0.08) break;
    const g = sndGain(d);
    for (const x of mix) for (let i = 0; i < N; i++) x[i] *= g;
    sndLimit(mix, -1.4, !o.stop);
  }
  const tp = sndDb(sndTP(mix));
  if (tp > -1.05) {
    sndLimit(mix, -1.5 - (tp + 1.05), !o.stop);
    const t2 = sndDb(sndTP(mix)) + 1.02;
    if (t2 > 0) for (const x of mix) for (let i = 0; i < N; i++) x[i] *= sndGain(-t2);
  }
  if (o.stop) {
    const F = Math.round(Math.min(per * step * 0.75, 2.5) * SND_SR);
    for (const x of mix) {
      for (let i = 0; i < F; i++) {
        const k = i / F;
        x[N - 1 - i] *= k * k * (3 - 2 * k);
      }
      for (let i = 0; i < 60; i++) x[i] *= i / 60;
    }
  }
  const beats = [];
  for (let k = 0; k * (st.pulse ?? beat) < bars * per; k++)
    beats.push(k * (st.pulse ?? beat) * step);
  return {
    chs: mix,
    beats,
    bpm: Math.round((60 / step / (st.pulse ?? beat)) * 10) / 10,
    bar: per * step,
    dur: N / SND_SR,
  };
}
/* The styles. Drums: [drum, steps, in which quarter (x full, o soft, . not), level, ear]. Steps: X x o loud to soft, 2 3 doubled, - held.
   Bass and keys follow prog; runs count notes of the chord; tunes are degrees of the scale (a-g an octave under, A-G over). */
const SND_BANDS = [
  {
    id: "soft-house",
    name: "Soft house",
    tags: "warm summer fashion travel",
    bpm: 120,
    bars: 16,
    prog: "Am9 Fmaj9 Cmaj9 G6",
    key: "A",
    mode: "minor",
    pump: 0.6,
    swing: 0.1,
    drums: [
      ["kickHouse", "x...x...x...x...", "oxxx"],
      ["clap", "....x.......x...", ".x.x"],
      ["hat", "..x...x...x...x.", "xxox", 1],
      ["hatOpen", "..o...o...o...o.", ".x.x", 0.6],
      ["shaker", "ooxoooxoooxoooxo", ".xxx", 0.7, 0.3],
      ["congaHigh", "......o..o......|......o..o....x.", ".x.x", 0.8, -0.4],
    ],
    bass: ["round", "R-.R-.R-..O-.R-.|R-.R-.R-..5-.a-.", ".x.x"],
    keys: [
      ["ep", "x--.x--...x--...", "xxxx"],
      ["pad", "x---------------", "x.xx"],
    ],
    tune: [["soft", "5---....3--2....|1-------........|5---....6--5....|3---2---........", "..ox"]],
    open: 500,
    fill: "clap",
    echo: [3, 0.35],
  },
  {
    id: "deep-house",
    name: "Deep house",
    tags: "night club smooth dark",
    bpm: 122,
    bars: 16,
    prog: "Dm9 Dm9 Bbmaj7 C6",
    key: "D",
    mode: "minor",
    pump: 0.5,
    swing: 0.16,
    drums: [
      ["kickDeep", "x...x...x...x...", "xx.x"],
      ["clapSmall", "....x.......x...", ".x.x"],
      ["hatOpen", "..x...x...x...x.", ".xox", 0.7],
      ["hat", "oooxoooxoooxooox", "xxxx", 0.7],
      ["rim", "...x......x.....|...x......x..x..", "xxxx", 0.7, 0.4],
    ],
    bass: ["sub", "R--R..R-....R.O.|R--R..R-..7-.5..", "xxox"],
    keys: [["organ", "...x..x....x....|...x..x.........", "xxxx", 1]],
    runs: [["marimba", "0..2..4.0..2..4.|1..3..4.1..3.2..", ".oxx", 1, 12]],
    tune: [
      ["ep", "........5-4-3---|4---3---........|........3-4-5---|7---5---........", "..xo", 1],
    ],
    fill: "perc",
    echo: [3, 0.4],
    room: [1.6, 4500, 1.2],
  },
  {
    id: "lofi",
    name: "Lo-fi",
    tags: "calm study chill coffee",
    bpm: 78,
    bars: 8,
    prog: "Fmaj7 Em7 Dm9 Cmaj7",
    key: "C",
    swing: 0.3,
    hum: 12,
    dust: 0.05,
    drums: [
      ["kickDusty", "x......x..x.....|x.....x...x....o", "xxox"],
      ["snareDusty", "....x.......x...", "xx.x"],
      ["hatDust", "x.o.x.o.x.o.x.oo", "xxox", 0.8],
    ],
    bass: ["upright", "R-----.5--R-----", "xx.x"],
    keys: [["ep", "x------...x-----|x-----.x--------", "xxxx", 1, 0, 0.014]],
    tune: [
      [
        "box",
        "5-..3-5-..6-5---|3---2-1-........|..1-2-3-5---3---|2-------5-------",
        ".xox",
        0.9,
        12,
      ],
    ],
    top: { hats: 8000, keys: 3800, tune: 6000, snare: 7000 },
    warm: 1.9,
    room: [0.9, 3800, 0.9],
    fill: "stop",
  },
  {
    id: "hiphop",
    name: "Hip hop, old school",
    tags: "street confident vlog",
    bpm: 92,
    bars: 12,
    prog: "Am7 Am7 Dm7 E7",
    key: "A",
    mode: "minor",
    swing: 0.24,
    hum: 8,
    drums: [
      ["kickPunch", "x.....x...x.....|x..x......x...o.", "xxxx"],
      ["snareFat", "....x.......x...", "xx.x"],
      ["hat", "x.x.x.x.x.x.x.xo", "xxxx"],
      ["tamb", "....o.......o...", ".x.x", 0.8],
    ],
    bass: ["finger", "R--.R.R.5-..O.R.|R--.R...7-5-R.a.", "xxox"],
    keys: [
      ["ep", "..x-......x--...", "xxxx"],
      [
        "brass",
        "x...............|................|......x-x.......|................",
        ".x.x",
        0.9,
        12,
      ],
    ],
    tune: [
      ["pluck", "5.5.3.1.........|........3.4.5...|6.6.5.4.........|5---..3.2-......", "..xo"],
    ],
    fill: "snare",
  },
  {
    id: "trap",
    name: "Trap",
    tags: "hard sport street bold",
    bpm: 142,
    bars: 16,
    beat: 4,
    pulse: 4,
    prog: "Cm Cm Abmaj7 G7",
    key: "C",
    mode: "harm",
    drums: [
      ["kick808", "x.........x.....|x.....x...x.....", ".x.x"],
      ["snareTrap", "........x.......", ".xox"],
      ["clapWide", "........o.......", ".x.x", 0.8],
      ["hat", "x.x.x.x.x.x.x.3.|x.x.x.x.x.x.2232", "oxox"],
      ["hatOpen", "..............o.|................", ".x.x", 0.8],
      ["rim", "...o......o.....", ".oxx", 0.8, 0.5],
    ],
    bass: ["long808", "R-------..R-----|R-----O---R---a-", ".x.x", 28],
    runs: [["bell", "0..2..1...0.2...|0..2..1...3-----", "xxxx", 1, 12]],
    keys: [["air", "x---------------", "x.xx"]],
    tune: [
      [
        "soft",
        "........5---3---|2-------1-------|........6---5---|4-------2-------",
        "..xx",
        1,
        12,
      ],
    ],
    snare: "snareTrap",
    fill: "roll",
    echo: [6, 0.35],
    mix: { bass: -19.5, hats: -25.5 },
    room: [1.8, 5000, 1.3],
  },
  {
    id: "drill",
    name: "Drill",
    tags: "dark street tense",
    bpm: 142,
    bars: 16,
    prog: "Fm Fm Dbmaj7 C7",
    key: "F",
    mode: "harm",
    drums: [
      ["kick808", "x.....x....x....|x.....x.........", ".x.x"],
      ["snareTrap", "......x.........|......x......x..", ".xxx"],
      ["hat", "x..x..x.x..x..x.|x..x..x.3..x..2.", "oxox"],
      ["rim", "..........o...o.", "xx.x", 0.8, -0.4],
    ],
    bass: ["long808", "R-----R----5----|R-----O-a---R---", ".x.x", 29],
    runs: [["felt", "0.1.2.1.3-......|0.1.2.1.4-..3-..", "xxxx", 1]],
    keys: [["strings", "x---------------", "oxxx"]],
    tune: [
      [
        "strings",
        "5-------..6-5---|4---....3-------|5-------..8-7---|6---5---........",
        "..ox",
        1,
        12,
      ],
    ],
    snare: "snareTrap",
    fill: "roll",
    room: [2, 4200, 1.4],
    mix: { bass: -19.5 },
  },
  {
    id: "dnb",
    name: "Drum and bass",
    tags: "fast sport action energy",
    bpm: 174,
    bars: 20,
    prog: "Em9 Em9 Cmaj9 D6",
    key: "E",
    mode: "minor",
    hum: 3,
    drums: [
      ["kickPunch", "x.........x.....", ".x.x"],
      ["snareRoom", "....x.......x...", ".x.x"],
      ["snareDusty", ".......o.o.....o", ".x.x", 0.6],
      ["hat", "x.o.x.o.x.o.x.o.", "oxxx"],
      ["rideSoft", "x...x...x...x...", "...x", 0.6, 0.3],
    ],
    bass: ["reese", "R-----R---.R-...|R---..7---5-a-..", ".x.x", 31],
    keys: [["pad", "x---------------", "xoxx"]],
    runs: [["pluck", "0.2.3.2.4.2.3.2.", "x.xx", 1, 12]],
    tune: [
      [
        "super",
        "5-------7---5---|3-------........|5-------7---9---|8-------7-------"
          .replace("9", "B")
          .replace("8", "A"),
        "...x",
        1,
      ],
    ],
    open: 600,
    fill: "snare",
    snare: "snareRoom",
    pump: 0.35,
    echo: [3, 0.3],
  },
  {
    id: "pop",
    name: "Bright pop",
    tags: "happy product shop",
    bpm: 112,
    bars: 16,
    prog: "C G Am7 Fmaj7",
    key: "C",
    drums: [
      ["kickPunch", "x.....x.x.......|x.....x.x.....x.", "oxox"],
      ["snareTight", "....x.......x...", ".x.x"],
      ["clap", "....o.......o...", ".x.x"],
      ["hat", "x.x.x.x.x.x.x.x.", ".xox"],
      ["tamb", "..o...o...o...o.", "...x", 0.9, 0.3],
      ["snap", "....x.......x...", "x.x.", 0.9],
    ],
    bass: ["round", "R-..R-R-R-..R-5-", ".xox"],
    keys: [["piano", "x..x..x.x..x..x.", "xxxx", 1]],
    runs: [["muted", "0.1.2.1.0.1.2.1.", ".xxx", 1, 12]],
    tune: [
      [
        "lead",
        "3-3-2-1-....1-2-|3---5---........|3-3-2-1-....1-2-|4---3-2-........",
        ".x.x",
        1,
        12,
      ],
    ],
    pump: 0.3,
    fill: "snare",
  },
  {
    id: "funk",
    name: "Funk",
    tags: "groove fun cheeky",
    bpm: 106,
    bars: 16,
    prog: "Em7 Em7 A7 A7",
    key: "E",
    mode: "dorian",
    swing: 0.12,
    drums: [
      ["kickRoom", "x..x......x.....|x..x...x..x.....", "xxox"],
      ["snareRoom", "....x..o.o..x..o", "xx.x"],
      ["hat", "x.xxx.xxx.xxx.xx", "xxxx"],
      ["cowbell", "x...x...x...x...", "...x", 0.45, 0.35],
    ],
    bass: ["finger", "R..R..O.R.5.7.O.|R..R..O...7.5.g.", "xxxx", 28],
    keys: [
      ["funk", "..x.o.x...xox.x.|..x.o.x..ox.....", "xxxx", 1, 12],
      ["brass", "................|............x.x-", ".xxx", 0.9, 5],
    ],
    tune: [
      ["organ", "........1.3.4.5.|7---....5.4.3-..|........5.5.7.5.|4---3---1-......", "..xo", 1],
    ],
    fill: "toms",
    warm: 1.5,
    mix: { bass: -20 },
  },
  {
    id: "disco",
    name: "Disco",
    tags: "party dance glitter",
    bpm: 118,
    bars: 16,
    prog: "Dm7 G7 Cmaj7 Am7",
    key: "C",
    drums: [
      ["kickHouse", "x...x...x...x...", "xxxx"],
      ["snareFat", "....x.......x...", ".x.x"],
      ["hatOpen", "..x...x...x...x.", "xxox", 0.9],
      ["hat", "x..xx..xx..xx..x", "xxxx", 0.8],
      ["tamb", "x.x.x.x.x.x.x.x.", ".x.x", 0.5, 0.3],
    ],
    bass: ["pick", "R.O.R.O.R.O.R.O.|R.O.R.O.R.O.5.a.", "xxxx", 29],
    keys: [
      ["funk", "..xx..xx..xx..xx", ".xxx", 1, 12],
      ["strings", "x-------x-------", "ox.x"],
    ],
    tune: [
      [
        "strings",
        "5-------6-5-3---|4-------........|3-------5-3-2---|1-------........",
        ".x.x",
        1,
        12,
      ],
      ["organ", "..x...".replace(/x/g, "5") + "..........", "..x."],
    ],
    fill: "toms",
    pump: 0.25,
  },
  {
    id: "synthwave",
    name: "Synth wave",
    tags: "retro 80s car night neon",
    bpm: 100,
    bars: 12,
    prog: "Am F C G",
    key: "A",
    mode: "minor",
    drums: [
      ["kickHard", "x...x...x...x...", "oxxx"],
      ["snareFat", "....X.......X...", ".x.x"],
      ["hat", "..x...x...x...x.", "xxxx"],
      ["tomLow", "..............x.|..........x...x.", "...x", 0.8],
    ],
    bass: ["saw", "R.R.R.R.R.R.R.R.", "oxxx", 33],
    keys: [["pad", "x---------------", "xxxx"]],
    runs: [["pluck", "0123210301232103", "x.xx", 1, 12]],
    tune: [
      [
        "lead",
        "5-------3---4---|5-------........|8---7---5-------|4---3---2-------".replace("8", "A"),
        ".x.x",
        1,
      ],
    ],
    pump: 0.4,
    fill: "toms",
    echo: [3, 0.4],
    room: [2.1, 5500, 1.4],
    send: { snare: 0.4 },
    open: 450,
  },
  {
    id: "ambient",
    name: "Ambient",
    tags: "calm space slow spa",
    bpm: 70,
    bars: 8,
    calm: true,
    prog: "Dmaj9 Bm9 Gmaj9 A6",
    key: "D",
    hum: 30,
    drums: [["gran", "x...............|................", ".o.o", 0.5]],
    bass: ["sub", "R---------------", "oxxx", 33],
    keys: [
      ["air", "x---------------", "xxxx", 1],
      ["pad", "x---------------", ".o.o", 1, 12],
    ],
    runs: [["bell", "0.....2.....4...|..1.....3.....5.", "oxxx", 1, 12]],
    tune: [
      ["soft", "........5-------|3---------------|........6-------|5---------------", "..xo", 1],
    ],
    echo: [6, 0.5],
    room: [3.4, 4200, 1.8],
    send: { pad: 0.6, runs: 0.7, tune: 0.5 },
    mix: { pad: -19, bass: -23 },
  },
  {
    id: "piano",
    name: "Piano alone",
    tags: "emotional story family",
    bpm: 72,
    bars: 8,
    calm: true,
    prog: "C G/B Am7 F C/E F Dm7 Gsus4",
    key: "C",
    hum: 14,
    drums: [],
    keys: [["piano", "x-------o-------", "oxxx", 0.8, -5]],
    runs: [["felt", "0.2.3.2.4.2.3.2.", "xxxx", 1]],
    tune: [
      [
        "piano",
        "3-----2-1-------|2---5-----------|3-----4-5-------|6---5---4-------|5-----3-1-------|4---6-----------|2-----3-4-------|5---------------",
        ".x.x",
        1.2,
        12,
      ],
    ],
    room: [2.2, 5000, 1.4],
    mix: { keys: -23, runs: -22, tune: -19 },
    warm: 1,
  },
  {
    id: "acoustic",
    name: "Acoustic guitar",
    tags: "friendly morning craft local",
    bpm: 96,
    bars: 12,
    prog: "G Cadd9 Em7 D",
    key: "G",
    swing: 0.08,
    hum: 9,
    drums: [
      ["stompy", "x.......x.......", ".x.x", 0.8],
      ["clapSmall", "....x.......x...", ".x.x"],
      ["shaker", "o.x.o.x.o.x.o.x.", ".xxx", 0.8, 0.3],
    ],
    bass: ["upright", "R-----..R---5---", ".x.x", 28],
    keys: [["steel", "x--.x-x-.x-.x-u-", "xxxx", 1, 0, 0.011]],
    runs: [["nylon", "0.2.1.2.3.2.1.2.", "xxx.", 1, 12]],
    tune: [
      [
        "marimba",
        "5-3-....5-6-5---|3-2-1---........|1-2-3-5-....3---|2-------........",
        "..xx",
        1,
        12,
      ],
    ],
    rise: false,
    fill: "clap",
  },
  {
    id: "cinematic",
    name: "Film build",
    tags: "story launch grow inspire",
    bpm: 90,
    bars: 12,
    prog: "Dm Bb F C",
    key: "D",
    mode: "minor",
    drums: [
      ["taiko", "x.......x.....x.|x.......x..x..x.", "..ox"],
      ["gran", "x...............", ".xxx"],
      ["tomLow", "..x...x...x...x.", "...x", 0.7],
    ],
    bass: ["saw", "R---------------", ".oxx", 28],
    keys: [
      ["strings", "x---------------", "oxxx"],
      ["brass", "x-------x-------", "...x", 1],
    ],
    runs: [["short", "0102010201020102", "xxxx", 1, 12]],
    tune: [
      [
        "strings",
        "5-------4---3---|4-----------....|3-------2---1---|2---------------",
        "..xx",
        1,
        12,
      ],
    ],
    fill: "toms",
    room: [2.6, 4800, 1.7],
    send: { snare: 0.4, perc: 0.3, kick: 0.16 },
  },
  {
    id: "epic",
    name: "Epic",
    tags: "trailer hero sport big",
    bpm: 130,
    bars: 16,
    prog: "Cm Ab Eb Bb",
    key: "C",
    mode: "minor",
    drums: [
      ["taiko", "X..x..x.X..x..x.", ".x.x"],
      ["gran", "x.......x.......", "xx.x"],
      ["snareFat", "....x.......x..x", "...x", 0.8],
      ["hat", "x.x.x.x.x.x.x.x.", "...x", 0.8],
    ],
    bass: ["saw", "R.R.R.R.R.R.R.R.", ".xox", 29],
    keys: [
      ["strings", "x---------------", "x.xx"],
      ["brass", "x-----x---x-----", ".x.x", 1],
    ],
    runs: [["short", "0120120101201201", "xxxx", 1, 12]],
    tune: [
      ["brass", "1-----2-3-------|4-------3---2---|3-----4-5-------|7-------5-------", "...x", 1],
      [
        "strings",
        "5-------........|6---5---........|5-------........|4---2---........",
        "..x.",
        1,
        12,
      ],
    ],
    fill: "toms",
    room: [2.4, 5000, 1.6],
    pump: 0.2,
    send: { kick: 0.15, snare: 0.35 },
  },
  {
    id: "corporate",
    name: "Light and clear",
    tags: "business explain app office",
    bpm: 110,
    bars: 16,
    prog: "D A Bm7 Gmaj7",
    key: "D",
    drums: [
      ["kickDeep", "x.......x.......", ".xox"],
      ["clapSmall", "....x.......x...", ".x.x"],
      ["hatSoft", "..x...x...x...x.", ".xxx"],
      ["shaker", "oooooooooooooooo", "...x", 0.6, 0.3],
    ],
    bass: ["round", "R-------R-----5-", ".x.x"],
    keys: [["piano", "x-------x-------", "x.xx", 0.9]],
    runs: [
      ["muted", "0.2.1.2.0.2.1.2.", "xxxx", 1, 12],
      ["marimba", "..3...4...3...2.", ".x.x", 0.8, 12],
    ],
    tune: [
      [
        "bell",
        "5-------3-------|2-------........|5-------6-------|5-------........",
        "..xx",
        1,
        12,
      ],
    ],
    echo: [3, 0.3],
    fill: "stop",
  },
  {
    id: "jazzy",
    name: "Jazz trio",
    tags: "cafe evening wine classy",
    bpm: 126,
    bars: 16,
    steps: 12,
    beat: 3,
    prog: "Dm9 G13 Cmaj9 A7b9",
    key: "C",
    hum: 10,
    drums: [
      ["rideSoft", "x..x.xx..x.x", "xxxx", 0.9, 0.2],
      ["hatPedal", "...x.....x..", "xxxx", 0.7],
      ["kickRoom", "o.....o.....", ".x.x", 0.5],
      ["brushTap", ".....o......|........o..o", "xx.x", 0.8],
    ],
    bass: ["upright", "R--3--5--a--|R--5--3--a--", "xxxx", 28],
    keys: [["piano", "..x.....x...|.....x......", "xxxx", 0.9]],
    tune: [
      [
        "vibes",
        "5--.63..5--.|4-.2-.......|..1-.2-.35--|3-----......|5--.63..A--.|7-.5-.4-....|3-.2-.1-.3--|2-----......",
        "..xx",
        1,
        12,
      ],
    ],
    rise: false,
    fill: "",
    room: [0.9, 5000, 1],
    warm: 1.1,
    mix: { hats: -24, bass: -20 },
  },
  {
    id: "bossa",
    name: "Bossa nova",
    tags: "beach lounge cocktail",
    bpm: 132,
    bars: 16,
    prog: "Dmaj7 Dmaj7 Em7 A7",
    key: "D",
    hum: 8,
    drums: [
      ["kickDeep", "x..xx..xx..xx..x", "oxox", 0.6],
      ["rim", "x..x..x...x..x..|..x..x...x..x...", "xxxx", 1, 0.25],
      ["hatSoft", "xoxoxoxoxoxoxoxo", ".xxx", 0.8],
      ["cabasa", "x.oxx.oxx.oxx.ox", "...x", 0.7, -0.3],
    ],
    bass: ["upright", "R--.5-.5-..-R-.R".replace("..-", ".. ").replace(" ", "."), "xxxx", 28],
    keys: [["nylon", "x-.x-.x-..x-.x-.|..x-.x-..x-.x-..", "xxxx", 1, 0, 0.006]],
    tune: [
      [
        "soft",
        "........5---6-5-|3-----------....|........4---5-4-|2-----------....|5---6---7---5---|3-------....3-2-|4-----3-2-------|1-----------....",
        ".x.x",
        1,
        12,
      ],
    ],
    rise: false,
    room: [1.1, 4500, 1.1],
  },
  {
    id: "afro",
    name: "Afro beat",
    tags: "dance sun joy",
    bpm: 108,
    bars: 16,
    prog: "F#m7 D A E",
    key: "A",
    swing: 0.1,
    drums: [
      ["kickHouse", "x..x..x...x.x...", ".xox"],
      ["snareTight", "......x.....x...|...x..x.....x...", ".x.x", 0.7],
      ["rim", "x..x..x...x.x...", "x.x.", 0.9],
      ["shaker", "xoxoxoxoxoxoxoxo", "xxxx", 0.8, 0.3],
      ["congaHigh", "..x..x....x..x..", ".xxx", 0.8, -0.35],
      ["congaLow", "x......x........|x......x......x.", ".xxx", 0.8, 0.35],
    ],
    bass: ["round", "R-.R-...5-.R-.O.|R-.R-...a...R-..", "oxxx", 30],
    keys: [["ep", "x-..x-....x-..x.", "xxxx"]],
    runs: [["muted", "0.24..20.24..3..", ".xxx", 1, 12]],
    tune: [
      [
        "marimba",
        "5.6.5-3-....3.5.|6---5---........|5.6.5-3-....2.3.|1-------........",
        "..xx",
        1,
        12,
      ],
    ],
    fill: "perc",
  },
  {
    id: "amapiano",
    name: "Log drum groove",
    tags: "amapiano dance south africa",
    bpm: 112,
    bars: 16,
    prog: "Gm9 Gm9 Ebmaj9 F6",
    key: "G",
    mode: "minor",
    swing: 0.12,
    drums: [
      ["kickDeep", "x...x...x...x...", "oxox", 0.7],
      ["clapSmall", "....o.......o...", ".x.x"],
      ["shaker", "xxoxxxoxxxoxxxox", "xxxx", 1, 0.2],
      ["rim", "..x..x....x...x.", ".xxx", 0.8, -0.3],
      ["congaSlap", "......x......x..", "..xx", 0.7, 0.4],
    ],
    bass: ["log", "..R..R..O..R.5..|..R..R.7..5.R.a.", ".x.x", 31],
    keys: [
      ["ep", "..x--...x--.....|..x--.......x---", "xxxx"],
      ["air", "x---------------", "x.x."],
    ],
    tune: [
      [
        "soft",
        "....5-3-....4---|3-------........|....5-3-....7---|5-------........",
        "..xx",
        1,
        12,
      ],
    ],
    fill: "perc",
    mix: { bass: -19, hats: -25 },
    room: [1.7, 5000, 1.3],
  },
  {
    id: "reggaeton",
    name: "Reggaeton",
    tags: "latin party hot",
    bpm: 94,
    bars: 12,
    prog: "Bm G D A",
    key: "B",
    mode: "minor",
    drums: [
      ["kickPunch", "x...x...x...x...", "oxxx"],
      ["snareTight", "...x..x....x..x.", "xxxx"],
      ["hat", "..x...x...x...x.", ".xxx"],
      ["guiro", "x.......x.......", "...x", 0.6, 0.4],
      ["bongo", "..........x.xx..", "..xx", 0.8, -0.4],
    ],
    bass: ["sub", "R--.R-R-R--.R-5-", ".xxx", 30],
    keys: [["pluck", "..x...x...x...x.", "xxxx", 1]],
    runs: [["nylon", "0.2.3.2.1.2.3.2.", "x.xo", 1, 12]],
    tune: [
      ["lead", "5-5-4-3-....3-4-|5---3---........|5-5-4-3-....2-3-|1-------........", ".x.x", 1],
    ],
    fill: "roll",
    pump: 0.25,
  },
  {
    id: "garage",
    name: "Two-step garage",
    tags: "london skip late",
    bpm: 132,
    bars: 16,
    prog: "Cm9 Fm9 Abmaj7 Gm7",
    key: "C",
    mode: "minor",
    swing: 0.26,
    drums: [
      ["kickDeep", "x.........x.....|x......x..x.....", ".xox"],
      ["snareTight", "....x.......x...", ".x.x"],
      ["hat", "..x...x...x...x.|..x..xx...x..xx.", "xxxx"],
      ["rim", "...o..o..o.....o", ".xxx", 0.8, 0.4],
      ["clap", "....o.......o...", "...x"],
    ],
    bass: ["reese", "R-..R.-...5-R-..|R-..O.....7-5.a.".replace(".-", ".."), ".xox", 31],
    keys: [["organ", "..x...x..x......|..x..x....x.....", "xxxx", 1]],
    tune: [
      [
        "pluck",
        "........5.3.5.7.|5---............|........5.3.2.3.|1---............",
        "..xx",
        1,
        12,
      ],
    ],
    fill: "stop",
    echo: [3, 0.4],
    pump: 0.3,
  },
  {
    id: "techno",
    name: "Techno",
    tags: "machine dark club drive",
    bpm: 132,
    bars: 16,
    prog: "Am Am Am Am",
    key: "A",
    mode: "phryg",
    drums: [
      ["kickHard", "X...X...X...X...", "xx.x"],
      ["hatOpen", "..x...x...x...x.", ".x.x", 0.9],
      ["hat", "xoxoxoxoxoxoxoxo", ".oxx"],
      ["clap", "....x.......x...", "...x"],
      ["rim", "...x..x....x....|...x..x....x.x..", "xxxx", 0.8, 0.45],
      ["tomLow", "......x.......x.", ".x.x", 0.6, -0.3],
    ],
    bass: ["acid", "R.RO.RR.R.O.R.7.|R.RO.RR.3.O.R.a.", "oxxx", 33],
    keys: [["stab", "...x......x.....|................", ".xxx", 1]],
    runs: [["pluck", "0.0.2.0.0.1.0.2.", "..xx", 1, 12]],
    pump: 0.5,
    open: 350,
    fill: "roll",
    echo: [3, 0.5],
    room: [1.9, 4000, 1.4],
    warm: 1.7,
  },
  {
    id: "chillwave",
    name: "Chill wave",
    tags: "sunset dream soft",
    bpm: 94,
    bars: 12,
    prog: "Ebmaj7 Cm7 Abmaj7 Bb6",
    key: "D#",
    drums: [
      ["kickDusty", "x.....x.x.......", "xxox"],
      ["snareFat", "....x.......x...", "ox.x"],
      ["hatDust", "x.x.x.xxx.x.x.x.", ".xxx"],
    ],
    bass: ["round", "R---..R-R---..5-", "oxxx"],
    keys: [
      ["super", "x-------x-----..", "xxxx", 1],
      ["pad", "x---------------", "xxxx"],
    ],
    runs: [["pluck", "0.1.2.3.4.3.2.1.", "..xx", 1, 12]],
    tune: [
      ["soft", "5-----3-2---3---|5-----------....|6-----5-3---2---|3-----------....", ".x.x", 1],
    ],
    pump: 0.5,
    warm: 1.9,
    top: { keys: 4200, pad: 4000 },
    echo: [3, 0.45],
    room: [2.3, 4200, 1.5],
    send: { snare: 0.35 },
  },
  {
    id: "holiday",
    name: "Winter holiday",
    tags: "christmas snow gift sale",
    bpm: 116,
    bars: 16,
    prog: "F Dm7 Bbmaj7 C7",
    key: "F",
    swing: 0.22,
    drums: [
      ["sleigh", "x.o.x.o.x.o.x.o.", "xxxx", 1, 0.2],
      ["kickRoom", "x.......x.......", ".xox"],
      ["brush", "....x.......x...", ".x.x"],
      ["clapSmall", "....o.......o...", "...x"],
    ],
    bass: ["upright", "R---5---R---5---|R---5---R---a---", "oxxx", 29],
    keys: [
      ["piano", "..x...x...x...x.", ".xxx", 0.9],
      ["strings", "x---------------", "..xx"],
    ],
    runs: [["box", "0.2.3.4.3.2.3.2.", "xxxx", 1, 12]],
    tune: [
      [
        "bell",
        "5---3-5-A-------|7---6---........|6---5-4-3-------|2---3---........|5---3-5-A-------|B---A---........|6-5-4-3-2---7---|1-------........".replace(
          "7---|1",
          "3---|1",
        ),
        ".x.x",
        1,
        12,
      ],
    ],
    fill: "snare",
    snare: "snareRoom",
    rise: false,
  },
  {
    id: "tense",
    name: "Tense",
    tags: "suspense crime problem wait",
    bpm: 100,
    bars: 12,
    calm: true,
    prog: "Cm Cm Ab7 G7b9",
    key: "C",
    mode: "harm",
    drums: [
      ["boom", "x...............|................", "xxxx", 0.8],
      ["hat", "x.o.x.o.x.o.x.o.", ".xxx"],
      ["taiko", "..........x...x.", "..xx", 0.7],
      ["rim", "....x.......x...", "...x", 0.7],
    ],
    bass: ["sub", "R.R.R.R.R.R.R.R.", ".xxx", 31],
    keys: [["strings", "x---------------", "oxxx"]],
    runs: [["short", "0...1...0...2...|0...1...0.1.2...", "xxxx", 1]],
    tune: [
      [
        "felt",
        "5-------........|6---5---........|5-------........|4---2---........",
        "..xx",
        1,
        12,
      ],
    ],
    room: [2.8, 3200, 1.7],
  },
  {
    id: "playful",
    name: "Playful",
    tags: "kids pets funny cute",
    bpm: 126,
    bars: 16,
    prog: "G D7 G C",
    key: "G",
    swing: 0.18,
    drums: [
      ["kickRoom", "x.......x.......", ".xox"],
      ["block", "x...x.x...x.x...|x...x.x...xxx...", "xxxx", 0.8, 0.35],
      ["snap", "....x.......x...", "xxxx"],
      ["snareRoom", "....x.......x..x", "...x", 0.6],
    ],
    bass: ["pick", "R...5...R...5...|R...5...R.5.a...", "xxxx", 31],
    keys: [["short", "..x...x...x...x.", ".xxx", 1]],
    tune: [
      [
        "marimba",
        "5.5.3.1...3.5...|4.4.2.b...2.4...|5.5.6.5.3.1.3...|2.3.2-1-........".replace("b", "g"),
        "xx.x",
        1,
        12,
      ],
      [
        "soft",
        "5---....3---....|2---4---........|1---3---5---....|6-5-4---........",
        "..xo",
        0.9,
        12,
      ],
    ],
    rise: false,
    fill: "stop",
    room: [0.8, 6000, 0.9],
  },
  {
    id: "waltz",
    name: "Waltz",
    tags: "paris romantic bakery",
    bpm: 138,
    bars: 16,
    steps: 12,
    beat: 4,
    prog: "Am E7 Am Am Dm Am E7 Am",
    key: "A",
    mode: "harm",
    hum: 9,
    drums: [
      ["brushTap", "....x...x...", ".xxx", 0.9],
      ["kickRoom", "x...........", ".x.x", 0.5],
      ["triangle", "x...........|............", "...x", 0.5, 0.3],
    ],
    bass: ["upright", "R---........|5---........", "xxxx", 29],
    keys: [["piano", "....x-..x-..", "xxxx", 0.9]],
    tune: [
      [
        "reed",
        "5-------4-5-|3-----------|A-------7-A-|5-----------|6---5---4---|5---3---1---|2---3---2---|1-----------",
        ".xox",
        1,
      ],
    ],
    runs: [["harp", "0.1.2.3.2.1.", "x.xx", 1, 12]],
    rise: false,
    room: [1.3, 5000, 1.2],
  },
  {
    id: "minimal",
    name: "Minimal",
    tags: "tech clean design",
    bpm: 118,
    bars: 16,
    prog: "Em7 Em7 Am7 Am7",
    key: "E",
    mode: "dorian",
    drums: [
      ["kickDeep", "x...x...x...x...", ".xxx", 0.9],
      ["clapSmall", "............x...", ".x.x"],
      ["hatSoft", "..x...x...x.x.x.", "xxxx"],
      ["block", "...x..x......x..|......x...x.....", "xxxx", 0.7, 0.4],
      ["snap", "....x...........", "..xx", 0.8, -0.3],
    ],
    bass: ["pick", "R..R......R...5.|R..R..........7.", "oxxx", 28],
    keys: [["ep", "................|........x---....", "xxxx", 1]],
    runs: [["marimba", "0...2..3....2...|0...2..4..3.....", "xxxx", 1, 12]],
    echo: [3, 0.45],
    pump: 0.3,
    fill: "",
  },
  {
    id: "folk",
    name: "Mandolin and stomp",
    tags: "farm handmade country",
    bpm: 120,
    bars: 16,
    prog: "D G D A",
    key: "D",
    hum: 9,
    drums: [
      ["stompy", "x.......x.......", "xxxx"],
      ["clapWide", "....x.......x...", ".x.x"],
      ["tamb", "..o.x.o...o.x.o.", ".xxx", 0.8, 0.3],
    ],
    bass: ["upright", "R---....5---....|R---....5---a---", ".xxx", 28],
    keys: [["steel", "x.x.u.x.x.x.u.x.", "xxxx", 1, 0, 0.009]],
    runs: [["funk", "0.1.2.3.2.3.2.1.", ".xxx", 1, 12]],
    tune: [
      ["reed", "3-4-5---6-5-3---|4---2-------....|3-4-5---A---7---|5-----------....", "..xx", 1],
    ],
    rise: false,
    fill: "clap",
    room: [1, 5000, 1],
  },
  {
    id: "game",
    name: "Arcade",
    tags: "8 bit retro game fun",
    bpm: 140,
    bars: 16,
    prog: "C Am F G",
    key: "C",
    hum: 0,
    drums: [
      ["kickPunch", "x...x...x...x...", ".xox", 0.9],
      ["snareTrap", "....x.......x...", ".x.x", 0.8],
      ["hat", "x.x.x.x.x.x.x.x.", ".xxx"],
    ],
    bass: ["pick", "R.O.R.O.R.O.5.O.", "xxxx", 33],
    runs: [["chip", "0123012301230123", "xoxx", 1, 12]],
    tune: [
      [
        "chip",
        "5-..3-5-A---....|7-..6-5-3---....|4-..5-6-A---....|7-6-5-4-2-......",
        ".x.x",
        1,
        12,
      ],
      ["lead", "1---3---5-------|6---5---3-------|4---6---A-------|7---5---........", "..x.", 1],
    ],
    rise: false,
    fill: "roll",
    snare: "snareTrap",
    room: [0.6, 6000, 0.8],
    warm: 1.1,
  },
  {
    id: "soul",
    name: "Warm soul",
    tags: "love slow food evening",
    bpm: 84,
    bars: 8,
    prog: "Ebmaj9 Dm7,G7 Cm9 Fm9,Bb7",
    key: "D#",
    swing: 0.2,
    hum: 12,
    drums: [
      ["kickRoom", "x......xx.......|x......x..x.....", "xxxx"],
      ["snareRoom", "....x.......x...", "xx.x"],
      ["hat", "x.xox.x.x.xox.x.", "xxxx"],
      ["rim", "..............x.", "..xx", 0.7, 0.4],
    ],
    bass: ["finger", "R--..R5-R-..5-a-", "xxxx", 27],
    keys: [
      ["ep", "x-----.x--......|x-------x-------", "xxxx", 1, 0, 0.01],
      ["organ", "x---------------", "..xx", 0.7],
    ],
    tune: [
      [
        "brass",
        "................|......5-3-5-....|................|....4-3-2-1-....",
        ".x.x",
        1,
        12,
      ],
      [
        "soft",
        "5---6-5-3-------|2---4---........|5---3-2-1-------|2---........3-2-",
        "..xo",
        1,
        12,
      ],
    ],
    fill: "toms",
    warm: 1.5,
  },
];
for (const b of SND_BANDS) b.per = b.steps ?? 16;
const sndBand1 = (id) => SND_BANDS.find((b) => b.id === id),
  sndBedLen = (b) => (b.bars * b.per * 60) / b.bpm / (b.beat ?? 4);

/* ══ 6. Made on first need, and kept ══ */
for (const d of sndDefs)
  SOUNDS[d.id] = {
    id: d.id,
    name: d.name,
    cat: d.cat,
    sub: d.tags.split(" ")[0],
    tags: d.tags,
    dur: d.dur,
    make: () => sndSoon(d.id),
  };
for (const b of SND_BANDS)
  SOUNDS["music-" + b.id] = {
    id: "music-" + b.id,
    name: b.name,
    cat: "Music",
    sub: b.tags.split(" ")[0],
    tags: b.tags + " music bed " + b.bpm,
    dur: sndBedLen(b),
    music: true,
    bpm: b.bpm,
    band: b.id,
    make: () => sndSoon("music-" + b.id),
  };
const sndKept = new Map(),
  sndWaves = new Map(),
  sndGoing = new Map(),
  sndDefOf = new Map(sndDefs.map((d) => [d.id, d]));
/** The sound of a shelf entry as a worker that gives way; it ends with {chs, beats?, bpm?}. */
function* sndWorkOf(id) {
  const d = sndDefOf.get(id);
  if (!d) return yield* sndBand(sndBand1(SOUNDS[id].band));
  let c = yield* sndLayer(d.id, d.o.loop ? d.dur + 1 : d.dur, d.lay(sndRng(d.id)));
  yield;
  if (d.o.loop) c = sndFold(c, d.dur);
  sndFinish(c, d.o);
  return { chs: c };
}
/** Remembers a finished sound: its wave for the card, where it hits, and its samples while there is room (the oldest go first). */
function sndKeep(id, got) {
  const buf = got.buf || sndBuffer(got.chs);
  buf.beats = got.beats;
  buf.bpm = got.bpm;
  if (!sndWaves.has(id)) {
    const x = buf.getChannelData(0),
      y = buf.numberOfChannels > 1 ? buf.getChannelData(1) : x,
      n = 180,
      w = x.length / n,
      a = new Float32Array(n);
    let best = 0,
      at = 0;
    for (let i = 0; i < n; i++) {
      let p = 0;
      for (let k = Math.floor(i * w); k < (i + 1) * w; k++) {
        const v = Math.max(Math.abs(x[k] || 0), Math.abs(y[k] || 0));
        if (v > p) p = v;
      }
      a[i] = p;
    }
    const h = 441;
    for (let i = 0; i + h < x.length; i += h) {
      let e = 0;
      for (let k = i; k < i + h; k += 2) e += x[k] * x[k] + y[k] * y[k];
      if (e > best) {
        best = e;
        at = i;
      }
    }
    sndWaves.set(id, { a, top: Math.max(...a, 1e-4), hit: at / buf.sampleRate });
  }
  sndKept.delete(id);
  sndKept.set(id, buf);
  let sum = 0;
  for (const b of sndKept.values()) sum += b.length * 8;
  for (const [k, b] of sndKept) {
    if (sum < 130e6) break;
    if (k === id) continue;
    sndKept.delete(k);
    sum -= b.length * 8;
  }
  staleThumbs("sounds");
  return buf;
}
/** The sound now, even if that means waiting for it. */
function sndNow(id) {
  const k = sndKept.get(id);
  if (k) {
    sndKept.delete(id);
    sndKept.set(id, k);
    return k;
  }
  if (!SOUNDS[id]) throw new Error(T("No sound called {1}", id));
  return sndKeep(id, sndDone(sndWorkOf(id)));
}
const sndRest = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** The sound soon: beds are worked out beside the page, everything else in short pieces. */
function sndSoon(id) {
  if (sndKept.has(id)) return Promise.resolve(sndNow(id));
  let p = sndGoing.get(id);
  if (!p) {
    p = (async () => {
      const s = SOUNDS[id];
      if (!s) throw new Error(T("No sound called {1}", id));
      const got = s.music ? await sndBeside(s.band) : await sndStep2(sndWorkOf(id));
      return sndKept.get(id) || sndKeep(id, got);
    })().finally(() => sndGoing.delete(id));
    sndGoing.set(id, p);
  }
  return p;
}
async function sndStep2(g) {
  let q,
    t = performance.now();
  while (!(q = g.next()).done)
    if (performance.now() - t > 24) {
      await sndRest();
      t = performance.now();
    }
  return q.value;
}
/* The band plays in a worker of its own, so the page never stands still. Its code is this file's own functions, written out. */
let sndHand = null,
  sndHandBad = false;
const sndWaiting = new Map();
let sndTicket = 0;
function sndHandMade() {
  if (sndHand || sndHandBad) return sndHand;
  const say = (n, v) =>
    typeof v === "function"
      ? /^(class|function)/.test(v.toString())
        ? v.toString()
        : `const ${n} = ${v}`
      : v && typeof v === "object" && Object.values(v).some((x) => typeof x === "function")
        ? `const ${n} = {${Object.entries(v)
            .map(([k, x]) => JSON.stringify(k) + ": " + x)
            .join(",\n")}}`
        : `const ${n} = ${JSON.stringify(v)}`;
  const need = {
    clamp,
    lerp,
    SND_SR,
    SND_TAU,
    sndGain,
    sndDb,
    sndRng,
    sndNoise,
    SndF,
    sndOsc,
    sndAD,
    sndGlide,
    sndMidi,
    sndKCoef,
    sndPower,
    sndLu,
    sndLoud,
    SND_TPF,
    sndTP,
    sndRoom,
    sndLimit,
    sndStruck,
    sndThump,
    sndPuff,
    sndNote,
    sndFm,
    sndBits,
    sndTeeth,
    sndMono,
    sndMetal,
    SND_DRUM,
    sndDrum,
    SND_PLAY,
    SND_CHORD,
    SND_NOTE,
    SND_MODE,
    SND_FULL,
    sndChord,
    sndVoice,
    sndTrim,
    sndAddTo,
    sndGlue,
    sndBand,
    sndDone,
    SND_BANDS,
  };
  try {
    const url = URL.createObjectURL(
      new Blob(
        [
          `let sndWhite = null; const sndDrumKept = new Map();\n${Object.entries(need)
            .map(([n, v]) => say(n, v))
            .join(
              ";\n",
            )};\nonmessage = ({ data: [k, id, o] }) => { try { const r = sndDone(sndBand(SND_BANDS.find((b) => b.id === id), o)); postMessage([k, r], r.chs.map((x) => x.buffer)); } catch (e) { postMessage([k, null, e.message]); } };`,
        ],
        { type: "text/javascript" },
      ),
    );
    sndHand = new Worker(url);
    sndHand.onmessage = ({ data: [k, r, e] }) => {
      const w = sndWaiting.get(k);
      sndWaiting.delete(k);
      r ? w?.ok(r) : w?.no(new Error(e));
    };
    sndHand.onerror = (e) => {
      e.preventDefault?.();
      sndHandBad = true;
      sndHand = null;
      for (const w of sndWaiting.values()) w.no(new Error("worker"));
      sndWaiting.clear();
    };
  } catch {
    sndHandBad = true;
  }
  return sndHand;
}
async function sndBeside(band, o = {}) {
  const h = sndHandMade();
  if (h)
    try {
      return await new Promise((ok, no) => {
        const k = ++sndTicket;
        sndWaiting.set(k, { ok, no });
        h.postMessage([k, band, o]);
      });
    } catch (e) {
      if (!sndHandBad) throw e;
    }
  return sndStep2(sndBand(sndBand1(band), o));
}
/** A library file for a sound still being made: right length at once, its samples a moment later. */
function sndFile(name, dur, more, work, now) {
  const buf = new AudioBuffer({
      length: Math.max(1, Math.round(dur * SND_SR)),
      numberOfChannels: 2,
      sampleRate: SND_SR,
    }),
    m = madeSound(name, buf, { ...more, later: true }),
    put = (r) => {
      if (m.ready) return;
      m.ready = true;
      const b = r.buf || sndBuffer(r.chs);
      m.buf = b;
      m.dur = b.duration;
      m.wave = peaks(b);
      if (r.beats) {
        m.beats = r.beats;
        m.bpm = r.bpm;
      }
      m.busy = null;
      delete m.making;
      sendSound(m);
      S.dirty = true;
      changed();
    };
  m.busy = T("Making it");
  m.finish = () => {
    if (!m.ready) put(now());
  };
  m.making = work().then(put, () => m.finish());
  return m;
}
/** The samples of a library file, waiting for them if they are still being made. */
const sndBuf = (m) => {
  if (m && !m.ready && m.finish) m.finish();
  if (m && !m.buf) soundOf(m);
  return m?.buf;
};
/** The library file of a shelf sound, made the first time it is used. */
function sndInLibrary(id) {
  const s = SOUNDS[id];
  if (!s) throw new Error(T("No sound called {1}", id));
  let m = media.find((x) => x.sound === id && !x.lost && !x.refused);
  if (m) return m;
  const more = {
    sound: id,
    music: !!s.music,
    bin: s.music ? "Music" : s.cat === "Places" ? "Places" : "Sounds",
    tags: [s.cat.toLowerCase(), ...(s.tags || "").split(" ").filter(Boolean).slice(0, 3)],
    owned: "Made in ScaleX. Yours to use anywhere, ads too.",
  };
  if (s.music && !sndKept.has(id))
    return sndFile(
      s.name,
      s.dur,
      { ...more, bpm: s.bpm },
      () => sndSoon(id).then((buf) => ({ buf, beats: buf.beats, bpm: buf.bpm })),
      () => {
        const buf = sndNow(id);
        return { buf, beats: buf.beats, bpm: buf.bpm };
      },
    );
  const b = sndNow(id);
  m = madeSound(s.name, b, { ...more, ...(b.beats ? { beats: b.beats, bpm: b.bpm } : {}) });
  m.ready = true;
  return m;
}

/* ══ 7. Effects for sound ══ */
/* A small box of processors that runs on the sound thread: squeezer, gate, limiter, sharp-S tamer and bit crusher. */
const sndWorks = new WeakMap(),
  sndHas = new WeakSet();
/** Loads that box into an audio context. Where a page doesn't allow it, plain nodes take its place. */
function sndWork(ctx) {
  let p = sndWorks.get(ctx);
  if (!p) {
    p = (async () => {
      try {
        if (!ctx.audioWorklet) return;
        await ctx.audioWorklet.addModule(fileOf("sound-box.js"));
        sndHas.add(ctx);
      } catch {}
    })();
    sndWorks.set(ctx, p);
  }
  return p;
}
const sndG = (ctx, v = 1) => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.channelCount = 2;
    g.channelCountMode = "explicit";
    return g;
  },
  sndBq = (ctx, type, f, q = 0.707, g = 0) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = Math.min(f, ctx.sampleRate * 0.49);
    b.Q.value = type === "lowpass" || type === "highpass" ? sndDb(q) : q;
    b.gain.value = g;
    return b;
  },
  sndShape = (ctx, f, over = "4x", n = 2049) => {
    const w = ctx.createWaveShaper(),
      c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = f((i / (n - 1)) * 2 - 1);
    w.curve = c;
    w.oversample = over;
    return w;
  },
  sndRow = (...L) => {
    L.forEach((n, i) => i && (L[i - 1].output || L[i - 1]).connect(n.input || n));
    return { input: L[0].input || L[0], output: L.at(-1).output || L.at(-1) };
  },
  sndLfo = (ctx, hz, type = "sine", ph = 0) => {
    const o = ctx.createOscillator();
    if (ph)
      o.setPeriodicWave(
        ctx.createPeriodicWave(
          new Float32Array([0, Math.sin(ph)]),
          new Float32Array([0, Math.cos(ph)]),
          { disableNormalization: true },
        ),
      );
    else o.type = type;
    o.frequency.value = hz;
    o.start();
    return o;
  };
/** A squeezer, gate, limiter or sharp-S tamer: {input, output, links}. links: [setting, audio parameter, how it maps]. */
function sndDyn(ctx, mode, map) {
  if (sndHas.has(ctx)) {
    const n = new AudioWorkletNode(ctx, "snd-dyn", {
        processorOptions: { mode },
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
      }),
      P = n.parameters;
    n.port.onmessage = (e) => (n.cut = e.data);
    return {
      input: n,
      output: n,
      dyn: n,
      links: Object.entries(map)
        .map(([k, v]) =>
          typeof v === "string"
            ? [v, P.get(k)]
            : Array.isArray(v)
              ? [v[0], P.get(k), v[1]]
              : ((P.get(k).value = v), null),
        )
        .filter(Boolean),
    };
  }
  const fix = (k, d) => (typeof map[k] === "number" ? map[k] : d),
    pair = (k) =>
      typeof map[k] === "string" ? [map[k], (v) => v] : Array.isArray(map[k]) ? map[k] : null;
  if (mode === "gate") {
    const i = sndG(ctx),
      a = sndShape(ctx, Math.abs, "none"),
      l = sndBq(ctx, "lowpass", 18),
      c = ctx.createWaveShaper(),
      g = sndG(ctx, 0);
    i.connect(a);
    a.connect(l);
    l.connect(c);
    c.connect(g.gain);
    i.connect(g);
    return {
      input: i,
      output: g,
      links: [],
      after: (p) => {
        const T = sndGain(p.thr ?? -45) * 0.6,
          lo = sndGain(-(p.range ?? 30)),
          n = 4097,
          q = new Float32Array(n);
        for (let k = 0; k < n; k++) {
          const v = Math.max(0, (k / (n - 1)) * 2 - 1);
          q[k] = v > T ? 1 : lerp(lo, 1, Math.pow(v / T, 2));
        }
        c.curve = q;
      },
    };
  }
  if (mode === "deess") {
    const i = sndG(ctx),
      l = sndBq(ctx, "lowpass", 5500),
      h = sndBq(ctx, "highpass", 5500),
      c = ctx.createDynamicsCompressor(),
      o = sndG(ctx);
    i.connect(l);
    i.connect(h);
    h.connect(c);
    l.connect(o);
    c.connect(o);
    c.attack.value = 0.001;
    c.release.value = 0.05;
    return {
      input: i,
      output: o,
      links: [
        ["freq", l.frequency],
        ["freq", h.frequency],
        ["thr", c.threshold],
      ],
    };
  }
  const c = ctx.createDynamicsCompressor(),
    g = sndG(ctx),
    links = [];
  c.knee.value = fix("knee", 6);
  c.attack.value = fix("att", 3) / 1000;
  c.release.value = fix("rel", 120) / 1000;
  c.threshold.value = fix("thr", -24);
  c.ratio.value = Math.min(20, fix("ratio", 20));
  for (const [k, q, s] of [
    ["thr", c.threshold, 1],
    ["ratio", c.ratio, 1],
    ["knee", c.knee, 1],
    ["att", c.attack, 0.001],
    ["rel", c.release, 0.001],
  ]) {
    const z = pair(k);
    if (z) links.push([z[0], q, (v) => z[1](v) * s]);
  }
  c.connect(g);
  const mk = pair("make");
  return {
    input: c,
    output: g,
    links,
    after: (p) => {
      const T = pair("thr") ? pair("thr")[1](p[pair("thr")[0]]) : c.threshold.value,
        R = Math.min(20, pair("ratio") ? pair("ratio")[1](p[pair("ratio")[0]]) : c.ratio.value);
      g.gain.value = sndGain((mk ? mk[1](p[mk[0]]) : fix("make", 0)) + 0.6 * T * (1 - 1 / R));
    },
  };
}
/* Rooms: the answer of a room to one click, made by the same echo lines as above. */
const sndRooms = new Map();
const SND_ROOM = {
  room: [0.5, 5200, 0.55, 0.004],
  hall: [2.4, 4200, 1.7, 0.024],
  plate: [1.6, 9500, 0.8, 0.001],
  church: [4.5, 3000, 2.4, 0.04],
  spring: [1.8, 3600, 1, 0.02],
  tiles: [0.9, 11000, 0.5, 0.003],
};
function sndRoomOf(ctx, kind, size, dark) {
  const k = [ctx.sampleRate, kind, size.toFixed(2), dark.toFixed(2)].join();
  let b = sndRooms.get(k);
  if (b) return b;
  const fs = ctx.sampleRate,
    [t, d, s, pre] = SND_ROOM[kind] || SND_ROOM.room,
    t60 = t * sndGlide(0.4, 2.2, size),
    N = Math.ceil(Math.min(7, t60 * 1.15 + 0.1) * fs);
  let c;
  if (kind === "spring") {
    c = [0, 1].map((e) => {
      const x = new Float32Array(N),
        D = Math.round((e ? 0.041 : 0.037) * fs);
      for (let r = 0; r * D < N; r++) {
        const g = Math.pow(10, (-3 * r * D) / (t60 * fs)) * (r % 2 ? -1 : 1);
        for (let i = 0; i < 0.05 * fs * (1 + r * 0.35); i++) {
          const u = i / (0.05 * fs * (1 + r * 0.35)),
            j = r * D + i + Math.round(pre * fs);
          if (j >= N) break;
          x[j] +=
            g *
            Math.sin(SND_TAU * (4200 - 3700 * Math.pow(u, 0.45)) * (i / fs)) *
            Math.pow(1 - u, 2) *
            0.4;
        }
      }
      return x;
    });
  } else {
    const i = new Float32Array(N);
    i[0] = 1;
    c = sndRoom(
      [i, i.slice()],
      { t60, damp: d * sndGlide(1.5, 0.3, dark), size: s * (0.7 + size * 0.6), pre, low: 90 },
      fs,
    );
  }
  let e = 0;
  const a = 1 - Math.exp((-SND_TAU * 450) / fs);
  for (const x of c) {
    let l = 0;
    for (let i = 0; i < N; i++) {
      l += a * (x[i] - l);
      e += l * l;
    }
  }
  const g = Math.sqrt((2 * a) / (2 - a) / (e + 1e-12)); // equally loud for speech, however dark the room
  for (const x of c) for (let i = 0; i < N; i++) x[i] *= g * (i > N - 900 ? (N - i) / 900 : 1);
  b = sndBuffer(c, fs);
  sndRooms.set(k, b);
  if (sndRooms.size > 24) sndRooms.delete(sndRooms.keys().next().value);
  return b;
}
/** Adds a sound effect. make(ctx, p) gives {input, output, links, after(p), end()}; pre(chs, fs, p) changes the samples themselves before anything plays. */
const sfx = (id, name, cat, sub, params, make, more = {}) =>
  (SFX[id] = {
    id,
    name,
    cat,
    sub,
    params,
    ...more,
    build: (ctx, p, curve) => {
      const n = make(ctx, p),
        vf = (v) => v,
        lim = (q, v) => clamp(v, q.minValue, q.maxValue),
        put = (p2, soft) => {
          for (const [k, q, map = vf] of n.links || []) {
            if (curve?.has?.(k)) continue;
            const v = lim(q, map(p2[k]));
            soft ? q.setTargetAtTime(v, ctx.currentTime, 0.015) : (q.value = v);
          }
          n.after?.(p2);
        };
      put(p);
      for (const [k, q, map = vf] of n.links || []) curve?.(k, q, (v) => lim(q, map(v)));
      return {
        input: n.input,
        output: n.output,
        dyns: n.dyns || (n.dyn ? [n.dyn] : []),
        set: (p2) => put(p2, true),
        end: () => {
          for (const o of n.runs || [])
            try {
              o.stop();
            } catch {}
          for (const d of n.dyns || (n.dyn ? [n.dyn] : [])) d.port?.postMessage(0);
          n.end?.();
        },
      };
    },
  });
const sndP = (name, min, max, base, unit, more) => ({
    name,
    min,
    max,
    base,
    ...(unit ? { unit } : {}),
    ...more,
  }),
  sndHz = (v) =>
    v >= 1000 ? T("{1} kHz", +(v / 1000).toFixed(v < 10000 ? 2 : 1)) : T("{1} Hz", Math.round(v)),
  sndUdb = (v) => T("{1}{2} dB", v > 0.04 ? "+" : "", num(v, 1)),
  sndMs = (v) => T("{1} ms", v < 10 ? num(v, 1) : Math.round(v)),
  sndPc = (v) => Math.round(v * 100) + "%",
  sndFq = (n, a, b, c) => sndP(n, a, b, c, sndHz, { log: 1 }),
  sndMixP = (b) => sndP("Amount", 0, 1, b, sndPc);
/** An effect laid beside the dry sound: mix 0 is dry, 1 only the effect, equally loud between. */
const sndBlend = (ctx, a, z, name = "mix") => {
  const i = sndG(ctx),
    o = sndG(ctx),
    d = sndG(ctx),
    w = sndG(ctx);
  i.connect(d);
  d.connect(o);
  i.connect(a.input || a);
  (z.output || z).connect(w);
  w.connect(o);
  return {
    input: i,
    output: o,
    links: [
      [name, d.gain, (v) => Math.cos((v * Math.PI) / 2)],
      [name, w.gain, (v) => Math.sin((v * Math.PI) / 2)],
    ],
  };
};
/* Shaping the tone */
const SND_BAND = [
    ["off", "Off"],
    ["hp", "Cut below"],
    ["ls", "Low shelf"],
    ["bell", "Bell"],
    ["hs", "High shelf"],
    ["lp", "Cut above"],
    ["notch", "Notch"],
  ],
  SND_TYPE = {
    hp: "highpass",
    ls: "lowshelf",
    bell: "peaking",
    hs: "highshelf",
    lp: "lowpass",
    notch: "notch",
    off: "peaking",
  },
  SND_EQ = [
    ["hp", 40, 0],
    ["ls", 90, 0],
    ["bell", 220, 0],
    ["bell", 500, 0],
    ["bell", 1200, 0],
    ["bell", 3200, 0],
    ["hs", 8000, 0],
    ["lp", 18000, 0],
  ];
const sndEqSet = (b, t, f, g, q) => {
  b.type = SND_TYPE[t] || "peaking";
  b.frequency.value = Math.min(f, b.context.sampleRate * 0.49);
  b.gain.value = t === "off" ? 0 : g;
  b.Q.value = t === "hp" || t === "lp" ? sndDb(q) : q;
};
sfx(
  "eq8",
  "Equalizer, 8 bands",
  "Tone",
  "Parametric EQ",
  Object.fromEntries(
    SND_EQ.flatMap(([t, f], i) => [
      [
        "t" + (i + 1),
        { name: T("Band {1}", i + 1), base: i === 0 || i === 7 ? "off" : t, options: SND_BAND },
      ],
      ["f" + (i + 1), sndFq(T("Band {1}, where", i + 1), 20, 20000, f)],
      ["g" + (i + 1), sndP(T("Band {1}, level", i + 1), -24, 24, 0, sndUdb)],
      [
        "q" + (i + 1),
        sndP(T("Band {1}, narrow", i + 1), 0.1, 18, 0.9, (v) => num(v, 2), { log: 1 }),
      ],
    ]),
  ),
  (ctx) => {
    const B = SND_EQ.map(() => ctx.createBiquadFilter()),
      n = sndRow(...B);
    return {
      ...n,
      links: B.flatMap((b, i) => [
        ["f" + (i + 1), b.frequency],
        ["g" + (i + 1), b.gain],
      ]),
      after: (p) =>
        B.forEach((b, i) => {
          const k = i + 1,
            t = p["t" + k];
          b.type = SND_TYPE[t] || "peaking";
          if (t === "off") {
            b.gain.cancelScheduledValues(0);
            b.gain.value = 0;
          }
          b.Q.value = t === "hp" || t === "lp" ? sndDb(p["q" + k]) : p["q" + k];
        }),
    };
  },
  { graph: "eq" },
);
sfx(
  "eq3",
  "Low, middle, high",
  "Tone",
  "Three-band EQ",
  {
    low: sndP("Low", -18, 18, 0, sndUdb),
    mid: sndP("Middle", -18, 18, 0, sndUdb),
    high: sndP("High", -18, 18, 0, sndUdb),
    f: sndFq("Middle at", 250, 5000, 1000),
  },
  (ctx) => {
    const a = sndBq(ctx, "lowshelf", 160),
      b = sndBq(ctx, "peaking", 1000, 0.6),
      c = sndBq(ctx, "highshelf", 5200);
    return {
      ...sndRow(a, b, c),
      links: [
        ["low", a.gain],
        ["mid", b.gain],
        ["high", c.gain],
        ["f", b.frequency],
      ],
    };
  },
);
sfx(
  "lowcut",
  "Cut the lows",
  "Tone",
  "High pass",
  { f: sndFq("Below", 20, 2000, 90), steep: { name: "Steep", base: true } },
  (ctx, p) => {
    const a = sndBq(ctx, "highpass", 90, 0.54),
      b = sndBq(ctx, "highpass", 90, 1.31);
    return {
      ...sndRow(a, b),
      links: [
        ["f", a.frequency],
        ["f", b.frequency, (v) => (p.steep ? v : 10)],
      ],
    };
  },
);
sfx(
  "highcut",
  "Cut the highs",
  "Tone",
  "Low pass",
  {
    f: sndFq("Above", 200, 20000, 7000),
    res: sndP("Ring at the edge", 0.5, 12, 0.7, (v) => num(v, 1)),
  },
  (ctx) => {
    const a = sndBq(ctx, "lowpass", 7000, 0.7),
      b = sndBq(ctx, "lowpass", 7000, 0.7);
    return {
      ...sndRow(a, b),
      links: [
        ["f", a.frequency],
        ["f", b.frequency],
        ["res", b.Q, sndDb],
      ],
    };
  },
);
sfx(
  "phone",
  "Telephone",
  "Character",
  "Band pass",
  {
    lo: sndFq("From", 150, 1000, 380),
    hi: sndFq("To", 1500, 6000, 3100),
    dirt: sndP("Dirt", 0, 1, 0.35, sndPc),
    mix: sndMixP(1),
  },
  (ctx) => {
    const pre = sndG(ctx),
      w = sndShape(ctx, (x) => Math.tanh(x * 2.2) / 1.1),
      a = [
        sndBq(ctx, "highpass", 380, 0.9),
        sndBq(ctx, "highpass", 380, 0.7),
        sndBq(ctx, "lowpass", 3100, 0.9),
        sndBq(ctx, "lowpass", 3100, 0.7),
      ],
      pk = sndBq(ctx, "peaking", 1700, 1.2, 5),
      post = sndG(ctx, 1),
      r = sndRow(a[0], a[1], a[2], a[3], pk, pre, w, post),
      b = sndBlend(ctx, r, r);
    return {
      ...b,
      links: [
        ...b.links,
        ["lo", a[0].frequency],
        ["lo", a[1].frequency],
        ["hi", a[2].frequency],
        ["hi", a[3].frequency],
        ["dirt", pre.gain, (v) => 0.4 + v * 5],
        ["dirt", post.gain, (v) => 1.25 / (0.4 + v * 2.6)],
      ],
    };
  },
);
sfx(
  "hum",
  "Remove hum",
  "Clean",
  "Mains hum, 50 or 60 Hz",
  {
    base: {
      name: "Mains",
      base: "50",
      options: [
        ["50", "50 Hz"],
        ["60", "60 Hz"],
      ],
    },
    n: sndP("Overtones", 1, 10, 6, (v) => Math.round(v) + ""),
    width: sndP("Width", 0.5, 6, 1.5, (v) => T("{1} Hz", num(v, 1))),
  },
  (ctx) => {
    const B = Array.from({ length: 10 }, () => sndBq(ctx, "notch", 50, 30));
    return {
      ...sndRow(...B),
      after: (p) =>
        B.forEach((b, i) => {
          const f = +p.base * (i + 1);
          if (i < Math.round(p.n)) {
            b.type = "notch";
            b.frequency.value = f;
            b.Q.value = f / p.width;
          } else {
            b.type = "peaking";
            b.gain.value = 0;
          }
        }),
    };
  },
);
sfx(
  "tilt",
  "Darker or lighter",
  "Tone",
  "Tilt",
  {
    v: sndP("Tilt", -1, 1, 0, (v) =>
      Math.abs(v) < 0.01
        ? T("even")
        : v < 0
          ? T("{1} darker", sndPc(Math.abs(v)))
          : T("{1} lighter", sndPc(Math.abs(v))),
    ),
  },
  (ctx) => {
    const a = sndBq(ctx, "lowshelf", 650),
      b = sndBq(ctx, "highshelf", 1400);
    return {
      ...sndRow(a, b),
      links: [
        ["v", a.gain, (v) => -v * 9],
        ["v", b.gain, (v) => v * 9],
      ],
    };
  },
);
/* Level */
sfx(
  "gate",
  "Noise gate",
  "Level",
  "Quiet parts go silent",
  {
    thr: sndP("Opens at", -80, -10, -45, sndUdb),
    range: sndP("How far down", 3, 80, 30, sndUdb),
    att: sndP("Opens in", 0.1, 50, 2, sndMs),
    rel: sndP("Closes in", 10, 1000, 160, sndMs),
  },
  (ctx) =>
    sndDyn(ctx, "gate", { thr: "thr", range: "range", att: "att", rel: "rel", ratio: 3, knee: 0 }),
);
sfx(
  "comp",
  "Compressor",
  "Level",
  "Evens loud and soft",
  {
    thr: sndP("Starts at", -60, 0, -22, sndUdb),
    ratio: sndP("How hard", 1, 20, 3, (v) => num(v, 1) + ":1"),
    att: sndP("Reacts in", 0.1, 200, 10, sndMs, { log: 1 }),
    rel: sndP("Lets go in", 10, 2000, 140, sndMs, { log: 1 }),
    knee: sndP("Soft start", 0, 30, 8, sndUdb),
    make: sndP("Add level", -12, 24, 3, sndUdb),
  },
  (ctx) =>
    sndDyn(ctx, "comp", {
      thr: "thr",
      ratio: "ratio",
      att: "att",
      rel: "rel",
      knee: "knee",
      make: "make",
    }),
  { graph: "comp" },
);
sfx(
  "limit",
  "Limiter",
  "Level",
  "Never louder than",
  {
    thr: sndP("Ceiling", -24, 0, -1, sndUdb),
    push: sndP("Push into it", 0, 24, 0, sndUdb),
    rel: sndP("Lets go in", 10, 600, 80, sndMs),
  },
  (ctx) => {
    const g = sndG(ctx),
      d = sndDyn(ctx, "limit", { thr: "thr", rel: "rel", ratio: 40, knee: 0, att: 0.5 });
    return {
      ...sndRow(g, d),
      dyn: d.dyn,
      after: d.after,
      links: [...d.links, ["push", g.gain, sndGain]],
    };
  },
);
sfx(
  "bands",
  "Compressor, three bands",
  "Level",
  "Low, middle and high apart",
  {
    lo: sndFq("Low up to", 60, 500, 180),
    hi: sndFq("High from", 1500, 9000, 4000),
    amount: sndP("How hard", 0, 1, 0.5, sndPc),
    make: sndP("Add level", -6, 12, 2, sndUdb),
  },
  (ctx) => {
    const i = sndG(ctx),
      o = sndG(ctx),
      f = [["lowpass"], ["highpass", "lowpass"], ["highpass"]],
      D = [],
      links = [["make", o.gain, sndGain]];
    f.forEach((t, k) => {
      let n = i;
      for (const y of t)
        for (let j = 0; j < 2; j++) {
          const b = sndBq(ctx, y, 200, 0.707);
          links.push([k === 0 || (k === 1 && y === "highpass") ? "lo" : "hi", b.frequency]);
          n.connect(b);
          n = b;
        }
      const d = sndDyn(ctx, "comp", {
        thr: ["amount", (v) => -14 - v * [16, 18, 22][k]],
        ratio: ["amount", (v) => 1 + v * 4],
        att: [18, 8, 3][k],
        rel: [180, 120, 70][k],
        knee: 8,
        make: ["amount", (v) => v * [4, 5, 7][k]],
      });
      n.connect(d.input);
      d.output.connect(o);
      D.push(d);
      links.push(...d.links);
    });
    return {
      input: i,
      output: o,
      links,
      dyns: D.map((d) => d.dyn).filter(Boolean),
      after: (p) => D.forEach((d) => d.after?.(p)),
    };
  },
);
sfx(
  "deess",
  "Soften sharp S",
  "Clean",
  "De-esser",
  {
    thr: sndP("Starts at", -60, -10, -34, sndUdb),
    freq: sndFq("From", 3000, 10000, 5800),
    range: sndP("At most", 2, 24, 10, sndUdb),
  },
  (ctx) =>
    sndDyn(ctx, "deess", {
      thr: "thr",
      freq: "freq",
      range: "range",
      ratio: 6,
      att: 0.6,
      rel: 45,
      knee: 4,
    }),
);
/* Cleaning works on the samples before they play. */
const sndThrough = (ctx) => {
  const g = sndG(ctx);
  return { input: g, output: g };
};
sfx(
  "denoise",
  "Remove noise",
  "Clean",
  "Hiss, fans, air",
  { amount: sndP("How much", 0, 1, 0.7, sndPc), floor: sndP("Leave behind", -40, -6, -20, sndUdb) },
  sndThrough,
  { pre: (c, fs, p) => sndDenoise(c, fs, p.amount, p.floor) },
);
sfx(
  "declick",
  "Remove clicks",
  "Clean",
  "Mouth clicks, crackle",
  { amount: sndP("How much", 0, 1, 0.6, sndPc) },
  sndThrough,
  { pre: (c, fs, p) => sndDeclick(c, fs, p.amount) },
);
sfx(
  "dry",
  "Less room echo",
  "Clean",
  "De-reverb",
  { amount: sndP("How much", 0, 1, 0.6, sndPc) },
  sndThrough,
  { pre: (c, fs, p) => sndDry(c, fs, p.amount) },
);
/* Space */
const sndVerbFx = (ctx, p) => {
  const v = ctx.createConvolver(),
    pre = ctx.createDelay(0.3);
  v.normalize = false;
  pre.connect(v);
  let was = "";
  const b = sndBlend(ctx, pre, v);
  return {
    ...b,
    links: [...b.links, ["pre", pre.delayTime, (x) => x / 1000]],
    after: (q) => {
      const k = q.kind + q.size + q.dark;
      if (k !== was) {
        was = k;
        v.buffer = sndRoomOf(ctx, q.kind, q.size, q.dark);
      }
    },
  };
};
sfx(
  "reverb",
  "Reverb",
  "Space",
  "Room, hall, plate, spring",
  {
    kind: {
      name: "Place",
      base: "room",
      options: [
        ["room", "Room"],
        ["hall", "Hall"],
        ["plate", "Plate"],
        ["spring", "Spring"],
        ["church", "Church"],
        ["tiles", "Bathroom"],
      ],
    },
    size: sndP("How long", 0, 1, 0.4, sndPc),
    dark: sndP("Dark", 0, 1, 0.4, sndPc),
    pre: sndP("Starts after", 0, 200, 12, sndMs),
    mix: sndMixP(0.28),
  },
  sndVerbFx,
);
const sndEcho = (ping) => (ctx) => {
  const i = sndG(ctx),
    o = sndG(ctx),
    d = sndG(ctx),
    w = sndG(ctx),
    a = ctx.createDelay(2),
    b = ctx.createDelay(2),
    l = sndBq(ctx, "lowpass", 5000),
    h = sndBq(ctx, "highpass", 120),
    fb = sndG(ctx),
    sum = sndG(ctx);
  i.connect(d);
  d.connect(o);
  w.connect(o);
  const links = [
    ["mix", d.gain, (v) => Math.cos((v * Math.PI) / 2)],
    ["mix", w.gain, (v) => Math.sin((v * Math.PI) / 2)],
    ["back", fb.gain],
    ["tone", l.frequency],
    ["time", a.delayTime, (v) => v / 1000],
  ];
  i.connect(sum);
  sum.connect(l);
  l.connect(h);
  h.connect(a);
  if (ping) {
    const pl = ctx.createStereoPanner(),
      pr = ctx.createStereoPanner();
    pl.pan.value = -0.9;
    pr.pan.value = 0.9;
    a.connect(b);
    a.connect(pl);
    b.connect(pr);
    pl.connect(w);
    pr.connect(w);
    b.connect(fb);
    links.push(["time", b.delayTime, (v) => v / 1000]);
  } else {
    a.connect(w);
    a.connect(fb);
  }
  fb.connect(sum);
  return { input: i, output: o, links };
};
sfx(
  "echo",
  "Echo",
  "Space",
  "Delay",
  {
    time: sndP("Every", 20, 1500, 340, sndMs, { log: 1 }),
    back: sndP("How often", 0, 0.92, 0.38, sndPc),
    tone: sndFq("Darker above", 600, 16000, 4800),
    mix: sndMixP(0.3),
  },
  sndEcho(false),
);
sfx(
  "pingpong",
  "Echo, ear to ear",
  "Space",
  "Ping-pong delay",
  {
    time: sndP("Every", 20, 1000, 260, sndMs, { log: 1 }),
    back: sndP("How often", 0, 0.92, 0.5, sndPc),
    tone: sndFq("Darker above", 600, 16000, 5600),
    mix: sndMixP(0.32),
  },
  sndEcho(true),
);
sfx(
  "slap",
  "Slap echo",
  "Space",
  "One quick repeat",
  { time: sndP("After", 40, 180, 95, sndMs), mix: sndMixP(0.3) },
  (ctx) => {
    const d = ctx.createDelay(0.5),
      l = sndBq(ctx, "lowpass", 5200),
      b = sndBlend(ctx, d, l);
    d.connect(l);
    return { ...b, links: [...b.links, ["time", d.delayTime, (v) => v / 1000]] };
  },
);
sfx(
  "nextroom",
  "In the next room",
  "Character",
  "Behind a wall",
  { wall: sndP("How thick", 0, 1, 0.6, sndPc), room: sndP("Room", 0, 1, 0.45, sndPc) },
  (ctx) => {
    const a = sndBq(ctx, "lowpass", 700, 0.7),
      b = sndBq(ctx, "lowpass", 700, 0.7),
      pk = sndBq(ctx, "peaking", 180, 1, 4),
      v = ctx.createConvolver(),
      g = sndG(ctx),
      o = sndG(ctx);
    v.normalize = false;
    v.buffer = sndRoomOf(ctx, "room", 0.55, 0.9);
    a.connect(b);
    b.connect(pk);
    pk.connect(o);
    pk.connect(v);
    v.connect(g);
    g.connect(o);
    return {
      input: a,
      output: o,
      links: [
        ["wall", a.frequency, (x) => sndGlide(1900, 260, x)],
        ["wall", b.frequency, (x) => sndGlide(2400, 300, x)],
        ["room", g.gain],
      ],
    };
  },
);
sfx(
  "width",
  "Stereo width",
  "Space",
  "Narrow to wide",
  { w: sndP("Width", 0, 2, 1.3, sndPc), low: sndFq("Keep middle below", 20, 500, 120) },
  (ctx) => {
    const sp = ctx.createChannelSplitter(2),
      me = ctx.createChannelMerger(2),
      i = sndG(ctx),
      M = ctx.createGain(),
      s = ctx.createGain(),
      h = sndBq(ctx, "highpass", 120),
      g = ctx.createGain(),
      inv = ctx.createGain(),
      sn = ctx.createGain();
    M.gain.value = 0.5;
    s.gain.value = 0.5;
    sn.gain.value = -0.5;
    inv.gain.value = -1;
    i.connect(sp);
    sp.connect(M, 0);
    sp.connect(M, 1);
    sp.connect(s, 0);
    sp.connect(sn, 1);
    const S2 = ctx.createGain();
    s.connect(S2);
    sn.connect(S2);
    S2.connect(h);
    h.connect(g);
    M.connect(me, 0, 0);
    M.connect(me, 0, 1);
    g.connect(me, 0, 0);
    g.connect(inv);
    inv.connect(me, 0, 1);
    return {
      input: i,
      output: me,
      links: [
        ["w", g.gain],
        ["low", h.frequency],
      ],
    };
  },
);
sfx(
  "ears",
  "Left and right",
  "Space",
  "Fix sound in one ear",
  {
    kind: {
      name: "Play",
      base: "left",
      options: [
        ["left", "Left in both ears"],
        ["right", "Right in both ears"],
        ["mono", "Both mixed to one"],
        ["swap", "Left and right changed"],
      ],
    },
  },
  (ctx) => {
    const i = sndG(ctx),
      sp = ctx.createChannelSplitter(2),
      me = ctx.createChannelMerger(2),
      G = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].map(([a, b]) => {
        const g = ctx.createGain();
        sp.connect(g, a);
        g.connect(me, 0, b);
        return g;
      });
    i.connect(sp);
    return {
      input: i,
      output: me,
      after: (p) =>
        ({
          left: [1, 0, 1, 0],
          right: [0, 1, 0, 1],
          mono: [0.5, 0.5, 0.5, 0.5],
          swap: [0, 1, 1, 0],
        })[p.kind]?.forEach((v, k) => (G[k].gain.value = v)),
    };
  },
);
/* Movement */
const sndWave = (delays, deep, fbk) => (ctx, p) => {
  const i = sndG(ctx),
    o = sndG(ctx),
    d = sndG(ctx),
    w = sndG(ctx),
    me = ctx.createChannelMerger(2),
    links = [
      ["mix", d.gain, (v) => Math.cos((v * Math.PI) / 2)],
      ["mix", w.gain, (v) => Math.sin((v * Math.PI) / 2)],
    ],
    runs = [];
  i.connect(d);
  d.connect(o);
  w.connect(o);
  me.connect(w);
  delays.forEach(([ms, ear, ph]) => {
    const l = ctx.createDelay(0.1),
      f = sndLfo(ctx, 1, "sine", ph),
      g = ctx.createGain();
    l.delayTime.value = ms / 1000;
    f.connect(g);
    g.connect(l.delayTime);
    i.connect(l);
    const v = ctx.createGain();
    v.channelCount = 1;
    v.channelCountMode = "explicit";
    v.gain.value = 1 / Math.sqrt(delays.length / 2);
    l.connect(v);
    v.connect(me, 0, ear);
    if (fbk) {
      const b = ctx.createGain();
      l.connect(b);
      b.connect(l);
      links.push(["back", b.gain]);
    }
    links.push(["rate", f.frequency], ["deep", g.gain, (x) => (x * deep) / 1000]);
    runs.push(f);
  });
  return { input: i, output: o, links, runs };
};
sfx(
  "chorus",
  "Chorus",
  "Movement",
  "More than one",
  {
    rate: sndP("Speed", 0.05, 6, 0.7, (v) => T("{1} Hz", num(v, 2))),
    deep: sndP("Depth", 0, 1, 0.5, sndPc),
    mix: sndMixP(0.45),
  },
  sndWave(
    [
      [13, 0, 0.01],
      [19, 1, 1.6],
      [24, 0, 3.1],
      [29, 1, 4.6],
    ],
    5,
  ),
);
sfx(
  "flanger",
  "Flanger",
  "Movement",
  "Jet sweep",
  {
    rate: sndP("Speed", 0.03, 5, 0.25, (v) => T("{1} Hz", num(v, 2))),
    deep: sndP("Depth", 0, 1, 0.8, sndPc),
    back: sndP("Ring", 0, 0.9, 0.6, sndPc),
    mix: sndMixP(0.5),
  },
  sndWave(
    [
      [3.4, 0, 0.01],
      [3.4, 1, 1.2],
    ],
    2.8,
    true,
  ),
);
sfx(
  "phaser",
  "Phaser",
  "Movement",
  "Slow swirl",
  {
    rate: sndP("Speed", 0.03, 6, 0.4, (v) => T("{1} Hz", num(v, 2))),
    deep: sndP("Depth", 0, 1, 0.7, sndPc),
    f: sndFq("Around", 200, 3000, 800),
    back: sndP("Ring", 0, 0.9, 0.4, sndPc),
    mix: sndMixP(0.5),
  },
  (ctx) => {
    const i = sndG(ctx),
      A = Array.from({ length: 6 }, () => sndBq(ctx, "allpass", 800, 0.6)),
      fb = sndG(ctx),
      l = sndLfo(ctx, 0.4),
      g = ctx.createGain(),
      r = sndRow(i, ...A),
      dl = ctx.createDelay(0.02);
    A.at(-1).connect(fb);
    fb.connect(dl);
    dl.delayTime.value = 0.003;
    dl.connect(A[0]);
    l.connect(g);
    const links = [
      ["rate", l.frequency],
      ["deep", g.gain, (v) => v * 2200],
      ["back", fb.gain],
    ];
    for (const a of A) {
      g.connect(a.detune);
      links.push(["f", a.frequency]);
    }
    const b = sndBlend(ctx, r, r);
    return { ...b, links: [...b.links, ...links], runs: [l] };
  },
);
sfx(
  "tremolo",
  "Tremolo",
  "Movement",
  "Level shakes",
  {
    rate: sndP("Speed", 0.2, 30, 5.5, (v) => T("{1} Hz", num(v, 1))),
    deep: sndP("Depth", 0, 1, 0.6, sndPc),
    shape: {
      name: "Shape",
      base: "sine",
      options: [
        ["sine", "Round"],
        ["triangle", "Straight"],
        ["square", "On and off"],
      ],
    },
  },
  (ctx) => {
    const g = sndG(ctx),
      l = sndLfo(ctx, 5),
      d = ctx.createGain(),
      s = sndBq(ctx, "lowpass", 180);
    l.connect(s);
    s.connect(d);
    d.connect(g.gain);
    return {
      input: g,
      output: g,
      links: [
        ["rate", l.frequency],
        ["deep", d.gain, (v) => v * 0.5],
        ["deep", g.gain, (v) => 1 - v * 0.5],
      ],
      after: (p) => (l.type = p.shape),
      runs: [l],
    };
  },
);
sfx(
  "autopan",
  "Ear to ear",
  "Movement",
  "Auto pan, 8D",
  {
    rate: sndP("Speed", 0.03, 8, 0.25, (v) => T("{1} Hz", num(v, 2))),
    deep: sndP("How far", 0, 1, 0.85, sndPc),
  },
  (ctx) => {
    const s = ctx.createStereoPanner(),
      i = sndG(ctx),
      l = sndLfo(ctx, 0.25),
      g = ctx.createGain();
    i.connect(s);
    l.connect(g);
    g.connect(s.pan);
    return {
      input: i,
      output: s,
      links: [
        ["rate", l.frequency],
        ["deep", g.gain],
      ],
      runs: [l],
    };
  },
);
/* Dirt */
sfx(
  "drive",
  "Warmth and drive",
  "Dirt",
  "Saturation",
  {
    amount: sndP("Drive", 0, 1, 0.35, sndPc),
    kind: {
      name: "Kind",
      base: "tape",
      options: [
        ["tape", "Tape, soft"],
        ["tube", "Tube, warm"],
        ["hard", "Amplifier, hard"],
        ["fold", "Torn"],
      ],
    },
    tone: sndFq("Darker above", 1500, 18000, 12000),
    mix: sndMixP(1),
  },
  (ctx) => {
    const a = sndG(ctx),
      w = ctx.createWaveShaper(),
      h = sndBq(ctx, "highpass", 12),
      l = sndBq(ctx, "lowpass", 12000),
      o = sndG(ctx),
      r = sndRow(a, w, h, l, o),
      b = sndBlend(ctx, r, r),
      K = {
        tape: (x) => Math.tanh(x),
        tube: (x) => (x >= 0 ? 1 - Math.exp(-x * 1.15) : -Math.tanh(-x * 0.92)),
        hard: (x) => clamp(x * 1.4, -0.9, 0.9),
        fold: (x) => Math.sin(x * 1.6),
      };
    w.oversample = "4x";
    let was = "";
    return {
      ...b,
      links: [...b.links, ["tone", l.frequency]],
      after: (p) => {
        const k = p.kind + p.amount.toFixed(3);
        if (k === was) return;
        was = k;
        const d = sndGlide(0.6, 16, p.amount),
          c = new Float32Array(4097),
          f = K[p.kind] || K.tape,
          off = p.kind === "tube" ? 0.12 * p.amount : 0;
        for (let i = 0; i < 4097; i++) c[i] = f((i / 2048 - 1) * d + off) - f(off);
        w.curve = c;
        let e = 0;
        for (let i = 0; i < 200; i++) {
          const v = f(Math.sin((i / 200) * SND_TAU) * 0.25 * d + off) - f(off);
          e += v * v;
        }
        o.gain.value = Math.min(3, 0.177 / Math.sqrt(e / 200));
      },
    };
  },
);
sfx(
  "crush",
  "Bit crush",
  "Dirt",
  "Old digital",
  {
    bits: sndP("Steps", 1, 16, 6, (v) => T("{1} bit", num(v, 1))),
    rate: sndFq("Sample rate", 500, 44000, 9000),
    mix: sndMixP(1),
  },
  (ctx) => {
    if (sndHas.has(ctx)) {
      const n = new AudioWorkletNode(ctx, "snd-crush", {
          outputChannelCount: [2],
          channelCount: 2,
          channelCountMode: "explicit",
        }),
        b = sndBlend(ctx, n, n);
      return {
        ...b,
        links: [...b.links, ["bits", n.parameters.get("bits")], ["rate", n.parameters.get("rate")]],
        end: () => n.port.postMessage(0),
      };
    }
    const w = ctx.createWaveShaper(),
      l = sndBq(ctx, "lowpass", 9000),
      b = sndBlend(ctx, w, l);
    w.connect(l);
    return {
      ...b,
      links: [...b.links, ["rate", l.frequency, (v) => v / 2]],
      after: (p) => {
        const q = Math.pow(2, p.bits - 1),
          c = new Float32Array(8193);
        for (let i = 0; i < 8193; i++) c[i] = Math.round((i / 4096 - 1) * q) / q;
        w.curve = c;
      },
    };
  },
);
/* Voices and characters */
sfx(
  "pitch",
  "Higher or lower",
  "Voice",
  "Pitch, same length",
  { semi: sndP("Half notes", -12, 12, 0, (v) => (v > 0 ? "+" : "") + num(v, 1)) },
  sndThrough,
  { pre: (c, fs, p) => sndPitch(c, fs, p.semi) },
);
const sndRobotFx = (ctx) => {
  const i = sndG(ctx),
    r = sndG(ctx, 0),
    l = sndLfo(ctx, 50, "sawtooth"),
    d = ctx.createDelay(0.05),
    f = sndG(ctx),
    c = sndG(ctx, 1.5),
    b = sndBlend(ctx, i, c);
  i.connect(r);
  l.connect(r.gain);
  r.connect(d);
  d.connect(f);
  f.connect(d);
  d.connect(c);
  r.connect(c);
  return {
    ...b,
    links: [
      ...b.links,
      ["f", l.frequency],
      ["f", d.delayTime, (v) => 1 / v],
      ["metal", f.gain, (v) => v * 0.85],
    ],
    runs: [l],
  };
};
sfx(
  "robot",
  "Robot",
  "Voice",
  "Ring and metal",
  { f: sndFq("Note", 25, 400, 62), metal: sndP("Metal", 0, 1, 0.6, sndPc), mix: sndMixP(0.9) },
  sndRobotFx,
);
/** A voice preset: filters [type, hertz, sharpness, dB] scaled by one amount, then a gentle squeeze. */
const sndVoiceFx = (id, name, sub, bands, squeeze, more = {}) =>
  sfx(
    id,
    name,
    "Voice",
    sub,
    {
      amount: sndP("How much", 0, 1, 0.7, sndPc),
      make: sndP("Add level", -6, 12, squeeze ? 2 : 0, sndUdb),
    },
    (ctx) => {
      const B = bands.map(([t, f, q, g]) => sndBq(ctx, t, f, q, g ?? 0)),
        o = sndG(ctx),
        links = [["make", o.gain, sndGain]],
        ds = [];
      bands.forEach(([t, f, , g], i) => {
        if (g != null) links.push(["amount", B[i].gain, (v) => v * g * 1.3]);
        else if (t === "highpass") links.push(["amount", B[i].frequency, (v) => 20 + (f - 20) * v]);
        else if (t === "lowpass")
          links.push(["amount", B[i].frequency, (v) => sndGlide(20000, f, v)]);
      });
      const L = [...B];
      if (squeeze) {
        const d = sndDyn(ctx, "comp", {
          thr: ["amount", (v) => -12 + v * (squeeze[0] + 12)],
          ratio: ["amount", (v) => 1 + v * (squeeze[1] - 1)],
          att: squeeze[2] ?? 8,
          rel: squeeze[3] ?? 120,
          knee: 10,
          make: ["amount", (v) => v * 3],
        });
        links.push(...d.links);
        ds.push(d);
        L.push(d);
      }
      if (more.ess) {
        const d = sndDyn(ctx, "deess", {
          thr: ["amount", (v) => -18 - v * 16],
          freq: 6000,
          range: 9,
          ratio: 5,
          att: 0.6,
          rel: 45,
          knee: 4,
        });
        if (d.links.length) links.push(...d.links.filter(([k]) => k === "amount"));
        ds.push(d);
        L.push(d);
      }
      return {
        ...sndRow(...L, o),
        links,
        dyns: ds.map((d) => d.dyn).filter(Boolean),
        after: (p) => ds.forEach((d) => d.after?.({ freq: 6000, thr: -30, ...p })),
      };
    },
    more,
  );
sndVoiceFx(
  "clear",
  "Clear voice",
  "Easy to follow",
  [
    ["highpass", 85, 0.7],
    ["peaking", 260, 1, -3],
    ["peaking", 3200, 0.8, 3.5],
    ["highshelf", 9500, 0.7, 2.5],
  ],
  [-26, 3.4],
  { ess: 1 },
);
sndVoiceFx(
  "warm",
  "Warm voice",
  "Near and friendly",
  [
    ["highpass", 65, 0.7],
    ["lowshelf", 190, 0.7, 3.5],
    ["peaking", 420, 1, -1.5],
    ["peaking", 3600, 0.9, -1.5],
    ["highshelf", 8500, 0.7, -2.5],
  ],
  [-24, 2.8, 12, 160],
);
sndVoiceFx(
  "bright",
  "Bright voice",
  "Young and airy",
  [
    ["highpass", 110, 0.7],
    ["peaking", 300, 1, -3],
    ["peaking", 5000, 0.7, 4],
    ["highshelf", 10500, 0.7, 5],
  ],
  [-25, 2.6],
  { ess: 1 },
);
sndVoiceFx(
  "narrator",
  "Radio voice",
  "Close, big, even",
  [
    ["highpass", 70, 0.9],
    ["lowshelf", 130, 0.7, 4],
    ["peaking", 330, 0.9, -3.5],
    ["peaking", 2600, 0.8, 2.5],
    ["highshelf", 9000, 0.7, 3],
  ],
  [-30, 5, 4, 90],
  { ess: 1 },
);
sfx(
  "deep",
  "Deep voice",
  "Voice",
  "Lower and bigger",
  {
    semi: sndP("Half notes", -10, 0, -3, (v) => num(v, 1)),
    low: sndP("Low end", 0, 12, 4, sndUdb),
  },
  (ctx) => {
    const a = sndBq(ctx, "lowshelf", 170),
      b = sndBq(ctx, "highshelf", 7000, 0.7, -2);
    return { ...sndRow(a, b), links: [["low", a.gain]] };
  },
  { pre: (c, fs, p) => sndPitch(c, fs, p.semi) },
);
sfx(
  "helium",
  "Tiny voice",
  "Voice",
  "Cartoon, higher",
  { semi: sndP("Half notes", 0, 12, 6, (v) => "+" + num(v, 1)) },
  (ctx) => {
    const a = sndBq(ctx, "highpass", 180),
      b = sndBq(ctx, "peaking", 3000, 0.8, 2);
    return sndRow(a, b);
  },
  { pre: (c, fs, p) => sndPitch(c, fs, p.semi, true) },
);
sfx(
  "radio",
  "Old radio",
  "Character",
  "Small speaker, noise",
  { age: sndP("How old", 0, 1, 0.6, sndPc), noise: sndP("Noise", 0, 1, 0.3, sndPc) },
  (ctx) => {
    const h = sndBq(ctx, "highpass", 300, 1),
      l = sndBq(ctx, "lowpass", 4200, 1),
      pk = sndBq(ctx, "peaking", 1300, 1.3, 6),
      w = sndShape(ctx, (x) => Math.tanh(x * 2.6) / 1.7),
      m = sndG(ctx),
      o = sndG(ctx),
      n = ctx.createBufferSource(),
      ng = sndG(ctx),
      nb = sndBq(ctx, "bandpass", 2300, 0.5);
    n.buffer = sndBuffer([sndNoise().slice(0, 200000)], ctx.sampleRate);
    n.loop = true;
    n.start();
    n.connect(nb);
    nb.connect(ng);
    ng.connect(o);
    return {
      ...(() => {
        const r = sndRow(h, l, pk, w, m, o);
        return r;
      })(),
      links: [
        ["age", h.frequency, (v) => sndGlide(120, 520, v)],
        ["age", l.frequency, (v) => sndGlide(9000, 2600, v)],
        ["noise", ng.gain, (v) => v * v * 0.12],
      ],
      runs: [n],
    };
  },
);
sfx(
  "megaphone",
  "Megaphone",
  "Character",
  "Loud hailer",
  { hard: sndP("How hard", 0, 1, 0.6, sndPc), echo: sndP("Street echo", 0, 1, 0.25, sndPc) },
  (ctx) => {
    const h = sndBq(ctx, "highpass", 480, 1.2),
      pre = sndG(ctx),
      w = sndShape(ctx, (x) => clamp(x * 1.3, -0.72, 0.72)),
      pk = sndBq(ctx, "peaking", 1900, 2, 9),
      l = sndBq(ctx, "lowpass", 4600, 1),
      o = sndG(ctx),
      m = sndG(ctx, 0.5),
      d = ctx.createDelay(0.5),
      g = sndG(ctx);
    d.delayTime.value = 0.17;
    const r = sndRow(h, pre, w, pk, l, m, o);
    m.connect(d);
    d.connect(g);
    g.connect(o);
    g.connect(d);
    return {
      ...r,
      links: [
        ["hard", pre.gain, (v) => sndGlide(1, 12, v)],
        ["hard", m.gain, (v) => sndGlide(0.7, 0.25, v)],
        ["echo", g.gain, (v) => v * 0.55],
      ],
    };
  },
);
sfx(
  "underwater",
  "Under water",
  "Character",
  "Deep and wobbling",
  { deep: sndP("How deep", 0, 1, 0.6, sndPc), wave: sndP("Wobble", 0, 1, 0.5, sndPc) },
  (ctx) => {
    const a = sndBq(ctx, "lowpass", 500, 1.3),
      b = sndBq(ctx, "lowpass", 700, 0.7),
      d = ctx.createDelay(0.1),
      l = sndLfo(ctx, 0.6),
      g = ctx.createGain(),
      g2 = ctx.createGain(),
      o = sndG(ctx, 1.5);
    d.delayTime.value = 0.02;
    l.connect(g);
    g.connect(a.detune);
    l.connect(g2);
    g2.connect(d.delayTime);
    return {
      ...sndRow(a, b, d, o),
      links: [
        ["deep", a.frequency, (v) => sndGlide(1500, 230, v)],
        ["deep", b.frequency, (v) => sndGlide(2500, 420, v)],
        ["wave", g.gain, (v) => v * 1100],
        ["wave", g2.gain, (v) => v * 0.006],
      ],
      runs: [l],
    };
  },
);
sfx(
  "vinyl",
  "Old record",
  "Character",
  "Crackle and wow",
  {
    dust: sndP("Dust", 0, 1, 0.45, sndPc),
    wow: sndP("Uneven turning", 0, 1, 0.35, sndPc),
    tone: sndFq("Darker above", 2000, 16000, 7500),
  },
  (ctx) => {
    const i = sndG(ctx),
      d = ctx.createDelay(0.1),
      f = sndLfo(ctx, 0.55),
      g = ctx.createGain(),
      h = sndBq(ctx, "highpass", 70),
      l = sndBq(ctx, "lowpass", 7500),
      o = sndG(ctx),
      n = ctx.createBufferSource(),
      ng = sndG(ctx);
    d.delayTime.value = 0.025;
    f.connect(g);
    g.connect(d.delayTime);
    n.buffer = sndBuffer(
      sndLay("vin", 4, [
        [0, 4, 1, sndBits({ rate: 14, f: [1000, 5200], d: 0.0009, rare: 3 })],
        [0, 4, 0.02, sndPuff({ f: 2600, q: 0.3, env: () => 1 })],
      ]),
      SND_SR,
    );
    n.loop = true;
    n.start();
    n.connect(ng);
    ng.connect(o);
    return {
      ...sndRow(i, d, h, l, o),
      links: [
        ["wow", g.gain, (v) => v * 0.0035],
        ["tone", l.frequency],
        ["dust", ng.gain, (v) => v * v * 0.5],
      ],
      runs: [f, n],
    };
  },
);

/* ══ 8. Work on the samples themselves: cleaning, pitch, speed ══ */
/** A plain fast Fourier transform for sizes that are powers of two. */
const sndFft = (() => {
  const T = new Map();
  return (re, im, back) => {
    const n = re.length;
    let t = T.get(n);
    if (!t) {
      const c = new Float64Array(n / 2),
        s = new Float64Array(n / 2),
        r = new Uint32Array(n),
        b = Math.log2(n);
      for (let i = 0; i < n / 2; i++) {
        c[i] = Math.cos((SND_TAU * i) / n);
        s[i] = Math.sin((SND_TAU * i) / n);
      }
      for (let i = 0; i < n; i++) {
        let x = i,
          y = 0;
        for (let k = 0; k < b; k++) {
          y = (y << 1) | (x & 1);
          x >>= 1;
        }
        r[i] = y;
      }
      T.set(n, (t = { c, s, r }));
    }
    const { c, s, r } = t;
    for (let i = 0; i < n; i++) {
      const j = r[i];
      if (j > i) {
        let q = re[i];
        re[i] = re[j];
        re[j] = q;
        q = im[i];
        im[i] = im[j];
        im[j] = q;
      }
    }
    for (let m = 2; m <= n; m *= 2) {
      const h = m / 2,
        st = n / m;
      for (let i = 0; i < n; i += m)
        for (let k = 0; k < h; k++) {
          const wr = c[k * st],
            wi = back ? s[k * st] : -s[k * st],
            a = i + k,
            b = a + h,
            xr = re[b] * wr - im[b] * wi,
            xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
    }
    if (back)
      for (let i = 0; i < n; i++) {
        re[i] /= n;
        im[i] /= n;
      }
  };
})();
/** Runs f over overlapping spectra: f(power, gain, frame, seen) fills the gain of every band. */
function sndSpectra(chs, fs, f, learn) {
  const n = 2048,
    hop = 512,
    h = n / 2 + 1,
    W = Float64Array.from({ length: n }, (_, i) =>
      Math.sqrt(0.5 - 0.5 * Math.cos((SND_TAU * i) / n)),
    ),
    N = chs[0].length,
    K = Math.ceil((N + n) / hop),
    mid = chs.length > 1 ? null : chs[0],
    re = new Float64Array(n),
    im = new Float64Array(n),
    out = chs.map(() => new Float32Array(N)),
    power = new Float64Array(h),
    gain = new Float64Array(h).fill(1);
  const load = (x, k) => {
      const a = k * hop - n + hop;
      for (let i = 0; i < n; i++) {
        const j = a + i;
        re[i] = j >= 0 && j < N ? x[j] * W[i] : 0;
        im[i] = 0;
      }
      return a;
    },
    both = mid || Float32Array.from(chs[0], (v, i) => (v + chs[1][i]) * 0.5);
  if (learn)
    for (let k = 3; k < K - 4; k++) {
      load(both, k);
      sndFft(re, im);
      for (let i = 0; i < h; i++) power[i] = re[i] * re[i] + im[i] * im[i];
      learn(power, k);
    }
  for (let k = 0; k < K; k++) {
    if (both !== chs[0]) {
      load(both, k);
      sndFft(re, im);
      for (let i = 0; i < h; i++) power[i] = re[i] * re[i] + im[i] * im[i];
      f(power, gain, k);
    }
    for (let c = 0; c < chs.length; c++) {
      const a = load(chs[c], k);
      sndFft(re, im);
      if (both === chs[0]) {
        for (let i = 0; i < h; i++) power[i] = re[i] * re[i] + im[i] * im[i];
        f(power, gain, k);
      }
      for (let i = 0; i < h; i++) {
        re[i] *= gain[i];
        im[i] *= gain[i];
        if (i && i < n / 2) {
          re[n - i] *= gain[i];
          im[n - i] *= gain[i];
        }
      }
      sndFft(re, im, true);
      const y = out[c];
      for (let i = 0; i < n; i++) {
        const j = a + i;
        if (j >= 0 && j < N) y[j] += re[i] * W[i] * 0.5;
      }
    }
  }
  return out;
}
/** Takes steady noise away: what the quiet moments sound like is learnt for every band, then taken off. */
function sndDenoise(chs, fs, amount = 0.7, floor = -20) {
  const h = 1025,
    H = Array.from({ length: h }, () => []),
    lo = sndGain(floor) * (1 - amount * 0.3) + (1 - amount) * 0.5,
    over = 1.4 + amount * 2.2;
  let noise = null;
  const prev = new Float64Array(h).fill(1),
    sm = new Float64Array(h);
  return sndSpectra(
    chs,
    fs,
    (P0, G) => {
      noise ??= Float64Array.from(H, (a, i) => {
        a.sort((x, y) => x - y);
        return (a[Math.floor(a.length * 0.12)] || 0) * 2.4;
      });
      for (let i = 0; i < h; i++)
        sm[i] = (P0[Math.max(0, i - 1)] + P0[i] * 2 + P0[Math.min(h - 1, i + 1)]) / 4;
      for (let i = 0; i < h; i++) {
        const g = sm[i] > 1e-12 ? Math.max(lo, 1 - (over * amount * noise[i]) / sm[i]) : lo,
          p = prev[i];
        prev[i] = G[i] = g > p ? p + (g - p) * 0.75 : p + (g - p) * 0.3;
      }
    },
    (P0) => {
      for (let i = 0; i < h; i++)
        H[i].push((P0[Math.max(0, i - 1)] + P0[i] * 2 + P0[Math.min(h - 1, i + 1)]) / 4);
    },
  );
}
/** Shortens the tail a room leaves: what is only an echo of a moment ago is turned down. */
function sndDry(chs, fs, amount = 0.6) {
  const h = 1025,
    tail = new Float64Array(h),
    g0 = new Float64Array(h).fill(1),
    dec = Math.exp(-512 / fs / 0.16);
  return sndSpectra(chs, fs, (P0, G) => {
    for (let i = 0; i < h; i++) {
      const late = tail[i] * 0.55,
        g = P0[i] > 1e-13 ? clamp(1 - (amount * 1.3 * late) / P0[i], 1 - amount * 0.92, 1) : 1;
      g0[i] += (Math.sqrt(g) - g0[i]) * (g < g0[i] ? 0.5 : 0.9);
      G[i] = g0[i];
      tail[i] = Math.max(P0[i], tail[i] * dec);
    }
  });
}
/** Finds single sharp clicks and draws the wave across them. */
function sndDeclick(chs, fs, amount = 0.6) {
  const k = lerp(26, 7, amount),
    L = Math.round(fs * 0.0018);
  return chs.map((x) => {
    const y = x.slice(),
      N = x.length;
    let avg = 1e-4;
    for (let i = 3; i < N - L * 2; i++) {
      const d = Math.abs(x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3]);
      if (d > avg * k && d > 0.004) {
        let after = 0;
        for (let j = L; j < L * 2; j++)
          after += Math.abs(x[i + j] - 3 * x[i + j - 1] + 3 * x[i + j - 2] - x[i + j - 3]);
        if (after / L < d * 0.12) {
          const a = Math.max(1, i - 6),
            b = Math.min(N - 2, i + L),
            sa = y[a] - y[a - 1],
            sb = x[b + 1] - x[b],
            n = b - a;
          for (let j = 0; j <= n; j++) {
            const u = j / n,
              u2 = u * u,
              u3 = u2 * u;
            y[a + j] =
              (2 * u3 - 3 * u2 + 1) * y[a] +
              (u3 - 2 * u2 + u) * sa * n * 0.3 +
              (3 * u2 - 2 * u3) * x[b] +
              (u3 - u2) * sb * n * 0.3;
          }
          i = b;
          continue;
        }
      }
      avg += (d - avg) * 0.0012;
    }
    return y;
  });
}
const sndHerm = (x, p) => {
  const i = Math.floor(p),
    f = p - i,
    a = x[i - 1] ?? 0,
    b = x[i] ?? 0,
    c = x[i + 1] ?? 0,
    d = x[i + 2] ?? 0;
  return (
    ((((3 * (b - c) - a + d) * f) / 2 + (2 * a - 5 * b + 4 * c - d) / 2) * f + (c - a) / 2) * f + b
  );
};
/** Another speed with the same pitch: short pieces are laid over each other where their waves fit best. where(second) gives the place in the file, in samples. */
function sndStretch(chs, fs, out, where) {
  const W = Math.round((fs * 0.046) / 2) * 2,
    hop = W / 2,
    S0 = Math.round(fs * 0.012),
    N = Math.ceil(out * fs),
    y = chs.map(() => new Float32Array(N + W)),
    M = chs[0].length,
    mid = chs.length > 1 ? Float32Array.from(chs[0], (v, i) => v + chs[1][i]) : chs[0],
    win = Float32Array.from(
      { length: W },
      (_, i) => 0.5 - 0.5 * Math.cos((SND_TAU * (i + 0.5)) / W),
    );
  let last = null;
  for (let k = -1; k * hop < N; k++) {
    const want = where((k * hop) / fs);
    let p = Math.round(want);
    if (last != null) {
      const near = last + hop;
      if (Math.abs(near - want) < S0 * 0.5 && Math.abs(near - want) < 24) p = near;
      else {
        let best = -1e18,
          at = p;
        const test = (q) => {
          let s = 0,
            e = 1e-6;
          for (let i = 0; i < hop; i += 6) {
            const a = mid[near + i] || 0,
              b = mid[q + i] || 0;
            s += a * b;
            e += b * b;
          }
          return s / Math.sqrt(e);
        };
        for (let d = -S0; d <= S0; d += 6) {
          const v = test(p + d);
          if (v > best) {
            best = v;
            at = p + d;
          }
        }
        const c = at;
        for (let d = -5; d <= 5; d++) {
          const v = test(c + d);
          if (v > best) {
            best = v;
            at = c + d;
          }
        }
        p = at;
      }
    }
    last = p;
    const o = k * hop;
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c],
        z = y[c];
      for (let i = Math.max(0, -o); i < W; i++) {
        const j = p + i;
        if (j >= 0 && j < M) z[o + i] += x[j] * win[i];
      }
    }
  }
  return y.map((z) => z.subarray(0, N));
}
/** Higher or lower by half notes, the length unchanged. */
function sndPitch(chs, fs, semi) {
  if (!semi) return chs;
  const k = Math.pow(2, semi / 12),
    N = chs[0].length,
    long = sndStretch(chs, fs, (N / fs) * k + 0.05, (t) => (t * fs) / k);
  let src0 = long;
  if (k > 1) {
    const f = long.map(() => [new SndF(), new SndF()]),
      cut = Math.min(19000, (19500 / k) * (44100 / SND_SR));
    src0 = long.map((x, c) =>
      Float32Array.from(x, (v) => f[c][1].lp(f[c][0].lp(v, cut, 0.54), cut, 1.3)),
    );
  }
  return src0.map((x) => {
    const y = new Float32Array(N);
    for (let i = 0; i < N; i++) y[i] = sndHerm(x, i * k);
    return y;
  });
}
/** The sound of an item as it plays: speed graph, backwards, cleaning and pitch worked in. {buf, at seconds in it, rate}. */
const sndMade = new Map();
function sndPrep(it, tail = 0) {
  const m = src(it.src),
    buf = m?.buf;
  if (!buf || it.freeze) return null;
  const own = it.tr && track(sndHome(it)),
    pre = [...(it.fx || []), ...(own?.fx || []), ...(S.master.fx || [])].filter(
      (e) => e.on !== false && SFX[e.type]?.pre,
    ),
    ks = it.keys?.speed?.length,
    sp = it.speed ?? 1;
  if (!it.back && !ks && !pre.length && (sp === 1 || it.pitch === "follow"))
    return { buf, at: it.in ?? 0, rate: sp };
  const key = JSON.stringify([
    it.src,
    m.ready ? 1 : 0,
    it.in,
    it.dur,
    tail,
    sp,
    it.keys?.speed,
    it.back,
    it.pitch,
    pre.map((e) => [e.type, e.p]),
  ]);
  let g = sndMade.get(key);
  if (g) {
    sndMade.delete(key);
    sndMade.set(key, g);
    return g;
  }
  const fs = buf.sampleRate,
    D = it.dur + tail,
    n = Math.ceil(D * 200) + 2,
    pos = new Float64Array(n);
  let s = 0;
  const all = it.back ? used(it) : 0;
  for (let i = 0; i < n; i++) {
    pos[i] = it.back ? all - s : s;
    s += (ks ? val(it, "speed", (i + 0.5) / 200) : sp) / 200;
  }
  const lo = Math.max(0, Math.min(pos[0], pos[n - 1])),
    a = Math.max(0, Math.floor(((it.in ?? 0) + lo) * fs) - 64),
    b = Math.min(buf.length, Math.ceil(((it.in ?? 0) + Math.max(pos[0], pos[n - 1])) * fs) + 64);
  let c = sndChans(buf)
    .slice(0, 2)
    .map((x) => x.slice(a, Math.max(a + 2, b)));
  const off = (it.in ?? 0) * fs - a;
  if (it.back) c.forEach((x) => x.reverse());
  const L = c[0].length,
    map = (t) => {
      const x = clamp(t * 200, 0, n - 1.001),
        i = Math.floor(x),
        p = (pos[i] + (pos[i + 1] - pos[i]) * (x - i)) * fs + off;
      return (it.back ? L - 1 - p : p) + (t < 0 ? t * fs : 0);
    };
  if (it.back || ks || sp !== 1) {
    if (it.pitch === "follow" || (!ks && sp === 1)) {
      const N = Math.ceil(D * fs);
      c = c.map((x) => {
        const y = new Float32Array(N);
        for (let i = 0; i < N; i++) y[i] = sndHerm(x, map(i / fs));
        return y;
      });
    } else c = sndStretch(c, fs, D, map);
  } else
    c = c.map((x) => {
      const q = Math.round(off),
        N = Math.ceil(D * fs),
        y = new Float32Array(N);
      y.set(x.subarray(q, q + N));
      return y;
    });
  for (const e of pre) c = SFX[e.type].pre(c, fs, e.p);
  g = { buf: sndBuffer(c, fs), at: 0, rate: 1 };
  sndMade.set(key, g);
  let sum = 0;
  for (const q of sndMade.values()) sum += q.buf.length * 8;
  for (const [k, q] of sndMade) {
    if (sum < 120e6) break;
    if (k !== key) {
      sndMade.delete(k);
      sum -= q.buf.length * 8;
    }
  }
  return g;
}

/* ══ 9. The desk ══ */
const sndLinked = () => S.tracks.find((t) => t.kind === "linked"),
  sndHome = (it) => (it.tr === mainTrack().id ? (sndLinked()?.id ?? it.tr) : it.tr),
  sndTracks = () =>
    S.tracks.filter(
      (t) => t.kind === "audio" || t.kind === "linked" || (t.kind === "video" && !t.main),
    ),
  sndHas1 = (it) =>
    (it.kind === "sound" || it.kind === "clip") &&
    !it.off &&
    !it.freeze &&
    !!it.src &&
    !!src(it.src)?.buf &&
    (it.kind === "sound" || !!src(it.src).wave);
const sndOpen = (t) => {
  const solo = S.tracks.some((q) => q.solo);
  return !t.mute && !(t.kind === "video" && t.hide) && (!solo || !!t.solo);
};
/** A row of effects between two points; it can be changed while it plays. */
function sndChain(ctx, from, to, curve) {
  let list = [],
    sig = null;
  const undo1 = () => {
    try {
      from.disconnect();
    } catch {}
    for (const q of list) {
      q.n.end();
      try {
        q.n.output.disconnect();
      } catch {}
    }
    list = [];
  };
  return {
    set(fx = []) {
      const on = fx.filter((e) => e.on !== false && SFX[e.type]),
        s = on.map((e) => e.type + e.id + (e.type === "lowcut" ? e.p.steep : "")).join();
      if (s !== sig) {
        sig = s;
        undo1();
        let at = from;
        for (const e of on) {
          const n = SFX[e.type].build(ctx, sndFull(e), curve?.(e));
          at.connect(n.input);
          at = n.output;
          list.push({ e: e.id, n, was: JSON.stringify(e.p) });
        }
        at.connect(to);
        return;
      }
      on.forEach((e, i) => {
        const w = JSON.stringify(e.p);
        if (list[i].was !== w) {
          list[i].was = w;
          list[i].n.set(sndFull(e));
        }
      });
    },
    find: (id) => list.find((q) => q.e === Number(id))?.n,
    end: undo1,
  };
}
const sndFull = (e) => ({
  ...Object.fromEntries(Object.entries(SFX[e.type].params).map(([k, d]) => [k, d.base])),
  ...e.p,
});
/** Every track's strip and the master, in a live or an offline context. */
function sndDesk(ctx, live) {
  const tap = (n) => {
    const s = ctx.createChannelSplitter(2),
      A = [0, 1].map((c) => {
        const a = ctx.createAnalyser();
        a.fftSize = 2048;
        a.smoothingTimeConstant = 0.75;
        s.connect(a, c);
        return a;
      });
    n.connect(s);
    return A;
  };
  const M = { in: sndG(ctx), vol: sndG(ctx), out: sndG(ctx) };
  M.chain = sndChain(ctx, M.in, M.vol);
  M.chain.set(S.master.fx);
  const d = { ctx, strips: new Map(), master: M };
  if (live) {
    const lim = sndDyn(ctx, "limit", { thr: "thr", rel: 80, ratio: 40, knee: 0, att: 0.5 }),
      clip = sndShape(ctx, (x) => clamp(x, -0.9661, 0.9661), "none");
    M.lim = lim;
    M.vol.connect(lim.input);
    lim.output.connect(M.out);
    M.raw = sndG(ctx, 0);
    M.vol.connect(M.raw);
    M.raw.connect(M.out);
    M.gate = sndG(ctx);
    M.out.connect(M.gate);
    M.gate.connect(clip);
    clip.connect(ctx.destination);
    M.taps = tap(M.gate);
    const k = sndKCoef(ctx.sampleRate),
      c1 = ctx.createIIRFilter(k[0].slice(0, 3), [1, k[0][3], k[0][4]]),
      c2 = ctx.createIIRFilter(k[1].slice(0, 3), [1, k[1][3], k[1][4]]);
    M.gate.connect(c1);
    c1.connect(c2);
    M.kTaps = tap(c2);
    for (const a of M.kTaps) a.fftSize = 32768;
  } else {
    M.vol.connect(M.out);
    M.out.connect(ctx.destination);
  }
  const level = (q, v) => (live ? q.setTargetAtTime(v, ctx.currentTime, 0.012) : (q.value = v));
  d.strip = (id) => {
    let s = d.strips.get(id);
    if (s) return s;
    s = { in: sndG(ctx), vol: sndG(ctx), pan: ctx.createStereoPanner(), open: sndG(ctx) };
    s.chain = sndChain(ctx, s.in, s.vol);
    s.vol.connect(s.pan);
    s.pan.connect(s.open);
    s.open.connect(M.in);
    if (live) s.taps = tap(s.open);
    d.strips.set(id, s);
    const t = track(id);
    if (t) {
      s.chain.set(t.fx);
      s.vol.gain.value = t.vol ?? 1;
      s.pan.pan.value = t.pan ?? 0;
      s.open.gain.value = sndOpen(t) ? 1 : 0;
    }
    return s;
  };
  d.sync = () => {
    for (const [id, s] of d.strips) {
      const t = track(id);
      if (!t) {
        s.chain.end();
        s.open.disconnect();
        d.strips.delete(id);
        continue;
      }
      s.chain.set(t.fx);
      level(s.vol.gain, t.vol ?? 1);
      level(s.pan.pan, clamp(t.pan ?? 0, -1, 1));
      level(s.open.gain, d.only ? (d.only.includes(id) ? 1 : 0) : sndOpen(t) ? 1 : 0);
    }
    M.chain.set(S.master.fx);
    level(M.vol.gain, (S.master.vol ?? 1) * sndGain(S.master.lift ?? 0));
    if (M.lim) {
      const on = S.master.limit !== false;
      for (const [, q] of M.lim.links) level(q, S.master.ceil ?? -1);
      M.lim.after?.({ thr: S.master.ceil ?? -1 });
      level(M.lim.output.gain || M.out.gain, 1);
      M.raw.gain.value = on ? 0 : 1;
      if (on !== M.on) {
        M.on = on;
        try {
          M.lim.output.disconnect(M.out);
        } catch {}
        if (on) M.lim.output.connect(M.out);
      }
    }
  };
  d.end = () => {
    for (const s of d.strips.values()) s.chain.end();
    M.chain.end();
    try {
      M.gate?.disconnect();
      M.out.disconnect();
    } catch {}
  };
  d.sync();
  return d;
}
/** The ceiling for a finished mix: also between the samples, where a player can go higher than any sample says. */
function sndCeil(c, ceil, fs) {
  sndLimit(c, ceil, false, fs);
  for (let n = 0; n < 3; n++) {
    const over = sndDb(sndTP(c)) - ceil;
    if (over <= 0.01) return;
    sndLimit(c, ceil - over - 0.05, false, fs);
  }
}
/** How an item begins and ends: its own fades, a crossing where a transition joins two shots, a few thousandths everywhere else. */
function sndEnds(it) {
  const L = on(it.tr),
    at = it.at + it.dur,
    next = L.find((q) => q !== it && Math.abs(q.at - at) < 0.05 && sndHas1(q)),
    before = L.find((q) => q !== it && Math.abs(q.at + q.dur - it.at) < 0.05 && sndHas1(q)),
    m = src(it.src),
    same = (a, b) =>
      a.src === b.src &&
      !a.back === !b.back &&
      (a.speed ?? 1) === (b.speed ?? 1) &&
      !a.keys?.speed &&
      !b.keys?.speed &&
      Math.abs(
        a.back
          ? b.in + used(b) - a.in
          : a.in + (a.kind === "clip" ? used(a) : a.dur * (a.speed ?? 1)) - b.in,
      ) < 0.02,
    room = it.back
      ? it.in
      : m.buf.duration - (it.in ?? 0) - (it.kind === "clip" ? used(it) : it.dur * (it.speed ?? 1)),
    sp = Math.max(0.1, it.keys?.speed?.length ? val(it, "speed", it.dur) : (it.speed ?? 1));
  const wrap = (a, b) =>
      a &&
      b &&
      a.src === b.src &&
      !a.join &&
      !b.join &&
      !a.back &&
      !b.back &&
      (a.speed ?? 1) === 1 &&
      (b.speed ?? 1) === 1 &&
      (b.in ?? 0) < 0.001 &&
      Math.abs(a.in + a.dur - m.buf.duration) < 0.002 &&
      Math.abs(a.at + a.dur - b.at) < 0.0005,
    wIn = wrap(before, it) && !it.fadeIn,
    wOut = wrap(it, next) && !it.fadeOut;
  const wantOut = wOut ? 0 : next ? (next.join ? next.join.dur : 0.012) : 0,
    tail = Math.max(0, Math.min(wantOut, room / sp - 0.005));
  return {
    in: wIn
      ? 0
      : it.fadeIn ||
        (it.join && before
          ? Math.min(it.join.dur, it.dur)
          : before
            ? 0.012
            : (it.in ?? 0) > 0.001 || it.back || it.join
              ? 0.004
              : 0.0004),
    out: wOut ? 0 : it.fadeOut || (tail > 0.003 ? tail : 0.005),
    tail: it.fadeOut ? 0 : tail > 0.003 ? tail : 0,
    evenIn: !it.fadeIn && before && !it.join && same(before, it),
    evenOut: !it.fadeOut && next && !next.join && same(it, next),
  };
}
const sndFadeShape = (k, kind) =>
  kind === "straight"
    ? k
    : kind === "slow"
      ? k * k
      : kind === "quick"
        ? Math.sqrt(k)
        : Math.sin((clamp(k, 0, 1) * Math.PI) / 2);
/** Starts one item on the desk: l0 is where in the item, when is the audio clock, rate the speed of playing. */
function sndVoice1(desk, it, l0, when, rate, until = Infinity) {
  const ctx = desk.ctx,
    E = sndEnds(it),
    g = sndPrep(it, E.tail);
  if (!g) return null;
  const end = Math.min(it.dur + E.tail, until),
    len = end - l0;
  if (len < 0.002) return null;
  const n = ctx.createBufferSource(),
    i = sndG(ctx),
    vol = sndG(ctx),
    fade = sndG(ctx),
    pan = ctx.createStereoPanner(),
    strip = desk.strip(sndHome(it));
  n.buffer = g.buf;
  n.playbackRate.value = g.rate * rate;
  n.connect(i);
  vol.connect(fade);
  fade.connect(pan);
  pan.connect(strip.in);
  const draw = (param, path, map = (v) => v) => {
    const c = Math.round(clamp(len * 80, 2, 6000)),
      a = new Float32Array(c);
    for (let k = 0; k < c; k++)
      a[k] = map(val(it, path, Math.min(it.dur, l0 + (k / (c - 1)) * len)));
    param.setValueCurveAtTime(a, when, len / rate);
  };
  const curve = (e) => {
      const f = (k, q, map) => {
        const path = `fx.${e.id}.${k}`;
        if (it.keys?.[path]?.length) draw(q, path, map);
      };
      f.has = (k) => !!it.keys?.[`fx.${e.id}.${k}`]?.length;
      return f;
    },
    chain = sndChain(ctx, i, vol, curve);
  chain.set(it.fx);
  const vk = it.keys?.vol?.length,
    pk = it.keys?.pan?.length;
  if (vk) draw(vol.gain, "vol", (v) => Math.max(0, v));
  else vol.gain.value = it.vol ?? 1;
  if (pk) draw(pan.pan, "pan", (v) => clamp(v, -1, 1));
  else pan.pan.value = it.pan ?? 0;
  const e = (l) => {
      const a = l < E.in ? (E.evenIn ? l / E.in : sndFadeShape(l / E.in, it.fadeShape)) : 1,
        z = it.dur + E.tail - l,
        b =
          z < E.out
            ? E.evenOut
              ? z / E.out
              : sndFadeShape(Math.max(0, z / E.out), it.fadeShape)
            : 1;
      return Math.max(0, a * b);
    },
    seg = (a, b) => {
      const A = Math.max(l0, a),
        B = Math.min(end, b);
      if (B - A < 0.0002) return;
      const c = Math.round(clamp((B - A) * 400, 3, 2000)),
        q = new Float32Array(c);
      for (let k = 0; k < c; k++) q[k] = e(A + (k / (c - 1)) * (B - A));
      fade.gain.setValueCurveAtTime(q, when + (A - l0) / rate, (B - A) / rate - 1e-6);
    },
    o0 = it.dur + E.tail - E.out;
  fade.gain.value = l0 < E.in ? 0 : e(l0);
  if (E.in > o0) seg(0, it.dur + E.tail);
  else {
    if (E.in) seg(0, E.in);
    if (E.out) seg(o0, it.dur + E.tail);
  }
  n.start(when, Math.max(0, g.at + l0 * g.rate));
  n.stop(when + len / rate + 0.002);
  const v = {
    it: it.id,
    n,
    when,
    ends: when + len / rate,
    chain,
    live: (q) => {
      if (!vk) vol.gain.setTargetAtTime(Math.max(0, q.vol ?? 1), ctx.currentTime, 0.012);
      if (!pk) pan.pan.setTargetAtTime(clamp(q.pan ?? 0, -1, 1), ctx.currentTime, 0.012);
      chain.set(q.fx);
    },
    stop: (t = ctx.currentTime, soft = 0.012) => {
      try {
        pan.disconnect();
        const k = sndG(ctx);
        pan.connect(k);
        k.connect(strip.in);
        k.gain.setValueAtTime(1, t);
        k.gain.linearRampToValueAtTime(0, t + soft);
        n.stop(t + soft + 0.01);
        setTimeout(() => {
          chain.end();
          k.disconnect();
        }, 400);
      } catch {}
    },
  };
  n.onended = () => {
    v.over = true;
    if (!v.cut) setTimeout(() => chain.end(), 50);
  };
  return v;
}
/** What an item's sound depends on; level, ear and plain effect settings can change without starting it again. */
const sndSig = (it) => {
  const E = sndEnds(it),
    m = src(it.src),
    K = it.keys || {};
  return JSON.stringify([
    it.src,
    m.ready ? 1 : 0,
    it.tr,
    it.at,
    it.dur,
    it.in,
    it.speed,
    it.back,
    it.pitch,
    it.fadeShape,
    E,
    K.vol,
    K.pan,
    K.speed,
    Object.entries(K).filter(([k]) => k.startsWith("fx.")),
    (it.fx || []).filter((e) => SFX[e.type]?.pre).map((e) => [e.on, e.p]),
    sndPreOf(it),
  ]);
};
const sndPreOf = (it) =>
  [...(track(sndHome(it))?.fx || []), ...(S.master.fx || [])]
    .filter((e) => SFX[e.type]?.pre && e.on !== false)
    .map((e) => [e.type, e.p]);
/** The sound desk: plays the timeline, keeps its clock, and mixes the same way for the finished file. */
const Mix = {
  on: null,
  desk: null,
  /** The live desk, built on the first press of play. */
  open() {
    const ctx = audio();
    if (!Mix.desk) {
      Mix.desk = sndDesk(ctx, true);
      if (!sndHas.has(ctx))
        sndWork(ctx).then(() => {
          if (!sndHas.has(ctx)) return;
          Mix.desk.end();
          Mix.desk = sndDesk(ctx, true);
          if (Mix.on) Mix.start(Mix.time() ?? S.t);
        });
    }
    return Mix.desk;
  },
  start(t) {
    const ctx = audio();
    Mix.cut();
    ctx.resume?.();
    const d = Mix.open(),
      rate = clamp(S.rate || 1, 0.25, 4);
    d.sync();
    d.master.gate.gain.cancelScheduledValues(0);
    d.master.gate.gain.setTargetAtTime(
      rate > 2 ? 0.25 : rate > 1 ? 0.5 : 1,
      ctx.currentTime,
      0.005,
    );
    Mix.on = {
      t,
      when: ctx.currentTime + 0.045,
      rate,
      voices: new Map(),
      asked: performance.now(),
      held: ctx.state !== "running",
    };
    Mix.pump();
  },
  cut() {
    if (!Mix.on) return;
    for (const v of Mix.on.voices.values())
      if (v && !v.over) {
        v.cut = true;
        v.stop();
      }
    Mix.on = null;
  },
  stop() {
    Mix.cut();
  },
  /** Where the timeline is, by the audio clock: what is heard now. */
  time() {
    const o = Mix.on;
    if (!o) return null;
    const c = audio();
    if (c.state !== "running") return performance.now() - o.asked < 350 ? o.t : null;
    if (o.held) {
      o.held = false;
      if (performance.now() - o.asked > 350) {
        Mix.start(S.t);
        return S.t;
      }
      o.when = c.currentTime + 0.045;
      const t = o.t;
      Mix.start(t);
      return t;
    }
    return Math.max(
      o.t,
      o.t +
        (c.currentTime - Math.min(0.25, c.outputLatency || c.baseLatency || 0) - o.when) * o.rate,
    );
  },
  /** Sets ready whatever plays within the next seconds, and changes what was edited meanwhile. */
  pump() {
    const o = Mix.on;
    if (!o) return;
    const c = audio(),
      now = o.t + (c.currentTime - o.when) * o.rate,
      seen1 = new Set();
    for (const it of S.items) {
      if (it.src && it.at < now + 12 && it.at + it.dur > now && !it.off) soundOf(src(it.src));
      if (!sndHas1(it) || it.at > now + 6) continue;
      if (!track(it.tr)) continue;
      seen1.add(it.id);
      const had = o.voices.get(it.id),
        sig = sndSig(it);
      if (had && had.sig === sig) {
        if (!had.over) had.live?.(it);
        continue;
      }
      if (had && !had.over && had.stop && sndHard(it) && had.next !== sig) {
        had.next = sig;
        had.since = performance.now();
        continue;
      }
      if (had?.next === sig && performance.now() - had.since < 140) continue;
      if (had && !had.over) {
        had.cut = true;
      }
      const at0 = Math.max(o.t, now + (o.voices.size ? 0.03 * o.rate : 0));
      let l0 = Math.max(0, at0 - it.at),
        when = Math.max(c.currentTime + 0.005, o.when + (it.at + l0 - o.t) / o.rate);
      if (it.at + it.dur + 1 < at0) {
        o.voices.set(it.id, { sig, over: true });
        continue;
      }
      let v = null;
      try {
        v = sndVoice1(o.desk ?? Mix.desk, it, l0, when, o.rate);
      } catch (e) {
        console.error("sound", it.id, e);
      }
      if (v && v.when < c.currentTime) {
        const late = c.currentTime + 0.02 - v.when;
        v.stop(c.currentTime, 0.001);
        v = sndVoice1(Mix.desk, it, l0 + late * o.rate, when + late, o.rate);
        when += late;
      }
      if (had && !had.over) had.stop?.(Math.max(c.currentTime, when), 0.012);
      o.voices.set(it.id, v ? Object.assign(v, { sig }) : { sig, over: true });
    }
    for (const [id, v] of o.voices)
      if (!seen1.has(id)) {
        if (!v.over && v.stop) {
          v.cut = true;
          v.stop();
        }
        o.voices.delete(id);
      }
  },
  /** After an edit while playing: only what changed starts again. */
  refresh() {
    if (!Mix.desk) return;
    Mix.desk.sync();
    Mix.pump();
  },
  /** The mix as a file would have it. only: tracks to keep, for parts apart. */
  async render(from = 0, to = length(), rate = 48000, more = {}) {
    soundKeep = true;
    try {
      for (const it of S.items)
        if (
          it.src &&
          !it.off &&
          it.at < to &&
          it.at + it.dur > from &&
          (it.kind === "sound" || src(it.src)?.kind === "video")
        )
          await soundOf(src(it.src));
      return await Mix.mixed(from, to, rate, more);
    } finally {
      soundKeep = false;
    }
  },
  async mixed(from, to, rate, more) {
    const N = Math.max(1, Math.round((to - from) * rate)),
      ctx = new OfflineAudioContext(2, N, rate);
    await sndWork(ctx);
    const d = sndDesk(ctx, false);
    d.only = more.only && [more.only].flat();
    let n = 0;
    for (const it of S.items) {
      if (!sndHas1(it) || !track(it.tr) || it.at >= to || it.at + it.dur + 1 <= from) continue;
      const l0 = Math.max(0, from - it.at);
      sndVoice1(d, it, l0, Math.max(0, it.at - from), 1, to - it.at);
      if (++n % 4 === 0) await sndRest();
      more.progress?.(n);
    }
    d.sync();
    const b = await ctx.startRendering();
    d.end();
    if (S.master.limit !== false && !more.raw) sndCeil(sndChans(b), S.master.ceil ?? -1, rate);
    return b;
  },
  /** {peak, rms} right now of a track, or of "master". Both run from 0 to 1. */
  level(id) {
    const d = Mix.desk,
      s =
        d &&
        (id === "master" ? d.master : d.strips.get(id === mainTrack().id ? sndLinked()?.id : id));
    if (!s?.taps) return { peak: 0, rms: 0, l: 0, r: 0 };
    const x = (sndScratch ??= new Float32Array(2048));
    let pk = [0, 0],
      e = 0;
    s.taps.forEach((a, c) => {
      a.getFloatTimeDomainData(x);
      for (let i = 512; i < 2048; i++) {
        const v = Math.abs(x[i]);
        if (v > pk[c]) pk[c] = v;
        e += v * v;
      }
    });
    return { peak: Math.max(...pk), rms: Math.sqrt(e / 3072), l: pk[0], r: pk[1] };
  },
  loudness(b) {
    const c = sndChans(b).slice(0, 2),
      L = sndLoud(c, b.sampleRate);
    return {
      integrated: L.integrated,
      range: L.range,
      truePeak: sndDb(sndTP(c)),
      momentary: L.momentary,
      short: L.short,
    };
  },
  get master() {
    return S.master;
  },
};
let sndScratch = null;
const sndHard = (it) =>
  it.back ||
  it.keys?.speed?.length ||
  ((it.speed ?? 1) !== 1 && it.pitch !== "follow") ||
  (it.fx || []).some((e) => SFX[e.type]?.pre) ||
  sndPreOf(it).length;
/* Loudness of this moment, from a weighted tap on the master. */
const sndNowLoud = { m: -120, s: -120, h: [] };
function sndListen() {
  const d = Mix.desk?.master;
  if (!d?.kTaps) return;
  const fs = audio().sampleRate,
    n = Math.min(32768, Math.round(fs * 0.4)),
    x = (sndListen.x ??= new Float32Array(32768));
  let p = 0,
    last = 0;
  for (const a of d.kTaps) {
    a.getFloatTimeDomainData(x);
    let s = 0;
    for (let i = 32768 - n; i < 32768; i++) s += x[i] * x[i];
    p += s / n;
    const k = Math.round(fs * 0.1);
    s = 0;
    for (let i = 32768 - k; i < 32768; i++) s += x[i] * x[i];
    last += s / k;
  }
  const H = sndNowLoud.h;
  H.push(last);
  if (H.length > 30) H.shift();
  sndNowLoud.m = sndLu(p);
  sndNowLoud.s = sndLu(H.reduce((a, b) => a + b, 0) / H.length);
}
let sndPumped = 0,
  sndHeard = 0;
ticks.push((now) => {
  if (Mix.on && now - sndPumped > 120) {
    sndPumped = now;
    Mix.desk.sync();
    Mix.pump();
  }
  if (Mix.desk && now - sndHeard > 98) {
    sndHeard = now;
    if (S.work === "sound" || UI.sheet === "mixer") sndListen();
  }
});

/* ══ 10. Commands ══ */
param("fadeIn", {
  name: "Fade in",
  group: "Sound",
  min: 0,
  max: 30,
  soft: [0, 4],
  base: 0,
  unit: secs,
  step: 0.05,
  still: true,
});
param("fadeOut", {
  name: "Fade out",
  group: "Sound",
  min: 0,
  max: 30,
  soft: [0, 6],
  base: 0,
  unit: secs,
  step: 0.05,
  still: true,
});
const sndSounding = (q) => {
  const i = theId(q);
  if (i.kind !== "sound" && !(i.kind === "clip" && src(i.src)?.wave))
    throw new Error(T("There is no sound in that"));
  if (!src(i.src)?.buf) {
    soundOf(src(i.src));
    throw new Error(T("Its sound is being read. Try again in a moment"));
  }
  return i;
};
const sndFxBase = (type, p = {}) => {
  const d = SFX[type];
  if (!d) throw new Error(T("No sound effect called {1}", type));
  return {
    id: uid++,
    type,
    on: true,
    p: { ...Object.fromEntries(Object.entries(d.params).map(([k, q]) => [k, q.base])), ...p },
  };
};
cmd(
  "sound.add",
  "Put a made sound or a music bed on the timeline",
  {
    id: "s sound id from the list of sounds",
    at: "n? seconds on the timeline; the playhead when left out",
    tr: "s? track",
  },
  ({ id, at, tr }) => {
    const m = sndInLibrary(id),
      a = Math.max(0, at ?? S.t),
      i = call("item.add", { src: m.id, at: a, ...(track(tr)?.kind === "audio" ? { tr } : {}) });
    i.name = m.name;
    if (m.music) {
      const L = length();
      if (i.at < L && i.at + i.dur > L) {
        i.dur = Math.max(1, L - i.at);
        i.fadeOut = Math.min(1.2, i.dur / 4);
      }
    }
    return i;
  },
);
cmd(
  "sound.hear",
  "Play a sound without adding it; once more stops it",
  { id: "s sound id from the list of sounds" },
  ({ id }) => {
    if (!SOUNDS[id]) throw new Error(T("No sound called {1}", id));
    sndPlayCard(id);
  },
  { quiet: true },
);
/* Hearing one sound by itself. */
const sndEar = { id: null, n: null, t0: 0, dur: 0, wait: null };
function sndHush() {
  if (sndEar.n) {
    const { n, g } = sndEar,
      t = audio().currentTime;
    g.gain.setTargetAtTime(0, t, 0.01);
    try {
      n.stop(t + 0.06);
    } catch {}
  }
  Object.assign(sndEar, { id: null, n: null, wait: null });
  staleThumbs("sounds");
}
async function sndPlayCard(id) {
  const was = sndEar.id === id || sndEar.wait === id;
  sndHush();
  staleThumbs("sounds");
  if (was) return changed();
  const c = audio();
  c.resume?.();
  if (S.playing) toggle(false);
  sndEar.wait = id;
  changed();
  let b;
  try {
    b = SOUNDS[id].music ? await sndSoon(id) : await sndSoon(id);
  } catch (e) {
    sndEar.wait = null;
    console.error(id, e);
    return note(T("That sound couldn't be made here"));
  }
  if (sndEar.wait !== id) return;
  const n = c.createBufferSource(),
    g = sndG(c, 1);
  n.buffer = b;
  n.connect(g);
  g.connect(c.destination);
  n.start();
  Object.assign(sndEar, { id, n, g, t0: c.currentTime, dur: b.duration, wait: null });
  n.onended = () => {
    if (sndEar.n === n) {
      Object.assign(sndEar, { id: null, n: null });
      staleThumbs("sounds");
      changed();
    }
  };
  changed();
}
onChange(() => {
  if (S.playing && sndEar.n) sndHush();
});
/** When somebody speaks or a clip sounds: [from, to] in seconds on the timeline. */
function sndTalk(gap = 0.45) {
  const L = length(),
    N = Math.ceil(L * 25) + 1,
    e = new Float32Array(N);
  for (const i of S.items) {
    const m = i.src && src(i.src);
    if (
      !m?.wave ||
      i.off ||
      i.freeze ||
      m.music ||
      m.bin === "Places" ||
      (i.kind === "sound" && !m.voice && (m.sound || i.dur < 1.2))
    )
      continue;
    const t = track(sndHome(i));
    if (!t || !sndOpen(t)) continue;
    const top = m.wave.reduce((a, b) => Math.max(a, b), 0),
      floor = Math.max(0.02, top * 0.14);
    for (let k = Math.floor(i.at * 25); k < Math.min(N, (i.at + i.dur) * 25); k++) {
      const l = k / 25 - i.at;
      if (l < 0) continue;
      const s = fileTime(i, l),
        w = m.wave[Math.floor(s * 50)] || 0;
      if (w > floor && val(i, "vol", l) * (t.vol ?? 1) > 0.05) e[k] = 1;
    }
  }
  const out = [];
  for (let k = 0; k < N; k++)
    if (e[k]) {
      const t = k / 25,
        l = out.at(-1);
      if (l && t - l[1] < gap) l[1] = t + 0.04;
      else out.push([t, t + 0.04]);
    }
  return out.filter(([a, b]) => b - a > 0.12);
}
cmd(
  "sound.duck",
  "Turn the music down while somebody speaks or a clip sounds",
  {
    by: "n? dB down, 10 when left out; 0 takes it off",
    attack: "n? seconds to go down",
    release: "n? seconds to come back",
    id: "s? one music item; all music when left out",
  },
  (q) => {
    const by = Math.abs(q?.by ?? 10),
      at = clamp(q?.attack ?? 0.18, 0.02, 2),
      rel = clamp(q?.release ?? 0.5, 0.05, 4),
      M = q?.id
        ? [theId(q)]
        : S.items.filter((i) => i.kind === "sound" && src(i.src)?.music && !i.off);
    if (!M.length) throw new Error(T("There is no music on the timeline yet"));
    if (!by) {
      for (const i of M)
        if (i.ducked) {
          i.vol = i.ducked;
          delete i.ducked;
          delete i.keys.vol;
        }
      return M[0];
    }
    const talk = sndTalk(Math.max(0.4, at + rel * 0.6));
    if (!talk.length) throw new Error(T("Nothing speaks over the music"));
    for (const i of M) {
      const base = i.ducked ?? (i.keys.vol?.length ? i.keys.vol[0].v : (i.vol ?? 1)),
        low = base * sndGain(-by),
        ks = [];
      const put = (t, v, h = 0.3) => {
        const x = clamp(t - i.at, 0, i.dur),
          l = ks.at(-1);
        if (l && x - l.t < 0.02) {
          l.v = Math.min(l.v, v);
          return;
        }
        ks.push(key(x, v, h));
      };
      for (const [a, b] of talk) {
        if (b < i.at || a > i.at + i.dur) continue;
        if (a - at > i.at) put(a - at, base, at * 0.5);
        put(a, low, at * 0.5);
        put(b, low, rel * 0.4);
        if (b + rel < i.at + i.dur) put(b + rel, base, rel * 0.4);
      }
      if (ks.length) {
        i.ducked = base;
        i.keys.vol = ks;
      }
    }
    return M[0];
  },
  { menu: "Clip", label: "Music down under voices" },
);
cmd(
  "sound.fades",
  "Fade a sound in and out",
  {
    id: "s? item",
    in: "n? seconds",
    out: "n? seconds",
    shape: "s? round, straight, slow or quick",
  },
  (q) => {
    const i = sndSounding(q || {}),
      none = q?.in == null && q?.out == null && !q?.shape,
      on1 = i.fadeIn || i.fadeOut,
      d = i.dur > 8 ? [0.5, 1.5] : [Math.min(0.2, i.dur / 4), Math.min(0.5, i.dur / 3)];
    if (none) {
      i.fadeIn = on1 ? 0 : d[0];
      i.fadeOut = on1 ? 0 : d[1];
    } else {
      if (q.in != null) i.fadeIn = clamp(q.in, 0, i.dur);
      if (q.out != null) i.fadeOut = clamp(q.out, 0, i.dur);
      if (q.shape) i.fadeShape = q.shape;
    }
    return i;
  },
  { menu: "Clip", label: "Sound fades on or off" },
);
/** How loud the part of a file an item plays is, before its own level. */
function sndItemLufs(i) {
  const g = sndPrep({
    ...i,
    pitch: "follow",
    back: false,
    speed: 1,
    keys: {},
    fx: [],
    tr: null,
    dur: Math.max(0.05, used(i)),
  });
  if (!g) return -120;
  const fs = g.buf.sampleRate,
    a = Math.round(g.at * fs),
    c = sndChans(g.buf)
      .slice(0, 2)
      .map((x) => x.subarray(a, a + Math.round(Math.max(0.05, used(i)) * fs))),
    L = sndLoud(c.length > 1 ? c : [c[0], c[0]], fs);
  return L.integrated > -70 ? L.integrated : L.momentary;
}
cmd(
  "sound.level",
  "Set how loud a sound is, by loudness",
  {
    id: "s? item",
    lufs: "n? loudness in LUFS: about -16 for a voice, -26 for music under a voice",
  },
  (q) => {
    const i = sndSounding(q || {}),
      want = q?.lufs ?? (src(i.src).music ? -24 : -16),
      is = sndItemLufs(i);
    if (is < -69) throw new Error(T("There is nothing to hear in that part"));
    const need = sndGain(want - is),
      v = Math.min(2, need);
    if (i.keys.vol?.length) {
      const m = Math.max(...i.keys.vol.map((k) => k.v), 1e-3);
      for (const k of i.keys.vol) {
        const f = v / m;
        k.v *= f;
        k.oy *= f;
        k.iy *= f;
      }
    }
    i.vol = v;
    i.fx = i.fx.filter((e) => !e.lift);
    if (need > 2.02)
      i.fx.push({
        ...sndFxBase("limit", { push: Math.min(24, sndDb(need / 2)), thr: -1.5 }),
        lift: true,
      });
    return i;
  },
  { menu: "Clip", label: "Even out how loud it is" },
);
cmd(
  "sound.silence",
  "Cut the silences out of a recording",
  {
    id: "s? item",
    under: "n? dB, -40 when left out",
    min: "n? shortest silence to cut, in seconds",
  },
  (q) => {
    const i = sndSounding(q || {});
    if (i.keys.speed?.length || i.back) throw new Error(T("Take the speed curve off first"));
    const b = src(i.src).buf,
      fs = b.sampleRate,
      sp = i.speed ?? 1,
      X = sndChans(b).slice(0, 2),
      w = Math.round(fs * 0.02),
      n = Math.floor((used(i) * fs) / w),
      from = Math.round(i.in * fs),
      thr = Math.pow(sndGain(q?.under ?? -40), 2),
      min = q?.min ?? 0.4,
      quiet = [],
      a0 = i.at;
    let s = null;
    for (let k = 0; k <= n; k++) {
      let e = 1;
      if (k < n) {
        e = 0;
        for (const x of X)
          for (let j = from + k * w; j < from + (k + 1) * w; j += 2) e += x[j] * x[j];
        e /= (X.length * w) / 2;
      }
      if (e < thr && k < n) s ??= k;
      else if (s != null) {
        const A = (s * 0.02) / sp + (s ? 0.08 : 0),
          B = (k * 0.02) / sp - (k < n ? 0.05 : 0);
        if (B - A >= min) quiet.push([a0 + A, a0 + B]);
        s = null;
      }
    }
    if (!quiet.length) throw new Error(T("No silence that long in it"));
    let cur = i,
      gone = 0;
    const main = i.tr === mainTrack().id,
      L0 = i.at + i.dur;
    for (const [A, B] of quiet) {
      const a = A - gone,
        b2 = B - gone;
      let mid = cur;
      if (a - cur.at > 0.07) {
        const r = call("item.split", { id: cur.id, at: a });
        if (r === cur) continue;
        mid = r;
      }
      let rest = null;
      if (mid.at + mid.dur - b2 > 0.07) {
        const r = call("item.split", { id: mid.id, at: b2 });
        if (r !== mid) rest = r;
      }
      const len = mid.dur;
      S.items = S.items.filter((x) => x !== mid);
      if (main && S.magnet) pack();
      else if (rest) rest.at -= len;
      gone += len;
      if (!rest) break;
      cur = rest;
    }
    const first = S.items.find((x) => x.id === i.id) || cur;
    S.sel = [first.id];
    note(T("{1} s of silence cut out of {2} s", num(gone, 1), num(L0 - a0, 1)));
    return first;
  },
  { menu: "Clip", label: "Cut out the silences" },
);
/** Which sound goes with a transition, by its kind. */
const SND_JOIN = {
  whip: "whoosh-quick",
  push: "whoosh-soft",
  slide: "swipe",
  uncover: "swipe-away",
  split: "whoosh-double",
  zoomIn: "whoosh-deep",
  zoomOut: "whoosh-back",
  zoomThrough: "whoosh-past",
  spin: "whoosh-spin",
  spinZoom: "whoosh-spin",
  roll: "whoosh-long",
  bounceIn: "pop-plop",
  elastic: "pop-wrap",
  swing: "whoosh-blade",
  drop: "hit-thud",
  filmRoll: "film-roll",
  pop: "pop",
  shakeCut: "hit-punch",
  steps: "click-tick",
  flash: "click-shutter",
  burn: "hit-sparks",
  filmBurn: "time-slow",
  strobeCut: "glitch-stutter",
  lamp: "click-switch-off",
  page: "paper-page",
  fold: "cloth-flap",
  wipeTorn: "paper-tear",
  crumple: "paper-crumple",
  wipeBrush: "pencil",
  doors: "zip-open",
  deck: "card-deal",
  shatter: "hit-glass",
  liquid: "pop-bubbles",
  rippleJ: "pop-bubble",
  gTape: "rewind",
  gStatic: "static",
  gTube: "tv-off",
  gStreaks: "laser",
  gMosh: "glitch-data",
  warpZoom: "whoosh-scifi",
  rush: "whoosh-jet",
  leakPass: "whoosh-air",
  matchZoom: "whoosh-past",
  smear: "whoosh-whip",
  dipBlack: "suck-boom",
  dipWhite: "rise-reverse",
  wipeClock: "click-clock",
};
const SND_JOINCAT = {
  Basic: "whoosh-air",
  Move: "whoosh-soft",
  Wipe: "cloth-swish",
  Light: "whoosh-magic",
  Glitch: "glitch",
  "3D": "whoosh-flag",
  "Shape and mask": "whoosh-metal",
  Seamless: "whoosh-past",
};
const sndForJoin = (j) => {
  const a = SND_JOIN[j.type],
    b = SND_JOINCAT[JOINS[j.type]?.cat];
  return SOUNDS[a] ? a : SOUNDS[b] ? b : "whoosh-soft";
};
cmd(
  "sound.toPicture",
  "Put a whoosh or a hit on every transition, chosen by its kind",
  { cuts: "b? a soft tap on the plain cuts too", vol: "n? level, 0.55 when left out" },
  (q) => {
    const main = on(mainTrack().id),
      v = q?.vol ?? 0.55,
      J = main.filter((a, k) => k && (a.join || q?.cuts));
    if (!J.length) throw new Error(T("There are no transitions on the main track yet"));
    S.items = S.items.filter((i) => i.auto !== "picture");
    let first = null;
    J.forEach((a, k) => {
      const id = a.join ? sndForJoin(a.join) : ["click-soft", "click-tick", "paper-flick"][k % 3];
      const s = SOUNDS[id] ? id : "click-tick",
        m = sndInLibrary(s),
        hit = sndWaves.get(s)?.hit ?? 0,
        t = a.at + (a.join ? a.join.dur * 0.45 : 0),
        at = Math.max(0, t - Math.min(hit, 0.9)),
        i = call("item.add", {
          src: m.id,
          at,
          in: Math.max(0, hit - (t - at)),
          dur: Math.min(m.dur, 2.2) - Math.max(0, hit - (t - at)),
        });
      Object.assign(i, { vol: a.join ? v : v * 0.6, auto: "picture", name: m.name });
      first ??= i;
    });
    return first;
  },
  { menu: "Clip", label: "Sounds on every transition" },
);
cmd(
  "beat.make",
  "Make a music bed in a style, as long as the video, changing where the shots change",
  {
    style: "s " + SND_BANDS.map((b) => b.id).join(", "),
    dur: "n? seconds; the video's length when left out",
    at: "n? where it starts",
    follow: "b? change at the cuts; yes when left out",
    replace: "b? take the place of the music that is there",
  },
  ({ style, dur, at = 0, follow = true, replace }) => {
    const b = sndBand1(String(style || "").replace(/^music-/, ""));
    if (!b) throw new Error(T("No music style called {1}", style));
    const want = clamp(dur ?? Math.max(4, length() - at), 4, 180),
      bar = sndBedLen(b) / b.bars,
      bars = Math.max(2, Math.round(want / bar)),
      bpm = clamp((b.bpm * bars * bar) / want, b.bpm * 0.9, b.bpm * 1.12),
      one = (bar * b.bpm) / bpm,
      len = bars * one,
      play = bars - 1;
    const cuts = follow
        ? on(mainTrack().id)
            .slice(1)
            .map((a) => (a.at - at) / one)
            .filter((x) => x > 0.6 && x < play)
        : [],
      near = (x) =>
        cuts.length
          ? Math.round(cuts.reduce((p, c) => (Math.abs(c - x) < Math.abs(p - x) ? c : p)))
          : Math.round(x),
      one1 = clamp(near(play * 0.2), 1, Math.max(1, play - 1)),
      brk = play >= 7 ? clamp(near(play * 0.6), one1 + 1, play - 2) : play,
      full = play >= 7 ? clamp(near(play * 0.75), brk + 1, play - 1) : play,
      parts = Array.from({ length: bars }, (_, k) =>
        k < one1 ? 0 : k < brk ? 1 : k < full ? 2 : 3,
      );
    const o = { bars, bpm, stop: true, parts },
      m = sndFile(
        `${b.name}, ${Math.round(len)} s`,
        len,
        {
          music: true,
          bin: "Music",
          tags: ["music", "made for this video"],
          bpm: Math.round(bpm * 10) / 10,
          owned: "Made in ScaleX. Yours to use anywhere, ads too.",
          style: b.id,
        },
        () => sndBeside(b.id, o),
        () => sndDone(sndBand(b, o)),
      );
    if (replace) S.items = S.items.filter((i) => !(i.kind === "sound" && src(i.src)?.music));
    return Object.assign(call("item.add", { src: m.id, at, dur: Math.min(len, m.dur) }), {
      name: b.name,
    });
  },
);
cmd(
  "sound.loop",
  "Repeat a sound without a gap until the end of the video",
  { id: "s? item", to: "n? second on the timeline where it ends" },
  (q) => {
    const i = sndSounding(q || {}),
      to = q?.to ?? length();
    if (i.kind !== "sound") throw new Error(T("Only sounds can be repeated"));
    const d = src(i.src).buf.duration;
    let at = i.at + i.dur,
      last = i;
    if (to <= at + 0.05) throw new Error(T("It already reaches that far"));
    if (i.in + i.dur < d - 0.03) {
      i.dur = Math.min(d - i.in, to - i.at);
      at = i.at + i.dur;
    }
    const out = i.fadeOut;
    i.fadeOut = 0;
    for (let n = 0; at < to - 0.03 && n < 200; n++) {
      const c = copyOf(i);
      Object.assign(c, {
        id: nid("s"),
        at,
        in: 0,
        dur: Math.min(d, to - at),
        fadeIn: 0,
        keys: {},
        vol: i.keys.vol?.length ? i.keys.vol.at(-1).v : i.vol,
      });
      c.tr = freeTrack("audio", at, c.dur, i.tr);
      S.items.push(c);
      last = c;
      at += c.dur;
    }
    last.fadeOut = out || Math.min(1.2, last.dur / 3);
    return i;
  },
  { menu: "Clip", label: "Repeat to the end" },
);
cmd(
  "sound.fit",
  "Make the music end with the video, with a fade",
  { id: "s? item; the music when left out", out: "n? seconds of fade" },
  (q) => {
    const i = q?.id
      ? sndSounding(q)
      : S.items
          .filter((x) => x.kind === "sound" && src(x.src)?.music)
          .sort((a, b) => b.at - a.at)[0];
    if (!i) throw new Error(T("There is no music on the timeline yet"));
    const L = length();
    if (i.at + i.dur < L - 0.05) {
      if (i.in + i.dur < src(i.src).dur - 0.05) i.dur = Math.min(src(i.src).dur - i.in, L - i.at);
      if (i.at + i.dur < L - 0.05) return call("sound.loop", { id: i.id, to: L });
    } else i.dur = Math.max(0.5, L - i.at);
    i.fadeOut = q?.out ?? Math.min(1.5, i.dur / 3);
    return i;
  },
  { menu: "Clip", label: "End the music with the video" },
);
cmd(
  "sound.clean",
  "Clean a voice: noise, rumble, sharp S and level; once more takes it off",
  { id: "s? item", amount: "n? 0 to 1" },
  (q) => {
    const i = sndSounding(q || {}),
      was = i.fx.some((e) => e.clean);
    i.fx = i.fx.filter((e) => !e.clean);
    if (was && q?.amount == null) return i;
    const a = clamp(q?.amount ?? 0.7, 0, 1);
    i.fx.unshift(
      ...[
        ["denoise", { amount: a, floor: -16 - a * 10 }],
        ["lowcut", { f: 80 }],
        ["clear", { amount: 0.35 + a * 0.5 }],
      ].map(([t, p]) => ({ ...sndFxBase(t, p), clean: true })),
    );
    return i;
  },
  { menu: "Clip", label: "Clean the voice" },
);
cmd(
  "sound.reset",
  "Take level, ear, fades, graphs and sound effects off an item",
  { id: "s? item" },
  (q) => {
    const i = sndSounding(q || {});
    Object.assign(i, { vol: 1, pan: 0, fadeIn: 0, fadeOut: 0 });
    delete i.ducked;
    delete i.fadeShape;
    for (const k of [
      "vol",
      "pan",
      ...Object.keys(i.keys).filter((k) =>
        i.fx.some((e) => SFX[e.type] && k.startsWith(`fx.${e.id}.`)),
      ),
    ])
      delete i.keys[k];
    i.fx = i.fx.filter((e) => !SFX[e.type]);
    return i;
  },
);
const sndDeskOwner = (w) => {
    const o = !w || w === "master" ? S.master : track(w === mainTrack().id ? sndLinked()?.id : w);
    if (!o) throw new Error(T("No track called {1}", w));
    return o;
  },
  sndDeskFx = (o, n) => {
    const e = o.fx?.find((q) => q.id === Number(n));
    if (!e) throw new Error(T("That effect isn't there"));
    return e;
  };
cmd(
  "desk.add",
  "Put a sound effect on a whole track or on the whole video",
  { on: "s track id or master", type: "s sound effect id", p: "o? its settings" },
  ({ on: w, type, p }) => {
    const o = sndDeskOwner(w);
    (o.fx ??= []).push(sndFxBase(type, p));
  },
);
cmd(
  "desk.set",
  "Change, switch or move a sound effect of a track or of the whole video",
  {
    on: "s track id or master",
    fx: "n its number",
    p: "o? settings",
    is: "b? on or off",
    to: "n? place in the row",
  },
  ({ on: w, fx: n, p, is, to }) => {
    const o = sndDeskOwner(w),
      e = sndDeskFx(o, n);
    if (p) Object.assign(e.p, p);
    if (is != null) e.on = is;
    if (to != null) {
      o.fx.splice(o.fx.indexOf(e), 1);
      o.fx.splice(to, 0, e);
    }
  },
);
cmd(
  "desk.remove",
  "Take a sound effect off a track or off the whole video",
  { on: "s track id or master", fx: "n its number" },
  ({ on: w, fx: n }) => {
    const o = sndDeskOwner(w);
    o.fx.splice(o.fx.indexOf(sndDeskFx(o, n)), 1);
  },
);
cmd(
  "master.set",
  "Set the level of the whole video, its lift and its ceiling",
  {
    set: "o {vol: 0 to 2} {lift: dB before the ceiling} {limit: true or false} {ceil: dB, -1 as a rule}",
  },
  ({ set }) => {
    for (const k of ["vol", "lift", "limit", "ceil"])
      if (set[k] != null)
        S.master[k] =
          k === "limit"
            ? !!set[k]
            : clamp(+set[k], ...{ vol: [0, 2], lift: [-24, 24], ceil: [-12, 0] }[k]);
  },
);
const sndWhole = { at: null, got: null, busy: false };
const sndMixKey = () =>
  JSON.stringify([
    S.items.filter((i) => i.src),
    S.tracks.map((t) => [t.id, t.vol, t.pan, t.mute, t.solo, t.hide, t.fx]),
    S.master,
  ]);
/** Measures the whole video as a file would have it. */
async function sndMeasure() {
  if (sndWhole.busy) return sndWhole.got;
  if (!length()) throw new Error(T("There is nothing on the timeline yet"));
  sndWhole.busy = true;
  changed();
  try {
    const k = sndMixKey(),
      b = await Mix.render(0, length());
    sndWhole.got = Mix.loudness(b);
    sndWhole.at = k;
    return sndWhole.got;
  } finally {
    sndWhole.busy = false;
    changed();
  }
}
cmd(
  "master.measure",
  "Measure how loud the whole video is",
  {},
  () => sndMeasure().catch((e) => note(T(e.message))),
  { quiet: true },
);
cmd(
  "master.level",
  "Bring the whole video to a loudness: -14 for social, -16 for podcasts, -23 for TV",
  { lufs: "n? loudness in LUFS" },
  async (q) => {
    const want = clamp(q?.lufs ?? -14, -40, -6);
    if (!length()) throw new Error(T("There is nothing on the timeline yet"));
    if (sndWhole.busy) return;
    sndWhole.busy = true;
    changed();
    try {
      const was = S.master.lift ?? 0,
        b = await Mix.render(0, length(), 48000, { raw: true }),
        c = sndChans(b),
        L = sndLoud(c, 48000).integrated;
      if (L < -69) return void note(T("There is nothing to hear yet"));
      const ceil = S.master.ceil ?? -1,
        top = sndDb(sndTP(c));
      let g = want - L;
      if (S.master.limit !== false && top + g > ceil)
        for (let n = 0; n < 4; n++) {
          const t = c.map((x) => x.map((v) => v * sndGain(g)));
          sndCeil(t, ceil, 48000);
          const d = want - sndLoud(t, 48000).integrated;
          if (Math.abs(d) < 0.1) break;
          g += d * 1.1;
          if (g > want - L + 12) break;
        }
      hold(T("Set the loudness"));
      S.master.lift = clamp(was + g, -24, 24);
      keep();
      sndWhole.busy = false;
      await sndMeasure();
      note(T("The whole video is at {1} LUFS now", num(sndWhole.got.integrated, 1)));
    } finally {
      sndWhole.busy = false;
      changed();
    }
  },
  { quiet: true, menu: "Clip", label: "Loudness for social media" },
);
cmd(
  "sound.mixdown",
  "Make one sound file of the whole mix, in the library",
  { from: "n? seconds", to: "n? seconds" },
  async (q) => {
    if (!length()) return void note(T("There is nothing on the timeline yet"));
    const b = await Mix.render(q?.from ?? 0, q?.to ?? length());
    madeSound(T("Mix of this video"), b, { bin: "Sounds", music: false, ready: true });
    note(T("The mix is in the library"));
  },
  { quiet: true, menu: "Clip", label: "Make one file of the mix" },
);

/* ══ 11. The shelf of sounds ══ */
const sndLen = (t) => (t < 9.95 ? num(t, 1) + " s" : fmt(Math.round(t)));
const sndShelves = { fx: "sounds", music: "sounds-music", places: "sounds-places" },
  SND_TABS = [
    ["fx", "Effects"],
    ["music", "Music"],
    ["places", "Places"],
  ];
const sndTab = () => (UI.sndTab ??= "fx"),
  sndList = (t) =>
    (sndList[t] ??= Object.values(SOUNDS)
      .filter((s) => (s.music ? "music" : s.cat === "Places" ? "places" : "fx") === t)
      .map((s) => ({
        id: s.id,
        name: s.name,
        cat: s.music ? sndMood(s) : s.cat,
        sub: s.music ? T("{1} beats, {2}", Math.round(s.bpm), sndLen(s.dur)) : sndLen(s.dur),
        tags: s.tags,
      })));
const SND_MOODS = [
    ["Calm", /lofi|ambient|piano|chillwave|soul|acoustic/],
    ["Dance", /house|techno|garage|disco|amapiano|afro|reggaeton|dnb|minimal/],
    ["Street", /hiphop|trap|drill/],
    ["Story", /cinematic|epic|tense/],
    ["Business", /corporate|pop|funk|synthwave/],
    ["Light", /./],
  ],
  sndMood = (s) => SND_MOODS.find(([, r]) => r.test(s.band))[0];
/** Cards with a play button on the wave and an add button beside the star. */
function sndShelf(t) {
  const id = sndShelves[t],
    html = shelf(id, sndList(t), {
      act: "snd-play",
      wide: true,
      drag: (x) => ({ cmd: "sound.add", args: { id: x } }),
      find:
        t === "music"
          ? "Search the music"
          : t === "places"
            ? "Search places"
            : T("Search {1} sounds", sndList(t).length),
    });
  return html.replace(/<button class="ic star/g, (m, at) => {
    const x = html.slice(at).match(/data-star="[^:]+:([^"]+)"/)[1],
      n = SOUNDS[x]?.name || "";
    return `<button class="ic sadd" data-act="snd-add" data-id="${x}" aria-label="${T("Add {1}", esc(T(n)))}" title="${T("Add at the playhead")}">${I.plus}</button>${m}`;
  });
}
panel({
  id: "sounds",
  name: "Sounds",
  icon: I.sound,
  where: "left",
  order: 20,
  html() {
    const t = sndTab(),
      on2 = Rec.on && Rec.what === "voice";
    return `<div class="snd"><div class="shead"><div class="seg" role="tablist" aria-label="${T("Kinds of sound")}">${SND_TABS.map(([k, n]) => `<button role="tab" data-act="snd-tab" data-id="${k}" aria-selected="${t === k}" aria-pressed="${t === k}">${T(n)}</button>`).join("")}</div><button class="srec${on2 ? " on" : ""}" data-act="snd-rec" aria-pressed="${!!on2}">${on2 ? `<i></i><span data-snd-rec>0:00</span>` : I.mic + `<span>${T("Record")}</span>`}</button></div>${t === "music" ? `<div class="sfit"><span>${T("Made to fit this video")}</span><select id="snd-style" aria-label="${T("Style of the music")}">${SND_BANDS.map((b) => `<option value="${b.id}"${UI.sndStyle === b.id ? " selected" : ""}>${esc(T(b.name))}</option>`).join("")}</select><button data-act="snd-fit">${T("Make it")}</button></div>` : ""}<div data-scroll="snd-${t}">${sndShelf(t)}</div></div>`;
  },
  paint(root) {
    const r = root.querySelector("[data-snd-rec]");
    if (r && Rec.on) {
      const s = (performance.now() - Rec.since) / 1000;
      r.textContent = Math.floor(s / 60) + ":" + two(Math.floor(s % 60));
    }
  },
});
act("snd-tab", (el) => {
  UI.sndTab = el.dataset.id;
  changed();
});
act("snd-rec", () => record("voice"));
act("snd-play", (el) => run("sound.hear", { id: el.dataset.id }));
act("snd-add", (el) => {
  const i = run("sound.add", { id: el.dataset.id });
  if (i?.id) {
    pick(i.id);
    note(T("{1} is at {2}", nameOf(i), tc(i.at)));
  }
});
act("snd-fit", () => {
  const s = $("#snd-style").value,
    i = run("beat.make", { style: s, replace: true });
  if (i?.id) {
    pick(i.id);
    note(T("Making it. It is on the music track in a moment"));
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "snd-style") UI.sndStyle = e.target.value;
});
/** The wave of a card: an even row until the sound is made, then its true wave with what has been played. */
function sndCard(c, id) {
  const g = c.getContext("2d"),
    w = c.width,
    h = c.height,
    W = sndWaves.get(id),
    s = SOUNDS[id],
    dpr = h / Math.max(1, c.clientHeight),
    playing = sndEar.id === id,
    wait = sndEar.wait === id,
    k = playing ? clamp((audio().currentTime - sndEar.t0) / sndEar.dur, 0, 1) : 0,
    x0 = 32 * dpr,
    pw = w - x0 - 6 * dpr;
  g.clearRect(0, 0, w, h);
  const bar = 3 * dpr,
    n = Math.max(1, Math.floor(pw / bar)),
    col = s?.music ? "#c5a4ea" : s?.cat === "Places" ? "#8fcf9f" : "#7fc6d6";
  for (let i = 0; i < n; i++) {
    let v;
    if (W) {
      const a = Math.floor((i / n) * W.a.length),
        b = Math.max(a + 1, Math.floor(((i + 1) / n) * W.a.length));
      v = 0;
      for (let q = a; q < b; q++) v = Math.max(v, W.a[q]);
      v /= W.top;
    }
    const H = W ? Math.max(dpr, v * (h - 10 * dpr)) : 2 * dpr;
    g.fillStyle = W ? (playing && i / n < k ? "#f2f7f4" : col) : "#3a5145";
    g.globalAlpha = W && !(playing && i / n < k) ? 0.85 : 1;
    g.fillRect(x0 + i * bar, (h - H) / 2, 2 * dpr, H);
  }
  g.globalAlpha = 1;
  g.fillStyle = playing || wait ? "#39d98a" : "#cfe0d6";
  const X = 16 * dpr,
    Y = h / 2,
    r = 5.5 * dpr;
  if (wait) {
    g.lineWidth = 2 * dpr;
    g.strokeStyle = "#39d98a";
    g.beginPath();
    const a = performance.now() / 160;
    g.arc(X, Y, r, a, a + 4.4);
    g.stroke();
  } else if (playing) {
    g.fillRect(X - r * 0.8, Y - r, r * 0.6, r * 2);
    g.fillRect(X + r * 0.25, Y - r, r * 0.6, r * 2);
  } else {
    g.beginPath();
    g.moveTo(X - r * 0.7, Y - r);
    g.lineTo(X + r, Y);
    g.lineTo(X - r * 0.7, Y + r);
    g.fill();
  }
}
for (const k of Object.values(sndShelves)) THUMB[k] = sndCard;
/* Short sounds on screen are made one by one while nothing else is going on, so their cards show the true wave. */
let sndIdle = 0;
ticks.push((now) => {
  if (sndEar.id || sndEar.wait)
    for (const c of thumbs.keys())
      if (c.dataset.thumb.endsWith(":" + (sndEar.id || sndEar.wait))) paintThumb(c, null);
  if (now - sndIdle < 90 || S.playing || sndGoing.size || sndEar.n || sndEar.wait) return;
  sndIdle = now;
  if (UI.left !== "sounds" && UI.sheet !== "sounds") return;
  for (const [c, seen1] of thumbs) {
    if (!seen1 || !c.isConnected || !c.dataset.thumb.startsWith("sounds")) continue;
    const id = c.dataset.thumb.split(":")[1];
    if (sndWaves.has(id) || sndIdle.bad?.has(id) || (SOUNDS[id]?.music && !c.clientWidth)) continue;
    sndSoon(id).catch((e) => console.error(id, e));
    break;
  }
  const r = $("[data-snd-rec]");
  if (r) PANELS.sounds.paint(r.closest(".snd").parentElement);
});
ticks.push(() => {
  if (Rec.on && Rec.what === "voice") {
    const r = $("[data-snd-rec]");
    if (r) {
      const s = (performance.now() - Rec.since) / 1000,
        t = Math.floor(s / 60) + ":" + two(Math.floor(s % 60));
      if (r.textContent !== t) r.textContent = T(t);
    }
  }
});

/* ══ 12. The mixer ══ */
/* A fader's scale: even steps near 0 dB, wider below. 0 to 1 along the slot; 0 is silent, 1 is +6 dB. */
const SND_SCALE = [
  [-90, 0],
  [-60, 0.05],
  [-40, 0.16],
  [-30, 0.27],
  [-20, 0.43],
  [-10, 0.65],
  [-5, 0.775],
  [0, 0.885],
  [6, 1],
];
const sndPos = (db) => {
    const S1 = SND_SCALE;
    if (db <= -90) return 0;
    for (let i = 1; i < S1.length; i++)
      if (db <= S1[i][0])
        return lerp(S1[i - 1][1], S1[i][1], (db - S1[i - 1][0]) / (S1[i][0] - S1[i - 1][0]));
    return 1;
  },
  sndUnpos = (p) => {
    const S1 = SND_SCALE;
    if (p <= 0.004) return -Infinity;
    for (let i = 1; i < S1.length; i++)
      if (p <= S1[i][1])
        return lerp(S1[i - 1][0], S1[i][0], (p - S1[i - 1][1]) / (S1[i][1] - S1[i - 1][1]));
    return 6;
  };
const sndVolDb = (v) => (v < 0.0005 ? "-inf" : (v > 1.002 ? "+" : "") + num(sndDb(v), 1)),
  sndName = (o) => (o === "master" ? T("Whole video") : trackName(track(o))),
  sndPick = () =>
    UI.sndOn === "master" || (UI.sndOn && sndTracks().some((t) => t.id === UI.sndOn))
      ? UI.sndOn
      : "master";
function sndStrip(t) {
  const m = t === "master",
    id = m ? "master" : t.id,
    o = m ? S.master : t,
    v = o.vol ?? 1,
    on1 = sndPick() === id,
    n = (o.fx || []).filter((e) => SFX[e.type]),
    dim = !m && !sndOpen(t);
  return `<section class="strip${on1 ? " on" : ""}${dim ? " mutd" : ""}${m ? " mast" : ""}" data-strip="${id}"><button class="snm" data-act="snd-strip" data-id="${id}" aria-pressed="${on1}" title="${T("Show its effects")}">${esc(m ? T("Whole video") : trackName(t))}</button><button class="sins${n.length ? "" : " no"}" data-act="snd-strip" data-id="${id}" title="${esc(n.map((e) => T(SFX[e.type].name)).join(", ")) || T("No effects yet")}">${n.length === 1 ? esc(T(SFX[n[0].type].name)) : n.length ? T("{1} effects", n.length) : T("Effects")}</button>${m ? `<div class="span1"><span>${T("Lift")}</span><input class="num" data-snd="lift" value="${sndUdb(S.master.lift ?? 0)}" aria-label="${T("Lift before the ceiling")}"></div>` : `<label class="span1"><input type="range" data-snd="pan" data-id="${id}" min="-1" max="1" step="0.02" value="${esc(t.pan ?? 0)}" aria-label="${T("{1}, left or right", esc(trackName(t)))}" title="${PARAM.pan.unit(t.pan ?? 0)}"></label>`}<div class="sfad"><div class="slot" role="slider" tabindex="0" data-snd-fader="${id}" data-keys="1" aria-label="${T("{1} level", esc(sndName(id)))}" aria-valuemin="-90" aria-valuemax="6" aria-valuenow="${v < 0.0005 ? -90 : sndDb(v).toFixed(1)}" aria-valuetext="${sndVolDb(v)} dB"><i style="bottom:${(sndPos(v < 0.0005 ? -99 : sndDb(v)) * 100).toFixed(2)}%"></i></div><canvas data-snd-meter="${id}" title="${T("Level now, and the highest of the last moments")}"></canvas></div><input class="num sdb" data-snd="vol" data-id="${id}" value="${sndVolDb(v)}" aria-label="${T("{1} level in dB", esc(sndName(id)))}"><div class="sms">${m ? `<button data-run="master.set" data-args="${attr({ set: { limit: S.master.limit === false } })}" aria-pressed="${S.master.limit !== false}" title="${T("Never above {1} dB", S.master.ceil ?? -1)}">${T("Limit")}</button>` : `<button data-run="track.set" data-args="${attr({ tr: t.id, set: { mute: !t.mute } })}" aria-pressed="${!!t.mute}" aria-label="${T("Mute {1}", esc(trackName(t)))}" title="${T("Mute")}">${T("M")}</button><button class="so" data-run="track.set" data-args="${attr({ tr: t.id, set: { solo: !t.solo } })}" aria-pressed="${!!t.solo}" aria-label="${T("Only {1}", esc(trackName(t)))}" title="${T("Only this one")}">${T("S")}</button>`}</div></section>`;
}
/* Settings of a sound effect, wherever it sits: an item, a track or the whole video. data-snd-fx = "owner|number|setting". */
const sndOwn = (w) => (w === "master" ? S.master : item(w) || track(w)),
  sndKnobPos = (d, v) =>
    d.log ? Math.log(v / d.min) / Math.log(d.max / d.min) : (v - d.min) / (d.max - d.min),
  sndKnobVal = (d, p) => (d.log ? d.min * Math.pow(d.max / d.min, p) : d.min + (d.max - d.min) * p);
function sndKnob(w, e, k, d) {
  const o = sndOwn(w),
    path = `fx.${e.id}.${k}`,
    me = `${w}|${e.id}|${k}`,
    v = o.at != null && o.keys?.[path]?.length ? here(o, path) : (e.p[k] ?? d.base);
  if (d.options)
    return `<div class="kr"><label class="sl"><span>${esc(T(d.name))}</span><select data-snd-fx="${me}">${d.options.map(([a, n]) => `<option value="${esc(a)}"${a === v ? " selected" : ""}>${esc(T(n))}</option>`).join("")}</select></label></div>`;
  if (typeof d.base === "boolean")
    return `<label class="ck"><input type="checkbox" data-snd-fx="${me}"${v ? " checked" : ""}><span>${esc(T(d.name))}</span></label>`;
  const ks = o.keys?.[path],
    can = o.at != null && !SFX[e.type].pre && meta(o, path).name === d.name,
    l = S.t - o.at;
  return `<div class="kr"><label class="sl"><span>${esc(T(d.name))}</span><input type="range" data-snd-fx="${me}" min="0" max="1" step="0.002" value="${sndKnobPos(d, v).toFixed(4)}"></label><input class="num" data-snd-num="${me}" value="${esc((d.unit || ((x) => x.toFixed(2)))(v))}" aria-label="${T("{1}, number", esc(T(d.name)))}">${can ? `<button class="ic dia${ks?.some((q) => Math.abs(q.t - l) < 0.6 / FPS) ? " on" : ks?.length ? " has" : ""}" data-key="${path}" aria-label="${T("Add a point for {1} here", esc(T(d.name)))}">${I.dia}</button><button class="ic" data-graph="${path}" aria-label="${T("Show the graph for {1}", esc(T(d.name)))}">${I.graph}</button>` : ""}</div>`;
}
const sndSetCmd = (w) =>
  item(w)
    ? [
        "fx.set",
        "fx.remove",
        (fx2, more) => ({ id: w, fx: fx2, ...("is" in more ? { on: more.is } : more) }),
      ]
    : ["desk.set", "desk.remove", (fx2, more) => ({ on: w, fx: fx2, ...more })];
/** One effect in the stack, with its settings. */
function sndFxOne(w, e, n, L, all) {
  const d = SFX[e.type],
    [set, off, args] = sndSetCmd(w),
    ic = (icon, label, c, more, x = "") =>
      `<button class="ic" data-run="${c}" data-args="${attr(args(e.id, more))}" aria-label="${esc(T(label) + " " + T(d.name))}" title="${T(label)}" ${x}>${icon}</button>`,
    at = (q) => all.indexOf(L[q]);
  const tools = `<span class="sft">${ic(I.up, "Earlier:", set, { to: n ? at(n - 1) : 0 }, n ? "" : "disabled")}${ic(I.down, "Later:", set, { to: n < L.length - 1 ? at(n + 1) : 0 }, n < L.length - 1 ? "" : "disabled")}${ic(e.on === false ? I.mute || I.ear : I.ear, e.on === false ? "Switch on" : "Switch off", set, { is: e.on === false }, `aria-pressed="${e.on !== false}"`)}${ic(I.del, "Take off", off, {})}</span>`,
    g = d.graph
      ? `<canvas class="sgr" data-snd-graph="${w}|${e.id}" data-kind="${d.graph}" tabindex="-1" aria-label="${d.graph === "eq" ? T("Pull the points to shape the tone") : T("How loud goes in and how loud comes out")}"></canvas>`
      : "";
  let body;
  if (e.type === "eq8") {
    const b = clamp(UI.sndBand ?? 3, 1, 8);
    body = `<div class="sbands" role="group" aria-label="${T("Bands")}">${Array.from({ length: 8 }, (_, i) => `<button data-act="snd-band" data-id="${i + 1}" aria-pressed="${b === i + 1}" class="${(e.p["t" + (i + 1)] ?? "off") === "off" ? "no" : ""}">${i + 1}</button>`).join("")}</div>${["t", "f", "g", "q"].map((k) => sndKnob(w, e, k + b, { ...d.params[k + b], name: { t: "Shape", f: "Where", g: "Level", q: "Narrow" }[k] })).join("")}`;
  } else
    body = Object.entries(d.params)
      .map(([k, q]) => sndKnob(w, e, k, q))
      .join("");
  return `<div class="sone${e.on === false ? " off" : ""}">${fold("sfx" + e.id, d.name, g + body, n === L.length - 1, tools)}</div>`;
}
const sndCats = [...new Set(Object.values(SFX).map((d) => d.cat))],
  sndAddSel = (w) =>
    `<select class="sadds" data-snd-addfx="${w}" aria-label="${T("Add a sound effect")}"><option value="">${T("Add a sound effect")}</option>${sndCats
      .map(
        (c) =>
          `<optgroup label="${esc(T(c))}">${Object.values(SFX)
            .filter((d) => d.cat === c)
            .map(
              (d) =>
                `<option value="${d.id}">${esc(T(d.name))}${d.sub ? ": " + esc(T(d.sub).toLowerCase()) : ""}</option>`,
            )
            .join("")}</optgroup>`,
      )
      .join("")}</select>`;
const sndStack = (w) => {
  const all = sndOwn(w)?.fx || [],
    L = all.filter((e) => SFX[e.type]);
  return `<div class="sstack">${L.map((e, n) => sndFxOne(w, e, n, L, all)).join("")}<div class="sadd1">${sndAddSel(w)}</div></div>`;
};
const SND_AIM = [
  ["Social", -14, "Short video and music apps"],
  ["Podcast", -16, "Talk"],
  ["TV", -23, "European television"],
];
function sndLoudBox() {
  const g = sndWhole.got,
    fresh = sndWhole.at === sndMixKey(),
    n = (v, d = 1) => (v == null || v < -69 ? "-" : num(v, d)),
    near = g ? SND_AIM.find((a) => Math.abs(a[1] - g.integrated) < 0.6) : null;
  return `<div class="slou"><canvas data-snd-lufs aria-label="${T("Loudness now")}"></canvas><dl><div><dt>${T("Now")}</dt><dd data-snd-now>-</dd></div><div><dt>${T("3 seconds")}</dt><dd data-snd-short>-</dd></div><div><dt>${T("Whole video")}</dt><dd${g && !fresh ? ' class="old" title="' + T("Changed since it was measured") + '"' : ""}>${sndWhole.busy ? "..." : n(g?.integrated)}</dd></div><div><dt>${T("Highest peak")}</dt><dd class="${g && g.truePeak > -0.95 ? "hot" : ""}${g && !fresh ? " old" : ""}">${sndWhole.busy ? "..." : n(g?.truePeak)}</dd></div><div><dt>${T("Loud to soft")}</dt><dd${g && !fresh ? ' class="old"' : ""}>${sndWhole.busy ? "..." : n(g?.range)}</dd></div></dl><div class="saim"><button data-run="master.measure" data-args="{}"${sndWhole.busy ? " disabled" : ""}>${T("Measure")}</button>${SND_AIM.map(([a, v, t]) => `<button data-run="master.level" data-args="${attr({ lufs: v })}" title="${T("{1}: bring it to {2} LUFS", T(t), T(v))}"${sndWhole.busy ? " disabled" : ""} aria-pressed="${fresh && near?.[0] === a}">${T(a)} ${T(v)}</button>`).join("")}</div></div>`;
}
panel({
  id: "mixer",
  name: "Mixer",
  icon: I.mixer,
  where: "deck",
  order: 2,
  html() {
    const w = sndPick(),
      o = sndOwn(w);
    return `<div class="snd smix"><div class="strips" data-scroll="strips">${sndTracks().map(sndStrip).join("")}${sndStrip("master")}</div><div class="sside" data-scroll="sside"><h3>${esc(sndName(w))}</h3>${w === "master" ? sndLoudBox() : ""}${sndStack(w)}</div></div>`;
  },
  paint(root) {
    sndMeters(root);
    sndGraphs(root);
  },
});
act("snd-strip", (el) => {
  UI.sndOn = el.dataset.id;
  changed();
});
act("snd-band", (el) => {
  UI.sndBand = +el.dataset.id;
  changed();
});

/* Meters: painted each frame from the level now; the peak stays up for a second and a half. */
const sndHold = new Map();
const SND_MARKS = [0, -6, -12, -18, -24, -36, -48];
function sndMeter(c, id, marks) {
  const r = Math.min(2, devicePixelRatio || 1),
    w = Math.round(c.clientWidth * r),
    h = Math.round(c.clientHeight * r);
  if (!w || !h) return;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
    c._s = null;
  }
  const L = Mix.level(id),
    now = performance.now(),
    H = sndHold.get(c) || [0, 1].map(() => ({ v: -90, p: -90, at: 0, hot: 0 }));
  sndHold.set(c, H);
  [L.l, L.r].forEach((x, k) => {
    const d = S.playing || x > 1e-4 ? sndDb(x) : -90,
      q = H[k];
    q.v = d > q.v ? d : Math.max(d, q.v - 1.1);
    if (d >= q.p) {
      q.p = d;
      q.at = now;
    } else if (now - q.at > 1500) q.p = Math.max(-90, q.p - 0.9);
    if (d > -0.1) q.hot = now;
  });
  const key1 = H.map((q) => [q.v.toFixed(1), q.p.toFixed(1), now - q.hot < 1500]).join();
  if (c._s === key1) return;
  c._s = key1;
  const g = c.getContext("2d"),
    mk = marks ? 20 * r : 0,
    bw = Math.floor((w - mk - 2 * r) / 2),
    y = (db) => h - clamp(sndPos(db + 0) / 0.885, 0, 1) * (h - 4 * r);
  g.clearRect(0, 0, w, h);
  H.forEach((q, k) => {
    const x = k * (bw + 2 * r);
    g.fillStyle = "#0c1610";
    g.fillRect(x, 0, bw, h);
    for (const [a, b, col] of [
      [-90, -18, "#00a86b"],
      [-18, -6, "#39d98a"],
      [-6, -1, "#f2b84b"],
      [-1, 1, "#ff6a4d"],
    ])
      if (q.v > a) {
        const y1 = y(Math.min(q.v, b)),
          y0 = a === -90 ? h : y(a);
        g.fillStyle = col;
        g.fillRect(x, y1, bw, Math.max(0, y0 - y1));
      }
    if (q.p > -60) {
      g.fillStyle = q.p > -1 ? "#ff6a4d" : "#f2f7f4";
      g.fillRect(x, y(q.p), bw, 1.5 * r);
    }
    if (now - q.hot < 1500) {
      g.fillStyle = "#ff6a4d";
      g.fillRect(x, 0, bw, 3 * r);
    }
  });
  if (marks) {
    g.fillStyle = "#9db3a7";
    g.font = `${11 * r}px Archivo, sans-serif`;
    g.textBaseline = "middle";
    g.textAlign = "right";
    for (const m of SND_MARKS) g.fillText(String(-m), w - 1 * r, clamp(y(m), 6 * r, h - 6 * r));
  }
}
function sndMeters(root) {
  for (const c of root.querySelectorAll("canvas[data-snd-meter]"))
    sndMeter(c, c.dataset.sndMeter, c.dataset.sndMeter === "master");
  const q = root.querySelector("canvas[data-snd-lufs]");
  if (q) sndLufsLine(q, root);
}
/** Loudness of the last seconds as a line, against the level asked for. */
const sndTrail = [];
let sndTrailAt = 0;
function sndLufsLine(c, root) {
  const now = performance.now();
  if (now - sndTrailAt < 100 && c._done) return;
  sndTrailAt = now;
  if (S.playing) {
    sndTrail.push(sndNowLoud.m);
    if (sndTrail.length > 240) sndTrail.shift();
  }
  const a = root.querySelector("[data-snd-now]"),
    b = root.querySelector("[data-snd-short]"),
    t = (v) => (v < -69 ? "-" : num(v, 1));
  if (a) {
    a.textContent = S.playing ? t(sndNowLoud.m) : "-";
    b.textContent = S.playing ? t(sndNowLoud.s) : "-";
  }
  const r = Math.min(2, devicePixelRatio || 1),
    w = Math.round(c.clientWidth * r),
    h = Math.round(c.clientHeight * r);
  if (!w) return;
  c.width = w;
  c.height = h;
  c._done = true;
  const g = c.getContext("2d"),
    y = (v) => h - clamp((v + 40) / 36, 0, 1) * (h - 2 * r) - r;
  g.fillStyle = "#0c1610";
  g.fillRect(0, 0, w, h);
  g.font = `${11 * r}px Archivo, sans-serif`;
  g.textBaseline = "middle";
  for (const v of [-14, -23]) {
    g.fillStyle = "#35503f";
    g.fillRect(24 * r, y(v), w, r);
    g.fillStyle = "#9db3a7";
    g.fillText(T(v), 3 * r, y(v));
  }
  g.strokeStyle = "#39d98a";
  g.lineWidth = 1.5 * r;
  g.beginPath();
  let open = false;
  sndTrail.forEach((v, i) => {
    const x = 24 * r + (i / 240) * (w - 24 * r);
    if (v < -69) {
      open = false;
      return;
    }
    open ? g.lineTo(x, y(v)) : g.moveTo(x, y(v));
    open = true;
  });
  g.stroke();
}

/* Graphs: the tone curve with what is sounding behind it, and the curve of a compressor. */
const sndFx2 = (key1) => {
    const [w, n] = key1.split("|"),
      o = sndOwn(w);
    return { w, o, e: o?.fx?.find((q) => q.id === +n) };
  },
  sndFreqs = Float32Array.from({ length: 220 }, (_, i) => sndGlide(20, 20000, i / 219)),
  SND_HUES = [
    "#7fc6d6",
    "#8fcf9f",
    "#39d98a",
    "#c9d97a",
    "#f2b84b",
    "#f09a6a",
    "#e58aa8",
    "#c5a4ea",
  ];
let sndProbe = null;
function sndGraphs(root) {
  for (const c of root.querySelectorAll("canvas[data-snd-graph]"))
    c.dataset.kind === "eq" ? sndEqDraw(c) : sndCompDraw(c);
}
const sndBox = (c) => {
    const r = Math.min(2, devicePixelRatio || 1),
      w = Math.round(c.clientWidth * r),
      h = Math.round(c.clientHeight * r);
    if (w && (c.width !== w || c.height !== h)) {
      c.width = w;
      c.height = h;
    }
    return { g: c.getContext("2d"), w, h, r };
  },
  sndFx1 = (f, w) => (Math.log(f / 20) / Math.log(1000)) * w,
  sndEqY = (db, h) => h / 2 - (db / 27) * (h / 2);
function sndEqDraw(c) {
  const { o, e, w: own } = sndFx2(c.dataset.sndGraph),
    { g, w, h, r } = sndBox(c);
  if (!e || !w) return;
  const p = sndFull(e),
    spec =
      S.playing && Mix.desk
        ? own === "master"
          ? Mix.desk.master.taps
          : Mix.desk.strips.get(item(own) ? sndHome(o) : own)?.taps
        : null,
    sig = JSON.stringify(p) + w + UI.sndBand;
  if (!spec && c._s === sig) return;
  c._s = spec ? null : sig;
  g.fillStyle = "#0c1610";
  g.fillRect(0, 0, w, h);
  g.font = `${11 * r}px Archivo, sans-serif`;
  if (spec) {
    const a = spec[0],
      n = a.frequencyBinCount,
      d = (sndEqDraw.d ??= new Float32Array(n)),
      fs = a.context.sampleRate;
    a.getFloatFrequencyData(d);
    g.fillStyle = "#1f3a2c";
    g.beginPath();
    g.moveTo(0, h);
    for (let i = 0; i <= 110; i++) {
      const f0 = sndGlide(20, 20000, i / 110),
        f1 = sndGlide(20, 20000, (i + 1) / 110),
        k0 = Math.floor((f0 / fs) * 2 * n),
        k1 = Math.max(k0 + 1, Math.floor((f1 / fs) * 2 * n));
      let m = -120;
      for (let k = k0; k < k1 && k < n; k++) m = Math.max(m, d[k]);
      g.lineTo(
        sndFx1(f0, w),
        h - clamp((m + 20 * 0 + 95 + Math.log2(f0 / 1000) * 3) / 85, 0, 1) * h,
      );
    }
    g.lineTo(w, h);
    g.fill();
  }
  g.fillStyle = "#22352a";
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000])
    g.fillRect(Math.round(sndFx1(f, w)), 0, r, h);
  for (const d of [-18, -9, 9, 18]) g.fillRect(0, Math.round(sndEqY(d, h)), w, r);
  g.fillStyle = "#3d5a4a";
  g.fillRect(0, Math.round(sndEqY(0, h)), w, r);
  g.fillStyle = "#9db3a7";
  g.textBaseline = "bottom";
  g.textAlign = "center";
  for (const [f, t] of [
    [100, "100"],
    [1000, "1k"],
    [10000, "10k"],
  ])
    g.fillText(T(t), sndFx1(f, w), h - 1 * r);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillText("+18", 2 * r, sndEqY(18, h));
  g.fillText("-18", 2 * r, sndEqY(-18, h));
  sndProbe ??= new OfflineAudioContext(1, 128, 48000);
  const mag = new Float32Array(220),
    ph = new Float32Array(220),
    sum = new Float32Array(220);
  for (let i = 1; i <= 8; i++) {
    if (p["t" + i] === "off") continue;
    const b = sndProbe.createBiquadFilter();
    sndEqSet(b, p["t" + i], p["f" + i], p["g" + i], p["q" + i]);
    b.getFrequencyResponse(sndFreqs, mag, ph);
    for (let k = 0; k < 220; k++) sum[k] += sndDb(mag[k]);
  }
  g.strokeStyle = "#f2f7f4";
  g.lineWidth = 1.8 * r;
  g.beginPath();
  for (let k = 0; k < 220; k++) {
    const y = clamp(sndEqY(sum[k], h), -2, h + 2);
    k ? g.lineTo(sndFx1(sndFreqs[k], w), y) : g.moveTo(0, y);
  }
  g.stroke();
  for (let i = 1; i <= 8; i++) {
    const off = p["t" + i] === "off",
      on1 = (UI.sndBand ?? 3) === i,
      x = clamp(sndFx1(p["f" + i], w), 8 * r, w - 8 * r),
      y = clamp(sndEqY(/hp|lp|notch|off/.test(p["t" + i]) ? 0 : p["g" + i], h), 8 * r, h - 8 * r);
    g.beginPath();
    g.arc(x, y, (on1 ? 8 : 6.5) * r, 0, 7);
    g.fillStyle = off ? "#22352a" : SND_HUES[i - 1];
    g.fill();
    if (on1) {
      g.strokeStyle = "#f2f7f4";
      g.lineWidth = 1.5 * r;
      g.stroke();
    }
    g.fillStyle = off ? "#9db3a7" : "#0c1610";
    g.textAlign = "center";
    g.font = `700 ${11 * r}px Archivo, sans-serif`;
    g.fillText(T(i), x, y + 0.5 * r);
  }
}
function sndCompDraw(c) {
  const { o, e, w: own } = sndFx2(c.dataset.sndGraph),
    { g, w, h, r } = sndBox(c);
  if (!e || !w) return;
  const p = sndFull(e),
    strip =
      own === "master"
        ? Mix.desk?.master.chain
        : item(own)
          ? Mix.on?.voices.get(own)?.chain
          : Mix.desk?.strips.get(own)?.chain,
    cut = S.playing ? (strip?.find(e.id)?.dyns?.[0]?.cut ?? 0) : 0,
    lv = S.playing ? Mix.level(own === "master" ? "master" : item(own) ? sndHome(o) : own).peak : 0,
    sig = JSON.stringify(p) + w + cut.toFixed(1) + (S.playing ? lv.toFixed(3) : "");
  if (c._s === sig) return;
  c._s = sig;
  const sq = h,
    X = (d) => ((d + 60) / 60) * sq,
    Y = (d) => h - clamp((d + 60) / 60, 0, 1.2) * h;
  g.fillStyle = "#0c1610";
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#22352a";
  for (let d = -48; d < 0; d += 12) {
    g.fillRect(X(d), 0, r, h);
    g.fillRect(0, Y(d), sq, r);
  }
  g.strokeStyle = "#3d5a4a";
  g.lineWidth = r;
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(sq, 0);
  g.stroke();
  const out = (x) => {
    const u = x - p.thr,
      k = p.knee;
    return (
      x -
      (k > 0 && Math.abs(u) < k / 2
        ? ((1 - 1 / p.ratio) * (u + k / 2) ** 2) / (2 * k)
        : u > 0
          ? (1 - 1 / p.ratio) * u
          : 0) +
      p.make
    );
  };
  g.strokeStyle = "#39d98a";
  g.lineWidth = 2 * r;
  g.beginPath();
  for (let d = -60; d <= 0; d++) d === -60 ? g.moveTo(X(d), Y(out(d))) : g.lineTo(X(d), Y(out(d)));
  g.stroke();
  g.fillStyle = "#f2b84b";
  g.fillRect(X(p.thr), 0, r, h);
  const gx = sq + 14 * r,
    gw = Math.max(20 * r, w - gx - 8 * r);
  g.fillStyle = "#9db3a7";
  g.font = `${11 * r}px Archivo, sans-serif`;
  g.textBaseline = "top";
  g.textAlign = "left";
  g.fillText(T("Turned down"), gx, 6 * r);
  g.fillStyle = "#22352a";
  g.fillRect(gx, 24 * r, gw, 8 * r);
  g.fillStyle = "#f2b84b";
  g.fillRect(gx, 24 * r, gw * clamp(-cut / 24, 0, 1), 8 * r);
  g.fillStyle = "#f2f7f4";
  g.fillText(S.playing ? T("{1} dB", num(cut, 1)) : T("Play to see it"), gx, 38 * r);
}
ticks.push((now) => {
  const el = S.work === "sound" ? $("#deck") : UI.sheet === "mixer" ? $("#sheet") : null;
  if (el?.dataset.panel === "mixer" && el.firstChild) {
    sndMeters(el);
    if (S.playing) sndGraphs(el);
  }
  const r = $("#right, #sheet");
  if (S.playing && now - sndGraphsAt > 50) {
    sndGraphsAt = now;
    for (const c of $$("#right canvas[data-snd-graph], #sheet canvas[data-snd-graph]"))
      c.dataset.kind === "eq" ? sndEqDraw(c) : sndCompDraw(c);
  }
  sndVu();
});
let sndGraphsAt = 0;
/** The level of the whole video, beside the timeline. */
function sndVu() {
  const v = $("#vu");
  if (!v || !v.clientHeight) return;
  let c = v.querySelector("canvas[data-snd-vu]");
  if (!c) {
    c = document.createElement("canvas");
    c.dataset.sndVu = 1;
    c.className = "snd-vu";
    c.title = T("Level of the whole video");
    c.setAttribute("aria-hidden", "true");
    v.replaceChildren(c);
  }
  sndMeter(c, "master");
}

/* Pulling: faders, effect settings and points on the graph. Everything between press and release is one undo step. */
const sndPut = (w, n, k, v) => {
    const o = sndOwn(w),
      e = o.fx.find((q) => q.id === +n);
    if (o.at != null && o.keys?.[`fx.${n}.${k}`]?.length) tweak(o, `fx.${n}.${k}`, v);
    else e.p[k] = v;
  },
  sndDef = (w, n, k) => SFX[sndOwn(w).fx.find((q) => q.id === +n).type].params[k];
document.addEventListener("input", (e) => {
  const t = e.target,
    d = t.dataset;
  if (d.sndFx && t.type === "range") {
    const [w, n, k] = d.sndFx.split("|"),
      q = sndDef(w, n, k),
      v = sndKnobVal(q, +t.value);
    hold(T(q.name));
    typing = t;
    sndPut(w, n, k, v);
    const m = t.closest(".kr").querySelector("[data-snd-num]");
    if (m) m.value = q.unit ? q.unit(v) : num(v, 2);
    light();
  }
  if (d.snd === "pan") {
    const o = sndOwn(d.id);
    hold(T("Left or right ear"));
    typing = t;
    o.pan = +t.value;
    t.title = PARAM.pan.unit(o.pan);
    light();
  }
});
/** A typed number with its unit: 2.4 kHz, -6 dB, 35%, 120 ms. */
const sndRead = (s, d) => {
  let v = parseFloat(String(s).replace(",", ".").replace("−", "-"));
  if (!isFinite(v)) return null;
  const u = d.unit?.(d.max > 1 ? 50 : 0.5) || "";
  if (u.endsWith("%")) v /= 100;
  if (/k/i.test(s) && u.endsWith("Hz")) v *= 1000;
  if (/left|darker/.test(s)) v = -Math.abs(v);
  return clamp(v, d.min, d.max);
};
document.addEventListener("change", (e) => {
  const t = e.target,
    d = t.dataset;
  if (d.sndAddfx != null) {
    const type = t.value;
    t.value = "";
    t.blur();
    if (type) {
      const w = d.sndAddfx;
      item(w) ? run("fx.add", { id: w, type }) : run("desk.add", { on: w, type });
    }
    return;
  }
  if (d.sndFx && t.type !== "range") {
    const [w, n, k] = d.sndFx.split("|"),
      q = sndDef(w, n, k);
    hold(T(q.name));
    sndPut(w, n, k, t.type === "checkbox" ? t.checked : t.value);
    keep();
  }
  if (d.sndNum) {
    const [w, n, k] = d.sndNum.split("|"),
      q = sndDef(w, n, k),
      v = sndRead(t.value, q);
    if (v != null) {
      hold(T(q.name));
      sndPut(w, n, k, v);
      keep();
    } else {
      t.closest("[data-panel]")._h = null;
      changed();
    }
  }
  if (d.snd === "vol" || d.snd === "lift") {
    const s = t.value.trim().replace(",", "."),
      v = /inf|^-$/.test(s) ? -Infinity : parseFloat(s);
    if (!isNaN(v)) {
      if (d.snd === "lift") run("master.set", { set: { lift: clamp(v, -24, 24) } });
      else sndLevelSet(d.id, v);
    }
    const p = t.closest("[data-panel]");
    if (p) p._h = null;
    changed();
  }
});
const sndLevelSet = (id, db) => {
  const vol = db < -89 ? 0 : sndGain(Math.min(6.02, db));
  return id === "master"
    ? run("master.set", { set: { vol } })
    : run("track.set", { tr: id, set: { vol } });
};
const sndFaderShow = (el, v) => {
  el.firstElementChild.style.bottom = sndPos(v < 0.0005 ? -99 : sndDb(v)) * 100 + "%";
  el.setAttribute("aria-valuenow", v < 0.0005 ? -90 : num(sndDb(v), 1));
  const n = el.closest(".strip").querySelector(".sdb");
  if (n) n.value = sndVolDb(v);
};
let sndPull = null;
document.addEventListener("pointerdown", (e) => {
  const f = e.target.closest?.("[data-snd-fader]"),
    c = e.target.closest?.("canvas[data-snd-graph][data-kind=eq]");
  if (f) {
    const r = f.getBoundingClientRect(),
      o = sndOwn(f.dataset.sndFader),
      p = sndPos(sndDb(o.vol ?? 1)),
      y = 1 - (e.clientY - r.top) / r.height,
      grab = Math.abs(y - p) * r.height < 16;
    hold(T("Level"));
    typing = f;
    f.setPointerCapture(e.pointerId);
    sndPull = { kind: "fader", f, r, o, d: grab ? p - y : 0, fine: e.shiftKey };
    sndPullTo(e);
    e.preventDefault();
    f.focus({ preventScroll: true });
  }
  if (c) {
    const { w, e: fx1 } = sndFx2(c.dataset.sndGraph),
      r = c.getBoundingClientRect(),
      p = sndFull(fx1),
      x = e.clientX - r.left,
      y = e.clientY - r.top;
    let best = null,
      bd = 24;
    for (let i = 1; i <= 8; i++) {
      const bx = clamp(sndFx1(p["f" + i], r.width), 8, r.width - 8),
        by = clamp(
          sndEqY(/hp|lp|notch|off/.test(p["t" + i]) ? 0 : p["g" + i], r.height),
          8,
          r.height - 8,
        ),
        q = Math.hypot(bx - x, by - y);
      if (q < bd) {
        bd = q;
        best = i;
      }
    }
    if (!best) return;
    UI.sndBand = best;
    hold(T("Shape the tone"));
    typing = c;
    c.setPointerCapture(e.pointerId);
    sndPull = {
      kind: "eq",
      c,
      r,
      w,
      n: fx1.id,
      b: best,
      x,
      y,
      f0: p["f" + best],
      g0: p["g" + best],
    };
    e.preventDefault();
    light();
  }
});
function sndPullTo(e) {
  const q = sndPull;
  if (!q) return;
  if (q.kind === "fader") {
    const y = clamp(1 - (e.clientY - q.r.top) / q.r.height + q.d, 0, 1);
    let db = sndUnpos(y);
    if (Math.abs(db) < 0.35 && !e.shiftKey) db = 0;
    q.o.vol = db === -Infinity ? 0 : sndGain(db);
    sndFaderShow(q.f, q.o.vol);
    light();
  } else {
    const x = e.clientX - q.r.left,
      y = e.clientY - q.r.top,
      e1 = sndFx2(q.c.dataset.sndGraph).e,
      b = q.b;
    if (Math.hypot(x - q.x, y - q.y) < 3 && !q.moved) return;
    q.moved = true;
    if ((e1.p["t" + b] ?? "off") === "off")
      e1.p["t" + b] = b === 1 ? "hp" : b === 8 ? "lp" : "bell";
    sndPut(q.w, q.n, "f" + b, clamp(q.f0 * Math.pow(1000, (x - q.x) / q.r.width), 20, 20000));
    if (!/hp|lp|notch/.test(e1.p["t" + b])) {
      let v = clamp(q.g0 - ((y - q.y) / (q.r.height / 2)) * 27, -24, 24);
      if (Math.abs(v) < 0.4) v = 0;
      sndPut(q.w, q.n, "g" + b, v);
    }
    light();
  }
}
document.addEventListener("pointermove", (e) => sndPull && sndPullTo(e));
for (const n of ["pointerup", "pointercancel"])
  document.addEventListener(n, () => {
    if (!sndPull) return;
    sndPull = null;
    typing = null;
    keep();
  });
document.addEventListener(
  "wheel",
  (e) => {
    const c = e.target.closest?.("canvas[data-snd-graph][data-kind=eq]");
    if (!c) return;
    e.preventDefault();
    const { w, e: fx1 } = sndFx2(c.dataset.sndGraph),
      b = UI.sndBand ?? 3,
      q = fx1.p["q" + b] ?? 0.9;
    hold(T("Narrower or wider"));
    sndPut(w, fx1.id, "q" + b, clamp(q * Math.pow(1.0018, -e.deltaY), 0.1, 18));
    keep();
  },
  { passive: false },
);
document.addEventListener("dblclick", (e) => {
  const f = e.target.closest?.("[data-snd-fader]");
  if (f) return sndLevelSet(f.dataset.sndFader, 0);
  const c = e.target.closest?.("canvas[data-snd-graph][data-kind=eq]");
  if (c) {
    const { w, e: fx1 } = sndFx2(c.dataset.sndGraph),
      b = UI.sndBand ?? 3;
    hold(T("Level the band"));
    sndPut(w, fx1.id, "g" + b, 0);
    keep();
    return;
  }
  const r = e.target;
  if (r.dataset?.sndFx && r.type === "range") {
    const [w, n, k] = r.dataset.sndFx.split("|");
    hold(T("Reset"));
    sndPut(w, n, k, sndDef(w, n, k).base);
    keep();
  }
  if (r.dataset?.snd === "pan") run("track.set", { tr: r.dataset.id, set: { pan: 0 } });
});
document.addEventListener("keydown", (e) => {
  const f = e.target.closest?.("[data-snd-fader]");
  if (!f) return;
  const o = sndOwn(f.dataset.sndFader),
    d = { ArrowUp: 0.5, ArrowDown: -0.5, PageUp: 3, PageDown: -3 }[e.key];
  if (d)
    sndLevelSet(
      f.dataset.sndFader,
      Math.max(-91, Math.max(-60, sndDb(Math.max(0.0001, o.vol ?? 1))) + d),
    );
  else if (e.key === "Home") sndLevelSet(f.dataset.sndFader, 6);
  else if (e.key === "End") sndLevelSet(f.dataset.sndFader, -99);
  else return;
  e.preventDefault();
  $(`[data-snd-fader="${f.dataset.sndFader}"]`)?.focus();
});

/* ══ 13. Settings of a picked sound ══ */
const sndHears = (a) =>
  a.kind === "sound" || (a.kind === "clip" && !!src(a.src)?.wave && !a.freeze);
inspect({
  order: 40,
  for: sndHears,
  html(a) {
    const m = src(a.src),
      one = a.kind === "sound",
      sh = a.fadeShape || "round";
    return `<div class="snd">${fold(
      "snd-level",
      "Sound",
      row(a, "vol") +
        row(a, "pan") +
        row(a, "fadeIn") +
        row(a, "fadeOut") +
        `<div class="kr"><label class="sl"><span>${T("Fade shape")}</span><select data-snd-it="fadeShape" data-id="${a.id}">${[
          ["round", "Round"],
          ["straight", "Straight"],
          ["slow", "Slow start"],
          ["quick", "Quick start"],
        ]
          .map(([k, n]) => `<option value="${k}"${k === sh ? " selected" : ""}>${T(n)}</option>`)
          .join(
            "",
          )}</select></label></div><div class="row tight">${btn("Even level", "sound.level", { id: a.id }, `title="${T("Brings it to {1} LUFS", m?.music ? -24 : -16)}"`)}${m?.music ? btn(a.ducked != null ? T("Down under voices again") : T("Down under voices"), "sound.duck", { id: a.id }) + (a.ducked != null ? btn("Level again", "sound.duck", { id: a.id, by: 0 }) : "") : btn("Cut the silences", "sound.silence", { id: a.id })}${one ? btn("Repeat to the end", "sound.loop", { id: a.id }) : ""}${m?.music ? btn("End with the video", "sound.fit", { id: a.id }) : ""}</div>`,
    )}${fold("snd-speed", one ? T("Speed and pitch") : T("Pitch of its sound"), (one ? row(a, "speed") : "") + `<div class="kr"><label class="sl"><span>${T("At another speed")}</span><select data-snd-it="pitch" data-id="${a.id}"><option value="keep"${a.pitch !== "follow" ? " selected" : ""}>${T("Same pitch")}</option><option value="follow"${a.pitch === "follow" ? " selected" : ""}>${T("Higher or deeper")}</option></select></label></div><div class="row tight">${one ? btn(a.back ? T("Forwards again") : T("Backwards"), "item.back", { id: a.id }) : ""}${btn("Change the pitch", "fx.add", { id: a.id, type: "pitch" })}</div>`, false)}</div>`;
  },
});
inspect({
  order: 62,
  for: sndHears,
  html(a) {
    const L = (a.fx || []).filter((e) => SFX[e.type]),
      clean = L.some((e) => e.clean),
      m = src(a.src);
    return `<div class="snd">${fold("snd-fx", L.length ? T("Sound effects, {1}", L.length) : T("Sound effects"), (m?.music ? "" : `<div class="row tight"><button data-run="sound.clean" data-args="${attr({ id: a.id })}" aria-pressed="${clean}" title="${T("Noise, rumble, sharp S and level")}">${clean ? T("Voice is clean") : T("Clean the voice")}</button></div>`) + sndStack(a.id), a.kind === "sound")}</div>`;
  },
  paint(root) {
    sndGraphs(root);
  },
});
document.addEventListener("change", (e) => {
  const d = e.target.dataset;
  if (d.sndIt) run("item.set", { id: d.id, set: { [d.sndIt]: e.target.value } });
});
