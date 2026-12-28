"use client";

// Did the forecasts come true (specs/chart-screens/advanced/Track.dc.html): one
// row a forecast, all on one scale. The green band is the range Lex gave, its
// two edges the two ends; a dot in it landed where Lex said, a red ring didn't.

import type { Ready } from "../../lib/graphs/model";
import type { TrackDot } from "../../lib/graphs/track";
import { textWidth } from "../charts/useChartWidth";
import { C, Dot, L, P, R, Ring, T, lin, line, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

/** A row's name, cut to its room. */
function fit(s: string, room: number, px: number): string {
  if (textWidth([s], px) <= room) return s;
  let out = s;
  while (out.length > 1 && textWidth([`${out}…`], px) > room) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

export function TrackFigureView({ m: f }: { m: Ready<"track"> }) {
  const W = useFigureWords("track");
  const say = (d: TrackDot, v: number | string): string =>
    typeof v === "string"
      ? W.day(v)
      : d.unit === "money" && d.currency
        ? W.money(v, d.currency)
        : W.count(Math.round(v));
  const nameOf = (d: TrackDot, brief = false): string => {
    const day = W.day(d.day);
    if (d.kind === "stock_out") return W.tr("row.stock", { item: d.subject });
    if (d.kind === "cash_close") return W.tr("row.cash", { day });
    if (d.kind === "pipeline_close") return W.tr("row.deals", { day });
    const week = d.unit === "money" ? "sales" : d.metric.startsWith("orders") ? "orders" : "week";
    return W.tr(`row.${week}${brief ? "Short" : ""}`, { day });
  };
  const range = (d: TrackDot): string =>
    d.low === d.high ? say(d, d.low) : W.tr("range", { low: say(d, d.low), high: say(d, d.high) });
  // An item that outlasted the range was still there on the day it was counted.
  const came = (d: TrackDot): string =>
    d.actual === null
      ? W.tr(`word.${d.verdict}`)
      : d.kind === "stock_out" && d.verdict === "above"
        ? W.tr("still", { day: say(d, d.actual) })
        : say(d, d.actual);
  const names = f.dots.map((d) => nameOf(d));
  const inside = f.dots.filter((d) => d.verdict === "inside");

  const draw = (w: number, m: boolean): Drawn => {
    const px = m ? 6.5 : 7;
    const shown = m ? f.dots.map((d) => nameOf(d, true)) : names;
    // A dated name is never cut: without its day two weeks would read alike.
    const dated = shown.filter((_, i) => f.dots[i]!.kind !== "stock_out");
    const room = m
      ? Math.max(Math.min(128, w * 0.38), Math.min(w * 0.5, textWidth(dated, px)))
      : 230;
    const l = Math.min(room, textWidth(shown, px)) + 14;
    const x1 = w - (m ? 6 : 10);
    const rh = f.dots.length > 6 ? (m ? 25 : 28) : m ? 32 : 38;
    const top = m ? 26 : 30;
    const y0 = top + rh * f.dots.length + 4;
    const X = lin(-0.5, 1.5, l, x1);
    const yOf = (i: number) => top + rh * (i + 0.5);
    const said = W.tr(m ? "saidShort" : "said");
    const free = X(0) - X(-0.5) - 6;
    const lower = W.tr("lower");
    const higher = W.tr("higher");
    const sides = !m && textWidth([lower, higher], 6.6) < free;
    const firstOut = f.dots.findIndex((d) => d.verdict !== "inside");
    const marks: Pt[] = [];
    if (inside.length > 0) {
      const i = f.dots.indexOf(inside[0]!);
      // Beside the first dot in the band, on the side with more room.
      marks.push([X(inside[0]!.at) + (inside[0]!.at > 0.5 ? -24 : 24), yOf(i)]);
    }
    if (firstOut >= 0) {
      const d = f.dots[firstOut]!;
      marks.push([X(d.at) + (d.at > 0.5 ? -24 : 24), yOf(firstOut)]);
    }
    return {
      h: y0 + 6,
      marks,
      read: {
        by: "xy",
        y0,
        y1: top,
        stops: f.dots.map((d, i) => ({
          x: X(d.at),
          y: yOf(i),
          text: W.tr("read", { name: names[i]!, range: range(d), actual: came(d) }),
        })),
      },
      body: (
        <>
          <R x={X(0)} y={top - 4} w={X(1) - X(0)} h={y0 - top + 4} f={C.g[1]} />
          <R x={X(0.25)} y={top - 4} w={X(0.75) - X(0.25)} h={y0 - top + 4} f={C.g[2]} />
          <L x1={X(0)} y1={top - 4} x2={X(0)} y2={y0} c={C.ok} />
          <L x1={X(1)} y1={top - 4} x2={X(1)} y2={y0} c={C.ok} />
          <L x1={X(0.5)} y1={top - 4} x2={X(0.5)} y2={y0} c={C.ok} d="3 3" />
          <T x={X(0.5)} y={top - 12} a="middle" c={C.ink} b>
            {said}
          </T>
          {sides && (
            <>
              <T x={l} y={top - 12}>
                {lower}
              </T>
              <T x={x1} y={top - 12} a="end">
                {higher}
              </T>
            </>
          )}
          {f.dots.map((d, i) => {
            const y = yOf(i);
            const good = d.verdict === "inside";
            const tip = d.at > 0.5 ? 1 : -1;
            return (
              <g key={d.id}>
                <L x1={l} y1={y} x2={x1} y2={y} c={C.soft} />
                <L x1={X(0.5)} y1={y} x2={X(d.at)} y2={y} c={good ? C.ok : C.bad} w={2} />
                {d.far && (
                  <P
                    d={line([
                      [X(d.at) + tip * 9, y - 4],
                      [X(d.at) + tip * 13, y],
                      [X(d.at) + tip * 9, y + 4],
                    ])}
                    s={C.bad}
                    w={1.75}
                  />
                )}
                {good ? <Dot x={X(d.at)} y={y} f={C.ok} /> : <Ring x={X(d.at)} y={y} />}
                <T x={0} y={y + 4} c={C.ink} s={m ? 12 : 13}>
                  {fit(shown[i]!, l - 12, px)}
                </T>
              </g>
            );
          })}
          <L x1={l} y1={y0} x2={x1} y2={y0} c={C.ink2} />
        </>
      ),
    };
  };

  return (
    <FigureCard
      name={W.tr("name")}
      title={W.rich(`title.${f.case}`, { inside: f.inside, graded: f.graded })}
      label={W.tr("label")}
      draw={draw}
      how={[
        ...(inside.length > 0 ? [W.tr("how.inside")] : []),
        ...(inside.length < f.dots.length ? [W.tr("how.outside")] : []),
      ]}
      source={W.tr(f.graded > f.dots.length ? "src.newest" : "src.every", {
        shown: f.dots.length,
      })}
      next={{ href: "/history", label: W.tr("next") }}
      table={{
        head: ["name", "said", "came", "word"].map((k) => W.tr(`table.${k}`)),
        rows: [
          ...f.dots.map((d, i) => [names[i]!, range(d), came(d), W.tr(`word.${d.verdict}`)]),
          ...(f.cant_tell > 0 ? [[W.tr("cantTell", { count: f.cant_tell }), "", "", ""]] : []),
        ],
      }}
    />
  );
}
