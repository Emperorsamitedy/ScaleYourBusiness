"use client";

// The best price of one product (specs/chart-screens/advanced/Price.dc.html):
// each month at one price as a small circle, the line of what people pay with
// its range, what one more sale brings in, and what one costs. Where the last
// two cross is the best price; the green block is what it keeps. Beside it, on
// the same price scale, the hill of what each price keeps. The line is whole
// where prices were tried and dashed beyond them.

import { niceTicks } from "../../lib/charts/ticks";
import type { Ready } from "../../lib/graphs/model";
import { keptAt, soldAt, soldRange } from "../../lib/graphs/price";
import { shortName } from "../../lib/graphs/product";
import { textWidth } from "../charts/useChartWidth";
import { Axes, C, Dot, L, P, R, T, lin, line, ribbon, type Pt } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

type Box = readonly [x: number, y: number, w: number, h: number];
const clash = (a: Box, b: Box) =>
  a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

export function PriceFigureView({ m: f }: { m: Ready<"price"> }) {
  const W = useFigureWords("price");
  const about = (v: number) => (v < 0 ? `−${W.about(-v, f.currency)}` : W.about(v, f.currency));
  const price = (v: number) => W.exact(v, f.currency);
  const { demand: q, now_minor: now, best_minor: best, verdict } = f;
  const sold = (p: number) => soldAt(q, p);
  const kept = (p: number) => keptAt(f, p);
  const cost = f.unit_minor / (1 - f.fee); // not money: a place on the axis
  const same = verdict === "right";
  const choke = q.a / q.d;
  const high = Math.max(f.tried.max_minor, best, now);
  const ps = niceTicks(0, Math.min(choke, Math.max(high * 1.45, cost * 1.1)), 4);
  const pTop = Math.max(ps.at(-1)!, high);
  const qs = niceTicks(
    0,
    Math.min(q.a, Math.max(...f.months.map((x) => x.units), sold(now), sold(best)) * 1.45),
    5,
  );
  const qTop = Math.max(qs.at(-1)!, ...f.months.map((x) => x.units));
  /** Evenly spaced prices from a to b. */
  const run = (a: number, b: number, n = 48) =>
    b <= a ? [] : Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const pLow = Math.max(0, (q.a - qTop) / q.d);
  const pHigh = Math.min(pTop, choke);
  const hill = run(Math.max(0, cost), pHigh, 60);
  const peak = Math.max(1, ...hill.map(kept), kept(best), kept(now));

  const draw = (w: number, m: boolean): Drawn => {
    const l = textWidth(ps.map(price), 6.6) + 14;
    const y1 = 24;
    const y0 = y1 + (m ? 270 : 360);
    const gap = m ? 14 : 34;
    const side = m ? 70 : Math.min(210, w * 0.26);
    const x1 = w - side - gap;
    const X = lin(0, qTop, l, x1);
    const Y = lin(0, pTop, y0, y1);
    const s0 = x1 + gap;
    const Z = lin(0, peak * 1.08, s0, w - (m ? 2 : 12));
    const clampX = (v: number) => Math.min(x1, Math.max(l, X(v)));
    const edge = (sign: 1 | -1): Pt[] =>
      run(0, pTop, 80).map((p) => [clampX(q.a - q.d * p + sign * soldRange(q, p)), Y(p)]);
    const paid = (a: number, b: number) =>
      line(run(Math.max(a, pLow), Math.min(b, pHigh), 1).map((p): Pt => [X(sold(p)), Y(p)]));
    const extra = (p: number) => (q.a - p * q.d) / 2;
    const extraLow = Math.max(0, (q.a - 2 * qTop) / q.d);
    const B: Pt = [X(sold(best)), Y(best)];
    const N: Pt = [X(sold(now)), Y(now)];

    const boxes: Box[] = [
      [B[0] - 8, B[1] - 8, 16, 16],
      [N[0] - 7, N[1] - 7, 14, 14],
    ];
    const dots = f.months.map((x): Box => [X(x.units) - 3, Y(x.price_minor) - 3, 6, 6]);
    // The line of what one more sale brings, as small boxes for the words to keep off.
    const extraLine = run(extraLow, Math.min(choke, pTop), 80).map((p): Box => [
      X(extra(p)) - 2,
      Y(p) - 2,
      4,
      4,
    ]);
    /** The first place that is free of that line and the months' circles too; else the first free of labels. */
    const place = (text: string, size: number, at: readonly Pt[]): Pt | null =>
      tryAt(text, size, at, [...dots, ...extraLine]) ??
      tryAt(text, size, at, dots) ??
      tryAt(text, size, at, []);
    const tryAt = (text: string, size: number, at: readonly Pt[], soft: readonly Box[]) => {
      const tw = textWidth([text], size * 0.56);
      for (const [x, y] of at) {
        const b: Box = [x, y - size + 1, tw, size + 3];
        if (x < l + 2 || x + tw > x1 + (m ? 10 : 24) || b[1] < y1 - 4 || y > y0 - 3) continue;
        if ([...boxes, ...soft].some((o) => clash(o, b))) continue;
        boxes.push(b);
        return [x, y] as const;
      }
      return null;
    };
    const wide = (text: string, size: number) => textWidth([text], size * 0.56);
    const bestText = W.tr(verdict === "stay" ? "maybe" : "best", { price: price(best) });
    const nowText = same ? W.tr("bestNow", { price: price(now) }) : W.tr("now");
    const r = m ? 10 : 20;
    const upper = best > now;
    const bestSpots = (text: string): Pt[] => [
      [B[0] + r, upper ? B[1] - 10 : B[1] + 21],
      [B[0] + 10, upper ? B[1] - 12 : B[1] + 24],
      [B[0] - wide(text, 14) - 12, upper ? B[1] - 10 : B[1] + 21],
      [x1 - wide(text, 14), upper ? B[1] - 10 : B[1] + 21],
      [l + 6, upper ? B[1] - 8 : B[1] + 18],
    ];
    // Where the word does not fit beside its price, the price alone names the dot.
    const bestAt = (same ? [] : [bestText, price(best)]).reduce<{ text: string; at: Pt } | null>(
      (done, text) => {
        const at = done ? null : place(text, 14, bestSpots(text));
        return at ? { text, at } : done;
      },
      null,
    );
    const nowAt = place(nowText, 14, [
      [N[0] + r / 2 + 3, upper ? N[1] + 19 : N[1] - 7],
      [N[0] + r / 2 + 3, N[1] - 6],
      [N[0] + r / 2 + 3, N[1] + 20],
      [N[0] - wide(nowText, 14) - 9, N[1] + 17],
      [N[0] - wide(nowText, 14) - 9, N[1] + 30],
      [N[0] + r / 2 + 14, N[1] - 6],
      [N[0] - wide(nowText, 14) - 12, N[1] - 8],
    ]);
    const costText = W.tr("cost");
    const costAt = place(costText, 12, [
      [x1 - wide(costText, 12) - 3, Y(cost) - 7],
      [x1 - wide(costText, 12) - 3, Y(cost) + 16],
      [l + 6, Y(cost) + 16],
    ]);
    const payText = W.tr("pay");
    const right = (p: number) => clampX(q.a - q.d * p + soldRange(q, p));
    const payAt = place(
      payText,
      12,
      [0.12, 0.2, 0.3, 0.45, 0.6, 0.75, 0.88].map((s): Pt => {
        const p = pHigh - (pHigh - Math.max(pLow, cost * 0.9)) * s;
        return [right(p) + 8, Y(p) + 2];
      }),
    );
    const extraText = W.tr(m ? "extraShort" : "extra");
    const extraAt = place(
      extraText,
      12,
      [0.12, 0.2, 0.3, 0.06].map((s): Pt => {
        const p = Math.max(extraLow, 0) + (Math.min(cost, pTop) - extraLow) * s;
        return [X(extra(p)) + 7, Y(p) + 4];
      }),
    );
    // The first tick's words start at the axis, so the first gap needs one and a half of them.
    const every = [4, 3, 2].map((n) => niceTicks(0, peak, n).filter((v) => v <= peak * 1.08));
    const zs = every.find(
      (ts) => ts.length > 1 && Z(ts[1]!) - Z(0) >= textWidth(ts.map(about), 6.6) * 1.5 + 8,
    ) ?? [0, every[0]!.at(-1)!];
    const hillPts = hill.map((p): Pt => [Z(Math.max(0, kept(p))), Y(p)]);
    const tried = (p: number) => p >= f.tried.min_minor - 1 && p <= f.tried.max_minor + 1;
    const keptText = W.tr("axis.kept");
    const keptFits = !m && textWidth([keptText], 6.6) <= side + gap - 6;
    const circle = [...f.months].sort((a, b) => a.price_minor - b.price_minor);
    // The reading help's first number stands beside a month, clear of every label.
    const beside = circle
      .flatMap((x) => [18, -18].map((d): Pt => [X(x.units) + d, Y(x.price_minor)]))
      .find(
        ([x, y]) =>
          x > l + 12 &&
          x < x1 - 12 &&
          ![...boxes, ...dots].some((o) => clash(o, [x - 11, y - 11, 22, 22])),
      );
    const inside = Y(Math.max(cost, 0)) - B[1];
    // The second one stands in the green block, clear of the labels too.
    const block = [0.3, 0.55, 0.75]
      .flatMap((down) =>
        [0.25, 0.5, 0.12, 0.75].map((along): Pt => [
          l + (B[0] - l) * along,
          B[1] + Math.max(14, inside * down),
        ]),
      )
      .find(([x, y]) => !boxes.some((o) => clash(o, [x - 12, y - 12, 24, 24])));

    return {
      h: y0 + 42,
      marks: [
        beside ?? [X(circle[0]!.units), Y(circle[0]!.price_minor) + 20],
        block ?? [l + (B[0] - l) * 0.25, B[1] + Math.max(14, inside * 0.3)],
        [Math.min(w - 12, Z(kept(best)) - (m ? 16 : 24)), B[1] + (upper || same ? -14 : 16)],
      ],
      read: {
        by: "xy",
        y0,
        y1,
        stops: [
          ...f.months.map((x) => ({
            x: X(x.units),
            y: Y(x.price_minor),
            text: W.tr("readMonth", {
              day: W.day(x.from),
              price: price(x.price_minor),
              units: W.count(x.units),
            }),
          })),
          {
            x: N[0],
            y: N[1],
            text: W.tr("readNow", {
              price: price(now),
              units: W.count(sold(now)),
              kept: about(kept(now)),
            }),
          },
          ...(same
            ? []
            : [
                {
                  x: B[0],
                  y: B[1],
                  text: W.tr("readBest", {
                    price: price(best),
                    units: W.count(sold(best)),
                    low: about(f.gain.low),
                    high: about(f.gain.high),
                  }),
                },
              ]),
        ],
      },
      body: (
        <>
          <Axes
            {...{ x0: l, x1, y0, y1, X, Y }}
            xs={m ? qs.filter((_, i) => i % 2 === 0) : qs}
            xm={qs}
            ys={ps}
            ym={ps.slice(1).map((v) => v - (ps[1]! - ps[0]!) / 2)}
            fx={(v) => W.count(v, Number.isInteger(v) ? 0 : 1)}
            fy={price}
          />
          <R x={l} y={B[1]} w={B[0] - l} h={Y(cost) - B[1]} f={C.g[1]} />
          <P d={ribbon(edge(1), edge(-1))} f={C.g[2]} />
          <R x={l} y={B[1]} w={B[0] - l} h={Y(cost) - B[1]} f={C.g[1]} o={0.35} />
          {!same && (
            <P
              d={line([
                [l, N[1]],
                [N[0], N[1]],
                [N[0], Y(Math.min(cost, now))],
              ])}
              s={C.ink2}
              w={1}
              dash="3 3"
            />
          )}
          <P d={paid(0, pTop)} s={C.ok} w={1.5} dash="5 5" />
          <P d={paid(f.tried.min_minor, f.tried.max_minor)} s={C.ok} w={2.5} />
          <P
            d={line([
              [X(Math.max(0, extra(pTop))), Y(Math.min(pTop, choke))],
              [X(extra(extraLow)), Y(extraLow)],
            ])}
            s={C.ink}
            w={1.75}
          />
          {cost <= pTop && <L x1={l} y1={Y(cost)} x2={x1} y2={Y(cost)} c={C.bad} w={1.75} />}
          {f.months.map((x) => (
            <circle
              key={x.from}
              cx={X(x.units)}
              cy={Y(x.price_minor)}
              r={m ? 2.4 : 3}
              fill={C.paper}
              stroke={C.ink2}
              strokeWidth={1.2}
            />
          ))}
          <L x1={l} y1={B[1]} x2={w} y2={B[1]} c={C.ink} d="3 3" />
          <L x1={B[0]} y1={B[1]} x2={B[0]} y2={y0} c={C.ink} d="3 3" />
          {!same && <L x1={l} y1={N[1]} x2={w} y2={N[1]} c={C.ink2} d="1.5 3" />}
          {f.edge === null && !same && cost <= pTop && <Dot x={B[0]} y={Y(cost)} r={4} />}
          <L x1={s0} y1={y1} x2={s0} y2={y0} c={C.ink2} />
          <L x1={s0} y1={y0} x2={w} y2={y0} c={C.ink2} />
          {!m &&
            zs.map((v) => (
              <g key={v}>
                <L x1={Z(v)} y1={y1} x2={Z(v)} y2={y0} />
                <L x1={Z(v)} y1={y0} x2={Z(v)} y2={y0 + 6} c={C.ink2} />
                <T
                  x={Z(v)}
                  y={y0 + 19}
                  a={v === 0 ? "start" : Z(v) > w - textWidth([about(v)], 3.3) ? "end" : "middle"}
                >
                  {about(v)}
                </T>
              </g>
            ))}
          {hillPts.length > 0 && (
            <>
              <P
                d={ribbon(
                  hillPts,
                  hillPts.map(([, y]) => [s0, y] as const),
                )}
                f={C.g[2]}
              />
              <P d={line(hillPts)} s={C.ok} w={1.5} dash="5 5" />
              <P d={line(hillPts.filter((_, i) => tried(hill[i]!)))} s={C.ok} w={2.5} />
            </>
          )}
          {!same && <Dot x={Z(Math.max(0, kept(now)))} y={N[1]} r={5} />}
          <Dot x={Z(Math.max(0, kept(best)))} y={B[1]} f={C.ok} r={6} />
          {!same && <Dot x={N[0]} y={N[1]} />}
          <Dot x={B[0]} y={B[1]} f={C.ok} r={6.5} />
          {payAt && (
            <T x={payAt[0]} y={payAt[1]} b c={C.ok} halo>
              {payText}
            </T>
          )}
          {extraAt && (
            <T x={extraAt[0]} y={extraAt[1]} c={C.ink} halo>
              {extraText}
            </T>
          )}
          {costAt && cost <= pTop && (
            <T x={costAt[0]} y={costAt[1]} b c={C.bad} halo>
              {costText}
            </T>
          )}
          {bestAt && (
            <T x={bestAt.at[0]} y={bestAt.at[1]} b s={14} c={C.ok} halo>
              {bestAt.text}
            </T>
          )}
          {nowAt && (
            <T x={nowAt[0]} y={nowAt[1]} b s={14} c={same ? C.ok : C.ink} halo>
              {nowText}
            </T>
          )}
          <T x={x1} y={y0 + 36} a="end">
            {W.tr("axis.sales")}
          </T>
          <T x={w} y={y0 + (m ? 19 : 36)} a="end">
            {keptFits ? keptText : W.tr("axis.keptShort")}
          </T>
          <T x={m ? 0 : l - 9} y={11} c={C.ink}>
            {W.tr("axis.price")}
          </T>
        </>
      ),
    };
  };

  const title = verdict === "raise" || verdict === "lower" ? (f.edge ?? verdict) : verdict;
  const tried = [...new Set(f.months.map((x) => x.price_minor))].sort((a, b) => a - b);
  const row = (word: string, p: number) => [
    word,
    price(p),
    W.count(sold(p)),
    about(kept(p)),
    p === best ? W.tr("table.range", { low: about(f.gain.low), high: about(f.gain.high) }) : "",
  ];
  return (
    <FigureCard
      name={W.tr("name", { name: shortName(f.name) })}
      title={W.rich(`title.${title}`, {
        best: price(best),
        now: price(now),
        gain: about(f.gain.mid),
      })}
      label={W.tr("label", { name: f.name })}
      draw={draw}
      how={[W.tr("how.circles"), W.tr("how.block"), W.tr(f.edge ? "how.hillEdge" : "how.hill")]}
      source={W.tr("src", { months: W.count(f.months.length), prices: W.count(f.tried.prices) })}
      next={{
        href: "/simulate?tab=pricing",
        label: W.tr(verdict === "raise" || verdict === "lower" ? "next.test" : "next.try"),
      }}
      table={{
        head: ["what", "price", "sales", "kept", "gain"].map((k) => W.tr(`table.${k}`)),
        rows: [
          row(W.tr("table.now"), now),
          ...(same ? [] : [row(W.tr("table.best"), best)]),
          ...tried.filter((p) => p !== now && p !== best).map((p) => row(W.tr("table.tried"), p)),
        ],
      }}
    />
  );
}
