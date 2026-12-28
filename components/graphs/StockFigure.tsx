"use client";

// When it runs out (specs/chart-screens/advanced/Stock.dc.html): the counts so
// far, the many ways the stock could go from the last one, the days it could
// run out striped red along the foot, and the last day to order with the
// supplier's delivery time as a pale block after it.

import type { Ready } from "../../lib/graphs/model";
import { addDays, daysApart } from "../../lib/graphs/maths";
import { niceTicks } from "../../lib/charts/ticks";
import { textWidth } from "../charts/useChartWidth";
import { Axes, C, Dot, L, P, R, Ring, T, lin, line, ribbon, useHatch, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

const Q = { p5: 0, p20: 1, p38: 2, p50: 3, p62: 4, p80: 5, p95: 6 };
/** A long name kept to its first words. */
const short = (s: string, n: number): string => {
  if (s.length <= n) return s;
  const head = s.slice(0, n - 1);
  const word = head.lastIndexOf(" ");
  return `${(word > n / 2 ? head.slice(0, word) : head).replace(/[\s,;:.(-]+$/u, "")}…`;
};

/** A run up to the day it reaches nothing. */
const upTo = (p: readonly number[]): readonly number[] => {
  const end = p.findIndex((v) => v <= 0);
  return end < 0 ? p : p.slice(0, end + 1);
};

function Stripes({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  const hatch = useHatch();
  return (
    <>
      <R x={x1} y={y - 7} w={x2 - x1} h={7} f={C.r[0]} />
      <R x={x1} y={y - 7} w={x2 - x1} h={7} f={hatch} />
      <L x1={x1} y1={y - 7} x2={x2} y2={y - 7} c={C.bad} w={1.5} />
    </>
  );
}

export function StockFigureView({ m: f }: { m: Ready<"stock"> }) {
  const W = useFigureWords("stock");
  const n = (v: number) => W.count(Math.round(v));
  const at = (day: string) => daysApart(f.from, day);
  const band = (i: number) => f.bands[i]!;
  const days = band(0).map((_, d) => d);
  const counts = f.past.flat();
  // With no earlier count to draw, a little room before the first one.
  const first = Math.min(-Math.max(2, Math.round(f.ahead * 0.16)), ...counts.map((c) => at(c.day)));
  const ticks = niceTicks(0, Math.max(1, f.on_hand, ...counts.map((c) => c.units)), 5).filter(
    Number.isInteger,
  );
  const now = at(f.today);
  const order = f.lead ? at(f.lead.order_by) : null;
  const dated = f.case === "by";

  const draw = (w: number, m: boolean): Drawn => {
    const l = Math.max(m ? 30 : 44, textWidth(ticks.map(n), 6.6) + 14);
    const x1 = w - (m ? 6 : 14);
    const top = 26;
    const y0 = top + (m ? 226 : 316);
    const X = lin(first, f.ahead, l, x1);
    // The words on the order line keep a strip of their own above the highest figure.
    const Y = lin(0, ticks.at(-1)!, y0, top + 38);
    const edge = (i: number): Pt[] => days.map((d) => [X(d), Y(band(i)[d]!)]);
    const between = (a: number, b: number) => ribbon(edge(a), edge(b));
    const gone = band(Q.p50).findIndex((v) => v <= 0);
    const middle = edge(Q.p50).slice(0, gone < 0 ? undefined : gone + 1);

    // A rise between two counts a day apart is a delivery: drawn as the step it was.
    const lines = f.past.map((seg): Pt[] =>
      seg.flatMap((c, i): Pt[] => {
        const before = seg[i - 1];
        const here: Pt = [X(at(c.day)), Y(c.units)];
        return before && c.units > before.units ? [[here[0], Y(before.units)], here] : [here];
      }),
    );
    const outA = f.out ? X(at(f.out.first)) : 0;
    const outB = f.out ? (f.out.last ? Math.min(x1, X(at(f.out.last) + 1)) : x1) : 0;
    const outWord = W.tr("out");
    const outHalf = textWidth([outWord], 7.4) / 2;
    const outX = Math.min(x1 - outHalf, Math.max(l + outHalf, (outA + outB) / 2));

    const countWord =
      f.from === f.today
        ? W.tr("countToday", { units: n(f.on_hand) })
        : W.tr("countOn", { units: n(f.on_hand), day: W.day(f.from) });
    const countNeeds = textWidth([countWord], 7.4) + 10;
    const cy = Y(f.on_hand);

    const ox = order === null ? 0 : X(order);
    // At the right of its dot, and past the order line where that would cross it.
    const countAfter = ox > X(0) && ox < X(0) + countNeeds ? ox + 7 : X(0) + 10;
    const countLeft = X(0) - l > countNeeds || countAfter + countNeeds - 10 > w;
    const orderWord = W.tr(dated ? "orderBy" : "orderToday", {
      day: f.lead ? W.day(f.lead.order_by) : "",
    });
    const arrive = f.lead ? W.tr("arrive", { days: Math.ceil(f.lead.days) }) : "";
    const wide = Math.max(textWidth([orderWord], 7.4), textWidth([arrive], 6.6));
    const right = ox + 7 + wide <= x1;
    const countBox: Pt = countLeft ? [X(0) - countNeeds, X(0)] : [X(0), X(0) + countNeeds];
    const orderBox: Pt = right ? [ox, ox + wide + 12] : [ox - wide - 12, ox];
    const meet = f.lead !== null && countBox[0] < orderBox[1] && orderBox[0] < countBox[1];
    // Under the line that comes down to it, or beside a count that stands alone.
    const joined = (f.past.at(-1)?.length ?? 0) > 1;
    const countAt = countLeft ? cy + (joined ? 20 : 4) : cy - 8;
    const block = f.lead ? Math.min(x1, X(at(f.lead.arrives))) : 0;

    // Dates under the axis: today, the ends, then whole weeks where there is room.
    const dateW = textWidth([W.day(addDays(f.from, 0)), W.day(addDays(f.from, f.ahead))], 6.6);
    const placed: { d: number; x: number; a: "start" | "middle" | "end" }[] = [];
    const put = (d: number) => {
      const a = d === first ? "start" : d === f.ahead ? "end" : "middle";
      const mid = X(d) + (a === "start" ? dateW / 2 : a === "end" ? -dateW / 2 : 0);
      if (placed.every((p) => Math.abs(p.x - mid) > dateW + 10)) placed.push({ d, x: mid, a });
    };
    [now, first, f.ahead].forEach(put);
    if (!m) for (let k = 1; k * 7 < f.ahead - first; k++) [now + k * 7, now - k * 7].forEach(put);
    const dates = placed.filter((p) => p.d >= first && p.d <= f.ahead);
    const weeks = [];
    for (let d = now % 7; d <= f.ahead; d += 7) if (d >= first) weeks.push(d);
    for (let d = (now % 7) - 7; d >= first; d -= 7) weeks.push(d);

    // The words marks keep off: what runs out, the count, and those on the order line.
    const countX = countLeft ? X(0) - 10 : countAfter;
    const countY = Math.max(countAt, top + (meet ? 50 : 12));
    const from = countLeft ? countX - countNeeds + 10 : countX;
    const words = [
      ...(f.out ? [[outX - outHalf, outX + outHalf, y0 - 28, y0 - 11] as const] : []),
      [from, from + countNeeds - 10, countY - 13, countY + 4] as const,
      ...(f.lead ? [[orderBox[0], orderBox[1], top, top + 36] as const] : []),
    ];
    const free = ([x, y]: Pt, near: readonly Pt[] = []) =>
      words.every(([a, b, c, d]) => x + 13 < a || x - 13 > b || y + 13 < c || y - 13 > d) &&
      near.every(([a, b]) => Math.hypot(x - a, y - b) > 26);
    const until = gone < 0 ? f.ahead : gone;
    const onBand = [0.4, 0.68, 0.55, 0.3, 0.2].map((part): Pt => {
      const d = Math.max(1, Math.round(until * part));
      return [X(d), Math.max(top + 14, Y(band(Q.p80)[d]!) - 10)];
    });
    const marks: Pt[] = [
      onBand.find((p) => (!f.lead || Math.abs(p[0] - ox) >= 26) && free(p)) ?? onBand[0]!,
    ];
    if (f.lead) {
      // On the order line, or in the pale block when the line says to order today.
      const x = dated ? ox : (ox + block) / 2;
      const ys = [...(dated ? [y0 - 34] : [(top + y0) / 2]), top + 56, top + 74];
      marks.push([x, ys.find((y) => free([x, y], marks)) ?? top + 56]);
    }
    if (f.out) {
      const after = Math.max(outB, outX + outHalf) + 16;
      marks.push(after <= w - 12 ? [after, y0 - 19] : [outX + outHalf - 8, y0 - 40]);
    }
    if (!f.out && !f.lead)
      marks.push([X(f.ahead * 0.8), Y(band(Q.p50)[Math.round(f.ahead * 0.8)]!)]);

    return {
      h: y0 + 26,
      marks,
      read: {
        by: "x",
        y0,
        y1: top,
        stops: [
          ...counts
            .filter((c) => c.day < f.from)
            .map((c) => ({
              x: X(at(c.day)),
              y: Y(c.units),
              text: W.tr("readPast", { day: W.day(c.day), units: n(c.units) }),
            })),
          ...days.map((d) => ({
            x: X(d),
            y: Y(band(Q.p50)[d]!),
            text:
              d === 0
                ? W.tr("readPast", { day: W.day(f.from), units: n(f.on_hand) })
                : W.tr("read", {
                    day: W.day(addDays(f.from, d)),
                    middle: n(band(Q.p50)[d]!),
                    low: n(band(Q.p5)[d]!),
                    high: n(band(Q.p95)[d]!),
                  }),
          })),
        ],
      },
      body: (
        <>
          {f.lead && <R x={ox} y={top} w={block - ox} h={y0 - top} f={C.inset} />}
          <Axes
            {...{ x0: l, x1, y0, y1: top, X, Y }}
            ys={m ? ticks.filter((_, i) => i % 2 === 0) : ticks}
            ym={ticks}
            fy={n}
          />
          <P d={between(Q.p5, Q.p95)} f={C.g[1]} />
          <P d={between(Q.p20, Q.p80)} f={C.g[2]} />
          <P d={between(Q.p38, Q.p62)} f={C.g[3]} />
          {f.paths
            .filter((_, i) => !m || i % 2 === 0)
            .map((p, i) => (
              <P key={i} d={line(upTo(p).map((v, d) => [X(d), Y(v)]))} s={C.ok} w={0.6} o={0.35} />
            ))}
          <P d={line(middle)} s={C.ink} w={2} dash="2 5" />
          {now > 0 && <L x1={X(now)} y1={top} x2={X(now)} y2={y0} c={C.ink2} d="3 3" />}
          {lines.map((pts, i) =>
            pts.length > 1 ? (
              <P key={i} d={line(pts)} s={C.ink} w={2.25} />
            ) : (
              <Dot key={i} x={pts[0]![0]} y={pts[0]![1]} r={4.5} />
            ),
          )}
          {f.out && <Stripes x1={outA} x2={outB} y={y0} />}
          {f.lead && (
            <>
              <L x1={ox} y1={top} x2={ox} y2={y0} c={C.ink} w={1.5} />
              <Ring x={ox} y={y0} />
              <T
                x={ox + (right ? 7 : -7)}
                y={top + 15}
                a={right ? "start" : "end"}
                c={C.ink}
                s={13}
                b
                halo
              >
                {orderWord}
              </T>
              <T x={ox + (right ? 7 : -7)} y={top + 31} a={right ? "start" : "end"} halo>
                {arrive}
              </T>
            </>
          )}
          <Dot x={X(0)} y={cy} />
          <T x={countX} y={countY} a={countLeft ? "end" : "start"} c={C.ink} s={13} b halo>
            {countWord}
          </T>
          {f.out && (
            <T x={outX} y={y0 - 15} a="middle" c={C.bad} s={13} b halo>
              {outWord}
            </T>
          )}
          <T x={0} y={12} c={C.ink}>
            {W.tr("shelf")}
          </T>
          {weeks.map((d) => (
            <L key={d} x1={X(d)} y1={y0} x2={X(d)} y2={y0 + 3} c={C.ink2} />
          ))}
          {dates.map(({ d, a }) => (
            <g key={d}>
              <L x1={X(d)} y1={y0} x2={X(d)} y2={y0 + 6} c={C.ink2} />
              <T x={X(d)} y={y0 + 19} a={a}>
                {W.day(addDays(f.from, d))}
              </T>
            </g>
          ))}
        </>
      ),
    };
  };

  const item = short(f.item, 28);
  const how = [W.tr("how.bands")];
  if (f.lead) how.push(W.tr(dated ? "how.order" : "how.block"));
  if (f.out) how.push(W.tr("how.out"));
  else if (!f.lead) how.push(W.tr("how.middle"));
  return (
    <FigureCard
      name={W.tr("name", { item: short(f.item, 28) })}
      title={W.rich(`title.${f.case}`, {
        item,
        day: W.longDay(
          f.case === "no_lead" ? (f.out?.first ?? f.today) : (f.lead?.order_by ?? f.today),
        ),
        months: f.months,
      })}
      label={W.tr("label", { item: f.item })}
      draw={draw}
      how={how}
      source={W.tr(f.lead ? "src" : "srcNoLead", { source: f.source })}
      next={
        f.case === "no_lead"
          ? { href: "/intake?ask=1.4.1.3", label: W.tr("next.no_lead") }
          : { href: "/stock", label: W.tr(f.case === "easy" ? "next.easy" : "next.order") }
      }
      table={{
        head: ["day", "low", "middle", "high"].map((k) => W.tr(`table.${k}`)),
        rows: days
          .filter((d) => d % (f.ahead > 30 ? 7 : 1) === 0)
          .map((d) => [
            W.day(addDays(f.from, d)),
            n(band(Q.p5)[d]!),
            n(band(Q.p50)[d]!),
            n(band(Q.p95)[d]!),
          ]),
      }}
    />
  );
}
