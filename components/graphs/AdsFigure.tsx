"use client";

// Ad spend (specs/chart-screens/advanced/Ads.dc.html): every day of ads as a
// circle, the curve through them with its range, the line they must clear to
// pay for themselves, and under it what the next unit of spend brings against
// what it needs to.

import { scaleMinor } from "../../lib/core/money";
import type { Ready } from "../../lib/graphs/model";
import { curveAt, slopeAt } from "../../lib/graphs/ads";
import { niceTicks } from "../../lib/charts/ticks";
import { textWidth } from "../charts/useChartWidth";
import { Axes, C, Dot, L, P, Ring, T, lin, line, ribbon, useHatch, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

/** Where the ads cost more than they keep: red under the stripes. */
function Lost({ a, b }: { a: readonly Pt[]; b: readonly Pt[] }) {
  const hatch = useHatch();
  if (a.length < 2) return null;
  return (
    <>
      <P d={ribbon(a, b)} f={C.r[0]} />
      <g opacity={0.6}>
        <P d={ribbon(a, b)} f={hatch} />
      </g>
    </>
  );
}

export function AdsFigureView({ m: f }: { m: Ready<"ads"> }) {
  const W = useFigureWords("ads");
  const money = (v: number) => W.money(v, f.currency);
  const about = (v: number) => W.about(v, f.currency);
  const unit = money(f.unit_minor);
  /** What the next unit brings: small, so to the cent where it has them. */
  const next = (ratio: number) =>
    scaleMinor(f.unit_minor, ratio) < 10_000
      ? W.exact(scaleMinor(f.unit_minor, ratio), f.currency)
      : about(scaleMinor(f.unit_minor, ratio));
  const best = f.best?.minor ?? null;
  const top = f.band.to_minor;
  const n = f.band.low.length - 1;
  const xs = f.band.low.map((_, i) => (top * i) / n);
  const loses = f.variant === "loses";

  // The highest day sets the scale, up to twice what the curve reaches: beyond
  // that a circle sits on the top edge.
  const reach = Math.max(f.band.high.at(-1)!, f.need * (best ?? 0) * 1.1, curveAt(f, top));
  const most = Math.min(Math.max(...f.days.map(([, y]) => y), reach), reach * (loses ? 3 : 2));
  const yTicks = niceTicks(0, most, 4);
  const yb = yTicks.at(-1)!;
  // Under it: from nothing to what the first unit brings, or three times what is needed.
  const zTicks = niceTicks(0, Math.max(f.need * 1.25, Math.min(slopeAt(f, 0), f.need * 3)), 3);
  const zb = zTicks.at(-1)!;

  const draw = (w: number, m: boolean): Drawn => {
    // Whole steps are printed whole ("€5"), all of them the same way.
    const flat = zTicks.every((v) => Number.isInteger((v * f.unit_minor) / 100)); // not money: only asks if cents are needed
    const fz = (v: number) => (flat ? money(v * f.unit_minor) : next(v));
    const l = textWidth([...yTicks.map(money), ...zTicks.map(fz)], 6.6) + 14;
    const x1 = w - (m ? 6 : 14);
    const y1 = 24;
    const y0 = y1 + (m ? 200 : 270);
    const y2 = y0 + 26 + (m ? 70 : 92);
    const z1 = y0 + 26;
    const X = lin(0, top, l, x1);
    const Y = lin(0, yb, y0, y1);
    const Z = lin(0, zb, y2, z1);
    const up = (v: number) => Math.max(y1, Y(v));
    const xTicks = niceTicks(0, top, m ? 3 : 7).filter((v) => v <= top);
    // The edges of each region are cut where the lines cross, so no colour spills over.
    const cross = zeroOf((x) => curveAt(f, x) - f.need * x, top);
    const upTo = (to: number, from = 0) => [
      from,
      ...xs.filter((x) => x > from && x < to),
      ...(to > from ? [to] : []),
    ];
    const pays = loses ? [] : upTo(cross);
    const lost = loses ? upTo(top) : upTo(top, cross);
    const under = loses || best === null ? 0 : Math.min(best, top);
    const you = f.now_minor;
    const zc = (x: number): Pt => [X(x), Math.max(z1, Z(slopeAt(f, x)))];
    const dots = f.days.filter((_, i) => !m || f.days.length < 70 || i % 2 === 0);
    // "best" goes up and left of its dot, "you" down and right, turned back at an edge.
    const bestWord = W.tr(f.variant === "atLeast" ? "atLeast" : "best");
    const bw = textWidth([bestWord], 8);
    const yw = textWidth([W.tr("you")], 8);
    const bx = best === null ? 0 : X(best);
    const by = best === null ? 0 : Y(curveAt(f, best));
    const ux = X(you);
    const uy = Y(curveAt(f, you));
    const tan = m ? 19 : 22;
    const dy = best === null ? 0 : (tan / (x1 - l)) * top * f.need * ((y0 - y1) / yb);
    // The first number sits over a circle clear of both words.
    const clear = ([x]: readonly [number, number]) =>
      Math.min(70, Math.abs(X(x) - ux - 12), best === null ? 70 : Math.abs(X(x) - bx + 22));
    const day = dots.reduce((p, c) =>
      clear(c) > clear(p) || (clear(c) === clear(p) && c[1] > p[1]) ? c : p,
    );
    const near = best !== null && Math.abs(bx - ux) < 30;
    // With no room at its left, "best" stands under the curve, beside the dot.
    const flip = bx - 10 - bw < l;
    return {
      h: y2 + 42,
      marks: [
        [X(day[0]), up(day[1]) - (up(day[1]) < y1 + 24 ? -17 : 17)],
        loses
          ? [X(Math.min(top, yb / f.need) * 0.72), Y(Math.min(top, yb / f.need) * 0.72 * f.need)]
          : [bx, Math.min(y0 - 14, by + (near ? 52 : m ? 26 : 30))],
        loses
          ? [X(top * 0.6), (Z(f.need) + Z(slopeAt(f, top * 0.6))) / 2]
          : f.variant === "atLeast"
            ? [bx, Math.max(z1, Z(slopeAt(f, best!))) + (m ? 17 : 20)]
            : [(X(under) + x1) / 2 + 6, Z(f.need / 2)],
      ],
      read: {
        by: "x",
        y0: y2,
        y1,
        stops: xs.slice(1).map((x, i) => ({
          x: X(x),
          y: up(curveAt(f, x)),
          text: W.tr("read", {
            spend: about(x),
            back: about(curveAt(f, x)),
            low: about(f.band.low[i + 1]!),
            high: about(f.band.high[i + 1]!),
            unit,
            next: next(slopeAt(f, x)),
          }),
        })),
      },
      body: (
        <>
          <Axes {...{ x0: l, x1, y0, y1, X, Y }} ys={yTicks} fy={money} />
          {xTicks.map((v) => (
            <L key={v} x1={X(v)} y1={y1} x2={X(v)} y2={y0} />
          ))}
          {pays.length > 1 && (
            <P
              d={ribbon(
                pays.map((x) => [X(x), up(curveAt(f, x))] as const),
                pays.map((x) => [X(x), up(f.need * x)] as const),
              )}
              f={C.g[1]}
            />
          )}
          <Lost
            a={lost.map((x) => [X(x), up(curveAt(f, x))] as const)}
            b={lost.map((x) => [X(x), up(f.need * x)] as const)}
          />
          <g opacity={0.45}>
            <P
              d={ribbon(
                xs.map((x, i) => [X(x), up(f.band.high[i]!)] as const),
                xs.map((x, i) => [X(x), up(f.band.low[i]!)] as const),
              )}
              f={C.g[3]}
            />
          </g>
          <L
            x1={X(0)}
            y1={Y(0)}
            x2={X(Math.min(top, yb / f.need))}
            y2={Y(Math.min(yb, f.need * top))}
            c={C.bad}
            w={1.5}
            d="6 4"
          />
          {dots.map(([x, y], i) => (
            <circle
              key={i}
              cx={X(x)}
              cy={up(y)}
              r={m ? 2 : 2.6}
              fill={C.paper}
              stroke={C.ink2}
              strokeWidth={1.1}
            />
          ))}
          <P d={line(xs.map((x) => [X(x), up(curveAt(f, x))] as const))} s={C.ok} w={2.5} />
          {best !== null && (
            <>
              {f.variant !== "atLeast" && (
                <L x1={bx - tan} y1={by + dy} x2={bx + tan} y2={by - dy} c={C.ink} w={1.5} />
              )}
              <L x1={bx} y1={by} x2={bx} y2={y2} c={C.ink} d="3 3" />
              {f.best!.high > f.best!.low && (
                <L
                  x1={X(f.best!.low)}
                  y1={y0}
                  x2={X(Math.min(top, f.best!.high))}
                  y2={y0}
                  c={C.ok}
                  w={5}
                />
              )}
            </>
          )}
          <L x1={ux} y1={uy} x2={ux} y2={y2} c={C.ink2} d="3 3" />
          {best !== null && <Dot x={bx} y={by} f={C.ok} r={6.5} />}
          {loses ? <Ring x={ux} y={uy} /> : <Dot x={ux} y={uy} />}
          {best !== null && (
            <T
              x={flip ? bx + 16 : bx - 10}
              y={flip ? by + 32 : by - 12}
              a={flip ? "start" : "end"}
              c={C.ok}
              s={14}
              b
              halo
            >
              {bestWord}
            </T>
          )}
          <T
            x={ux + (ux + yw + 8 > x1 ? -4 : near ? 10 : 4)}
            y={Math.min(y0 - 8, uy + (near ? 30 : 25))}
            a={ux + yw + 8 > x1 ? "end" : "start"}
            c={C.ink}
            s={14}
            b
            halo
          >
            {W.tr("you")}
          </T>
          <T x={0} y={11} c={C.ink}>
            {W.tr("back")}
          </T>

          <Axes
            {...{ x0: l, x1, y0: y2, y1: z1, X, Y: Z }}
            xs={xTicks}
            ys={zTicks}
            fx={money}
            fy={fz}
          />
          {under > 0 && (
            <P
              d={ribbon(
                upTo(under).map(zc),
                upTo(under).map((x) => [X(x), Z(f.need)] as const),
              )}
              f={C.g[1]}
            />
          )}
          {f.variant !== "atLeast" && (
            <Lost
              a={upTo(top, under).map(zc)}
              b={upTo(top, under).map((x) => [X(x), Z(f.need)] as const)}
            />
          )}
          <L x1={l} y1={Z(f.need)} x2={x1} y2={Z(f.need)} c={C.bad} w={1.5} d="6 4" />
          <P d={line(xs.map(zc))} s={C.ok} w={2.25} />
          {best !== null && <Dot x={bx} y={Math.max(z1, Z(slopeAt(f, best)))} f={C.ok} r={5} />}
          <T
            x={x1 - 4}
            y={Z(f.need) + (f.variant === "atLeast" ? 16 : -7)}
            a="end"
            c={C.bad}
            b
            halo
          >
            {W.tr("needed", { amount: next(f.need) })}
          </T>
          <T x={x1 - 4} y={z1 - 6} a="end" c={C.ink} halo>
            {W.tr("nextBrings", { unit })}
          </T>
          <T x={x1} y={y2 + 37} a="end">
            {W.tr("axis")}
          </T>
        </>
      ),
    };
  };

  const how = loses
    ? ["how.dots", "how.line", "how.short"]
    : f.variant === "atLeast"
      ? ["how.dots", "how.step", "how.still"]
      : ["how.dots", "how.best", "how.past"];
  return (
    <FigureCard
      name={W.tr("nameOn", { platform: f.platforms[0]! })}
      title={W.rich(`title.${f.variant}`, {
        best: best === null ? "" : about(best),
        now: about(f.now_minor),
      })}
      label={W.tr("label")}
      draw={draw}
      how={how.map((k) => W.tr(k, { unit }))}
      source={W.tr("src", {
        days: f.days.length,
        platforms: new Intl.ListFormat(W.tag, { type: "conjunction" }).format(f.platforms),
      })}
      next={{
        href: "/simulate",
        label: W.tr(loses ? "next.loses" : f.variant === "right" ? "next.right" : "next.change"),
      }}
      table={{
        head: [
          W.tr("table.spend"),
          W.tr("table.back"),
          W.tr("table.low"),
          W.tr("table.high"),
          W.tr("nextBrings", { unit }),
        ],
        rows: xs
          .map((x, i) => [
            about(x),
            about(curveAt(f, x)),
            about(f.band.low[i]!),
            about(f.band.high[i]!),
            next(slopeAt(f, x)),
          ])
          .filter((_, i) => i > 0 && i % 6 === 0),
      }}
    />
  );
}

/** Where a function that starts at or above zero crosses it before `to`; `to` when it doesn't. */
function zeroOf(g: (x: number) => number, to: number): number {
  if (g(to) >= 0) return to;
  let lo = to * 1e-6;
  let hi = to;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (g(mid) >= 0) lo = mid;
    else hi = mid;
  }
  return lo;
}
