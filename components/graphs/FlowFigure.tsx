"use client";

// Where your money goes (specs/chart-screens/advanced/Flow.dc.html): one
// month's money from left to right. Where it came from, all of it at the stem,
// then what it was spent on and, in green, what is kept. A band's width is its
// amount. In a month that cost more than it sold, what was missing comes in
// first at the left, striped.

import type { FlowBand } from "../../lib/graphs/flow";
import type { Ready } from "../../lib/graphs/model";
import { minorUnitExponent, roundMinorTo } from "../../lib/core/money";
import { textWidth } from "../charts/useChartWidth";
import { C, P, R, T, useHatch } from "./draw";
import { FigureCard, type Drawn } from "./FigureCard";
import { useFigureWords } from "./words";

const n1 = (v: number) => Math.round(v * 10) / 10;
/** A band from one height to another, as wide at both ends. */
const band = (x0: number, a: number, x1: number, b: number, t: number): string => {
  const c = n1((x0 + x1) / 2);
  const [l, r, u, v] = [n1(x0), n1(x1), n1(a + t), n1(b + t)];
  return `M${l} ${n1(a)}C${c} ${n1(a)} ${c} ${n1(b)} ${r} ${n1(b)}L${r} ${v}C${c} ${v} ${c} ${u} ${l} ${u}Z`;
};
/** The top of such a band where it passes `x`. */
function topAt(x: number, x0: number, a: number, x1: number, b: number): number {
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 20; i++) {
    const t = (lo + hi) / 2;
    if (x0 * (1 - t) ** 3 + 1.5 * (x0 + x1) * t * (1 - t) + x1 * t ** 3 < x) lo = t;
    else hi = t;
  }
  return a + (b - a) * (3 * lo ** 2 - 2 * lo ** 3);
}

function Missing({ d }: { d: string }) {
  const hatch = useHatch();
  return (
    <>
      <P d={d} f={C.r[1]} />
      <P d={d} f={hatch} />
    </>
  );
}

/** A name that fits, cut with an ellipsis where it doesn't. */
function fit(text: string, room: number, px: number): string {
  if (textWidth([text], px) <= room) return text;
  const cs = [...text];
  while (cs.length > 1 && textWidth([`${cs.join("")}…`], px) > room) cs.pop();
  return `${cs.join("").trimEnd()}…`;
}

type Tone = "in" | "out" | "kept" | "missing";
interface Node {
  name: string;
  amount: string;
  minor: number;
  tone: Tone;
}
interface Placed extends Node {
  /** The top of the band at its own end, its thickness, and its label's middle. */
  y: number;
  t: number;
  mid: number;
}

/** One side, top to bottom: every band has at least its label's height to itself. */
function stack(nodes: readonly Node[], k: number, least: number, gap: number) {
  let y = 0;
  const at = nodes.map((n): Placed => {
    const t = n.minor * k;
    const slot = Math.max(t, least);
    const mid = y + slot / 2;
    y += slot + gap;
    return { ...n, y: mid - t / 2, t, mid };
  });
  return { at, h: y - gap };
}

export function FlowFigureView({ m: f }: { m: Ready<"flow"> }) {
  const W = useFigureWords("flow");
  const money = (v: number) => W.money(v, f.currency);
  const unit = 10 ** minorUnitExponent(f.currency);
  const loss = f.kept_minor < 0;
  const all = Math.max(f.sales_minor, f.costs_minor);
  const named = (b: FlowBand) => b.name ?? W.tr(`band.${b.code}`, { count: b.count ?? 0 });
  const node = (b: FlowBand, tone: Tone): Node => ({
    name: named(b),
    amount: money(b.amount_minor),
    minor: b.amount_minor,
    tone,
  });
  const left = f.sources.map((b) => node(b, "in"));
  if (loss) left.unshift(node({ code: "savings", amount_minor: -f.kept_minor }, "missing"));
  const right = f.costs.map((b) => node(b, "out"));
  if (f.kept_minor > 0) right.unshift(node({ code: "kept", amount_minor: f.kept_minor }, "kept"));
  const total = W.tr(loss ? "paid" : "sold", { amount: money(all) });
  /** What is kept is never said to be more than it is. */
  const share = (n: Node) =>
    W.pct(n.tone === "kept" ? Math.floor((n.minor * 100) / all) / 100 : n.minor / all);

  const draw = (w: number, m: boolean): Drawn => {
    const s = m ? 12 : 14;
    const px = m ? 6 : 7.1;
    const bar = m ? 8 : 12;
    const top = m ? 26 : 32;
    const k = (m ? 240 : 300) / all;
    const L = stack(left, k, m ? 32 : 38, m ? 8 : 14);
    const O = stack(right, k, m ? 31 : 21, m ? 6 : 12);
    const H = Math.max(L.h, O.h, all * k);
    const xm = m ? w * 0.38 : w * 0.4;
    // Names and amounts at the right, as wide as the longest pair needs.
    const pr = m ? 6.7 : px;
    const names = textWidth(
      right.map((n) => n.name),
      pr,
    );
    const figs = textWidth(
      right.map((n) => n.amount),
      px + 0.5,
    );
    const xz = m
      ? w - Math.min(w * 0.38, Math.max(names, figs) + bar + 11)
      : w - Math.min(w * 0.38, names + figs + 40);
    const room = m ? w - xz - bar - 6 : w - xz - bar - 10 - figs - 12;
    // The left side and the stem stand in the middle of the taller right one,
    // or as near it as leaves room over the stem for the total.
    const size = m ? 14 : 16;
    const long = textWidth([total], size * 0.56);
    const { leftTop, stem, said } = [1, 0.75, 0.5, 0.25, 0]
      .map((part) => {
        const leftTop = top + ((H - L.h) / 2) * part;
        const stem = top + ((H - all * k) / 2) * part;
        const spots = (["middle", "end"] as const).map((a) => {
          const x = a === "middle" ? xm + bar / 2 : xm + bar;
          const from = a === "middle" ? x - long / 2 : x - long;
          const roof = Math.min(
            stem,
            topAt(Math.max(bar, from), bar, leftTop + L.at[0]!.y, xm, stem),
            from + long > xm + bar
              ? topAt(Math.min(xz, from + long), xm + bar, stem, xz, top + O.at[0]!.y)
              : stem,
          );
          return { a, x, y: roof - 9, lift: stem - roof };
        });
        const said = spots[0]!.lift <= spots[1]!.lift + 2 ? spots[0]! : spots[1]!;
        return { leftTop, stem, said };
      })
      .find((p, i) => i === 4 || p.said.lift <= 12)!;
    const colour = (t: Tone) => (t === "kept" ? C.ok : t === "missing" ? C.bad : C.ink);
    let a = stem;
    let b = stem;
    const ins = L.at.map((n, i) => {
      const y = leftTop + n.y;
      const d = band(bar, y, xm, a, n.t);
      a += n.t;
      return { n, i, y, d };
    });
    const outs = O.at.map((n, i) => {
      const y = top + n.y;
      const d = band(xm + bar, b, xz, y, n.t);
      b += n.t;
      return { n, i, y, d };
    });
    const tints = [C.g[3], C.g[2], C.g[3], C.g[2]];
    const tx = bar + (m ? 6 : 12);
    const wide = xm - tx - 8;
    const mark = loss ? ins[0]! : outs[0]!;
    const own = ins.filter(({ n }) => n.tone === "in");
    /** Beside a band's amount, clear of its name. */
    const on = ({ n }: { n: Placed }) =>
      [tx + textWidth([n.amount], px) + 18, leftTop + n.mid + s - 3] as const;
    return {
      h: top + H + 8,
      marks: [
        own[0] ? on(own[0]) : on(mark),
        loss ? on(mark) : [xz - 28, mark.y + mark.n.t / 2],
        ...(f.by_product && own[1] ? [on(own[1])] : []),
      ],
      read: {
        by: "xy",
        y0: top + H,
        y1: top,
        stops: [
          ...ins.map(({ n }) => ({ x: bar / 2, y: leftTop + n.mid, n })),
          ...outs.map(({ n }) => ({ x: xz + bar / 2, y: top + n.mid, n })),
        ].map(({ x, y, n }) => ({
          x,
          y,
          text: W.tr("read", { name: n.name, amount: n.amount, share: share(n) }),
        })),
      },
      body: (
        <>
          {ins.map(({ n, i, d }) =>
            n.tone === "missing" ? (
              <Missing key={`i${i}`} d={d} />
            ) : (
              <g key={`i${i}`} fillOpacity={0.75}>
                <P d={d} f={tints[i % tints.length]!} />
              </g>
            ),
          )}
          {outs.map(({ n, i, d }) => (
            <g key={`o${i}`} fillOpacity={n.tone === "kept" ? 0.92 : 0.62}>
              <P d={d} f={n.tone === "kept" ? C.ok : C.soft} />
            </g>
          ))}
          {ins.map(({ n, i, y }) => (
            <g key={`l${i}`}>
              <R x={0} y={y} w={bar} h={Math.max(2, n.t)} f={colour(n.tone)} />
              <T
                x={tx}
                y={leftTop + n.mid - 3}
                c={colour(n.tone)}
                s={s}
                b
                halo={n.t < 2 * s + 5 || n.tone === "missing"}
              >
                {fit(n.name, wide, px)}
              </T>
              <T
                x={tx}
                y={leftTop + n.mid + s}
                c={colour(n.tone)}
                s={s}
                halo={n.t < 2 * s + 5 || n.tone === "missing"}
              >
                {n.amount}
              </T>
            </g>
          ))}
          <R x={xm} y={stem} w={bar} h={all * k} f={C.ink} />
          <T x={said.x} y={said.y} a={said.a} b c={C.ink} s={size} halo>
            {total}
          </T>
          {outs.map(({ n, i, y }) => {
            const c = colour(n.tone);
            const own = n.tone === "kept";
            const x = xz + bar + (m ? 6 : 10);
            const mid = top + n.mid;
            return (
              <g key={`r${i}`}>
                <R x={xz} y={y} w={bar} h={Math.max(2, n.t)} f={own ? C.ok : "var(--rule)"} />
                <T x={x} y={m ? mid - 3 : mid + 5} c={c} b={own} s={s}>
                  {fit(n.name, room, own ? pr + 0.4 : pr)}
                </T>
                <T x={m ? x : w} y={m ? mid + 12 : mid + 5} a={m ? "start" : "end"} c={c} b s={s}>
                  {n.amount}
                </T>
              </g>
            );
          })}
        </>
      ),
    };
  };

  const per = f.kept_per_100;
  const hundred = money(100 * unit);
  const title = loss
    ? // The next whole unit up: a loss is never said to be smaller than it is.
      W.rich("title.loss", { amount: money(roundMinorTo(-f.kept_minor, unit, "up")) })
    : f.kept_minor === 0
      ? W.rich("title.even")
      : !per
        ? W.rich("title.under", { part: money(unit), hundred })
        : f.currency === "EUR"
          ? W.rich("title.cents", { cents: per, one: money(unit) })
          : W.rich("title.share", { part: money(per * unit), hundred });
  const period =
    f.period.kind === "typical"
      ? W.tr("typical", { weeks: f.period.weeks })
      : new Date(`${f.period.from}T12:00:00Z`).toLocaleDateString(W.tag, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        });
  return (
    <FigureCard
      name={W.tr("name")}
      title={title}
      label={W.tr("label")}
      draw={draw}
      how={[
        W.tr("how.wide"),
        W.tr(loss ? "how.savings" : "how.kept"),
        ...(f.by_product ? [W.tr("how.products")] : []),
      ]}
      source={W.tr("src", {
        period: period.charAt(0).toLocaleUpperCase(W.tag) + period.slice(1),
        source: f.source,
        ads: f.ads_from.length > 0 ? f.ads_from.join(", ") : "none",
      })}
      next={
        loss
          ? { href: "/cash", label: W.tr("next.loss") }
          : { href: "/intake?ask=5.1", label: W.tr("next.kept") }
      }
      table={{
        head: ["name", "amount", "share"].map((h) => W.tr(`table.${h}`)),
        rows: [...left, ...right].map((n) => [n.name, n.amount, share(n)]),
      }}
    />
  );
}
