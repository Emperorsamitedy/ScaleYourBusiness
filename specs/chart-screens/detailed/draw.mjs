// Draws the detailed versions of the eight charts (specs/chart-screens-v1.md, part 6).
//   node specs/chart-screens/detailed/draw.mjs
// Every mark is worked out below from made-up example data by the sum the app
// would use; nothing is placed by eye. Colours are app/sheet.css tokens.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const OUT = path.dirname(fileURLToPath(import.meta.url));

const C = { desk: "#132119", paper: "#f2f7f4", inset: "#dfe9e3", rule: "#71897d", soft: "#b9cbc1", ink: "#0e1a13", ink2: "#3a4c42", dink: "#eaf2ed", ok: "#145530", band: "#cfe5d7", bad: "#8c1713" };
const n1 = (v) => (Math.round(v * 10) / 10).toString();
const eur = (v, d = 0) => (v < 0 ? "−" : "") + "€" + Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = (v, d = 0) => (v < 0 ? "−" : "+") + "€" + Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const quant = (a, q) => { const s = [...a].sort((x, y) => x - y), p = (s.length - 1) * q, l = Math.floor(p); return s[l] + (s[Math.ceil(p)] - s[l]) * (p - l); };
const sum = (a) => a.reduce((x, y) => x + y, 0);

/* marks */
const T = (x, y, s, o = {}) => `<text x="${n1(x)}" y="${n1(y)}" fill="${o.c ?? C.ink2}" font-size="${o.s ?? 12}"${o.b ? ' font-weight="650"' : ""}${o.u ? ' text-decoration="underline"' : ""}${o.i ? ' font-style="italic"' : ""} text-anchor="${o.a ?? "start"}"${o.halo ? ` stroke="${C.paper}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"` : ""}${o.r ? ` transform="rotate(${o.r} ${n1(x)} ${n1(y)})"` : ""}>${s}</text>`;
const L = (x1, y1, x2, y2, c = C.soft, w = 1, d = "", op = 1) => `<line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}" stroke="${c}" stroke-width="${w}"${d ? ` stroke-dasharray="${d}"` : ""}${op < 1 ? ` opacity="${op}"` : ""}/>`;
const R = (x, y, w, h, f, x2 = "") => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(0, w))}" height="${n1(Math.max(0, h))}" fill="${f}"${x2}/>`;
const pt = (a) => a.map(([x, y], i) => `${i ? "L" : "M"}${n1(x)} ${n1(y)}`).join("");
const LN = (a, c, w = 2, d = "", op = 1) => `<path d="${pt(a)}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"${d ? ` stroke-dasharray="${d}"` : ""}${op < 1 ? ` opacity="${op}"` : ""}/>`;
const AR = (a, b, f, op = 1) => `<path d="${pt(a)}${pt([...b].reverse()).replace("M", "L")}Z" fill="${f}"${op < 1 ? ` opacity="${op}"` : ""}/>`;
const PG = (a, f, x = "") => `<path d="${pt(a)}Z" fill="${f}"${x}/>`;
const BADX = ` stroke="${C.bad}" stroke-width="1.2"`;
const DOT = (x, y, k = "ink", r = 5) => k === "bad" ? `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r}" fill="${C.paper}" stroke="${C.bad}" stroke-width="2.5"/>` : `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r}" fill="${k === "good" ? C.ok : k === "open" ? C.paper : C.ink}" stroke="${k === "open" ? C.ink : C.paper}" stroke-width="${k === "open" ? 1.5 : 2}"/>`;
const ARR = (x1, y1, x2, y2, c, w = 2.5) => { const a = Math.atan2(y2 - y1, x2 - x1), h = 8, q = 0.45; return L(x1, y1, x2 - 5 * Math.cos(a), y2 - 5 * Math.sin(a), c, w) + PG([[x2, y2], [x2 - h * Math.cos(a - q), y2 - h * Math.sin(a - q)], [x2 - h * Math.cos(a + q), y2 - h * Math.sin(a + q)]], c); };
const DIA = (xl, xr, y, h, f) => PG([[xl, y], [(xl + xr) / 2, y - h], [xr, y], [(xl + xr) / 2, y + h]], f);

/* a plot area: scales, hairline grid, ticks */
function area(x0, y0, w, h, [xa, xb], [ya, yb]) {
  const X = (v) => x0 + (w * (v - xa)) / (xb - xa), Y = (v) => y0 + h - (h * (v - ya)) / (yb - ya);
  const id = "c" + Math.round(x0 * 7 + y0 * 13 + w * 3 + h) + "_" + ++area.n;
  return { X, Y, x0, y0, w, h, x1: x0 + w, y1: y0 + h,
    clip: (s) => `<clipPath id="${id}"><rect x="${n1(x0)}" y="${n1(y0)}" width="${n1(w)}" height="${n1(h)}"/></clipPath><g clip-path="url(#${id})">${s}</g>`,
    gridY: (vs, f) => vs.map((v) => L(x0, Y(v), x0 + w, Y(v), C.soft, 1, "", 0.7) + (f ? T(x0 - 8, Y(v) + 4, f(v), { a: "end" }) : "")).join(""),
    tickX: (vs, f) => vs.map((v) => L(X(v), y0 + h, X(v), y0 + h + 4, C.rule) + (f ? T(X(v), y0 + h + 17, f(v), { a: "middle" }) : "")).join(""),
    axes: () => L(x0, y0, x0, y0 + h, C.rule) + L(x0, y0 + h, x0 + w, y0 + h, C.rule) };
}
area.n = 0;
const head = (x, y, s) => T(x, y, s, { c: C.ink, b: 1, s: 13 });

/* the sheet, on a computer (860) and a phone (343) */
function sheet(m, c) {
  const W = m ? 343 : 860, p = m ? 14 : 20, iw = W - 2 * p, ts = m ? 17 : 22, lh = m ? 22 : 28;
  let y = 28, s = T(p, y, c.name, { s: 13 }) + T(W - p, y, "example", { a: "end" });
  y += m ? 28 : 34;
  for (const line of m ? c.titleM : c.title) { s += T(p, y, line, { c: C.ink, b: 1, s: ts }); y += lh; }
  y += m ? 0 : 4;
  const plot = c.plot(m, iw);
  s += `<g transform="translate(${p} ${n1(y)})">${plot.s}</g>`;
  y += plot.h + 16;
  s += L(0, y, W, y);
  y += 25;
  s += T(p, y, c.next, { c: C.ink, b: 1, s: 14, u: 1 });
  s += m ? T(p, y + 26, "How to read this", { s: 14, c: C.ink, u: 1 }) : T(W - p, y, "Close the guide", { s: 14, c: C.ink, a: "end", u: 1 });
  y += m ? 48 : 20;
  if (!m) {
    y += 8; s += R(0, y, W, 24 + c.guide.length * 30 + 4, C.inset);
    c.guide.forEach(([g, words], i) => { const gy = y + 30 + i * 30; s += `<g transform="translate(${p} ${gy - 5})">${g}</g>` + T(p + 58, gy, words, { c: C.ink, s: 14 }); });
    y += 24 + c.guide.length * 30 + 4 + 22;
  }
  const words = c.source.split(" "), lines = [""];
  for (const w of words) (lines[lines.length - 1] + w).length > (m ? 52 : 130) ? lines.push(w + " ") : (lines[lines.length - 1] += w + " ");
  for (const l of lines) { s += T(p, y, l.trim()); y += 16; }
  return { W, h: y, s: `<rect width="${W}" height="${n1(y)}" rx="6" fill="${C.paper}"/>${s}` };
}
function save(file, c) {
  const a = sheet(false, c), b = sheet(true, c), W = 24 + a.W + 24 + b.W + 24, H = 40 + Math.max(a.h, b.h) + 24;
  const label = `Example: ${c.title.join(" ")}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Math.ceil(H)}" viewBox="0 0 ${W} ${Math.ceil(H)}" role="img" aria-label="${label}" font-family="Archivo, Arial, sans-serif" style="font-variant-numeric:tabular-nums"><title>${label}</title><defs><pattern id="h" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${C.paper}"/><rect width="2.2" height="6" fill="${C.bad}"/></pattern></defs><rect width="${W}" height="${Math.ceil(H)}" fill="${C.desk}"/>${T(24, 26, "Example figures, made up. On a computer, with the guide open.", { c: C.dink })}${T(24 + a.W + 24, 26, "On a phone, guide closed.", { c: C.dink })}<g transform="translate(24 40)">${a.s}</g><g transform="translate(${24 + a.W + 24} 40)">${b.s}</g></svg>`;
  fs.writeFileSync(path.join(OUT, file), svg);
}
/* the small marks used in the guide: 44 wide, centred on y 0 */
const g = {
  line: LN([[0, 4], [14, -3], [28, 3], [44, -4]], C.ink, 2.5), thin: [-5, 0, 5].map((d) => LN([[0, d], [44, d - 3]], C.ok, 1, "", 0.45)).join(""),
  band: R(0, -8, 44, 16, C.ok, ' opacity="0.22"'), dash: L(0, 0, 44, 0, C.ink, 1.5, "6 4"), bad: R(1, -7, 42, 14, "url(#h)", BADX), good: R(0, -7, 44, 14, C.ok),
  curve: LN([[2, -9], [10, 0], [24, 5], [42, 8]], C.ink2, 1.2), dot: DOT(22, 0), ring: DOT(22, 0, "bad"), open: DOT(22, 0, "open"), bar: R(8, -8, 6, 16, C.ink2) + R(19, -3, 6, 11, C.ink2) + R(30, -6, 6, 14, C.ink2),
  arrow: ARR(2, 0, 42, 0, C.ok), dia: DIA(2, 42, 0, 7, C.ink), pale: R(0, -7, 44, 14, C.soft), step: LN([[0, 7], [14, 7], [14, 0], [30, 0], [30, -7], [44, -7]], C.ink, 2.5), stem: [8, 22, 36].map((x, i) => L(x, 8, x, [-2, -7, 1][i], C.ink, 2.5)).join(""), ray: LN([[0, 8], [44, -8]], C.ink, 1.5, "6 4"),
};

/* 1. profit per sale: curves of equal monthly profit over price and sales */
{
  const price = 40, sold = 60, bills = 860, unit = 14 + 5.2 + 1, fee = 0.029, kept = (p) => p * (1 - fee) - unit;
  const now = sold * kept(price) - bills, P2 = 44, q2 = (now + bills) / kept(P2), lose = Math.floor(sold - q2);
  save("01-profit-per-sale.svg", {
    name: "Profit per sale", next: "Try another price", source: "From your prices, costs and sales. How buyers react is not known.",
    title: [`You keep ${eur(kept(price), 2)} of ${eur(price, 2)}. At ${eur(P2, 2)}, ${lose} fewer sales`, "a month would earn you the same"],
    titleM: [`You keep ${eur(kept(price), 2)} of ${eur(price, 2)}. At`, `${eur(P2, 2)}, ${lose} fewer sales a month`, "would earn you the same"],
    guide: [[g.good, "The green part of the bar is what stays with you after every cost of one sale."], [g.curve, "Each curve joins every price and number of sales that earn the same. Higher curves earn more."], [g.dash, "Dashed: your monthly bills are just paid. In the striped corner below it you lose money."], [g.arrow, "The arrow slides along today’s curve: a higher price, fewer sales, the same profit."]],
    plot(m, iw) {
      let s = ""; const top = m ? 20 : 26;
      const parts = [["making it", 14], ["post and box", 5.2], ["gift wrap", 1], ["card fee", price * fee]];
      const H = m ? 250 : 340;
      if (!m) {
        const a = area(44, top, 60, H, [0, 1], [0, 44]);
        s += head(0, 10, "a. Where one sale goes") + a.gridY([0, 10, 20, 30, 40], (v) => eur(v));
        let at = price;
        parts.forEach(([nm, v]) => { s += R(a.x0 + 14, a.Y(at) + 1, 40, a.Y(at - v) - a.Y(at) - 2, C.soft) + T(a.x0 + 62, a.Y(at - v / 2) + 4 + (nm === "card fee" ? 5 : nm === "gift wrap" ? -4 : 0), `${nm} ${eur(v, 2)}`, {}); at -= v; });
        s += R(a.x0 + 14, a.Y(at) + 1, 40, a.y1 - a.Y(at) - 1, C.ok) + T(a.x0 + 62, a.Y(at / 2) - 2, "you keep", { c: C.ink, b: 1, s: 13 }) + T(a.x0 + 62, a.Y(at / 2) + 15, eur(at, 2), { c: C.ink, b: 1, s: 15 }) + L(a.x0, a.y1, a.x1 + 6, a.y1, C.rule);
      }
      const x0 = m ? 34 : 290, a = area(x0, top, iw - x0 - (m ? 4 : 86), H - (m ? 0 : 0), [20, 110], [28, 56]);
      const curve = (pi) => { const o = []; for (let q = 20; q <= 110; q += 1) o.push([a.X(q), a.Y((unit + (pi + bills) / q) / (1 - fee))]); return o; };
      s += head(m ? 0 : x0 - 34, 10, m ? "Price against sales a month" : "b. What a price and a number of sales earn, a month");
      s += a.gridY(m ? [30, 40, 50] : [30, 35, 40, 45, 50, 55], (v) => eur(v));
      const zero = curve(0);
      const hi = [curve(now), curve(3000)];
      let q = AR(hi[1], hi[0], C.ok, 0.07) + AR(zero, zero.map(([x]) => [x, a.y1 + 5]), "url(#h)", 0.28);
      const levels = [-400, 500, 750, 1000, 1250, 1500, 1750, 2000];
      levels.forEach((pi) => (q += LN(curve(pi), pi < 0 ? C.bad : C.ok, 1, "", 0.6)));
      q += LN(zero, C.ink, 1.8, "6 4") + LN(hi[0], C.ink, 2.5);
      s += a.clip(q) + a.axes() + a.tickX(m ? [20, 60, 100] : [20, 40, 60, 80, 100], (v) => v) + T(a.x1, a.y1 + 33, "sales a month", { a: "end", i: 1 });
      const at = (pi) => a.Y((unit + (pi + bills) / 110) / (1 - fee));
      if (!m) [[0, "bills just paid"], [now, `${eur(now)}, today`], [500, eur(500)], [1000, eur(1000)], [1500, eur(1500)], [2000, eur(2000)]].forEach(([pi, w]) => (s += T(a.x1 + 6, at(pi) + 4 + (pi === 0 ? 5 : pi === 500 ? -3 : 0), w, { c: pi === now ? C.ink : C.ink2, b: pi === now })));
      else s += T(a.x1 - 4, at(2000) - 6, "earns more", { a: "end", c: C.ok, b: 1, halo: 1 }) + T(a.X(24), a.Y(30.2), "loses money", { c: C.bad, b: 1, halo: 1 });
      if (!m) s += T(a.X(98), a.Y(51), "earns more", { a: "middle", c: C.ok, b: 1, s: 13, halo: 1 }) + T(a.X(38), a.Y(31.5), "loses money", { a: "middle", c: C.bad, b: 1, s: 13, halo: 1 });
      const [tx, ty] = [a.X(sold), a.Y(price)], [ux, uy] = [a.X(q2), a.Y(P2)];
      s += L(tx, ty, tx, a.y1, C.ink2, 1, "2 3") + L(a.x0, ty, tx, ty, C.ink2, 1, "2 3") + L(ux, uy, ux, a.y1, C.ink2, 1, "2 3") + L(a.x0, uy, ux, uy, C.ink2, 1, "2 3");
      s += ARR(tx, ty, ux + 4, uy + 4, C.ok, 3) + DOT(tx, ty) + DOT(ux, uy, "open");
      s += T(tx + 9, ty - 7, `today: ${sold} at ${eur(price)}`, { c: C.ink, b: 1, s: 13, halo: 1 }) + T(ux + 8, uy - 9, `${sold - lose} at ${eur(P2)}`, { c: C.ink, b: 1, s: 13, halo: 1 });
      return { s, h: a.y1 + 36 };
    },
  });
}

/* 2. cash ahead: 500 runs built from the owner's own past weeks */
{
  const start = 6400, line = 3000, past = [1380, 900, 1700, 1290, 2200, 1100, 1580, 780, 1460, 1950, 1020, 1800, 1200];
  const bills = { 1: [["VAT", 2350]], 2: [["wages", 1900], ["stock", 900]], 3: [["rent", 1250], ["loan", 900]], 6: [["wages", 1900]], 7: [["rent", 1250], ["loan", 900]], 10: [["wages", 1900]], 11: [["rent", 1250], ["loan", 900]] };
  const due = (w) => sum((bills[w] ?? []).map((b) => b[1]));
  const walk = (inn) => { const o = [start]; for (let w = 1; w <= 13; w++) o.push(o[w - 1] + inn(w) - due(w)); return o; };
  const low = walk(() => quant(past, 0.25)), high = walk(() => quant(past, 0.75));
  const r = rng(18), runs = Array.from({ length: 500 }, () => walk(() => past[Math.floor(r() * 13)]));
  const qs = (q) => Array.from({ length: 14 }, (_, w) => quant(runs.map((x) => x[w]), q));
  const iw3 = low.indexOf(Math.min(...low)), short = line - low[iw3], under = runs.filter((x) => x[iw3] < line).length;
  const dates = ["today", "11 Jan", "18 Jan", "25 Jan", "1 Feb", "8 Feb", "15 Feb", "22 Feb", "1 Mar", "8 Mar", "15 Mar", "22 Mar", "29 Mar"];
  console.log("cash", { low, high, under, med: qs(0.5)[13] });
  save("02-cash-ahead.svg", {
    name: "Cash ahead", next: "Try moving a payment", source: "An estimate from your bank, your bills and your last 13 weeks of sales.",
    title: [`If sales are slow, you’re ${eur(short)} short in the week of 18 January`], titleM: [`If sales are slow, you’re ${eur(short)} short`, "in the week of 18 January"],
    guide: [[g.line, "The thick line is every week being a slow one. Plan for this one."], [g.thin, "Each thin line is one way it could go: your own past weeks, drawn again in a mixed order, 500 times."], [g.band, "Darker green: half of the 500 end up in there. Paler green: 8 in 10."], [g.bad, "Striped: cash is under the amount you want to keep. The bars below are the bills that take it there."]],
    plot(m, iw) {
      const N = m ? 8 : 13, H = m ? 200 : 290, top = m ? 20 : 26, x0 = m ? 50 : 52, w = m ? iw - x0 - 4 : 560;
      const a = area(x0, top, w, H, [0, N], [0, m ? 10000 : 14000]), P = (arr) => arr.slice(0, N + 1).map((v, i) => [a.X(i), a.Y(v)]);
      let s = head(0, 10, m ? "Money in the bank, 8 weeks" : "a. Money in the bank, week by week") + a.gridY(m ? [0, 5000, 10000] : [0, 2000, 4000, 6000, 8000, 10000, 12000, 14000], (v) => eur(v));
      let q = runs.slice(0, m ? 45 : 110).map((x) => LN(P(x), C.ok, 0.7, "", 0.2)).join("");
      q += AR(P(qs(0.9)), P(qs(0.1)), C.ok, 0.13) + AR(P(qs(0.75)), P(qs(0.25)), C.ok, 0.2) + LN(P(qs(0.5)), C.ok, 2);
      // under the line: clip the space between the line and the slow path
      const dips = []; let cur = null;
      for (let i = 0; i < N; i++) { const [p, z] = [low[i], low[i + 1]]; const cross = (line - p) / (z - p); if (p >= line && z < line) cur = [[i + cross, line], [i + 1, z]]; else if (p < line && z < line) cur.push([i + 1, z]); else if (p < line && z >= line) { cur.push([i + cross, line]); dips.push(cur); cur = null; } }
      q += dips.map((d) => PG(d.map(([i, v]) => [a.X(i), a.Y(v)]), "url(#h)", BADX)).join("");
      q += LN(P(high), C.ok, 1.2, "2 3") + LN(P(low), C.ink, 2.8);
      s += a.clip(q) + L(a.x0, a.Y(line), a.x1, a.Y(line), C.ink, 1.5, "6 4") + a.axes();
      s += DOT(a.X(iw3), a.Y(low[iw3]), "bad", 6) + T(a.X(iw3) + 4, a.Y(low[iw3]) + 23, m ? `${eur(short)} short` : `${eur(low[iw3])}, ${eur(short)} short`, { c: C.bad, b: 1, s: 14, halo: 1 });
      if (!m) s += T(a.X(iw3) + 4, a.Y(low[iw3]) + 40, `under in ${under} of the 500`, { halo: 1 });
      const py = m ? 60 : 70, b = area(x0, a.y1 + (m ? 44 : 48), w, py, [0, N], [0, 3000]);
      const ds = m ? [0, 3, 6, 8] : [0, 3, 6, 9, 12, 13].filter((x) => x !== 12);
      if (m) s += T(a.x1, a.Y(line) + 36, "your line", { a: "end", c: C.ink, halo: 1 }) + T(a.X(4.6), a.Y(9100), "the 500", { a: "middle", c: C.ok, b: 1, halo: 1 }) + T(a.X(5.1), a.Y(4600) + 22, "slow", { a: "middle", c: C.ink, b: 1, halo: 1 });
      else {
        // where the 500 end: counted in steps of €500
        const x = a.x1 + 12, bw = 110, bins = {}; runs.forEach((z) => { const k = Math.floor(z[13] / 500); bins[k] = (bins[k] ?? 0) + 1; });
        const mx = Math.max(...Object.values(bins));
        s += head(x, 10, "b. Where the 500 end") + Object.entries(bins).map(([k, n]) => { const yy = a.Y((+k + 1) * 500); return R(x, yy + 0.75, (bw * n) / mx, a.Y(+k * 500) - yy - 1.5, C.ok, ' opacity="0.55"'); }).join("") + L(x, a.y0, x, a.y1, C.rule);
        s += L(x, a.Y(line), x + bw + 6, a.Y(line), C.ink, 1.5, "6 4");
        const lx = x + bw + 12;
        s += T(lx, a.Y(high[13]) + 4, `${eur(high[13])} good`, {}) + T(lx, a.Y(qs(0.5)[13]) + 4, `${eur(Math.round(qs(0.5)[13] / 100) * 100)} middle`, { c: C.ink, b: 1 }) + T(lx, a.Y(low[13]) + 4, `${eur(low[13])} slow`, { c: C.ink, b: 1 }) + T(lx, a.Y(line) + 4, "your line", { c: C.ink });
        [[high[13], 1], [qs(0.5)[13], 1], [low[13], 1]].forEach(([v]) => (s += L(x + bw + 2, a.Y(v), lx - 3, a.Y(v), C.ink2, 1)));
      }
      s += head(0, b.y0 - 10, m ? "Bills due" : "c. Bills due each week") + b.gridY([0, 2000], (v) => eur(v));
      for (let i = 1; i <= N; i++) if (due(i)) { let at = 0; (bills[i] ?? []).forEach(([nm, v], k) => { s += R(b.X(i) - 8, b.Y(at + v) + (k ? 0 : 0), 16, b.Y(at) - b.Y(at + v) - (k < bills[i].length - 1 ? 1 : 0), i === iw3 ? C.ink : C.rule, ` stroke="${C.paper}" stroke-width="1"`); at += v; }); if (i === iw3 && !m) s += T(b.X(i) + 13, b.Y(due(i)) + 10, bills[i].map((x) => x[0]).join(" and "), { c: C.ink, b: 1 }); }
      s += L(b.x0, b.y1, b.x1, b.y1, C.rule) + L(a.X(iw3), a.Y(low[iw3]) + (m ? 28 : 46), a.X(iw3), b.Y(due(iw3)) - 2, C.ink2, 1, "2 3");
      const lab = m ? { 0: "today", 3: "18 Jan", 6: "8 Feb", 8: "22 Feb" } : { 0: "today", 3: "18 Jan", 6: "8 Feb", 9: "1 Mar", 13: "29 Mar" };
      s += Object.entries(lab).map(([i, t]) => T(b.X(+i), b.y1 + 17, t, { a: +i === 0 ? "start" : +i === N ? "end" : "middle" })).join("");
      return { s, h: b.y1 + 20 };
    },
  });
}

/* 3. ads against break-even: what the sales left, against what the ad cost */
{
  const margin = 0.466, ads = [["Gift video", 300, 1020, 31, 0.1], ["Photo", 240, 540, 7, -0.1], ["Winter sale", 180, 230, 12, -0.5]].map(([name, spend, back, seed, bend]) => {
    const r = rng(seed), ws = Array.from({ length: 14 }, () => 0.8 + 0.4 * r()), wb = Array.from({ length: 14 }, (_, i) => (r() < 0.22 ? 0.1 : 0.6 + r()) * (1 + bend * (i / 13 - 0.5) * 1.6));
    const cs = [0], cb = [0]; ws.forEach((v, i) => { cs.push(cs[i] + (v / sum(ws)) * spend); cb.push(cb[i] + (wb[i] / sum(wb)) * back * margin); });
    return { name, spend, back, cs, kept: cb, earned: Math.round(back * margin - spend) };
  });
  const total = Math.round(sum(ads.map((x) => x.back * margin - x.spend)));
  const word = (x) => (x.back * margin < x.spend ? "pause it" : x.back * margin >= 1.25 * x.spend ? "could take more" : "leave it");
  console.log("ads", total, ads.map((x) => [x.name, x.earned, word(x)]));
  save("03-ads-break-even.svg", {
    name: "Ads, the last 14 days", next: "Decide on pausing “Winter sale”", source: "Sales as Meta counts them, 4 to 17 January. Margin from your prices and costs.",
    title: [`Your ads earned ${eur(total)}, but “Winter sale” is losing money`], titleM: [`Your ads earned ${eur(total)}, but “Winter`, "sale” is losing money"],
    guide: [[g.ray, "The dashed line is break-even: the ad’s sales left you exactly what the ad cost."], [g.line, "Each line is one ad over 14 days, growing to the right as money is spent."], [g.good, "Ends above the dashed line: it earned. The green upright is how much."], [g.bad, "Ends below it: it lost. The striped upright is how much."]],
    plot(m, iw) {
      const top = m ? 20 : 26, H = m ? 250 : 330, x0 = m ? 40 : 48, w = m ? iw - x0 - 4 : 470, a = area(x0, top, w, H, [0, 340], [0, 520]);
      let s = head(0, 10, m ? "Left from its sales, against its cost" : "a. What the ad’s sales left you, against what it cost") + a.gridY(m ? [0, 200, 400] : [0, 100, 200, 300, 400, 500], (v) => eur(v));
      const ray = (k) => [[a.X(0), a.Y(0)], [a.X(340), a.Y(340 * k)]];
      let q = PG([[a.X(0), a.Y(0)], [a.X(340), a.Y(425)], [a.X(340), a.Y(900)], [a.X(0), a.Y(900)]], C.ok, ' opacity="0.09"') + PG([[a.X(0), a.Y(0)], [a.X(340), a.Y(340)], [a.X(340), a.Y(0)]], C.bad, ' opacity="0.05"');
      [0.25, 0.5, 0.75, 1.5, 1.75, 2, 2.5, 3].forEach((k) => (q += LN(ray(k), C.rule, 0.8, "", 0.55)));
      q += LN(ray(1.25), C.ok, 1.2) + LN(ray(1), C.ink, 1.8, "6 4");
      s += a.clip(q) + a.axes() + a.tickX([0, 100, 200, 300], (v) => eur(v)) + T(a.x1, a.y1 + 33, "spent on the ad", { a: "end", i: 1 });
      const ang = (k) => (-Math.atan2((a.Y(0) - a.Y(100 * k)), a.X(100) - a.X(0)) * 180) / Math.PI;
      s += T(a.X(336), a.Y(336) + 17, "break-even", { a: "end", c: C.ink, b: 1, r: n1(ang(1)), halo: 1 });
      s += T(a.X(m ? 12 : 20), a.Y(m ? 470 : 455), "could take more", { c: C.ok, b: 1, s: 13, halo: 1 }) + (m ? "" : T(a.X(334), a.Y(28), "costs you money", { a: "end", c: C.bad, b: 1, s: 13, halo: 1 }));
      ads.forEach((x) => {
        const e = [a.X(x.spend), a.Y(x.back * margin)], b = a.Y(x.spend), good = x.earned >= 0;
        s += LN(x.cs.map((v, i) => [a.X(v), a.Y(x.kept[i])]), C.paper, 5) + LN(x.cs.map((v, i) => [a.X(v), a.Y(x.kept[i])]), C.ink, 2.2);
        x.cs.slice(1, -1).forEach((v, i) => (s += `<circle cx="${n1(a.X(v))}" cy="${n1(a.Y(x.kept[i + 1]))}" r="1.9" fill="${C.ink}"/>`));
        s += good ? R(e[0] - 4, e[1], 8, b - e[1], C.ok) : R(e[0] - 4, b, 8, e[1] - b, "url(#h)", BADX);
        s += DOT(e[0], e[1], good ? "good" : "bad", 6);
      });
      const [v, p, c] = ads, lab = (x, dx, dy, an) => T(a.X(x.spend) + dx, a.Y(x.back * margin) + dy, x.name, { c: C.ink, b: 1, s: 13, a: an, halo: 1 }) + T(a.X(x.spend) + dx, a.Y(x.back * margin) + dy + 16, `${sgn(x.earned)} ${x.earned < 0 ? "lost" : "earned"}`, { c: x.earned < 0 ? C.bad : C.ok, b: 1, s: 13, a: an, halo: 1 });
      s += lab(v, -14, -2, "end") + lab(p, m ? 2 : 14, m ? 24 : 22, "start") + lab(c, -4, 26, "middle");
      if (!m) {
        
        const bx = 584, b = area(bx, top, iw - bx - 98, H, [0, 14], [-100, 200]);
        s += head(bx - 40, 10, "b. Earned so far, day by day") + b.gridY([-100, 0, 100, 200], (z) => sgn(z).replace("+€0", "€0"));
        ads.forEach((x) => { const pts = x.cs.map((z, i) => [b.X(i), b.Y(x.kept[i] - z)]); if (x.earned < 0) s += PG([[b.X(0), b.Y(0)], ...pts, [b.X(14), b.Y(0)]], "url(#h)", ' opacity="0.55"'); else s += AR(pts, pts.map(([z]) => [z, b.Y(0)]), C.ok, 0.14); s += LN(pts, x.earned < 0 ? C.bad : C.ok, 2.2) + DOT(pts[14][0], pts[14][1], x.earned < 0 ? "bad" : "good", 4.5); s += T(b.x1 + 9, pts[14][1] + (x === p ? -4 : 0), sgn(x.earned), { c: C.ink, b: 1, s: 13 }) + T(b.x1 + 9, pts[14][1] + 14 + (x === p ? -4 : 0), word(x), {}); });
        s += L(b.x0, b.Y(0), b.x1, b.Y(0), C.ink, 1.5) + b.tickX([1, 7, 14], (z) => `day ${z}`);
      }
      return { s, h: a.y1 + 36 };
    },
  });
}

/* 4. the marketing plan's four weeks */
{
  const kept = 18.64, pieces = [2, 4, 6, 8, 10, 12, 15, 17, 20, 22, 25, 27], orders = [3, 6, 9], spend = [6, 7, 7, 6.5, 7, 7, 6.5, 7, 7], today = 10, read = 15, budget = 93, done = 9;
  console.log("plan spend", sum(spend));
  save("04-marketing-plan-weeks.svg", {
    name: "Your marketing plan", next: "Read today’s post before it goes out", source: "Orders as Meta counts them. The lines were set before the test began.",
    title: ["The ad has 3 of the 5 orders it needs, with 5 days to go"], titleM: ["The ad has 3 of the 5 orders it", "needs, with 5 days to go"],
    guide: [[DOT(12, 0) + DOT(32, 0, "open"), "Full dot: a post that is out. Ring: planned, and waiting for your yes."], [g.step, "The stairs go up one step for each order the ad brought."], [g.dash, "The two dashed lines were set before the test: stop under 3 orders, keep it from 5."], [g.line, "Below, what the ad cost against what its orders left you. Nothing is judged before 18 January."]],
    plot(m, iw) {
      const x0 = m ? 34 : 52, w = iw - x0 - 4, top = m ? 22 : 28, tw = (w * 14) / 28; let s = "";
      const a = area(x0, top, w, 34, [1, 29], [0, 1]), b = area(x0, a.y1 + 40, tw, m ? 130 : 170, [1, 15], [0, 7]), c = area(x0, b.y1 + 40, tw, m ? 70 : 90, [1, 15], [0, 100]);
      const xe = (d) => b.X(d); // the end of day d is d + 1
      s += [1, 8, 15, 22, 29].map((d) => L(a.X(d), a.y0, a.X(d), d > 15 ? a.y1 : c.y1, C.soft, 1, "", 0.7)).join("");
      s += R(b.X(today), a.y0 - 4, b.X(today + 1) - b.X(today), c.y1 - a.y0 + 4, C.ok, ' opacity="0.12"');
      s += head(0, 10, m ? "12 posts, 4 are out" : "a. The 12 posts, 4 are out") + L(a.x0, a.y0 + 17, a.x1, a.y0 + 17, C.rule);
      pieces.forEach((d) => (s += DOT(a.X(d + 0.5), a.y0 + 17, d < today ? "ink" : "open", m ? 4.5 : 6)));
      s += head(0, b.y0 - 12, m ? "Orders from the ad" : "b. Orders from the ad, counted up") + b.gridY([0, 2, 4, 6], (v) => v);
      s += R(b.x0, b.Y(7), b.X(read) - b.x0, b.Y(5) - b.Y(7), C.ok, ' opacity="0.12"') + R(b.x0, b.Y(3), b.X(read) - b.x0, b.Y(0) - b.Y(3), C.soft, ' opacity="0.4"');
      s += L(b.x0, b.Y(5), b.X(read), b.Y(5), C.ink, 1.5, "6 4") + L(b.x0, b.Y(3), b.X(read), b.Y(3), C.ink, 1.5, "6 4");
      let st = [[xe(1), b.Y(0)]], n = 0; orders.forEach((d) => { st.push([xe(d + 0.5), b.Y(n)]); n++; st.push([xe(d + 0.5), b.Y(n)]); }); st.push([xe(today), b.Y(n)]);
      s += LN(st, C.ink, 2.8) + DOT(xe(today), b.Y(n), "ink", 5.5);
      s += L(xe(today), b.Y(3), xe(read), b.Y(5), C.ink2, 1.2, "2 3") + b.axes();
      s += L(b.X(read), a.y0 - 4, b.X(read), c.y1, C.ink, 1.5);
      const lx = b.X(read) + 7;
      s += T(lx, b.Y(6) + 4, "keep it, from 5", { c: C.ok, b: 1, s: 13, halo: 1 }) + T(lx, b.Y(4) + 4, "change it, 3 or 4", { c: C.ink, b: 1, s: 13, halo: 1 }) + T(lx, b.Y(1.5) + 4, "stop it, under 3", { c: C.ink, b: 1, s: 13, halo: 1 });
      s += T(xe(today) + (m ? -8 : 10), b.Y(3) + (m ? -9 : 18), "3 so far", { c: C.ink, b: 1, s: 13, halo: 1, a: m ? "end" : "start" });
      s += head(0, c.y0 - 12, m ? "Cost, and what it left you" : "c. What it cost, and what its orders left you") + c.gridY([0, 50, 100], (v) => eur(v));
      const cs = [0]; spend.forEach((v, i) => cs.push(cs[i] + v));
      const cost = cs.map((v, i) => [c.X(i + 1), c.Y(v)]), k = [[c.X(1), c.Y(0)]]; n = 0; orders.forEach((d) => { k.push([c.X(d + 0.5), c.Y(n * kept)]); n++; k.push([c.X(d + 0.5), c.Y(n * kept)]); }); k.push([c.X(today), c.Y(n * kept)]);
      s += L(c.x0, c.Y(budget), c.X(read), c.Y(budget), C.ink2, 1.2, "6 4") + LN(cost, C.rule, 2.5) + LN(k, C.ink, 2.2) + L(c.x0, c.y1, c.x1, c.y1, C.rule) + L(c.x0, c.y0, c.x0, c.y1, C.rule);
      s += T(lx, c.Y(budget) + 4, `${eur(budget)}, the most it may cost`.slice(0, m ? 3 : 99) + (m ? " at most" : ""), { halo: 1 });
      if (!m) s += T(c.X(today + 1) + 4, c.Y(sum(spend)) - 1, `${eur(sum(spend))} cost`, { halo: 1 }) + T(c.X(today + 1) + 4, c.Y(3 * kept) + 14, `${eur(3 * kept)} left you`, { c: C.ink, b: 1, halo: 1 });
      else s += T(lx, c.Y(60), `${eur(sum(spend))} cost`, { halo: 1 }) + T(lx, c.Y(35), `${eur(3 * kept)} left you`, { c: C.ink, b: 1, halo: 1 });
      s += (m ? [[1, "4 Jan", "start"], [10.5, "today", "middle"], [15, "18 Jan", "start"], [29, "31 Jan", "end"]] : [[1, "4 Jan", "start"], [10.5, "today", "middle"], [15, "18 Jan, results read", "start"], [22, "25 Jan", "start"], [29, "31 Jan", "end"]]).map(([d, t, an]) => T(a.X(d), (d > 15 ? a.y1 : c.y1) + 17, t, { a: an, c: d === 10.5 ? C.ink : C.ink2, b: d === 10.5 })).join("");
      return { s, h: c.y1 + 20 };
    },
  });
}

/* 5. what changed since last week: curves of equal sales over visits and sales per visit */
{
  const wk = [[1180, 1.576], [1420, 1.338], [1250, 1.6], [1345, 1.41], [1510, 1.49], [1100, 1.6], [1390, 1.532], [1475, 1.60], [1210, 1.63], [1560, 1.38], [1330, 1.69], [1440, 1.4585]].map(([v, r]) => ({ v, r, s: v * r }));
  wk.push({ v: 1300, r: 1.6, s: 2080 });
  const lo = Math.round(quant(wk.map((x) => x.s), 0.25) / 10) * 10, hi = Math.round(quant(wk.map((x) => x.s), 0.75) / 10) * 10;
  const p = [[1300, 1.6], [1600, 1.6], [1600, 0.035 * 40], [1600, 2340 / 1600]], v = p.map(([x, y]) => Math.round(x * y));
  console.log("week", { lo, hi, v });
  save("05-what-changed-this-week.svg", {
    name: "What changed since last week", next: "See where visitors leave", source: "From Shopify and Google Analytics, your last 14 full weeks.",
    title: [`Sales are up ${eur(v[3] - v[0])}: 300 more people visited your shop`], titleM: [`Sales are up ${eur(v[3] - v[0])}: 300 more people`, "visited your shop"],
    guide: [[g.curve, "Each curve joins every mix of visits and spending that brings in the same sales. Higher is more."], [g.band, "The green belt is a usual week for you: the middle half of your last 13."], [g.arrow, "Follow the arrows from the week before to last week. Green added money, striped red took it away."], [DOT(22, 0, "open", 4), "Small rings are your earlier weeks."]],
    plot(m, iw) {
      const top = m ? 20 : 26, H = m ? 250 : 330, x0 = m ? 40 : 48, w = m ? iw - x0 - 4 : 500, a = area(x0, top, w, H, [1000, 1800], [1.2, 1.8]);
      const cv = (z) => { const o = []; for (let x = 1000; x <= 1800; x += 20) o.push([a.X(x), a.Y(z / x)]); return o; };
      let s = head(0, 10, m ? "Visits, and what each one brings in" : "a. Visits, and what each one brings in") + a.gridY([1.2, 1.4, 1.6, 1.8], (z) => eur(z, 2));
      let q = AR(cv(hi), cv(lo), C.ok, 0.16); for (let z = 1300; z <= 3100; z += 100) q += LN(cv(z), C.rule, z % 500 ? 0.7 : 1.3, "", z % 500 ? 0.6 : 1);
      q += LN(cv(v[3]), C.ink, 1.4) + LN(cv(v[0]), C.ink, 1.4, "2 3");
      s += a.clip(q) + a.axes() + a.tickX(m ? [1000, 1400, 1800] : [1000, 1200, 1400, 1600, 1800], (z) => z.toLocaleString("en-GB")).replace(/text-anchor="middle">1,800/, 'text-anchor="end">1,800') + T(a.x1, a.y1 + 33, "visits in the week", { a: "end", i: 1 });
      wk.slice(0, 12).forEach((x) => (s += DOT(a.X(x.v), a.Y(x.r), "open", 3.2)));
      const Q = p.map(([x, y]) => [a.X(x), a.Y(y)]);
      s += ARR(...Q[0], ...Q[1], C.ok, 3.5);
      const off = 0, rx = Q[1][0] - 13; // the red leg stands just left of the true upright, so both show
      s += R(rx - 5, Q[1][1] + 6, 10, Q[2][1] - Q[1][1] - 14, "url(#h)", BADX) + PG([[rx, Q[2][1] + 1], [rx - 8, Q[2][1] - 10], [rx + 8, Q[2][1] - 10]], C.bad);
      s += L(rx, Q[2][1] + 3, Q[2][0], Q[2][1] + 3, C.ok, 1.5) + ARR(Q[2][0], Q[2][1] + 3, Q[3][0], Q[3][1] + 5, C.ok, 3.5);
      s += DOT(...Q[0], "open", 6) + DOT(...Q[3], "ink", 6);
      const l1 = m ? 12 : 13;
      s += T((Q[0][0] + Q[1][0]) / 2, Q[0][1] - 10, `${sgn(v[1] - v[0])} more visits`, { a: "middle", c: C.ok, b: 1, s: l1, halo: 1 });
      s += T(Q[1][0] - 25, (Q[1][1] + Q[2][1]) / 2 + 2, `${sgn(v[2] - v[1])} fewer bought`, { a: "end", c: C.bad, b: 1, s: l1, halo: 1 });
      if (!m) s += T(Q[2][0] + off + 10, Q[2][1] + 4, `${sgn(v[3] - v[2])} bigger`, { c: C.ok, b: 1, s: l1, halo: 1 }) + T(Q[2][0] + off + 10, Q[2][1] + 20, "orders", { c: C.ok, b: 1, s: l1, halo: 1 }) + T(Q[3][0] + off + 11, Q[3][1] - 8, "last week", { c: C.ink, s: 12, halo: 1 }) + T(Q[3][0] + off + 11, Q[3][1] + 8, eur(v[3]), { c: C.ink, b: 1, s: 15, halo: 1 });
      else s += T(iw, Q[2][1] + 21, `${sgn(v[3] - v[2])} bigger orders`, { c: C.ok, b: 1, s: l1, halo: 1, a: "end" }) + T(Q[3][0] + off + 10, Q[3][1] - 1, eur(v[3]), { c: C.ink, b: 1, s: 13, halo: 1 });
      s += T(Q[0][0] - 11, Q[0][1] + (m ? -10 : 1), m ? eur(v[0]) : "week before", { a: "end", c: C.ink, b: m, s: 12, halo: 1 }) + (m ? "" : T(Q[0][0] - 11, Q[0][1] + 17, eur(v[0]), { a: "end", c: C.ink, b: 1, s: 15, halo: 1 }));
      s += T(a.X(m ? 1610 : 1640), a.Y(m ? 1.235 : 1.225), "a usual week", { a: "middle", c: C.ok, b: 1, s: 12, halo: 1 });
      if (!m) {
        s += [1500, 2000, 2500, 3000].map((z) => (z / 1.8 >= 1000 && z / 1.8 <= 1800 ? T(a.X(z / 1.8), a.y0 - 4, eur(z), { a: "middle" }) : "")).join("");
        const all = [...wk.map((x) => x.s), v[3]], b = area(618, top, iw - 618 - 52, H, [0, 13], [1600, 2600]);
        s += head(578, 10, "b. Sales, 14 weeks") + b.gridY([1600, 1800, 2000, 2200, 2400, 2600], (z) => z.toLocaleString("en-GB")) + R(b.x0, b.Y(hi), b.w, b.Y(lo) - b.Y(hi), C.ok, ' opacity="0.16"');
        const P = all.map((z, i) => [b.X(i), b.Y(z)]); s += LN(P, C.ink, 2.2) + P.slice(0, 13).map(([x, y]) => DOT(x, y, "open", 2.8)).join("") + DOT(...P[13], "ink", 6) + T(b.x1 + 10, P[13][1] + 5, eur(v[3]), { c: C.ink, b: 1, s: 13 }) + T(b.x1 + 6, b.Y((lo + hi) / 2) + 0, "usual", { c: C.ok, b: 1 });
        s += L(b.x0, b.y1, b.x1, b.y1, C.rule) + T(b.x0, b.y1 + 17, "12 Oct") + T(b.x1, b.y1 + 17, "11 Jan", { a: "end" }) + T(b.x1, b.y1 + 33, "scale starts at €1,600", { a: "end", i: 1 });
      }
      return { s, h: a.y1 + 36 };
    },
  });
}

/* 6. sales against a usual day: the app's own rule (lib/anomaly/baseline.ts) */
{
  const U = [245, 235, 260, 300, 370, 430, 315], r = rng(5), day = [];
  for (let i = 0; i < 56; i++) day.push(Math.round(U[i % 7] * (1 + (r() + r() + r() - 1.5) * 0.17)));
  day[50] = 125; day[51] = 128; day[55] = 324;
  const med = (a) => quant(a, 0.5), mean = (a) => sum(a) / a.length;
  const base = (i) => { const idx = Array.from({ length: 28 }, (_, k) => i - 28 + k), all = mean(idx.map((k) => day[k])), f = (d) => mean(idx.filter((k) => k % 7 === d).map((k) => day[k])); const res = idx.map((k) => day[k] - f(k % 7)), md = med(res), mad = med(res.map((x) => Math.abs(x - md))), e = f(i % 7); void all; return { e, sc: Math.max(1.4826 * mad, 0.05 * e) }; };
  const pts = Array.from({ length: 28 }, (_, k) => { const i = 28 + k, b = base(i); return { v: day[i], ...b, z: (day[i] - b.e) / b.sc, d: i % 7 }; });
  const off = pts.map((x, i) => Math.abs(x.z) > 3 && ((pts[i - 1] && Math.abs(pts[i - 1].z) > 3) || (pts[i + 1] && Math.abs(pts[i + 1].z) > 3))), missed = Math.round(sum(pts.filter((_, i) => off[i]).map((x) => x.e - x.v)));
  console.log("sales", { missed, off: off.map((o, i) => (o ? i : null)).filter((x) => x !== null), z: pts.map((x) => n1(x.z)).join(" ") });
  save("06-sales-against-usual.svg", {
    name: "Your sales, day by day", next: "See what Lex noticed", source: "From Shopify. Usual is worked out from the 28 days before each day.",
    title: [`Sales are back to normal after two quiet days`], titleM: ["Sales are back to normal after", "two quiet days"],
    guide: [[g.band, "The green belt is a usual day for you. Tuesdays are held against Tuesdays, Saturdays against Saturdays."], [g.line, "The dark line is what you sold. Inside the belt is ordinary, up or down."], [g.ring, "A red ring is a day under the belt, two in a row. One odd day alone is not marked."], [g.stem, "The bars show how unusual each day was. Past the dashed lines, is rare for you."]],
    plot(m, iw) {
      const P0 = m ? pts.slice(14) : pts, O = m ? off.slice(14) : off, N = P0.length, top = m ? 20 : 26, H = m ? 180 : 250, x0 = m ? 40 : 48, w = m ? iw - x0 - 6 : 540;
      const a = area(x0, top, w, H, [-0.4, N - 0.6], [0, 560]), Z = (k) => P0.map((x, i) => [a.X(i), a.Y(x.e + k * x.sc)]);
      let s = head(0, 10, m ? "Sales a day" : "a. Sales a day, over what is usual") + a.gridY(m ? [0, 200, 400] : [0, 100, 200, 300, 400, 500], (v) => eur(v));
      s += AR(Z(3), Z(-3), C.ok, 0.12) + AR(Z(2), Z(-2), C.ok, 0.12) + AR(Z(1), Z(-1), C.ok, 0.16) + LN(Z(0), C.ok, 1.2, "2 3");
      const A = P0.map((x, i) => [a.X(i), a.Y(x.v)]), i0 = O.indexOf(true), i1 = O.lastIndexOf(true);
      s += PG([Z(-3)[i0], ...Z(-3).slice(i0 + 1, i1 + 1), ...A.slice(i0, i1 + 1).reverse()], "url(#h)", BADX);
      s += LN(A, C.ink, m ? 2.2 : 2.5) + A.map(([x, y], i) => (O[i] ? DOT(x, y, "bad", 5.5) : `<circle cx="${n1(x)}" cy="${n1(y)}" r="2.2" fill="${C.ink}"/>`)).join("") + DOT(...A[N - 1], "ink", 5.5) + a.axes();
      s += T(A[i0][0] - 10, A[i0][1] + 14, `${eur(missed)} missed`, { a: "end", c: C.bad, b: 1, s: 14, halo: 1 });
      const pk = m ? 5 : 12; s += T(a.X(pk), a.Y(P0[pk].e + 3 * P0[pk].sc) - 8, "a usual day", { a: "middle", c: C.ok, b: 1, s: 13, halo: 1 });
      const b = area(x0, a.y1 + (m ? 46 : 50), w, m ? 70 : 84, [-0.4, N - 0.6], [-6, 4]);
      s += head(0, b.y0 - 12, m ? "How unusual each day was" : "b. How unusual each day was") + R(b.x0, b.Y(3), b.w, b.Y(-3) - b.Y(3), C.ok, ' opacity="0.12"');
      s += P0.map((x, i) => (O[i] ? R(b.X(i) - 4, b.Y(0), 8, b.Y(Math.max(-6, x.z)) - b.Y(0), "url(#h)", BADX) : R(b.X(i) - 2.5, Math.min(b.Y(0), b.Y(x.z)), 5, Math.abs(b.Y(0) - b.Y(x.z)), C.ink2))).join("");
      s += L(b.x0, b.Y(3), b.x1, b.Y(3), C.ink, 1.2, "6 4") + L(b.x0, b.Y(-3), b.x1, b.Y(-3), C.ink, 1.2, "6 4") + L(b.x0, b.Y(0), b.x1, b.Y(0), C.rule) + T(b.x0 - 8, b.Y(3) + 4, "over", { a: "end" }) + T(b.x0 - 8, b.Y(-3) + 4, "under", { a: "end" });
      const nm = (i) => (i < 11 ? `${21 + i} Dec` : `${i - 10} Jan`), ds = m ? [0, 7, 13] : [0, 7, 14, 21, 27];
      s += ds.map((i, k) => T(b.X(i), b.y1 + 17, nm(i + (m ? 14 : 0)), { a: k === 0 ? "start" : k === ds.length - 1 ? "end" : "middle" })).join("");
      if (!m) {
        const c = area(636, top, iw - 636, b.y1 - top, [-0.5, 6.5], [0, 560]), last = pts.slice(21);
        s += head(612, 10, "c. This week by weekday") + [100, 200, 300, 400, 500].map((v) => L(c.x0, c.Y(v), c.x1, c.Y(v), C.soft, 1, "", 0.7)).join("") + [0, 200, 400].map((v) => T(c.x0 - 8, c.Y(v) + 4, eur(v), { a: "end" })).join("");
        last.forEach((x, i) => { [3, 2, 1].forEach((k) => (s += R(c.X(i) - 8, c.Y(x.e + k * x.sc), 16, c.Y(x.e - k * x.sc) - c.Y(x.e + k * x.sc), C.ok, ' opacity="0.14"'))); s += L(c.X(i) - 8, c.Y(x.e), c.X(i) + 8, c.Y(x.e), C.ok, 1.5); const o = off[21 + i]; if (o) s += L(c.X(i), c.Y(x.e - 3 * x.sc), c.X(i), c.Y(x.v) - 6, C.bad, 2, "3 2"); s += DOT(c.X(i), c.Y(x.v), o ? "bad" : "ink", 5); s += T(c.X(i), c.y1 + 17, ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"][i], { a: "middle", c: o ? C.ink : C.ink2, b: o }); });
        s += L(c.x0, c.y1, c.x1, c.y1, C.rule);
      }
      return { s, h: b.y1 + 20 };
    },
  });
}

/* 7. where money slips away: a range per leak, the one before, the total as a diamond */
{
  const rows = [["No-shows", "31 missed bookings", 320, 410, 405, 520, [3, 2, 4, 2, 3, 1, 3, 2, 3, 2, 2, 1, 3]], ["Late cancellations", "11 of them", 110, 140, 100, 130, [1, 0, 2, 1, 0, 1, 1, 2, 0, 1, 0, 1, 1]], ["Quiet days", "4 days under usual", 60, 180, 40, 150, [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2]]];
  const T0 = [2, 3, 4, 5].map((i) => sum(rows.map((x) => x[i])));
  console.log("leaks", T0, rows.map((x) => sum(x[6])));
  save("07-where-money-slips.svg", {
    name: "Where money slips away, a month", next: "See what would cut no-shows", source: "From your bookings and sales, 20 October to 17 January. Before costs.",
    title: [`${eur(T0[0])} to ${eur(T0[1])} a month slips away, mostly no-shows`], titleM: [`${eur(T0[0])} to ${eur(T0[1])} a month slips`, "away, mostly no-shows"],
    guide: [[g.bad, "Each striped bar runs from the least it can be to the most. A short bar is a surer figure."], [L(0, 0, 44, 0, C.rule, 3) + L(0, -5, 0, 5, C.rule, 1.5) + L(44, -5, 44, 5, C.rule, 1.5), "The grey line under it is the 90 days before. Bar to the left of it: it got better."], [g.dia, "The diamond is all of them together, from the least to the most."], [g.bar, "The small bars count how many there were each week."]],
    plot(m, iw) {
      let s = ""; const rh = m ? 84 : 66, top = m ? 10 : 28, x0 = m ? 4 : 160, w = m ? iw - 12 : 370, a = area(x0, top, w, rh * 4 - (m ? 10 : 0), [0, 850], [0, 1]);
      if (!m) s += head(0, 10, "a. What") + head(x0, 10, "b. How much, least to most") + head(566, 10, "c. Each week") + T(iw, 10, "a month", { a: "end", c: C.ink, b: 1, s: 13 });
      s += [0, 200, 400, 600, 800].map((v) => L(a.X(v), a.y0, a.X(v), a.y1, v ? C.soft : C.rule, 1, "", v ? 0.7 : 1) + T(a.X(v), a.y1 + 17, eur(v), { a: v === 0 && m ? "start" : v === 800 && m ? "end" : "middle" })).join("");
      const all = [...rows, ["Together", "", T0[0], T0[1], T0[2], T0[3], null]];
      all.forEach(([nm, ct, lo, hi, pl, ph, wk], i) => {
        const y = top + rh * i, my = y + (m ? 40 : 26), tot = !wk;
        if (i) s += L(0, y, iw, y, tot ? C.rule : C.soft);
        if (m) s += T(0, y + 20, nm, { c: C.ink, b: 1, s: 14, halo: 1 }) + T(iw, y + 20, `${eur(lo)} to ${eur(hi)}`, { a: "end", c: C.ink, b: 1, s: 14, halo: 1 }) + (ct ? T(0, y + 76, ct, { halo: 1 }) : "");
        else s += T(0, y + 28, nm, { c: C.ink, b: 1, s: 14 }) + (ct ? T(0, y + 46, ct) : "") + T(iw, y + 34, `${eur(lo)} to ${eur(hi)}`, { a: "end", c: C.ink, b: 1, s: 15 });
        s += L(a.X(0), my, a.X(lo), my, C.ink2, 1, "2 3");
        s += tot ? DIA(a.X(lo), a.X(hi), my, 11, C.ink) : R(a.X(lo), my - 8, a.X(hi) - a.X(lo), 16, "url(#h)", BADX);
        s += L(a.X(pl), my + 18, a.X(ph), my + 18, C.rule, 3) + L(a.X(pl), my + 13, a.X(pl), my + 23, C.rule, 1.5) + L(a.X(ph), my + 13, a.X(ph), my + 23, C.rule, 1.5);
        if (i === 0) s += T(a.X(ph) + 8, my + 22, "the 90 days before", { halo: 1 });
        if (wk && !m) { wk.forEach((n, k) => (s += n ? R(568 + k * 9, y + 48 - n * 8, 6, n * 8, C.ink2) : R(568 + k * 9, y + 47, 6, 1, C.rule))); s += L(566, y + 48.5, 568 + 13 * 9, y + 48.5, C.rule); }
      });
      return { s, h: a.y1 + 20 };
    },
  });
}

/* 8. the goal against its path */
{
  const wk = [303, 298, 306, 312, 309, 315, 322, 312, 319, 318, 329, 333, 341], s0 = 300, s1 = 360, N = 26, at = 13, path_ = (w) => s0 + ((s1 - s0) * w) / N, edge = (w) => path_(w) - Math.max(0.05 * s0, 0.3 * (path_(w) - s0)), /* lib/care/progress.ts: lagging */ now = sum(wk.slice(-4)) / 4;
  console.log("goal", now * 30, path_(at - 0.0) * 30);
  save("08-goal-against-path.svg", {
    name: `Your goal: ${eur(10800)} a month by 19 April`, next: "See what is moving your sales", source: "From Shopify. Each point is one week’s average a day.",
    title: [`On track: ${eur(now * 30)} a month now, ${eur(10800 - Math.round(now * 30))} still to go`], titleM: [`On track: ${eur(now * 30)} a month now,`, `${eur(10800 - Math.round(now * 30))} still to go`],
    guide: [[g.dash, "The dashed line is the straight path from where you started to your goal."], [g.band, "On the green ground you are on track. Under its edge you are falling behind."], [[-7, -2, 3, 8].map((d, i) => LN([[0, 8], [44, d]], C.rule, 1)).join(""), "The thin rays show where growing by 10% or 30%, instead of 20%, would take you."], [g.stem, "The bars below show how far each week was over or under the path."]],
    plot(m, iw) {
      const top = m ? 20 : 26, H = m ? 210 : 280, x0 = m ? 40 : 48, w = iw - x0 - (m ? 44 : 120), a = area(x0, top, w, H, [0, N], [285, 405]);
      let s = head(0, 10, m ? "Sales a day, week by week" : "a. Sales a day, week by week") + a.gridY(m ? [300, 330, 360, 390] : [300, 320, 340, 360, 380, 400], (v) => eur(v));
      const Lp = (k) => [[a.X(0), a.Y(s0 + k)], [a.X(N), a.Y(s1 + k)]];
      const E = Array.from({ length: N + 1 }, (_, w) => [a.X(w), a.Y(edge(w))]); let q = AR([[a.x0, a.y0], [a.x1, a.y0]], E, C.ok, 0.13) + LN(E, C.ok, 1.4); [0, 0.05, 0.1, 0.15, 0.25, 0.3, 0.35, 0.4].forEach((k) => (q += LN([[a.X(0), a.Y(s0)], [a.X(N), a.Y(s0 * (1 + k))]], C.rule, 0.8, "", 0.6)));
      q += LN(Lp(0), C.ink, 1.8, "6 4");
      const W = wk.map((v, i) => [a.X(i + 1), a.Y(v)]);
      s += a.clip(q) + a.axes() + L(a.X(at), a.y0, a.X(at), a.y1, C.ink2, 1);
      s += LN([[a.X(0), a.Y(s0)], ...W], C.ink, 2.6) + W.map(([x, y]) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="2.6" fill="${C.ink}"/>`).join("") + DOT(...W[12], "ink", 6);
      s += DOT(a.X(N), a.Y(s1), "good", 6);
      s += T(W[12][0] - 8, W[12][1] - 12, m ? `${eur(341)}` : `${eur(341)} last week`, { a: "end", c: C.ink, b: 1, s: 14, halo: 1 });
      s += T(a.X(N) + 10, a.Y(s1) + 5, m ? eur(360) : `${eur(360)}, your goal`, { c: C.ok, b: 1, s: m ? 13 : 14 });
      const rl = [[0.1, "+10%"], [0.3, "+30%"]]; s += rl.map(([k, t]) => T(a.X(N) + 10, a.Y(s0 * (1 + k)) + 4, t)).join("");
      if (!m) s += T(a.X(3), a.Y(370), "on track", { a: "middle", c: C.ok, b: 1, s: 13, halo: 1 }) + T(a.X(21.5), a.Y(302), "falling behind", { a: "middle", c: C.ink, b: 1, s: 13, halo: 1 });
      const b = area(x0, a.y1 + 46, w, m ? 64 : 84, [0, N], [-20, 20]), EB = Array.from({ length: N + 1 }, (_, w) => [b.X(w), b.Y(edge(w) - path_(w))]);
      s += head(0, b.y0 - 12, m ? "Over or under the path, a day" : "b. Over or under the path, a day") + AR([[b.x0, b.y0], [b.x1, b.y0]], EB, C.ok, 0.13) + LN(EB, C.ok, 1.4) + b.gridY([-15, 0, 15], (v) => sgn(v).replace("+€0", "€0"));
      wk.forEach((v, i) => { const d = v - path_(i + 1); s += R(b.X(i + 1) - (m ? 3 : 5), Math.min(b.Y(0), b.Y(d)), m ? 6 : 10, Math.abs(b.Y(0) - b.Y(d)), C.ink2); });
      s += L(b.x0, b.Y(0), b.x1, b.Y(0), C.rule) + L(b.X(at), b.y0, b.X(at), b.y1, C.ink2);
      if (!m) s += T(b.x1 + 10, b.Y(-18) + 4, "behind under this");
      s += [[0, "19 Oct", "start"], [at, "today", "middle"], [N, "19 Apr", "end"]].map(([x, t, an]) => T(b.X(x), b.y1 + 17, t, { a: an, c: t === "today" ? C.ink : C.ink2, b: t === "today" })).join("");
      s += m ? "" : T(iw, b.y1 + 17, "scale starts at €285", { a: "end", i: 1 });
      return { s, h: b.y1 + 20 };
    },
  });
}
