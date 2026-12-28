"use client";

// How likely the goal is (specs/chart-screens/advanced/GoalChance.dc.html): the
// last four weeks as a month, week by week, the ways it could go to the
// deadline, the goal as a dashed line, and the ends turned on their side: the
// share that reaches it solid green, the share that falls short striped red.

import type { Ready } from "../../lib/graphs/model";
import { addDays, daysApart } from "../../lib/graphs/maths";
import { niceTicks } from "../../lib/charts/ticks";
import { textWidth } from "../charts/useChartWidth";
import { Axes, C, Dot, L, P, T, lin, line, ribbon, useHatch, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { rough, useFigureWords } from "./words";

const Q = { p5: 0, p20: 1, p38: 2, p50: 3, p62: 4, p80: 5, p95: 6 };

function Short({ d }: { d: string }) {
  const hatch = useHatch();
  return (
    <>
      <P d={d} f={C.r[0]} />
      <P d={d} f={hatch} />
    </>
  );
}

/** The part of a run of points with values from `lo` to `hi`, cut exactly at both. */
function between(
  side: readonly (readonly [number, number])[],
  lo: number,
  hi: number,
): (readonly [number, number])[] {
  const out: (readonly [number, number])[] = [];
  side.forEach(([v, k], i) => {
    const before = side[i - 1];
    if (before)
      for (const cut of [lo, hi])
        if (before[0] < cut && cut < v)
          out.push([cut, before[1] + ((k - before[1]) * (cut - before[0])) / (v - before[0])]);
    if (v >= lo && v <= hi) out.push([v, k]);
  });
  return out;
}

export function GoalFigureView({ m: f }: { m: Ready<"goal"> }) {
  const W = useFigureWords("goal");
  const amount = (v: number, how: "money" | "about") =>
    f.currency ? W[how](v, f.currency) : W.count(how === "about" ? Math.round(rough(v)) : v);
  const said = f.currency
    ? amount(f.target, "money")
    : W.tr(`amount.${f.metric === "sessions" ? "sessions" : "orders"}`, { count: f.target });
  const up = f.direction === "increase";
  const over = f.chance === null;
  const pct = (share: number) =>
    share > 0.99
      ? W.tr("over", { pct: W.pct(0.99) })
      : share < 0.01
        ? W.tr("under", { pct: W.pct(0.01) })
        : W.pct(share);
  // A share too small to see isn't pointed at.
  const seen = [true, (f.chance ?? 1) >= 0.01, (f.chance ?? 0) <= 0.99];
  const at = (day: string) => daysApart(f.from, day);
  const end = f.at.at(-1) ?? 0;
  const first = Math.min(-7, ...f.past.map((p) => at(p.day)));

  const all = [f.target, f.now, ...f.past.map((p) => p.v), ...f.bands.flat()];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const room = (hi - lo || f.target || 1) * 0.24;
  hi = Math.max(hi, f.target + room);
  lo = Math.max(0, Math.min(lo, f.target - room));
  const ticks = niceTicks(lo, hi, 5);

  const draw = (w: number, m: boolean): Drawn => {
    const l =
      textWidth(
        ticks.map((v) => amount(v, "money")),
        6.6,
      ) + 14;
    const reach = W.tr("reach");
    const fall = W.tr("fall");
    const shares = f.chance === null ? [] : [pct(f.chance), pct(1 - f.chance)];
    const dw = over ? 0 : m ? 40 : 78;
    const text = over || m ? 0 : Math.max(textWidth([reach, fall], 6.3), textWidth(shares, 11));
    const x1 = w - (over ? 14 : 6 + dw + (m ? 4 : 12 + text));
    const top = 26;
    const y0 = top + (m ? 210 : 300);
    const X = lin(first, Math.max(end, 1), l, x1);
    const Y = lin(ticks[0]!, ticks.at(-1)!, y0, top);
    const cut = (v: number) => Math.min(y0, Math.max(top, Y(v)));
    const edge = (i: number): Pt[] => f.at.map((d, k) => [X(d), Y(f.bands[i]![k]!)]);
    const area = (a: number, b: number) => ribbon(edge(a), edge(b));
    const ty = Y(f.target);

    // The ends on their side, cut at the goal.
    const side = f.ends ? f.ends.at.map((v, i) => [v, f.ends!.k[i]!] as const) : [];
    const part = (a: number, b: number) => {
      const pts = between(side, a, b);
      return pts.length < 2
        ? ""
        : ribbon(
            pts.map(([v, k]): Pt => [x1 + 6 + k * dw, cut(v)]),
            pts.map(([v]): Pt => [x1 + 6, cut(v)]),
          );
    };
    const above = part(f.target, Infinity);
    const below = part(-Infinity, f.target);

    // The goal's words go on whichever side of its line the past leaves free.
    const goalWord = W.tr("goal", { amount: said });
    const goalEnd = l + 8 + textWidth([goalWord], 7.4);
    const near = f.past.filter((p) => X(at(p.day)) <= goalEnd + 12).map((p) => Y(p.v));
    const free = (y: number) => Math.min(99, ...near.map((n) => Math.abs(n - y)));
    const goalY = free(ty - 13) >= free(ty + 14) ? ty - 8 : ty + 19;

    // Dates: today, the ends, then the first of each month where there is room.
    const words: { d: number; t: string }[] = [
      { d: 0, t: over ? W.day(f.from) : W.tr("today") },
      ...(over ? [] : [{ d: end, t: W.day(f.deadline) }]),
      { d: first, t: W.day(addDays(f.from, first)) },
    ];
    for (let d = first + 1; d < end; d++) {
      const day = addDays(f.from, d);
      if (!m && day.endsWith("-01")) words.push({ d, t: W.month(day) });
    }
    const placed: { d: number; t: string; a: "start" | "middle" | "end"; x: number; w: number }[] =
      [];
    for (const { d, t } of words) {
      const wide = textWidth([t], 6.6);
      const a = d === first ? "start" : d === Math.max(end, 0) ? "end" : "middle";
      const x = X(d) + (a === "start" ? wide / 2 : a === "end" ? -wide / 2 : 0);
      if (placed.every((p) => Math.abs(p.x - x) > (p.w + wide) / 2 + 10))
        placed.push({ d, t, a, x, w: wide });
    }

    const mid = Math.max(1, Math.round(f.at.length * 0.45));
    const good = up ? -1 : 1;
    const nowRoom = X(0) - l > 60;
    return {
      h: y0 + 26,
      marks: over
        ? [
            [X(first * 0.55), cut(f.past[Math.floor(f.past.length * 0.45)]?.v ?? f.now) - 16],
            [x1 - 24, ty],
          ]
        : (
            [
              [X(f.at[mid] ?? end), Math.max(top + 10, cut(f.bands[Q.p95]![mid] ?? f.now) - 13)],
              [x1 + 6 + dw * 0.3, Math.min(y0 - 12, Math.max(top + 12, ty + good * 22))],
              [x1 + 6 + dw * 0.3, Math.min(y0 - 12, Math.max(top + 12, ty - good * 22))],
            ] as Pt[]
          ).filter((_, i) => seen[i]),
      read: {
        by: "x",
        y0,
        y1: top,
        stops: [
          ...f.past.map((p) => ({
            x: X(at(p.day)),
            y: cut(p.v),
            text: W.tr("readPast", { day: W.day(p.day), amount: amount(p.v, "about") }),
          })),
          ...f.at.slice(1).map((d, i) => ({
            x: X(d),
            y: cut(f.bands[Q.p50]![i + 1]!),
            text: W.tr("read", {
              day: W.day(addDays(f.from, d)),
              middle: amount(f.bands[Q.p50]![i + 1]!, "about"),
              low: amount(f.bands[Q.p5]![i + 1]!, "about"),
              high: amount(f.bands[Q.p95]![i + 1]!, "about"),
            }),
          })),
        ],
      },
      body: (
        <>
          <Axes
            {...{ x0: l, x1, y0, y1: top, X, Y }}
            ys={m ? ticks.filter((_, i) => i % 2 === 0) : ticks}
            ym={ticks}
            fy={(v) => amount(v, "money")}
          />
          {!over && (
            <>
              <P d={area(Q.p5, Q.p95)} f={C.g[1]} />
              <P d={area(Q.p20, Q.p80)} f={C.g[2]} />
              <P d={area(Q.p38, Q.p62)} f={C.g[3]} />
              {f.paths
                .filter((_, i) => !m || i % 3 === 0)
                .map((p, i) => (
                  <P
                    key={i}
                    d={line(p.map((v, k): Pt => [X(f.at[k]!), cut(v)]))}
                    s={C.ok}
                    w={0.6}
                    o={0.35}
                  />
                ))}
              <P d={line(edge(Q.p50))} s={C.ink} w={2} dash="2 5" />
              <L x1={X(0)} y1={top} x2={X(0)} y2={y0} c={C.ink2} d="3 3" />
              <P d={up ? above : below} f={C.ok} />
              <Short d={up ? below : above} />
              <P d={line(side.map(([v, k]): Pt => [x1 + 6 + k * dw, cut(v)]))} s={C.ink} w={1.25} />
            </>
          )}
          <P d={line(f.past.map((p): Pt => [X(at(p.day)), Y(p.v)]))} s={C.ink} w={2.25} />
          <L x1={l} y1={ty} x2={over ? x1 : x1 + 6 + dw} y2={ty} c={C.ink} w={1.5} d="6 4" />
          <Dot x={X(0)} y={Y(f.now)} />
          {over && nowRoom && (
            <T
              x={X(0) - 9}
              y={Y(f.now) + (Y(f.now) > ty ? 20 : -11)}
              a="end"
              c={C.ink}
              s={13}
              b
              halo
            >
              {amount(f.now, "money")}
            </T>
          )}
          {!over && !m && (
            <>
              <T x={w} y={ty + (up ? -26 : 30)} a="end" c={C.ok} s={20} b>
                {shares[0]}
              </T>
              <T x={w} y={ty + (up ? -10 : 46)} a="end" c={C.ink}>
                {reach}
              </T>
              <T x={w} y={ty + (up ? 30 : -26)} a="end" c={C.bad} s={20} b>
                {shares[1]}
              </T>
              <T x={w} y={ty + (up ? 46 : -10)} a="end" c={C.ink}>
                {fall}
              </T>
            </>
          )}
          <T x={l + 8} y={goalY} c={C.ink} s={13} b halo>
            {goalWord}
          </T>
          <T x={0} y={12} c={C.ink}>
            {W.tr(`axis.${f.metric}`)}
          </T>
          {placed.map((p) => (
            <g key={p.d}>
              <L x1={X(p.d)} y1={y0} x2={X(p.d)} y2={y0 + 6} c={C.ink2} />
              <T x={X(p.d)} y={y0 + 19} a={p.a}>
                {p.t}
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
      title={W.rich(`title.${f.case}`, {
        target: said,
        day: W.longDay(f.deadline),
        now: amount(f.now, "money"),
        pct: f.chance === null ? "" : pct(f.chance),
      })}
      label={W.tr("label")}
      draw={draw}
      how={
        over
          ? [W.tr("how.line"), W.tr("how.goal")]
          : [W.tr("how.runs"), W.tr("how.reach"), W.tr("how.fall")].filter((_, i) => seen[i])
      }
      source={W.tr(over ? "src.over" : f.yearly ? "src.yearly" : "src.plain", {
        weeks: f.weeks_read,
        source: f.source,
      })}
      next={{
        href: "/progress",
        label: W.tr(over ? "next.over" : (f.chance ?? 0) >= 0.6 ? "next.likely" : "next.help"),
      }}
      table={{
        head: ["day", "low", "middle", "high"].map((k) => W.tr(`table.${k}`)),
        rows: [
          ...f.past.map((p) => [W.day(p.day), "", amount(p.v, "about"), ""]),
          ...f.at
            .slice(1)
            .map((d, i) => [
              W.day(addDays(f.from, d)),
              amount(f.bands[Q.p5]![i + 1]!, "about"),
              amount(f.bands[Q.p50]![i + 1]!, "about"),
              amount(f.bands[Q.p95]![i + 1]!, "about"),
            ]),
        ],
      }}
    />
  );
}
