"use client";

// Bought together (specs/chart-screens/advanced/Arcs.dc.html): the things
// along one line, an arc between each two that share orders more often than
// chance, thicker the more often. The best pair is dark green and named above.

import type { ReactNode } from "react";
import type { Ready } from "../../lib/graphs/model";
import { textWidth } from "../charts/useChartWidth";
import { C, Dot, L, T, lin } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

/** Kept to `max` letters, ending in an ellipsis. */
const cut = (s: string, max: number): string => {
  const all = [...s.trim()];
  return all.length <= max
    ? all.join("")
    : `${all
        .slice(0, Math.max(1, max - 1))
        .join("")
        .trimEnd()}…`;
};
const wide = (s: string, px = 6.7) => textWidth([s], px);
/** Kept to `room` pixels at 13px. */
const fit = (s: string, room: number): string => {
  let n = [...s].length;
  while (n > 1 && wide(cut(s, n)) > room) n--;
  return cut(s, n);
};
/** On up to two lines of `room` pixels, broken between words, or anywhere where words have no spaces. */
function twoLines(s: string, room: number): string[] {
  const whole = s.trim();
  if (wide(whole) <= room) return [whole];
  const open = /[\u3040-\u9fff]/.test(whole);
  const bits = open ? [...whole] : whole.split(/\s+/);
  const join = (xs: readonly string[]) => xs.join(open ? "" : " ");
  let n = 0;
  while (n < bits.length && wide(join(bits.slice(0, n + 1))) <= room) n++;
  return n === 0 ? [fit(whole, room)] : [join(bits.slice(0, n)), fit(join(bits.slice(n)), room)];
}

const TILT = 48;
const COS = Math.cos((TILT * Math.PI) / 180);
const SIN = Math.sin((TILT * Math.PI) / 180);

export function ArcsFigureView({ m: f }: { m: Ready<"arcs"> }) {
  const W = useFigureWords("arcs");
  const best = f.arcs[0]!;
  const times = (v: number) => W.count(v, v < 10 ? 1 : 0);
  /** The number its plural follows: the one that is printed. */
  const shown = (v: number) => (v < 10 ? Math.round(v * 10) / 10 : Math.round(v));
  const name = (i: number) => f.items[i]!.name;
  const count = (n: number) => W.tr("count", { unit: f.unit, n });
  const n = f.items.length;
  const most = Math.max(...f.items.map((x) => x.count));

  const draw = (w: number, m: boolean): Drawn => {
    // Upright names where each has room for a word or two, slanted where not.
    // Each count has room under its own dot; tight, it stands without its word.
    const counts = f.items.map((x) => count(x.count));
    const longest = textWidth(counts, 6.6);
    const edge = Math.max(100, longest);
    const slant = (w - 90) / (n - 1) < 92;
    const short = f.items.map((x) => cut(x.name, m && n > 5 ? 16 : 20));
    const step = slant ? 0 : Math.min(220, (w - edge) / Math.max(1, n - 1));
    const spelt = longest + 4 <= step;
    const l = slant
      ? Math.min(w * 0.32, Math.max(18, wide(short[0]!) * COS + 2))
      : (w - step * (n - 1)) / 2;
    const x1 = slant ? w - 16 : w - l;
    const X = lin(0, n - 1, l, x1);
    const thick = lin(1, best.lift, 1.5, m ? 7 : 11);
    const high = m ? 150 : 270;
    const flat = Math.min(1, high / ((X(Math.max(...f.arcs.map((a) => a.b - a.a))) - l) / 2));
    const arcs = f.arcs.map((a, i) => {
      const r = (X(a.b) - X(a.a)) / 2;
      return { ...a, i, x: (X(a.a) + X(a.b)) / 2, r, ry: r * flat, t: thick(a.lift) };
    });
    const top = Math.max(...arcs.map((a) => a.ry + a.t / 2));
    const base = top + (m ? 26 : 32);
    const size = m ? 13 : 16;
    // The figures over the strongest arcs, dropped where two would meet.
    const labels: { x: number; y: number; text: string; i: number }[] = [];
    for (const a of arcs.slice(0, 4)) {
      const text = `×${times(a.lift)}`;
      const y = base - a.ry - a.t / 2 - 6;
      const clash = labels.some(
        (o) => Math.abs(o.x - a.x) < (wide(text) * size) / 10 + 8 && Math.abs(o.y - y) < size + 4,
      );
      if (!clash) labels.push({ x: a.x, y, text, i: a.i });
    }
    const main = arcs[0]!;
    // Mark 1 on the widest arc that is not the best; alone, on the best one's side.
    const other = [...arcs.slice(1)].sort((a, b) => b.ry - a.ry)[0];
    const side = (a: (typeof arcs)[number], deg: number) =>
      [
        a.x + a.r * Math.cos((deg * Math.PI) / 180),
        base - a.ry * Math.sin((deg * Math.PI) / 180),
      ] as const;
    // A name is centred under its dot, so the outer ones may not pass the edge either.
    const room = Math.min(step, 190, 2 * l) - 6;
    const names: ReactNode[] = f.items.map((x, i) => {
      const strong = i === best.a || i === best.b;
      if (slant)
        return (
          <T key={i} x={X(i) + 4} y={base + 24} a="end" rot={-TILT} c={C.ink} b={strong}>
            {short[i]}
          </T>
        );
      const lines = twoLines(x.name, room);
      return (
        <g key={i}>
          {lines.map((s, k) => (
            <T key={k} x={X(i)} y={base + 32 + k * 17} a="middle" c={C.ink} s={13} b={strong}>
              {s}
            </T>
          ))}
          <T x={X(i)} y={base + 32 + lines.length * 17} a="middle">
            {spelt ? counts[i] : W.count(x.count)}
          </T>
        </g>
      );
    });
    const deep = slant
      ? 30 + Math.max(...short.map((s) => wide(s))) * SIN
      : 40 + Math.max(...f.items.map((x) => twoLines(x.name, room).length)) * 17;
    return {
      h: base + deep,
      marks: [
        other ? side(other, labels.some((o) => o.i === other.i) ? 45 : 90) : side(main, 150),
        [
          main.x + (wide(`×${times(best.lift)}`) * size) / 24 + 20,
          base - main.ry - main.t / 2 - (m ? 11 : 12),
        ],
      ],
      read: {
        by: "xy",
        y0: base,
        y1: 0,
        stops: [
          ...arcs.map((a) => ({
            x: a.x,
            y: base - a.ry,
            text: W.tr("read.arc", {
              first: name(a.a),
              second: name(a.b),
              unit: f.unit,
              n: a.together,
              times: times(a.lift),
            }),
          })),
          ...f.items.map((x, i) => ({
            x: X(i),
            y: base,
            text: W.tr("read.item", { first: x.name, unit: f.unit, n: x.count }),
          })),
        ],
      },
      body: (
        <>
          {[...arcs].reverse().map((a) => (
            <path
              key={a.i}
              d={`M${a.x - a.r} ${base}A${a.r} ${a.ry} 0 0 1 ${a.x + a.r} ${base}`}
              fill="none"
              stroke={
                a.i === 0 ? C.ok : a.lift > 1 + (best.lift - 1) * 0.4 ? C.g[3] : "var(--rule-soft)"
              }
              strokeWidth={a.t}
              strokeOpacity={a.i === 0 ? 0.95 : 0.8}
            />
          ))}
          <L x1={l} y1={base} x2={x1} y2={base} c={C.ink2} />
          {f.items.map((x, i) => (
            <Dot
              key={i}
              x={X(i)}
              y={base}
              r={(m ? 4 : 5) + (m ? 4 : 7) * Math.sqrt(x.count / most)}
              f={i === best.a || i === best.b ? C.ok : C.ink}
            />
          ))}
          {labels.map((o) => (
            <T key={o.i} x={o.x} y={o.y} a="middle" s={size} b halo c={o.i === 0 ? C.ok : C.ink}>
              {o.text}
            </T>
          ))}
          {names}
        </>
      ),
    };
  };

  return (
    <FigureCard
      name={W.tr("name")}
      title={W.rich("title", {
        first: cut(name(best.a), 34),
        second: cut(name(best.b), 34),
        times: times(best.lift),
        k: shown(best.lift),
      })}
      label={W.tr("label")}
      draw={draw}
      how={[W.tr("how.arc"), W.tr("how.thick")]}
      source={W.tr("src", { unit: f.unit, n: f.baskets, source: f.source })}
      next={{ href: "/patterns#bundles", label: W.tr("next") }}
      table={{
        head: ["pair", "together", "times"].map((k) => W.tr(`table.${k}`)),
        rows: f.arcs.map((a) => [`${name(a.a)} + ${name(a.b)}`, count(a.together), times(a.lift)]),
      }}
    />
  );
}
