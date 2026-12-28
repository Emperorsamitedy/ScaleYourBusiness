"use client";

// The profit map of one product (specs/chart-screens/advanced/Map.dc.html):
// price across, sales a month up, and the ground coloured by what the product
// makes there. Lines join places of equal profit, the bold one breaks even,
// and below it the ground is red and striped. The dot is now, its two arrows
// say what one sale more and one step of price more add, and the path is the
// months whose price and sales were both recorded.

import { minorUnitExponent } from "../../lib/core/money";
import { niceTicks } from "../../lib/charts/ticks";
import type { Ready } from "../../lib/graphs/model";
import { profitAt } from "../../lib/graphs/map";
import { shortName } from "../../lib/graphs/product";
import { textWidth } from "../charts/useChartWidth";
import { Axes, C, Dot, L, P, R, T, lin, line, useHatch, type Pt } from "./draw";
import { FigureCard, type Drawn, type Stop } from "./FigureCard";
import { useFigureWords } from "./words";

type Box = readonly [x: number, y: number, w: number, h: number];
const clash = (a: Box, b: Box) =>
  a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** Stripes over the ground that loses money. */
function Lost({ d }: { d: string }) {
  const hatch = useHatch();
  return (
    <g opacity={0.35}>
      <P d={d} f={hatch} />
    </g>
  );
}
/** A label standing on coloured ground, with that ground behind its letters. */
const On = ({ x, y, f, children }: { x: number; y: number; f: string; children: string }) => (
  <text
    x={x}
    y={y}
    fill={C.ink}
    fontSize={12}
    fontWeight={650}
    textAnchor="middle"
    stroke={f}
    strokeWidth={4}
    paintOrder="stroke"
    strokeLinejoin="round"
  >
    {children}
  </text>
);

export function MapFigureView({ m: f }: { m: Ready<"map"> }) {
  const W = useFigureWords("map");
  const money = (v: number) => W.money(v, f.currency);
  const price = (v: number) => W.exact(v, f.currency);
  const unit = 10 ** minorUnitExponent(f.currency);
  /** "+€58"; under ten of the currency, to the cent. */
  const signed = (v: number) =>
    `${v < 0 ? "−" : "+"}${Math.abs(v) < 10 * unit ? price(Math.abs(v)) : money(Math.abs(v))}`;
  const profit = (v: number) =>
    v < 0 ? `−${price(Math.round(-v / unit) * unit)}` : money(Math.round(v));
  const count = (n: number) => W.count(n, Number.isInteger(n) ? 0 : 1);

  const { fee, unit_minor: cost, bills_minor: bills } = f;
  const free = cost / (1 - fee);
  const lo = Math.max(
    0,
    Math.min(f.price_minor * 0.65, ...f.path.map((p) => p.price_minor * 0.96)), // not money: the axis's end
  );
  const hi = Math.max(
    f.price_minor * 1.35, // not money: the axis's end
    f.state === "never" ? free * 1.3 : 0,
    ...f.path.map((p) => p.price_minor * 1.06), // not money: the axis's end
  );
  const ys = niceTicks(
    0,
    Math.max(f.units * 1.9, (f.need ?? 0) * 1.25, ...f.path.map((p) => p.units * 1.15), 4),
    6,
  );
  const top = ys.at(-1)!;
  const best = profitAt(f, hi, top);
  const S = niceTicks(0, Math.max(best / 6, bills / 4, unit), 1).at(-1)!;

  // The reds share out the worst loss on the map, so a loss is never one dark sheet.
  const worst = -Math.min(profitAt(f, lo, top), profitAt(f, lo, 0), 0);
  const RS = Math.max(1, Math.ceil(worst / 3 / S)) * S;

  /** Where profit is `k`: from the ceiling down to the right, or, when more sales lose more, up to the ceiling. */
  const curve = (k: number): Pt[] => {
    const at = (p: number) => (k + bills) / (p * (1 - fee) - cost);
    const meets = ((k + bills) / top + cost) / (1 - fee);
    const N = 70;
    if (k >= -bills) {
      if (meets >= hi) return [];
      const a = Math.max(lo, meets);
      return Array.from({ length: N + 1 }, (_, i) => {
        const p = a + (hi - a) * (i / N) ** 2;
        return [p, i === 0 ? (meets >= lo ? top : at(p)) : Math.max(0, at(p))] as const;
      });
    }
    if (meets <= lo) return [];
    const b = Math.min(hi, meets);
    return Array.from({ length: N + 1 }, (_, i) => {
      const p = b - (b - lo) * (i / N) ** 2;
      return [p, i === 0 && meets <= hi ? top : Math.min(top, at(p))] as const;
    }).reverse();
  };

  const draw = (w: number, m: boolean): Drawn => {
    const l = Math.max(m ? 30 : 46, textWidth(ys.map(count), 6.6) + 14);
    const y1 = 24;
    const y0 = y1 + (m ? 270 : 380);
    const x1 = w - (m ? 4 : 10);
    const X = lin(lo, hi, l, x1);
    const Y = lin(0, top, y0, y1);
    const pts = (k: number): Pt[] => curve(k).map(([p, q]) => [X(p), Y(q)]);
    /** All the ground worth `k` or more. */
    const over = (k: number): string => {
      const c = pts(k);
      if (k >= -bills) return c.length === 0 ? "" : `${line([...c, [x1, y1], [c[0]![0], y1]])}Z`;
      return c.length === 0
        ? `${line([
            [l, y0],
            [l, y1],
            [x1, y1],
            [x1, y0],
          ])}Z`
        : `${line([[l, y0], ...c, ...(c.at(-1)![0] < x1 - 0.1 ? [[x1, y1] as const] : []), [x1, y0]])}Z`;
    };
    const even = pts(0);
    const lost =
      even.length === 0
        ? `${line([
            [l, y0],
            [l, y1],
            [x1, y1],
            [x1, y0],
          ])}Z`
        : `${line([[l, y0], [l, y1], ...even, [x1, y0]])}Z`;
    const grounds: [number, string][] = [
      [-2 * RS, C.r[1]],
      [-RS, C.r[0]],
      [0, C.g[0]],
      [S, C.g[1]],
      [2 * S, C.g[2]],
      [3 * S, C.g[3]],
      [4 * S, C.g[4]],
    ];
    const fine = Array.from({ length: 45 }, (_, i) => ((i - 12) * S) / 4)
      .concat(RS > S ? [-RS, -2 * RS].filter((k) => k < -3 * S) : [])
      .filter((k) => k !== 0);

    const px = X(f.price_minor);
    const py = Y(f.units);
    const reach = m ? 46 : 74;
    const up = Math.min(reach * 0.8, py - y1 - 26);
    const head = (x: number, y: number, dx: number, dy: number) =>
      `${line([
        [x + dx * 8, y + dy * 8],
        [x - dy * 4.5, y + dx * 4.5],
        [x + dy * 4.5, y - dx * 4.5],
      ])}Z`;

    const boxes: Box[] = [
      [px - 9, py - up - 10, 18, up + 20],
      [px - 9, py - 9, reach + 18, 18],
      ...f.path.map((p): Box => [X(p.price_minor) - 5, Y(p.units) - 5, 10, 10]),
    ];
    const free12 = (b: Box) =>
      b[0] >= l + 2 &&
      b[0] + b[2] <= x1 - 2 &&
      b[1] >= y1 + 1 &&
      b[1] + b[3] <= y0 - 1 &&
      !boxes.some((o) => clash(o, b));
    /** The first of the places that is free, kept for this label. */
    const place = (text: string, size: number, at: readonly (readonly [number, number])[]) => {
      const tw = textWidth([text], size * 0.56);
      for (const [x, y] of at) {
        const b: Box = [x, y - size + 1, tw, size + 3];
        if (free12(b)) {
          boxes.push(b);
          return { x, y, tw };
        }
      }
      return null;
    };
    const saleText = W.tr("arrow.sale", { n: W.count(1), adds: signed(f.sale_minor) });
    const priceText = W.tr("arrow.price", {
      step: price(f.step_minor),
      adds: signed(f.step_adds_minor),
    });
    const sw = textWidth([saleText], 7.3);
    const pw = textWidth([priceText], 7.3);
    const sale = place(saleText, 13, [
      [px + 11, py - up - 3],
      [px + 11, py - up + 8],
      [Math.min(x1 - sw - 4, px - sw / 2), py - up - 15],
      [px - sw - 11, py - up - 3],
    ]);
    const more = place(priceText, 13, [
      ...(m ? [] : [[px + reach + 14, py + 4] as const]),
      [px + 14, py + 23],
      [Math.min(px + 14, x1 - pw - 4), py + 23],
      [Math.min(px + 14, x1 - pw - 4), py - 14],
      ...[38, 52, 66].map((d) => [Math.min(px + 14, x1 - pw - 4), py + d] as const),
      [px - pw - 14, py + 5],
    ]);
    const evenText = W.tr("even");
    const ew = textWidth([evenText], 6.8);
    const evenAt = place(
      evenText,
      12,
      [0.88, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2]
        .flatMap((s) => {
          const p = lo + (hi - lo) * s;
          const q = bills / (p * (1 - fee) - cost);
          const steep = Math.abs(Y(bills / ((p + (hi - lo) * 0.05) * (1 - fee) - cost)) - Y(q));
          return p > free && q <= top
            ? [
                [X(p) - ew / 2, Y(q) + 20 + steep * 0.4] as const,
                [X(p) - ew / 2, Y(q) - 9 - steep] as const,
              ]
            : [];
        })
        .filter(([, y]) => Number.isFinite(y)),
    );
    // A profit line's own figure keeps further off: beside an arrow's it would read as its next line.
    if (more) boxes.push([more.x - 6, more.y - 28, more.tw + 12, 46]);
    if (sale) boxes.push([sale.x - 6, sale.y - 28, sale.tw + 12, 46]);
    const named = [S, 2 * S, 3 * S, 4 * S].flatMap((k, i) => {
      if (m && i % 2 === 1) return [];
      const text = `+${money(k)}`;
      const tw = textWidth([text], 6.8);
      for (const s of [0.91, 0.82, 0.72]) {
        const p = Math.min(lo + (hi - lo) * s, hi - ((tw / 2 + 5) / (x1 - l)) * (hi - lo));
        const q = (k + bills) / (p * (1 - fee) - cost);
        if (p <= free || q > top) continue;
        const spot = place(text, 12, [[X(p) - tw / 2, Y(q) + 4]]);
        if (spot) return [{ x: X(p), y: Y(q) + 4, text, f: C.g[Math.min(4, i + 1)]! }];
      }
      return [];
    });

    // Where the reading help points: the first free line of profit, and plain red ground.
    const spots = [0.78, 0.6, 0.9, 0.45, 0.3, 0.15].flatMap((a) =>
      [0.85, 0.7, 0.5, 0.3, 0.12].map((b) => [lo + (hi - lo) * a, top * b] as const),
    );
    const clear = ([p, q]: readonly [number, number]) =>
      !boxes.some((o) => clash(o, [X(p) - 12, Y(q) - 12, 24, 24]));
    const green = spots.find((s) => profitAt(f, s[0], s[1]) > S * 0.5 && clear(s));
    const red = [...spots]
      .reverse()
      .find((s) => profitAt(f, s[0], s[1]) < -bills * 0.15 && clear(s));
    const other = spots.find((s) => s !== red && clear(s));
    const at = (s: readonly [number, number] | undefined): Pt =>
      s ? [X(s[0]), Y(s[1])] : [x1 - 14, y0 - 14];
    const first = f.path[0];

    const xt = [7, 6, 5, 4, 3, 2]
      .map((n) =>
        niceTicks(lo, hi, n).filter(
          (v) => v >= lo && v <= hi && X(v) + textWidth([price(v)], 3.3) <= w,
        ),
      )
      .find(
        (ts, i) =>
          i === 5 || (ts.length > 1 && X(ts[1]!) - X(ts[0]!) >= textWidth(ts.map(price), 6.6) + 16),
      )!;
    const xStep = (xt[1] ?? 0) - (xt[0] ?? 0);
    const yStep = ys[1]! - ys[0]!;
    const spot = (p: number, q: number, text?: string): Stop => ({
      x: X(p),
      y: Y(q),
      text:
        text ??
        W.tr("read", {
          price: price(p),
          units: count(q),
          profit: profit(profitAt(f, p, q)),
        }),
    });
    return {
      h: y0 + 40,
      marks: [
        at(green ?? other),
        ...(anyRed ? [at(red)] : []),
        ...(first ? [[X(first.price_minor) - 13, Y(first.units) - 13] as const] : []),
      ],
      read: {
        by: "xy",
        y0,
        y1,
        stops: [
          ...f.path.map((p) =>
            spot(
              p.price_minor,
              p.units,
              W.tr("readMonth", {
                month: W.month(p.from, "long"),
                price: price(p.price_minor),
                units: count(p.units),
                profit: profit(profitAt(f, p.price_minor, p.units)),
              }),
            ),
          ),
          spot(f.price_minor, f.units),
          ...xt.map((p) => spot(p, f.units)),
          ...ys.filter((q) => q > 0).map((q) => spot(f.price_minor, q)),
        ],
      },
      body: (
        <>
          <R x={l} y={y1} w={x1 - l} h={y0 - y1} f={C.r[2]} />
          {grounds.map(([k, c]) => (
            <P key={k} d={over(k)} f={c} />
          ))}
          <Lost d={lost} />
          {fine.map((k) => {
            const strong = Math.abs(k % S) < S / 100;
            return (
              <P
                key={k}
                d={line(pts(k))}
                s={k < 0 ? C.bad : C.ok}
                w={strong ? 1 : 0.5}
                o={strong ? 0.75 : 0.32}
              />
            );
          })}
          <P d={line(even)} s={C.ink} w={2.5} />
          {f.path.length > 0 && (
            <>
              {[5, 1.75].map((width, i) => (
                <P
                  key={width}
                  d={line([...f.path.map((p): Pt => [X(p.price_minor), Y(p.units)]), [px, py]])}
                  s={i === 0 ? C.paper : C.ink}
                  w={width}
                />
              ))}
              {f.path.map((p) => (
                <circle
                  key={p.from}
                  cx={X(p.price_minor)}
                  cy={Y(p.units)}
                  r={3}
                  fill={C.paper}
                  stroke={C.ink}
                  strokeWidth={1.5}
                />
              ))}
            </>
          )}
          {named.map((n) => (
            <On key={n.text} x={n.x} y={n.y} f={n.f}>
              {n.text}
            </On>
          ))}
          <L x1={px} y1={py} x2={px + reach} y2={py} c={C.ink} w={2} />
          <P d={head(px + reach, py, 1, 0)} f={C.ink} />
          <L x1={px} y1={py} x2={px} y2={py - up} c={C.ink} w={2} />
          <P d={head(px, py - up, 0, -1)} f={C.ink} />
          <Dot x={px} y={py} r={7} />
          {sale && (
            <T x={sale.x} y={sale.y} b c={C.ink} s={13} halo>
              {saleText}
            </T>
          )}
          {more && (
            <T x={more.x} y={more.y} b c={C.ink} s={13} halo>
              {priceText}
            </T>
          )}
          {evenAt && even.length > 0 && (
            <T x={evenAt.x} y={evenAt.y} b c={C.ink} halo>
              {evenText}
            </T>
          )}
          <Axes
            {...{ x0: l, x1, y0, y1, X, Y }}
            xs={xt}
            xm={xt.flatMap((v) => [v - xStep / 2, v + xStep / 2]).filter((v) => v > lo && v < hi)}
            ys={m ? ys.filter((_, i) => i % 2 === 0) : ys}
            ym={ys.slice(1).map((v) => v - yStep / 2)}
            fx={price}
            fy={count}
            grid={false}
          />
          <T x={x1} y={y0 + 36} a="end">
            {W.tr("axis.price")}
          </T>
          <T x={m ? 0 : l - 9} y={11} c={C.ink}>
            {W.tr("axis.sales")}
          </T>
        </>
      ),
    };
  };

  const anyRed = profitAt(f, lo, top * 0.12) < 0 || profitAt(f, lo, top * 0.85) < 0;
  const row = (word: string, p: number, q: number) => [
    word,
    price(p),
    count(q),
    profit(profitAt(f, p, q)),
  ];
  return (
    <FigureCard
      name={W.tr("name", { name: shortName(f.name) })}
      title={W.rich(`title.${f.state}`, {
        profit:
          Math.abs(f.profit_minor) < unit
            ? price(Math.abs(f.profit_minor))
            : profit(Math.abs(f.profit_minor)),
        n: f.gap,
        price: price(f.price_minor),
        cost: price(f.price_minor - f.sale_minor),
      })}
      label={W.tr("label", { name: f.name })}
      draw={draw}
      how={[
        W.tr("how.lines"),
        ...(anyRed ? [W.tr("how.red")] : []),
        ...(f.path.length > 0 ? [W.tr("how.path")] : []),
      ]}
      source={[
        W.tr(f.measured ? "src.counted" : "src.told"),
        ...(f.products > 1 ? [W.tr("src.shared", { pct: W.pct(f.share) })] : []),
        ...(f.left_out ? [W.tr("src.left")] : []),
      ].join(W.tr("src.join"))}
      next={{ href: "/simulate?tab=pricing", label: W.tr("next") }}
      table={{
        head: ["what", "price", "sales", "profit"].map((k) => W.tr(`table.${k}`)),
        rows: [
          row(W.tr("table.now"), f.price_minor, f.units),
          row(W.tr("table.moreSale"), f.price_minor, f.units + 1),
          row(W.tr("table.morePrice"), f.price_minor + f.step_minor, f.units),
          ...(f.need === null ? [] : [row(W.tr("table.even"), f.price_minor, f.need)]),
          ...f.path.map((p) => row(W.month(p.from, "long"), p.price_minor, p.units)),
        ],
      }}
    />
  );
}
