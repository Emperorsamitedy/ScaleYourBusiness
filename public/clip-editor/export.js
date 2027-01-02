// Export: real files made in the browser. The picture is worked out frame by frame, packed with the browser's own encoders and put into files by the writers below.
// Order: bytes, MP4, WebM, GIF, zip and WAV, the finishing of a frame, sound, plans and shapes, the queue, checks, the page.

/* ══ 1. Bytes ══ */
const expText = (s) => new TextEncoder().encode(s);
/** A whole number as n bytes, big end first. Works past 32 bits. */
const expN = (v, n) => {
  const a = new Uint8Array(n);
  for (let i = n - 1; i >= 0; i--) {
    a[i] = v % 256;
    v = Math.floor(v / 256);
  }
  return a;
};
const expL = (v, n) => expN(v, n).reverse();
function expCat(...parts) {
  const L = parts
    .flat(Infinity)
    .map((p) => (typeof p === "number" ? [p] : typeof p === "string" ? expText(p) : p));
  const a = new Uint8Array(L.reduce((n, p) => n + p.length, 0));
  let k = 0;
  for (const p of L) {
    a.set(p, k);
    k += p.length;
  }
  return a;
}
const expAsBytes = (b) =>
  (b instanceof ArrayBuffer
    ? new Uint8Array(b)
    : new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
  ).slice();
/** Lets the page breathe. Not slowed down in a hidden tab, unlike a timer. */
const expChan = new MessageChannel(),
  expWaits = [];
expChan.port1.onmessage = () => expWaits.shift()?.();
const expRest = () =>
  new Promise((r) => {
    expWaits.push(r);
    expChan.port2.postMessage(0);
  });

/* ══ 2. MP4 ══ */
const expBox = (type, ...parts) => {
  const b = expCat(...parts);
  return expCat(expN(b.length + 8, 4), type, b);
};
const expFull = (type, v, flags, ...parts) => expBox(type, v, expN(flags, 3), ...parts);
const EXP_UNIT = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map((v) => expN(v, 4));
const EXP_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000,
];
/** Runs of equal values, as the time tables of an MP4 want them. */
const expRuns = (L) => {
  const r = [];
  for (const v of L) r.length && r[r.length - 1][1] === v ? r[r.length - 1][0]++ : r.push([1, v]);
  return r;
};
const expDesc = (tag, b) =>
  expCat(
    tag,
    [
      0x80 | ((b.length >> 21) & 127),
      0x80 | ((b.length >> 14) & 127),
      0x80 | ((b.length >> 7) & 127),
      b.length & 127,
    ],
    b,
  );
/** Splits an AV1 sample into its units: [type, start, end]. */
function expObus(d) {
  const L = [];
  let i = 0;
  while (i < d.length) {
    const h = d[i],
      type = (h >> 3) & 15,
      ext = h & 4,
      s = i;
    i += ext ? 2 : 1;
    let n = d.length - i;
    if (h & 2) {
      n = 0;
      for (let k = 0; k < 8; k++) {
        const b = d[i++];
        n += (b & 127) * 2 ** (7 * k);
        if (!(b & 128)) break;
      }
    }
    L.push([type, s, i + n]);
    i += n;
  }
  return L;
}
/** The setup box of each picture format. */
function expSetup(v) {
  if (v.kind === "h264") return expBox("avcC", v.desc);
  if (v.kind === "h265") return expBox("hvcC", v.desc);
  if (v.kind === "vp9") {
    const [, p, l] = v.codec.split(".");
    return expFull("vpcC", 1, 0, +p, +l, (8 << 4) | (1 << 1) | (v.full ? 1 : 0), 1, 1, 1, 0, 0);
  }
  if (v.desc?.length > 4 && v.desc[0] === 0x81) return expBox("av1C", v.desc);
  const [, p, l] = v.codec.split("."),
    o = expObus(v.chunks[0].data).find((q) => q[0] === 1);
  return expBox(
    "av1C",
    0x81,
    (+p << 5) | parseInt(l, 10),
    0x0c,
    0,
    o ? v.chunks[0].data.slice(o[1], o[2]) : [],
  );
}
const expDops = (a) => {
  const h = a.desc?.length >= 19 ? a.desc : expOpusHead(a),
    pre = h[10] + h[11] * 256;
  return expBox("dOps", 0, h[9], expN(pre, 2), expN(a.sr, 4), h[17], h[16], 0);
};
const expOpusHead = (a) =>
  expCat("OpusHead", 1, a.ch, expL(a.skip ?? 312, 2), expL(a.sr, 4), 0, 0, 0);
/** One file from finished picture and sound packets. The index comes first, so that it starts to play at once on the web.
    v: {kind, codec, w, h, num, den, desc, full, chunks: [{data, key, ts}]}, a: {kind, sr, ch, desc, rate, skip, length, chunks: [{data, n}]}. Nothing about the person or the computer is written. */
function expMp4({ video: v, audio: a, title, big }) {
  const T = [],
    movieRate = v ? (v.num < 10000 ? v.num * 1000 : v.num) : a.sr;
  if (v) {
    const k = v.num < 10000 ? 1000 : 1,
      step = v.den * k,
      pts = v.chunks.map((c) => Math.round((c.ts / 1e6) * (v.num / v.den)) * step),
      dts = [...pts].sort((x, y) => x - y),
      late = Math.max(0, ...pts.map((p, i) => dts[i] - p));
    T.push({
      v,
      rate: movieRate,
      dts,
      off: pts.map((p, i) => p - dts[i] + late),
      late,
      step,
      dur: v.chunks.length * step,
      real: v.chunks.length * step,
      sizes: v.chunks.map((c) => c.data.length),
      chunks: v.chunks,
    });
  }
  if (a) {
    let t = 0;
    const dts = a.chunks.map((c) => {
      const d = t;
      t += c.n;
      return d;
    });
    T.push({
      a,
      rate: a.sr,
      dts,
      late: a.skip || 0,
      dur: t,
      real: Math.min(a.length, t - (a.skip || 0)),
      sizes: a.chunks.map((c) => c.data.length),
      chunks: a.chunks,
    });
  }
  const total = T.reduce((n, t) => n + t.sizes.reduce((x, y) => x + y, 0), 0),
    wide64 = big || total > 4e9,
    order = [];
  for (const t of T) {
    t.groups = [];
    t.at = 0;
  }
  /* Picture and sound lie next to each other in half seconds. */
  let pos = 0;
  for (let s = 0.5; T.some((t) => t.at < t.chunks.length); s += 0.5)
    for (const t of T) {
      const from = t.at;
      while (t.at < t.chunks.length && t.dts[t.at] / t.rate < s) t.at++;
      if (t.at > from) {
        t.groups.push([pos, t.at - from]);
        for (let i = from; i < t.at; i++) {
          order.push(t.chunks[i].data);
          pos += t.sizes[i];
        }
      }
    }
  const name = (title || "").trim(),
    moov = (base) =>
      expBox(
        "moov",
        expFull(
          "mvhd",
          0,
          0,
          expN(0, 8),
          expN(movieRate, 4),
          expN(Math.max(...T.map((t) => Math.round((t.real / t.rate) * movieRate))), 4),
          expN(0x10000, 4),
          expN(0x100, 2),
          expN(0, 10),
          EXP_UNIT,
          expN(0, 24),
          expN(T.length + 1, 4),
        ),
        ...T.map((t, i) => {
          const D = Math.round((t.real / t.rate) * movieRate),
            sizes = t.sizes,
            offs = expRuns(t.off || []),
            G = [];
          t.groups.forEach(([, n], g) => {
            if (!G.length || G[G.length - 1][1] !== n) G.push([g + 1, n]);
          });
          const entry = t.v
            ? expBox(
                { h264: "avc1", h265: "hvc1", av1: "av01", vp9: "vp09" }[v.kind],
                expN(0, 6),
                expN(1, 2),
                expN(0, 16),
                expN(v.w, 2),
                expN(v.h, 2),
                expN(0x480000, 4),
                expN(0x480000, 4),
                expN(0, 4),
                expN(1, 2),
                expN(0, 32),
                expN(24, 2),
                255,
                255,
                expSetup(v),
                expBox("colr", "nclx", expN(1, 2), expN(1, 2), expN(1, 2), v.full ? 128 : 0),
                expBox("pasp", expN(1, 4), expN(1, 4)),
              )
            : expBox(
                a.kind === "aac" ? "mp4a" : "Opus",
                expN(0, 6),
                expN(1, 2),
                expN(0, 8),
                expN(a.ch, 2),
                expN(16, 2),
                expN(0, 4),
                expN(a.sr, 2),
                expN(0, 2),
                a.kind === "aac"
                  ? expFull(
                      "esds",
                      0,
                      0,
                      expDesc(
                        3,
                        expCat(
                          0,
                          0,
                          0,
                          expDesc(
                            4,
                            expCat(
                              0x40,
                              0x15,
                              expN(6144, 3),
                              expN(a.rate, 4),
                              expN(a.rate, 4),
                              expDesc(5, a.desc),
                            ),
                          ),
                          expDesc(6, [2]),
                        ),
                      ),
                    )
                  : expDops(a),
              );
          return expBox(
            "trak",
            expFull(
              "tkhd",
              0,
              3,
              expN(0, 8),
              expN(i + 1, 4),
              expN(0, 4),
              expN(D, 4),
              expN(0, 8),
              expN(0, 2),
              expN(t.a ? 1 : 0, 2),
              expN(t.a ? 0x100 : 0, 2),
              expN(0, 2),
              EXP_UNIT,
              expN(t.v ? v.w * 65536 : 0, 4),
              expN(t.v ? v.h * 65536 : 0, 4),
            ),
            expBox(
              "edts",
              expFull("elst", 0, 0, expN(1, 4), expN(D, 4), expN(t.late, 4), expN(0x10000, 4)),
            ),
            expBox(
              "mdia",
              expFull("mdhd", 0, 0, expN(0, 8), expN(t.rate, 4), expN(t.dur, 4), 0x55, 0xc4, 0, 0),
              expFull(
                "hdlr",
                0,
                0,
                expN(0, 4),
                t.v ? "vide" : "soun",
                expN(0, 12),
                t.v ? "Picture\0" : "Sound\0",
              ),
              expBox(
                "minf",
                t.v ? expFull("vmhd", 0, 1, expN(0, 8)) : expFull("smhd", 0, 0, expN(0, 4)),
                expBox("dinf", expFull("dref", 0, 0, expN(1, 4), expFull("url ", 0, 1))),
                expBox(
                  "stbl",
                  expFull("stsd", 0, 0, expN(1, 4), entry),
                  (() => {
                    const R = expRuns(
                      t.v
                        ? t.dts.map((d, k) => (t.dts[k + 1] ?? d + t.step) - d)
                        : t.chunks.map((c) => c.n),
                    );
                    return expFull(
                      "stts",
                      0,
                      0,
                      expN(R.length, 4),
                      R.map(([n, d]) => [expN(n, 4), expN(d, 4)]),
                    );
                  })(),
                  offs.length > 1
                    ? expFull(
                        "ctts",
                        0,
                        0,
                        expN(offs.length, 4),
                        offs.map(([n, d]) => [expN(n, 4), expN(d, 4)]),
                      )
                    : [],
                  t.v
                    ? (() => {
                        const K = t.chunks.flatMap((c, k) => (c.key ? [expN(k + 1, 4)] : []));
                        return expFull("stss", 0, 0, expN(K.length, 4), K);
                      })()
                    : [],
                  expFull(
                    "stsc",
                    0,
                    0,
                    expN(G.length, 4),
                    G.map(([g, n]) => [expN(g, 4), expN(n, 4), expN(1, 4)]),
                  ),
                  expFull(
                    "stsz",
                    0,
                    0,
                    expN(0, 4),
                    expN(sizes.length, 4),
                    sizes.map((n) => expN(n, 4)),
                  ),
                  expFull(
                    wide64 ? "co64" : "stco",
                    0,
                    0,
                    expN(t.groups.length, 4),
                    t.groups.map(([p]) => expN(base + p, wide64 ? 8 : 4)),
                  ),
                ),
              ),
            ),
          );
        }),
        name
          ? expBox(
              "udta",
              expFull(
                "meta",
                0,
                0,
                expFull("hdlr", 0, 0, expN(0, 4), "mdir", "appl", expN(0, 9)),
                expBox(
                  "ilst",
                  expBox([0xa9, 0x6e, 0x61, 0x6d], expBox("data", expN(1, 4), expN(0, 4), name)),
                ),
              ),
            )
          : [],
      );
  const ftyp = expBox(
      "ftyp",
      v ? "isom" : "M4A ",
      expN(0x200, 4),
      "isomiso2mp41",
      v?.kind === "h264" ? "avc1" : v?.kind === "av1" ? "av01" : "",
      v ? "" : "M4A ",
    ),
    long = total + 16 > 0xffffffff || big,
    head = long
      ? expCat(expN(1, 4), "mdat", expN(total + 16, 8))
      : expCat(expN(total + 8, 4), "mdat"),
    base = ftyp.length + moov(0).length + head.length;
  return new Blob([ftyp, moov(base), head, ...order], { type: v ? "video/mp4" : "audio/mp4" });
}
/** Reads an MP4 back and returns what is really in it. Every finished file goes through this before it is called done. */
function expReadMp4(u) {
  const d = new DataView(u.buffer, u.byteOffset, u.byteLength),
    str = (p) => String.fromCharCode(...u.subarray(p, p + 4)),
    faults = [],
    tracks = [];
  const inside = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts", "dinf", "udta"]);
  let tree = "",
    top = [],
    cur = null,
    mdat = null,
    movie = {};
  const walk = (a, b, depth) => {
    while (a < b) {
      if (b - a < 8) return void faults.push("loose bytes at " + a);
      let n = d.getUint32(a),
        h = 8;
      const t = str(a + 4);
      if (n === 1) {
        n = Number(d.getBigUint64(a + 8));
        h = 16;
      }
      if (n < h || a + n > b) return void faults.push(t + " is too long");
      const p = a + h;
      tree += (tree ? " " : "") + t;
      if (!depth) top.push(t);
      if (t === "mdat") mdat = [p, a + n];
      if (t === "trak") tracks.push((cur = {}));
      if (t === "mvhd") movie = { rate: d.getUint32(p + 12), dur: d.getUint32(p + 16) };
      if (t === "hdlr" && cur && !cur.type) cur.type = str(p + 8);
      if (t === "mdhd") {
        cur.rate = d.getUint32(p + 12);
        cur.dur = d.getUint32(p + 16);
      }
      if (t === "tkhd") {
        cur.w = d.getUint32(p + 76) / 65536;
        cur.h = d.getUint32(p + 80) / 65536;
      }
      if (t === "elst") cur.edit = [d.getUint32(p + 8), d.getInt32(p + 12)];
      if (t === "stsd") {
        cur.codec = str(p + 12);
        const e = p + 8 + (cur.type === "vide" ? 86 : 36),
          end = p + 8 + d.getUint32(p + 8);
        cur.setup = [];
        for (let q = e; q < end; q += d.getUint32(q)) {
          cur.setup.push(str(q + 4));
          if (str(q + 4) === "colr")
            cur.colr = [
              str(q + 8),
              d.getUint16(q + 12),
              d.getUint16(q + 14),
              d.getUint16(q + 16),
              u[q + 18] >> 7,
            ];
          if (d.getUint32(q) < 8) {
            faults.push("setup");
            break;
          }
        }
      }
      const table = (k) =>
        Array.from({ length: d.getUint32(p + 4) }, (_, i) =>
          Array.from({ length: k }, (_, j) => d.getUint32(p + 8 + (i * k + j) * 4)),
        );
      if (t === "stts") {
        const r = table(2);
        cur.count = r.reduce((s, x) => s + x[0], 0);
        cur.time = r.reduce((s, x) => s + x[0] * x[1], 0);
      }
      if (t === "ctts") cur.ctts = table(2).length;
      if (t === "stss") cur.keys = table(1).map((x) => x[0]);
      if (t === "stsc") cur.stsc = table(3);
      if (t === "stsz")
        cur.sizes = Array.from({ length: d.getUint32(p + 8) }, (_, i) =>
          d.getUint32(p + 12 + i * 4),
        );
      if (t === "stco") cur.chunks = table(1).map((x) => x[0]);
      if (t === "co64") {
        cur.big = true;
        cur.chunks = Array.from({ length: d.getUint32(p + 4) }, (_, i) =>
          Number(d.getBigUint64(p + 8 + i * 8)),
        );
      }
      if (inside.has(t)) walk(p, a + n, depth + 1);
      a += n;
    }
  };
  walk(0, u.length, 0);
  if (top.indexOf("moov") > top.indexOf("mdat")) faults.push("the index is not first");
  const spans = [];
  for (const t of tracks) {
    if (t.count !== t.sizes?.length) faults.push("counts differ");
    if (t.time !== t.dur) faults.push("times differ");
    let s = 0;
    t.chunks.forEach((c, i) => {
      const k = t.stsc.filter((x) => x[0] <= i + 1).pop()[1];
      let n = 0;
      for (let j = 0; j < k; j++) n += t.sizes[s++];
      spans.push([c, c + n]);
      if (c < mdat[0] || c + n > mdat[1]) faults.push("a packet lies outside");
    });
    if (s !== t.sizes.length) faults.push("packets left over");
  }
  spans.sort((a, b) => a[0] - b[0]);
  spans.forEach((x, i) => {
    if (i && x[0] !== spans[i - 1][1]) faults.push("packets overlap");
  });
  return {
    ok: !faults.length,
    faults: [...new Set(faults)],
    top,
    tree,
    seconds: movie.dur / movie.rate,
    tracks,
  };
}

/* ══ 3. WebM ══ */
const expEl = (id, ...parts) => {
  const b = expCat(...parts),
    n = b.length;
  return expCat(
    expN(id, id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1),
    n < 127 ? 0x80 | n : [1, ...expN(n, 7)],
    b,
  );
};
const expInt = (id, v) => {
  let n = 1;
  while (v >= 256 ** n) n++;
  return expEl(id, expN(v, n));
};
const expFloat = (id, v) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v);
  return expEl(id, b);
};
/** A WebM from finished packets, with its list of jump points at the front. */
function expWebm({ video: v, audio: a, title }) {
  const all = [];
  if (v)
    for (const c of v.chunks)
      all.push({
        t: Math.round((Math.round((c.ts / 1e6) * (v.num / v.den)) * 1000 * v.den) / v.num),
        tr: 1,
        key: c.key,
        data: c.data,
      });
  if (a) {
    let n = 0;
    for (const c of a.chunks) {
      if (n >= a.length + (a.skip || 0)) break;
      all.push({ t: Math.round((n * 1000) / a.sr), tr: v ? 2 : 1, key: true, data: c.data });
      n += c.n;
    }
  }
  all.sort((x, y) => x.t - y.t || x.tr - y.tr);
  const clusters = [];
  for (const b of all) {
    const c = clusters[clusters.length - 1];
    if (!c || (v ? b.tr === 1 && b.key && b.t > c.t : b.t - c.t > 4000) || b.t - c.t > 30000)
      clusters.push({ t: b.t, L: [b], key: v ? b.tr === 1 && b.key : true });
    else c.L.push(b);
  }
  for (const c of clusters) {
    const parts = [expInt(0xe7, c.t)];
    for (const b of c.L) {
      const r = b.t - c.t,
        n = b.data.length + 4;
      parts.push(
        expCat(0xa3, [1, ...expN(n, 7)], 0x80 | b.tr, expN(r, 2), b.key ? 0x80 : 0),
        b.data,
      );
    }
    const n = parts.reduce((s, p) => s + p.length, 0);
    c.parts = [expCat(expN(0x1f43b675, 4), [1, ...expN(n, 7)]), ...parts];
    c.size = n + 12;
  }
  const dur = Math.max(
      v ? (v.chunks.length * 1000 * v.den) / v.num : 0,
      a ? (a.length * 1000) / a.sr : 0,
    ),
    info = expEl(
      0x1549a966,
      expInt(0x2ad7b1, 1e6),
      title ? expEl(0x7ba9, title) : [],
      expEl(0x4d80, "ScaleX"),
      expEl(0x5741, "ScaleX"),
      expFloat(0x4489, dur),
    ),
    tracks = expEl(
      0x1654ae6b,
      v
        ? expEl(
            0xae,
            expInt(0xd7, 1),
            expInt(0x73c5, 1),
            expInt(0x83, 1),
            expInt(0x9c, 0),
            expEl(0x86, v.kind === "av1" ? "V_AV1" : "V_VP9"),
            v.kind === "av1" ? expEl(0x63a2, expSetup(v).slice(8)) : [],
            expInt(0x23e383, Math.round((1e9 * v.den) / v.num)),
            expEl(
              0xe0,
              expInt(0xb0, v.w),
              expInt(0xba, v.h),
              expInt(0x9a, 2),
              expEl(
                0x55b0,
                expInt(0x55b1, 1),
                expInt(0x55b9, v.full ? 2 : 1),
                expInt(0x55ba, 1),
                expInt(0x55bb, 1),
              ),
            ),
          )
        : [],
      a
        ? expEl(
            0xae,
            expInt(0xd7, v ? 2 : 1),
            expInt(0x73c5, 2),
            expInt(0x83, 2),
            expInt(0x9c, 0),
            expEl(0x86, "A_OPUS"),
            expEl(0x63a2, a.desc?.length >= 19 ? a.desc : expOpusHead(a)),
            expInt(0x56aa, Math.round(((a.skip || 0) * 1e9) / a.sr)),
            expInt(0x56bb, 8e7),
            expEl(0xe1, expFloat(0xb5, a.sr), expInt(0x9f, a.ch)),
          )
        : [],
    );
  const keys = clusters.filter((c) => c.key),
    cues = () =>
      expEl(
        0x1c53bb6b,
        keys.map((c) =>
          expEl(
            0xbb,
            expEl(0xb3, expN(c.t, 5)),
            expEl(0xb7, expInt(0xf7, 1), expEl(0xf1, expN(c.pos || 0, 8))),
          ),
        ),
      ),
    head = (p) =>
      expEl(
        0x114d9b74,
        [
          [0x1549a966, p[0]],
          [0x1654ae6b, p[1]],
          [0x1c53bb6b, p[2]],
        ].map(([id, at]) => expEl(0x4dbb, expEl(0x53ab, expN(id, 4)), expEl(0x53ac, expN(at, 8)))),
      );
  const h = head([0, 0, 0]).length,
    p = [h, h + info.length, h + info.length + tracks.length];
  let pos = p[2] + cues().length;
  for (const c of clusters) {
    c.pos = pos;
    pos += c.size;
  }
  const seg = [head(p), info, tracks, cues(), ...clusters.flatMap((c) => c.parts)];
  return new Blob(
    [
      expEl(
        0x1a45dfa3,
        expInt(0x4286, 1),
        expInt(0x42f7, 1),
        expInt(0x42f2, 4),
        expInt(0x42f3, 8),
        expEl(0x4282, "webm"),
        expInt(0x4287, 4),
        expInt(0x4285, 2),
      ),
      expCat(expN(0x18538067, 4), [1, ...expN(pos, 7)]),
      ...seg,
    ],
    { type: v ? "video/webm" : "audio/webm" },
  );
}

/* ══ 4. GIF ══ */
/** The best n colours of some pixels: boxes of colour are cut in two where they differ most. */
function expPalette(list, n) {
  const H = new Map();
  for (const [px, hop] of list)
    for (let i = 0; i < px.length; i += 4 * hop) {
      const k = ((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3);
      let h = H.get(k);
      if (!h) H.set(k, (h = [0, 0, 0, 0]));
      h[0] += px[i];
      h[1] += px[i + 1];
      h[2] += px[i + 2];
      h[3]++;
    }
  const pts = [...H.values()].map((h) => [h[0] / h[3], h[1] / h[3], h[2] / h[3], h[3]]),
    W = [0.55, 1, 0.35],
    box = (P) => {
      let n = 0;
      const m = [0, 0, 0],
        s = [0, 0, 0];
      for (const p of P) {
        n += p[3];
        for (let c = 0; c < 3; c++) m[c] += p[c] * p[3];
      }
      for (let c = 0; c < 3; c++) m[c] /= n;
      for (const p of P) for (let c = 0; c < 3; c++) s[c] += (p[c] - m[c]) ** 2 * p[3] * W[c];
      const c = s.indexOf(Math.max(...s));
      return { P, m, c, e: s[c] };
    };
  const B = pts.length ? [box(pts)] : [];
  while (B.length && B.length < n) {
    let b = null;
    for (const x of B) if (x.P.length > 1 && (!b || x.e > b.e)) b = x;
    if (!b || b.e < 1) break;
    const lo = b.P.filter((p) => p[b.c] <= b.m[b.c]),
      hi = b.P.filter((p) => p[b.c] > b.m[b.c]);
    if (!lo.length || !hi.length) {
      b.e = 0;
      continue;
    }
    B.splice(B.indexOf(b), 1, box(lo), box(hi));
  }
  return B.map((b) => b.m.map(Math.round));
}
/** Squeezes palette numbers the way a GIF wants them. */
function expLzw(ix, bits) {
  const out = [],
    clear = 1 << bits,
    end = clear + 1,
    hash = new Int32Array(8192).fill(-1),
    codes = new Int16Array(8192);
  let buf = new Uint8Array(65536),
    n = 0,
    acc = 0,
    have = 0,
    size = bits + 1,
    next = end + 1;
  const put = (c) => {
    acc |= c << have;
    have += size;
    while (have >= 8) {
      if (n === buf.length) {
        const b = new Uint8Array(n * 2);
        b.set(buf);
        buf = b;
      }
      buf[n++] = acc & 255;
      acc >>>= 8;
      have -= 8;
    }
  };
  put(clear);
  let p = ix[0];
  for (let i = 1; i < ix.length; i++) {
    const k = (p << 8) | ix[i];
    let h = ((ix[i] << 5) ^ p ^ (p << 3)) & 8191;
    while (hash[h] !== -1 && hash[h] !== k) h = (h + 1) & 8191;
    if (hash[h] === k) {
      p = codes[h];
      continue;
    }
    put(p);
    if (next < 4096) {
      hash[h] = k;
      codes[h] = next++;
      if (next - 1 === 1 << size && size < 12) size++;
    } else {
      put(clear);
      hash.fill(-1);
      next = end + 1;
      size = bits + 1;
    }
    p = ix[i];
  }
  put(p);
  if (next === 1 << size && size < 12) size++;
  put(end);
  if (have > 0) {
    size = 8 - have;
    put(0);
  }
  for (let i = 0; i < n; i += 255) {
    const b = buf.subarray(i, Math.min(n, i + 255));
    out.push(new Uint8Array([b.length]), b.slice());
  }
  out.push(new Uint8Array([0]));
  return out;
}
const EXP_BAYER = (() => {
  let m = [[0]];
  for (let k = 0; k < 3; k++) {
    const n = m.length;
    m = Array.from({ length: n * 2 }, (_, y) =>
      Array.from(
        { length: n * 2 },
        (_, x) =>
          4 * m[y % n][x % n] +
          [
            [0, 2],
            [3, 1],
          ][y < n ? 0 : 1][x < n ? 0 : 1],
      ),
    );
  }
  return m.flat().map((v) => (v + 0.5) / 64 - 0.5);
})();
/** Writes a GIF one frame at a time. o: {colours, dither: none|spread|pattern, each: a palette per frame, still: how much a pixel may change before it is drawn again, loop} */
function expGif(w, h, o) {
  const parts = [
    expCat(
      "GIF89a",
      expL(w, 2),
      expL(h, 2),
      0x70,
      0,
      0,
      o.loop === 1
        ? []
        : [0x21, 0xff, 11, "NETSCAPE2.0", 3, 1, expL(o.loop ? o.loop - 1 : 0, 2), 0],
    ),
  ];
  let pal = null,
    map = null,
    shown = null,
    time = 0,
    done = 0,
    size = parts[0].length;
  const ix = new Uint8Array(w * h),
    er = new Int16Array((w + 2) * 3 * 2);
  const learn = (list) => {
    pal = expPalette(list, o.colours - 1);
    map = new Int16Array(32768).fill(-1);
  };
  const near = (r, g, b) => {
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let m = map[k];
    if (m >= 0) return m;
    let best = 1e9;
    for (let i = 0; i < pal.length; i++) {
      const p = pal[i],
        d = (p[0] - r) ** 2 * 0.55 + (p[1] - g) ** 2 + (p[2] - b) ** 2 * 0.35;
      if (d < best) {
        best = d;
        m = i;
      }
    }
    return (map[k] = m);
  };
  return {
    learn,
    get size() {
      return size;
    },
    add(px, seconds) {
      if (o.each || !pal) learn([[px, Math.max(1, Math.round((w * h) / 40000))]]);
      const bits = Math.max(2, Math.ceil(Math.log2(pal.length + 1))),
        clearAt = pal.length,
        c8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v),
        th = o.still ?? 3;
      er.fill(0);
      let x0 = w,
        x1 = -1,
        y0 = h,
        y1 = -1;
      for (let y = 0, i = 0; y < h; y++) {
        const now = (y & 1) * (w + 2) * 3,
          nxt = (1 - (y & 1)) * (w + 2) * 3;
        er.fill(0, nxt, nxt + (w + 2) * 3);
        for (let x = 0; x < w; x++, i++) {
          const k = i * 4;
          if (
            shown &&
            Math.abs(px[k] - shown[k]) <= th &&
            Math.abs(px[k + 1] - shown[k + 1]) <= th &&
            Math.abs(px[k + 2] - shown[k + 2]) <= th
          ) {
            ix[i] = clearAt;
            continue;
          }
          let r = px[k],
            g = px[k + 1],
            b = px[k + 2];
          if (shown) {
            shown[k] = r;
            shown[k + 1] = g;
            shown[k + 2] = b;
          }
          if (o.dither === "pattern") {
            const d = EXP_BAYER[(y & 7) * 8 + (x & 7)] * (300 / Math.cbrt(pal.length) / 2);
            r = c8(r + d);
            g = c8(g + d);
            b = c8(b + d);
          } else if (o.dither === "spread") {
            const e = now + (x + 1) * 3;
            r = c8(r + (er[e] >> 4));
            g = c8(g + (er[e + 1] >> 4));
            b = c8(b + (er[e + 2] >> 4));
          }
          const m = near(r | 0, g | 0, b | 0);
          ix[i] = m;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = y;
          if (o.dither === "spread") {
            const p = pal[m],
              d = [r - p[0], g - p[1], b - p[2]];
            for (let c = 0; c < 3; c++) {
              const q = d[c] * 0.9;
              er[now + (x + 2) * 3 + c] += q * 7;
              er[nxt + x * 3 + c] += q * 3;
              er[nxt + (x + 1) * 3 + c] += q * 5;
              er[nxt + (x + 2) * 3 + c] += q;
            }
          }
        }
      }
      if (!shown) {
        shown = new Uint8ClampedArray(px);
        x0 = y0 = 0;
        x1 = w - 1;
        y1 = h - 1;
      }
      if (x1 < 0) {
        x0 = y0 = x1 = y1 = 0;
      }
      const bw = x1 - x0 + 1,
        bh = y1 - y0 + 1;
      let cut = ix;
      if (bw !== w || bh !== h) {
        cut = new Uint8Array(bw * bh);
        for (let y = 0; y < bh; y++)
          cut.set(ix.subarray((y + y0) * w + x0, (y + y0) * w + x1 + 1), y * bw);
      }
      time += seconds * 100;
      const delay = Math.max(2, Math.round(time) - done);
      done += delay;
      const table = new Uint8Array(3 << bits);
      pal.forEach((p, i) => table.set(p, i * 3));
      const q = [
        expCat(
          0x21,
          0xf9,
          4,
          (1 << 2) | 1,
          expL(delay, 2),
          clearAt,
          0,
          0x2c,
          expL(x0, 2),
          expL(y0, 2),
          expL(bw, 2),
          expL(bh, 2),
          0x80 | (bits - 1),
          table,
          bits,
        ),
        ...expLzw(cut, bits),
      ];
      for (const b of q) size += b.length;
      parts.push(...q);
    },
    end: () => new Blob([...parts, new Uint8Array([0x3b])], { type: "image/gif" }),
  };
}

/* ══ 5. Zip and WAV ══ */
const EXP_CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const expCrc = (u) => {
  let c = 0xffffffff;
  for (let i = 0; i < u.length; i++) c = EXP_CRC[(c ^ u[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
/** Several files in one, not squeezed: pictures and sound are as small as they get already. */
function expZip(files) {
  const parts = [],
    list = [];
  let at = 0;
  for (const { name, data } of files) {
    const n = expText(name),
      info = expCat(
        expL(20, 2),
        expL(0x800, 2),
        expL(0, 2),
        expL(0, 2),
        expL(0x21, 2),
        expL(expCrc(data), 4),
        expL(data.length, 4),
        expL(data.length, 4),
        expL(n.length, 2),
        expL(0, 2),
      ),
      h = expCat("PK", 3, 4, info, n);
    parts.push(h, data);
    list.push(expCat("PK", 1, 2, expL(20, 2), info, expN(0, 10), expL(at, 4), n));
    at += h.length + data.length;
  }
  const dir = expCat(...list);
  return new Blob(
    [
      ...parts,
      dir,
      expCat(
        "PK",
        5,
        6,
        expN(0, 4),
        expL(files.length, 2),
        expL(files.length, 2),
        expL(dir.length, 4),
        expL(at, 4),
        0,
        0,
      ),
    ],
    { type: "application/zip" },
  );
}
/** A WAV of 16 or 24 bits, or 32 bits with room above the top. */
function expWav(chs, sr, bits = 24) {
  const n = chs[0].length,
    c = chs.length,
    B = bits / 8,
    size = n * c * B,
    b = new ArrayBuffer(size),
    d = new DataView(b),
    q = bits === 16 ? 32767 : 8388607;
  let p = 0;
  for (let i = 0; i < n; i++)
    for (let k = 0; k < c; k++, p += B) {
      const v = chs[k][i];
      if (bits === 32) d.setFloat32(p, v, true);
      else {
        const x = Math.round(
          clamp(v * q + (bits === 16 ? Math.random() - Math.random() : 0), -q - 1, q),
        );
        if (bits === 16) d.setInt16(p, x, true);
        else {
          d.setUint8(p, x & 255);
          d.setInt16(p + 1, x >> 8, true);
        }
      }
    }
  const fl = bits === 32;
  return new Blob(
    [
      expCat(
        "RIFF",
        expL(size + (fl ? 50 : 36), 4),
        "WAVEfmt ",
        expL(fl ? 18 : 16, 4),
        expL(fl ? 3 : 1, 2),
        expL(c, 2),
        expL(sr, 4),
        expL(sr * c * B, 4),
        expL(c * B, 2),
        expL(bits, 2),
        fl ? [expL(0, 2), "fact", expL(4, 4), expL(n, 4)] : [],
        "data",
        expL(size, 4),
      ),
      b,
    ],
    { type: "audio/wav" },
  );
}

/* ══ 6. Finishing a frame: scaling, sharpness, mark, fades, cards, and the turn into video colours ══ */
const EXP_VS = `#version 300 es\nvoid main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`,
  EXP_FS = `#version 300 es\nprecision highp float; precision highp int; out vec4 o; uniform ivec2 dim;\n`;
const EXP_SHADE = {
  copy: `uniform sampler2D a; void main(){ o = vec4(texelFetch(a, ivec2(gl_FragCoord.xy), 0).rgb, 1.); }`,
  show: `uniform sampler2D a; uniform ivec2 from; void main(){ vec2 k = vec2(from) / vec2(dim), p = vec2(gl_FragCoord.x, float(dim.y) - gl_FragCoord.y) * k; vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += texelFetch(a, clamp(ivec2(p + (vec2(i & 1, i >> 1) - .5) * .5 * k), ivec2(0), from - 1), 0).rgb; o = vec4(c * .25, 1.); }`,
  /* Shrinks or grows one direction at a time with a windowed sinc as wide as the picture needs. */
  resize: `uniform sampler2D a; uniform ivec2 from; uniform int down; float w(float x){ x = abs(x); if (x < 1e-4) return 1.; if (x >= 2.) return 0.; float p = 3.14159265 * x; return 2. * sin(p) * sin(p * .5) / (p * p); }
    void main(){ vec2 f = gl_FragCoord.xy; float n = float(down == 1 ? from.y : from.x), m = float(down == 1 ? dim.y : dim.x), r = n / m, c = (down == 1 ? f.y : f.x) * r - .5, k = max(r, 1.); int R = min(int(ceil(2. * k)), 12), b = int(floor(c)); vec3 s = vec3(0.); float t = 0.; for (int i = -R + 1; i <= R; i++) { int q = clamp(b + i, 0, int(n) - 1); float g = w((float(b + i) - c) / k); s += g * texelFetch(a, down == 1 ? ivec2(int(f.x), q) : ivec2(q, int(f.y)), 0).rgb; t += g; } o = vec4(s / t, 1.); }`,
  finish: `uniform sampler2D a, over, card; uniform float sharp, fade, cardK; uniform vec3 fadeC; uniform int hasOver; vec3 at(ivec2 p){ return texelFetch(a, clamp(p, ivec2(0), dim - 1), 0).rgb; }
    void main(){ ivec2 p = ivec2(gl_FragCoord.xy); vec3 c = at(p); if (sharp > 0.) { vec3 n = at(p + ivec2(0, 1)), s = at(p - ivec2(0, 1)), e = at(p + ivec2(1, 0)), w = at(p - ivec2(1, 0)), lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w))), d = (hi - lo) * .25; c = clamp(c + (c - (n + s + e + w) * .25) * sharp * 2., lo - d, hi + d); }
      if (hasOver == 1) { vec4 m = texelFetch(over, p, 0); c = mix(c, m.rgb, m.a); } c = mix(c, fadeC, fade); if (cardK > 0.) c = mix(c, texelFetch(card, p, 0).rgb, cardK); o = vec4(clamp(c, 0., 1.), 1.); }`,
  /* Brightness in full size, colour in half size, all three planes packed into one list of bytes. Colour samples sit on the left, as video wants them. */
  yuv: `uniform sampler2D a; uniform int tw, full; const vec3 K = vec3(.2126, .7152, .0722); vec3 at(int x, int y){ return texelFetch(a, clamp(ivec2(x, y), ivec2(0), dim - 1), 0).rgb; }
    float one(int n){ int A = dim.x * dim.y; if (n < A) { float y = dot(at(n % dim.x, n / dim.x), K); return full == 1 ? y : (16. + 219. * y) / 255.; } n -= A; int w = dim.x / 2, B = w * (dim.y / 2); bool v = n >= B; if (v) n -= B; if (n >= B) return 0.; int x = (n % w) * 2, y = (n / w) * 2; vec3 c = (at(x, y) + at(x, y + 1)) * .25 + (at(x - 1, y) + at(x - 1, y + 1) + at(x + 1, y) + at(x + 1, y + 1)) * .125; float d = v ? (c.r - dot(c, K)) / 1.5748 : (c.b - dot(c, K)) / 1.8556; return (128. + (full == 1 ? 255. : 224.) * d) / 255.; }
    void main(){ int n = (int(gl_FragCoord.y) * tw + int(gl_FragCoord.x)) * 4; o = vec4(one(n), one(n + 1), one(n + 2), one(n + 3)); }`,
};
/** One finishing bench with its own canvas. Rows run from the top, so what is read back is in file order. */
function expBench() {
  const canvas = document.createElement("canvas"),
    gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
  if (!gl) throw new Error(T("This browser has no WebGL2, and the export needs it"));
  gl.getExtension("EXT_color_buffer_float");
  gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  const sh = (t, s) => {
      const x = gl.createShader(t);
      gl.shaderSource(x, s);
      gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
      return x;
    },
    vs = sh(gl.VERTEX_SHADER, EXP_VS),
    progs = {},
    tex = {},
    at = {};
  const prog = (n) => {
    if (progs[n]) return progs[n];
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, EXP_FS + EXP_SHADE[n]));
    gl.linkProgram(p);
    return (progs[n] = {
      p,
      u: new Proxy({}, { get: (o, k) => (k in o ? o[k] : (o[k] = gl.getUniformLocation(p, k))) }),
    });
  };
  const make = (n, w, h, half) => {
    let t = tex[n];
    if (t && t.w === w && t.h === h) return t;
    if (t) {
      gl.deleteTexture(t.t);
      gl.deleteFramebuffer(t.f);
    }
    t = tex[n] = { t: gl.createTexture(), f: gl.createFramebuffer(), w, h };
    gl.bindTexture(gl.TEXTURE_2D, t.t);
    for (const [a, b] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, a, b);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      half ? gl.RGBA16F : gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.t, 0);
    return t;
  };
  const load = (n, c) => {
    let t = tex[n];
    if (!t) {
      t = tex[n] = { t: gl.createTexture() };
      gl.bindTexture(gl.TEXTURE_2D, t.t);
      for (const a of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, a, gl.NEAREST);
    }
    gl.bindTexture(gl.TEXTURE_2D, t.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    t.cw = c.width;
    t.ch = c.height;
    return t;
  };
  const go = (n, to, W, H, T, U) => {
    const q = prog(n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.f ?? null);
    gl.viewport(0, 0, to?.w ?? W, to?.h ?? H);
    gl.useProgram(q.p);
    gl.uniform2i(q.u.dim, W, H);
    let i = 0;
    for (const k in T) {
      if (!T[k]) continue;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, T[k].t);
      gl.uniform1i(q.u[k], i++);
    }
    for (const k in U) {
      const v = U[k];
      if (k === "from") gl.uniform2i(q.u[k], ...v);
      else if (Array.isArray(v)) gl.uniform3f(q.u[k], ...v);
      else if (/^(down|hasOver|tw|full)$/.test(k)) gl.uniform1i(q.u[k], v);
      else gl.uniform1f(q.u[k], v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  let W = 0,
    H = 0,
    bytes = null,
    pixels = null;
  return {
    canvas,
    gl,
    /** Takes the picture (or null when a card covers it) and finishes it at w by h. d: {sharp, over, fade, fadeC, card, cardK}; over and card are canvases with a _key. */
    frame(pic, w, h, d = {}) {
      W = w;
      H = h;
      let a = null;
      if (pic) {
        const s = load("in", pic);
        if (pic.width === w && pic.height === h) a = s;
        else {
          const x = make("x", w, pic.height, true),
            y = make("y", w, h, true);
          go("resize", x, w, pic.height, { a: s }, { from: [pic.width, pic.height], down: 0 });
          go("resize", y, w, h, { a: x }, { from: [w, pic.height], down: 1 });
          a = y;
        }
      } else a = make("none", w, h);
      for (const k of ["over", "card"])
        if (d[k] && at[k] !== d[k]._key) {
          load(k, d[k]);
          at[k] = d[k]._key;
        }
      go(
        "finish",
        make("out", w, h),
        w,
        h,
        { a, over: d.over && tex.over, card: d.card && tex.card },
        {
          sharp: d.sharp || 0,
          fade: d.fade || 0,
          fadeC: d.fadeC || [0, 0, 0],
          hasOver: d.over ? 1 : 0,
          cardK: d.card ? d.cardK || 0 : 0,
        },
      );
    },
    /** The finished frame as the bytes an encoder takes: one plane of brightness, two of colour. */
    yuv(full) {
      const n = (W * H * 3) / 2,
        tw = 1024,
        th = Math.ceil(n / 4 / tw),
        t = make("yuv", tw, th);
      go("yuv", t, W, H, { a: tex.out }, { tw, full: full ? 1 : 0 });
      if (!bytes || bytes.length !== tw * th * 4) bytes = new Uint8Array(tw * th * 4);
      gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      return bytes.subarray(0, n);
    },
    rgba() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, tex.out.f);
      if (!pixels || pixels.length !== W * H * 4) pixels = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    },
    /** Puts the finished frame on a plain canvas. */
    /** Shows the finished frame on the bench's own canvas, as large as asked, for the page to copy. */
    screen(w, h) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      go("show", null, w, h, { a: tex.out }, { from: [W, H] });
      return canvas;
    },
    to(c) {
      const p = this.rgba();
      if (c.width !== W || c.height !== H) {
        c.width = W;
        c.height = H;
      }
      c.getContext("2d").putImageData(
        new ImageData(new Uint8ClampedArray(p.buffer, 0, W * H * 4), W, H),
        0,
        0,
      );
      return c;
    },
  };
}

/* ══ 7. Another project for a moment ══ */
const EXP_OF = [
    "tracks",
    "items",
    "markers",
    "ratio",
    "w",
    "h",
    "fps",
    "back",
    "master",
    "in",
    "out",
  ],
  expParse = () => JSON.parse(snap());
/** Puts another project in place, does one thing without a pause, and puts the person's own back. */
function expWith(P, f, more = {}) {
  const K = [...EXP_OF, "sel", "compare", ...Object.keys(more)],
    was = Object.fromEntries(K.map((k) => [k, S[k]]));
  try {
    Object.assign(S, P, { sel: [], compare: null }, more);
    return f();
  } finally {
    Object.assign(S, was);
  }
}
/** The same with a pause in it, for the sound. Presses and keys wait meanwhile, so nothing of the person's work can get lost. */
let expShut = 0,
  expOwn = null;
async function expWithLong(P, f) {
  const K = [...EXP_OF, "sel"],
    was = Object.fromEntries(K.map((k) => [k, S[k]])),
    mine = Object.fromEntries(K.map((k) => [k, P[k] ?? (["in", "out"].includes(k) ? null : [])]));
  // What is saved meanwhile is the person's own project, never the one the file is made from.
  if (!expShut) expOwn = was;
  expShut++;
  toggle(false);
  try {
    Object.assign(S, mine, { sel: [] });
    return await f();
  } finally {
    Object.assign(S, was);
    if (!--expShut) expOwn = null;
  }
}
for (const n of ["keydown", "pointerdown", "click", "input", "change", "drop"])
  window.addEventListener(
    n,
    (e) => {
      if (expShut && !e.target.closest?.("[data-exp-free]")) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true,
  );
const EXP_SHAPE = {
  "9:16": [1080, 1920],
  "4:5": [1080, 1350],
  "1:1": [1080, 1080],
  "16:9": [1920, 1080],
  "4:3": [1440, 1080],
  "21:9": [2560, 1080],
  "2:3": [1000, 1500],
};
const expRatio = (w, h) =>
  Object.keys(EXP_SHAPE).find((k) => Math.abs(EXP_SHAPE[k][0] / EXP_SHAPE[k][1] - w / h) < 0.004) ||
  w + ":" + h;
/** How much there is to see in every column and row of a shot, from its picture strip: edges, colour and movement. */
function expBusy(m, t) {
  if (!m.strip) return null;
  const s = m.strip,
    f = clamp(Math.floor(t / s.step), 0, s.n - 1),
    k = m.id + ":" + f;
  if (expBusy.kept[k]) return expBusy.kept[k];
  const N = 32,
    c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true }),
    grab = (i) => {
      g.drawImage(s.img, i * s.tw, 0, s.tw, s.img.height, 0, 0, N, N);
      return g.getImageData(0, 0, N, N).data;
    },
    a = grab(f),
    b = s.n > 1 ? grab(f ? f - 1 : 1) : a,
    X1 = new Array(N).fill(0),
    Y1 = new Array(N).fill(0);
  for (let y = 1; y < N - 1; y++)
    for (let x = 1; x < N - 1; x++) {
      const i = (y * N + x) * 4,
        e =
          Math.abs(a[i + 1] - a[i + 5]) +
          Math.abs(a[i + 1] - a[i - 3]) +
          Math.abs(a[i + 1] - a[i + 1 + N * 4]),
        q = Math.max(a[i], a[i + 1], a[i + 2]) - Math.min(a[i], a[i + 1], a[i + 2]),
        mv = Math.abs(a[i + 1] - b[i + 1]),
        v = e + q * 0.4 + mv * 1.2,
        pull = 1 - 0.35 * Math.hypot(x / N - 0.5, y / N - 0.5);
      X1[x] += v * pull;
      Y1[y] += v * pull;
    }
  return (expBusy.kept[k] = { x: X1, y: Y1 });
}
expBusy.kept = {};
/** The middle of the stretch (a share of the whole) that holds the most. */
function expBest(L, part) {
  const n = L.length,
    w = clamp(Math.round(part * n), 1, n);
  let best = -1,
    at = 0.5;
  for (let i = 0; i + w <= n; i++) {
    let s = 0;
    for (let k = i; k < i + w; k++) s += L[k];
    s *= 1 - 0.12 * Math.abs((i + w / 2) / n - 0.5);
    if (s > best) {
      best = s;
      at = (i + w / 2) / n;
    }
  }
  return at;
}
/** The same project in another shape. Main shots keep in view what was in view, or else the busiest part of the picture; what lies over them keeps its size and stays inside. */
function expReshape(P, w, h) {
  if (Math.abs(P.w / P.h - w / h) < 0.002) return P;
  const Q = copyOf(P),
    ow = P.w,
    oh = P.h,
    M = Q.tracks.find((t) => t.main)?.id;
  Q.w = w;
  Q.h = h;
  Q.ratio = expRatio(w, h);
  const dims = (m, W, H, fit) => {
    const q = m.w / m.h;
    return fit === "stretch" ? [W, H] : q > W / H === (fit === "fill") ? [H * q, H] : [W, W / q];
  };
  const bend = (it, p, f) => {
    if (it.keys?.[p]?.length)
      for (const k of it.keys[p]) {
        const v = k.v;
        k.v = f(v, k.t);
        const r = Math.abs(v) > 1e-6 ? k.v / v : 1;
        k.oy *= r;
        k.iy *= r;
      }
    else setBase(it, p, f(getBase(it, p), 0));
  };
  for (const it of Q.items) {
    if (it.kind === "clip") {
      const m = src(it.src);
      if (!m?.w) continue;
      const a = dims(m, ow, oh, it.fit),
        b = dims(m, w, h, it.fit);
      if (it.tr === M && it.fit === "fill") {
        const s0 = val(it, "scale", it.dur / 2),
          still =
            !it.keys?.x?.length &&
            !it.keys?.y?.length &&
            Math.abs(it.x || 0) < 0.002 &&
            Math.abs(it.y || 0) < 0.002 &&
            !it.rot,
          q = still ? expBusy(m, fileTime(it, it.dur / 2)) : null;
        for (const [p, W0, W1, A, B] of [
          ["x", ow, w, a[0], b[0]],
          ["y", oh, h, a[1], b[1]],
        ]) {
          const more = B / W1 > (A / W0) * 1.02,
            shift = q && more ? ((0.5 - expBest(q[p], W1 / (B * s0))) * B * s0) / W1 : null;
          bend(it, p, (v, t) => {
            const s = val(it, "scale", t),
              room = Math.max(0, ((B * s) / W1 - 1) / 2),
              n = shift ?? (v * W0 * B) / (A * W1);
            return it.rot
              ? n
              : Math.abs(v) * W0 > Math.abs(A * s - W0) / 2 + 2
                ? n
                : clamp(n, -room, room);
          });
        }
      } else if (it.tr !== M) {
        const s0 = Math.max(0.05, val(it, "scale", it.dur / 2)),
          k = Math.min(
            (a[0] * Math.min(w, h)) / (b[0] * Math.min(ow, oh)),
            (0.9 * h) / (b[1] * s0),
            (0.96 * w) / (b[0] * s0),
          );
        const full = val(it, "scale", 0) * Math.min(a[0] / ow, a[1] / oh) > 0.98;
        if (!full) {
          bend(it, "scale", (v) => v * k);
          const s = val(it, "scale", it.dur / 2),
            hw = Math.max(0, 0.5 - (b[0] * s) / w / 2),
            hh = Math.max(0, 0.5 - (b[1] * s) / h / 2);
          bend(it, "x", (v) => clamp(v, -hw - 0.02, hw + 0.02));
          bend(it, "y", (v) => clamp(v, -hh - 0.02, hh + 0.02));
        }
      }
    } else if (SIZE[it.kind]) {
      let d;
      try {
        d = expWith(Q, () => SIZE[it.kind](it), { t: it.at + it.dur / 2 });
      } catch {
        continue;
      }
      const s = val(it, "scale", it.dur / 2),
        k = Math.min(1, (0.94 * w) / (d[0] * s), (0.94 * h) / (d[1] * s)),
        covers = d[0] * s >= ow * 0.98 && d[1] * s >= oh * 0.98;
      if (covers) {
        bend(it, "scale", (v) => v * Math.max(w / ow, h / oh));
        continue;
      }
      if (k < 1) bend(it, "scale", (v) => v * k);
      const hw = Math.max(0, 0.48 - (d[0] * s * k) / w / 2),
        hh = Math.max(0, 0.48 - (d[1] * s * k) / h / 2);
      if (!it.keys?.x?.length) it.x = clamp(it.x, -hw, hw);
      if (!it.keys?.y?.length) it.y = clamp(it.y, -hh, hh);
    }
  }
  return Q;
}

/* ══ 8. Drawing any second of any project ══ */
const expMine = new Map();
let expPicture = null,
  expDesk = null,
  expGlass = null;
/** The second picture engine: the one on the screen stays as it is while a file is made. */
const expPic = () => (expPicture ??= makePic(document.createElement("canvas"))),
  expOut = () => (expDesk ??= expBench());
function expPlayers(f) {
  const keep = [...players];
  players.clear();
  for (const [k, v] of expMine) players.set(k, v);
  Fine.on = true;
  try {
    return f();
  } finally {
    Fine.on = false;
    expMine.clear();
    for (const [k, v] of players) expMine.set(k, v);
    players.clear();
    for (const [k, v] of keep) players.set(k, v);
  }
}
const expFree = (keepIt = () => false) => {
  for (const [id, p] of expMine)
    if (!keepIt(id)) {
      if (!p.still) {
        p.el.pause();
        p.el.removeAttribute("src");
        p.el.load();
      }
      expMine.delete(id);
      expPicture?.forget(id);
    }
};
/** Waits until the films in use stand on their frame. */
const expArrive = (ms = 250) =>
  new Promise((ok) => {
    const L = [...expMine.values()].filter(
        (p) => !p.still && (p.el.seeking || p.el.readyState < 2),
      ),
      id = setTimeout(done, L.length ? ms : 8);
    let n = L.length;
    function done() {
      clearTimeout(id);
      for (const p of L)
        for (const e of ["seeked", "loadeddata", "error"]) p.el.removeEventListener(e, one);
      ok();
    }
    function one() {
      if (--n <= 0) done();
    }
    for (const p of L)
      for (const e of ["seeked", "loadeddata", "error"])
        p.el.addEventListener(e, one, { once: true });
  });
const expHear = (el, names, ms) =>
  new Promise((ok) => {
    const done = () => {
        clearTimeout(id);
        for (const n of names) el.removeEventListener(n, done);
        ok();
      },
      id = setTimeout(done, ms);
    for (const n of names) el.addEventListener(n, done);
  });
/** A film that was just opened says it is ready before its first frame can be drawn, and would come out black. One jump on the spot, and a look whether a dot of it can really be drawn, make sure. */
const expDot = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext(
  "2d",
  { willReadFrequently: true },
);
async function expPrime(p) {
  const { el } = p;
  if (el.readyState < 2 && !el.error) await expHear(el, ["loadeddata", "error"], 5000);
  if (!el.error && el.readyState) {
    const w = expHear(el, ["seeked", "error"], 2000);
    el.currentTime = el.currentTime;
    await w;
    for (let n = 0; n < 150; n++) {
      expDot.clearRect(0, 0, 1, 1);
      expDot.drawImage(el, 0, 0, 1, 1);
      if (expDot.getImageData(0, 0, 1, 1).data[3]) break;
      await new Promise((r) => setTimeout(r, 8));
    }
  }
  p.primed = true;
}
/** Stops the work when the system took the graphics chip away: everything read back from then on is black. Both engines are made anew next time. */
function expThere(gl) {
  if (!gl?.isContextLost()) return;
  expPicture = expDesk = null;
  throw new Error(
    T("The graphics chip stopped while the file was made. Nothing is lost: start it again"),
  );
}
/** Draws second t of a project at `res` times its size. False when something didn't arrive within `max`. */
async function expDraw(P, t, res, max = 5000) {
  const from = performance.now(),
    pic = expPic();
  for (;;) {
    expThere(pic.gl);
    const wait = expWith(P, () => expPlayers(() => pic.draw(t, false)), { res }),
      fresh = [...expMine.values()].filter((p) => !p.still && !p.primed);
    if (fresh.length) {
      await Promise.all(fresh.map(expPrime));
      continue;
    }
    if (!wait) return true;
    if (performance.now() - from > max || [...expMine.values()].some((p) => !p.still && p.el.error))
      return false;
    await expArrive();
  }
}
/** Sends the films on to second t at once, so they travel there while this frame is still being read back and packed. */
const expOnward = (P, t) =>
  expWith(P, () =>
    expPlayers(() => {
      for (const i of P.items)
        if (
          i.kind === "clip" &&
          !i.off &&
          t >= i.at &&
          t < i.at + i.dur &&
          players.get(i.id)?.primed
        )
          sync(i, t - i.at, false);
    }),
  );
/** Opens the films that are needed soon, and lets go of those that are over. */
function expAhead(P, t) {
  expWith(P, () =>
    expPlayers(() => {
      for (const i of P.items)
        if (i.kind === "clip" && !i.off && i.at > t && i.at < t + 1.5 && !players.has(i.id)) {
          const p = player(i);
          if (p && !p.still) p.el.currentTime = firstFrame(i);
        }
    }),
  );
  expFree((id) => {
    const i = P.items.find((q) => q.id === id);
    return i && i.at + i.dur > t - 3;
  });
}
/** How it stands with an item's file, asked the same way by the checks and by the export: "" is there, "lost" is gone, "soon" is still being prepared. */
const expFileOf = (i) => {
  if (!i.src) return "";
  const m = src(i.src);
  if (!m || m.lost) return "lost";
  return i.kind === "clip" && !m.url && !m.el ? "soon" : "";
};
const expNames = (L) => [
  ...new Set(L.map((i) => fileName(src(i.src)) || i.name || T("A missing file"))),
];
/** Takes files that can't be opened out of a project, so that one lost file never stops an export. Returns their names, and those of files that are still being prepared. */
const expLost = (P) => {
  const out = { lost: [], soon: [] };
  for (const i of P.items) {
    const how = i.off ? "" : expFileOf(i);
    if (!how) continue;
    i.off = true;
    out[how].push(i);
  }
  return { lost: expNames(out.lost), soon: expNames(out.soon) };
};
/** Waits for clips that are still being prepared, until they are there or the person leaves them out. */
async function expWaitFor(job) {
  const all = JSON.parse(job.was).items.filter(
      (i) => !i.off && (!job.only || job.only.includes(i.id)),
    ),
    soon1 = () => expNames(all.filter((i) => expFileOf(i) === "soon"));
  let L = soon1();
  if (!L.length) return;
  note(T("Waiting for {1}. Under Export you can go on without it", L.join(", ")));
  while ((L = soon1()).length && !job.without) {
    job.waits = L;
    job.stage = T("Waiting for {1}, which is still being prepared", L.join(", "));
    changed();
    if (job.stop) throw new ExpStop("Stopped");
    await restFor(700);
  }
  job.waits = null;
  changed();
}

/* ══ 9. Sound ══ */
/** Makes sound v times as fast without changing its pitch: short pieces are laid over each other where they fit best. */
function expFaster(chs, sr, v) {
  if (Math.abs(v - 1) < 1e-4) return chs;
  const N = chs[0].length,
    out = Math.round(N / v),
    hop = Math.round(sr * 0.02),
    L = hop * 2,
    look = Math.round(sr * 0.007),
    win = Float32Array.from(
      { length: L },
      (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / L),
    ),
    mono = new Float32Array(N);
  for (const c of chs) for (let i = 0; i < N; i++) mono[i] += c[i];
  const R = chs.map(() => new Float32Array(out + L)),
    sum = new Float32Array(out + L);
  let last = 0;
  for (let o = 0; o < out; o += hop) {
    const want = Math.round(o * v);
    let best = want;
    if (o) {
      const ref = last + hop;
      let top = -Infinity;
      for (let d = -look; d <= look; d += 2) {
        const a = want + d;
        if (a < 0 || a + hop >= N || ref + hop >= N) continue;
        let s = 0,
          e = 1e-6;
        for (let i = 0; i < hop; i += 6) {
          s += mono[a + i] * mono[ref + i];
          e += mono[a + i] ** 2;
        }
        s /= Math.sqrt(e);
        s -= Math.abs(d) * 1e-7;
        if (s > top) {
          top = s;
          best = a;
        }
      }
    }
    last = best;
    for (let i = 0; i < L; i++) {
      const a = best + i;
      sum[o + i] += win[i];
      if (a < 0 || a >= N) continue;
      for (let c = 0; c < chs.length; c++) R[c][o + i] += chs[c][a] * win[i];
    }
  }
  return R.map((r) => {
    const q = r.subarray(0, out);
    for (let i = 0; i < out; i++) q[i] /= Math.max(0.1, sum[i]);
    return q;
  });
}
const expPeak = (chs) => {
  let p = 0;
  for (const c of chs)
    for (let i = 0; i < c.length; i++) {
      const v = Math.abs(c[i]);
      if (v > p) p = v;
    }
  return p;
};
/** Names of the files that have sound and whose sound couldn't be read, mostly because memory ran out. */
const expMute = (P, { from, to }) => [
  ...new Set(
    P.items
      .filter((i) => i.src && !i.off && i.vol !== 0 && i.at < to && i.at + i.dur > from)
      .map((i) => src(i.src))
      .map((m) => (m?.of ? src(m.of) : m))
      .filter((m) => m && !m.buf && !m.quiet && m.slow && (m.kind === "audio" || m.wave))
      .map((m) => m.name),
  ),
];
/** Why a file wasn't made, in words for a person. The browser's own words stay in the console. */
const expWhy = (e) => {
  if (e instanceof RangeError || /memory|allocation|quota/i.test(e?.message || ""))
    return T(
      "There wasn't enough memory for this file. Your project is safe. Close other pages or choose a smaller size, and start it again",
    );
  return e instanceof TypeError || e instanceof DOMException || !e?.message
    ? T("Something went wrong")
    : T(e.message);
};
const expCanMix = () => typeof Mix !== "undefined" && typeof Mix.render === "function";
/** The whole sound of a job: mix, speed, cards, fades, loudness. Returns null when there is none to make. */
async function expSound(P, plan, o, sr) {
  if (!o.sound || !expCanMix()) return null;
  const b = await expWithLong(P, () => Mix.render(plan.from, plan.to, sr));
  let chs = Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) =>
    b.getChannelData(i).slice(),
  );
  if (chs.length < 2) chs.push(chs[0].slice());
  if (o.ch === 1) {
    const m = chs[0];
    for (let i = 0; i < m.length; i++) m[i] = (m[i] + chs[1][i]) / 2;
    chs = [m];
  }
  chs = expFaster(chs, sr, plan.speed);
  const N = Math.round(plan.total * sr),
    at = Math.round(plan.start * sr),
    edge = Math.round(sr * 0.006),
    body = Math.min(chs[0].length, N - at),
    cut0 = plan.from > 0.001,
    cut1 = plan.to < plan.whole - 0.001;
  chs = chs.map((c) => {
    const r = new Float32Array(N);
    r.set(c.subarray(0, body), at);
    for (let i = 0; i < edge && i < body; i++) {
      if (cut0) r[at + i] *= i / edge;
      if (cut1 || plan.end) r[at + body - 1 - i] *= i / edge;
    }
    return r;
  });
  const fi = Math.round((o.fadeIn || 0) * sr),
    fo = Math.round((o.fadeOut || 0) * sr);
  for (const c of chs) {
    for (let i = 0; i < fi && i < N; i++) c[i] *= Math.sin(((i / fi) * Math.PI) / 2);
    for (let i = 0; i < fo && i < N; i++) c[N - 1 - i] *= Math.sin(((i / fo) * Math.PI) / 2);
  }
  const buf = () => {
    const x = new AudioBuffer({ length: N, numberOfChannels: chs.length, sampleRate: sr });
    chs.forEach((c, i) => x.copyToChannel(c, i));
    return x;
  };
  let loud = null;
  const measure = () => {
    try {
      return Mix.loudness(buf()).integrated;
    } catch {
      return null;
    }
  };
  if (o.lufs) {
    for (let n = 0; n < 3; n++) {
      loud = measure();
      if (loud == null || loud < -60 || Math.abs(loud - o.lufs) < 0.3) break;
      const g = 10 ** ((o.lufs - loud) / 20);
      for (const c of chs) for (let i = 0; i < N; i++) c[i] *= g;
      if (typeof sndCeil === "function") sndCeil(chs, -1, sr);
      else {
        const p = expPeak(chs);
        if (p > 0.89) for (const c of chs) for (let i = 0; i < N; i++) c[i] *= 0.89 / p;
      }
    }
  }
  loud = measure();
  return { chs, sr, loud, peak: expPeak(chs), length: N };
}
const expOn = (C) => typeof C !== "undefined";
/** Which sound format this computer can write. */
async function expSoundKind(want, sr, ch, rate) {
  if (!expOn(globalThis.AudioEncoder)) return null;
  const aac = { codec: "mp4a.40.2", sampleRate: sr, numberOfChannels: ch, bitrate: rate },
    opus = { codec: "opus", sampleRate: 48000, numberOfChannels: ch, bitrate: rate };
  const ok = async (c) => {
    try {
      return (await AudioEncoder.isConfigSupported(c)).supported;
    } catch {
      return false;
    }
  };
  if (want !== "opus")
    for (const r of [rate, 192000, 160000, 128000, 96000])
      if (await ok({ ...aac, bitrate: r })) return { kind: "aac", cfg: { ...aac, bitrate: r } };
  if (await ok(opus)) return { kind: "opus", cfg: opus };
  return null;
}
/** How many samples a packet holds, read from the packet. What the browser says about it can't be trusted: some give the length of what they were fed. */
function expSamples(kind, d, sr) {
  if (kind === "aac") return 1024;
  const c = d[0] >> 3,
    ms = c < 12 ? [10, 20, 40, 60][c & 3] : c < 16 ? [10, 20][c & 1] : [2.5, 5, 10, 20][c & 3],
    n = [1, 2, 2, d[1] & 63][d[0] & 3];
  return Math.round((ms * n * sr) / 1000);
}
/** Packs sound. Silence is added behind, so that the last sound isn't cut by the packing. */
async function expPackSound(chs, sr, q) {
  const list = [];
  let desc = null,
    bad = null;
  const e = new AudioEncoder({
    output: (c, m) => {
      const d = new Uint8Array(c.byteLength);
      c.copyTo(d);
      list.push({
        data: d,
        n: expSamples(q.kind, d, sr),
      });
      if (m?.decoderConfig?.description && !desc) desc = expAsBytes(m.decoderConfig.description);
    },
    error: (x) => (bad = x),
  });
  e.configure(q.cfg);
  const N = chs[0].length,
    all = N + 4096,
    step = 4800,
    ch = chs.length;
  for (let i = 0; i < all; i += step) {
    const n = Math.min(step, all - i),
      d = new Float32Array(n * ch);
    for (let c = 0; c < ch; c++) if (i < N) d.set(chs[c].subarray(i, Math.min(N, i + n)), c * n);
    const a = new AudioData({
      format: "f32-planar",
      sampleRate: sr,
      numberOfFrames: n,
      numberOfChannels: ch,
      timestamp: Math.round((i / sr) * 1e6),
      data: d,
    });
    e.encode(a);
    a.close();
    if (bad) throw bad;
    if (i % (step * 40) === 0) await expRest();
  }
  await e.flush();
  e.close();
  if (bad) throw bad;
  if (q.kind === "aac" && !desc)
    desc = expN((2 << 11) | (EXP_RATES.indexOf(sr) << 7) | (ch << 3), 2);
  return { kind: q.kind, sr, ch, desc, rate: q.cfg.bitrate, chunks: list, length: N, skip: 0 };
}
const expLate = {};
/** How many samples of run-up this computer's sound packer puts in front. Measured with a click, once for each setting: guesses put sound 20 to 50 ms out. */
async function expRunUp(q, sr) {
  const key = JSON.stringify(q.cfg);
  if (key in expLate) return expLate[key];
  const at = Math.round(sr * 0.3),
    x = new Float32Array(Math.round(sr * 0.6));
  for (let i = 0; i < 24; i++) x[at + i] = 0.9 * Math.cos(i * 0.5) * (1 - i / 24);
  const chs = Array.from({ length: q.cfg.numberOfChannels }, () => x),
    p = await expPackSound(chs, sr, q);
  let guess =
    q.kind === "opus" ? (p.desc?.length >= 12 ? p.desc[10] + p.desc[11] * 256 : 312) : 1024;
  try {
    const got = [];
    let bad = null;
    const d = new AudioDecoder({
      output: (a) => {
        const f = new Float32Array(a.numberOfFrames);
        a.copyTo(f, { planeIndex: 0, format: "f32-planar" });
        got.push(f);
        a.close();
      },
      error: (e) => (bad = e),
    });
    d.configure({
      codec: q.cfg.codec,
      sampleRate: sr,
      numberOfChannels: q.cfg.numberOfChannels,
      ...(p.desc ? { description: p.desc } : {}),
    });
    let t = 0;
    for (const c of p.chunks) {
      d.decode(
        new EncodedAudioChunk({
          type: "key",
          timestamp: Math.round((t / sr) * 1e6),
          duration: Math.round((c.n / sr) * 1e6),
          data: c.data,
        }),
      );
      t += c.n;
    }
    await d.flush();
    d.close();
    if (bad) throw bad;
    const all = expCat2(got);
    let best = -1,
      when = 0;
    for (let k = 0; k + 24 < all.length; k++) {
      let s = 0;
      for (let i = 0; i < 24; i++) s += all[k + i] * x[at + i];
      if (s > best) {
        best = s;
        when = k;
      }
    }
    const late = when - at,
      cut = t - all.length;
    if (best > 0.5 && late >= -64 && late < 6000) {
      if (q.kind === "aac") guess = late + Math.max(0, cut);
    }
  } catch (e) {
    console.warn("run-up", e);
  }
  return (expLate[key] = guess);
}
const expCat2 = (L) => {
  const a = new Float32Array(L.reduce((n, x) => n + x.length, 0));
  let k = 0;
  for (const x of L) {
    a.set(x, k);
    k += x.length;
  }
  return a;
};

/* ══ 10. What a job can be set to ══ */
const EXP_BASE = {
  what: "all",
  shapes: ["9:16", "4:5", "1:1", "16:9"],
  shape: "same",
  format: "mp4",
  codec: "h264",
  profile: "auto",
  size: "project",
  w: 1080,
  h: 1920,
  lock: true,
  fps: "same",
  quality: "steps",
  step: 3,
  mbps: 8,
  most: 14,
  flow: "variable",
  qp: 22,
  mb: 16,
  cap: 0,
  keys: 2,
  worker: "auto",
  range: "limited",
  fine: false,
  sharp: 0,
  sound: true,
  acodec: "aac",
  akbps: 192,
  ch: 2,
  sr: 48000,
  lufs: 0,
  bits: 24,
  fit: 0,
  fitHow: "speed",
  caps: "burn",
  capKind: "srt",
  fadeIn: 0,
  fadeOut: 0,
  fadeC: "#000000",
  startOn: false,
  startText: "",
  startSub: "",
  startSecs: 1.5,
  endOn: false,
  endText: "",
  endSub: "",
  endSecs: 2,
  cardC: "#0e1a13",
  cardInk: "#ffffff",
  cardPic: "",
  mark: "none",
  markText: "",
  markPic: "",
  markAt: "br",
  markSize: 0.16,
  markOp: 0.7,
  name: "{name} {shape} {size}",
  colours: 128,
  dither: "spread",
  each: false,
  still: 4,
  loop: 0,
  picKind: "png",
  picQ: 0.92,
  every: 1,
};
const EXP_FORMATS = {
  mp4: ["MP4 video", "Plays everywhere"],
  webm: ["WebM video", "Small, for websites"],
  gif: ["GIF", "Moves in an email, no sound"],
  picture: ["One picture", "The frame at the playhead"],
  frames: ["Every frame as a picture", "In one zip, nothing lost"],
  wav: ["WAV sound", "Nothing lost"],
  m4a: ["M4A sound", "Small sound file"],
  captions: ["Captions or words", "srt, vtt or plain text"],
  edl: ["Cut list (EDL)", "For another editor"],
  fcpxml: ["Timeline (FCPXML)", "For another editor"],
  json: ["Project file", "Opens here again"],
};
const EXP_FPS = {
  10: [10, 1],
  12: [12, 1],
  15: [15, 1],
  20: [20, 1],
  23.976: [24000, 1001],
  24: [24, 1],
  25: [25, 1],
  29.97: [30000, 1001],
  30: [30, 1],
  50: [50, 1],
  60: [60, 1],
};
const EXP_STEPS = ["", "Smallest", "Light|quality", "Good", "High", "Best"],
  EXP_BITS = [0, 0.045, 0.075, 0.12, 0.18, 0.3],
  EXP_THRIFT = { h264: 1, h265: 0.65, vp9: 0.68, av1: 0.55 };
/** Parts of the picture an app covers, as shares from each side: top, right, bottom, left. Close, not exact: the apps move their buttons. */
const EXP_COVER = {
  reel: ["Instagram reel", 0.13, 0.14, 0.22, 0.05],
  story: ["Instagram story", 0.13, 0.05, 0.16, 0.05],
  tiktok: ["TikTok", 0.08, 0.13, 0.25, 0.05],
  shorts: ["YouTube Shorts", 0.11, 0.16, 0.22, 0.05],
  ad: ["an ad in reels and stories", 0.14, 0.06, 0.35, 0.06],
  edge: ["the edge of a screen", 0.05, 0.05, 0.05, 0.05],
};
/** What lies over this file: the buttons of the app on a tall one, only the edge of the screen on any other shape. */
const expCover = (v) => {
  const c = EXP_COVER[expReady(EX.ready)?.cover || "edge"];
  return v.H / v.W > 1.5 ? c : EXP_COVER.edge;
};
/** Ready-made settings. set: what differs from the plain settings. limit: [shortest s, longest s, most MB]. */
const EXP_READY = [
  [
    "reel",
    "Reel",
    "Instagram",
    "The size reels are shown at. Anything bigger is shrunk by the app, and looks worse for it.",
    { shape: "9:16", size: "1080", fps: "30", step: 4, lufs: -14 },
    [3, 180, 4000],
    "reel",
  ],
  [
    "story",
    "Story",
    "Instagram",
    "A story shows one minute at a time, so this stops at a cut before 60 seconds.",
    { shape: "9:16", size: "1080", fps: "30", step: 3, lufs: -14, fit: 60, fitHow: "cut" },
    [1, 60, 4000],
    "story",
  ],
  [
    "feed",
    "Feed video",
    "Instagram",
    "4:5 takes the most room in the feed.",
    { shape: "4:5", size: "1080", fps: "30", step: 4, lufs: -14 },
    [3, 180, 4000],
    "edge",
  ],
  [
    "cover",
    "Cover picture",
    "Instagram",
    "The frame at the playhead, for the grid.",
    { format: "picture", picKind: "jpeg", shape: "9:16", size: "1080" },
    null,
    "reel",
  ],
  [
    "tiktok",
    "TikTok video",
    "TikTok",
    "A higher rate than the app asks for, because it packs the file once more.",
    { shape: "9:16", size: "1080", fps: "30", quality: "rate", mbps: 12, most: 18, lufs: -14 },
    [3, 600, 500],
    "tiktok",
  ],
  [
    "tiktok15",
    "TikTok, 15 seconds",
    "TikTok",
    "Runs up to 8% faster, which is hardly heard, and then ends at a cut.",
    { shape: "9:16", size: "1080", fps: "30", step: 4, lufs: -14, fit: 15, fitHow: "both" },
    [3, 15.05, 500],
    "tiktok",
  ],
  [
    "shorts",
    "Shorts",
    "YouTube",
    "Up to three minutes, tall. Counts as a Short by its shape and length.",
    { shape: "9:16", size: "1080", fps: "same", step: 4, lufs: -14 },
    [1, 180, 4000],
    "shorts",
  ],
  [
    "yt1080",
    "Video, 1080p",
    "YouTube",
    "A little over the rate YouTube asks for, so its own copy starts from a good one.",
    {
      shape: "16:9",
      size: "1080",
      fps: "same",
      quality: "rate",
      mbps: 10,
      most: 15,
      lufs: -14,
      akbps: 192,
    },
    [1, 43200, 256000],
    "edge",
  ],
  [
    "yt4k",
    "Video, 4K",
    "YouTube",
    "A 4K upload gets a better copy from YouTube, even when people watch in 1080p.",
    {
      shape: "16:9",
      size: "2160",
      fps: "same",
      quality: "rate",
      mbps: 42,
      most: 60,
      lufs: -14,
      fine: false,
    },
    [1, 43200, 256000],
    "edge",
  ],
  [
    "fbreel",
    "Reel",
    "Facebook",
    "Same picture as Instagram, a little lighter.",
    { shape: "9:16", size: "1080", fps: "30", step: 3, lufs: -14 },
    [3, 90, 4000],
    "reel",
  ],
  [
    "fbfeed",
    "Feed video",
    "Facebook",
    "Square fits phone and computer alike.",
    { shape: "1:1", size: "1080", fps: "30", step: 3, lufs: -14 },
    [1, 14400, 4000],
    "edge",
  ],
  [
    "lifeed",
    "Feed video",
    "LinkedIn",
    "Most people watch without sound: the captions stay in the picture.",
    { shape: "4:5", size: "1080", fps: "30", step: 3, lufs: -14, caps: "both" },
    [3, 600, 5000],
    "edge",
  ],
  [
    "liwide",
    "Wide video",
    "LinkedIn",
    "For a talk or a demonstration watched on a computer.",
    { shape: "16:9", size: "1080", fps: "30", step: 3, lufs: -14, caps: "both" },
    [3, 600, 5000],
    "edge",
  ],
  [
    "x",
    "Post",
    "X",
    "Accounts without a plan can post 140 seconds.",
    { shape: "16:9", size: "1080", fps: "30", step: 3, profile: "high", lufs: -14 },
    [0.5, 140, 512],
    "edge",
  ],
  [
    "xtall",
    "Tall post",
    "X",
    "Opens full screen on a phone.",
    { shape: "9:16", size: "1080", fps: "30", step: 3, lufs: -14 },
    [0.5, 140, 512],
    "edge",
  ],
  [
    "pin",
    "Video pin",
    "Pinterest",
    "2:3 stands tallest between the other pins.",
    { shape: "2:3", size: "1080", fps: "30", step: 3, lufs: -14 },
    [4, 900, 2000],
    "edge",
  ],
  [
    "site",
    "Background, MP4",
    "Website",
    "No sound, so browsers let it start by itself. Held under 4 MB, so the page stays quick.",
    {
      shape: "16:9",
      size: "1080",
      fps: "25",
      quality: "size",
      mb: 4,
      sound: false,
      caps: "none",
      keys: 4,
    },
    [1, 30, 4],
    "edge",
  ],
  [
    "siteweb",
    "Background, WebM",
    "Website",
    "The same, about a third smaller. Put it before the MP4 in the page.",
    {
      format: "webm",
      codec: "vp9",
      shape: "16:9",
      size: "1080",
      fps: "25",
      quality: "size",
      mb: 2.5,
      sound: false,
      caps: "none",
      keys: 4,
    },
    [1, 30, 2.5],
    "edge",
  ],
  [
    "product",
    "Product page",
    "Website",
    "Square and light, next to the product pictures.",
    { shape: "1:1", size: "720", fps: "30", step: 3, lufs: -16 },
    [1, 60, 10],
    "edge",
  ],
  [
    "gif",
    "GIF for an email",
    "Email",
    "Mail programs don't play video. Few pictures a second and few colours keep it light.",
    {
      format: "gif",
      size: "custom",
      w: 480,
      h: 0,
      fps: "12",
      colours: 96,
      dither: "pattern",
      still: 8,
      sound: false,
    },
    [1, 8, 2],
    "edge",
  ],
  [
    "giffine",
    "GIF, finer",
    "Email",
    "More colours and a smoother move, for a short loop.",
    {
      format: "gif",
      size: "custom",
      w: 600,
      h: 0,
      fps: "15",
      colours: 255,
      dither: "spread",
      each: true,
      still: 3,
      sound: false,
    },
    [1, 5, 5],
    "edge",
  ],
  [
    "whatsapp",
    "WhatsApp, under 16 MB",
    "Message",
    "WhatsApp refuses a video over 16 MB. The rate is worked out to stay below.",
    { size: "720", fps: "30", quality: "size", mb: 15.5, profile: "main", akbps: 128, lufs: -14 },
    [1, 180, 16],
    "edge",
  ],
  [
    "adset",
    "All four shapes",
    "Ad sets",
    "One file for every place an ad can show. Each shot is moved so that what matters stays in view.",
    { what: "shapes", size: "1080", fps: "30", step: 4, lufs: -14, name: "{name} {shape} {date}" },
    [1, 60, 4000],
    "ad",
  ],
  [
    "adtall",
    "Ad in reels and stories",
    "Ad sets",
    "Tall, 15 seconds. The lower third stays free for the button.",
    { shape: "9:16", size: "1080", fps: "30", step: 4, lufs: -14, fit: 15, fitHow: "both" },
    [1, 60, 4000],
    "ad",
  ],
  [
    "adparts",
    "One file for each part",
    "Ad sets",
    "Cuts at your markers, to try several openings against each other.",
    {
      what: "markers",
      shape: "same",
      size: "1080",
      fps: "30",
      step: 4,
      lufs: -14,
      name: "{name} {part} {shape}",
    },
    [1, 60, 4000],
    "ad",
  ],
  [
    "master",
    "Master",
    "Keep and share",
    "The best this browser can make, at the size of the project. Make later copies from this one.",
    {
      size: "project",
      step: 5,
      keys: 1,
      fine: true,
      akbps: 192,
      lufs: 0,
      name: "{name} master {date}",
    },
    null,
    "edge",
  ],
  [
    "frames",
    "Every frame, nothing lost",
    "Keep and share",
    "PNG pictures in a zip. Big, and exact to the last dot.",
    { format: "frames", picKind: "png", size: "project" },
    null,
    "edge",
  ],
  [
    "review",
    "Copy to look at",
    "Keep and share",
    "Small, with a mark over it, so nobody posts it by accident.",
    {
      size: "720",
      fps: "25",
      step: 2,
      mark: "text",
      markText: "For review",
      markAt: "tl",
      markSize: 0.22,
      markOp: 0.75,
      akbps: 96,
      name: "{name} review {date}",
    },
    null,
    "edge",
  ],
  [
    "sound",
    "Sound only, WAV",
    "Keep and share",
    "The finished mix, nothing lost.",
    { format: "wav", bits: 24 },
    null,
    "edge",
  ],
].map(([id, name, cat, why, set, limit, cover]) => ({ id, name, cat, why, set, limit, cover }));
/** What the page is set to, the queue, and what this computer can write. */
const EX = {
  o: { ...EXP_BASE, ...EXP_READY[0].set },
  ready: "reel",
  mine: [],
  q: "",
  jobs: [],
  on: false,
  hold: false,
  job: null,
  can: null,
  trial: {},
  look: null,
  looked: null,
  spots: {},
  safe: true,
  n: 1,
  kept: [],
};
const expReady = (id) =>
  EXP_READY.find((p) => p.id === id) || EX.mine.find((p) => p.id === id || p.name === id);
const expSet = (set = {}) => {
  const o = { ...EXP_BASE, ...set };
  if (o.format === "webm" && !["vp9", "av1"].includes(o.codec)) o.codec = "vp9";
  return o;
};
const expMoving = (o) => ["mp4", "webm", "gif", "frames"].includes(o.format),
  expPacked = (o) => o.format === "mp4" || o.format === "webm",
  expSeen = (o) => expMoving(o) || o.format === "picture";

/* ── What is captions and what is a title ── */
const expIsCap = (i) =>
  i.kind === "text" &&
  !!(i.cap || i.caption || i.captions || i.capOf || i.group === "captions" || i.role === "caption");
const expWords = (P) => {
  const show = new Set(P.tracks.filter((t) => !t.hide).map((t) => t.id));
  return P.items
    .filter((i) => i.kind === "text" && !i.off && show.has(i.tr) && (i.text || "").trim())
    .sort((a, b) => a.at - b.at);
};
/** The words that go in a caption file: the captions, or all words on the picture when there are none. */
const expCaps = (P) => {
  const L = expWords(P),
    c = L.filter(expIsCap);
  return c.length ? c : L;
};
function expCapFile(P, plan, kind) {
  const L = expCaps(P)
    .map((i) => ({
      a: Math.max(0, (i.at - plan.from) / plan.speed + plan.start),
      b: Math.min(plan.total - plan.end, (i.at + i.dur - plan.from) / plan.speed + plan.start),
      s: i.text.trim(),
    }))
    .filter((c) => c.b - c.a > 0.05);
  for (let i = 0; i < L.length - 1; i++)
    if (L[i].b > L[i + 1].a && L[i + 1].a > L[i].a + 0.2) L[i].b = L[i + 1].a;
  const at = (t, c) => {
    const ms = Math.round(t * 1000);
    return (
      [Math.floor(ms / 36e5), Math.floor(ms / 6e4) % 60, Math.floor(ms / 1000) % 60]
        .map(two)
        .join(":") +
      c +
      String(ms % 1000).padStart(3, "0")
    );
  };
  if (kind === "txt") return L.map((c) => c.s.replace(/\n/g, " ")).join("\n") + "\n";
  if (kind === "vtt")
    return (
      "WEBVTT\n\n" +
      L.map(
        (c, i) =>
          `${i + 1}\n${at(c.a, ".")} --> ${at(c.b, ".")}\n${c.s.replace(/-->/g, "->").replace(/&/g, "&amp;").replace(/</g, "&lt;")}\n`,
      ).join("\n")
    );
  return L.map(
    (c, i) =>
      `${i + 1}\r\n${at(c.a, ",")} --> ${at(c.b, ",")}\r\n${c.s.replace(/\n/g, "\r\n")}\r\n`,
  ).join("\r\n");
}

/* ── Shape, size, length ── */
const expEven = (v) => Math.max(16, Math.round(v / 2) * 2);
/** The project turned into the shape of a job, and the size of its file in dots. */
function expShaped(P, o) {
  let w = P.w,
    h = P.h;
  if (o.shape !== "same" && EXP_SHAPE[o.shape]) [w, h] = EXP_SHAPE[o.shape];
  if (o.size === "custom") {
    const cw = o.w || (o.h * w) / h,
      ch = o.h || (o.w * h) / w,
      k = Math.min(w, h) / Math.min(cw, ch);
    if (o.w && o.h && Math.abs(cw / ch - w / h) > 0.01) {
      w = Math.round(cw * k);
      h = Math.round(ch * k);
    }
    return { P: expReshape(P, w, h), W: expEven(cw), H: expEven(ch) };
  }
  const k =
    o.size === "project"
      ? o.shape === "same"
        ? 1
        : Math.min(P.w, P.h) / Math.min(w, h)
      : +o.size / Math.min(w, h);
  return { P: expReshape(P, w, h), W: expEven(w * k), H: expEven(h * k) };
}
const expCuts = (P, a, b) => {
  const M = P.tracks.find((t) => t.main)?.id;
  return P.items
    .filter((i) => i.tr === M)
    .map((i) => i.at + i.dur)
    .filter((t) => t > a + 0.3 && t < b + 0.001)
    .sort((x, y) => x - y);
};
/** What fitting to a length would do: {from, to, speed, say}. Speed goes up by 8% at most. */
function expFit(P, a, b, secs1, how, extra = 0) {
  const goal = secs1 - extra,
    L = b - a;
  if (!secs1) return { to: b, speed: 1, say: "" };
  if (goal <= 0.5) return { to: b, speed: 1, say: T("The cards alone are longer than that") };
  if (L <= goal + 0.02)
    return { to: b, speed: 1, say: T("Already inside {1} s. Nothing changes", secs1), fits: true };
  const need = L / goal,
    cut = (g) => expCuts(P, a, a + g + 0.02).pop(),
    no = T("There's no cut before {1} s", secs1);
  if (how === "speed") {
    const v = Math.min(1.08, need),
      end = L / v + extra;
    return {
      to: b,
      speed: v,
      fits: need <= 1.0801,
      say:
        need <= 1.0801
          ? T("{1}% faster, all shots stay", num((v - 1) * 100, 1))
          : T(
              "8% faster still gives {1} s. It would take {2}%. End at a cut as well",
              num(end, 1),
              num((need - 1) * 100, 0),
            ),
    };
  }
  if (how === "cut") {
    const c = cut(goal);
    return c == null
      ? { to: b, speed: 1, say: no }
      : {
          to: c,
          speed: 1,
          fits: true,
          say: T("Ends at the cut at {1}. The last {2} s are left out", tc(c), num(b - c, 1)),
        };
  }
  if (need <= 1.08)
    return {
      to: b,
      speed: need,
      fits: true,
      say: T("{1}% faster, all shots stay", num((need - 1) * 100, 1)),
    };
  const c = cut(goal * 1.08);
  if (c == null) return { to: b, speed: 1, say: no };
  const v = Math.max(1, (c - a) / goal);
  return {
    to: c,
    speed: v,
    fits: true,
    say: T(
      "Ends at the cut at {1}{2}. The last {3} s are left out",
      tc(c),
      v > 1.001 ? T(" and runs {1}% faster", num((v - 1) * 100, 1)) : "",
      num(b - c, 1),
    ),
  };
}
/** When each frame of a job happens. */
function expPlan(P, o, part) {
  const whole = expWith(P, length);
  if (!whole) throw new Error(T("There is nothing on the timeline yet"));
  let from = clamp(part?.from ?? 0, 0, whole),
    to = clamp(part?.to ?? whole, 0, whole);
  if (to - from < 0.04) throw new Error(T("That part is too short to make a file of"));
  const cards = expMoving(o) || ["wav", "m4a"].includes(o.format),
    start = cards && o.startOn ? clamp(+o.startSecs, 0.3, 20) : 0,
    end = cards && o.endOn ? clamp(+o.endSecs, 0.3, 20) : 0,
    f = expFit(P, from, to, +o.fit, o.fitHow, start + end);
  to = f.to;
  const [num, den] = EXP_FPS[o.fps === "same" ? P.fps : o.fps] || [P.fps || 30, 1],
    body = (to - from) / f.speed,
    frames = Math.max(1, Math.round(((start + body + end) * num) / den));
  return {
    from,
    to,
    whole,
    speed: f.speed,
    fit: f,
    start,
    end,
    body,
    num,
    den,
    fps: num / den,
    frames,
    total: (frames * den) / num,
  };
}
/** The file name from its pieces. */
function expName(o, x) {
  const d = new Date(),
    day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`,
    v = {
      name: ($("#name")?.value || "My video").trim(),
      shape: (x.shape || "").replace(":", "x"),
      size: x.W ? `${x.W}x${x.H}` : "",
      date: day,
      part: x.part || "",
      place: x.place || "",
      fps: x.fps ? +x.fps.toFixed(2) + "fps" : "",
      codec: expPacked(o) ? o.codec : "",
    };
  return (
    (o.name || "{name}")
      .replace(/\{(\w+)\}/g, (q, k) => v[k] ?? "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "My video"
  );
}

/* ── Rate ── */
const expRound = (v) => Math.round(v / 1000) * 1000;
/** Bits a second for picture and sound, by quality step, by hand or by the size the file may have. */
function expRate(o, W, H, plan) {
  const a = o.sound && expCanMix() ? o.akbps * 1000 : 0,
    px = W * H * Math.pow(plan.fps, 0.85) * Math.pow(30, 0.15),
    good = px * EXP_BITS[3] * EXP_THRIFT[o.codec];
  let v =
    o.quality === "rate"
      ? o.mbps * 1e6
      : o.quality === "size"
        ? 0
        : px * EXP_BITS[o.step] * EXP_THRIFT[o.codec];
  const limit = o.quality === "size" ? +o.mb : +o.cap || 0;
  let held = false;
  if (limit) {
    const room = (limit * 1e6 * 8 * 0.955) / plan.total - a - 4000;
    if (o.quality === "size") {
      const top = px * EXP_BITS[5] * EXP_THRIFT[o.codec];
      held = room < top;
      v = Math.min(top, room);
    } else if (room < v) {
      v = room;
      held = true;
    }
  }
  if (o.quality === "steady") v = px * 0.09 * Math.pow(2, (26 - o.qp) / 6) * EXP_THRIFT[o.codec];
  return {
    v: expRound(Math.max(v, 40000)),
    a,
    limit,
    held,
    tight: v < good * 0.35,
    short: v < 40000,
  };
}
/** The smallest H.264 or H.265 level that holds the picture. */
function expLevel(kind, W, H, fps, rate) {
  const mb = Math.ceil(W / 16) * Math.ceil(H / 16),
    s = mb * fps;
  if (kind === "h264") {
    const L = [
      [30, 1620, 40500, 10e6],
      [31, 3600, 108000, 14e6],
      [32, 5120, 216000, 20e6],
      [40, 8192, 245760, 20e6],
      [42, 8704, 522240, 50e6],
      [50, 22080, 589824, 135e6],
      [51, 36864, 983040, 240e6],
      [52, 36864, 2073600, 240e6],
      [62, 139264, 16711680, 800e6],
    ];
    return (L.find((l) => mb <= l[1] && s <= l[2] && rate <= l[3]) || L[8])[0];
  }
  const px = W * H,
    r = px * fps,
    L = [
      [90, 552960, 16588800, 6e6],
      [93, 983040, 33177600, 10e6],
      [120, 2228224, 66846720, 12e6],
      [123, 2228224, 133693440, 20e6],
      [150, 8912896, 267386880, 25e6],
      [153, 8912896, 534773760, 40e6],
      [156, 8912896, 1069547520, 60e6],
      [186, 35651584, 4278190080, 240e6],
    ];
  return (L.find((l) => px <= l[1] && r <= l[2] && rate <= l[3]) || L[7])[0];
}
const expHex = (n) => n.toString(16).padStart(2, "0").toUpperCase();
/** Settings this computer's packer really takes for a job, tried from the best down. */
async function expPacker(o, W, H, fps, rate) {
  if (!expOn(globalThis.VideoEncoder))
    throw new Error(T("This browser can't pack video. A GIF, pictures and sound still work"));
  const names = [],
    lv = expLevel(o.codec, W, H, fps, rate),
    up =
      {
        30: [31, 40, 51],
        31: [40, 51],
        32: [40, 51],
        40: [42, 51],
        42: [51, 52],
        50: [51, 52],
        51: [52],
      }[lv] || [];
  if (o.codec === "h264")
    for (const [k, p] of [
      ["high", "6400"],
      ["main", "4D00"],
      ["baseline", "42E0"],
    ]) {
      if (o.profile !== "auto" && o.profile !== k) continue;
      for (const l of [lv, ...up])
        names.push([`avc1.${p}${expHex(l)}`, T("H.264 {1}, level {2}", T(k), num(l / 10, 1))]);
    }
  else if (o.codec === "h265")
    for (const l of [lv, 153, 186])
      names.push([`hvc1.1.6.L${l}.B0`, T("H.265 main, level {1}", num(l / 30, 1))]);
  else {
    const i = { 90: 4, 93: 5, 120: 8, 123: 9, 150: 12, 153: 13, 156: 14, 186: 16 }[lv];
    if (o.codec === "av1")
      for (const l of [i, 13])
        names.push([`av01.0.${two(l)}M.08`, T("AV1 main, level {1}.{2}", 2 + (l >> 2), l & 3)]);
    else
      for (const l of [{ 4: 30, 5: 31, 8: 40, 9: 41, 12: 50, 13: 51, 14: 52, 16: 60 }[i], 51])
        names.push([`vp09.00.${l}.08`, T("VP9, level {1}", num(l / 10, 1))]);
  }
  const ways = {
    auto: ["no-preference", "prefer-hardware", "prefer-software"],
    hardware: ["prefer-hardware"],
    exact: ["prefer-software"],
  }[o.worker];
  for (const way of ways)
    for (const [codec, say] of names) {
      const cfg = {
        codec,
        width: W,
        height: H,
        framerate: fps,
        latencyMode: "quality",
        hardwareAcceleration: way,
        bitrateMode: o.quality === "steady" ? "quantizer" : o.flow,
        ...(o.quality === "steady" ? {} : { bitrate: rate }),
        ...(o.codec === "h264"
          ? { avc: { format: "avc" } }
          : o.codec === "h265"
            ? { hevc: { format: "hevc" } }
            : {}),
      };
      try {
        if ((await VideoEncoder.isConfigSupported(cfg)).supported)
          return {
            cfg,
            say:
              way === "prefer-hardware"
                ? T("{1}, by the graphics chip", say)
                : way === "prefer-software"
                  ? T("{1}, by the processor", say)
                  : say,
          };
      } catch {}
    }
  throw new Error(
    T(
      "This computer can't pack {1}{2} at {3} by {4}{5}. {6}",
      { h264: "H.264", h265: "H.265", av1: T("AV1"), vp9: T("VP9") }[o.codec],
      o.profile !== "auto" && o.codec === "h264" ? " " + o.profile : "",
      W,
      H,
      o.worker !== "auto" ? T(" that way") : "",
      o.quality === "steady" ? T("Try another quality setting") : T("Try another format or size"),
    ),
  );
}
/** Asks once what this computer can write, so the page only offers that. */
async function expCanDo() {
  if (EX.can) return EX.can;
  const c = {},
    t = { ...EXP_BASE };
  for (const codec of ["h264", "h265", "av1", "vp9"])
    try {
      await expPacker({ ...t, codec }, 1080, 1920, 30, 8e6);
      c[codec] = true;
    } catch {
      c[codec] = false;
    }
  for (const p of ["high", "main", "baseline"])
    try {
      await expPacker({ ...t, profile: p }, 1080, 1920, 30, 8e6);
      c[p] = true;
    } catch {
      c[p] = false;
    }
  for (const codec of ["h264", "h265", "av1", "vp9"])
    try {
      c["steady-" + codec] =
        c[codec] && !!(await expPacker({ ...t, codec, quality: "steady" }, 1080, 1920, 30, 8e6));
    } catch {
      c["steady-" + codec] = false;
    }
  for (const w of ["hardware", "exact"])
    try {
      await expPacker({ ...t, worker: w }, 1080, 1920, 30, 8e6);
      c[w] = true;
    } catch {
      c[w] = false;
    }
  c.aac = (await expSoundKind("aac", 48000, 2, 192000))?.kind === "aac";
  c.opus = (await expSoundKind("opus", 48000, 2, 128000))?.kind === "opus";
  EX.can = c;
  changed();
  return c;
}

/** What the editor needs and this browser doesn't have, in plain words. Empty when all is there. */
async function expLacks() {
  const L = [];
  if (!Pic.gl)
    L.push(
      T("It can't show or make the picture of your video: WebGL2 is missing or switched off."),
    );
  const film = await expPacker({ ...EXP_BASE }, 720, 1280, 30, 4e6).catch(() => null);
  if (!film) L.push(T("It can't make the finished video file."));
  const snd = await expSoundKind("aac", 48000, 2, 192000);
  if (!snd) L.push(T("It can't pack sound, so a finished video would have none."));
  else if (film && snd.kind === "opus")
    L.push(T("It packs sound as Opus and not as AAC. Some apps play such a file without sound."));
  return L;
}
/** Said before someone starts, not after an hour of work. Once per visit. */
async function sayLacks() {
  const L = await expLacks();
  if (!L.length) return;
  // Opus instead of AAC is worth a line, not a window over the page. The export says it again.
  if (Pic.gl && L.length === 1 && expOn(globalThis.VideoEncoder) && expOn(globalThis.AudioEncoder))
    return void note(L[0]);
  try {
    if (sessionStorage.getItem("clip-lacks")) return;
    sessionStorage.setItem("clip-lacks", "1");
  } catch {}
  if ($("#dlg").open) return void note(L[0]);
  dialog(
    `<h2>${T("This browser can't do everything here")}</h2>${L.map((s) => `<p>${esc(s)}</p>`).join("")}<p>${T("What you make is kept in your project. Open the same page in an up-to-date Chrome or Edge to do the rest.")}</p><div class="row"><button class="go" data-act="shut">${T("Go on here")}</button></div>`,
  ).className = "";
}

/* ══ 11. Making one file ══ */
let expKeyNo = 0;
const expSheet = (W, H, f) => {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  f(c.getContext("2d"));
  c._key = ++expKeyNo;
  return c;
};
const expPix = (id) => {
  const m = src(id);
  return m?.kind === "image" ? m.el || m.strip?.img : null;
};
const EXP_PLACES = {
  tl: "Top left",
  tc: "Top",
  tr: "Top right",
  cl: "Left",
  c: "Middle",
  cr: "Right",
  bl: "Bottom left",
  bc: "Bottom",
  br: "Bottom right",
  all: "All over, slanted",
};
/** The mark over the picture, or null. */
function expMark(o, W, H) {
  const pic = o.mark === "picture" ? expPix(o.markPic) : null,
    text = o.mark === "text" ? o.markText.trim() : "";
  if (!pic && !text) return null;
  return expSheet(W, H, (g) => {
    const w = Math.max(12, o.markSize * W),
      pad = Math.min(W, H) * 0.035;
    let h, draw;
    if (pic) {
      h = (w * pic.height) / pic.width;
      draw = (x, y) => g.drawImage(pic, x, y, w, h);
    } else {
      g.font = "700 100px Archivo, sans-serif";
      const k = w / Math.max(1, g.measureText(text).width);
      h = 100 * k;
      draw = (x, y) => {
        g.font = `700 ${100 * k}px Archivo, sans-serif`;
        g.textBaseline = "alphabetic";
        g.shadowColor = "rgba(0,0,0,.45)";
        g.shadowBlur = h * 0.12;
        g.fillStyle = "#fff";
        g.fillText(text, x, y + h * 0.78);
      };
    }
    g.globalAlpha = o.markOp;
    g.imageSmoothingQuality = "high";
    if (o.markAt === "all") {
      g.translate(W / 2, H / 2);
      g.rotate(-0.45);
      const sx = w * 1.6,
        sy = Math.max(h * 3.2, H / 9),
        n = Math.ceil(Math.hypot(W, H) / 2 / sx) + 1,
        r = Math.ceil(Math.hypot(W, H) / 2 / sy);
      for (let y = -r; y <= r; y++)
        for (let x = -n; x <= n; x++) draw(x * sx - w / 2 + (y % 2 ? sx / 2 : 0), y * sy - h / 2);
      return;
    }
    const a = o.markAt,
      x = /l$/.test(a) ? pad : /r$/.test(a) ? W - w - pad : (W - w) / 2,
      y = a[0] === "t" ? pad : a[0] === "b" ? H - h - pad : (H - h) / 2;
    draw(x, y);
  });
}
/** A card before or after the video: a colour, a picture from the library and one or two lines. */
function expCard(o, side, W, H) {
  const big = (o[side + "Text"] || "").trim(),
    small = (o[side + "Sub"] || "").trim(),
    pic = expPix(o.cardPic),
    m = Math.min(W, H);
  return expSheet(W, H, (g) => {
    g.fillStyle = o.cardC;
    g.fillRect(0, 0, W, H);
    g.fillStyle = o.cardInk;
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.imageSmoothingQuality = "high";
    const lines = (s, font, size, most) => {
      let k = size,
        L;
      for (;;) {
        g.font = `${font} ${k}px Archivo, sans-serif`;
        L = [""];
        for (const w of s.split(/\s+/)) {
          const q = (L[L.length - 1] + " " + w).trim();
          if (g.measureText(q).width > W * 0.84 && L[L.length - 1]) L.push(w);
          else L[L.length - 1] = q;
        }
        if ((L.length <= most && L.every((l) => g.measureText(l).width < W * 0.86)) || k < 12)
          return { L, k, f: g.font };
        k *= 0.92;
      }
    };
    const a = big && lines(big, 800, m * 0.105, 3),
      b = small && lines(small, 500, m * 0.045, 3),
      ph = pic ? Math.min(m * 0.3, (m * 0.6 * pic.height) / pic.width) : 0,
      gap = m * 0.05,
      all =
        ph +
        (pic && (a || b) ? gap : 0) +
        (a ? a.L.length * a.k * 1.08 : 0) +
        (b ? (a ? gap * 0.6 : 0) + b.L.length * b.k * 1.35 : 0);
    let y = (H - all) / 2;
    if (pic) {
      const pw = (ph * pic.width) / pic.height;
      g.drawImage(pic, (W - pw) / 2, y, pw, ph);
      y += ph + gap;
    }
    if (a) {
      g.font = a.f;
      for (const l of a.L) {
        g.fillText(l, W / 2, y + a.k * 0.84);
        y += a.k * 1.08;
      }
      y += gap * 0.6;
    }
    if (b) {
      g.font = b.f;
      g.globalAlpha = 0.8;
      for (const l of b.L) {
        g.fillText(l, W / 2, y + b.k);
        y += b.k * 1.35;
      }
    }
  });
}
const expRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
/** Everything that finishes a frame of a job, ready to ask for any moment. */
function expFinish(o, plan, W, H) {
  const over = expMark(o, W, H),
    A = plan.start ? expCard(o, "start", W, H) : null,
    B = plan.end ? expCard(o, "end", W, H) : null,
    x = 0.35,
    fadeC = expRgb(o.fadeC);
  return (t) => {
    const end = plan.start + plan.body;
    let card = null,
      k = 0;
    if (A && t < plan.start + x) {
      card = A;
      k = t < plan.start ? 1 : 1 - (t - plan.start) / x;
    }
    if (B && t > end - x) {
      card = B;
      k = t > end ? 1 : 1 - (end - t) / x;
    }
    k = k * k * (3 - 2 * k);
    return {
      at: plan.from + clamp(t - plan.start, 0, plan.body - 0.25 / plan.fps) * plan.speed,
      hidden: k >= 1,
      d: {
        sharp: o.sharp,
        over,
        card,
        cardK: k,
        fadeC,
        fade: Math.max(
          o.fadeIn ? clamp(1 - t / o.fadeIn, 0, 1) : 0,
          o.fadeOut ? clamp(1 - (plan.total - t) / o.fadeOut, 0, 1) : 0,
        ),
      },
    };
  };
}
/** How large the picture is worked out before it is shrunk to the file's size. */
const expFine = (o, P, W, H) => {
  const most = 4096 / Math.max(W, H);
  return o.fine ? clamp(Math.max(2, P.w / W), 1, Math.max(1, Math.min(4, most))) : 1;
};
class ExpStop extends Error {}
/** Between two frames: stop, wait, and leave time for the rest of the page. */
async function expGate(job) {
  do {
    if (job.stop) throw new ExpStop("Stopped");
    if (!(EX.hold || job.hold)) break;
    job.idle = (job.idle || 0) + 100;
    await new Promise((r) => setTimeout(r, 100));
  } while (true);
  await (S.work === "export" ? expRest() : new Promise((r) => setTimeout(r, 2)));
}
/** Every letter the file shows is fetched before the first frame: a font comes in parts, and the part with ő and ű only when they are asked for. */
const expLetters = (P, o) =>
  lettersIn(P.items, [o.startText, o.startSub, o.endText, o.endSub, o.markText].join(" "));
/** Draws the frames of a job one after the other and hands each to `use`. only: just these frame numbers. */
async function expFrames(job, P, plan, W, H, use, only) {
  const o = job.o,
    res = (W * expFine(o, P, W, H)) / P.w,
    finish = expFinish(o, plan, W, H),
    desk = expOut(),
    list = only || Array.from({ length: plan.frames }, (_, i) => i),
    times = [];
  await expLetters(P, o);
  for (const [n, i] of list.entries()) {
    await expGate(job);
    const t0 = performance.now(),
      f = finish(((i + 0.5) * plan.den) / plan.num);
    if (!f.hidden) {
      await fullNear(P, f.at, job);
      if (!(await expDraw(P, f.at, res))) {
        // A film that hangs is opened again once. If its picture still doesn't come, the person is told where.
        expFree((id) => {
          const p = expMine.get(id);
          return p.still || (p.el.readyState >= 2 && !p.el.seeking);
        });
        if (!(await expDraw(P, f.at, res))) (job.missed ??= []).push(f.at);
      }
      if (n % 15 === 0) expAhead(P, f.at);
    }
    desk.frame(f.hidden ? null : expPic().canvas, W, H, f.d);
    const next = list[n + 1] == null ? null : finish(((list[n + 1] + 0.5) * plan.den) / plan.num);
    if (next && !next.hidden) expOnward(P, next.at);
    await use(i, desk, n);
    expThere(desk.gl);
    times.push(performance.now() - t0);
    if (times.length > 24) times.shift();
    job.at = n + 1;
    job.of = list.length;
    const ms = times.reduce((a, b) => a + b, 0) / times.length;
    job.fps = 1000 / ms;
    job.left = ((list.length - n - 1) * ms) / 1000;
    job.k = job.k0 + (job.k1 - job.k0) * ((n + 1) / list.length);
    job.ms = ms;
    if (n % 6 === 0) job.show = true;
  }
}
/** Packs the picture of a job. Goes again with a lower rate when the file or one second of it is over what was allowed. */
async function expFilm(job, P, plan, W, H, rate, also = 0) {
  const o = job.o,
    full = o.range === "full";
  let bits = rate.v;
  for (let go = 0; ; go++) {
    const q = await expPacker(o, W, H, plan.fps, bits),
      chunks = [];
    let desc = null,
      bad = null;
    job.codec = q.say;
    job.stage = go ? T("Again, a little lighter") : T("Making the picture");
    const e = new VideoEncoder({
      output: (c, m) => {
        const d = new Uint8Array(c.byteLength);
        c.copyTo(d);
        chunks.push({ data: d, key: c.type === "key", ts: c.timestamp });
        if (m?.decoderConfig?.description && !desc) desc = expAsBytes(m.decoderConfig.description);
      },
      error: (x) => (bad = x),
    });
    e.configure(q.cfg);
    const every = Math.max(1, Math.round(o.keys * plan.fps));
    try {
      await expFrames(job, P, plan, W, H, async (i, desk) => {
        const y = desk.yuv(full),
          f = new VideoFrame(y, {
            format: "I420",
            codedWidth: W,
            codedHeight: H,
            timestamp: Math.round((i * 1e6 * plan.den) / plan.num),
            duration: Math.round((1e6 * plan.den) / plan.num),
            colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: full },
          });
        e.encode(f, {
          keyFrame: i % every === 0,
          ...(o.quality === "steady"
            ? {
                [{ h264: "avc", h265: "hevc", av1: "av1", vp9: "vp9" }[o.codec]]: {
                  quantizer:
                    o.codec === "h264" || o.codec === "h265" ? o.qp : Math.round(o.qp * 1.2),
                },
              }
            : {}),
        });
        f.close();
        while (e.encodeQueueSize > 5 && !bad) await expRest();
        if (bad) throw bad;
      });
      await e.flush();
    } finally {
      if (e.state !== "closed") e.close();
    }
    if (bad) throw bad;
    if (!chunks.length) throw new Error(T("The packer gave nothing back. Try another format"));
    if (o.codec === "av1")
      for (const c of chunks) {
        const u = expObus(c.data).filter((x) => x[0] === 2);
        if (u.length) {
          const keepIt = expObus(c.data)
            .filter((x) => x[0] !== 2)
            .map((x) => c.data.slice(x[1], x[2]));
          c.data = expCat(keepIt);
        }
      }
    const size = chunks.reduce((n, c) => n + c.data.length, 0) + also;
    let sec = 0;
    for (let a = 0, b = 0, s = 0; b < chunks.length; b++) {
      s += chunks[b].data.length;
      while (b - a >= plan.fps) s -= chunks[a++].data.length;
      sec = Math.max(sec, s * 8);
    }
    job.peak = sec;
    const over = rate.limit ? size / (rate.limit * 1e6 * 0.985) : 0,
      burst =
        o.quality === "rate" && o.flow === "variable" && o.most > 0 && plan.total > 1.5
          ? sec / (o.most * 1e6)
          : 0,
      worst = Math.max(over, burst > 1.03 ? burst : 0);
    if (worst <= 1 || go >= (over > 1 ? 3 : 1) || o.quality === "steady") {
      if (over > 1)
        job.warn = T("It stays over {1} MB: this is as light as it goes", T(rate.limit));
      return {
        kind: o.codec,
        codec: q.cfg.codec,
        w: W,
        h: H,
        num: plan.num,
        den: plan.den,
        desc,
        full,
        chunks,
      };
    }
    bits = Math.max(40000, Math.round((bits / worst) * 0.95));
  }
}
const expBlobOf = (c, type, q) =>
    new Promise((ok, no) =>
      c.toBlob((b) => (b ? ok(b) : no(new Error(T("The picture couldn't be packed")))), type, q),
    ),
  EXP_PIC = {
    png: ["image/png", "png"],
    jpeg: ["image/jpeg", "jpg"],
    webp: ["image/webp", "webp"],
  };
/** A PNG of its own. The browser's packer takes a full second a picture when the tab isn't in front; this one doesn't wait. Each row is written as the smallest of three ways to guess it from its neighbours. */
async function expPng(px, W, H) {
  const row = W * 3,
    raw = new Uint8Array((row + 1) * H),
    tries = [new Uint8Array(row), new Uint8Array(row), new Uint8Array(row)];
  let up = new Uint8Array(row),
    now = new Uint8Array(row);
  for (let y = 0, o = 0, s = 0; y < H; y++) {
    for (let i = 0; i < row; i += 3, s += 4) {
      now[i] = px[s];
      now[i + 1] = px[s + 1];
      now[i + 2] = px[s + 2];
    }
    let a = 0,
      b = 0,
      c = 0;
    for (let i = 0; i < row; i++) {
      const v = now[i],
        l = i > 2 ? now[i - 3] : 0,
        u = up[i],
        d = i > 2 ? up[i - 3] : 0,
        pl = Math.abs(u - d),
        pu = Math.abs(l - d),
        pd = Math.abs(l + u - d - d),
        e0 = (v - l) & 255,
        e1 = (v - u) & 255,
        e2 = (v - (pl <= pu && pl <= pd ? l : pu <= pd ? u : d)) & 255;
      tries[0][i] = e0;
      tries[1][i] = e1;
      tries[2][i] = e2;
      a += e0 > 127 ? 256 - e0 : e0;
      b += e1 > 127 ? 256 - e1 : e1;
      c += e2 > 127 ? 256 - e2 : e2;
    }
    const k = a < b && a < c ? 0 : b <= c ? 1 : 2;
    raw[o++] = [1, 2, 4][k];
    raw.set(tries[k], o);
    o += row;
    [up, now] = [now, up];
  }
  const z = new Uint8Array(
      await new Response(
        new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate")),
      ).arrayBuffer(),
    ),
    part = (type, data) => {
      const body = expCat(expText(type), data);
      return expCat(expN(data.length, 4), body, expN(expCrc(body), 4));
    };
  return new Blob(
    [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      part("IHDR", expCat(expN(W, 4), expN(H, 4), new Uint8Array([8, 2, 0, 0, 0]))),
      part("sRGB", new Uint8Array([0])),
      part("IDAT", z),
      part("IEND", new Uint8Array(0)),
    ],
    { type: "image/png" },
  );
}
/** The finished frame on the desk as a picture file. */
const expShot = (desk, kind, q, W, H, c = document.createElement("canvas")) =>
  kind === "png" && window.CompressionStream
    ? expPng(desk.rgba(), W, H)
    : expBlobOf(desk.to(c), EXP_PIC[kind][0], q);
const expBytes = async (b) => new Uint8Array(await b.arrayBuffer());
/** Makes everything one job asks for. The results land in job.files. */
async function expMake(job) {
  const o = job.o,
    base = JSON.parse(job.was),
    { P, W, H } = expShaped(JSON.parse(job.was), o),
    plan = expPlan(P, o, job.part),
    put = (ext, blob, more = {}) =>
      job.files.push({ name: job.name + "." + ext, blob, size: blob.size, ext, ...more }),
    still = { W, H };
  // What couldn't be read before is tried again: memory may be free by now.
  for (const m of media) if (m.deaf) m.deaf = m.slow = 0;
  job.files = [];
  job.k0 = 0;
  job.k1 = 1;
  job.plan = plan;
  const { lost, soon: soon1 } = expLost(P);
  job.warn = [
    lost.length && T("Left out, the file is missing: {1}", lost.join(", ")),
    soon1.length && T("Left out, it was still being prepared: {1}", soon1.join(", ")),
  ]
    .filter(Boolean)
    .join(". ");
  if (job.only) P.items = P.items.filter((i) => job.only.includes(i.id));
  if (o.caps === "none" || o.caps === "file")
    for (const i of P.items) if (expIsCap(i)) i.off = true;
  const words = (kind) =>
    put(kind, new Blob([expCapFile(base, plan, kind)], { type: "text/plain" }), { text: true });
  if (o.format === "captions") {
    if (!expCaps(base).length)
      throw new Error(T("There are no words on the timeline to put in a file"));
    return words(o.capKind);
  }
  if (o.format === "edl")
    return put("edl", new Blob([expEdl(P, job.name)], { type: "text/plain" }), { text: true });
  if (o.format === "fcpxml")
    return put("fcpxml", new Blob([expXml(P, job.name)], { type: "text/xml" }), { text: true });
  if (o.format === "json")
    return put("json", new Blob([await expProject(base)], { type: "application/json" }), {
      text: true,
    });
  if (o.format === "picture") {
    job.stage = T("Making the picture");
    const t = clamp(job.still ?? 0, 0, plan.whole - 0.001),
      res = (W * expFine(o, P, W, H)) / P.w;
    await expLetters(P, o);
    await fullNear(P, t, job);
    await expDraw(P, t, res);
    const desk = expOut();
    desk.frame(expPic().canvas, W, H, { sharp: o.sharp, over: expMark(o, W, H) });
    const ext = EXP_PIC[o.picKind][1],
      b = await expShot(desk, o.picKind, o.picQ, W, H);
    return put(ext, b, still);
  }
  const needs = o.sound && (expPacked(o) || o.format === "wav" || o.format === "m4a");
  let snd = null,
    kind = null;
  if (needs) {
    job.stage = T("Mixing the sound");
    if (o.format === "wav") snd = await expSound(P, plan, o, o.sr);
    else {
      kind = await expSoundKind(
        o.format === "webm" ? "opus" : o.acodec,
        o.sr,
        o.ch,
        o.akbps * 1000,
      );
      if (!kind)
        throw new Error(T("This browser can't pack sound. Choose WAV, or a video without sound"));
      snd = await expSound(P, plan, o, kind.cfg.sampleRate);
    }
    if (snd) job.loud = snd.loud;
    const mute = expMute(P, plan);
    if (mute.length)
      job.warn = T(
        "The sound of {1} couldn't be read and is missing from the file. Close other pages and make it again",
        mute.join(", "),
      );
    if (snd && o.format === "mp4" && o.acodec === "aac" && kind?.kind === "opus")
      job.warn ||= T(
        "The sound is packed as Opus, because this browser can't pack AAC. Some apps play such a file without sound",
      );
    await expGate(job);
  }
  if (o.format === "wav") {
    if (!snd) throw new Error(T("There is no sound to save"));
    return put("wav", expWav(snd.chs, snd.sr, o.bits), { seconds: plan.total, audio: true });
  }
  let a = null;
  if (snd) {
    job.stage = T("Packing the sound");
    a = await expPackSound(snd.chs, snd.sr, kind);
    a.skip = await expRunUp(kind, snd.sr);
    job.heard = kind.kind === "aac" ? "AAC" : "Opus";
    job.k0 = 0.03;
  }
  if (o.format === "m4a") {
    if (!a) throw new Error(T("There is no sound to save"));
    return put("m4a", expMp4({ audio: a, title: job.title }), { seconds: plan.total, audio: true });
  }
  if (expPacked(o)) {
    job.k1 = 0.985;
    const extra = a ? a.chunks.reduce((n, c) => n + c.data.length, 0) + 6000 : 6000,
      v = await expFilm(job, P, plan, W, H, expRate(o, W, H, plan), extra + plan.frames * 9);
    job.stage = T("Putting the file together");
    await expRest();
    const b = (o.format === "webm" ? expWebm : expMp4)({
      video: v,
      audio: a,
      title: job.title,
      big: job.big,
    });
    if (o.format === "mp4" && b.size < 1.2e9) {
      const r = expReadMp4(await expBytes(b));
      job.read = r;
      if (!r.ok) throw new Error(T("The file didn't pass its own check: {1}", r.faults.join(", ")));
    }
    put(o.format, b, { ...still, seconds: plan.total, video: true });
    if (o.caps === "file" || o.caps === "both")
      if (expCaps(base).length) words(o.capKind === "txt" ? "srt" : o.capKind);
    return;
  }
  if (o.format === "gif") {
    const g = expGif(W, H, {
      colours: +o.colours,
      dither: o.dither,
      each: o.each,
      still: +o.still,
      loop: +o.loop,
    });
    job.stage = T("Choosing the colours");
    if (!o.each) {
      const some = [];
      job.k1 = 0.1;
      await expFrames(
        job,
        P,
        plan,
        W,
        H,
        (i, d) => void some.push([d.rgba().slice(), Math.max(1, Math.round((W * H) / 12000))]),
        [...new Set(Array.from({ length: 9 }, (_, i) => Math.round((i / 8) * (plan.frames - 1))))],
      );
      g.learn(some);
    }
    job.k0 = o.each ? 0 : 0.1;
    job.k1 = 1;
    job.stage = T("Drawing the GIF");
    let first = null,
      gap = 0;
    await expFrames(job, P, plan, W, H, (i, d) => {
      const px = d.rgba();
      g.add(px, plan.den / plan.num);
      if (!i) first = px.slice();
      if (i === plan.frames - 1) {
        let s = 0;
        for (let k = 0; k < px.length; k += 4) s += Math.abs(px[k + 1] - first[k + 1]);
        gap = s / (px.length / 4) / 255;
      }
    });
    job.gap = gap;
    return put("gif", g.end(), { ...still, seconds: plan.total, image: true });
  }
  if (o.format === "frames") {
    const ext = EXP_PIC[o.picKind][1],
      L = [],
      c = document.createElement("canvas"),
      n = Math.max(1, Math.round(o.every));
    job.stage = T("Making the pictures");
    await expFrames(
      job,
      P,
      plan,
      W,
      H,
      async (i, d) =>
        L.push({
          name: `${job.name}/${String(i + 1).padStart(5, "0")}.${ext}`,
          data: await expBytes(await expShot(d, o.picKind, o.picQ, W, H, c)),
        }),
      Array.from({ length: Math.ceil(plan.frames / n) }, (_, i) => i * n),
    );
    job.stage = T("Putting them in one zip");
    return put("zip", expZip(L), { ...still, count: L.length, seconds: plan.total });
  }
}

/* ══ 12. Lists for other programs, and the project file ══ */
const expStamp = (t, f) => {
  const n = Math.max(0, Math.round(t * f)),
    r = Math.round(f),
    s = Math.floor(n / r);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, n % r].map(two).join(":");
};
const expReel = (m) =>
  (
    (m?.name || "AX")
      .normalize("NFD")
      .replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase()
      .slice(0, 8) || "AX"
  ).padEnd(8);
/** The main track and the sounds as a cut list every editor can read. Changes of picture become dissolves; what lies over is named in remarks. */
function expEdl(P, name) {
  const f = Math.round(P.fps),
    M = P.tracks.find((t) => t.main)?.id,
    L = ["TITLE: " + name.replace(/[^\x20-\x7e]/g, "").slice(0, 60), "FCM: NON-DROP FRAME", ""];
  let n = 0;
  const line = (reel, ch, how, a, b, c, d) =>
      L.push(
        `${String(++n).padStart(3, "0")}  ${reel} ${ch.padEnd(4)} ${how.padEnd(8)} ${[a, b, c, d].map((t) => expStamp(t, f)).join(" ")}`,
      ),
    shots = P.items.filter((i) => i.tr === M && !i.off).sort((a, b) => a.at - b.at);
  shots.forEach((i, k) => {
    const m = i.src && src(i.src),
      reel = expReel(m),
      from = i.back ? i.in : fileTime(i, 0),
      to = i.freeze ? i.in + 1 / f : i.in + Math.abs(used(i)),
      b = shots[k - 1],
      J = i.join && b && Math.abs(b.at + b.dur - i.at) < 0.05 && expWith(P, () => joinSpan(i)),
      // A transition begins before the cut, so the shot before it ends that much earlier here.
      n1 = shots[k + 1],
      late =
        n1?.join && Math.abs(i.at + i.dur - n1.at) < 0.05 ? expWith(P, () => joinSpan(n1).lead) : 0,
      out = i.at + i.dur - late,
      to1 = late && !i.freeze && !i.back ? fileTime(i, i.dur - late) : to;
    if (J) {
      const e = b.src ? fileTime(b, b.dur - J.lead) : b.dur,
        begin = i.at - J.lead;
      line(expReel(src(b.src)), "V", "C", e, e, begin, begin);
      n--;
      line(
        reel,
        "V",
        "D    " + String(Math.round(J.dur * f)).padStart(3, "0"),
        i.freeze || i.back ? from : Math.max(0, fileTime(i, -J.lead)),
        to1,
        begin,
        out,
      );
      L.push(
        `* FROM CLIP NAME: ${nameOf(b)}`,
        `* TO CLIP NAME: ${nameOf(i)}`,
        `* EFFECT NAME: ${JOINS[i.join.type]?.name || i.join.type}`,
      );
    } else {
      line(reel, "V", "C", from, to1, i.at, out);
      L.push(`* FROM CLIP NAME: ${nameOf(i)}`);
    }
    const sp = i.freeze ? 0 : (used(i) / i.dur) * (i.back ? -1 : 1);
    if (Math.abs(sp - 1) > 0.005)
      L.push(
        `M2   ${reel} ${(sp * f).toFixed(1).padStart(6, "0")}                ${expStamp(from, f)}`,
      );
    if (i.keys?.speed?.length) L.push("* SPEED CHANGES INSIDE THIS SHOT; THE MEAN IS GIVEN");
    L.push("");
  });
  const A = P.tracks.filter((t) => t.kind === "audio").map((t) => t.id);
  for (const i of P.items.filter((q) => q.kind === "sound" && !q.off).sort((a, b) => a.at - b.at)) {
    const k = A.indexOf(i.tr),
      sp = i.speed ?? 1;
    line(
      expReel(src(i.src)),
      k ? "A" + (k + 1) : "A",
      "C",
      i.in,
      i.in + i.dur * sp,
      i.at,
      i.at + i.dur,
    );
    L.push(`* FROM CLIP NAME: ${nameOf(i)}`, "");
  }
  for (const i of P.items
    .filter((q) => q.tr !== M && q.kind !== "sound" && !q.off)
    .sort((a, b) => a.at - b.at))
    L.push(
      `* OVER THE PICTURE ${expStamp(i.at, f)} ${expStamp(i.at + i.dur, f)}: ${nameOf(i).replace(/\n/g, " ")}`,
    );
  return L.join("\r\n") + "\r\n";
}
/** The whole timeline for editors that read FCPXML: shots, what lies over them, words, sounds, places, sizes and markers. */
function expXml(P, name) {
  const [num, den] = EXP_FPS[P.fps] || [30, 1],
    T = (t) => {
      const n = Math.round((t * num) / den);
      return n ? `${n * den}/${num}s` : "0s";
    },
    x = (s) =>
      String(s ?? "")
        .replace(
          /[&<>"']/g,
          (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c],
        )
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""),
    M = P.tracks.find((t) => t.main)?.id,
    ids = [...new Set(P.items.filter((i) => i.src && src(i.src)).map((i) => i.src))],
    rid = (s) => "r" + (ids.indexOf(s) + 10),
    whole = expWith(P, length);
  let st = 0;
  const assets = ids
    .map((s) => {
      const m = src(s),
        ext = m.kind === "image" ? "png" : m.kind === "audio" ? "wav" : "mp4";
      return `${m.w ? `<format id="f${rid(s)}" ${m.kind === "image" ? 'name="FFVideoFormatRateUndefined"' : `frameDuration="${den}/${num}s"`} width="${m.w}" height="${m.h}"/>` : ""}<asset id="${rid(s)}" name="${x(m.name)}" start="0s" duration="${m.kind === "image" ? "0s" : T(m.dur)}"${m.w ? ` hasVideo="1" format="f${rid(s)}"` : ""}${m.kind === "audio" || m.wave ? ' hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"' : ""}><media-rep kind="original-media" src="./${encodeURIComponent(m.name)}.${ext}"/></asset>`;
    })
    .join("\n    ");
  const place = (i) => {
      const s = val(i, "scale", i.dur / 2),
        y = -val(i, "y", i.dur / 2) * 100,
        X0 = (val(i, "x", i.dur / 2) * 100 * P.w) / P.h,
        r = -val(i, "rot", i.dur / 2),
        m = i.src && src(i.src),
        fit1 = i.fit === "stretch" ? "fill" : i.fit === "fill" ? "fill" : "fit";
      return `${i.kind === "clip" && m?.w ? `<adjust-conform type="${fit1}"/>` : ""}${Math.abs(s - 1) > 1e-3 || Math.abs(X0) > 0.05 || Math.abs(y) > 0.05 || Math.abs(r) > 0.01 ? `<adjust-transform position="${X0.toFixed(3)} ${y.toFixed(3)}" scale="${s.toFixed(4)} ${s.toFixed(4)}" rotation="${r.toFixed(2)}"/>` : ""}${i.op != null && i.op < 0.999 ? `<adjust-blend amount="${(+i.op).toFixed(3)}"/>` : ""}`;
    },
    loud = (i) => {
      const v = val(i, "vol", i.dur / 2);
      return Math.abs(v - 1) > 0.01
        ? `<adjust-volume amount="${v < 0.002 ? "-96" : (20 * Math.log10(v)).toFixed(1)}dB"/>`
        : "";
    };
  const lanes = [...P.tracks]
      .filter((t) => !t.main && (t.kind === "video" || t.kind === "text"))
      .reverse()
      .map((t) => t.id),
    low = P.tracks.filter((t) => t.kind === "audio").map((t) => t.id),
    lane = (i) => (i.kind === "sound" ? -1 - low.indexOf(i.tr) : 1 + lanes.indexOf(i.tr));
  const one = (i, off, more = "", inner = "") => {
    const m = i.src && src(i.src),
      A = `${more}offset="${off}" name="${x(nameOf(i))}" duration="${T(i.dur)}"${i.off ? ' enabled="0"' : ""}`;
    if (i.kind === "text" || i.kind === "shape" || i.kind === "adjust" || !m) {
      const id = "ts" + ++st,
        font = i.font || i.style?.font || "Archivo",
        ink = i.style?.fill || i.fill || i.colour,
        col = /^#[0-9a-f]{6}$/i.test(ink || "") ? expRgb(ink) : [1, 1, 1],
        big = i.style?.size || i.size || 80;
      return i.kind === "text"
        ? `<title ref="r2" ${A} start="0s"><text><text-style ref="${id}">${x(i.text)}</text-style></text><text-style-def id="${id}"><text-style font="${x(font)}" fontSize="${Math.round(big * val(i, "scale", i.dur / 2))}" fontColor="${col.map((v) => v.toFixed(3)).join(" ")} 1" alignment="center"/></text-style-def>${place({ ...i, scale: 1, keys: { ...i.keys, scale: [] } })}${inner}</title>`
        : `<gap ${A} start="0s">${inner}</gap>`;
    }
    if (m.kind === "image" || i.freeze)
      return `<video ref="${rid(i.src)}" ${A} start="${m.kind === "image" ? "0s" : T(i.in)}">${place(i)}${inner}</video>`;
    const sp = i.kind === "sound" ? (i.speed ?? 1) : used(i) / i.dur,
      warp = i.kind === "clip" && (i.back || Math.abs(sp - 1) > 0.004 || i.keys?.speed?.length);
    let map = "";
    if (warp) {
      const N = i.keys?.speed?.length ? 8 : 1;
      map = `<timeMap>${Array.from({ length: N + 1 }, (_, k) => `<timept time="${T((i.dur * k) / N)}" value="${T(fileTime(i, (i.dur * k) / N))}" interp="linear"/>`).join("")}</timeMap>`;
    }
    return `<asset-clip ref="${rid(i.src)}" ${A} start="${warp ? "0s" : T(i.in)}"${i.kind === "sound" ? ' audioRole="' + (m.music ? "music" : "effects") + '"' : ""}>${map}${i.kind === "clip" ? place(i) : ""}${loud(i)}${inner}</asset-clip>`;
  };
  const main = P.items.filter((i) => i.tr === M).sort((a, b) => a.at - b.at),
    slots = [];
  let t = 0;
  for (const i of main) {
    if (i.at > t + 0.5 / P.fps) slots.push({ gap: true, at: t, dur: i.at - t });
    slots.push({ i, at: i.at, dur: i.dur });
    t = i.at + i.dur;
  }
  if (whole > t + 0.5 / P.fps || !slots.length)
    slots.push({ gap: true, at: t, dur: Math.max(1 / P.fps, whole - t) });
  const rest = P.items.filter((i) => i.tr !== M && i.kind !== "adjust" && i.kind !== "shape"),
    spine = slots.map((s, k) => {
      const mine = rest.filter(
          (i) =>
            (i.at >= s.at - 1e-6 || !k) && (i.at < s.at + s.dur - 1e-6 || k === slots.length - 1),
        ),
        m = s.i?.src && src(s.i.src),
        base =
          s.gap || !s.i.src || m?.kind === "image"
            ? 0
            : s.i.freeze
              ? s.i.in
              : s.i.back || Math.abs(used(s.i) / s.i.dur - 1) > 0.004 || s.i.keys?.speed?.length
                ? 0
                : s.i.in,
        inner =
          mine.map((i) => one(i, T(base + i.at - s.at), `lane="${lane(i)}" `)).join("") +
          P.markers
            .filter((q) => q.at >= s.at && q.at < s.at + s.dur)
            .map(
              (q) =>
                `<marker start="${T(base + q.at - s.at)}" duration="${den}/${num}s" value="${x(q.name || "Marker")}"/>`,
            )
            .join("");
      return s.gap
        ? `<gap name="Gap" offset="${T(s.at)}" duration="${T(s.dur)}" start="0s">${inner}</gap>`
        : one(s.i, T(s.at), "", inner);
    });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.10">\n  <resources>\n    <format id="r1" frameDuration="${den}/${num}s" width="${P.w}" height="${P.h}" colorSpace="1-1-1 (Rec. 709)"/>\n    <effect id="r2" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>\n    ${assets}\n  </resources>\n  <library><event name="ScaleX"><project name="${x(name)}"><sequence format="r1" duration="${T(whole)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k"><spine>\n${spine.join("\n")}\n</spine></sequence></project></event></library>\n</fcpxml>\n`;
}
const expTo64 = (u) => {
  let s = "";
  for (let i = 0; i < u.length; i += 32768)
    s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
};
/** The project as a file. Things made in the editor are inside; your own videos are named, and asked for when they are missing. */
async function expProject(P) {
  const used1 = new Set(P.items.map((i) => i.src).filter(Boolean)),
    lib1 = [];
  for (const m of media) {
    if (!used1.has(m.id) && !["Made here", "Parts"].includes(m.bin)) continue;
    const e = {
      id: m.id,
      name: m.name,
      kind: m.kind,
      dur: m.dur,
      w: m.w,
      h: m.h,
      size: m.size,
      bin: m.bin,
      tags: m.tags,
      rating: m.rating,
      music: m.music,
      note: m.note,
      sound: m.sound,
      made: m.made,
      best: m.best,
      fps: m.fps,
    };
    if (m.kind === "image" && /^data:/.test(m.url || "")) e.data = m.url;
    else if (m.kind === "image" && m.el) {
      const c = document.createElement("canvas"),
        k = Math.min(1, 2400 / Math.max(m.el.width, m.el.height));
      c.width = m.el.width * k;
      c.height = m.el.height * k;
      c.getContext("2d").drawImage(m.el, 0, 0, c.width, c.height);
      e.data = c.toDataURL("image/png");
    } else if (m.kind === "audio" && !m.sound && !m.url && m.buf)
      e.data =
        "data:audio/wav;base64," +
        expTo64(
          await expBytes(
            expWav(
              Array.from({ length: m.buf.numberOfChannels }, (_, i) => m.buf.getChannelData(i)),
              m.buf.sampleRate,
              16,
            ),
          ),
        );
    lib1.push(e);
  }
  return JSON.stringify({
    app: "ScaleX clip editor",
    kind: "project",
    version: 1,
    name: $("#name")?.value || "",
    project: P,
    library: lib1,
    settings: { export: EX.o, mine: EX.mine },
  });
}
/** A project file may come from anywhere. Ids are plain, colours are colours: both end up in the page's own HTML. */
const EXP_IDS = new Set(["id", "tr", "src", "set", "group", "with", "look", "cube", "pic"]),
  EXP_INKS = /^(c|ink|tint|back|line|fills?|fill2|colou?r\d?|cardC|cardInk|fadeC)$/;
function expClean(v, key1 = "") {
  if (Array.isArray(v)) return v.map((x) => expClean(x, key1));
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => {
        if (!/^[\w.-]{1,120}$/.test(k)) throw new Error(T("That file isn't a ScaleX project"));
        return [k, expClean(x, k)];
      }),
    );
  if (typeof v !== "string") return v;
  if (EXP_IDS.has(key1) && v && !/^[\w.-]{1,64}$/.test(v))
    throw new Error(T("That file isn't a ScaleX project"));
  return EXP_INKS.test(key1) && !/^(#[0-9a-f]{6}|[\w-]*)$/i.test(v) ? "#ffffff" : v;
}
/** Opens a project file. Extra files picked with it fill in what is missing, by name. */
async function expOpen(text, files = []) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error(T("That file isn't a project: it can't be read"));
  }
  if (
    !/^ScaleX/.test(j.app || "") ||
    !Array.isArray(j.project?.items) ||
    !Array.isArray(j.project?.tracks) ||
    !j.project.tracks.some((t) => t.main)
  )
    throw new Error(T("That file isn't a ScaleX project"));
  const P = expClean(j.project),
    swap = {},
    missing = [],
    got = {};
  for (const f of files) {
    const m = await importFile(f);
    if (!m.lost) got[m.name.toLowerCase()] = m;
  }
  for (const e of j.library || []) {
    const same = src(e.id);
    if (same && same.name === e.name && same.kind === e.kind && !same.lost) continue;
    const near =
      got[String(e.name).toLowerCase()] ||
      media.find(
        (m) =>
          !m.lost &&
          m.kind === e.kind &&
          m.name === e.name &&
          Math.abs((m.dur || 0) - (e.dur || 0)) < 0.1,
      );
    if (near) {
      swap[e.id] = near.id;
      continue;
    }
    const more = {
      bin: e.bin,
      tags: e.tags || [],
      rating: e.rating || 0,
      note: e.note,
      made: e.made,
    };
    try {
      if (e.sound && SOUNDS[e.sound] && typeof sndInLibrary === "function") {
        swap[e.id] = sndInLibrary(e.sound).id;
        continue;
      }
      if (e.data && e.kind === "image" && /^data:image\//.test(e.data)) {
        const img = await image(e.data);
        swap[e.id] = madePicture(
          e.name,
          img.width,
          img.height,
          (g) => g.drawImage(img, 0, 0),
          more,
        ).id;
        continue;
      }
      if (e.data && e.kind === "audio") {
        const b = Uint8Array.from(atob(e.data.split(",")[1]), (c) => c.charCodeAt(0));
        swap[e.id] = madeSound(e.name, await audio().decodeAudioData(b.buffer), {
          ...more,
          music: e.music,
        }).id;
        continue;
      }
    } catch (x) {
      console.error("open", e.name, x);
    }
    const m = {
      ...more,
      // A name the server never gave: saved as a place on the timeline, until the file is added again.
      id: newId(),
      name: String(e.name || "").slice(0, 60),
      kind: e.kind,
      dur: e.dur,
      w: e.w,
      h: e.h,
      size: e.size,
      music: e.music,
      best: e.best || [],
      wave: null,
      strip: null,
      lost: true,
      refused: true,
      why: T("It wasn't beside the project file. Add it again"),
      added: Date.now(),
    };
    media.unshift(m);
    swap[e.id] = m.id;
    missing.push(m.name);
  }
  for (const i of P.items) if (swap[i.src]) i.src = swap[i.src];
  raiseIds(P);
  hold(T("Open a project"));
  restore(JSON.stringify(P));
  keep();
  if (j.name && $("#name")) $("#name").value = String(j.name).slice(0, 120);
  if (Array.isArray(j.settings?.mine))
    for (const m of j.settings.mine)
      if (m?.name && m.set && !EX.mine.some((q) => q.name === m.name))
        EX.mine.push({
          id: "mine" + ++expKeyNo,
          name: String(m.name).slice(0, 60),
          cat: "My settings",
          why: "Saved by you",
          set: expSafe(expClean(m.set)),
          limit: null,
          cover: EXP_COVER[m.cover] ? m.cover : "edge",
        });
  S.t = 0;
  fit?.();
  setTimeout(resize, 30);
  warmUp();
  note(
    missing.length
      ? T(
          "Opened. Missing: {1}{2}. Open the project again together with those files",
          missing.slice(0, 3).join(", "),
          missing.length > 3 ? T(" and {1} more", missing.length - 3) : "",
        )
      : T("Opened"),
  );
  return { items: P.items.length, missing };
}

/* ══ 13. The queue ══ */
let expLast = Promise.resolve(); /** One thing at a time on the second picture engine. */
const expAlone = (f) => {
  const p = expLast.then(f, f);
  expLast = p.catch(() => {});
  return p;
};
const expSize = (n) =>
    n >= 1e9
      ? T("{1} GB", num(n / 1e9, 2))
      : n >= 1e6
        ? T("{1} MB", num(n / 1e6, n >= 1e7 ? 0 : 1))
        : n >= 1e3
          ? T("{1} KB", Math.round(n / 1e3))
          : T("{1} bytes", T(n)),
  expTime = (s) =>
    s < 1
      ? T("under a second")
      : s < 60
        ? T("{1} s", Math.round(s))
        : s < 3600
          ? T("{1} min {2} s", Math.floor(s / 60), two(Math.round(s % 60) % 60))
          : T("{1} h {2} min", Math.floor(s / 3600), Math.round((s % 3600) / 60));
/** A copy of the project with only these items. Empty stretches between them are closed, so two picked clips play one after the other. */
function expOnly(P, ids) {
  const Q = {
    ...P,
    items: P.items
      .filter((i) => ids.includes(i.id))
      .map((i) => ({ ...i }))
      .sort((a, b) => a.at - b.at),
  };
  let end = null,
    off = 0;
  for (const i of Q.items) {
    const a = i.at;
    if (end == null) end = a;
    if (a > end + 0.001) {
      off += a - end;
      end = a;
    }
    end = Math.max(end, a + i.dur);
    i.at = a - off;
  }
  return Q;
}
/** The parts a set of options asks for: [{from, to, name, only, shape}]. */
function expParts(P, o) {
  const L = expWith(P, length);
  if (!L) throw new Error(T("There is nothing on the timeline yet"));
  if (o.what === "part") {
    if (P.in == null && P.out == null)
      throw new Error(T("Choose a part first: set In and Out, or drag the green handles"));
    return [{ from: P.in ?? 0, to: Math.min(L, P.out ?? L) }];
  }
  if (o.what === "picked") {
    const I1 = picked();
    if (!I1.length) throw new Error(T("Pick something on the timeline first"));
    const K = expOnly(
      P,
      I1.map((i) => i.id),
    ).items;
    return [
      {
        from: Math.max(0, Math.min(...K.map((i) => i.at))),
        to: Math.max(...K.map((i) => i.at + i.dur)),
        only: I1.map((i) => i.id),
        name: I1.length === 1 ? nameOf(I1[0]).slice(0, 40) : T("{1} items", I1.length),
      },
    ];
  }
  if (o.what === "markers") {
    const M = P.markers.filter((m) => m.at > 0.1 && m.at < L - 0.1).sort((a, b) => a.at - b.at);
    if (!M.length)
      throw new Error(T("There are no markers to cut at. Press M on the timeline to set one"));
    const first = P.markers.find((m) => m.at <= 0.1);
    return [{ at: 0, name: first?.name }, ...M]
      .map((m, i, A) => ({
        from: m.at,
        to: A[i + 1]?.at ?? L,
        name: m.name || T("part {1}", i + 1),
      }))
      .filter((p) => p.to - p.from > 0.1);
  }
  if (o.what === "shapes") {
    if (!o.shapes.length) throw new Error(T("Choose at least one shape"));
    return o.shapes.map((s) => ({ shape: s }));
  }
  return [{}];
}
/** Puts one or more jobs in the queue. The timeline is kept as it is now: later changes don't touch a waiting job. */
function expAdd(o, place = "", more = {}) {
  const P0 = expParse(),
    made = expParts(P0, o).map((p) => {
      const P = p.only ? expOnly(P0, p.only) : P0;
      const q = { ...o, what: "all", ...(p.shape ? { shape: p.shape } : {}) },
        s = expShaped(P, q),
        part = p.from != null ? { from: p.from, to: p.to } : null,
        plan = expPlan(s.P, q, part),
        shape = expRatio(s.P.w, s.P.h),
        dots = expSeen(q);
      let name = expName(q, {
        shape: dots ? shape : "",
        W: dots ? s.W : 0,
        H: s.H,
        part: p.name,
        place,
        fps: expMoving(q) ? plan.fps : 0,
      });
      if (p.name && !/\{part\}/.test(q.name)) name += " " + p.name.replace(/[\\/:*?"<>|]/g, "-");
      if (p.shape && !/\{shape\}/.test(q.name)) name += " " + shape.replace(":", "x");
      let n = 2;
      const taken = (x) => EX.jobs.some((j) => j.name === x && j.o.format === q.format),
        base = name;
      while (taken(name)) name = base + " " + n++;
      return {
        id: "job" + ++expKeyNo,
        name,
        title: $("#name")?.value?.trim() || "",
        o: q,
        was: JSON.stringify(P),
        part,
        only: p.only,
        place,
        shape,
        W: s.W,
        H: s.H,
        plan,
        still: S.t,
        state: "waiting",
        k: 0,
        files: [],
        ...more,
      };
    });
  EX.jobs.push(...made);
  // Which save this video is of: a post's label is decided by the files that were in it.
  saveNow().then((ok) => ok && made.forEach((j) => (j.version = Store.version)));
  return made;
}
async function expDo(job) {
  Object.assign(job, {
    state: "working",
    k: 0,
    err: "",
    warn: "",
    stop: false,
    idle: 0,
    began: performance.now(),
    stage: T("Getting ready"),
    without: false,
    soft: null,
  });
  EX.job = job;
  changed();
  const was = S.playing;
  if (was && S.work === "export") toggle(false);
  try {
    await expWaitFor(job);
    if (expSeen(job.o)) {
      job.stage = T("Getting your clips");
      changed();
      // A phone brings each one just before it is drawn (fullNear).
      const small = phone.matches
        ? []
        : await fullCopies(
            JSON.parse(job.was),
            (k) => {
              job.stage = T("Getting your clips, {1}%", Math.round(k * 100));
              changed();
            },
            () => job.stop,
          );
      if (job.stop) throw new ExpStop();
      expFree();
      job.soft = small;
      job.began = performance.now();
    }
    job.missed = null;
    await expMake(job);
    if (job.missed?.length)
      job.warn = [
        job.warn,
        T(
          "{1} pictures didn't come in time, the first at {2}. Watch that part before you use the file",
          job.missed.length,
          tc(job.missed[0]),
        ),
      ]
        .filter(Boolean)
        .join(". ");
    if (job.soft?.length)
      job.warn = [
        job.warn,
        T(
          "Made from the small copy of {1}, because the large one didn't arrive",
          job.soft.join(", "),
        ),
      ]
        .filter(Boolean)
        .join(". ");
    job.state = "done";
    job.k = 1;
    job.size = job.files.reduce((n, f) => n + f.size, 0);
    job.took = (performance.now() - job.began - job.idle) / 1000;
    if (job.ms)
      EX.trial[expKind(job.o, job.W, job.H)] = {
        ms: job.ms,
        ...(expPacked(job.o) ? {} : { bytes: job.size / job.plan.frames }),
      };
    if (job.o.quality === "size" && !job.warn && job.size > job.o.mb * 1e6)
      job.warn = T("A little over the limit");
  } catch (e) {
    job.state = e instanceof ExpStop ? "stopped" : "failed";
    job.err = e instanceof ExpStop ? "" : expWhy(e);
    if (job.state === "failed") console.error("export", e);
    job.files = [];
  } finally {
    EX.job = null;
    expFree();
    expPicture?.size(16, 16);
    if (!EX.jobs.some((q) => q.state === "waiting" && expSeen(q.o))) freeFull();
    S.dirty = true;
    changed();
  }
}
/** Works through everything that waits. */
async function expStart() {
  if (EX.on) return;
  if (!EX.jobs.some((j) => j.state === "waiting"))
    throw new Error(T("Nothing is waiting. Add a file first"));
  EX.on = true;
  EX.hold = false;
  if (EX.test) EX.test.stop = true;
  changed();
  try {
    for (let j; (j = EX.jobs.find((q) => q.state === "waiting"));) await expAlone(() => expDo(j));
    const n = EX.jobs.filter((j) => j.state === "done").length;
    if (n)
      note(
        n === 1 ? T("The file is ready. Watch it, then save it") : T("{1} files are ready", T(n)),
      );
  } finally {
    EX.on = false;
    changed();
  }
}
const expUrl = (f) => (f.url ??= URL.createObjectURL(f.blob)),
  expDrop = (j) => {
    for (const f of j.files) if (f.url) URL.revokeObjectURL(f.url);
  };
async function expSave(f) {
  const a = document.createElement("a");
  a.href = expUrl(f);
  a.download = f.name;
  document.body.append(a);
  a.click();
  a.remove();
  f.saved = true;
  note(T("Saved as {1}", f.name));
  changed();
}
const expNow = async (o, name) => {
  const [j] = expAdd(expSet(o), "");
  if (name) j.name = name;
  await expAlone(() => expDo(j));
  if (j.state !== "done") throw new Error(j.err || T("That didn't work"));
  if (navigator.userActivation?.isActive) await expSave(j.files[0]);
  else note(T("Ready under Export"));
  return j;
};
const expOops = (p) =>
  Promise.resolve(p).catch((e) => {
    note(T(e.message));
    console.warn("export", e.message);
    return null;
  });

/* ══ 14. Before the export: how long it takes, and what is wrong ══ */
const expKind = (o, W, H) =>
  [
    o.format,
    W,
    H,
    o.codec,
    o.worker,
    o.fine ? 1 : 0,
    o.format === "gif" ? [o.colours, o.dither, o.each, o.still] : "",
    o.format === "frames" ? o.picKind : "",
    expPacked(o) ? "" : Math.round(length() * 10),
  ].join("|");
/** What the page shows right now: the project in the job's shape, its size, its times. Worked out once for each change. */
function expView() {
  const was = snap(),
    key1 = was + JSON.stringify(EX.o) + EX.peek + (EX.o.what === "picked" ? S.sel.join() : "");
  if (EX.view?.key === key1) return EX.view;
  const v = (EX.view = { key: key1, was, n: (EX.view?.n || 0) + 1 }),
    o = { ...EX.o };
  if (o.what === "shapes") o.shape = o.shapes.includes(EX.peek) ? EX.peek : o.shapes[0] || "9:16";
  v.o = o;
  let base = JSON.parse(was);
  v.whole = length();
  try {
    const s = expShaped(base, o);
    Object.assign(v, s);
    v.shape = expRatio(s.P.w, s.P.h);
    try {
      v.parts = expParts(base, EX.o);
    } catch (e) {
      v.err = T(e.message);
    }
    const p = v.parts?.[0],
      part = EX.o.what === "markers" || p?.from == null ? null : p;
    if (p?.only) v.P.items = expOnly(v.P, p.only).items;
    v.caps = expWords(v.P).filter(expIsCap).length;
    if (o.caps === "none" || o.caps === "file")
      for (const i of v.P.items) if (expIsCap(i)) i.off = true;
    v.part = part;
    v.plan = expPlan(s.P, o, part);
    v.rate = expRate(o, v.W, v.H, v.plan);
    v.finish = expFinish(o, v.plan, v.W, v.H);
    v.pw = 0;
  } catch (e) {
    v.err = T(e.message);
  }
  return v;
}
/** Size and time before starting. Time comes from a few real frames made on this computer, never from a table. */
function expGuess(v) {
  if (!v.plan) return null;
  const o = v.o,
    t = EX.trial[expKind(o, v.W, v.H)],
    n = EX.o.what === "shapes" ? EX.o.shapes.length : 1,
    all =
      EX.o.what === "markers" && v.parts
        ? v.parts.reduce((s, p) => s + p.to - p.from, 0) / v.plan.speed
        : v.plan.total,
    frames = Math.round(all * v.plan.fps);
  let size = null;
  if (expPacked(o)) size = ((v.rate.v + v.rate.a) * all) / 8 + frames * 9 + 4000;
  else if (o.format === "wav") size = all * o.sr * o.ch * (o.bits / 8);
  else if (o.format === "m4a") size = (all * o.akbps * 1000) / 8;
  else if (t?.bytes) size = (t.bytes * frames) / (o.format === "frames" ? Math.max(1, o.every) : 1);
  return {
    size: size && size * n,
    time: !expMoving(o)
      ? 1
      : t
        ? (t.ms * frames * n) / (1000 * (o.format === "frames" ? Math.max(1, o.every) : 1)) + 1.5
        : null,
    n,
    sure: !expPacked(o) || o.quality !== "steady",
  };
}
/** Makes six frames for real and throws them away: that tells how long all of them take, and how heavy a GIF gets. */
async function expTry(v) {
  const key1 = expKind(v.o, v.W, v.H);
  if (EX.trial[key1]) return;
  const o = v.o,
    job = (EX.test = { o, k0: 0, k1: 1 }),
    P = JSON.parse(JSON.stringify(v.P)),
    mid = Math.floor(v.plan.frames / 2),
    only = Array.from({ length: Math.min(7, v.plan.frames) }, (_, i) =>
      Math.min(v.plan.frames - 1, Math.max(0, mid - 3) + i),
    );
  expLost(P);
  let t0 = 0,
    n = 0,
    bytes = 0,
    e = null,
    g = null;
  const c = document.createElement("canvas");
  try {
    if (expPacked(o)) {
      const q = await expPacker(o, v.W, v.H, v.plan.fps, v.rate.v);
      v.packer = q.say;
      e = new VideoEncoder({ output() {}, error() {} });
      e.configure(q.cfg);
    } else if (o.format === "gif")
      g = expGif(v.W, v.H, {
        colours: +o.colours,
        dither: o.dither,
        each: o.each,
        still: +o.still,
      });
    let s0 = 0;
    await expFrames(
      job,
      P,
      v.plan,
      v.W,
      v.H,
      async (i, d, k) => {
        if (e) {
          const f = new VideoFrame(d.yuv(false), {
            format: "I420",
            codedWidth: v.W,
            codedHeight: v.H,
            timestamp: i * 33333,
          });
          e.encode(f);
          f.close();
          while (e.encodeQueueSize > 2 && e.state === "configured") await expRest();
        } else if (g) g.add(d.rgba(), 1 / v.plan.fps);
        else if (o.format === "frames")
          bytes += (await expShot(d, o.picKind, o.picQ, v.W, v.H, c)).size;
        if (!k) {
          t0 = performance.now();
          s0 = g ? g.size : bytes;
        } else n++;
      },
      only,
    );
    if (e) await e.flush();
    if (g) bytes = g.size;
    if (n)
      EX.trial[key1] = {
        ms: (performance.now() - t0) / n,
        bytes: expPacked(o) ? 0 : (bytes - s0) / n,
      };
  } catch (x) {
    if (!(x instanceof ExpStop)) EX.trial[key1] = { ms: 0, err: x.message };
  } finally {
    if (e && e.state !== "closed") e.close();
    EX.test = null;
    expFree();
    if (!EX.on) expPicture?.size(16, 16);
    changed();
  }
}
const expLookKey = (v) => [v.was, v.shape, v.plan?.from, v.plan?.to].join("|");
/** Goes through the picture in small and through the whole sound, and notes what a viewer would trip over. */
async function expInspect(v) {
  const key1 = expLookKey(v),
    r = { key: key1, black: [], silent: [], over: null, loud: null },
    job = (EX.test = { o: v.o }),
    P = JSON.parse(JSON.stringify(v.P));
  expLost(P);
  EX.looking = true;
  changed();
  try {
    const M = P.tracks.find((t) => t.main)?.id,
      { from, to } = v.plan,
      T = new Set([from + 0.02, to - 0.03]);
    for (const i of P.items)
      if (i.tr === M)
        for (const t of [i.at + 0.02, i.at + i.dur / 2, i.at + i.dur - 0.03]) T.add(t);
    const gap = Math.max(0.5, (to - from) / 90);
    for (let t = from + gap / 2; t < to; t += gap) T.add(t);
    const times = [...T]
      .filter((t) => t >= from && t < to)
      .sort((a, b) => a - b)
      .slice(0, 220);
    let run1 = null;
    if (expSeen(v.o))
      for (const t of times) {
        await expGate(job);
        if (EX.view !== v && expLookKey(expView()) !== key1) return;
        await expDraw(P, t, 90 / P.w, 1500);
        const d = expPic().probe(18, 24).data;
        let top = 0,
          sum = 0;
        for (let k = 0; k < d.length; k += 4) {
          const y = d[k] * 0.21 + d[k + 1] * 0.72 + d[k + 2] * 0.07;
          if (y > top) top = y;
          sum += y;
        }
        const dark = top < 20 && sum / (d.length / 4) < 8;
        if (dark) run1 ? (run1.to = t) : r.black.push((run1 = { t, to: t }));
        else run1 = null;
      }
    if (expCanMix() && v.o.sound !== false) {
      await expGate(job);
      const b = await expWithLong(JSON.parse(v.was), () =>
          Mix.render(from, to, 48000, { raw: true }),
        ),
        L = b.getChannelData(0),
        R = b.numberOfChannels > 1 ? b.getChannelData(1) : L,
        w = 2400;
      let q = null,
        pk = 0,
        pt = 0;
      for (let i = 0; i < L.length; i += w) {
        let s = 0;
        const e = Math.min(L.length, i + w);
        for (let k = i; k < e; k++) {
          const a = Math.max(Math.abs(L[k]), Math.abs(R[k]));
          s += a * a;
          if (a > pk) {
            pk = a;
            pt = k;
          }
        }
        const t = from + i / 48000,
          quiet = s / (e - i) < 1e-6;
        if (quiet) {
          if (q) q.to = t + 0.05;
          else r.silent.push((q = { t, to: t + 0.05 }));
        } else q = null;
      }
      r.silent = r.silent.filter((s) => s.to - s.t > 0.7);
      r.over = { db: 20 * Math.log10(Math.max(pk, 1e-6)), t: from + pt / 48000 };
      try {
        r.loud = Mix.loudness(b).integrated;
      } catch {}
    }
    EX.looked = r;
  } catch (e) {
    if (!(e instanceof ExpStop)) {
      console.warn("check", e);
      EX.looked = { ...r, err: e.message };
    }
  } finally {
    EX.looking = false;
    EX.test = null;
    expFree();
    if (!EX.on) expPicture?.size(16, 16);
    changed();
  }
}
/** The list before the export. level: ok, look, bad. at: places to show, [{t, id}]. */
function expChecks(v) {
  const C = [],
    add = (id, level, text, at) => C.push({ id, level, text, at: at || [] });
  if (!v.plan) return C;
  const { from, to, total } = v.plan,
    o = v.o,
    cover = expCover(v),
    M = v.P.tracks.find((t) => t.main)?.id,
    mine = v.P.items.filter((i) => !i.off && i.at < to && i.at + i.dur > from),
    r = EX.looked?.key === expLookKey(v) ? EX.looked : null,
    hide = new Set(v.P.tracks.filter((t) => t.hide).map((t) => t.id));
  const lost = mine.filter((i) => expFileOf(i) === "lost"),
    soon1 = mine.filter((i) => expFileOf(i) === "soon"),
    names = expNames(soon1);
  if (lost.length)
    add(
      "lost",
      "bad",
      lost.length === 1
        ? T("A file is missing: {1}", expNames(lost)[0])
        : T("{1} items have lost their file", lost.length),
      lost.map((i) => ({ t: i.at, id: i.id })),
    );
  if (soon1.length)
    add(
      "soon",
      "look",
      names.length === 1
        ? T("Still being prepared: {1}. The export waits for it", names[0])
        : T("{1} files are still being prepared. The export waits for them", names.length),
      soon1.map((i) => ({ t: i.at, id: i.id })),
    );
  if (!lost.length && !soon1.length) add("lost", "ok", T("All files are here"));
  if (expSeen(o)) {
    if (r)
      r.black.length
        ? add(
            "black",
            "look",
            r.black.length === 1
              ? T("Black picture at {1}", tc(r.black[0].t))
              : T("{1} black moments", r.black.length),
            r.black.map((b) => ({ t: b.t })),
          )
        : add("black", "ok", T("No black frames"));
    else add("black", "wait", T("Looking for black frames"));
    const words = mine.filter((i) => i.kind === "text" && !hide.has(i.tr) && SIZE.text),
      out = words.filter((i) => {
        try {
          const [w, h] = expWith(v.P, () => SIZE.text(i), { t: i.at + i.dur / 2 }),
            l = clamp(0.5 * i.dur, 0, i.dur),
            s = val(i, "scale", l),
            cx = 0.5 + val(i, "x", l),
            cy = 0.5 + val(i, "y", l),
            a = (w * s) / v.P.w / 2,
            b = (h * s) / v.P.h / 2;
          return (
            cx - a < cover[4] - 0.012 ||
            (cx + a > 1 - cover[2] + 0.012 && (cover[2] < 0.06 || cy + b > 0.41)) ||
            cx + a > 0.988 ||
            cy - b < cover[1] - 0.012 ||
            cy + b > 1 - cover[3] + 0.012
          );
        } catch {
          return false;
        }
      });
    if (words.length)
      out.length
        ? add(
            "safe",
            "look",
            out.length === 1
              ? T("One line of words is under the buttons of {1}", T(cover[0]))
              : T("{1} lines of words are under the buttons of {2}", out.length, T(cover[0])),
            out.map((i) => ({ t: i.at + i.dur / 2, id: i.id })),
          )
        : add("safe", "ok", T("All words clear of {1}", T(cover[0])));
    const short = mine.filter((i) => i.tr === M && i.dur < 3 / v.P.fps - 1e-4);
    short.length
      ? add(
          "short",
          "look",
          short.length === 1
            ? T("One shot is shorter than 3 frames")
            : T("{1} shots are shorter than 3 frames", short.length),
          short.map((i) => ({ t: i.at, id: i.id })),
        )
      : add("short", "ok", T("No shot shorter than 3 frames"));
    const soft = [];
    let worst = 1;
    for (const i of mine) {
      const m = i.kind === "clip" && src(i.src);
      if (!m?.w || hide.has(i.tr)) continue;
      const q = m.w / m.h,
        A = v.P.w / v.P.h,
        k = (q > A === (i.fit === "fill") ? v.H / m.h : v.W / m.w) * val(i, "scale", i.dur / 2);
      if (k > 1.35) {
        soft.push({ t: i.at, id: i.id });
        worst = Math.max(worst, k);
      }
    }
    soft.length
      ? add(
          "soft",
          "look",
          soft.length === 1
            ? T("One shot is blown up, {1} times", num(worst, 1))
            : T("{1} shots are blown up, up to {2} times", soft.length, num(worst, 1)),
          soft,
        )
      : add("soft", "ok", T("Every shot is large enough"));
  }
  if (
    o.sound &&
    !["gif", "picture", "frames", "edl", "fcpxml", "json", "captions"].includes(o.format)
  ) {
    if (!expCanMix()) add("sound", "bad", T("The sound desk isn't here, so the file has no sound"));
    else if (!r) add("sound", "wait", T("Listening for silence and peaks"));
    else {
      r.silent.length
        ? add(
            "silent",
            "look",
            r.silent.length === 1
              ? T("A silence of {1} s", num(r.silent[0].to - r.silent[0].t, 1))
              : T(
                  "{1} silences, {2} s in all",
                  r.silent.length,
                  num(
                    r.silent.reduce((s, q) => s + q.to - q.t, 0),
                    1,
                  ),
                ),
            r.silent.map((s) => ({ t: s.t })),
          )
        : add("silent", "ok", T("No silence longer than 0.7 s"));
      if (r.over)
        r.over.db > 0
          ? add(
              "peak",
              S.master.limit === false ? "bad" : r.over.db > 4 ? "look" : "ok",
              S.master.limit === false
                ? T("The sound goes {1} dB over the top", num(r.over.db, 1))
                : T(
                    "Peaks reach {1} dB over, and are held at {2} dB",
                    num(r.over.db, 1),
                    num(S.master.ceil ?? -1, 0),
                  ),
              [{ t: r.over.t }],
            )
          : add("peak", "ok", T("Loudest peak {1} dB", num(r.over.db, 1)));
    }
  }
  const L = expReady(EX.ready)?.limit;
  if (L && expMoving(o) && EX.o.what !== "markers")
    total < L[0] - 0.01
      ? add(
          "length",
          "look",
          T(
            "{1} s is under the {2} s {3} asks for",
            num(total, 1),
            T(L[0]),
            T(expReady(EX.ready).cat),
          ),
        )
      : total > L[1] + 0.05
        ? add("length", "bad", T("{1} s is over the {2} s limit", num(total, 1), T(L[1])), [
            { t: Math.min(from + (L[1] - v.plan.start) * v.plan.speed, to) },
          ])
        : add(
            "length",
            "ok",
            T(
              "{1} s fits the limit of {2}",
              num(total, 1),
              L[1] >= 3600 ? T("{1} h", Math.round(L[1] / 3600)) : T("{1} s", T(L[1])),
            ),
          );
  if (v.rate && expPacked(o)) {
    if (v.rate.short)
      add("rate", "bad", T("{1} MB is too little for {2} s", T(v.rate.limit), num(total, 0)));
    else if (v.rate.tight)
      add(
        "rate",
        "look",
        T(
          "{1} Mbps is thin for {2} by {3}. A smaller size looks better",
          num(v.rate.v / 1e6, 1),
          v.W,
          v.H,
        ),
      );
    const size = expGuess(v)?.size;
    if (L && size && size > L[2] * 1e6 * 1.02)
      add("mb", "bad", T("About {1}, over the {2} MB limit", expSize(size), T(L[2])));
  }
  const rank = { bad: 0, look: 1, wait: 2, ok: 3 };
  return C.sort((a, b) => rank[a.level] - rank[b.level]);
}
/* A moment after the last change, and only on this page: first the trial, then the look through. */
let expStill = 0,
  expSeenKey = "";
onChange(() => {
  expStill = performance.now();
});
setInterval(() => {
  if (
    S.work !== "export" ||
    EX.on ||
    EX.test ||
    S.playing ||
    document.hidden ||
    !window.READY ||
    performance.now() - expStill < 900 ||
    held != null ||
    Rec.on
  )
    return;
  if (!EX.can) {
    EX.can1 ??= expCanDo();
    return;
  }
  const v = expView();
  if (!v.plan) return;
  if (expMoving(v.o) && !EX.trial[expKind(v.o, v.W, v.H)])
    return void expAlone(() => EX.on || expTry(v));
  const k = expLookKey(v);
  if (EX.looked?.key !== k && expSeenKey !== k) {
    expSeenKey = k;
    expAlone(() => (EX.on ? (expSeenKey = "") : expInspect(v))).finally(() => {
      if (EX.looked?.key !== k) expSeenKey = "";
    });
  }
}, 300);

/* ══ 15. Commands ══ */
const EXP_KNOWN = new Set(Object.keys(EXP_BASE));
/** Checks settings that came from Lex or a saved list before they are used. */
function expSafe(set) {
  const r = {};
  for (const k in set || {}) {
    if (!EXP_KNOWN.has(k)) throw new Error(T("The export has no setting called {1}", T(k)));
    const b = EXP_BASE[k],
      v = set[k];
    if (typeof b === "number") {
      const n = k === "fps" ? v : +v;
      if (!Number.isFinite(n)) throw new Error(T("{1} has to be a number", T(k)));
      r[k] = n;
    } else if (typeof b === "boolean") r[k] = !!v;
    else if (Array.isArray(b)) r[k] = [v].flat().filter((s) => EXP_SHAPE[s]);
    else r[k] = String(v);
  }
  const must = {
    format: Object.keys(EXP_FORMATS),
    codec: ["h264", "h265", "av1", "vp9"],
    what: ["all", "part", "picked", "markers", "shapes"],
    shape: ["same", ...Object.keys(EXP_SHAPE)],
    fps: ["same", ...Object.keys(EXP_FPS)],
    quality: ["steps", "rate", "size", "steady"],
    fitHow: ["speed", "cut", "both"],
    caps: ["burn", "file", "both", "none"],
  };
  for (const k in must)
    if (k in r && !must[k].includes(r[k]))
      throw new Error(T("{1} can be {2}", T(k), must[k].join(", ")));
  if ("step" in r) r.step = clamp(Math.round(r.step), 1, 5);
  return r;
}
const EXP_ASK =
  "o? settings that differ, for example {what: 'part', shape: '1:1', size: '1080', fps: '25', quality: 'size', mb: 10, lufs: -14, fit: 15, fitHow: 'both', caps: 'both', mark: 'text', markText: 'Draft'}. Names: " +
  Object.keys(EXP_BASE).join(", ");
cmd(
  "export.set",
  "Change how the next file is made",
  { set: EXP_ASK.replace("o?", "o") },
  ({ set }) => void expPut(expSafe(set)),
  { quiet: true },
);
cmd(
  "export.ready",
  "Choose ready-made export settings",
  { preset: "s " + EXP_READY.map((p) => p.id).join(", ") + ", or the name of saved settings" },
  ({ preset }) => {
    const p = expReady(preset);
    if (!p) throw new Error(T("No export settings called {1}", preset));
    EX.ready = p.id;
    EX.peek = null;
    EX.o = expSet(p.set);
    return { preset: p.id, why: p.why };
  },
  { quiet: true },
);
cmd(
  "export.add",
  "Add a file to the export queue",
  {
    preset:
      "s? " + EXP_READY.map((p) => p.id).join(", ") + "; what the page is set to when left out",
    set: EXP_ASK,
  },
  (q = {}) => {
    const p = q.preset ? expReady(q.preset) : null;
    if (q.preset && !p) throw new Error(T("No export settings called {1}", T(q.preset)));
    const o = expSet({ ...(p ? p.set : EX.o), ...expSafe(q.set) }),
      L = expAdd(o, p?.name || expReady(EX.ready)?.name || "");
    return {
      added: L.map((j) => ({
        id: j.id,
        name: j.name,
        size: `${j.W}x${j.H}`,
        seconds: +j.plan.total.toFixed(2),
      })),
    };
  },
  { quiet: true },
);
cmd("export.start", "Make everything in the export queue", {}, () => void expOops(expStart()), {
  quiet: true,
});
cmd("export.pause", "Pause the export, or go on", {}, () => void (EX.hold = !EX.hold), {
  quiet: true,
});
cmd(
  "export.stop",
  "Stop the export",
  { id: "s? one job; the one being made when left out" },
  (q) => {
    const j = q?.id ? EX.jobs.find((x) => x.id === q.id) : EX.job;
    if (!j) throw new Error(T("Nothing is being made right now"));
    j.stop = true;
    if (j.state === "waiting") j.state = "stopped";
    if (!q?.id) for (const x of EX.jobs) if (x.state === "waiting") x.state = "stopped";
    EX.hold = false;
  },
  { quiet: true },
);
cmd(
  "export.remove",
  "Take a file out of the queue",
  { id: "s? job; all finished ones when left out" },
  (q) => {
    for (const j of EX.jobs.filter((x) =>
      q?.id ? x.id === q.id : x.state !== "waiting" && x.state !== "working",
    )) {
      j.stop = true;
      expDrop(j);
      EX.jobs.splice(EX.jobs.indexOf(j), 1);
    }
  },
  { quiet: true },
);
cmd(
  "export.save",
  "Save a finished file",
  { id: "s? job; the last finished one when left out", n: "n? which file of the job, from 0" },
  (q) => {
    const j = q?.id
        ? EX.jobs.find((x) => x.id === q.id)
        : [...EX.jobs].reverse().find((x) => x.state === "done"),
      f = j?.files?.[q?.n ?? 0];
    if (!f) throw new Error(T("No finished file to save"));
    return void expOops(expSave(f));
  },
  { quiet: true },
);
cmd(
  "export.watch",
  "Watch a finished file as it is",
  { id: "s? job; the last finished one when left out" },
  (q) => {
    const j = q?.id
      ? EX.jobs.find((x) => x.id === q.id)
      : [...EX.jobs].reverse().find((x) => x.state === "done");
    if (!j?.files?.length) throw new Error(T("No finished file to watch"));
    expWatch(j);
  },
  { quiet: true },
);
cmd(
  "export.check",
  "Check the video before the export: black frames, silence, words under the buttons of the app, missing files",
  {},
  () => {
    const v = expView();
    if (v.err) throw new Error(v.err);
    return expChecks(v).map((c) => ({
      check: c.id,
      result: {
        ok: "fine",
        look: "look at this",
        bad: "wrong",
        wait: "still looking; open the Export page",
      }[c.level],
      what: c.text,
      at: c.at.map((a) => +a.t.toFixed(2)),
    }));
  },
  { quiet: true },
);
cmd(
  "export.keep",
  "Keep these export settings under a name",
  { name: "s" },
  ({ name }) => {
    const n = String(name || "")
      .trim()
      .slice(0, 60);
    if (!n) throw new Error(T("Give the settings a name"));
    const old = EX.mine.find((m) => m.name === n);
    if (!old) roomToKeep();
    const m = old || { id: "mine" + ++expKeyNo, name: n, cat: "My settings", why: "Saved by you" };
    m.set = Object.fromEntries(
      Object.entries(EX.o).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(EXP_BASE[k])),
    );
    m.limit = expReady(EX.ready)?.limit || null;
    m.cover = expReady(EX.ready)?.cover || "edge";
    if (!old) EX.mine.push(m);
    EX.ready = m.id;
  },
  { quiet: true },
);
cmd(
  "export.forget",
  "Delete export settings you saved",
  { name: "s" },
  ({ name }) => {
    EX.mine = EX.mine.filter((m) => m.name !== name && m.id !== name);
    if (!expReady(EX.ready)) EX.ready = "reel";
  },
  { quiet: true },
);
cmd(
  "export.still",
  "Save this frame as a picture",
  {
    format: "s? png, jpeg or webp",
    at: "n? seconds on the timeline",
    size: "s? project, 720, 1080, 1440 or 2160",
  },
  (q = {}) => {
    const t = S.t;
    if (q.at != null) S.t = q.at;
    const o = expSet({
      format: "picture",
      picKind: EXP_PIC[q.format] ? q.format : "png",
      size: q.size || "project",
      name: "{name} " + tc(S.t).replace(/:/g, "-"),
    });
    let p;
    try {
      p = expNow(o);
    } finally {
      S.t = t;
    }
    return void expOops(p);
  },
  { menu: "File", key: "ctrl+shift+e", quiet: true },
);
cmd(
  "export.captions",
  "Save the captions or words as a file",
  { format: "s? srt, vtt or txt" },
  (q = {}) =>
    void expOops(
      expNow({
        format: "captions",
        capKind: ["srt", "vtt", "txt"].includes(q.format) ? q.format : "srt",
        name: "{name}",
      }),
    ),
  { menu: "File", quiet: true },
);
cmd(
  "length.fit",
  "Make the finished file fit a length: a little faster, ending at a cut, or both. The timeline stays as it is",
  {
    seconds: "n 15, 30, 60, 90 or any other; 0 leaves the length",
    how: "s? speed (8% at most), cut, or both",
  },
  (q) => {
    const secs1 = +q.seconds || 0,
      how = ["speed", "cut", "both"].includes(q.how) ? q.how : "both";
    if (secs1 < 0 || secs1 > 36000) throw new Error(T("That length can't be made"));
    expPut({ fit: secs1, fitHow: how });
    const f = expView().plan?.fit;
    note(T(f?.say) || T("The length stays as it is"));
    return f && { happens: f.say, seconds: +expView().plan.total.toFixed(2) };
  },
  { quiet: true },
);
cmd(
  "project.save",
  "Save the project as a file",
  {},
  () => void expOops(expNow({ format: "json", name: "{name}" })),
  { menu: "File", quiet: true },
);
cmd(
  "project.open",
  "Open a project file",
  { text: "s? the contents of the file; asks for a file when left out" },
  (q) => {
    if (q?.text) return expOops(expOpen(q.text));
    const i = Object.assign(document.createElement("input"), {
      type: "file",
      multiple: true,
      accept: ".json,video/mp4,video/quicktime,video/webm,audio/*,image/jpeg,image/png,image/webp",
    });
    i.onchange = () => {
      const F = [...i.files],
        j = F.find((f) => /\.json$/i.test(f.name));
      if (!j) return note(T("Pick the .json file of the project"));
      expOops(
        j.text().then((t) =>
          expOpen(
            t,
            F.filter((f) => f !== j),
          ),
        ),
      );
    };
    i.click();
  },
  { menu: "File", key: "ctrl+o", quiet: true },
);
for (const [n, t, f] of [
  ["export.edl", "Save the cut list (EDL)", "edl"],
  ["export.fcpxml", "Save the timeline for another editor (FCPXML)", "fcpxml"],
  ["export.wav", "Save the sound (WAV)", "wav"],
])
  cmd(n, t, {}, () => void expOops(expNow({ format: f, name: "{name}" })), {
    menu: "File",
    quiet: true,
  });

/* ══ 16. The page ══ */
const expPretty = (o) => {
  const b = [],
    say = { ...EXP_BASE, ...o };
  if (say.what === "shapes") b.push(T("{1} files", 4));
  else if (say.what === "markers") b.push(T("Cut at markers"));
  else if (say.shape !== "same") b.push(say.shape);
  if (say.format !== "mp4")
    b.push(
      say.format === "picture"
        ? say.picKind.toUpperCase()
        : say.format === "frames"
          ? T("PNG zip")
          : say.format.toUpperCase(),
    );
  if (expSeen(say))
    b.push(
      say.size === "project"
        ? T("project size")
        : say.size === "custom"
          ? T("{1} wide", say.w)
          : say.size === "2160"
            ? "4K"
            : say.size + "p",
    );
  if (expMoving(say) && say.fps !== "same") b.push(T("{1} a second", T(say.fps)));
  if (expPacked(say))
    b.push(
      say.quality === "rate"
        ? T("{1} Mbps", say.mbps)
        : say.quality === "size"
          ? T("under {1} MB", say.mb)
          : T(EXP_STEPS[say.step]).toLowerCase(),
    );
  if (expPacked(say)) b.push(!say.sound ? T("no sound") : say.lufs ? T("{1} LUFS", say.lufs) : "");
  if (say.fit) b.push(T("to {1} s", T(say.fit)));
  return b.filter(Boolean).join(", ");
};
/** Settings a person kept carry the name they gave. */
const expCalled = (p) => (p.cat === "My settings" ? own(p.name) : p.name);
const expGlyph = (s) => {
  const [w, h] = EXP_SHAPE[s] || [1, 1],
    k = 15 / Math.max(w, h),
    a = w * k,
    b = h * k;
  return `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><rect x="${(10 - a / 2).toFixed(1)}" y="${(10 - b / 2).toFixed(1)}" width="${a.toFixed(1)}" height="${b.toFixed(1)}" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"${EXP_SHAPE[s] ? "" : ' stroke-dasharray="2.5 2"'}/></svg>`;
};
/* The rows of the options. Each belongs to one name in EX.o. */
const expOptions = (L, v) =>
  L.map((x) => {
    const [k, n, off] = Array.isArray(x) ? x : [x, x];
    return `<option value="${esc(k)}"${String(k) === String(v) ? " selected" : ""}${off ? " disabled" : ""}>${esc(T(n))}</option>`;
  }).join("");
const expPick = (k, name, L, more = "") =>
  `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><select id="x-${k}" data-x="${k}">${expOptions(L, EX.o[k])}</select></label>${more}</div>`;
const expSlide = (k, name, a, b, step, unit) =>
  `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><input type="range" id="x-${k}" data-x="${k}" min="${a}" max="${b}" step="${step}" value="${esc(EX.o[k])}"></label><output class="num" data-unit="${esc(unit)}">${expUnit(EX.o[k], unit)}</output></div>`;
const expUnit = (v, u) =>
    u === "%"
      ? Math.round(v * 100) + "%"
      : u === "step"
        ? T(EXP_STEPS[v])
        : (+v).toLocaleString(PAGE.locale, { maximumFractionDigits: 2, useGrouping: false }) +
          (u ? " " + u : ""),
  expType = (k, name, hint = "") =>
    `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><input type="text" id="x-${k}" data-x="${k}" value="${esc(EX.o[k])}" placeholder="${esc(T(hint))}" autocomplete="off"></label></div>`;
const expBox1 = (k, name) =>
    `<label class="ck"><input type="checkbox" id="x-${k}" data-x="${k}"${EX.o[k] ? " checked" : ""}><span>${esc(T(name))}</span></label>`,
  expInk = (k, name) =>
    `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><input type="color" id="x-${k}" data-x="${k}" value="${esc(EX.o[k])}"></label></div>`;
const expNum = (k, label1, a, b, step = 1) =>
    `<input type="number" id="x-${k}" data-x="${k}" min="${a}" max="${b}" step="${step}" value="${esc(EX.o[k] || "")}" aria-label="${esc(T(label1))}">`,
  expSay = (s, bad) => (s ? `<p class="fact${bad ? " bad" : ""}">${esc(T(s))}</p>` : "");
const expPics = () => [
  ["", "None"],
  ...media.filter((m) => m.kind === "image" && !m.lost).map((m) => [m.id, own(m.name)]),
];
/** Everything on the right, in folds. Only what means something for the chosen kind of file is shown. */
function expOptionsHtml(v) {
  const o = EX.o,
    c = EX.can || {},
    moving = expMoving(o),
    packed = expPacked(o),
    seen1 = expSeen(o),
    snd = packed || o.format === "wav" || o.format === "m4a",
    H = [],
    g = expGuess(v),
    P = { w: S.w, h: S.h },
    short = Math.min(P.w, P.h),
    able = (n, k) => (EX.can && !c[k] ? T("{1}, not on this computer", T(n)) : T(n));
  H.push(
    fold(
      "x-what",
      "What to save",
      `<div class="exp-what" role="radiogroup" aria-label="${T("What to save")}">${[
        ["all", "Whole video", fmt(v.whole || 0)],
        [
          "part",
          "Chosen part",
          S.in != null || S.out != null
            ? fmt(Math.max(0, (S.out ?? v.whole) - (S.in ?? 0)))
            : T("In to Out"),
        ],
        ["picked", "Picked items", S.sel.length ? T("{1} picked", S.sel.length) : T("none picked")],
        [
          "markers",
          "Each marked part",
          S.markers.length
            ? S.markers.length === 1
              ? T("1 marker")
              : T("{1} markers", S.markers.length)
            : T("no markers"),
        ],
        ["shapes", "Every shape", T("{1} files", o.shapes.length)],
      ]
        .map(
          ([k, n, s]) =>
            `<button role="radio" data-act="exp-what" data-id="${k}" aria-checked="${o.what === k}"><b>${T(n)}</b><small>${s}</small></button>`,
        )
        .join(
          "",
        )}</div>${o.what === "shapes" ? `<div class="row tight">${["9:16", "4:5", "1:1", "16:9", "2:3"].map((s) => `<button class="tog" data-act="exp-shape" data-id="${s}" aria-pressed="${o.shapes.includes(s)}">${T(s)}</button>`).join("")}</div>` : ""}${expPick(
        "format",
        "Kind of file",
        Object.entries(EXP_FORMATS).map(([k, f]) => [k, f[0]]),
      )}${expSay(EXP_FORMATS[o.format][1])}`,
    ),
  );
  if (seen1)
    H.push(
      fold(
        "x-size",
        "Shape and size",
        `${o.what === "shapes" ? "" : expPick("shape", "Shape|video", [["same", T("Same as the project, {1}", T(S.ratio))], ...["9:16", "4:5", "1:1", "16:9", "2:3", "4:3", "21:9"].map((s) => [s, s])])}${expPick(
          "size",
          "Size",
          [
            ["project", T("Project, {1} by {2}", P.w, P.h)],
            ["720", "720p"],
            ["1080", "1080p"],
            ["1440", "1440p"],
            ["2160", "4K"],
            ["custom", "Own size"],
          ],
        )}${o.size === "custom" ? `<div class="kr exp-wh"><span>${T("Wide, high")}</span>${expNum("w", "Width", 16, 4096, 2)}<button class="ic tog" data-act="exp-lock" aria-pressed="${o.lock}" aria-label="${T("Keep the shape")}" title="${T("Keep the shape")}">${I.link}</button>${expNum("h", "Height", 16, 4096, 2)}</div>` : ""}${expSay(v.W ? (v.shape !== expRatio(P.w, P.h) ? T("The file is {1} by {2} dots. Shots are moved to keep what matters in view", v.W, v.H) : T("The file is {1} by {2} dots", v.W, v.H)) : "")}${moving ? expPick("fps", "Frames a second", [["same", T("Same as the project, {1}", S.fps)], ...(o.format === "gif" ? ["10", "12", "15", "20", "25"] : ["23.976", "24", "25", "29.97", "30", "50", "60"]).map((f) => [f, f])]) : ""}${expBox1("fine", "Fine scaling: work it out larger, then shrink")}${expSlide("sharp", "Sharpen after", 0, 1, 0.05, "%")}`,
      ),
    );
  if (packed)
    H.push(
      fold(
        "x-pic",
        "Picture quality",
        `${expPick(
          "codec",
          "Packing",
          (o.format === "webm"
            ? [
                ["vp9", "VP9"],
                ["av1", "AV1, smallest"],
              ]
            : [
                ["h264", "H.264, plays everywhere"],
                ["h265", "H.265, smaller"],
                ["av1", "AV1, smallest"],
                ["vp9", "VP9"],
              ]
          ).map(([k, n]) => [k, able(n, k), EX.can && !c[k]]),
        )}${
          o.codec === "h264"
            ? expPick("profile", "Profile", [
                ["auto", "Best that fits"],
                ["high", able("High|profile", "high"), EX.can && !c.high],
                ["main", able("Main|profile", "main"), EX.can && !c.main],
                ["baseline", able("Baseline, old devices", "baseline"), EX.can && !c.baseline],
              ])
            : ""
        }${expPick("quality", "Set by", [
          ["steps", "Quality"],
          ["rate", "Exact rate"],
          ["size", "File size"],
          [
            "steady",
            able("Same quality in every frame", "steady-" + o.codec),
            EX.can && !c["steady-" + o.codec],
          ],
        ])}${o.quality === "steps" ? expSlide("step", "Quality", 1, 5, 1, "step") : ""}${
          o.quality === "rate"
            ? `${expPick("flow", "Rate", [
                ["variable", "Moves with the picture"],
                ["constant", "Always the same"],
              ])}${expSlide("mbps", "Target|quality", 0.2, 80, 0.1, T("Mbps"))}${o.flow === "variable" ? expSlide("most", "Most in a second", 0.3, 120, 0.1, T("Mbps")) : ""}`
            : ""
        }${o.quality === "size" ? `<div class="kr exp-wh"><span>${T("No more than")}</span>${expNum("mb", "Megabytes", 0.1, 4000, 0.1)}<small>${T("MB")}</small></div>` : ""}${o.quality === "steady" ? expSlide("qp", "Coarseness", 10, 42, 1, "") : ""}${o.quality === "steps" || o.quality === "rate" ? `<div class="kr exp-wh"><span>${T("Size limit")}</span>${expNum("cap", "Megabytes, empty for none", 0, 4000, 0.1)}<small>${T("MB, or empty")}</small></div>` : ""}${v.rate ? expSay(o.quality === "steady" ? "The size follows the picture. Lower is finer" : T("{1} Mbps picture{2}{3}", num(v.rate.v / 1e6, v.rate.v < 1e6 ? 2 : 1), v.rate.a ? T(", {1} kbps sound", v.rate.a / 1000) : "", v.rate.held ? T(", held by the size limit") : ""), v.rate.tight) : ""}${expPick(
          "keys",
          "Keyframe every",
          [
            [0.5, "half a second"],
            [1, "second"],
            [2, "2 seconds"],
            [4, "4 seconds"],
            [10, "10 seconds"],
          ],
        )}${expPick("worker", "Made by", [
          ["auto", "Whatever fits best"],
          ["hardware", able("Graphics chip, fast", "hardware"), EX.can && !c.hardware],
          ["exact", able("Processor, exact", "exact"), EX.can && !c.exact],
        ])}${expPick("range", "Brightness range", [
          ["limited", "Video, 16 to 235"],
          ["full", "Full, 0 to 255"],
        ])}${expSay("Colours are bt709, as every app expects. HDR, 10 bits and ProRes can't be made in a browser: save every frame for that.")}`,
      ),
    );
  if (o.format === "gif")
    H.push(
      fold(
        "x-gif",
        "GIF",
        `${expSlide("colours", "Colours", 8, 255, 1, "")}${expPick("dither", "Mix colours", [
          ["spread", "Finely spread"],
          ["pattern", "In a pattern, smaller"],
          ["none", "Not, flat areas"],
        ])}${expBox1("each", "Own colours for every frame")}${expSlide("still", "Ignore small changes", 0, 24, 1, "")}${expPick(
          "loop",
          "Play",
          [
            [0, "Again and again"],
            [1, "Once"],
            [3, "3 times"],
            [5, "5 times"],
          ],
        )}${expSay("The jump from the last frame to the first is measured when it's made")}`,
      ),
    );
  if (o.format === "picture" || o.format === "frames")
    H.push(
      fold(
        "x-pics",
        "Picture file",
        `${expPick("picKind", "Format", [
          ["png", "PNG, nothing lost"],
          ["jpeg", "JPEG, small"],
          ["webp", "WebP, smaller"],
        ])}${o.picKind === "png" ? "" : expSlide("picQ", "Quality", 0.3, 1, 0.01, "%")}${
          o.format === "frames"
            ? expPick("every", "Take", [
                [1, "every frame"],
                [2, "every 2nd"],
                [5, "every 5th"],
                [15, "every 15th"],
                [30, "every 30th"],
              ])
            : expSay(T("The frame at {1}", tc(S.t)))
        }`,
      ),
    );
  if (o.format === "captions")
    H.push(
      fold(
        "x-cap",
        "Captions",
        expPick("capKind", "Format", [
          ["srt", "srt, for most apps"],
          ["vtt", "vtt, for websites"],
          ["txt", "Plain text"],
        ]),
      ),
    );
  if (snd)
    H.push(
      fold(
        "x-sound",
        "Sound",
        `${packed ? expBox1("sound", "With sound") : ""}${
          o.sound || !packed
            ? `${
                packed
                  ? expPick(
                      "acodec",
                      "Packing",
                      o.format === "webm"
                        ? [["opus", "Opus"]]
                        : [
                            ["aac", able("AAC", "aac"), EX.can && !c.aac],
                            ["opus", able("Opus", "opus"), EX.can && !c.opus],
                          ],
                    )
                  : ""
              }${
                o.format === "wav"
                  ? expPick("bits", "Depth", [
                      [16, "16 bits"],
                      [24, "24 bits"],
                      [32, "32 bits, with room"],
                    ])
                  : expPick("akbps", "Rate", [
                      [96, "96 kbps"],
                      [128, "128 kbps"],
                      [160, "160 kbps"],
                      [192, "192 kbps"],
                    ])
              }${expPick("sr", "Samples", [
                [48000, "48 kHz, for video"],
                [44100, "44.1 kHz"],
              ])}${expPick("ch", "Channels", [
                [2, "Stereo"],
                [1, "Mono"],
              ])}${expPick("lufs", "Loudness", [
                [0, "Leave it as it is"],
                [-14, "-14, social apps"],
                [-16, "-16, podcasts, websites"],
                [-23, "-23, television"],
              ])}${EX.looked?.loud > -60 && EX.looked.key === expLookKey(v) ? expSay(T("The mix is at {1} LUFS now", num(EX.looked.loud, 1))) : ""}`
            : ""
        }`,
      ),
    );
  if (moving || snd)
    H.push(
      fold(
        "x-len",
        "Length",
        `<div class="row tight exp-fit">${[0, 15, 30, 60, 90].map((n) => `<button class="tog" data-run="length.fit" data-args="${attr({ seconds: n, how: o.fitHow })}" aria-pressed="${o.fit === n}">${n ? T("{1} s", T(n)) : T("As it is")}</button>`).join("")}</div>${
          o.fit
            ? `${expPick("fitHow", "How", [
                ["both", "Faster, then end at a cut"],
                ["speed", "Faster, 8% at most"],
                ["cut", "End at a cut"],
              ])}${v.plan ? expSay(v.plan.fit.say, !v.plan.fit.fits) : ""}`
            : ""
        }`,
        !!o.fit,
      ),
    );
  if (seen1 && o.format !== "gif")
    H.push(
      fold(
        "x-caps",
        "Captions",
        `${expPick("caps", "Captions", [
          ["burn", "In the picture"],
          ["file", "In a file beside it"],
          ["both", "Both"],
          ["none", "None"],
        ])}${
          o.caps === "file" || o.caps === "both"
            ? expPick("capKind", "File", [
                ["srt", "srt"],
                ["vtt", "vtt"],
              ])
            : ""
        }${expSay(v.caps ? T("{1} captions. Titles always stay in the picture", T(v.caps)) : (v.P ? expWords(v.P).length : 0) ? "No captions yet. Words on the picture stay; a file takes them as its lines" : "There are no words on the timeline")}`,
        o.caps !== "burn",
      ),
    );
  if (moving || snd)
    H.push(
      fold(
        "x-ends",
        "Start and end",
        `${expSlide("fadeIn", "Fade in", 0, 3, 0.1, "s")}${expSlide("fadeOut", "Fade out", 0, 4, 0.1, "s")}${o.fadeIn || o.fadeOut ? expInk("fadeC", "Through") : ""}${moving ? `${expBox1("startOn", "Card at the start")}${o.startOn ? expType("startText", "Words", "Your line") + expType("startSub", "Small line", "") + expSlide("startSecs", "Seconds", 0.5, 6, 0.1, "s") : ""}${expBox1("endOn", "Card at the end")}${o.endOn ? expType("endText", "Words", "Shop name") + expType("endSub", "Small line", "yourshop.com") + expSlide("endSecs", "Seconds", 0.5, 8, 0.1, "s") : ""}${o.startOn || o.endOn ? expPick("cardPic", "Logo", expPics()) + expInk("cardC", "Colour") + expInk("cardInk", "Words") : ""}` : ""}`,
        !!(o.startOn || o.endOn || o.fadeIn || o.fadeOut),
      ),
    );
  if (seen1)
    H.push(
      fold(
        "x-mark",
        "Mark over it",
        `${expPick("mark", "Mark|video", [
          ["none", "None"],
          ["text", "Words"],
          ["picture", "A picture, like a logo"],
        ])}${o.mark === "text" ? expType("markText", "Words", "Draft") : ""}${o.mark === "picture" ? expPick("markPic", "Picture", expPics()) : ""}${o.mark !== "none" ? expPick("markAt", "Place", Object.entries(EXP_PLACES)) + expSlide("markSize", "Width", 0.04, 0.9, 0.01, "%") + expSlide("markOp", "Strength", 0.05, 1, 0.05, "%") : ""}`,
        o.mark !== "none",
      ),
    );
  H.push(
    fold(
      "x-name",
      "File name",
      `${expType("name", "Name", "{name} {shape}")}<div class="row tight">${["name", "shape", "size", "date", "part", "place", "fps"].map((k) => `<button data-act="exp-token" data-id="${k}">${T(k)}</button>`).join("")}</div>`,
      false,
    ),
  );
  void g;
  void short;
  return H.join("");
}
const expChanged = () => {
  const p = expReady(EX.ready);
  return !p || JSON.stringify(expSet(p.set)) !== JSON.stringify(EX.o);
};
/** Changes settings and keeps those together that belong together. */
function expPut(set) {
  const o = EX.o,
    was = { ...o };
  Object.assign(o, set);
  if (set.format) {
    if (o.format === "webm" && !["vp9", "av1"].includes(o.codec)) o.codec = "vp9";
    if (o.format === "mp4" && was.format === "webm") o.codec = "h264";
    if (o.format === "gif") {
      if (was.format !== "gif") {
        if (!("size" in set)) Object.assign(o, { size: "custom", w: 480, h: 0 });
        if (!("fps" in set)) o.fps = "12";
      }
    } else if (was.format === "gif") {
      if (o.size === "custom" && !("size" in set)) o.size = "1080";
      if (!("fps" in set)) o.fps = "same";
    }
    if (o.format === "webm") o.acodec = "opus";
    else if (was.format === "webm") o.acodec = "aac";
  }
  if (o.size === "custom" && (o.lock || !o.w || !o.h)) {
    const [a, b] = EXP_SHAPE[o.what === "shapes" ? o.shapes[0] : o.shape] || [S.w, S.h],
      r = a / b;
    if ("h" in set && !("w" in set) && o.h) o.w = expEven(o.h * r);
    else if (o.w) o.h = expEven(o.w / r);
  }
  for (const k of ["w", "h"]) if (o[k]) o[k] = clamp(Math.round(o[k]), 16, 4096);
  o.mb = clamp(+o.mb || 16, 0.1, 4000);
  o.cap = clamp(+o.cap || 0, 0, 4000);
  if (o.most < o.mbps) "mbps" in set ? (o.most = Math.round(o.mbps * 14) / 10) : (o.mbps = o.most);
  if (o.quality === "steady" && EX.can && !EX.can["steady-" + o.codec]) o.quality = "steps";
  expStill = performance.now();
}
document.addEventListener("input", (e) => {
  const t = e.target,
    k = t.dataset?.x;
  if (!k || t.type !== "range") return;
  EX.o[k] = +t.value;
  const u = t.closest(".kr").querySelector("output");
  if (u) u.textContent = expUnit(t.value, u.dataset.unit);
  EX.slide = true;
  S.dirty = true;
  expStill = performance.now();
});
document.addEventListener("change", (e) => {
  const t = e.target,
    k = t.dataset?.x;
  if (!k) return;
  EX.slide = false;
  const b = EXP_BASE[k];
  expPut({
    [k]: t.type === "checkbox" ? t.checked : typeof b === "number" ? +t.value || 0 : t.value,
  });
  changed();
});
document.addEventListener("input", (e) => {
  if (e.target.id === "x-find") {
    EX.q = e.target.value;
    changed();
  }
});
act("exp-what", (el) => {
  EX.o.what = el.dataset.id;
  changed();
});
act("exp-shape", (el) => {
  const s = el.dataset.id,
    L = EX.o.shapes;
  EX.o.shapes = L.includes(s) ? L.filter((x) => x !== s) : [...L, s];
  EX.peek = EX.o.shapes.includes(s) ? s : EX.o.shapes[0];
  changed();
});
act("exp-peek", (el) => {
  EX.peek = el.dataset.id;
  changed();
});
act("exp-lock", () => {
  EX.o.lock = !EX.o.lock;
  if (EX.o.lock) expPut({ w: EX.o.w });
  changed();
});
act("exp-token", (el) => {
  EX.o.name = (EX.o.name + " {" + el.dataset.id + "}").trim();
  changed();
});
act("exp-safe", () => {
  EX.safe = !EX.safe;
  changed();
});
act("exp-go", () => {
  const now = EX.on;
  expOops(
    (async () => {
      expAdd({ ...EX.o }, expReady(EX.ready)?.name || "");
      changed();
      if (!now) await expStart();
    })(),
  );
});
act("exp-add", () => {
  expOops(
    (async () => {
      const L = expAdd({ ...EX.o }, expReady(EX.ready)?.name || "");
      note(
        L.length === 1
          ? T("Waiting in the queue")
          : T("{1} files are waiting in the queue", L.length),
      );
      changed();
    })(),
  );
});
act("exp-again", (el) => {
  const j = EX.jobs.find((x) => x.id === el.dataset.id);
  if (j) {
    j.state = "waiting";
    j.stop = j.hold = false;
    expOops(expStart());
    changed();
  }
});
act("exp-pause", (el) => {
  const j = EX.jobs.find((x) => x.id === el.dataset.id);
  if (j) j.hold = !j.hold;
  changed();
});
act("exp-without", (el) => {
  const j = EX.jobs.find((x) => x.id === el.dataset.id);
  if (j) j.without = true;
});
act("exp-show", (el) => {
  const c = expChecks(expView()).find((x) => x.id === el.dataset.id);
  if (!c?.at.length) return;
  const n = (EX.spots[c.id] = ((EX.spots[c.id] ?? -1) + 1) % c.at.length),
    a = c.at[n];
  toggle(false);
  if (a.id && item(a.id)) S.sel = [a.id];
  seek(a.t);
  S.t = clamp(a.t, 0, Math.max(0, length() - 0.01));
  changed();
});
act("exp-keep", () => {
  const d = dialog(
    `<h2>${T("Keep these settings")}</h2><p>${T("They stand at the top of the list, and go along in the project file.")}</p><form id="x-keep"><input id="x-keep-name" value="${esc(expReady(EX.ready)?.cat === "My settings" ? expReady(EX.ready).name : T("{1} {2}, mine", T(expReady(EX.ready)?.cat || ""), T(expReady(EX.ready)?.name || "")))}" aria-label="${T("Name")}"><button class="go">${T("Keep")}</button></form>`,
  );
  d.className = "";
  $("#x-keep").onsubmit = (e) => {
    e.preventDefault();
    run("export.keep", { name: $("#x-keep-name").value });
    d.close();
  };
  $("#x-keep-name").select();
});
document.addEventListener("otherfile", (e) => {
  if (/\.json$/i.test(e.detail.name)) expOops(e.detail.text().then((t) => expOpen(t)));
});
act("exp-all", () =>
  expOops(
    (async () => {
      const F = EX.jobs.filter((j) => j.state === "done").flatMap((j) => j.files),
        L = [];
      for (const f of F) L.push({ name: f.name, data: await expBytes(f.blob) });
      await expSave({
        name: expName({ name: "{name} {date}" }, {}) + ".zip",
        ext: "zip",
        blob: expZip(L),
      });
    })(),
  ),
);
/** Plays the finished file itself, not the preview, and says what is really in it. */
function expWatch(j) {
  const f = j.files[0],
    u = expUrl(f),
    body = f.video
      ? `<video id="x-play" src="${u}" controls playsinline loop></video>`
      : f.image || /^(png|jpg|webp)$/.test(f.ext)
        ? `<img src="${u}" alt="${T("The finished picture")}">`
        : f.audio
          ? `<audio id="x-play" src="${u}" controls></audio>`
          : f.text
            ? `<pre id="x-text"></pre>`
            : `<p>${T("{1} pictures in one zip.", f.count)}</p>`,
    facts = [
      [T("Size"), expSize(f.size)],
      f.W ? [T("Dots|quality"), `<span id="x-dots">${T("{1} by {2}", f.W, f.H)}</span>`] : 0,
      f.seconds ? ["Length", `<span id="x-secs">${T("{1} s", num(f.seconds, 2))}</span>`] : 0,
      f.video
        ? [T("Frames"), T("{1} at {2} a second", T(j.plan.frames), +j.plan.fps.toFixed(3))]
        : 0,
      j.codec && f.video ? ["Picture", esc(j.codec)] : 0,
      j.heard ? ["Sound", j.heard] : 0,
      j.loud > -60 ? ["Loudness", T("{1} LUFS", num(j.loud, 1))] : 0,
      j.peak && f.video ? [T("Busiest second"), T("{1} Mbps", num(j.peak / 1e6, 1))] : 0,
      j.gap != null
        ? [
            T("End to start"),
            j.gap < 0.03
              ? T("Loops cleanly")
              : j.gap < 0.1
                ? T("A small jump")
                : T("A clear jump, {1}%", Math.round(j.gap * 100)),
          ]
        : 0,
      j.took ? [T("Made in"), expTime(j.took)] : 0,
    ].filter(Boolean);
  const d = dialog(
    `<h2>${esc(f.name)}</h2><div class="exp-play">${body}</div><dl class="exp-facts">${facts.map(([a, b]) => `<div><dt>${T(a)}</dt><dd>${b}</dd></div>`).join("")}</dl>${j.warn ? `<p class="exp-warn">${esc(j.warn)}</p>` : ""}<div class="row">${j.files.map((x, n) => `<button class="${n ? "" : "go"}" data-run="export.save" data-args="${attr({ id: j.id, n })}">${n ? T("Save {1}", "." + x.ext) : T("Save")}</button>`).join("")}${useBtn(j)}</div>`,
  );
  d.className = "exp-dlg";
  if (S.playing) toggle(false);
  const m = $("#x-play");
  if (m) {
    m.onloadedmetadata = () => {
      if (m.videoWidth)
        $("#x-dots").textContent = T("{1} by {2}", T(m.videoWidth), T(m.videoHeight));
      if (isFinite(m.duration)) $("#x-secs").textContent = T("{1} s", num(m.duration, 2));
    };
    m.onerror = () => note(T("This browser can't play this kind of file. The file itself is fine"));
    m.play?.().catch(() => {});
  }
  if (f.text)
    f.blob.text().then((t) => {
      const p = $("#x-text");
      if (p) p.textContent = t.slice(0, 20000);
    });
  d.addEventListener(
    "close",
    () => {
      d.querySelector(".exp-play")?.replaceChildren();
    },
    { once: true },
  );
}
const expSub = (j) =>
  [
    j.place,
    j.W && expSeen(j.o) ? T("{1} by {2}", j.W, j.H) : "",
    expMoving(j.o) || ["wav", "m4a"].includes(j.o.format) ? fmt(j.plan.total) : "",
    j.o.format === "picture" || !expSeen(j.o) ? "" : "",
  ]
    .filter(Boolean)
    .join(", ");
const expLive = (j) =>
  j.state === "working"
    ? j.hold || EX.hold
      ? T("Paused")
      : j.fps && j.of && !j.waits
        ? T(
            "{1}. {2} frames a second, {3} left",
            j.stage || T("Working"),
            num(j.fps, j.fps < 10 ? 1 : 0),
            expTime(j.left),
          )
        : j.stage || T("Working")
    : j.state === "done"
      ? [T("{1}, made in {2}", expSize(j.size), expTime(j.took)), j.warn, j.useNo]
          .filter(Boolean)
          .join(". ")
      : j.state === "failed"
        ? j.err
        : j.state === "stopped"
          ? T("Stopped")
          : T("Waiting");
/** Sends the finished video to its post on ScaleX. Only an MP4 can go there; the button says why another one can't. */
const useBtn = (j) => {
  if (!j.files[0]?.video || !Store.can.use) return "";
  if (j.used) return `<a class="button" href="${esc(j.used.href)}">${T("Open the post")}</a>`;
  if (j.sending)
    return `<button disabled>${T("Sending, {1}%", Math.round(j.sending.k * 100))}</button>`;
  const no = useNo(j);
  return `<button class="${no ? "" : "go"}" data-act="use-it" data-id="${j.id}" title="${esc(no || T("Puts this video on its post as a draft"))}">${T("Use in ScaleX")}</button>`;
};
/** Whether to ask if AI made a clip: this video can still go to a post, and no clip in it is marked. */
const expAskAi = (j) => {
  if (j.state !== "done" || j.used || !useBtn(j)) return false;
  const used = JSON.parse(j.was)
    .items.map((i) => src(i.src || i.style?.pic))
    .filter((m) => m && m.kind !== "audio");
  return used.length > 0 && !used.some((m) => m.ai);
};
const expRow = (j) =>
  `<li data-job="${j.id}" class="${j.state}"><div class="exp-id"><b title="${esc(j.name)}">${esc(j.name)}</b><small>${esc(expSub(j))}</small></div><div class="exp-run"><span class="exp-line"><i></i></span><small data-live></small></div><div class="exp-do">${j.state === "working" ? `${j.waits ? `<button class="go" data-act="exp-without" data-id="${j.id}">${T("Go on without it")}</button>` : ""}<button data-act="exp-pause" data-id="${j.id}">${j.hold ? T("Go on") : T("Pause")}</button>${btn("Stop", "export.stop", { id: j.id })}` : j.state === "done" ? `${useBtn(j)}${btn("Watch", "export.watch", { id: j.id })}${j.files.map((f, n) => btn(n ? "." + f.ext : f.saved ? T("Save again") : T("Save"), "export.save", { id: j.id, n }, n || f.saved ? "" : 'class="go"')).join("")}` : j.state === "waiting" ? "" : `<button data-act="exp-again" data-id="${j.id}">${T("Again")}</button>`}${j.state === "working" ? "" : `<button class="ic" data-run="export.remove" data-args="${attr({ id: j.id })}" aria-label="${T("Take {1} out", esc(j.name))}">${I.close}</button>`}</div></li>`;
panel({
  id: "export",
  name: "Export",
  icon: I.out,
  where: "page",
  order: 1,
  html() {
    const v = expView(),
      q = foldText(EX.q),
      all = [...EX.mine, ...EXP_READY].filter(
        (p) =>
          !q ||
          foldText(
            `${findBy({ ...p, name: expCalled(p), sub: p.why })} ${expPretty(p.set)}`,
          ).includes(q),
      ),
      cats = [...new Set(all.map((p) => p.cat))],
      ready = expReady(EX.ready),
      g = expGuess(v),
      C = expChecks(v),
      cover = expCover(v),
      wrong = C.filter((c) => c.level === "bad" || c.level === "look").length,
      parts = v.parts?.length || 1,
      waits = EX.jobs.filter((j) => j.state === "waiting").length;
    return `<div class="exp"><aside class="exp-ready"><div class="find">${I.find}<input type="text" id="x-find" value="${esc(EX.q)}" placeholder="${T("Search {1} ready settings", EXP_READY.length + EX.mine.length)}" aria-label="${T("Search ready settings")}"></div><div class="exp-list" data-scroll="ready">${
      cats
        .map(
          (c) =>
            `<section><h4>${esc(T(c))}</h4><ul>${all
              .filter((p) => p.cat === c)
              .map(
                (p) =>
                  `<li><button data-run="export.ready" data-args="${attr({ preset: p.id })}" aria-pressed="${EX.ready === p.id}">${expGlyph(p.set.what === "shapes" ? "" : p.set.shape)}<span><b>${esc(T(expCalled(p)))}</b><em>${esc(expPretty(p.set))}</em><small>${esc(T(p.why))}</small></span></button>${p.cat === "My settings" ? `<button class="ic" data-run="export.forget" data-args="${attr({ name: p.name })}" aria-label="${T("Delete {1}", esc(p.name))}">${I.close}</button>` : ""}</li>`,
              )
              .join("")}</ul></section>`,
        )
        .join("") || `<p class="none">${T('Nothing called "{1}"', esc(EX.q))}</p>`
    }</div></aside>
    <section class="exp-mid"><header><h3>${esc(ready ? T(ready.cat) + ", " + T(expCalled(ready)) : T("Your settings"))}</h3>${EX.o.what === "shapes" ? `<div class="seg" role="group" aria-label="${T("Look at a shape")}">${EX.o.shapes.map((s) => `<button data-act="exp-peek" data-id="${s}" aria-pressed="${v.o.shape === s}">${T(s)}</button>`).join("")}</div>` : ""}<span class="grow"></span><button class="tog" data-act="exp-safe" aria-pressed="${EX.safe}">${T("What the app covers")}</button></header>
      <div class="exp-view" id="x-view"><div class="exp-frame" id="x-frame"><canvas id="x-pic" role="img" aria-label="${T("The picture as it will be saved")}"></canvas>${EX.safe && expSeen(v.o) ? `<div class="exp-cover" aria-hidden="true"><i style="inset:0 0 auto;height:${cover[1] * 100}%"></i><i style="inset:auto 0 0;height:${cover[3] * 100}%"></i><i style="inset:${cover[2] < 0.06 ? cover[1] * 100 : 40}% 0 ${cover[3] * 100}% auto;width:${cover[2] * 100}%"></i><i style="inset:${cover[1] * 100}% auto ${cover[3] * 100}% 0;width:${cover[4] * 100}%"></i></div>` : ""}</div>${v.err ? `<p class="exp-err">${esc(v.err)}</p>` : ""}</div>
      <div class="exp-ctl"><button class="ic" data-run="play.back" aria-label="${T("One frame back")}">${I.back}</button><button class="ic big" data-run="play.toggle" id="x-toggle" aria-label="${T("Play or pause")}">${I.play}${I.pause}</button><button class="ic" data-run="play.on" aria-label="${T("One frame on")}">${I.fwd}</button><output id="x-now"></output><span class="grow"></span><button data-run="mark.in">${T("In|video")}</button><button data-run="mark.out">${T("Out|video")}</button>${S.in != null || S.out != null ? `<button data-run="mark.clear">${T("Whole video")}</button>` : ""}</div>
      <canvas id="x-bar" aria-label="${T("The timeline, with the part that will be saved")}"></canvas>
      <div class="exp-checks" data-scroll="checks"><h4>${C.length ? (wrong ? (wrong === 1 ? T("One thing to look at") : T("{1} things to look at", wrong)) : EX.looking || C.some((c) => c.level === "wait") ? T("Checking") : T("Ready to save")) : T("Nothing to check yet")}</h4><ul>${C.map((c) => `<li class="${c.level}"><i></i><span>${esc(c.text)}</span>${c.at.length ? `<button data-act="exp-show" data-id="${c.id}">${T("Show me")}${c.at.length > 1 ? ` <small>${EX.spots[c.id] == null ? c.at.length : T("{1} of {2}", EX.spots[c.id] + 1, c.at.length)}</small>` : ""}</button>` : ""}</li>`).join("")}</ul></div></section>
    <aside class="exp-opt"><div class="exp-folds" data-scroll="opt">${expOptionsHtml(v)}</div><footer><p class="exp-name" title="${esc(v.plan ? expName(EX.o, { shape: expSeen(v.o) ? v.shape : "", W: expSeen(v.o) ? v.W : 0, H: v.H, place: ready?.name, fps: v.plan.fps }) : "")}">${esc(v.plan ? expName(EX.o, { shape: expSeen(v.o) ? v.shape : "", W: expSeen(v.o) ? v.W : 0, H: v.H, place: ready?.name, fps: v.plan.fps }) : "")}</p><dl><div><dt>${T("Size")}</dt><dd>${g?.size ? (g.sure ? T("about {1}", expSize(g.size)) : T("roughly {1}", expSize(g.size))) : expMoving(v.o) ? T("measuring") : T("small")}</dd></div><div><dt>${T("Time")}</dt><dd>${g?.time ? T("about {1}", expTime(g.time)) : T("measuring")}</dd></div><div><dt>${T("Length")}</dt><dd>${v.plan ? (expMoving(v.o) || ["wav", "m4a"].includes(v.o.format) ? fmt(v.plan.total) : T("one file")) : "-"}</dd></div></dl><div class="row"><button class="go" data-act="exp-go"${v.err ? " disabled" : ""}>${EX.on ? T("Export next") : parts > 1 ? T("Export {1} files", parts) : T("Export")}</button><button data-act="exp-add"${v.err ? " disabled" : ""}>${T("Add to queue")}</button>${expChanged() ? `<button data-act="exp-keep">${T("Keep settings")}</button>` : ""}</div></footer></aside>
    <section class="exp-que" data-exp-free><header><h3>${T("Queue")}</h3><small>${EX.jobs.length ? [waits && T("{1} waiting", waits), EX.on && T("1 being made"), EX.jobs.filter((j) => j.state === "done").length && T("{1} ready", EX.jobs.filter((j) => j.state === "done").length)].filter(Boolean).join(", ") : T("Empty. You can go on editing while files are made")}</small><span class="grow"></span>${EX.on ? btn(EX.hold ? T("Go on") : T("Pause all"), "export.pause") + btn("Stop all", "export.stop") : waits ? btn("Start", "export.start", {}, 'class="go"') : ""}${EX.jobs.filter((j) => j.state === "done").length > 1 ? `<button data-act="exp-all">${T("Save all in one zip")}</button>` : ""}${!EX.on && EX.jobs.some((j) => j.state !== "waiting") ? btn("Clear", "export.remove") : ""}</header>${EX.jobs.some(expAskAi) ? `<p>${T("Did AI make one of your clips? Say so in Clips, under its three dots, and the post will say it too")}</p>` : ""}${EX.jobs.length ? `<ul data-scroll="queue">${EX.jobs.map(expRow).join("")}</ul>` : ""}</section></div>`;
  },
  paint() {
    EX.barDirty = true;
    expLines();
    expFrameSize();
  },
});
/** The changing numbers of the queue, without drawing the page again. */
function expLines() {
  for (const li of $$("#page [data-job]")) {
    const j = EX.jobs.find((x) => x.id === li.dataset.job);
    if (!j) continue;
    const t = expLive(j),
      s = li.querySelector("[data-live]");
    if (s.textContent !== t) s.textContent = t;
    li.querySelector(".exp-line i").style.transform =
      `scaleX(${j.state === "done" ? 1 : j.k || 0})`;
  }
  const p = $("#x-toggle");
  if (p) p.classList.toggle("on", S.playing);
}
/** Fits the picture in its place, and decides how finely it is worked out. */
function expFrameSize() {
  const box1 = $("#x-view"),
    f = $("#x-frame"),
    v = EX.view;
  if (!box1 || !v?.W) return;
  const k = Math.min(box1.clientWidth / v.W, box1.clientHeight / v.H),
    w = Math.max(2, Math.floor(v.W * k)),
    h = Math.max(2, Math.floor(v.H * k));
  if (f.dataset.was !== w + "x" + h) {
    f.dataset.was = w + "x" + h;
    f.style.width = w + "px";
    f.style.height = h + "px";
    S.dirty = true;
  }
  const r = Math.min(1.5, devicePixelRatio || 1),
    pw = Math.min(v.W, Math.round((w * r) / 2) * 2),
    ph = Math.round((pw * v.H) / v.W / 2) * 2;
  if (v.pw !== pw || v.ph !== ph) {
    v.pw = pw;
    v.ph = ph;
    v.seen = expFinish(
      v.o,
      v.plan || { start: 0, body: 1, end: 0, fps: 30, from: 0, speed: 1, total: 1 },
      pw,
      ph,
    );
    S.dirty = true;
  }
}
/** Draws the page's own picture: the shape, the mark, the fades and the cards as they will be saved. */
function expPreview() {
  const v = expView(),
    c = $("#x-pic");
  if (!c || !v.P) return;
  if (EX.slide && !EX.wait) {
    v.o = {
      ...v.o,
      sharp: EX.o.sharp,
      markOp: EX.o.markOp,
      markSize: EX.o.markSize,
      fadeIn: EX.o.fadeIn,
      fadeOut: EX.o.fadeOut,
    };
    v.pw = 0;
  }
  expFrameSize();
  if (!v.pw || !v.seen) return;
  if (expGlass?.gl.isContextLost()) expGlass = null;
  frameNo++;
  const late = expWith(v.P, () => Pic.draw(S.t, S.playing), { res: v.pw / v.P.w });
  if (late || v.late) setTimeout(() => (S.dirty = true), late ? 60 : 150);
  v.late = late;
  if (!S.playing)
    for (const p of players.values())
      if (!p.still && !p.primed && !p.priming && p.used === frameNo) {
        p.priming = true;
        expPrime(p).then(() => (S.dirty = true));
      }
  if (S.playing)
    for (const n of v.P.items)
      if (n.kind === "clip" && n.at > S.t && n.at < S.t + 1.2) {
        const p = player(n);
        if (
          p &&
          !p.still &&
          p.used !== frameNo &&
          p.el.paused &&
          !p.el.seeking &&
          Math.abs(p.el.currentTime - fileTime(n, 0)) > 0.05
        )
          p.el.currentTime = fileTime(n, 0);
      }
  for (const p of players.values())
    if (!p.still && p.used !== frameNo && !p.el.paused) p.el.pause();
  const inside = v.plan && S.t >= v.plan.from - 1e-4 && S.t <= v.plan.to + 1e-4,
    d = inside ? v.seen(v.plan.start + (S.t - v.plan.from) / v.plan.speed).d : {},
    desk = (expGlass ??= expBench());
  desk.frame(Pic.canvas, v.pw, v.ph, d);
  if (c.width !== v.pw || c.height !== v.ph) {
    c.width = v.pw;
    c.height = v.ph;
  }
  c.getContext("2d").drawImage(desk.screen(v.pw, v.ph), 0, 0);
  c.style.opacity = inside || !v.plan ? 1 : 0.45;
}
/** The strip under the picture: shots, sound, the chosen part and the places the checks found. */
const expBarIn = (v) => {
  const p = v.plan,
    a = S.in ?? 0,
    b = S.out ?? v.whole;
  return EX.o.what === "part" || S.in != null || S.out != null
    ? [a, Math.min(b, v.whole)]
    : [p?.from ?? 0, v.whole];
};
function expBarDraw() {
  const c = $("#x-bar"),
    v = EX.view;
  if (!c || !v) return;
  const r = Math.min(2, devicePixelRatio || 1),
    W = c.clientWidth,
    H = c.clientHeight;
  if (!W) return;
  if (c.width !== Math.round(W * r) || c.height !== Math.round(H * r)) {
    c.width = Math.round(W * r);
    c.height = Math.round(H * r);
  }
  const g = c.getContext("2d"),
    L = Math.max(0.1, v.whole),
    pad = 8,
    X1 = (t) => pad + (t / L) * (W - pad * 2),
    top = 8,
    th = H - 26;
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, W, H);
  g.fillStyle = "#0c1610";
  g.fillRect(pad, top, W - pad * 2, H - top);
  for (const a of on(mainTrack().id)) {
    const m = src(a.src),
      x = X1(a.at),
      w = X1(a.at + a.dur) - x;
    g.save();
    g.beginPath();
    g.rect(x, top, Math.max(1, w - 1), th);
    g.clip();
    if (m?.strip) {
      const s = m.strip,
        tw = Math.max(10, (s.tw / s.img.height) * th);
      for (let k = 0; k * tw < w; k++) {
        const f = clamp(
          Math.floor(fileTime(a, Math.min(a.dur, ((k + 0.5) * tw * a.dur) / w)) / s.step),
          0,
          s.n - 1,
        );
        g.drawImage(s.img, f * s.tw, 0, s.tw, s.img.height, x + k * tw, top, tw + 0.5, th);
      }
    } else {
      g.fillStyle = "#2c4a3a";
      g.fillRect(x, top, w, th);
    }
    g.restore();
  }
  g.fillStyle = "#7fc6d6";
  for (let x = pad; x < W - pad; x += 3) {
    const t = ((x - pad) / (W - pad * 2)) * L;
    let s = 0;
    for (const a of S.items) {
      if (t < a.at || t > a.at + a.dur || !a.src || track(a.tr)?.mute || a.off) continue;
      const m = src(a.src);
      if (m?.wave)
        s = Math.max(
          s,
          waveAt(
            m,
            a.kind === "sound" ? a.in + (t - a.at) * (a.speed ?? 1) : fileTime(a, t - a.at),
          ) * val(a, "vol", t - a.at),
        );
    }
    const h = Math.max(1, Math.min(1, s) * 14);
    g.fillRect(x, H - h, 2, h);
  }
  const [a, b] = expBarIn(v),
    end = v.plan && EX.o.what !== "markers" ? v.plan.to : b;
  g.fillStyle = "rgba(8,16,11,.72)";
  g.fillRect(pad, top, X1(a) - pad, H - top);
  g.fillRect(X1(Math.min(b, end)), top, W - pad - X1(Math.min(b, end)), H - top);
  if (EX.o.what === "markers")
    for (const m of S.markers) {
      g.fillStyle = m.colour;
      g.fillRect(X1(m.at) - 1, top, 2, H - top);
    }
  g.fillStyle = "#39d98a";
  for (const [t, d] of [
    [a, 1],
    [b, -1],
  ]) {
    const x = X1(t);
    g.fillRect(x - 1, top - 3, 2, H - top + 3);
    g.beginPath();
    g.moveTo(x, top - 3);
    g.lineTo(x + 8 * d, top - 3);
    g.lineTo(x + 8 * d, top + 7);
    g.lineTo(x, top + 12);
    g.fill();
  }
  g.fillRect(X1(a), top - 3, X1(b) - X1(a), 2);
  for (const k of expChecks(v))
    if (k.level === "look" || k.level === "bad")
      for (const s of k.at.slice(0, 30)) {
        g.fillStyle = k.level === "bad" ? "#ff6a4d" : "#f2b84b";
        g.fillRect(X1(s.t) - 1.5, 0, 3, 4);
      }
  const x = X1(S.t);
  g.fillStyle = "#ff6a4d";
  g.fillRect(x - 1, 2, 2, H);
  g.beginPath();
  g.moveTo(x - 5, 0);
  g.lineTo(x + 5, 0);
  g.lineTo(x, 7);
  g.fill();
}
{
  let d = null;
  const at = (e, c) => {
    const r = c.getBoundingClientRect();
    return clamp((e.clientX - r.left - 8) / (r.width - 16), 0, 1) * (EX.view?.whole || 1);
  };
  document.addEventListener("pointerdown", (e) => {
    const c = e.target.closest?.("#x-bar");
    if (!c || !EX.view?.whole) return;
    const t = at(e, c),
      px = (c.clientWidth - 16) / EX.view.whole,
      [a, b] = expBarIn(EX.view),
      near = (q) => Math.abs(q - t) * px,
      r = e.pointerType === "touch" ? 18 : 9;
    c.setPointerCapture(e.pointerId);
    toggle(false);
    d = near(a) < r && near(a) <= near(b) ? "in" : near(b) < r ? "out" : "seek";
    if (d === "seek") seek(t);
    else hold(T("Chosen part"));
  });
  document.addEventListener("pointermove", (e) => {
    const c = $("#x-bar");
    if (!d || !c) {
      if (e.target.id === "x-bar" && EX.view?.whole) {
        const t = at(e, c),
          px = (c.clientWidth - 16) / EX.view.whole,
          [a, b] = expBarIn(EX.view);
        c.style.cursor =
          Math.min(Math.abs(a - t), Math.abs(b - t)) * px < 9 ? "ew-resize" : "default";
      }
      return;
    }
    let t = at(e, c);
    if (d === "seek") return seek(t);
    const px = (c.clientWidth - 16) / EX.view.whole,
      cut = edges().find((q) => Math.abs(q - t) * px < 6);
    t = Math.round((cut ?? t) * S.fps) / S.fps;
    if (d === "in") S.in = clamp(t, 0, (S.out ?? EX.view.whole) - 0.1);
    else {
      S.out = clamp(t, (S.in ?? 0) + 0.1, EX.view.whole);
      S.in ??= 0;
    }
    if (EX.o.what === "all") EX.o.what = "part";
    S.t = d === "in" ? S.in : Math.max(0, S.out - 1 / S.fps);
    changed();
  });
  for (const n of ["pointerup", "pointercancel"])
    document.addEventListener(n, () => {
      if (d && d !== "seek") {
        if (S.in != null && S.in < 0.01 && (S.out ?? 1e9) > EX.view.whole - 0.02) {
          S.in = S.out = null;
          if (EX.o.what === "part") EX.o.what = "all";
        }
        keep();
      }
      d = null;
    });
}
for (const n of ["mark.in", "mark.out", "mark.clear"]) {
  const was = CMD[n].f;
  CMD[n].f = (a) => {
    const r = was(a);
    if (S.work === "export") EX.o.what = S.in == null && S.out == null ? "all" : "part";
    return r;
  };
}
/* On this page the big player rests and the page draws its own picture; anywhere else nothing here runs. */
let expHere = false,
  expLined = 0,
  expShown = 0,
  expAt = -1;
ticks.push((now) => {
  const here1 = S.work === "export";
  if (here1 !== expHere) {
    expHere = here1;
    S.busy = here1;
    S.dirty = true;
    if (!here1) setTimeout(resize, 30);
  }
  if (!here1) return;
  S.busy = true;
  if (now - expLined > 200) {
    expLined = now;
    expLines();
    const o = $("#x-now"),
      t = tc(S.t) + " / " + tc(EX.view?.whole || 0);
    if (o && o.textContent !== t) o.textContent = t;
  }
  if (EX.job) {
    if (EX.job.show && EX.job.at && now - expShown > 160 && expDesk) {
      expShown = now;
      EX.job.show = false;
      const c = $("#x-pic"),
        v = EX.view;
      if (c && v?.pw && EX.job.plan && expSeen(EX.job.o)) {
        const k = Math.min(v.pw / EX.job.W, v.ph / EX.job.H),
          w = Math.max(2, Math.round(EX.job.W * k)),
          h = Math.max(2, Math.round(EX.job.H * k));
        try {
          c.width = v.pw;
          c.height = v.ph;
          c.style.opacity = 1;
          c.getContext("2d").drawImage(expDesk.screen(w, h), (v.pw - w) / 2, (v.ph - h) / 2);
        } catch {}
      }
    }
  } else if (S.dirty) {
    S.dirty = false;
    try {
      expPreview();
    } catch (e) {
      if (EX.view?.broke !== e.message) {
        EX.view && (EX.view.broke = e.message);
        console.error("export picture", e);
      }
    }
    EX.barDirty = true;
  }
  if (EX.barDirty || expAt !== S.t) {
    EX.barDirty = false;
    expAt = S.t;
    expBarDraw();
  }
});
window.addEventListener("resize", () => {
  if (S.work === "export") {
    expFrameSize();
    EX.barDirty = S.dirty = true;
  }
});
