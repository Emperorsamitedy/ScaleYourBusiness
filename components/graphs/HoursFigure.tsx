"use client";

// When customers buy (specs/chart-screens/advanced/Hours.dc.html): one hill a
// weekday by the business's own clock, the best hours in dark green, and each
// day's share of the week at the end of its line. Monday first everywhere.

import type { Ready } from "../../lib/graphs/model";
import { HOURS_FIGURE, hillOf, nameDay } from "../../lib/graphs/hours";
import { sum } from "../../lib/graphs/maths";
import { textWidth } from "../charts/useChartWidth";
import { C, L, P, R, T, lin, line, ribbon, steps, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const clock = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

export function HoursFigureView({ m: f }: { m: Ready<"hours"> }) {
  const W = useFigureWords("hours");
  const best = f.best;
  const hot = (d: number) => best?.days.includes(d) ?? false;
  const amount = (v: number) =>
    f.currency === null ? W.count(v, v < 10 ? 1 : 0) : W.about(v, f.currency);
  const at = steps(f.from, f.to, 0.25);
  const hills = f.week.map((day) => hillOf(day, at));
  const peak = Math.max(...hills.flat());
  const hour = (d: number, h: number) => f.week[d]![h - HOURS_FIGURE.first]!;
  const values = best
    ? {
        // Every sale, only when it is every sale.
        pct: W.pct(best.share < 1 ? Math.min(best.share, 0.99) : 1),
        from: clock(best.from),
        to: clock(best.to),
        d: `d${nameDay(best.days[0]!, best.from)}`,
        n: best.days.length,
        part: best.part ?? "",
        measure: f.measure,
      }
    : { measure: f.measure };
  const title = !best ? "even" : best.every ? "every" : best.days.length === 1 ? "one" : "some";

  const draw = (w: number, m: boolean): Drawn => {
    const days = WEEKDAYS.map((d) => W.weekday(d));
    const pct = f.shares.map((s) => W.pct(s));
    const l = textWidth(days, 7.6) + 12;
    const x1 = w - textWidth(pct, 7.8) - 14;
    const gap = m ? 32 : 40;
    const k = (m ? 78 : 104) / peak;
    const X = lin(f.from, f.to, l, x1);
    // Room for the highest hill, whichever line it stands on.
    const top = Math.max(
      m ? 44 : 50,
      ...hills.map((h, d) => Math.max(...h) * k - gap * d + (m ? 24 : 28)),
    );
    const base = (d: number) => top + gap * d;
    const foot = base(6);
    const curve = (d: number, a = f.from, b = f.to): Pt[] =>
      at.flatMap((h, i): Pt[] =>
        h >= a - 1e-9 && h <= b + 1e-9 ? [[X(h), base(d) - hills[d]![i]! * k]] : [],
      );
    const by = m ? 6 : 3;
    const marks = at.filter((h) => Number.isInteger(h) && h % by === 0);
    // Mark 1 on Monday's highest hill outside the best hours, so the two marks stand apart.
    const plain = at.filter((h) => !best || h < best.from - 1 || h > best.to + 1);
    const high = (h: number) => hills[0]![at.indexOf(h)]!;
    const first = plain.reduce((x, h) => (high(h) > high(x) ? h : x), plain[0]!);
    const lastHot = best?.days.at(-1);
    const mid = best ? (best.from + best.to) / 2 : 0;
    const share: Pt = [w - 12, base(0) - 24];
    return {
      h: foot + 28,
      marks: [
        [X(first), base(0) - high(first) * k - 14],
        ...(best && lastHot !== undefined ? [[X(mid), base(lastHot) - 13] as const] : []),
        share,
      ],
      read: {
        by: "xy",
        y0: foot,
        y1: 0,
        stops: WEEKDAYS.flatMap((d) =>
          steps(f.from, f.to - 1, 1).map((h) => ({
            x: X(h + 0.5),
            y: base(d) - hills[d]![Math.round((h + 0.5 - f.from) * 4)]! * k,
            text: W.tr(`read.${f.measure}`, {
              day: W.weekday(nameDay(d, h), "long"),
              from: clock(h),
              to: clock(h + 1),
              amount: amount(hour(d, h)),
            }),
          })),
        ),
      },
      body: (
        <>
          {marks.map((h) => (
            <L key={h} x1={X(h)} y1={14} x2={X(h)} y2={foot} />
          ))}
          {best && (
            <R x={X(best.from)} y={8} w={X(best.to) - X(best.from)} h={foot - 8} f={C.inset} />
          )}
          {WEEKDAYS.map((d) => {
            const c = curve(d);
            const block = best ? curve(d, best.from, best.to) : [];
            const flat = (p: readonly Pt[]) => p.map(([x]) => [x, base(d)] as const);
            return (
              <g key={d}>
                <g fillOpacity={0.9}>
                  <P d={ribbon(c, flat(c))} f={C.g[1]} />
                  {block.length > 0 && (
                    <P d={ribbon(block, flat(block))} f={hot(d) ? C.ok : C.g[3]} />
                  )}
                </g>
                <P d={line(c)} s={C.paper} w={3.5} />
                <P d={line(c)} s={C.ink} w={1.5} />
                <L x1={l} y1={base(d)} x2={x1} y2={base(d)} c={C.ink2} />
                <T
                  x={l - 9}
                  y={base(d) + 1}
                  a="end"
                  c={C.ink}
                  s={13}
                  b={hot(d) && title !== "every"}
                >
                  {days[d]}
                </T>
                <T x={w} y={base(d) + 1} a="end" c={C.ink} s={13} b={hot(d) && title !== "every"}>
                  {pct[d]}
                </T>
              </g>
            );
          })}
          {steps(f.from, f.to, 1).map((h) => (
            <L key={h} x1={X(h)} y1={foot} x2={X(h)} y2={foot + 3} c={C.ink2} />
          ))}
          {marks.map((h) => (
            <g key={h}>
              <L x1={X(h)} y1={foot} x2={X(h)} y2={foot + 6} c={C.ink2} />
              <T x={X(h)} y={foot + 20} a={h === f.from ? "start" : h === f.to ? "end" : "middle"}>
                {clock(h)}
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
      title={W.rich(`title.${title}`, values)}
      label={W.tr("label")}
      draw={draw}
      how={["hill", ...(best ? ["best"] : []), "share"].map((h) => W.tr(`how.${h}`))}
      source={W.tr("src", { measure: f.measure, source: f.source, n: f.weeks })}
      next={
        best
          ? { href: "/content", label: W.tr("next.best") }
          : { href: "/hours", label: W.tr("next.even") }
      }
      table={{
        head: ["day", "share", "usual", "peak"].map((h) => W.tr(`table.${h}`)),
        rows: WEEKDAYS.map((d) => {
          const day = f.week[d]!;
          const most = day.indexOf(Math.max(...day));
          return [
            W.weekday(d, "long"),
            W.pct(f.shares[d]!),
            amount(sum(day)),
            day[most]! > 0 ? clock(HOURS_FIGURE.first + most) : "",
          ];
        }),
      }}
    />
  );
}
