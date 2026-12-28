"use client";

// One figure on its sheet (approved 2026-12-28): its name, one sentence with
// the answer in it, the drawing, "How to read this", where the figures come
// from, and one next step. The reading help is numbered marks on the drawing
// and two or three short lines, closed until asked for. Pointing at the
// drawing, or the arrow keys on it, reads one place at a time; a table holds
// the same figures for a screen reader.

import "../../app/graphs.css";
import Link from "next/link";
import {
  createContext,
  useContext,
  useId,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { NARROW_BELOW, useChartWidth } from "../charts/useChartWidth";
import { C, Dot, L, Svg, type Pt } from "./draw";

/** A width set by whoever prints the figure, where there is no page to measure. */
export const FixedWidth = createContext<number | null>(null);
/** Whether the reading help starts open (the printed guide). */
export const Opened = createContext(false);

/** One place on the drawing that can be read: where, and its words. */
export interface Stop {
  x: number;
  y: number;
  text: string;
}
export interface Drawn {
  /** Height of the drawing. */
  h: number;
  body: ReactNode;
  /** Where the reading help's numbers sit, in the order of its lines. */
  marks: readonly Pt[];
  /** What pointing at the drawing reads; `by` x for a line through time, xy for separate marks. */
  read?: { stops: readonly Stop[]; by: "x" | "xy"; y0: number; y1: number };
}

export function FigureCard({
  id,
  name,
  title,
  label,
  draw,
  how,
  source,
  next,
  table,
  heading: H = "h2",
  children,
}: {
  id?: string;
  name: ReactNode;
  title: ReactNode;
  /** What the drawing shows, for a screen reader. */
  label: string;
  /** The drawing at this width; `m` on a phone. */
  draw: (w: number, m: boolean) => Drawn;
  how: readonly ReactNode[];
  source: ReactNode;
  next?: { href: string; label: ReactNode } | null;
  table: { head: readonly string[]; rows: readonly (readonly string[])[] };
  heading?: "h2" | "h3";
  /** What belongs under the drawing, in its own columns (the funnel's steps). */
  children?: ReactNode;
}) {
  const t = useTranslations("graphs");
  const uid = useId();
  const [open, setOpen] = useState(useContext(Opened));
  const [at, setAt] = useState<number | null>(null);
  const fixed = useContext(FixedWidth);
  const { ref, width } = useChartWidth<HTMLDivElement>(820);
  const w = Math.max(260, fixed ?? width);
  const g = draw(w, w < NARROW_BELOW);
  const stops = g.read?.stops ?? [];
  const here = at === null ? undefined : stops[at];

  const near = (e: PointerEvent<HTMLDivElement>) => {
    if (!g.read || stops.length === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = g.read.by === "xy" ? e.clientY - box.top : null;
    let best = 0;
    let far = Number.POSITIVE_INFINITY;
    stops.forEach((s, i) => {
      const d = Math.abs(s.x - x) + (y === null ? 0 : Math.abs(s.y - y));
      if (d < far) {
        far = d;
        best = i;
      }
    });
    setAt(best);
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = stops.length;
    if (n === 0) return;
    const to: Record<string, number> = {
      ArrowRight: Math.min(n - 1, (at ?? -1) + 1),
      ArrowDown: Math.min(n - 1, (at ?? -1) + 1),
      ArrowLeft: Math.max(0, (at ?? n) - 1),
      ArrowUp: Math.max(0, (at ?? n) - 1),
      Home: 0,
      End: n - 1,
    };
    if (e.key === "Escape") return setAt(null);
    const i = to[e.key];
    if (i === undefined) return;
    e.preventDefault();
    setAt(i);
  };

  return (
    <section className="fig" id={id} aria-labelledby={`${uid}-t`}>
      <p className="fig-name">{name}</p>
      <H className="fig-title" id={`${uid}-t`}>
        {title}
      </H>
      <div
        className="fig-draw"
        ref={ref}
        {...(stops.length > 0
          ? {
              tabIndex: 0,
              role: "group",
              "aria-label": t("common.explore"),
              onPointerMove: near,
              onPointerDown: near,
              onPointerLeave: () => setAt(null),
              onBlur: () => setAt(null),
              onKeyDown: keys,
            }
          : {})}
      >
        <Svg w={w} h={g.h} label={label}>
          {g.body}
          {here && g.read && (
            <g pointerEvents="none">
              {g.read.by === "x" && (
                <L x1={here.x} y1={g.read.y1} x2={here.x} y2={g.read.y0} c={C.ink} w={1} />
              )}
              <Dot x={here.x} y={here.y} r={5} />
            </g>
          )}
        </Svg>
        {open &&
          g.marks.map(([x, y], i) => (
            <span
              key={i}
              className="fig-mark"
              aria-hidden="true"
              style={{ left: Math.min(w - 12, Math.max(12, x)) - 11, top: Math.max(11, y) - 11 }}
            >
              {i + 1}
            </span>
          ))}
        {here && (
          <p
            className="fig-read"
            role="status"
            style={
              here.x > w / 2
                ? { right: Math.max(0, w - here.x + 12), top: 0 }
                : { left: here.x + 12, top: 0 }
            }
          >
            {here.text}
          </p>
        )}
      </div>
      {open && (
        <ol className="fig-how" id={`${uid}-h`}>
          {how.map((line, i) => (
            <li key={i}>
              <span className="fig-n" aria-hidden="true">
                {i + 1}
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      )}
      {children}
      <div className="fig-foot">
        <button
          type="button"
          className="fig-ask"
          aria-expanded={open}
          aria-controls={`${uid}-h`}
          onClick={() => setOpen((o) => !o)}
        >
          {t("common.how")}
        </button>
        <span className="fig-src">{source}</span>
        {next && (
          <Link className="fig-next" href={next.href}>
            {next.label}
          </Link>
        )}
      </div>
      <table className="fig-table">
        <caption>{label}</caption>
        <thead>
          <tr>
            {table.head.map((c, i) => (
              <th key={i} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
