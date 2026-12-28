"use client";

// Cash ahead (specs/chart-screens/advanced/Cash.dc.html): the bands of a
// thousand runs, some of the runs as hairlines, the owner's line, where the
// runs end turned on its side, and under it the chance of being short each day.

import type { Ready } from "../../lib/graphs/model";
import { addDays } from "../../lib/graphs/maths";
import { niceTicks } from "../../lib/charts/ticks";
import { textWidth } from "../charts/useChartWidth";
import { Axes, C, L, P, Ring, T, lin, line, ribbon, useHatch, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { CHANCE_EDGE, chanceOf, useFigureWords } from "./words";

const Q = { p5: 0, p10: 1, p25: 2, p40: 3, p50: 4, p60: 5, p75: 6, p90: 7, p95: 8 };

function Short({ pts, y }: { pts: readonly Pt[]; y: number }) {
  const hatch = useHatch();
  const d = ribbon(
    pts,
    pts.map(([x]) => [x, y] as const),
  );
  return (
    <>
      <P d={d} f={C.r[1]} />
      <P d={d} f={hatch} />
      <P d={line(pts)} s={C.bad} w={1.75} />
    </>
  );
}

export function CashFigureView({ m: f }: { m: Ready<"cash"> }) {
  const W = useFigureWords("cash");
  const money = (v: number) => W.money(v, f.currency);
  const about = (v: number) => W.about(v, f.currency);
  const chance = (share: number) => {
    const edge = chanceOf(share);
    return edge === null
      ? W.pct(share)
      : W.tr(edge, { pct: W.pct(CHANCE_EDGE[edge === "over" ? "most" : "least"]) });
  };
  const clearOver = chanceOf(f.clear) === "over";
  const band = (i: number) => f.bands[i]!;
  const days = band(0).map((_, d) => d);
  const end = days.length - 1;
  const short = f.worst.share >= 0.05;
  const ticks = niceTicks(
    Math.min(0, f.line.minor, ...band(Q.p5)),
    Math.max(f.line.minor, ...band(Q.p95)),
    5,
  );

  const draw = (w: number, m: boolean): Drawn => {
    const l = textWidth(ticks.map(money), 6.6) + 14;
    const dr = m ? 52 : 74 + textWidth([about(band(Q.p90)[end]!), about(band(Q.p50)[end]!)], 7.4);
    const x1 = w - dr;
    const top = 10;
    const y0 = top + (m ? 210 : 300);
    const X = lin(0, end, l, x1);
    const Y = lin(ticks[0]!, ticks.at(-1)!, y0, top);
    const edge = (i: number): Pt[] => days.map((d) => [X(d), Y(band(i)[d]!)]);
    const between = (a: number, b: number) => ribbon(edge(a), edge(b));
    const dw = m ? 30 : 58;
    const side: Pt[] = f.ends.at.map((v, i) => [x1 + 6 + f.ends.k[i]! * dw, Y(v)]);
    const h2 = m ? 40 : 54;
    const y2 = y0 + (m ? 22 : 26) + h2;
    const most = Math.max(0.1, Math.ceil(Math.max(...f.under) * 10) / 10);
    const Z = lin(0, most, y2, y2 - h2);
    const step = m ? 45 : 15;
    const dates = days.filter((d) => d % step === 0 && end - d > step * 0.6).concat(end);
    const shown = f.paths.filter((_, i) => !m || i % 3 === 0);
    const low = f.worst.day;
    const lineY = Y(f.line.minor);
    // The three ends' words keep a line's room between them, however close the ends are.
    const mid = Y(band(Q.p50)[end]!);
    const ends = [
      Math.min(Y(band(Q.p90)[end]!), mid - 32),
      mid,
      Math.max(Y(band(Q.p10)[end]!), mid + 32),
    ];
    const shift = Math.max(0, top + 8 - ends[0]!) - Math.max(0, ends[2]! + 18 - y0);
    return {
      h: y2 + 26,
      marks: [
        [X(end * 0.62), Y(band(Q.p75)[Math.round(end * 0.62)]!) + 2],
        [X(low), Y(band(Q.p10)[low]!) + (m ? 20 : 24)],
        [X(low), Z(Math.min(most, f.under[low]!)) - (m ? 10 : 12)],
      ],
      read: {
        by: "x",
        y0: y2,
        y1: top,
        stops: days.map((d) => ({
          x: X(d),
          y: Y(band(Q.p50)[d]!),
          text: W.tr("read", {
            day: W.day(addDays(f.from, d)),
            middle: about(band(Q.p50)[d]!),
            low: about(band(Q.p10)[d]!),
            high: about(band(Q.p90)[d]!),
            chance: chance(f.under[d]!),
          }),
        })),
      },
      body: (
        <>
          <Axes
            {...{ x0: l, x1, y0, y1: top, X, Y }}
            ys={m ? ticks.filter((_, i) => i % 2 === 0) : ticks}
            ym={ticks}
            fy={money}
          />
          <P d={between(Q.p5, Q.p95)} f={C.g[0]} />
          <P d={between(Q.p10, Q.p90)} f={C.g[1]} />
          <P d={between(Q.p25, Q.p75)} f={C.g[2]} />
          <P d={between(Q.p40, Q.p60)} f={C.g[3]} />
          {shown.map((p, i) => (
            <P
              key={i}
              d={line(p.map((v, d) => [X(d), Math.min(y0, Math.max(top, Y(v)))]))}
              s={C.ok}
              w={0.6}
              o={0.34}
            />
          ))}
          <P d={line(edge(Q.p50))} s={C.ink} w={2.25} />
          <L x1={l} y1={lineY} x2={x1} y2={lineY} c={C.bad} w={1.5} d="6 4" />
          <Ring x={X(low)} y={Y(band(Q.p10)[low]!)} />
          <T
            x={x1 - 4}
            y={lineY > y0 - 18 ? lineY - 7 : lineY + (m ? 15 : 16)}
            a="end"
            c={C.bad}
            b
            halo
          >
            {f.line.kind === "buffer"
              ? W.tr("line", { amount: money(f.line.minor) })
              : W.tr("zero")}
          </T>
          <P
            d={ribbon(
              side,
              side.map(([, y]) => [x1 + 6, y] as const),
            )}
            f={C.g[2]}
          />
          <P d={line(side)} s={C.ok} w={1.5} />
          {(
            [
              [Q.p90, "good"],
              [Q.p50, "middle"],
              [Q.p10, "slow"],
            ] as const
          ).map(([i, word], n) => {
            const v = band(i)[end]!;
            const at = ends[n]! + shift;
            return (
              <g key={word}>
                <L x1={x1 + 6} y1={Y(v)} x2={x1 + 6 + dw + (m ? 0 : 4)} y2={Y(v)} c={C.ink2} />
                {!m && (
                  <>
                    <T x={x1 + dw + 14} y={at + 4} c={C.ink} s={13} b={i === Q.p50}>
                      {about(v)}
                    </T>
                    <T x={x1 + dw + 14} y={at + 18}>
                      {W.tr(word)}
                    </T>
                  </>
                )}
              </g>
            );
          })}
          <L x1={l} y1={y2} x2={x1} y2={y2} c={C.ink2} />
          <L x1={l} y1={y2 - h2} x2={l} y2={y2} c={C.ink2} />
          <L x1={l} y1={Z(most / 2)} x2={x1} y2={Z(most / 2)} />
          <T x={l - 9} y={y2 + 4} a="end">
            {W.pct(0)}
          </T>
          <T x={l - 9} y={y2 - h2 + 8} a="end">
            {W.pct(most)}
          </T>
          <Short pts={days.map((d) => [X(d), Z(Math.min(most, f.under[d]!))])} y={y2} />
          <T x={x1 - 4} y={y2 - h2 + 4} a="end" halo>
            {W.tr("under")}
          </T>
          {dates.map((d) => (
            <g key={d}>
              <L x1={X(d)} y1={y2} x2={X(d)} y2={y2 + 6} c={C.ink2} />
              <T x={X(d)} y={y2 + 19} a={d === 0 ? "start" : d === end ? "end" : "middle"}>
                {W.day(addDays(f.from, d))}
              </T>
            </g>
          ))}
        </>
      ),
    };
  };

  return (
    <FigureCard
      name={W.tr("name")}
      title={
        short
          ? W.rich(f.worst.share >= 0.95 ? "title.sure" : "title.short", {
              pct: W.pct(f.worst.share),
              week: W.longDay(f.worst.week),
            })
          : W.rich(
              `title.${f.line.kind === "buffer" ? "clear" : "clearZero"}${clearOver ? "Over" : ""}`,
              {
                pct: W.pct(clearOver ? CHANCE_EDGE.most : f.clear),
                amount: money(f.line.minor),
              },
            )
      }
      label={W.tr("label")}
      draw={draw}
      how={[W.tr("how.bands"), W.tr("how.ring"), W.tr("how.strip")]}
      source={W.tr("src", { runs: W.count(f.runs), source: f.source })}
      next={{
        href: short ? "/cash" : "/simulate",
        label: W.tr(short ? "next.short" : "next.clear"),
      }}
      table={{
        head: ["day", "slow", "middle", "good", "chance"].map((k) => W.tr(`table.${k}`)),
        rows: days
          .filter((d) => d % 7 === 0)
          .map((d) => [
            W.day(addDays(f.from, d)),
            about(band(Q.p10)[d]!),
            about(band(Q.p50)[d]!),
            about(band(Q.p90)[d]!),
            chance(f.under[d]!),
          ]),
      }}
    />
  );
}
