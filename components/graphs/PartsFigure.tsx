"use client";

// Sales, taken apart (specs/chart-screens/advanced/Parts.dc.html): one clock,
// four panels. What came in, the smooth line through it, the week's rhythm,
// and what is left, with the usual band and the days outside it ringed.

import type { Ready } from "../../lib/graphs/model";
import { addDays, weekdayOf } from "../../lib/graphs/maths";
import { niceTicks } from "../../lib/charts/ticks";
import { textWidth } from "../charts/useChartWidth";
import { C, Dot, L, P, Ring, T, lin, line, ribbon, type Pt } from "./draw";
import { FigureCard, type Drawn, type Stop } from "./FigureCard";
import { useFigureWords } from "./words";

/** Round values inside lo..hi, as many as `h` pixels hold without crowding. */
function ticksIn(lo: number, hi: number, h: number): number[] {
  for (let want = 4; want > 1; want--) {
    const t = niceTicks(lo, hi, want).filter((v) => v >= lo && v <= hi);
    if (t.length > 1 && ((t[1]! - t[0]!) / (hi - lo)) * h >= 16) return t;
  }
  return niceTicks(lo, hi, 2)
    .filter((v) => v >= lo && v <= hi)
    .slice(0, 1);
}

/** The runs of days with a value: a day not measured breaks the line. */
function runs(xs: readonly (number | null)[], at: (i: number, v: number) => Pt): Pt[][] {
  const out: Pt[][] = [[]];
  xs.forEach((v, i) => {
    if (v !== null) out.at(-1)!.push(at(i, v));
    else if (out.at(-1)!.length > 0) out.push([]);
  });
  return out.filter((r) => r.length > 0);
}

export function PartsFigureView({ m: f }: { m: Ready<"parts"> }) {
  const W = useFigureWords("parts");
  const money = (v: number) => W.money(v, f.currency);
  const signed = (v: number) => (v > 0 ? `+${money(v)}` : money(v));
  const n = f.sales.length;
  const day = (i: number) => addDays(f.from, i);
  const known = (xs: readonly (number | null)[]) => xs.filter((v): v is number => v !== null);
  const names = [W.tr("sales"), W.tr("growth"), W.tr("rhythm"), W.tr("surprises")];

  const top0 = Math.max(...known(f.sales));
  const low = Math.min(0, ...known(f.sales));
  const gLo = Math.min(...f.growth.map((v, i) => v - f.margin[i]!));
  const gHi = Math.max(...f.growth.map((v, i) => v + f.margin[i]!));
  // A flat line is drawn flat: the panel never zooms in on less than a fifth of its level.
  const room = Math.max(0, (0.2 * (gLo + gHi)) / 2 - (gHi - gLo)) / 2 + (gHi - gLo) * 0.08;
  const rh = known(f.rhythm);
  const su = known(f.surprise);
  const widest = Math.max(...f.band);
  const pad = (a: number, b: number): [number, number] => {
    const by = Math.max(1, b - a) * 0.08;
    return [a - by, b + by];
  };
  const ranges: [number, number][] = [
    [low, top0 * 1.04],
    [Math.max(0, gLo - room), gHi + room],
    pad(Math.min(0, ...rh), Math.max(0, ...rh)),
    pad(Math.min(-widest, ...su), Math.max(widest, ...su)),
  ];

  const draw = (w: number, m: boolean): Drawn => {
    const hs = m ? [88, 54, 44, 66] : [118, 74, 56, 88];
    const gap = m ? 26 : 18;
    const ticks = ranges.map(([a, b], i) => ticksIn(a, b, hs[i]!));
    const label = (i: number) => (i > 1 ? signed : money);
    const l =
      textWidth(
        ticks.flatMap((t, i) => t.map(label(i))),
        6.6,
      ) + 14;
    const x1 = m ? w - 8 : w - textWidth(names, 8) - 14;
    const X = lin(0, n - 1, l, x1);
    const tops: number[] = [];
    let y = m ? 20 : 10;
    for (const h of hs) {
      tops.push(y);
      y += h + gap;
    }
    const foot = y - gap;
    const Y = ranges.map(([a, b], i) => lin(a, b, tops[i]! + hs[i]!, tops[i]!));
    const [Y0, Y1, Y2, Y3] = Y as [typeof X, typeof X, typeof X, typeof X];
    const growth = (at: typeof X): Pt[] => f.growth.map((v, i) => [X(i), at(v)]);

    // The first of each month, and the first day where there is room for its month.
    const firsts = f.sales.flatMap((_, i) => (day(i).endsWith("-01") ? [i] : []));
    const months: number[] = [];
    let free = Number.NEGATIVE_INFINITY;
    for (const i of firsts) {
      const wide = textWidth([W.month(day(i))], 6.8);
      if (X(i) - wide / 2 < free || X(i) + wide / 2 > w) continue;
      months.push(i);
      free = X(i) + wide / 2 + 8;
    }
    const start = textWidth([W.month(f.from)], 6.8);
    const lead = months[0] === undefined || X(months[0]) - l > start * 1.5 + 8;

    // Mark 1 over the quietest stretch of the sales, mark 3 beside the furthest odd day.
    const calm = Array.from({ length: n }, (_, i) => i)
      .filter((i) => i > n * 0.3 && i < n * 0.8)
      .map((i) => ({ i, high: Math.max(...known(f.sales.slice(Math.max(0, i - 6), i + 7)), 0) }))
      .reduce((a, b) => (b.high < a.high ? b : a));
    const far = [...f.odd].sort((a, b) => Math.abs(f.surprise[b]!) - Math.abs(f.surprise[a]!))[0];
    const third: Pt =
      far === undefined
        ? [X(n * 0.7), Y3(widest) - 2]
        : [X(far) + (X(far) > (l + x1) / 2 ? -34 : 34), Y3(f.surprise[far]! * 0.7)];
    const second = Math.round(n * 0.33);

    return {
      h: foot + 26,
      marks: [
        [X(calm.i), Math.max(tops[0]! + 8, Y0(calm.high) - 18)],
        [X(second), Math.max(tops[1]! + 4, Y1(f.growth[second]! + f.margin[second]!) - 12)],
        third,
      ],
      read: {
        by: "x",
        y0: foot,
        y1: tops[0]!,
        stops: f.sales.flatMap((v, i): Stop[] =>
          v === null
            ? []
            : [
                {
                  x: X(i),
                  y: Y0(v),
                  text: W.tr("read", {
                    weekday: W.weekday(weekdayOf(day(i))),
                    day: W.day(day(i)),
                    sales: money(v),
                    usual: W.about(f.growth[i]! + f.rhythm[i]!, f.currency),
                  }),
                },
              ],
        ),
      },
      body: (
        <>
          {months.map((i) => (
            <L key={i} x1={X(i)} y1={tops[0]!} x2={X(i)} y2={foot} />
          ))}
          {ticks.map((t, p) =>
            t.map((v) => (
              <g key={`${p}|${v}`}>
                <L x1={l} y1={Y[p]!(v)} x2={x1} y2={Y[p]!(v)} />
                <L x1={l - 6} y1={Y[p]!(v)} x2={l} y2={Y[p]!(v)} c={C.ink2} />
                <T x={l - 9} y={Y[p]!(v) + 4} a="end">
                  {label(p)(v)}
                </T>
              </g>
            )),
          )}
          {runs(f.sales, (i, v) => [X(i), Y0(v)]).map((r, i) => (
            <g key={i}>
              <P
                d={ribbon(
                  r,
                  r.map(([x]) => [x, Y0(0)] as const),
                )}
                f={C.g[0]}
              />
              <P d={line(r)} s={C.ink} w={m ? 0.9 : 1.2} />
            </g>
          ))}
          <P d={line(growth(Y0))} s={C.ok} w={2.25} />
          <P
            d={ribbon(
              f.growth.map((v, i) => [X(i), Y1(v + f.margin[i]!)]),
              f.growth.map((v, i) => [X(i), Y1(Math.max(0, v - f.margin[i]!))]),
            )}
            f={C.g[2]}
          />
          <P d={line(growth(Y1))} s={C.ok} w={2.5} />
          <Dot x={X(n - 1)} y={Y1(f.growth[n - 1]!)} f={C.ok} r={5} />
          <L x1={l} y1={Y2(0)} x2={x1} y2={Y2(0)} c={C.ink2} />
          {runs(f.rhythm, (i, v) => [X(i), Y2(v)]).map((r, i) => (
            <P key={i} d={line(r)} s={C.ok} w={m ? 1 : 1.3} />
          ))}
          <P
            d={ribbon(
              f.band.map((v, i) => [X(i), Y3(v)]),
              f.band.map((v, i) => [X(i), Y3(-v)]),
            )}
            f={C.g[1]}
          />
          <L x1={l} y1={Y3(0)} x2={x1} y2={Y3(0)} c={C.ink2} />
          {f.surprise.map((v, i) =>
            v === null || v === 0 ? null : (
              <L
                key={i}
                x1={X(i)}
                y1={Y3(0)}
                x2={X(i)}
                y2={Y3(v)}
                c={!f.odd.includes(i) ? "var(--rule)" : v < 0 ? C.bad : C.ok}
                w={f.odd.includes(i) ? 2.2 : 1}
              />
            ),
          )}
          {f.odd.map((i) =>
            f.surprise[i]! < 0 ? (
              <Ring key={i} x={X(i)} y={Y3(f.surprise[i]!)} />
            ) : (
              <Dot key={i} x={X(i)} y={Y3(f.surprise[i]!)} f={C.ok} r={5} />
            ),
          )}
          {tops.map((t, i) => (
            <g key={i}>
              <L x1={l} y1={t} x2={l} y2={t + hs[i]!} c={C.ink2} />
              {m ? (
                <T x={l} y={t - 7} c={C.ink} b>
                  {names[i]}
                </T>
              ) : (
                <T x={x1 + 14} y={t + hs[i]! / 2 + 4} c={C.ink} s={13} b>
                  {names[i]}
                </T>
              )}
            </g>
          ))}
          <L x1={l} y1={foot} x2={x1} y2={foot} c={C.ink2} />
          {f.sales.map((_, i) =>
            weekdayOf(day(i)) === 0 ? (
              <L key={i} x1={X(i)} y1={foot} x2={X(i)} y2={foot + 3} c={C.ink2} />
            ) : null,
          )}
          {lead && !months.includes(0) && (
            <T x={l} y={foot + 19}>
              {W.month(f.from)}
            </T>
          )}
          {months.map((i) => (
            <g key={i}>
              <L x1={X(i)} y1={foot} x2={X(i)} y2={foot + 6} c={C.ink2} />
              <T x={X(i)} y={foot + 19} a={i === 0 ? "start" : "middle"}>
                {W.month(day(i))}
              </T>
            </g>
          ))}
        </>
      ),
    };
  };

  const c = f.change;
  const source = f.source_key ? W.tr(f.source_key) : f.source;
  // Whole weeks back from the last day, so each row's pieces add up to its sales.
  const rows: string[][] = [];
  for (let end = n; end > 0; end -= 7) {
    const from = Math.max(0, end - 7);
    const of = (xs: readonly (number | null)[]) =>
      xs.slice(from, end).reduce<number>((a, v, i) => a + (f.sales[from + i] === null ? 0 : v!), 0);
    rows.unshift([
      W.day(day(from)),
      ...[f.sales, f.growth].map((xs) => W.exact(of(xs), f.currency)),
      ...[f.rhythm, f.surprise].map((xs) => W.exact(of(xs), f.currency)),
    ]);
  }
  return (
    <FigureCard
      name={W.tr("name")}
      title={W.rich(`title.${f.verdict}`, {
        n: f.odd.length,
        pct: W.pct(Math.abs(c?.share ?? 0)),
      })}
      label={W.tr("label")}
      draw={draw}
      how={[W.tr("how.sales"), W.tr("how.growth"), W.tr("how.surprises")]}
      source={
        c
          ? W.tr("src.change", { n: f.days, source, low: W.pct(c.low), high: W.pct(c.high) })
          : W.tr("src.plain", { n: f.days, source })
      }
      next={
        f.odd.length > 0
          ? { href: "/watch", label: W.tr("next.some") }
          : { href: "/simulate", label: W.tr("next.none") }
      }
      table={{
        head: ["week", "sales", "growth", "rhythm", "surprises"].map((k) => W.tr(`table.${k}`)),
        rows,
      }}
    />
  );
}
