"use client";

// The pen the figures are drawn with: hairline grids, long and short ticks,
// 2px lines, dots ringed in paper, stripes for money lost. One unit is one
// pixel, so text stays its real size at every width. Colours are the sheet's
// own (app/graphs.css); green is money kept or likely, red is money lost, and
// red never stands alone: it is striped, ringed or named.

import { createContext, useContext, useId, type ReactNode } from "react";

export const C = {
  paper: "var(--paper)",
  inset: "var(--inset)",
  hair: "var(--fg-hair)",
  soft: "var(--rule-soft)",
  ink: "var(--sheet-ink)",
  ink2: "var(--sheet-ink-2)",
  ok: "var(--ok)",
  bad: "var(--alarm)",
  /** Green from pale to deep: the darker, the more likely or the more money. */
  g: ["var(--fg-1)", "var(--fg-2)", "var(--fg-3)", "var(--fg-4)", "var(--fg-5)", "var(--ok)"],
  r: ["var(--fr-1)", "var(--fr-2)", "var(--fr-3)"],
} as const;

export type Pt = readonly [number, number];
const q = (n: number) => Math.round(n * 10) / 10;

/** A straight scale: a..b onto p..q. */
export const lin =
  (a: number, b: number, p: number, r: number) =>
  (v: number): number =>
    b === a ? p : p + ((v - a) / (b - a)) * (r - p);
export const steps = (a: number, b: number, by: number): number[] => {
  const out: number[] = [];
  if (!(by > 0)) return out;
  for (let v = a; v <= b + by * 1e-6; v += by) out.push(Number(v.toFixed(6)));
  return out;
};
/** A path through the points, and a filled ribbon between two edges. */
export const line = (a: readonly Pt[]): string =>
  a.length === 0 ? "" : `M${a.map(([x, y]) => `${q(x)} ${q(y)}`).join("L")}`;
export const ribbon = (a: readonly Pt[], b: readonly Pt[]): string =>
  `${line(a)}L${[...b]
    .reverse()
    .map(([x, y]) => `${q(x)} ${q(y)}`)
    .join("L")}Z`;

const HatchId = createContext("");
/** The fill of money lost: diagonal red stripes over whatever is under them. */
export const useHatch = (): string => `url(#${useContext(HatchId)})`;

export function T({
  x,
  y,
  children,
  c = C.ink2,
  s = 12,
  b = false,
  a = "start",
  halo = false,
  rot,
}: {
  x: number;
  y: number;
  children: ReactNode;
  c?: string;
  s?: number;
  b?: boolean;
  a?: "start" | "middle" | "end";
  /** Paper behind the letters, where they cross a mark. */
  halo?: boolean;
  rot?: number;
}) {
  return (
    <text
      x={q(x)}
      y={q(y)}
      fill={c}
      fontSize={s}
      fontWeight={b ? 650 : 400}
      textAnchor={a}
      {...(halo
        ? { stroke: C.paper, strokeWidth: 4, paintOrder: "stroke", strokeLinejoin: "round" }
        : {})}
      {...(rot === undefined ? {} : { transform: `rotate(${rot} ${q(x)} ${q(y)})` })}
    >
      {children}
    </text>
  );
}
export function L({
  x1,
  y1,
  x2,
  y2,
  c = C.hair,
  w = 1,
  d,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  c?: string;
  w?: number;
  /** Dashes: only for a line that is a threshold or a guess, never for the grid. */
  d?: string;
}) {
  return (
    <line
      x1={q(x1)}
      y1={q(y1)}
      x2={q(x2)}
      y2={q(y2)}
      stroke={c}
      strokeWidth={w}
      {...(d ? { strokeDasharray: d } : {})}
    />
  );
}
export function R({
  x,
  y,
  w,
  h,
  f,
  s,
  o,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  f: string;
  s?: string;
  o?: number;
}) {
  return (
    <rect
      x={q(x)}
      y={q(y)}
      width={q(Math.max(0, w))}
      height={q(Math.max(0, h))}
      fill={f}
      {...(s ? { stroke: s } : {})}
      {...(o === undefined ? {} : { opacity: o })}
    />
  );
}
export function P({
  d,
  f = "none",
  s,
  w = 2,
  dash,
  o,
}: {
  d: string;
  f?: string;
  s?: string;
  w?: number;
  dash?: string;
  /** Opacity of the line. */
  o?: number;
}) {
  if (d === "") return null;
  return (
    <path
      d={d}
      fill={f}
      {...(s ? { stroke: s, strokeWidth: w, strokeLinejoin: "round", strokeLinecap: "round" } : {})}
      {...(dash ? { strokeDasharray: dash } : {})}
      {...(o === undefined ? {} : { strokeOpacity: o })}
    />
  );
}
export const Dot = ({
  x,
  y,
  f = C.ink,
  r = 5.5,
}: {
  x: number;
  y: number;
  f?: string;
  r?: number;
}) => <circle cx={q(x)} cy={q(y)} r={r} fill={f} stroke={C.paper} strokeWidth={2} />;
/** An open ring: the one place to look at first when it is bad news. */
export const Ring = ({ x, y, s = C.bad }: { x: number; y: number; s?: string }) => (
  <circle cx={q(x)} cy={q(y)} r={5.5} fill={C.paper} stroke={s} strokeWidth={2.5} />
);

/** Two axes as in a printed figure: hairline grid, long ticks with figures, short ticks between. */
export function Axes({
  x0,
  x1,
  y0,
  y1,
  X,
  Y,
  xs = [],
  xm = [],
  ys = [],
  ym = [],
  fx = String,
  fy = String,
  grid = true,
}: {
  x0: number;
  x1: number;
  /** The foot of the plot, and its top. */
  y0: number;
  y1: number;
  X: (v: number) => number;
  Y: (v: number) => number;
  xs?: readonly number[];
  xm?: readonly number[];
  ys?: readonly number[];
  ym?: readonly number[];
  fx?: (v: number) => string;
  fy?: (v: number) => string;
  grid?: boolean;
}) {
  return (
    <>
      {grid && ys.map((v) => <L key={`gy${v}`} x1={x0} y1={Y(v)} x2={x1} y2={Y(v)} />)}
      {grid && xs.map((v) => <L key={`gx${v}`} x1={X(v)} y1={y1} x2={X(v)} y2={y0} />)}
      <L x1={x0} y1={y0} x2={x1} y2={y0} c={C.ink2} />
      <L x1={x0} y1={y1} x2={x0} y2={y0} c={C.ink2} />
      {xm.map((v) => (
        <L key={`mx${v}`} x1={X(v)} y1={y0} x2={X(v)} y2={y0 + 3} c={C.ink2} />
      ))}
      {ym.map((v) => (
        <L key={`my${v}`} x1={x0 - 3} y1={Y(v)} x2={x0} y2={Y(v)} c={C.ink2} />
      ))}
      {xs.map((v, i) => (
        <g key={`x${v}`}>
          <L x1={X(v)} y1={y0} x2={X(v)} y2={y0 + 6} c={C.ink2} />
          <T x={X(v)} y={y0 + 19} a={i === xs.length - 1 && X(v) > x1 - 14 ? "end" : "middle"}>
            {fx(v)}
          </T>
        </g>
      ))}
      {ys.map((v) => (
        <g key={`y${v}`}>
          <L x1={x0 - 6} y1={Y(v)} x2={x0} y2={Y(v)} c={C.ink2} />
          <T x={x0 - 9} y={Y(v) + 4} a="end">
            {fy(v)}
          </T>
        </g>
      ))}
    </>
  );
}

export function Svg({
  w,
  h,
  label,
  children,
}: {
  w: number;
  h: number;
  label: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
      <defs>
        <pattern
          id={id}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="1.6" height="6" fill={C.bad} />
        </pattern>
      </defs>
      <HatchId.Provider value={id}>{children}</HatchId.Provider>
    </svg>
  );
}
