// A small box of processors that runs on the sound thread: squeezer, gate, limiter, sharp-S tamer and bit crusher.
class D extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      ["thr", -24, -100, 0],
      ["ratio", 3, 1, 40],
      ["knee", 6, 0, 40],
      ["att", 8, 0.05, 500],
      ["rel", 120, 1, 3000],
      ["make", 0, -40, 40],
      ["range", 60, 0, 100],
      ["freq", 5500, 500, 16000],
    ].map(([name, defaultValue, minValue, maxValue]) => ({
      name,
      defaultValue,
      minValue,
      maxValue,
      automationRate: "k-rate",
    }));
  }
  constructor(o) {
    super();
    this.m = o.processorOptions.mode;
    this.g = 0;
    this.e = 0;
    this.h = 0;
    this.n = 0;
    this.low = 0;
    this.s = [
      [0, 0],
      [0, 0],
    ];
    const L = this.m === "limit" ? Math.round(sampleRate * 0.003) : 0;
    this.L = L;
    this.d = L ? [new Float32Array(L), new Float32Array(L)] : null;
    this.p = 0;
    this.q = this.m === "limit" ? new Float32Array(L + 1) : null;
    this.qp = 0;
    this.on = true;
    this.port.onmessage = () => {
      this.on = false;
    };
  }
  process(I, O, P) {
    const i = I[0],
      o = O[0],
      N = o[0].length,
      a = i[0],
      b = i[1] || a,
      v = P.thr[0],
      r = P.ratio[0],
      k = P.knee[0],
      at = Math.exp(-1 / (P.att[0] * 0.001 * sampleRate)),
      re = Math.exp(-1 / (P.rel[0] * 0.001 * sampleRate)),
      mk = Math.pow(10, P.make[0] / 20),
      rg = P.range[0],
      dec = Math.exp(-1 / (0.008 * sampleRate)),
      m = this.m,
      f = 1 - Math.exp((-2 * Math.PI * P.freq[0]) / sampleRate);
    for (let n = 0; n < N; n++) {
      let x = a ? a[n] : 0,
        y = b ? b[n] : 0,
        c = x,
        d = y;
      if (m === "deess") {
        const s = this.s;
        s[0][0] += f * (x - s[0][0]) + 1e-20;
        s[1][0] += f * (y - s[1][0]) + 1e-20;
        c = x - s[0][0];
        d = y - s[1][0];
        s[0][1] += f * (c - s[0][1]);
        s[1][1] += f * (d - s[1][1]);
        c -= s[0][1];
        d -= s[1][1];
      }
      let l = Math.max(Math.abs(c), Math.abs(d));
      if (m === "limit") {
        const q = this.q;
        q[this.qp] = l;
        if (++this.qp === q.length) this.qp = 0;
        l = 0;
        for (let j = 0; j < q.length; j++) if (q[j] > l) l = q[j];
        this.e = l;
      } else this.e = l > this.e ? l : this.e * dec + l * (1 - dec);
      const dB = 20 * Math.log10(this.e + 1e-7);
      let t = 0;
      if (m === "gate") {
        if (dB > v) {
          this.h = sampleRate * 0.05;
          t = 0;
        } else if (this.h > 0) {
          this.h--;
          t = 0;
        } else t = -Math.min(rg, (v - dB) * (r - 1));
        this.g = t > this.g ? t + (this.g - t) * at : t + (this.g - t) * re;
      } else {
        const u = dB - v;
        if (k > 0 && Math.abs(u) < k / 2) t = (-(1 - 1 / r) * (u + k / 2) * (u + k / 2)) / (2 * k);
        else if (u > 0) t = -(1 - 1 / r) * u;
        if (m === "deess") t = Math.max(t, -rg);
        this.g = t < this.g ? t + (this.g - t) * at : t + (this.g - t) * re;
      }
      if (this.g < this.low) this.low = this.g;
      const g = Math.pow(10, this.g / 20);
      let X = x,
        Y = y;
      if (this.L) {
        const D = this.d;
        X = D[0][this.p];
        Y = D[1][this.p];
        D[0][this.p] = x;
        D[1][this.p] = y;
        if (++this.p === this.L) this.p = 0;
      }
      if (m === "deess") {
        X = x - c * (1 - g);
        Y = y - d * (1 - g);
      } else {
        X *= g * mk;
        Y *= g * mk;
      }
      if (m === "limit") {
        const z = Math.pow(10, v / 20);
        X = X > z ? z : X < -z ? -z : X;
        Y = Y > z ? z : Y < -z ? -z : Y;
      }
      o[0][n] = X;
      if (o[1]) o[1][n] = Y;
    }
    if ((this.n += N) > 1600) {
      this.n = 0;
      this.port.postMessage(this.low);
      this.low = 0;
    }
    return this.on;
  }
}
registerProcessor("snd-dyn", D);
class C extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "bits", defaultValue: 8, minValue: 1, maxValue: 16, automationRate: "k-rate" },
      {
        name: "rate",
        defaultValue: 12000,
        minValue: 200,
        maxValue: 48000,
        automationRate: "k-rate",
      },
    ];
  }
  constructor() {
    super();
    this.c = 1;
    this.h = [0, 0];
    this.on = true;
    this.port.onmessage = () => {
      this.on = false;
    };
  }
  process(I, O, P) {
    const i = I[0],
      o = O[0],
      q = Math.pow(2, P.bits[0] - 1),
      s = Math.min(1, P.rate[0] / sampleRate);
    for (let n = 0; n < o[0].length; n++) {
      this.c += s;
      if (this.c >= 1) {
        this.c -= 1;
        for (let c = 0; c < o.length; c++) {
          const v = i.length ? (i[c] || i[0])[n] : 0;
          this.h[c] = Math.round(v * q) / q;
        }
      }
      for (let c = 0; c < o.length; c++) o[c][n] = this.h[c];
    }
    return this.on;
  }
}
registerProcessor("snd-crush", C);
