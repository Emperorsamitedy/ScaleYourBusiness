// Colour. A grade is a row of steps; each step is a set of plain numbers and curves, baked into one table the picture engine reads.
const gp = (n, name, min, max, base, unit = pct, step = 0.01, soft) =>
    param("grade." + n, { name, min, max, base, unit, step, ...(soft ? { soft } : {}) }),
  deg = (v) => num(v, 0) + "°",
  sgn = (v) => (v > 0 ? "+" : "") + Math.round(v * 100);
gp("exp", "Exposure", -4, 4, 0, (v) => (v > 0 ? "+" : "") + num(v, 2), 0.01, [-2, 2]);
gp("con", "Contrast", -1, 1, 0, sgn);
gp("piv", "Pivot", 0.1, 0.9, 0.44);
gp("high", "Highlights", -1, 1, 0, sgn);
gp("shad", "Shadows", -1, 1, 0, sgn);
gp("white", "Whites", -1, 1, 0, sgn);
gp("black", "Blacks", -1, 1, 0, sgn);
gp("warm", "Warmth", -1, 1, 0, sgn);
gp("tint", "Green, pink", -1, 1, 0, sgn);
gp("sat", "Colour", 0, 3, 1, pct, 0.01, [0, 2]);
gp("vib", "Weak colours", -1, 1, 0, sgn);
gp("hue", "Turn all colours", -180, 180, 0, deg, 1);
gp("fade", "Fade", 0, 1, 0);
gp("roll", "Film roll-off", 0, 1, 0);
gp("amount", "Strength", 0, 1, 1);
gp("sharp", "Sharpness", -0.5, 1, 0, sgn);
gp("clar", "Texture", -1, 1, 0, sgn);
const GR_WHEELS = [
    ["l", "Shadows", "Lift"],
    ["m", "Middle", "Gamma"],
    ["h", "Bright", "Gain"],
    ["o", "All", "Offset"],
  ],
  GR_ZONES = [
    ["a", "Dark zone", "Log"],
    ["b", "Middle zone", "Log"],
    ["c", "Bright zone", "Log"],
  ];
for (const [k, n] of [...GR_WHEELS, ...GR_ZONES]) {
  gp(k + "x", T("{1}, left right", T(n)), -1, 1, 0, sgn);
  gp(k + "y", T("{1}, up down", T(n)), -1, 1, 0, sgn);
  gp(k + "l", T("{1}, light", T(n)), -1, 1, 0, sgn);
}
gp("zlo", "Dark ends at", 0.05, 0.6, 0.33);
gp("zhi", "Bright from", 0.4, 0.95, 0.66);
const GR_HUES = [
  ["Red", 0, "#d8453a"],
  ["Orange", 30, "#e08a35"],
  ["Yellow", 58, "#dcc63a"],
  ["Green", 120, "#4fae4b"],
  ["Teal", 175, "#3aaea0"],
  ["Blue", 215, "#3f7fd6"],
  ["Purple", 272, "#8a5bd0"],
  ["Pink", 325, "#d357a0"],
];
GR_HUES.forEach(([n], i) => {
  gp("ch" + i, T("{1}, hue", T(n)), -45, 45, 0, deg, 1);
  gp("cs" + i, T("{1}, strength", T(n)), -1, 1, 0, sgn);
  gp("cl" + i, T("{1}, light", T(n)), -1, 1, 0, sgn);
});
"rgb"
  .split("")
  .forEach((o, i) =>
    "rgb"
      .split("")
      .forEach((s, j) =>
        gp(
          "x" + o + s,
          T("{1} from {2}", T(["Red", "Green", "Blue"][i]), T(["red", "green", "blue"][j])),
          -2,
          2,
          i === j ? 1 : 0,
          pct,
          0.01,
          [-1, 2],
        ),
      ),
  );
gp("sh", "Shadows take", 0, 360, 200, deg, 1);
gp("ss", "How much", 0, 1, 0);
gp("hh", "Lights take", 0, 360, 40, deg, 1);
gp("hs", "How much", 0, 1, 0);
gp("w_x", "Left, right", -0.5, 1.5, 0.5, pct, 0.005, [0, 1]);
gp("w_y", "Up, down", -0.5, 1.5, 0.5, pct, 0.005, [0, 1]);
gp("w_w", "Width", 0.02, 3, 0.5, pct, 0.01, [0.02, 1.5]);
gp("w_h", "Height", 0.02, 4, 0.5, pct, 0.01, [0.02, 2]);
gp("w_rot", "Turn", -180, 180, 0, deg, 1);
gp("w_soft", "Soft edge", 0, 1, 0.2);

/* ── The maths ── */
const grLum = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722,
  TH = [90, 210, 330].map((d) => (d * Math.PI) / 180);
/** A wheel's push as red, green and blue that add up to nothing, and back again. */
const wheelRGB = (x, y) => TH.map((t) => x * Math.cos(t) + y * Math.sin(t)),
  wheelXY = (v) => {
    const m = (v[0] + v[1] + v[2]) / 3;
    return [
      (2 / 3) * v.reduce((s, q, i) => s + (q - m) * Math.cos(TH[i]), 0),
      (2 / 3) * v.reduce((s, q, i) => s + (q - m) * Math.sin(TH[i]), 0),
      m,
    ];
  };
/** A smooth line through points that never overshoots them. */
function toneLine(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0]),
    n = p.length;
  if (n < 2) return () => p[0]?.[1] ?? 0;
  const d = [],
    m = [];
  for (let i = 0; i < n - 1; i++)
    d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-4, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++)
    m.push(
      i === 0
        ? d[0]
        : i === n - 1
          ? d[n - 2]
          : d[i - 1] * d[i] <= 0
            ? 0
            : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]),
    );
  return (x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (p[i + 1][0] < x) i++;
    const h = p[i + 1][0] - p[i][0],
      t = (x - p[i][0]) / h,
      t2 = t * t,
      t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * p[i][1] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * p[i + 1][1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}
const roundLine = (p) =>
    toneLine([...p.map(([x, y]) => [x - 1, y]), ...p, ...p.map(([x, y]) => [x + 1, y])]),
  table = (f) => {
    const a = new Float32Array(1025);
    for (let i = 0; i < 1025; i++) a[i] = f(i / 1024);
    return a;
  },
  pickT = (t, x) => t[(clamp(x, 0, 1) * 1024 + 0.5) | 0];
/** What the camera recorded, turned into a normal picture. Formulas are the makers' published ones, then shown with the usual screen curve. */
const show709 = (l) => Math.pow(clamp(l / (1 + Math.max(0, l - 0.8) * 0.5), 0, 1.2), 1 / 2.2),
  CAMERA = {
    none: ["Normal picture", null],
    slog3: [
      "Sony S-Log3",
      (x) =>
        x >= 171.2102946929 / 1023
          ? Math.pow(10, (x * 1023 - 420) / 261.5) * 0.19 - 0.01
          : ((x * 1023 - 95) * 0.01125) / (171.2102946929 - 95),
    ],
    vlog: [
      "Panasonic V-Log",
      (x) => (x < 0.181 ? (x - 0.125) / 5.6 : Math.pow(10, (x - 0.598206) / 0.241514) - 0.00873),
    ],
    logc: [
      "ARRI LogC3",
      (x) =>
        x > 0.1496582
          ? (Math.pow(10, (x - 0.385537) / 0.2471896) - 0.052272) / 5.555556
          : (x - 0.092809) / 5.367655,
    ],
    hlg: [
      "Phone HDR, HLG",
      (x) => {
        const e =
          x <= 0.5 ? (x * x) / 3 : (Math.exp((x - 0.55991073) / 0.17883277) + 0.28466892) / 12;
        return e * 2.6;
      },
    ],
  };
const CUBES = {};
/** One step as a 33 by 33 by 33 table. Settings left alone cost nothing. */
function bakeNode(n) {
  const v = (k) => n[k] ?? PARAM["grade." + k].base,
    on = (...k) => k.some((q) => n[q] != null && n[q] !== PARAM["grade." + q].base),
    out = new Float32Array(33 * 33 * 33 * 4);
  const cam = CAMERA[n.cam]?.[1],
    expo = Math.pow(2, v("exp")),
    warm = v("warm"),
    tint = v("tint"),
    bal = [1 + warm * 0.32 + tint * 0.1, 1 - tint * 0.2, 1 - warm * 0.36 + tint * 0.1],
    bl = grLum(...bal),
    con = v("con"),
    slope = con >= 0 ? 1 + con * 1.6 : 1 + con * 0.8,
    piv = v("piv");
  const W = Object.fromEntries(
      [...GR_WHEELS, ...GR_ZONES].map(([k]) => {
        const c = wheelRGB(v(k + "x"), v(k + "y")),
          l = v(k + "l");
        return [k, c.map((q) => [l, q])];
      }),
    ),
    lift = W.l.map(([l, c]) => l * 0.3 + c * 0.2),
    gain = W.h.map(([l, c]) => Math.max(0, 1 + l * 0.8 + c * 0.5)),
    gam = W.m.map(([l, c]) => 1 / Math.max(0.15, 1 + l * 0.9 + c * 0.55)),
    off = W.o.map(([l, c]) => l * 0.35 + c * 0.22),
    prim = on("lx", "ly", "ll", "mx", "my", "ml", "hx", "hy", "hl", "ox", "oy", "ol"),
    zone = on("ax", "ay", "al", "bx", "by", "bl", "cx", "cy", "cl"),
    zlo = v("zlo"),
    zhi = Math.max(zlo + 0.05, v("zhi"));
  const tone = on("high", "shad", "white", "black"),
    T = {
      c: n.curve && table(toneLine(n.curve)),
      r: n.curveR && table(toneLine(n.curveR)),
      g: n.curveG && table(toneLine(n.curveG)),
      b: n.curveB && table(toneLine(n.curveB)),
    },
    H = {
      h: n.hvh?.length && table(roundLine(n.hvh)),
      s: n.hvs?.length && table(roundLine(n.hvs)),
      l: n.hvl?.length && table(roundLine(n.hvl)),
      ls: n.lvs?.length && table(toneLine(n.lvs)),
      ss: n.svs?.length && table(toneLine(n.svs)),
    },
    eight = GR_HUES.some((_, i) => on("ch" + i, "cs" + i, "cl" + i)),
    col = eight || H.h || H.s || H.l || H.ls || H.ss,
    mixed = on("xrr", "xrg", "xrb", "xgr", "xgg", "xgb", "xbr", "xbg", "xbb"),
    M = [..."rgb"].map((o) => [..."rgb"].map((s) => v("x" + o + s)));
  const sat = v("sat"),
    vib = v("vib"),
    hue = (v("hue") * Math.PI) / 180,
    split = v("ss") || v("hs"),
    hueRGB = (d) => [0, 120, 240].map((q) => Math.cos(((d - q) * Math.PI) / 180)),
    SH = hueRGB(v("sh")),
    HH = hueRGB(v("hh")),
    fade = v("fade"),
    roll = v("roll"),
    cube = CUBES[n.cube],
    smooth = (a, b, x) => {
      const t = clamp((x - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    };
  let o = 0;
  const x = [0, 0, 0];
  const turn = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a),
      y = grLum(...x),
      u = x[2] - y,
      w = x[0] - y,
      u2 = u * c - w * s,
      w2 = u * s + w * c;
    x[0] = y + w2;
    x[2] = y + u2;
    x[1] = (y - x[0] * 0.2126 - x[2] * 0.0722) / 0.7152;
  };
  for (let B = 0; B < 33; B++)
    for (let G = 0; G < 33; G++)
      for (let R = 0; R < 33; R++) {
        x[0] = R / 32;
        x[1] = G / 32;
        x[2] = B / 32;
        if (cam) for (let i = 0; i < 3; i++) x[i] = show709(Math.max(0, cam(x[i])));
        if (expo !== 1 || warm || tint)
          for (let i = 0; i < 3; i++) {
            let l = Math.pow(x[i], 2.2) * expo * (bal[i] / bl);
            if (l > 0.8)
              l =
                0.8 +
                0.2 *
                  (1 - Math.exp(-(l - 0.8) / (expo > 1 ? 0.6 : 0.2))) *
                  (1 /
                    (1 -
                      Math.exp(
                        -(expo * 1.3 - 0.8 > 0.05 ? expo * 1.3 - 0.8 : 0.05) /
                          (expo > 1 ? 0.6 : 0.2),
                      )));
            x[i] = Math.pow(Math.max(0, l), 1 / 2.2);
          }
        if (tone) {
          const y = clamp(grLum(...x), 0, 1),
            d =
              v("shad") * 0.5 * y * Math.pow(1 - y, 2.4) * 3 +
              v("high") * 0.45 * Math.pow(y, 2.2) * (1 - y * 0.55) +
              v("black") * 0.16 * Math.pow(1 - y, 5) +
              v("white") * 0.24 * Math.pow(y, 5),
            k = y > 0.02 ? (y + d) / y : 1;
          for (let i = 0; i < 3; i++)
            x[i] = y > 0.02 ? x[i] + d * 0.4 + (x[i] * k - x[i]) * 0.6 : x[i] + d;
        }
        if (con)
          for (let i = 0; i < 3; i++) {
            const q = clamp(x[i], 0, 1);
            if (con > 0) {
              const a =
                q < piv
                  ? piv * Math.pow(q / piv, slope)
                  : 1 - (1 - piv) * Math.pow((1 - q) / (1 - piv), slope);
              x[i] = a;
            } else x[i] = piv + (q - piv) * slope;
          }
        if (prim)
          for (let i = 0; i < 3; i++)
            x[i] = Math.pow(Math.max(0, x[i] * gain[i] + lift[i] * (1 - x[i])), gam[i]) + off[i];
        if (zone) {
          const y = clamp(grLum(...x), 0, 1),
            a = 1 - smooth(zlo * 0.35, zlo * 1.25, y),
            c = smooth(zhi - (1 - zhi) * 0.35, Math.min(1, zhi + (1 - zhi) * 0.8), y),
            b = Math.max(0, 1 - a - c);
          for (let i = 0; i < 3; i++)
            x[i] +=
              a * (W.a[i][0] * 0.3 + W.a[i][1] * 0.24) * (0.35 + y) +
              b * (W.b[i][0] * 0.3 + W.b[i][1] * 0.24) +
              c * (W.c[i][0] * 0.3 + W.c[i][1] * 0.24);
        }
        if (T.c) for (let i = 0; i < 3; i++) x[i] = pickT(T.c, x[i]);
        if (T.r) x[0] = pickT(T.r, x[0]);
        if (T.g) x[1] = pickT(T.g, x[1]);
        if (T.b) x[2] = pickT(T.b, x[2]);
        if (mixed) {
          const [r, g, b] = x;
          for (let i = 0; i < 3; i++) x[i] = r * M[i][0] + g * M[i][1] + b * M[i][2];
        }
        if (hue) turn(hue);
        if (col) {
          const mx = Math.max(...x),
            mn = Math.min(...x),
            c = mx - mn,
            y = grLum(...x);
          if (c > 1e-4) {
            let h =
              mx === x[0]
                ? ((x[1] - x[2]) / c + 6) % 6
                : mx === x[1]
                  ? (x[2] - x[0]) / c + 2
                  : (x[0] - x[1]) / c + 4;
            h /= 6;
            const s = c / Math.max(mx, 1e-4),
              str = Math.min(1, s * 3);
            let dh = H.h ? pickT(H.h, h) * 0.5 : 0,
              ds = H.s ? pickT(H.s, h) : 0,
              dl = H.l ? pickT(H.l, h) * 0.5 : 0;
            if (eight) {
              const d = h * 360;
              for (let i = 0; i < 8; i++) {
                const a = GR_HUES[i][1],
                  p = (a - GR_HUES[(i + 7) % 8][1] + 360) % 360,
                  nx = (GR_HUES[(i + 1) % 8][1] - a + 360) % 360;
                let q = ((d - a + 540) % 360) - 180;
                const w = q < 0 ? Math.max(0, 1 + q / p) : Math.max(0, 1 - q / nx);
                if (w) {
                  dh += (v("ch" + i) / 360) * w;
                  ds += v("cs" + i) * w;
                  dl += v("cl" + i) * 0.5 * w;
                }
              }
            }
            if (dh) turn(-dh * Math.PI * 2 * Math.min(1, str));
            let k = 1 + (ds > 0 ? ds * 1.2 : ds);
            if (H.ls) k *= 1 + pickT(H.ls, y);
            if (H.ss) k *= 1 + pickT(H.ss, s);
            k = Math.max(0, k);
            const l = dl * str;
            for (let i = 0; i < 3; i++) x[i] = y + (x[i] - y) * k + l * (l > 0 ? 1 - y : y);
          }
        }
        if (sat !== 1 || vib) {
          const y = grLum(...x),
            c = Math.max(...x) - Math.min(...x),
            k = Math.max(
              0,
              sat * (1 + vib * (vib > 0 ? Math.pow(1 - clamp(c, 0, 1), 2) : 1 - clamp(c, 0, 1))),
            );
          for (let i = 0; i < 3; i++) x[i] = y + (x[i] - y) * k;
        }
        if (n.bw) {
          const y = grLum(...x);
          x[0] = x[1] = x[2] = y;
        }
        if (split) {
          const y = clamp(grLum(...x), 0, 1),
            a = v("ss") * 0.2 * (1 - y) * (1 - y) * Math.min(1, y * 4 + 0.35),
            b = v("hs") * 0.2 * y * y * Math.min(1, (1 - y) * 5 + 0.1);
          for (let i = 0; i < 3; i++) x[i] += SH[i] * a + HH[i] * b;
        }
        if (roll)
          for (let i = 0; i < 3; i++) {
            const q = Math.max(0, x[i]),
              f =
                ((0.965 * (1 - Math.exp(-q * 2.35))) / (1 - Math.exp(-2.35))) * 0.45 +
                0.55 * (q * q * (3 - 2 * Math.min(q, 1)));
            x[i] = lerp(q, f, roll);
          }
        if (fade) for (let i = 0; i < 3; i++) x[i] = lerp(x[i], 0.11 + x[i] * 0.83, fade);
        if (cube) {
          const c = readCube(cube, x);
          x[0] = c[0];
          x[1] = c[1];
          x[2] = c[2];
        }
        out[o++] = clamp(x[0], 0, 1);
        out[o++] = clamp(x[1], 0, 1);
        out[o++] = clamp(x[2], 0, 1);
        out[o++] = 1;
      }
  return out;
}
const mixTable = (d, N, ch, r, g, b) => {
    const q = [r, g, b].map((v) => clamp(v, 0, 1) * (N - 1)),
      i = q.map((v) => Math.min(N - 2, v | 0)),
      f = q.map((v, k) => v - i[k]),
      out = [0, 0, 0];
    for (let k = 0; k < 8; k++) {
      const a = k & 1,
        e = (k >> 1) & 1,
        c = k >> 2,
        w = (a ? f[0] : 1 - f[0]) * (e ? f[1] : 1 - f[1]) * (c ? f[2] : 1 - f[2]);
      if (!w) continue;
      const p = ((i[2] + c) * N * N + (i[1] + e) * N + i[0] + a) * ch;
      out[0] += d[p] * w;
      out[1] += d[p + 1] * w;
      out[2] += d[p + 2] * w;
    }
    return out;
  },
  readCube = (c, x) => mixTable(c.d, c.n, 3, ...x);

/* ── Commands ── */
const gradeItem = (q) => {
    const a = q?.id
      ? item(q.id)
      : selected() && isPicture(selected())
        ? selected()
        : selected()?.kind === "adjust"
          ? selected()
          : shotAt(S.t);
    if (!a || !(isPicture(a) || a.kind === "adjust"))
      throw new Error(T("Put the playhead on a shot first"));
    return a;
  },
  stepOf = (a, n) => {
    const g = gradeNode(a, true);
    if (n == null) return g;
    if (!a.grade.nodes[n]) throw new Error(T("No colour step {1}", T(n)));
    return a.grade.nodes[n];
  };
const gradeCopy = (g) => {
  const c = JSON.parse(JSON.stringify(g));
  for (const n of c.nodes) n.id = uid++;
  return c;
};
cmd(
  "grade.set",
  "Change the colour of a shot. Settings: " +
    Object.keys(PARAM)
      .filter((k) => k.startsWith("grade."))
      .map((k) => k.slice(6))
      .join(", ") +
    "; curve, curveR, curveG, curveB: lists of [0..1, 0..1]; hvh, hvs, hvl (hue against hue, strength, light), lvs, svs: lists of [0..1, -1..1]; bw true; cam " +
    Object.keys(CAMERA).join(", "),
  { id: "s? item", step: "n? colour step, from 0", set: "o settings" },
  (q) => {
    const a = gradeItem(q),
      n = stepOf(a, q.step);
    for (const [k, v] of Object.entries(q.set)) {
      const m = PARAM["grade." + k];
      if (!m && !/^(curve[RGB]?|hv[hsl]|lvs|svs|bw|cam|name|on|cube)$/.test(k))
        throw new Error(T("No colour setting called {1}", T(k)));
      n[k] = m ? clamp(+v, m.min, m.max) : v;
    }
    return a;
  },
  { quiet: true },
);
cmd(
  "grade.step",
  "Add a colour step after the picked one",
  { id: "s? item", name: "s?" },
  (q) => {
    const a = gradeItem(q);
    gradeNode(a, true);
    const n = { ...GRADE.fresh(), name: q?.name || T("Step {1}", a.grade.nodes.length + 1) };
    a.grade.nodes.splice(a.grade.pick + 1, 0, n);
    a.grade.pick++;
    return a;
  },
  { menu: "Clip", key: "alt+s" },
);
cmd(
  "grade.pick",
  "Work on another colour step",
  { id: "s? item", step: "n" },
  (q) => {
    const a = gradeItem(q);
    a.grade.pick = clamp(q.step, 0, a.grade.nodes.length - 1);
    return a;
  },
  { quiet: true },
);
cmd("grade.drop", "Take a colour step away", { id: "s? item", step: "n?" }, (q) => {
  const a = gradeItem(q);
  if (!a.grade) return a;
  const i = q?.step ?? a.grade.pick;
  a.grade.nodes.splice(i, 1);
  if (!a.grade.nodes.length) a.grade = null;
  else a.grade.pick = clamp(i - 1, 0, a.grade.nodes.length - 1);
  return a;
});
cmd(
  "grade.off",
  "Switch the colour of a shot off, or on again",
  { id: "s? item", step: "n? only this step" },
  (q) => {
    const a = gradeItem(q);
    if (!a.grade) return a;
    if (q?.step != null) {
      const n = a.grade.nodes[q.step];
      n.on = n.on === false;
    } else a.grade.on = !a.grade.on;
    return a;
  },
  { key: "shift+d" },
);
cmd("grade.reset", "Take all colour off", { id: "s? item" }, (q) => {
  const a = gradeItem(q);
  a.grade = null;
  for (const k in a.keys) if (k.startsWith("grade.")) delete a.keys[k];
  return a;
});
cmd("grade.all", "Use this shot's colour on every shot", { id: "s? item" }, (q) => {
  const a = gradeItem(q);
  if (!a.grade) throw new Error(T("This shot has no colour yet"));
  for (const i of S.items) if (isPicture(i) && i !== a) i.grade = gradeCopy(a.grade);
  return a;
});
cmd(
  "grade.over",
  "Colour the whole video at once, with one layer over everything",
  {},
  () => {
    const d = length(),
      n = make("adjust", freeTrack("video", 0, d), 0, d, { name: "Whole video" });
    n.grade = { on: true, pick: 0, nodes: [GRADE.fresh()] };
    S.sel = [n.id];
    return n;
  },
  { menu: "Clip" },
);
cmd(
  "look.set",
  "Give a shot a ready look",
  { look: "s look id", id: "s? item", amount: "n? 0 to 1", all: "b? every shot" },
  (q) => {
    const d = LOOKS[q.look];
    if (!d) throw new Error(T("No look called {1}", T(q.look)));
    const a = gradeItem(q);
    for (const i of q.all ? S.items.filter(isPicture) : [a]) {
      i.grade ??= { on: true, pick: 0, nodes: [GRADE.fresh()] };
      const had = i.grade.nodes.findIndex((n) => n.look),
        n = {
          ...JSON.parse(JSON.stringify(d.node)),
          id: had >= 0 ? i.grade.nodes[had].id : uid++,
          name: d.name,
          look: d.id,
          on: true,
          amount: q.amount ?? i.grade.nodes[had]?.amount ?? d.amount ?? 1,
        };
      if (had >= 0) i.grade.nodes[had] = n;
      else i.grade.nodes.push(n);
      i.grade.pick = i.grade.nodes.indexOf(n);
    }
    return a;
  },
);
cmd("look.off", "Take the ready look off", { id: "s? item" }, (q) => {
  const a = gradeItem(q);
  if (a.grade) {
    a.grade.nodes = a.grade.nodes.filter((n) => !n.look);
    a.grade.pick = 0;
    if (!a.grade.nodes.length) a.grade = null;
  }
  return a;
});
/** Measured facts of a shot as filmed: how dark, how bright, which way its greys lean. From the strip of stills. */
function facts(a) {
  const m = src(a.src);
  if (!m?.strip) return null;
  const s = m.strip,
    c = document.createElement("canvas");
  c.width = 60;
  c.height = 60;
  const g = c.getContext("2d", { willReadFrequently: true }),
    px = [];
  for (const k of [0.15, 0.5, 0.85]) {
    const f = clamp(Math.floor(fileTime(a, a.dur * k) / s.step), 0, s.n - 1);
    g.drawImage(s.img, f * s.tw, 0, s.tw, s.img.height, 0, 0, 60, 60);
    const d = g.getImageData(0, 0, 60, 60).data;
    for (let i = 0; i < d.length; i += 4) px.push([d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]);
  }
  return px;
}
const spread = (px) => {
    const f = (i) => {
      const v = px.map((p) => p[i]),
        m = v.reduce((a, b) => a + b, 0) / v.length;
      return [m, Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length)];
    };
    return [f(0), f(1), f(2)];
  },
  throughGrade = (px, g) => {
    if (!g?.on) return px;
    for (const n of g.nodes)
      if (n.on !== false && !n.qual?.on && !n.win?.on) {
        const t = bakeNode(n),
          k = n.amount ?? 1;
        px = px.map((p) => mixTable(t, 33, 4, ...p).map((v, i) => lerp(p[i], v, k)));
      }
    return px;
  };
/** Writes "red, green and blue each times A plus B" as the shadows and bright wheels. */
const asWheels = (n, A, B) => {
  const [lx, ly, ll] = wheelXY(B.map((b) => b)),
    G = A.map((a, i) => a + B[i] - 1),
    [hx, hy, hl] = wheelXY(G);
  Object.assign(n, {
    lx: lx / 0.2,
    ly: ly / 0.2,
    ll: ll / 0.3,
    hx: hx / 0.5,
    hy: hy / 0.5,
    hl: hl / 0.8,
  });
  for (const k of ["lx", "ly", "ll", "hx", "hy", "hl"]) n[k] = clamp(+n[k].toFixed(3), -1, 1);
};
cmd(
  "grade.auto",
  "Put light and greys right by measuring the shot",
  { id: "s? item" },
  (q) => {
    const a = gradeItem(q),
      px = facts(a);
    if (!px) throw new Error(T("This can't be measured"));
    const y = px.map((p) => grLum(...p)).sort((m, n) => m - n),
      at = (k) => y[Math.floor(y.length * k)],
      b0 = at(0.01),
      w0 = at(0.985),
      grey = px.filter((p) => {
        const M = Math.max(...p),
          m = Math.min(...p);
        return M > 0.2 && M < 0.92 && (M - m) / M < 0.22;
      }),
      n = stepOf(a, 0),
      A = clamp(0.92 / Math.max(0.2, w0 - b0), 0.85, 1.5),
      B = clamp(0.025 - b0 * A, -0.2, 0.12);
    let bal = [0, 0, 0];
    if (grey.length > px.length * 0.04) {
      const s = spread(grey),
        m = (s[0][0] + s[1][0] + s[2][0]) / 3;
      bal = s.map((v) => clamp((m - v[0]) * 0.75, -0.07, 0.07));
    }
    asWheels(
      n,
      bal.map((v) => A + v),
      [B, B, B],
    );
    const mid = at(0.5) * A + B;
    n.ml = clamp(
      (Math.log(Math.max(0.05, mid)) / Math.log(clamp(mid * 0.5 + 0.22, 0.3, 0.6)) - 1) / 0.9,
      -0.35,
      0.45,
    );
    return a;
  },
  { key: "ctrl+alt+a", menu: "Clip" },
);
cmd(
  "grade.match",
  "Make a shot look like another one, by measuring both",
  { id: "s? the shot to change", like: "s? the shot to follow; the one before when left out" },
  (q) => {
    const a = gradeItem(q),
      L = on(a.tr).filter(isPicture),
      b = q?.like ? item(q.like) : L[L.indexOf(a) - 1] || L[L.indexOf(a) + 1];
    if (!b) throw new Error(T("There's no other shot to follow"));
    const p = facts(a),
      r = facts(b);
    if (!p || !r) throw new Error(T("This can't be measured"));
    const s = spread(p),
      t = spread(
        throughGrade(
          r,
          b.grade ? { ...b.grade, nodes: b.grade.nodes.filter((n) => !n.look) } : null,
        ),
      ),
      A = s.map((v, i) => clamp(t[i][1] / Math.max(0.03, v[1]), 0.7, 1.45)),
      mA = (A[0] + A[1] + A[2]) / 3,
      AA = A.map((v) => lerp(mA, v, 0.5)),
      B = AA.map((k, i) => clamp(t[i][0] - s[i][0] * k, -0.25, 0.25)),
      look = b.grade?.nodes.find((n) => n.look);
    const n = { ...GRADE.fresh(), name: "Match" };
    asWheels(n, AA, B);
    a.grade = {
      on: true,
      pick: 0,
      nodes: [n, ...(look ? [{ ...JSON.parse(JSON.stringify(look)), id: uid++ }] : [])],
    };
    return a;
  },
  { menu: "Clip" },
);
cmd("grade.matchAll", "Match every shot to this one", { id: "s? item" }, (q) => {
  const a = gradeItem(q);
  for (const i of on(mainTrack().id))
    if (i !== a && isPicture(i)) call("grade.match", { id: i.id, like: a.id });
  return a;
});
cmd(
  "grade.select",
  "Change only one colour, such as skin or the product",
  { id: "s? item", set: "o h0, h1 (hue 0..1), s0, s1, l0, l1, soft, inv, show, on" },
  (q) => {
    const n = stepOf(gradeItem(q));
    n.qual = {
      on: true,
      h0: 0,
      h1: 1,
      s0: 0,
      s1: 1,
      l0: 0,
      l1: 1,
      soft: 0.06,
      inv: false,
      show: false,
      ...n.qual,
      ...q.set,
    };
    return gradeItem(q);
  },
  { quiet: true },
);
cmd(
  "grade.window",
  "Change only one area",
  {
    id: "s? item",
    shape: "s? ellipse, box, line or off",
    inv: "b?",
    set: "o? w_x, w_y, w_w, w_h (0..1 of the frame), w_rot, w_soft",
  },
  (q) => {
    const n = stepOf(gradeItem(q));
    if (q.shape === "off") n.win = null;
    else
      n.win = {
        on: true,
        inv: false,
        ...n.win,
        ...(q.shape ? { shape: q.shape } : {}),
        ...(q.inv != null ? { inv: q.inv } : {}),
      };
    if (n.win) n.win.shape ??= "ellipse";
    Object.assign(n, q.set || {});
    return gradeItem(q);
  },
  { quiet: true },
);
cmd(
  "view.compare",
  "Show before and after side by side",
  {},
  () => void (S.compare = S.compare == null ? 0.5 : null),
  { key: "shift+c", menu: "View", quiet: true },
);

/* ── Ready looks. Each is one step, so it can be opened and changed like anything else. ── */
const S1 = (k) => [
    [0, 0],
    [0.25, 0.25 - k * 0.07],
    [0.75, 0.75 + k * 0.06],
    [1, 1],
  ],
  FADED = (lo, hi = 0.96) => [
    [0, lo],
    [0.25, 0.24 + lo * 0.45],
    [0.75, 0.76],
    [1, hi],
  ];
for (const [id, name, cat, sub, node] of [
  [
    "clean",
    "Clean",
    "Everyday",
    "Clear, true colours",
    { con: 0.14, white: 0.15, sat: 1.06, vib: 0.1 },
  ],
  [
    "bright",
    "Bright shop",
    "Everyday",
    "Light and open",
    { exp: 0.22, shad: 0.35, con: 0.06, sat: 1.05, warm: 0.04 },
  ],
  [
    "crisp",
    "Crisp",
    "Everyday",
    "More bite and detail",
    { con: 0.24, clar: 0.25, sharp: 0.2, black: -0.2 },
  ],
  [
    "soft",
    "Soft day",
    "Everyday",
    "Low contrast, gentle",
    { con: -0.16, high: -0.2, shad: 0.25, sat: 0.94, warm: 0.05, clar: -0.15 },
  ],
  ["rich", "Rich", "Everyday", "Deep and full", { con: 0.2, sat: 1.18, black: -0.25, vib: 0.15 }],
  [
    "phonefix",
    "Phone fix",
    "Everyday",
    "Calms harsh phone light",
    { high: -0.45, shad: 0.3, con: 0.05, sat: 0.96, tint: 0.03 },
  ],
  [
    "golden",
    "Golden hour",
    "Warm",
    "Low evening sun",
    { warm: 0.28, curve: S1(0.5), hx: -0.09, hy: 0.12, cs5: -0.25, sat: 1.04 },
  ],
  [
    "honey",
    "Honey",
    "Warm",
    "Amber lights, soft blacks",
    { warm: 0.2, ss: 0.15, sh: 20, hs: 0.5, hh: 42, fade: 0.25 },
  ],
  [
    "bakery",
    "Bakery",
    "Warm",
    "Crusts, wood, coffee",
    { warm: 0.16, cs1: 0.3, cl1: 0.08, cs2: 0.15, cs5: -0.4, con: 0.12 },
  ],
  [
    "terracotta",
    "Terracotta",
    "Warm",
    "Clay reds, dusty skies",
    { warm: 0.14, ch0: 10, cs0: 0.1, ch5: -18, cs5: -0.35, ch3: -25, cs3: -0.3, fade: 0.18 },
  ],
  [
    "sunday",
    "Sunday",
    "Warm",
    "Milky and calm",
    { warm: 0.12, curve: FADED(0.07), sat: 0.88, high: -0.15 },
  ],
  [
    "candle",
    "Candle light",
    "Warm",
    "Dark, close, orange",
    { exp: -0.25, warm: 0.36, con: 0.18, cs5: -0.6, roll: 0.3 },
  ],
  [
    "north",
    "North light",
    "Cool",
    "Clean daylight blue",
    { warm: -0.16, con: 0.1, white: 0.1, sat: 0.94 },
  ],
  ["steel", "Steel", "Cool", "Grey-blue, strict", { warm: -0.2, sat: 0.62, con: 0.24, clar: 0.2 }],
  [
    "mist",
    "Mist",
    "Cool",
    "Pale and quiet",
    { warm: -0.1, curve: FADED(0.1, 0.93), sat: 0.75, clar: -0.2 },
  ],
  [
    "pool",
    "Pool",
    "Cool",
    "Turquoise water",
    { ch5: -16, cs5: 0.25, cs4: 0.3, warm: -0.06, exp: 0.1, con: 0.1 },
  ],
  [
    "night",
    "Blue night",
    "Cool",
    "Evening from daylight",
    { exp: -0.6, warm: -0.34, con: 0.2, ss: 0.45, sh: 220, sat: 0.8 },
  ],
  [
    "winter",
    "Winter",
    "Cool",
    "White snow, blue shade",
    { ss: 0.4, sh: 215, white: 0.25, exp: 0.12, sat: 0.84 },
  ],
  [
    "tealorange",
    "Teal and orange",
    "Cinema",
    "Skin warm, shade teal",
    { ss: 0.5, sh: 190, hs: 0.35, hh: 35, con: 0.18, cs1: 0.12, sat: 1.03 },
  ],
  [
    "thriller",
    "Thriller",
    "Cinema",
    "Green-grey shade",
    { ss: 0.4, sh: 150, sat: 0.72, con: 0.28, exp: -0.12, high: -0.15 },
  ],
  [
    "epic",
    "Wide screen",
    "Cinema",
    "Strong, rolled lights",
    { roll: 0.6, con: 0.16, sat: 0.95, ss: 0.25, sh: 205, clar: 0.1 },
  ],
  [
    "bleach",
    "Bleach bypass",
    "Cinema",
    "Silver left in the film",
    { sat: 0.42, con: 0.5, high: -0.12, clar: 0.2 },
  ],
  [
    "desert",
    "Desert",
    "Cinema",
    "Bleached yellow heat",
    { warm: 0.26, sat: 0.78, con: 0.22, hs: 0.35, hh: 48, high: 0.15 },
  ],
  [
    "noirc",
    "Dark room",
    "Cinema",
    "Low key, one light",
    { exp: -0.45, con: 0.42, black: -0.3, sat: 0.82, roll: 0.25 },
  ],
  [
    "dawn",
    "Dawn",
    "Cinema",
    "Pink lights, blue shade",
    { ss: 0.35, sh: 228, hs: 0.45, hh: 345, sat: 0.95, fade: 0.1 },
  ],
  [
    "portra",
    "Portrait film",
    "Film",
    "Creamy skin, soft greens",
    {
      roll: 0.45,
      warm: 0.06,
      ch3: -14,
      cs3: -0.3,
      cl1: 0.08,
      sat: 0.95,
      curveB: FADED(0.04, 0.97),
    },
  ],
  [
    "slide",
    "Slide film",
    "Film",
    "Deep blue, hard black",
    { con: 0.34, sat: 1.25, cl5: -0.15, black: -0.3 },
  ],
  [
    "cinefilm",
    "Cinema print",
    "Film",
    "Print blacks, warm lights",
    {
      roll: 0.8,
      curveR: S1(0.35),
      curveB: [
        [0, 0.03],
        [0.5, 0.48],
        [1, 0.94],
      ],
      sat: 0.96,
    },
  ],
  [
    "instant",
    "Instant photo",
    "Film",
    "Faded green, warm whites",
    {
      curveR: [
        [0, 0.05],
        [0.5, 0.54],
        [1, 0.97],
      ],
      curveG: [
        [0, 0.06],
        [0.5, 0.52],
        [1, 0.95],
      ],
      curveB: [
        [0, 0.12],
        [0.5, 0.47],
        [1, 0.83],
      ],
      sat: 0.84,
    },
  ],
  [
    "expired",
    "Expired roll",
    "Film",
    "Magenta shade, weak blacks",
    {
      curveG: [
        [0, 0.02],
        [0.5, 0.46],
        [1, 0.95],
      ],
      curveB: [
        [0, 0.15],
        [0.5, 0.5],
        [1, 0.86],
      ],
      fade: 0.35,
      sat: 0.9,
    },
  ],
  [
    "ninety",
    "Nineties print",
    "Film",
    "Flash and punch",
    {
      con: 0.22,
      curveR: S1(0.5),
      curveB: [
        [0, 0.07],
        [0.5, 0.46],
        [1, 0.92],
      ],
      sat: 1.08,
      high: 0.12,
    },
  ],
  [
    "super8",
    "Home film",
    "Film",
    "Yellow, soft, old",
    { warm: 0.22, curve: FADED(0.09, 0.92), ch3: -20, sat: 0.86, clar: -0.3 },
  ],
  ["bw", "Black and white", "Black and white", "Even greys", { bw: true, con: 0.12 }],
  [
    "noir",
    "Noir",
    "Black and white",
    "Hard light",
    { bw: true, con: 0.55, black: -0.25, clar: 0.2 },
  ],
  [
    "silver",
    "Silver",
    "Black and white",
    "Long soft greys",
    { bw: true, curve: FADED(0.06, 0.95), con: -0.05 },
  ],
  [
    "redbw",
    "Red filter",
    "Black and white",
    "Dark sky, bright skin",
    {
      xrr: 1.1,
      xrg: 0.1,
      xrb: -0.2,
      xgr: 1.1,
      xgg: 0.1,
      xgb: -0.2,
      xbr: 1.1,
      xbg: 0.1,
      xbb: -0.2,
      con: 0.15,
    },
  ],
  [
    "sepia",
    "Sepia",
    "Black and white",
    "Brown print",
    { bw: true, ss: 0.55, sh: 28, hs: 0.35, hh: 40, con: 0.08 },
  ],
  [
    "cyan",
    "Blueprint",
    "Black and white",
    "Deep blue print",
    { bw: true, ss: 0.9, sh: 215, hs: 0.5, hh: 200, con: 0.2 },
  ],
  [
    "food",
    "Food",
    "For products",
    "Reds and greens alive",
    { cs0: 0.2, cs1: 0.22, cs3: 0.18, warm: 0.08, exp: 0.1, clar: 0.12 },
  ],
  [
    "skin",
    "Skin and beauty",
    "For products",
    "Even, light skin",
    { cl1: 0.16, cs0: -0.18, ch0: 6, clar: -0.28, exp: 0.12, con: -0.03 },
  ],
  [
    "fashion",
    "Fashion",
    "For products",
    "Cool whites, flat shade",
    { warm: -0.05, sat: 0.8, curve: FADED(0.04), con: 0.14 },
  ],
  [
    "metal",
    "Metal and tools",
    "For products",
    "Hard edges, grey-blue",
    { clar: 0.45, sat: 0.74, warm: -0.1, con: 0.2 },
  ],
  [
    "white",
    "White table",
    "For products",
    "Whites really white",
    { white: 0.5, exp: 0.25, high: 0.25, sat: 1.04, black: -0.1 },
  ],
  [
    "green",
    "Plants",
    "For products",
    "Leaves deep and clean",
    { ch3: 10, cs3: 0.25, cl3: -0.14, cs2: -0.15, con: 0.1 },
  ],
  [
    "home",
    "Home",
    "For products",
    "Wood warm, walls clean",
    { cs1: 0.14, warm: 0.07, shad: 0.25, white: 0.15, cs5: -0.2 },
  ],
  ["pop", "Pop", "Bold", "Loud, flat colours", { sat: 1.5, con: 0.22, shad: 0.2 }],
  [
    "candy",
    "Candy",
    "Bold",
    "Pink and mint",
    { ch3: 35, cs7: 0.4, cs4: 0.35, ch0: -18, exp: 0.16, curve: FADED(0.05) },
  ],
  ["acid", "Acid", "Bold", "Green lights", { hx: -0.15, hs: 0.6, hh: 95, con: 0.28, sat: 1.2 }],
  [
    "twotone",
    "Red and blue",
    "Bold",
    "Two-colour night",
    { bw: true, ss: 1, sh: 230, hs: 1, hh: 350, con: 0.3 },
  ],
  [
    "only",
    "Only warm colours",
    "Bold",
    "The rest goes grey",
    { cs3: -1, cs4: -1, cs5: -1, cs6: -0.9, cs0: 0.15, cs1: 0.1 },
  ],
  [
    "infra",
    "Infrared",
    "Bold",
    "Leaves turn pink",
    {
      xrr: 0.2,
      xrg: 1,
      xrb: -0.2,
      xgr: 0.6,
      xgg: 0.2,
      xgb: 0.2,
      xbr: 0,
      xbg: 0.2,
      xbb: 0.9,
      sat: 1.1,
    },
  ],
])
  look({ id, name, cat, sub, node });
const grThumbs = new Map();
THUMB.looks = (c, id, k) => {
  const W = c.width,
    H = c.height,
    big = typeof fxFrame === "function" ? fxFrame() : null,
    s = big || sample(192, 120),
    w = s.width,
    h = s.height,
    key1 = id + "|" + (s._id ??= nid("q"));
  let t = grThumbs.get(key1);
  if (!t) {
    const d = s.getContext("2d").getImageData(0, 0, w, h),
      T = bakeNode(LOOKS[id].node),
      o = d.data;
    for (let i = 0; i < o.length; i += 4) {
      const v = mixTable(T, 33, 4, o[i] / 255, o[i + 1] / 255, o[i + 2] / 255);
      o[i] = v[0] * 255;
      o[i + 1] = v[1] * 255;
      o[i + 2] = v[2] * 255;
    }
    t = document.createElement("canvas");
    t.width = w;
    t.height = h;
    t.getContext("2d").putImageData(d, 0, 0);
    grThumbs.set(key1, t);
    if (grThumbs.size > 160) grThumbs.delete(grThumbs.keys().next().value);
  }
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(t, 0, 0, W, H);
  if (big && typeof fxFrames !== "undefined" && ![...fxFrames.values()].some((q) => q.c === big)) {
    clearTimeout(THUMB.looks.late);
    THUMB.looks.late = setTimeout(() => staleThumbs("looks"), 500);
  }
  if (k != null) {
    const x = W * (0.5 - 0.5 * Math.cos(k * Math.PI * 2));
    g.save();
    g.beginPath();
    g.rect(0, 0, x, H);
    g.clip();
    g.drawImage(s, 0, 0, W, H);
    g.restore();
    g.fillStyle = "#fff";
    g.fillRect(x - 1, 0, 2, H);
  }
};
const stills = [],
  grNode = () => {
    const a = (() => {
      try {
        return gradeItem();
      } catch {
        return null;
      }
    })();
    return [a, a?.grade?.nodes[a.grade.pick ?? 0]];
  },
  lookOn = (a) => a?.grade?.nodes.find((n) => n.look);
panel({
  id: "looks",
  name: "Looks",
  icon: I.look,
  where: "left",
  order: 70,
  html() {
    const [a] = grNode(),
      n = lookOn(a);
    return (
      (n
        ? `<div class="lookbar" data-on="${a.id}">${row(a, `grade.${n.id}.amount`, n.name)}<div class="row tight">${btn("Use on every shot", "look.set", { look: n.look, all: true, amount: n.amount })}${btn("Take it off", "look.off")}</div></div>`
        : "") +
      (stills.length
        ? `<h4 class="cap">${T("Kept grades")}</h4><ul class="stills">${stills.map((s, i) => `<li><button data-act="still-use" data-id="${i}" aria-label="${T("Use this grade")}"><img src="${esc(s.pic)}" alt="${T("Kept grade {1}", i + 1)}"></button></li>`).join("")}</ul>`
        : "") +
      shelf("looks", Object.values(LOOKS), {
        act: "look-use",
        on: n?.look,
        find: T("Search {1} looks", Object.keys(LOOKS).length),
        drag: (id) => ({ cmd: "look.set", args: { look: id } }),
      }) +
      `<div class="row pad"><button data-act="cube-in">${T("Add a .cube file")}</button>${btn("Keep this grade", "grade.keep")}</div>`
    );
  },
});
act("look-use", (el) => run("look.set", { look: el.dataset.id }));
act("still-use", (el) => {
  const s = stills[+el.dataset.id],
    a = gradeItem();
  hold(T("Kept grade"));
  a.grade = gradeCopy(s.grade);
  keep();
});
act("cube-in", () => $("#file").click());
cmd(
  "grade.keep",
  "Keep this grade to use again",
  {},
  () => {
    const [a] = grNode();
    if (!a?.grade) throw new Error(T("This shot has no colour yet"));
    roomToKeep();
    const c = document.createElement("canvas");
    c.width = 90;
    c.height = 120;
    const k = Math.max(90 / Pic.canvas.width, 120 / Pic.canvas.height);
    c.getContext("2d").drawImage(
      Pic.canvas,
      (90 - Pic.canvas.width * k) / 2,
      (120 - Pic.canvas.height * k) / 2,
      Pic.canvas.width * k,
      Pic.canvas.height * k,
    );
    stills.unshift({
      pic: c.toDataURL("image/jpeg", 0.8),
      grade: JSON.parse(JSON.stringify(a.grade)),
    });
  },
  { quiet: true, menu: "Clip" },
);
/** Reads a .cube file made by any program. */
function parseCube(text) {
  let n = 0;
  const d = [];
  for (const l of text.split(/\r?\n/)) {
    const p = l.trim();
    if (/^LUT_3D_SIZE/.test(p)) n = +p.split(/\s+/)[1];
    else if (/^LUT_1D/.test(p))
      throw new Error(T("This is a one-line table. ScaleX reads 3D ones"));
    else if (/^[-\d.]/.test(p)) {
      const v = p.split(/\s+/).map(Number);
      if (v.length < 3 || v.some((q) => !isFinite(q))) continue;
      d.push(v[0], v[1], v[2]);
    }
  }
  if (!n || n > 65 || d.length !== n * n * n * 3) throw new Error(T("This .cube file isn't whole"));
  return { n, d: new Float32Array(d) };
}
document.addEventListener("otherfile", async (e) => {
  const f = e.detail;
  if (!/\.cube$/i.test(f.name)) return;
  try {
    const id = "cube" + nid("q"),
      name = f.name.replace(/\.cube$/i, "");
    roomToKeep();
    CUBES[id] = parseCube(await f.text());
    look({
      id,
      name: own(name),
      cat: "Yours",
      sub: T("{1} points", CUBES[id].n),
      node: { cube: id },
    });
    UI.left = "looks";
    UI.shelf.looks && (UI.shelf.looks.cat = "Yours");
    run("look.set", { look: id });
  } catch (q) {
    note(T(q.message));
  }
});
const cubeText = (a) => {
  let t = `TITLE "${nameOf(a)}"\nLUT_3D_SIZE 33\n`;
  const N = a.grade.nodes
    .filter((n) => n.on !== false && !n.qual?.on && !n.win?.on)
    .map((n) => [bakeNode(n), n.amount ?? 1]);
  for (let b = 0; b < 33; b++)
    for (let g = 0; g < 33; g++)
      for (let r = 0; r < 33; r++) {
        let p = [r / 32, g / 32, b / 32];
        for (const [T, k] of N) p = mixTable(T, 33, 4, ...p).map((v, i) => lerp(p[i], v, k));
        t += p.map((v) => v.toFixed(6)).join(" ") + "\n";
      }
  return t;
};
function saveAs(filename, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
cmd(
  "grade.save",
  "Save this grade as a .cube file for other programs",
  {},
  () => {
    const [a] = grNode();
    if (!a?.grade) throw new Error(T("This shot has no colour yet"));
    saveAs(nameOf(a).replace(/[^\w -]/g, "") + ".cube", cubeText(a));
  },
  { menu: "File", quiet: true },
);

/* ── The desk ── */
const gr = {
  left: "wheels",
  mid: "curves",
  chan: "curve",
  eight: 0,
  scopes: ["wave", "vector"],
  dot: null,
  eye: false,
};
const GR_LEFT = [
    ["wheels", "Wheels"],
    ["zones", "Zones"],
    ["eight", "Each colour"],
    ["mix", "Mixer"],
  ],
  GR_MID = [
    ["curves", "Curves"],
    ["select", "One colour"],
    ["window", "One area"],
    ["detail", "Film and detail"],
  ],
  GR_CHAN = [
    ["curve", "All", "#f2f7f4"],
    ["curveR", "R", "#f0685c"],
    ["curveG", "G", "#5fce77"],
    ["curveB", "B", "#6ea2ff"],
    ["hvh", "Hue to hue"],
    ["hvs", "Hue to strength"],
    ["hvl", "Hue to light"],
    ["lvs", "Light to strength"],
    ["svs", "Strength to strength"],
  ],
  GR_SCOPES = [
    ["wave", "Waveform"],
    ["parade", "Parade"],
    ["vector", "Vectorscope"],
    ["histo", "Histogram"],
  ];
const grTabs = (k, L) =>
  `<div class="gtabs" role="tablist">${L.map(([i, n]) => `<button role="tab" data-act="gr-tab" data-id="${k}:${i}" aria-selected="${gr[k] === i}">${T(n)}</button>`).join("")}</div>`;
const wheelsOf = (a, n, L) =>
  `<div class="wheels w${L.length}">${L.map(([k, t, s]) => `<div><b>${T(t)}<small>${T(s)}</small></b><canvas class="wheel" data-wheel="${k}" data-keys="1" tabindex="0" role="slider" aria-label="${T("{1}, colour", T(t))}" aria-valuetext="${["x", "y"].map((q) => sgn(n[k + q] ?? 0)).join(", ")}"></canvas><input type="range" data-path="grade.${n.id}.${k}l" min="-1" max="1" step="0.01" value="${here(a, `grade.${n.id}.${k}l`)}" aria-label="${T("{1}, light", T(t))}"></div>`).join("")}</div>`;
panel({
  id: "colour",
  name: "Colour",
  icon: I.look,
  where: "deck",
  order: 1,
  html() {
    let [a, n] = grNode();
    if (!a)
      return `<div class="empty"><b>${T("Put the playhead on a shot")}</b><p>${T("Its colour opens here.")}</p></div>`;
    const nodes = a.grade?.nodes || [],
      ghost = { id: "new" };
    n ||= ghost;
    const R = (k, name) =>
      n === ghost
        ? `<div class="kr"><label class="sl"><span>${esc(T(name || PARAM["grade." + k].name))}</span><input type="range" data-ghost="${k}" min="${(PARAM["grade." + k].soft || [PARAM["grade." + k].min])[0]}" max="${(PARAM["grade." + k].soft || [0, PARAM["grade." + k].max])[1]}" step="${PARAM["grade." + k].step}" value="${PARAM["grade." + k].base}"></label><output class="num">${PARAM["grade." + k].unit(PARAM["grade." + k].base)}</output></div>`
        : row(a, `grade.${n.id}.${k}`, name);
    const left =
      gr.left === "wheels"
        ? wheelsOf(a, n, GR_WHEELS) +
          `<div class="rows r3">${["exp", "con", "piv", "high", "shad", "white", "black", "warm", "tint", "sat", "vib", "hue"].map((k) => R(k)).join("")}</div>`
        : gr.left === "zones"
          ? wheelsOf(a, n, GR_ZONES) + `<div class="rows r2">${R("zlo") + R("zhi")}</div>`
          : gr.left === "eight"
            ? `<div class="eight">${GR_HUES.map(([t, , c], i) => `<button data-act="gr-eight" data-id="${i}" aria-pressed="${gr.eight === i}"><i style="background:${c}"></i>${T(t)}</button>`).join("")}</div><div class="rows r1">${R("ch" + gr.eight, "Hue") + R("cs" + gr.eight, "Strength") + R("cl" + gr.eight, "Light")}</div>`
            : `<div class="rows r3 mixr">${["r", "g", "b"].map((o) => ["r", "g", "b"].map((s) => R("x" + o + s)).join("")).join("")}</div><div class="row tight"><button class="tog" data-act="gr-bw" aria-pressed="${!!n.bw}">${T("Black and white")}</button></div>`;
    const q = n.qual,
      w = n.win,
      mid =
        gr.mid === "curves"
          ? `<div class="chan">${GR_CHAN.map(([k, t, c]) => `<button data-act="gr-tab" data-id="chan:${k}" aria-pressed="${gr.chan === k}"${c ? ` style="--c:${c}"` : ""} class="${c && k !== "curve" ? "dot" : ""}">${T(t)}</button>`).join("")}<button data-act="gr-flat" class="flat">${T("Straighten")}</button></div><canvas id="tone" tabindex="0" data-keys="1" aria-label="${T("{1} curve. Press to add a point, pull a point out to remove it", T(GR_CHAN.find((c) => c[0] === gr.chan)[1]))}"></canvas>`
          : gr.mid === "select"
            ? `<div class="row tight"><button class="tog" data-act="gr-eye" aria-pressed="${gr.eye}">${gr.eye ? T("Now press the picture") : T("Pick on the picture")}</button><button data-run="grade.select" data-args='{"set":{"h0":0.01,"h1":0.13,"s0":0.12,"s1":0.72,"l0":0.16,"l1":0.95,"soft":0.05}}'>${T("Skin")}</button>${q ? `<button class="tog" data-run="grade.select" data-args="${attr({ set: { show: !q.show } })}" aria-pressed="${!!q.show}">${T("Show what's picked")}</button><button class="tog" data-run="grade.select" data-args="${attr({ set: { inv: !q.inv } })}" aria-pressed="${!!q.inv}">${T("All but this")}</button><button data-run="grade.select" data-args="${attr({ set: { on: !q.on } })}">${q.on ? T("Off") : T("On")}</button>` : ""}</div>${[
                ["h", "Hue"],
                ["s", "Strength"],
                ["l", "Light"],
              ]
                .map(
                  ([k, t]) =>
                    `<div class="qr"><span>${T(t)}</span><canvas data-q="${k}" aria-label="${T("{1}, from and to", T(t))}"></canvas></div>`,
                )
                .join(
                  "",
                )}<div class="qr"><span>${T("Soft edge")}</span><input type="range" data-qsoft min="0" max="0.3" step="0.005" value="${esc(q?.soft ?? 0.06)}"></div>`
            : gr.mid === "window"
              ? `<div class="row tight">${[
                  ["ellipse", "Oval"],
                  ["box", "Box"],
                  ["line", "Half"],
                ]
                  .map(
                    ([k, t]) =>
                      `<button class="tog" data-run="grade.window" data-args="${attr({ shape: k })}" aria-pressed="${w?.shape === k}">${T(t)}</button>`,
                  )
                  .join(
                    "",
                  )}${w ? `<button class="tog" data-run="grade.window" data-args="${attr({ inv: !w.inv })}" aria-pressed="${!!w.inv}">${T("Outside it")}</button>${btn("Follow", "grade.follow")}${btn("Off", "grade.window", { shape: "off" })}` : ""}</div>${w ? `<div class="rows r1">${["w_x", "w_y", "w_w", "w_h", "w_rot", "w_soft"].map((k) => R(k)).join("")}</div>` : `<p class="fact">${T("Colour only a part of the picture, such as a face or the product. It can follow it.")}</p>`}`
              : `<div class="rows r1">${["sharp", "clar", "roll", "fade", "sh", "ss", "hh", "hs"].map((k) => R(k)).join("")}</div><div class="kr"><label class="sl"><span>${T("Filmed as")}</span><select data-act-cam>${Object.entries(
                  CAMERA,
                )
                  .map(
                    ([k, [t]]) =>
                      `<option value="${k}"${(n.cam || "none") === k ? " selected" : ""}>${T(t)}</option>`,
                  )
                  .join("")}</select></label></div>`;
    return `<div class="desk" data-on="${a.id}"><header><b class="who">${esc(nameOf(a))}</b><div class="nodes">${nodes.map((m, i) => `<button data-run="grade.pick" data-args="${attr({ step: i })}" aria-pressed="${i === a.grade.pick}" class="${m.on === false ? "off" : ""}"><em>${i + 1}</em>${esc(m.name === "Node" ? T("Shot") : T(m.name))}${m.qual?.on ? T(", one colour") : ""}${m.win?.on ? T(", one area") : ""}</button>`).join(`<i class="wire"></i>`)}<button class="ic" data-run="grade.step" aria-label="${T("Add a step")}">${I.plus}</button></div>${nodes.length ? `<button class="ic" data-run="grade.off" data-args="${attr({ step: a.grade.pick })}" aria-label="${T("Switch this step off or on")}">${I.eye}</button><button class="ic" data-run="grade.drop" aria-label="${T("Take this step away")}">${I.del}</button>` : ""}<span class="grow"></span>${btn("Auto", "grade.auto")}${btn("Match the shot before", "grade.match")}${btn("Use on all", "grade.all")}<button class="tog" data-run="view.compare" aria-pressed="${S.compare != null}">${T("Before, after")}</button><button data-run="grade.reset">${T("Reset")}</button></header><section class="gl">${grTabs("left", GR_LEFT)}${left}</section><section class="gm">${grTabs("mid", GR_MID)}${mid}</section><section class="gs">${gr.scopes.map((s, i) => `<div><select data-scope="${i}" aria-label="${T("Scope {1}", i + 1)}">${GR_SCOPES.map(([k, t]) => `<option value="${k}"${s === k ? " selected" : ""}>${T(t)}</option>`).join("")}</select><canvas data-scope-c="${i}"></canvas></div>`).join("")}</section></div>`;
  },
  paint(root) {
    paintWheels(root);
    paintTone(root);
    paintQual(root);
    paintScopes();
  },
});
/** The first move on a shot with no colour yet makes its first step. */
const needNode = () => {
  const a = gradeItem();
  return [a, gradeNode(a, true)];
};
document.addEventListener("input", (e) => {
  const d = e.target.dataset;
  if (!d) return;
  if (d.ghost) {
    hold(T(PARAM["grade." + d.ghost].name));
    const [, n] = needNode();
    n[d.ghost] = +e.target.value;
    S.dirty = true;
    const o = e.target.closest(".kr")?.querySelector("output");
    if (o) o.value = PARAM["grade." + d.ghost].unit(+e.target.value);
    paintWheels($("#deck"));
  }
  if (d.path?.startsWith("grade.new.")) {
    hold(T("Colour"));
    const [, n] = needNode();
    n[d.path.split(".")[2]] = +e.target.value;
    S.dirty = true;
  }
  if ("qsoft" in d) {
    hold(T("Soft edge"));
    call("grade.select", { set: { soft: +e.target.value } });
    light();
  }
});
document.addEventListener("change", (e) => {
  const d = e.target.dataset;
  if (!d) return;
  if (d.scope) {
    gr.scopes[+d.scope] = e.target.value;
    changed();
  }
  if ("actCam" in d) run("grade.set", { set: { cam: e.target.value } });
});
act("gr-tab", (el) => {
  const [k, v] = el.dataset.id.split(":");
  gr[k] = v;
  gr.dot = null;
  changed();
});
act("gr-eight", (el) => {
  gr.eight = +el.dataset.id;
  changed();
});
act("gr-bw", () => {
  const [, n] = grNode();
  run("grade.set", { set: { bw: !n?.bw } });
});
act("gr-eye", () => {
  gr.eye = !gr.eye;
  changed();
});
act("gr-flat", () => {
  const [, n] = grNode();
  if (!n) return;
  hold(T("Straighten"));
  delete n[gr.chan];
  gr.dot = null;
  keep();
});
/* Wheels */
const grRing = {};
const ringOf = (W) => {
  if (grRing[W]) return grRing[W];
  const c = (grRing[W] = document.createElement("canvas"));
  c.width = c.height = W;
  const q = c.getContext("2d"),
    d = q.createImageData(W, W),
    R = W / 2 - 1,
    t = Math.max(5, W * 0.055);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - W / 2,
        dy = W / 2 - y - 0.5,
        r = Math.hypot(dx, dy);
      if (r > R + 1) continue;
      const u = wheelRGB(dx / Math.max(r, 1), dy / Math.max(r, 1)),
        edge = r > R - t,
        k = edge ? 118 : 52 * (r / R),
        b = edge ? 128 : 40,
        o = (y * W + x) * 4;
      for (let i = 0; i < 3; i++) d.data[o + i] = clamp(b + u[i] * k, 0, 255);
      d.data[o + 3] = 255 * clamp(R + 1 - r, 0, 1);
    }
  q.putImageData(d, 0, 0);
  return c;
};
function paintWheels(root) {
  const [a, n] = grNode();
  for (const c of $$("[data-wheel]", root)) {
    const r = Math.min(2, devicePixelRatio || 1),
      W = Math.round(c.clientWidth * r);
    if (!W) continue;
    if (c.width !== W) c.width = c.height = W;
    const g = c.getContext("2d");
    g.clearRect(0, 0, W, W);
    g.drawImage(ringOf(W), 0, 0);
    const k = c.dataset.wheel,
      x = n ? here(a, `grade.${n.id}.${k}x`) : 0,
      y = n ? here(a, `grade.${n.id}.${k}y`) : 0,
      R = W * 0.43;
    g.strokeStyle = "rgba(255,255,255,.22)";
    g.lineWidth = r;
    g.beginPath();
    g.moveTo(W * 0.12, W / 2);
    g.lineTo(W * 0.88, W / 2);
    g.moveTo(W / 2, W * 0.12);
    g.lineTo(W / 2, W * 0.88);
    g.stroke();
    g.beginPath();
    g.moveTo(W / 2, W / 2);
    g.lineTo(W / 2 + x * R, W / 2 - y * R);
    g.strokeStyle = "rgba(255,255,255,.7)";
    g.stroke();
    g.fillStyle = "#fff";
    g.strokeStyle = "#0e1a13";
    g.lineWidth = 2 * r;
    g.beginPath();
    g.arc(W / 2 + x * R, W / 2 - y * R, 5 * r, 0, 7);
    g.fill();
    g.stroke();
  }
}
{
  let d = null;
  const put = (k, x, y) => {
    const [a, n] = needNode(),
      r = Math.hypot(x, y);
    if (r > 1) {
      x /= r;
      y /= r;
    }
    tweak(a, `grade.${n.id}.${k}x`, x);
    tweak(a, `grade.${n.id}.${k}y`, y);
    S.dirty = true;
    paintWheels($("#deck"));
    paintWheels($("#sheet"));
  };
  document.addEventListener("pointerdown", (e) => {
    const c = e.target.closest?.("[data-wheel]");
    if (!c) return;
    c.setPointerCapture(e.pointerId);
    const k = c.dataset.wheel;
    hold(T("{1}, colour", T(PARAM["grade." + k + "l"].name.split(",")[0])));
    const [a, n] = needNode();
    d = {
      c,
      k,
      sx: e.clientX,
      sy: e.clientY,
      x: here(a, `grade.${n.id}.${k}x`),
      y: here(a, `grade.${n.id}.${k}y`),
    };
  });
  document.addEventListener("pointermove", (e) => {
    if (!d) return;
    const s = (e.shiftKey ? 0.25 : 0.8) / (d.c.clientWidth * 0.43);
    put(d.k, d.x + (e.clientX - d.sx) * s, d.y - (e.clientY - d.sy) * s);
  });
  for (const t of ["pointerup", "pointercancel"])
    document.addEventListener(t, () => {
      if (d) {
        d = null;
        keep();
      }
    });
  document.addEventListener("dblclick", (e) => {
    const c = e.target.closest?.("[data-wheel]");
    if (!c) return;
    hold(T("Reset wheel"));
    put(c.dataset.wheel, 0, 0);
    const [a, n] = needNode();
    tweak(a, `grade.${n.id}.${c.dataset.wheel}l`, 0);
    keep();
  });
  document.addEventListener("keydown", (e) => {
    const c = e.target.closest?.("[data-wheel]"),
      v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!c || !v) return;
    e.preventDefault();
    hold(T("Colour"));
    const [a, n] = needNode(),
      k = c.dataset.wheel;
    put(
      k,
      here(a, `grade.${n.id}.${k}x`) + v[0] * 0.02,
      here(a, `grade.${n.id}.${k}y`) + v[1] * 0.02,
    );
    keep();
  });
}
/* Curves */
const isTone = () => gr.chan.startsWith("curve"),
  grPts = (n) =>
    n?.[gr.chan] ||
    (isTone()
      ? [
          [0, 0],
          [1, 1],
        ]
      : gr.chan === "lvs" || gr.chan === "svs"
        ? [
            [0, 0],
            [1, 0],
          ]
        : []);
function paintTone(root) {
  const c = $("#tone", root);
  if (!c?.clientWidth) return;
  const r = Math.min(2, devicePixelRatio || 1),
    W = c.clientWidth,
    H = c.clientHeight;
  if (c.width !== Math.round(W * r)) c.width = Math.round(W * r);
  if (c.height !== Math.round(H * r)) c.height = Math.round(H * r);
  const g = c.getContext("2d");
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, W, H);
  const [, n] = grNode(),
    tone = isTone(),
    pts = grPts(n),
    Y = (v) => (tone ? H - v * H : H / 2 - v * H * 0.48),
    hueAxis = gr.chan.startsWith("hv");
  if (hueAxis)
    for (let x = 0; x < W; x += 2) {
      g.fillStyle = `hsl(${(x / W) * 360} 55% 42%)`;
      g.fillRect(x, 0, 2, H);
      g.fillStyle = "rgba(12,22,16,.66)";
      g.fillRect(x, 0, 2, H);
    }
  else if (tone) {
    const p = Pic.probe(96),
      b = [new Float32Array(64), new Float32Array(64), new Float32Array(64)];
    for (let i = 0; i < p.data.length; i += 4)
      for (let k = 0; k < 3; k++) b[k][p.data[i + k] >> 2]++;
    const m = Math.max(...b.flatMap((q) => [...q.slice(1, 63)])) || 1;
    ["rgba(240,104,92,.28)", "rgba(95,206,119,.24)", "rgba(110,162,255,.3)"].forEach((q, k) => {
      if (gr.chan !== "curve" && gr.chan !== ["curveR", "curveG", "curveB"][k]) return;
      g.fillStyle = q;
      g.beginPath();
      g.moveTo(0, H);
      for (let i = 0; i < 64; i++)
        g.lineTo(((i + 0.5) / 64) * W, H - Math.min(1, Math.sqrt(b[k][i] / m)) * H * 0.85);
      g.lineTo(W, H);
      g.fill();
    });
  }
  g.strokeStyle = "rgba(205,226,214,.13)";
  g.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo((W * i) / 4, 0);
    g.lineTo((W * i) / 4, H);
    g.moveTo(0, (H * i) / 4);
    g.lineTo(W, (H * i) / 4);
    g.stroke();
  }
  if (tone) {
    g.strokeStyle = "rgba(205,226,214,.25)";
    g.beginPath();
    g.moveTo(0, H);
    g.lineTo(W, 0);
    g.stroke();
  }
  const f = pts.length ? (hueAxis ? roundLine(pts) : toneLine(pts)) : () => 0;
  g.strokeStyle = GR_CHAN.find((q) => q[0] === gr.chan)[2] || "#f2f7f4";
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= W; x += 2) {
    const y = clamp(Y(f(x / W)), 1, H - 1);
    x ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
  pts.forEach(([x, y], i) => {
    g.fillStyle = gr.dot === i ? "#39d98a" : "#fff";
    g.beginPath();
    g.arc(clamp(x * W, 5, W - 5), clamp(Y(y), 5, H - 5), 4.5, 0, 7);
    g.fill();
  });
}
{
  let d = false;
  const to = (c, e) => {
      const r = c.getBoundingClientRect(),
        x = clamp((e.clientX - r.left) / r.width, 0, 1),
        y = (e.clientY - r.top) / r.height;
      return [x, isTone() ? clamp(1 - y, 0, 1) : clamp((0.5 - y) / 0.48, -1, 1), y];
    },
    draw = () => {
      S.dirty = true;
      paintTone($("#deck"));
      paintTone($("#sheet"));
    };
  document.addEventListener("pointerdown", (e) => {
    const c = e.target;
    if (c.id !== "tone") return;
    c.setPointerCapture(e.pointerId);
    hold(T("{1} curve", T(GR_CHAN.find((q) => q[0] === gr.chan)[1])));
    const [, n] = needNode();
    const p = (n[gr.chan] = grPts(n).map((q) => [...q])),
      [x, y] = to(c, e),
      W = c.clientWidth,
      H = c.clientHeight * (isTone() ? 1 : 0.48);
    let i = p.findIndex((q) => Math.hypot((q[0] - x) * W, (q[1] - y) * H) < 14);
    if (i < 0) {
      p.push([x, y]);
      p.sort((a, b) => a[0] - b[0]);
      i = p.findIndex((q) => q[0] === x);
    }
    gr.dot = i;
    d = true;
    draw();
  });
  document.addEventListener("pointermove", (e) => {
    if (!d) return;
    const c = e.target.id === "tone" ? e.target : $("#tone"),
      [, n] = grNode(),
      p = n?.[gr.chan];
    if (!p?.[gr.dot]) return;
    const [x, y, raw] = to(c, e),
      fixed = !gr.chan.startsWith("hv") && (gr.dot === 0 || gr.dot === p.length - 1);
    if ((raw < -0.25 || raw > 1.25) && !fixed) {
      p.splice(gr.dot, 1);
      gr.dot = null;
      d = false;
      if (!p.length) delete n[gr.chan];
      keep();
      return draw();
    }
    p[gr.dot] = [
      fixed && !isTone()
        ? p[gr.dot][0]
        : clamp(x, (p[gr.dot - 1]?.[0] ?? -0.01) + 0.01, (p[gr.dot + 1]?.[0] ?? 1.01) - 0.01),
      y,
    ];
    draw();
  });
  for (const t of ["pointerup", "pointercancel"])
    document.addEventListener(t, () => {
      if (d) {
        d = false;
        keep();
      }
    });
  document.addEventListener("keydown", (e) => {
    if (e.target.id !== "tone") return;
    const [, n] = grNode(),
      p = n?.[gr.chan];
    if (!p) return;
    const v = { ArrowUp: 0.01, ArrowDown: -0.01 }[e.key];
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      gr.dot = clamp((gr.dot ?? 0) + (e.key === "ArrowLeft" ? -1 : 1), 0, p.length - 1);
      e.preventDefault();
      return draw();
    }
    if (v && p[gr.dot]) {
      e.preventDefault();
      hold(T("Curve"));
      p[gr.dot][1] = clamp(p[gr.dot][1] + v, isTone() ? 0 : -1, 1);
      keep();
    }
    if (/Delete|Backspace/.test(e.key) && p[gr.dot] && p.length > 2) {
      e.preventDefault();
      e.stopPropagation();
      hold(T("Remove a point"));
      p.splice(gr.dot, 1);
      keep();
    }
  });
}
/* One colour: three bars with a from and a to */
function paintQual(root) {
  const [, n] = grNode(),
    q = n?.qual || { h0: 0, h1: 1, s0: 0, s1: 1, l0: 0, l1: 1 };
  for (const c of $$("[data-q]", root)) {
    const k = c.dataset.q,
      W = (c.width = c.clientWidth || 1),
      H = (c.height = c.clientHeight || 1),
      g = c.getContext("2d"),
      a = q[k + "0"],
      b = q[k + "1"];
    for (let x = 0; x < W; x += 2) {
      const t = x / W,
        inn = a <= b ? t >= a && t <= b : t >= a || t <= b;
      g.fillStyle =
        k === "h"
          ? `hsl(${t * 360} 62% ${inn ? 50 : 20}%)`
          : k === "s"
            ? `hsl(${((q.h0 + (q.h1 < q.h0 ? q.h1 + 1 : q.h1)) / 2) * 360} ${t * 90}% ${inn ? 48 : 20}%)`
            : `hsl(150 6% ${t * (inn ? 95 : 32)}%)`;
      g.fillRect(x, 0, 2, H);
    }
    g.fillStyle = "#fff";
    for (const v of [a, b]) g.fillRect(clamp(v * W - 1.5, 0, W - 3), 0, 3, H);
  }
}
{
  let d = null;
  document.addEventListener("pointerdown", (e) => {
    const c = e.target.closest?.("[data-q]");
    if (!c) return;
    c.setPointerCapture(e.pointerId);
    hold(T("One colour"));
    const [, n] = needNode();
    if (!n.qual) call("grade.select", { set: {} });
    const k = c.dataset.q,
      r = c.getBoundingClientRect(),
      t = (e.clientX - r.left) / r.width,
      q = n.qual,
      da = Math.abs(t - q[k + "0"]),
      db = Math.abs(t - q[k + "1"]);
    d = {
      c,
      k,
      side:
        Math.min(da, db) > 0.06 && q[k + "0"] < t && t < q[k + "1"] ? "both" : da < db ? "0" : "1",
      t,
      q0: q[k + "0"],
      q1: q[k + "1"],
    };
  });
  document.addEventListener("pointermove", (e) => {
    if (!d) return;
    const [, n] = grNode(),
      r = d.c.getBoundingClientRect(),
      t = clamp((e.clientX - r.left) / r.width, 0, 1),
      q = n.qual,
      wrap = (v) => (d.k === "h" ? ((v % 1) + 1) % 1 : clamp(v, 0, 1));
    if (d.side === "both") {
      q[d.k + "0"] = wrap(d.q0 + t - d.t);
      q[d.k + "1"] = wrap(d.q1 + t - d.t);
    } else {
      q[d.k + d.side] = t;
      if (d.k !== "h" && q[d.k + "0"] > q[d.k + "1"]) q[d.k + (d.side === "0" ? "1" : "0")] = t;
    }
    S.dirty = true;
    paintQual($("#deck"));
  });
  for (const t of ["pointerup", "pointercancel"])
    document.addEventListener(t, () => {
      if (d) {
        d = null;
        keep();
      }
    });
}
/* On the picture: pick a colour, move the area, pull the before and after line */
OVER_DOWN.unshift((x, y) => {
  if (S.compare != null && Math.abs(x + 0.5 - S.compare) < 0.035)
    return {
      f: (q) => {
        S.compare = clamp(q + 0.5, 0.02, 0.98);
      },
    };
  const [a, n] = grNode();
  if (!a) return null;
  if (gr.eye) {
    gr.eye = false;
    const g = Pic.off.grade;
    Pic.off.grade = true;
    Pic.draw(S.t, false);
    const p = Pic.probe(90),
      w = p.w,
      px = Math.round((x + 0.5) * w),
      py = Math.round((y + 0.5) * p.h);
    let c = [0, 0, 0],
      m = 0;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const o = (clamp(py + j, 0, p.h - 1) * w + clamp(px + i, 0, w - 1)) * 4;
        for (let k = 0; k < 3; k++) c[k] += p.data[o + k] / 255;
        m++;
      }
    Pic.off.grade = g;
    c = c.map((v) => v / m);
    const M = Math.max(...c),
      q = M - Math.min(...c),
      h =
        q < 1e-3
          ? 0
          : (M === c[0]
              ? ((c[1] - c[2]) / q + 6) % 6
              : M === c[1]
                ? (c[2] - c[0]) / q + 2
                : (c[0] - c[1]) / q + 4) / 6,
      s = M ? q / M : 0,
      l = grLum(...c);
    needNode();
    call("grade.select", {
      set: {
        on: true,
        h0: (h - 0.045 + 1) % 1,
        h1: (h + 0.045) % 1,
        s0: Math.max(0, s - 0.22),
        s1: Math.min(1, s + 0.28),
        l0: Math.max(0, l - 0.28),
        l1: Math.min(1, l + 0.28),
      },
    });
    return { f() {} };
  }
  if (S.work === "colour" && gr.mid === "window" && n?.win?.on) {
    const P = (k) => here(a, `grade.${n.id}.${k}`),
      cx = P("w_x") - 0.5,
      cy = P("w_y") - 0.5,
      k = S.h / S.w,
      lx = x - cx,
      ly = (y - cy) * k,
      t = (-P("w_rot") * Math.PI) / 180,
      u = Math.abs(lx * Math.cos(t) - ly * Math.sin(t)) / (P("w_w") / 2),
      v = Math.abs(lx * Math.sin(t) + ly * Math.cos(t)) / (P("w_h") / 2);
    if (Math.max(u, v) > 1.3 && n.win.shape !== "line") return null;
    const set = (q, z) => tweak(a, `grade.${n.id}.${q}`, z);
    if (Math.max(u, v) > 0.8 && n.win.shape !== "line") {
      const w0 = P("w_w"),
        h0 = P("w_h"),
        r0 = Math.hypot(lx, ly);
      return {
        f: (q, z, e) => {
          const r = Math.hypot(q - cx, (z - cy) * k) / Math.max(0.02, r0);
          if (!e.shiftKey && u < v * 0.6) set("w_h", clamp(h0 * r, 0.03, 4));
          else if (!e.shiftKey && v < u * 0.6) set("w_w", clamp(w0 * r, 0.03, 3));
          else {
            set("w_w", clamp(w0 * r, 0.03, 3));
            set("w_h", clamp(h0 * r, 0.03, 4));
          }
          light();
        },
      };
    }
    return {
      f: (q, z) => {
        set("w_x", cx + 0.5 + q - x);
        set("w_y", cy + 0.5 + z - y);
        light();
      },
    };
  }
  return null;
});
OVER.push((g, W, H) => {
  if (S.compare != null) {
    g.fillStyle = "#fff";
    g.fillRect(W * S.compare - 1, 0, 2, H);
    g.beginPath();
    g.arc(W * S.compare, H * 0.5, 8, 0, 7);
    g.fill();
    g.font = "600 12px Archivo";
    g.fillText(T("Before"), 8, 18);
    g.textAlign = "right";
    g.fillText(T("After"), W - 8, 18);
    g.textAlign = "left";
  }
  if (S.work !== "colour" || gr.mid !== "window") return;
  const [a, n] = grNode();
  if (!n?.win?.on) return;
  const P = (k) => here(a, `grade.${n.id}.${k}`);
  g.save();
  g.translate(P("w_x") * W, P("w_y") * H);
  g.rotate((P("w_rot") * Math.PI) / 180);
  g.strokeStyle = "#f2b84b";
  g.lineWidth = 1.5;
  const w = P("w_w") * W,
    h = P("w_h") * W,
    s = P("w_soft");
  for (const k of [1, 1 + s, 1 - s]) {
    if (k !== 1) g.setLineDash([4, 4]);
    g.globalAlpha = k === 1 ? 1 : 0.6;
    g.beginPath();
    if (n.win.shape === "ellipse")
      g.ellipse(0, 0, Math.max(1, (w / 2) * k), Math.max(1, (h / 2) * k), 0, 0, 7);
    else if (n.win.shape === "box") g.rect((-w / 2) * k, (-h / 2) * k, w * k, h * k);
    else {
      const y = (k - 1) * W * 0.5;
      g.moveTo(-W * 2, y);
      g.lineTo(W * 2, y);
    }
    g.stroke();
  }
  g.restore();
});
cmd(
  "grade.follow",
  "Make the coloured area follow what is in it, from the playhead on",
  { id: "s? item" },
  (q) => {
    const a = gradeItem(q),
      n = stepOf(a);
    if (!n.win?.on) throw new Error(T("Draw an area first"));
    if (src(a.src)?.kind !== "video") throw new Error(T("Only a video moves"));
    (async () => {
      const was = snap();
      try {
        const P = (k) => here(a, `grade.${n.id}.${k}`),
          got = await follow1(a, P("w_x") - 0.5, P("w_y") - 0.5);
        for (const [k, i] of [
          ["w_x", 1],
          ["w_y", 2],
        ])
          a.keys[`grade.${n.id}.${k}`] = got.map((g) => key(g[0], g[i] + 0.5, 0.03));
        past.push({ name: T("Follow"), was, at: Date.now() });
        note(T("The area follows it now"));
        changed();
      } catch (e) {
        note(T(e.message) || T("That didn't work on this clip"));
      }
    })();
    return a;
  },
);
/* Scopes: the picture measured, many times a second */
const grAcc = new Map();
function paintScopes() {
  if (!$("[data-scope-c]")) return;
  const p = Pic.probe(180),
    { data: D, w, h } = p;
  for (const c of $$("[data-scope-c]")) {
    const W = c.clientWidth,
      H = c.clientHeight,
      kind = gr.scopes[+c.dataset.scopeC];
    if (!W || !H) continue;
    const r = Math.min(2, devicePixelRatio || 1),
      cw = Math.round(W * r),
      ch = Math.round(H * r);
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    const g = c.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#09120c";
    g.fillRect(0, 0, cw, ch);
    const bw = kind === "vector" ? 160 : 240,
      bh = kind === "vector" ? 160 : 128;
    let A = grAcc.get(kind);
    if (!A) {
      const t = document.createElement("canvas");
      t.width = bw;
      t.height = bh;
      grAcc.set(kind, (A = { t, g: t.getContext("2d"), a: new Float32Array(bw * bh * 3) }));
    }
    A.a.fill(0);
    const put = (x, y, R, G, B) => {
      const o = ((clamp(y, 0, bh - 1) | 0) * bw + (clamp(x, 0, bw - 1) | 0)) * 3;
      A.a[o] += R;
      A.a[o + 1] += G;
      A.a[o + 2] += B;
    };
    if (kind === "histo") {
      const b = [0, 1, 2].map(() => new Float32Array(128));
      for (let i = 0; i < D.length; i += 4) for (let k = 0; k < 3; k++) b[k][D[i + k] >> 1]++;
      const m = Math.max(...b.flatMap((q) => [...q.slice(1, 127)])) || 1;
      g.globalCompositeOperation = "lighter";
      ["#8a332e", "#2f6e3b", "#33539c"].forEach((q, k) => {
        g.fillStyle = q;
        g.beginPath();
        g.moveTo(0, ch);
        for (let i = 0; i < 128; i++)
          g.lineTo(
            ((i + 0.5) / 128) * cw,
            ch - Math.min(1, Math.pow(b[k][i] / m, 0.6)) * ch * 0.94,
          );
        g.lineTo(cw, ch);
        g.fill();
      });
      g.globalCompositeOperation = "source-over";
    } else {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4,
            R = D[i] / 255,
            G = D[i + 1] / 255,
            B = D[i + 2] / 255;
          if (kind === "wave")
            put(
              (x / w) * bw,
              (1 - grLum(R, G, B)) * (bh - 1),
              0.5 + R * 0.5,
              0.7 + G * 0.3,
              0.55 + B * 0.45,
            );
          else if (kind === "parade") {
            put(((x / w) * bw) / 3, (1 - R) * (bh - 1), 1.3, 0.28, 0.25);
            put(((x / w + 1) * bw) / 3, (1 - G) * (bh - 1), 0.25, 1.1, 0.35);
            put(((x / w + 2) * bw) / 3, (1 - B) * (bh - 1), 0.35, 0.55, 1.5);
          } else {
            const Y = grLum(R, G, B),
              cb = (B - Y) / 1.8556,
              cr = (R - Y) / 1.5748;
            put(
              (0.5 + cb * 0.9) * bw,
              (0.5 - cr * 0.9) * bh,
              0.35 + R * 0.8,
              0.35 + G * 0.8,
              0.35 + B * 0.8,
            );
          }
        }
      const im = A.g.createImageData(bw, bh),
        gain = kind === "vector" ? 62 : 28;
      for (let i = 0, j = 0; i < A.a.length; i += 3, j += 4) {
        im.data[j] = 255 * (1 - Math.exp((-A.a[i] * gain) / 255));
        im.data[j + 1] = 255 * (1 - Math.exp((-A.a[i + 1] * gain) / 255));
        im.data[j + 2] = 255 * (1 - Math.exp((-A.a[i + 2] * gain) / 255));
        im.data[j + 3] = 255;
      }
      A.g.putImageData(im, 0, 0);
      g.globalCompositeOperation = "lighter";
      g.imageSmoothingEnabled = true;
      if (kind === "vector") {
        const s = Math.min(cw, ch);
        g.drawImage(A.t, (cw - s) / 2, (ch - s) / 2, s, s);
      } else g.drawImage(A.t, 0, ch * 0.03, cw, ch * 0.94);
      g.globalCompositeOperation = "source-over";
    }
    g.setTransform(r, 0, 0, r, 0, 0);
    g.font = "11px Archivo";
    g.lineWidth = 1;
    if (kind === "vector") {
      const s = Math.min(W, H),
        cx = W / 2,
        cy = H / 2;
      g.strokeStyle = "rgba(205,226,214,.22)";
      for (const k of [0.225, 0.45]) {
        g.beginPath();
        g.arc(cx, cy, s * k, 0, 7);
        g.stroke();
      }
      g.strokeStyle = "rgba(242,184,75,.75)";
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(
        cx - s * 0.45 * Math.cos((57 * Math.PI) / 180),
        cy - s * 0.45 * Math.sin((57 * Math.PI) / 180),
      );
      g.stroke();
      g.fillStyle = "#f2b84b";
      g.fillText(T("skin"), cx - s * 0.3 - 20, cy - s * 0.42);
      for (const [n, R, G, B] of [
        ["R", 0.75, 0, 0],
        ["Y", 0.75, 0.75, 0],
        ["G", 0, 0.75, 0],
        ["C", 0, 0.75, 0.75],
        ["B", 0, 0, 0.75],
        ["M", 0.75, 0, 0.75],
      ]) {
        const Y = grLum(R, G, B),
          x = cx + ((B - Y) / 1.8556) * 0.9 * s,
          y = cy - ((R - Y) / 1.5748) * 0.9 * s;
        g.strokeStyle = "rgba(205,226,214,.5)";
        g.strokeRect(x - 4, y - 4, 8, 8);
        g.fillStyle = "#9db3a7";
        g.fillText(T(n), x + 7, y + 4);
      }
    } else if (kind !== "histo") {
      for (const v of [0, 25, 50, 75, 100]) {
        const y = H * 0.03 + (1 - v / 100) * H * 0.94;
        g.strokeStyle = v === 0 || v === 100 ? "rgba(255,106,77,.5)" : "rgba(205,226,214,.14)";
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
        if (v % 50 === 0) {
          g.fillStyle = "#9db3a7";
          g.fillText(T(v), 3, y + (v === 100 ? 11 : -3));
        }
      }
    }
  }
}
let grLast = 0;
drawn.push(() => {
  if (S.work !== "colour") return;
  const n = performance.now();
  if (n - grLast < (S.playing ? 120 : 40)) return;
  grLast = n;
  paintScopes();
  if (isTone() && gr.mid === "curves") paintTone($("#deck"));
});
