"use client";

// What moves your profit (specs/chart-screens/advanced/Moves.dc.html): this
// month's profit as a line down the middle, and for each of the five things it
// is made of a bar each way: ten per cent in your favour in green, ten per
// cent against you in red stripes. The longest bar is on top.

import { niceTicks } from "../../lib/charts/ticks";
import { minorUnitExponent } from "../../lib/core/money";
import type { Ready } from "../../lib/graphs/model";
import { MOVES_FIGURE } from "../../lib/graphs/moves";
import { textWidth } from "../charts/useChartWidth";
import { C, L, R, T, lin, useHatch } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

function Against({ x, y, w, h, o }: { x: number; y: number; w: number; h: number; o: number }) {
  const hatch = useHatch();
  return (
    <>
      <R {...{ x, y, w, h }} f={C.r[0]} />
      <R {...{ x, y, w, h, o }} f={hatch} />
      <R {...{ x, y, w, h }} f="none" s={C.bad} />
    </>
  );
}

export function MovesFigureView({ m: f }: { m: Ready<"moves"> }) {
  const W = useFigureWords("moves");
  const money = (v: number) => W.money(v, f.currency);
  const small = 10 * 10 ** minorUnitExponent(f.currency);
  const amount = (v: number) =>
    Math.abs(v) < small ? W.exact(Math.abs(v), f.currency) : money(Math.abs(v));
  const signed = (v: number) => `${v < 0 ? "−" : "+"}${amount(v)}`;
  const { now_minor: now, rows } = f;
  const first = rows[0]!;
  const by = W.pct(MOVES_FIGURE.by);
  const size = (r: (typeof rows)[number]) => Math.abs(r.more_minor);
  const name = (r: (typeof rows)[number]) => W.tr(`rows.${r.key}`);

  const draw = (w: number, m: boolean): Drawn => {
    const l = m ? 0 : Math.min(w * 0.34, textWidth(rows.map(name), 7.5) + 18);
    const x1 = w - (m ? 0 : 4);
    const rh = m ? 52 : 50;
    const top = m ? 34 : 38;
    const y0 = top + rh * rows.length;
    const h = m ? 22 : 30;
    const room =
      textWidth(
        rows.flatMap((r) => [signed(size(r)), signed(-size(r))]),
        7.6,
      ) + 14;
    const mid = (l + x1) / 2;
    const half = (x1 - l) / 2 - room;
    const X = lin(now - size(first), now + size(first), mid - half, mid + half);
    const a = now - (size(first) * (mid - l)) / half;
    const b = now + (size(first) * (x1 - mid)) / half;
    const labels = (ts: number[]) => textWidth(ts.map(money), 6.6) + 16;
    // As many round amounts as fit side by side.
    const ticks = [6, 5, 4, 3, 2, 1]
      .map((n) => niceTicks(a, b, n).filter((v) => v >= a && v <= b))
      .find((ts, i) => ts.length <= 1 || i === 5 || X(ts[1]!) - X(ts[0]!) >= labels(ts))!;
    const y = (i: number) => top + rh * i + (m ? 20 : 9);
    const nowText = W.tr("now", { profit: money(now) });
    const nw = textWidth([nowText], 7.4) / 2;
    return {
      h: y0 + 40,
      marks: [
        [X(now) + (m ? 22 : 26), y(0) + h / 2],
        [X(now) - (m ? 22 : 26), y(0) + h / 2],
      ],
      read: {
        by: "xy",
        y0,
        y1: top,
        stops: rows.map((r, i) => ({
          x: X(now),
          y: y(i) + h / 2,
          text: W.tr("read", {
            what: name(r),
            by,
            more: signed(r.more_minor),
            less: signed(-r.more_minor),
          }),
        })),
      },
      body: (
        <>
          {ticks.map((v) => {
            const tw = textWidth([money(v)], 6.6) / 2;
            return (
              <g key={v}>
                <L x1={X(v)} y1={top - 6} x2={X(v)} y2={y0} />
                <L x1={X(v)} y1={y0} x2={X(v)} y2={y0 + 6} c={C.ink2} />
                {X(v) - tw >= l && X(v) + tw <= x1 && (
                  <T x={X(v)} y={y0 + 19} a="middle">
                    {money(v)}
                  </T>
                )}
              </g>
            );
          })}
          <L x1={l} y1={y0} x2={x1} y2={y0} c={C.ink2} />
          {rows.map((r, i) => {
            const good = X(now + size(r));
            const bad = X(now - size(r));
            const big = i === 0;
            return (
              <g key={r.key}>
                <Against x={bad} y={y(i)} w={X(now) - bad} h={h} o={big ? 1 : 0.55} />
                <R x={X(now)} y={y(i)} w={good - X(now)} h={h} f={big ? C.ok : C.g[3]} />
                <T x={bad - 7} y={y(i) + h / 2 + 4} a="end" c={C.bad} b={big} s={13} halo>
                  {signed(-size(r))}
                </T>
                <T x={good + 7} y={y(i) + h / 2 + 4} c={C.ok} b={big} s={13} halo>
                  {signed(size(r))}
                </T>
                <T x={0} y={m ? y(i) - 6 : y(i) + h / 2 + 5} c={C.ink} b={big} s={m ? 13 : 14} halo>
                  {name(r)}
                </T>
              </g>
            );
          })}
          <L x1={X(now)} y1={top - 6} x2={X(now)} y2={y0} c={C.ink} w={2} />
          <T x={Math.min(x1 - nw, Math.max(nw, X(now)))} y={top - 13} a="middle" c={C.ink} b s={13}>
            {nowText}
          </T>
          <T x={x1} y={y0 + 36} a="end">
            {W.tr("axis")}
          </T>
        </>
      ),
    };
  };

  return (
    <FigureCard
      name={W.tr("name")}
      title={W.rich(`${now < 0 ? "loss" : "title"}.${first.key}`, {
        by,
        adds: amount(first.more_minor),
        lost: money(Math.abs(now)),
      })}
      label={W.tr("label", { by })}
      draw={draw}
      how={[W.tr("how.good", { by }), W.tr("how.bad", { by })]}
      source={[W.tr("src"), ...(f.left_out ? [W.tr("left")] : [])].join(W.tr("join"))}
      next={{
        href: first.key === "price" ? "/simulate?tab=pricing" : "/simulate",
        label: W.tr("next"),
      }}
      table={{
        head: [W.tr("table.what"), W.tr("table.more", { by }), W.tr("table.less", { by })],
        rows: rows.map((r) => [name(r), signed(r.more_minor), signed(-r.more_minor)]),
      }}
    />
  );
}
