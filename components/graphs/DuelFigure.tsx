"use client";

// Two ads, one winner (specs/chart-screens/advanced/Duel.dc.html): what each
// ad brings for its money as a hill seen from above, one ad along the foot and
// the other up the side, each one's own curve on its edge, and the diagonal
// where they are equal. The side where the second ad would win is striped.

import type { Ready } from "../../lib/graphs/model";
import { gammaCurve, likelyRange, peakOf, type DuelSide } from "../../lib/graphs/duel";
import { niceTicks } from "../../lib/charts/ticks";
import { textWidth } from "../charts/useChartWidth";
import { Axes, C, Dot, L, P, T, lin, line, ribbon, useHatch, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

/** How high on the hill each ring is, from its foot to near its top. */
const RINGS = [0.05, 0.12, 0.22, 0.35, 0.5, 0.66, 0.82, 0.94];
/** Eight greens from the figure's own six. */
const FILL = [
  C.g[0],
  C.g[1],
  `color-mix(in srgb, ${C.g[1]}, ${C.g[2]})`,
  C.g[2],
  `color-mix(in srgb, ${C.g[2]}, ${C.g[3]})`,
  C.g[3],
  `color-mix(in srgb, ${C.g[3]}, ${C.g[4]})`,
  C.g[4],
];

const cut = (s: string, n: number): string => {
  const c = [...s];
  return c.length <= n
    ? s
    : `${c
        .slice(0, Math.max(1, n - 1))
        .join("")
        .trimEnd()}…`;
};
/** As much of a name as fits in `px`. */
const fit = (s: string, px: number, each: number): string => {
  let n = [...s].length;
  while (n > 2 && textWidth([cut(s, n)], each) > px) n -= 1;
  return cut(s, n);
};

function LosingSide({ d }: { d: string }) {
  const hatch = useHatch();
  return (
    <>
      <P d={d} f={C.r[0]} />
      <g opacity={0.22}>
        <P d={d} f={hatch} />
      </g>
    </>
  );
}

export function DuelFigureView({ m: f }: { m: Ready<"duel"> }) {
  const W = useFigureWords("duel");
  const per = W.money(f.unit_minor, f.currency);
  const [fa, fb] = [gammaCurve(f.a), gammaCurve(f.b)];
  const [pa, pb] = [peakOf(f.a), peakOf(f.b)];
  const spread = (s: DuelSide, k: number) => Math.sqrt(s.shape + 1) * (k / s.rate);
  // The same start for both axes, so the diagonal is where they are equal; not
  // from nothing when both lie far from it.
  const low = Math.min(pa - spread(f.a, 3.4), pb - spread(f.b, 3.4));
  const from = low > Math.max(pa, pb) * 0.35 ? low : 0;
  const xTicks = niceTicks(from, pa + spread(f.a, 3.6), 6);
  const yTicks = niceTicks(from, pb + spread(f.b, 3.6), 5);
  const start = Math.min(xTicks[0]!, yTicks[0]!);
  const xb = xTicks.at(-1)!;
  const yb = yTicks.at(-1)!;
  const digits = Math.max(xb - start, yb - start) < 5 ? 1 : 0;
  const num = (v: number) => W.count(v, Number.isInteger(v) ? 0 : digits);
  const rate = (v: number) => W.count(v, v < 10 ? 1 : 0);
  const pct = f.variant === "over" ? W.pct(0.99) : W.pct(f.chance);
  const other = f.variant === "over" ? W.pct(0.01) : W.pct(1 - Math.round(f.chance * 100) / 100);
  const range = (s: DuelSide) => {
    const [lo, hi] = likelyRange(s);
    return { low: rate(lo), high: rate(hi) };
  };
  const mine = (s: DuelSide) => ({
    name: cut(s.name, 40),
    orders: s.orders,
    spend: W.money(s.spend_minor, f.currency),
    unit: per,
    ...range(s),
  });

  const draw = (w: number, m: boolean): Drawn => {
    const l = textWidth(yTicks.map(num), 6.6) + 14;
    const tm = m ? 50 : 70;
    const side = m ? 44 : 70;
    const words = m ? 0 : 150;
    const x1 = w - side - 10 - words;
    const top = tm + 6;
    const y0 = top + (m ? 250 : 340);
    const X = lin(start, xb, l, x1);
    const Y = lin(start, yb, y0, top);
    const end = Math.min(xb, yb);
    const lost: Pt[] = [
      [X(start), Y(start)],
      [X(end), Y(end)],
      ...(yb > xb ? [[X(xb), top] as const] : []),
      [l, top],
    ];
    const rings = RINGS.map((v) => {
      const pts: Pt[] = [];
      for (let t = 0; t < 80; t++) {
        const [c, s] = [Math.cos((t * Math.PI) / 40), Math.sin((t * Math.PI) / 40)];
        let [near, far] = [0, 1];
        const [dx, dy] = [(xb - start) * c, (yb - start) * s];
        const at = (r: number) => fa(pa + r * dx) * fb(pb + r * dy);
        for (let k = 0; k < 24; k++) {
          const r = (near + far) / 2;
          if (at(r) > v) near = r;
          else far = r;
        }
        pts.push([
          Math.max(l, Math.min(x1, X(pa + near * dx))),
          Math.max(top, Math.min(y0, Y(pb + near * dy))),
        ]);
      }
      return `${line(pts)}Z`;
    });
    const steps = Array.from({ length: 121 }, (_, i) => i / 120);
    const above = steps.map((s): Pt => {
      const x = start + s * (xb - start);
      return [X(x), tm - fa(x) * (tm - 8)];
    });
    const beside = steps.map((s): Pt => {
      const y = start + s * (yb - start);
      return [x1 + 8 + fb(y) * side * 0.8, Y(y)];
    });
    const bx = x1 + side + 24;
    const room = w - bx;
    const label = (name: string, px: number) => {
      const rest = W.tr("axis", { name: "", unit: per });
      const short = fit(name, px - textWidth([rest], 6.4), 6.6);
      // With no room for both, the name matters more: the other axis has the unit.
      return short !== name && short.length < 9
        ? fit(name, px, 6.6)
        : W.tr("axis", { name: short, unit: per });
    };
    // The second ad's name stands on its own side where it fits, else past the
    // diagonal: whichever has more room, never across it.
    const slope = yb > xb ? x1 : X(yb);
    const own = slope - l - 38;
    const past = x1 - slope - 16;
    const whole = textWidth([W.tr("axis", { name: f.b.name, unit: per })], 6.6);
    const on = whole <= own || own >= past;
    const redAt = start + (end - start) * 0.72;
    return {
      h: y0 + 42,
      marks: [
        [Math.min(x1 - 12, X(pa) + (m ? 26 : 32)), Math.min(y0 - 14, Y(pb) + (m ? 22 : 26))],
        [
          Math.min(l + (x1 - l) * (m ? 0.14 : 0.12), (l + X(redAt)) / 2),
          Math.min(y0 - 40, Y(redAt)),
        ],
        [Math.min(x1 - 14, X(pa + spread(f.a, 1.5))), tm - (m ? 26 : 34)],
      ],
      read: {
        by: "xy",
        y0,
        y1: tm,
        stops: [
          { x: X(pa), y: tm - (tm - 8), text: W.tr("read", mine(f.a)) },
          { x: X(pa), y: Y(pb), text: W.tr("readBoth", { a: rate(pa), b: rate(pb), unit: per }) },
          { x: x1 + 8 + side * 0.8, y: Y(pb), text: W.tr("read", mine(f.b)) },
        ],
      },
      body: (
        <>
          <Axes
            {...{ x0: l, x1, y0, y1: top, X, Y }}
            xs={m ? xTicks.filter((_, i) => i % 2 === 0) : xTicks}
            xm={xTicks}
            ys={yTicks}
            fx={num}
            fy={num}
          />
          <LosingSide d={`${line(lost)}Z`} />
          {rings.map((d, i) => (
            <path
              key={i}
              d={d}
              fill={FILL[i]}
              fillOpacity={0.88}
              stroke={C.ok}
              strokeWidth={0.8}
              strokeOpacity={0.7}
            />
          ))}
          <L x1={X(start)} y1={Y(start)} x2={X(end)} y2={Y(end)} c={C.ink} w={1.75} d="6 4" />
          <Dot x={X(pa)} y={Y(pb)} />
          <P
            d={ribbon(
              above,
              above.map(([x]) => [x, tm] as const),
            )}
            f={C.g[2]}
          />
          <P d={line(above)} s={C.ok} w={1.75} />
          <L x1={l} y1={tm} x2={x1} y2={tm} c={C.ink2} />
          <P
            d={ribbon(
              beside,
              beside.map(([, y]) => [x1 + 8, y] as const),
            )}
            f={C.g[2]}
          />
          <P d={line(beside)} s={C.ok} w={1.75} />
          <L x1={x1 + 8} y1={top} x2={x1 + 8} y2={y0} c={C.ink2} />
          <T x={x1} y={y0 + 37} a="end" c={C.ink}>
            {label(f.a.name, x1)}
          </T>
          <T x={on ? l + 8 : slope + 10} y={top + 16} c={C.ink} halo>
            {label(f.b.name, on ? own : past)}
          </T>
          {!m && (
            <>
              <T x={bx} y={top + 52} s={34} b c={C.ok}>
                {f.variant === "over" ? `>${pct}` : pct}
              </T>
              <T x={bx} y={top + 73} s={13} b c={C.ink}>
                {fit(f.a.name, room, 7.6)}
              </T>
              <T x={bx} y={top + 90} s={13} c={C.ink}>
                {W.tr("better")}
              </T>
              <T x={bx} y={top + 138} s={22} b c={C.bad}>
                {f.variant === "over" ? `<${other}` : other}
              </T>
              <T x={bx} y={top + 158} s={13} b c={C.ink}>
                {fit(f.b.name, room, 7.6)}
              </T>
              <T x={bx} y={top + 175} s={13} c={C.ink}>
                {W.tr("better")}
              </T>
            </>
          )}
        </>
      ),
    };
  };

  const sure = f.variant === "over" || f.variant === "clear";
  return (
    <FigureCard
      name={W.tr("name")}
      title={W.rich(`title.${f.variant}`, {
        pct,
        first: cut(f.a.name, 18),
        second: cut(f.b.name, 18),
      })}
      label={W.tr("label")}
      draw={draw}
      how={[W.tr("how.peak"), W.tr("how.red", { second: cut(f.b.name, 18) }), W.tr("how.width")]}
      source={W.tr("src", {
        orders: f.a.orders + f.b.orders,
        spend: W.money(f.a.spend_minor + f.b.spend_minor, f.currency),
        platform: f.platform,
      })}
      next={{ href: "/simulate", label: W.tr(sure ? "next.move" : "next.try") }}
      table={{
        head: [
          W.tr("table.ad"),
          W.tr("table.orders"),
          W.tr("table.spend"),
          W.tr("table.rate", { unit: per }),
          W.tr("table.low"),
          W.tr("table.high"),
          W.tr("table.chance"),
        ],
        rows: ([f.a, f.b] as const).map((s, i) => [
          s.name,
          W.count(s.orders),
          W.money(s.spend_minor, f.currency),
          rate((s.orders * f.unit_minor) / s.spend_minor), // not money: orders per unit of spend
          range(s).low,
          range(s).high,
          `${f.variant === "over" ? (i === 0 ? ">" : "<") : ""}${i === 0 ? pct : other}`,
        ]),
      }}
    />
  );
}
