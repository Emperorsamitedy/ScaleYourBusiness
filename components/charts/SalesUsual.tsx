"use client";

// Your sales against a usual day (specs/chart-screens-v1.md, design 6). The
// line in ink over a tint of what is usual for each weekday; only where two
// days in a row fall outside it is anything marked: a ring and red stripes
// for what was missed, a solid green dot for what came on top. The sentence
// and the marks are one model's (lib/charts/usual).

import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { minorUnitExponent } from "../../lib/core/money";
import { stepKey } from "../../lib/charts/keys";
import { shortDate } from "../../lib/charts/model";
import { niceTicks } from "../../lib/charts/ticks";
import { usualModel } from "../../lib/charts/usual";
import { whole } from "../home/format";
import { useTr } from "../sheet/useTr";
import { LossStripes, Told } from "./Told";
import { useChartWidth } from "./useChartWidth";

export function SalesUsual({
  days,
  show,
  currency,
  metric,
  source,
  aside,
}: {
  /** Every measured day known, so the days before the drawn ones say what is usual. */
  days: readonly { date: string; value: number }[];
  show: number;
  currency: string;
  /** What the money is ("Revenue"), for the figures' table. */
  metric: string;
  source: string;
  aside?: ReactNode;
}) {
  const { tr: t, locale } = useTr("charts.told");
  const stripes = useId();
  const [at, setAt] = useState<number | null>(null);
  const { ref, width, narrow } = useChartWidth<HTMLDivElement>(360);
  const model = useMemo(() => usualModel(days, show), [days, show]);
  if (!model) return null;
  const { points, state, week } = model;
  const money = (v: number) => whole(v, currency, locale);
  const day = (d: string) => shortDate(d, locale);

  const title =
    state.kind === "usual"
      ? t("sales.usual", { amount: money(week.total), count: week.days })
      : state.kind === "learning"
        ? t("sales.learning", { amount: money(week.total), count: week.days })
        : t(`sales.${state.kind}`, { count: state.days, amount: money(state.amount) });
  const H = narrow ? 112 : 132;
  const TOP = 8;
  const unit = 10 ** minorUnitExponent(currency);
  const top = Math.max(1, ...points.flatMap((p) => [p.value, p.high ?? 0]));
  const ticks = niceTicks(0, top / unit, 3).map((v) => v * unit);
  const max = ticks.at(-1)!;
  const AXIS = 8 + Math.max(...ticks.map((v) => money(v).length)) * 6.6;
  const plotR = width - AXIS;
  const step = (plotR - 12) / Math.max(1, points.length - 1);
  const x = (i: number) => 6 + step * i;
  const y = (v: number) => TOP + (1 - v / max) * H;
  const path = (vs: readonly (readonly [number, number])[]) =>
    vs.map(([a, b], i) => `${i === 0 ? "M" : "L"}${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
  const banded = points.flatMap((p, i) =>
    p.low === null || p.high === null ? [] : [{ i, low: p.low, high: p.high }],
  );
  const band =
    banded.length > 1
      ? `${path(banded.map((b) => [x(b.i), y(b.high)] as const))} ${path(
          [...banded].reverse().map((b) => [x(b.i), y(b.low)] as const),
        ).replace(/^M/, "L")} Z`
      : null;
  /** The stripes between the band and the line, one piece for each run under it. */
  const missed: string[] = [];
  for (let i = 0; i < points.length; i++) {
    if (points[i]!.off !== "under") continue;
    let j = i;
    while (points[j + 1]?.off === "under") j++;
    const some = points.slice(i, j + 1).map((p, k) => ({ p, at: x(i + k) }));
    missed.push(
      `${path(some.map((s) => [s.at, y(s.p.low!)] as const))} ${path(
        [...some].reverse().map((s) => [s.at, y(s.p.value)] as const),
      ).replace(/^M/, "L")} Z`,
    );
    i = j;
  }
  const every = Math.max(1, Math.ceil(points.length / (narrow ? 3 : 5)));
  const p = at === null ? null : points[at];
  const onKey = (ev: KeyboardEvent<SVGSVGElement>) => {
    const { next, handled } = stepKey(ev.key, at, points.length);
    if (!handled) return;
    ev.preventDefault();
    setAt(next);
  };
  const said = (q: (typeof points)[number]) =>
    q.low === null || q.high === null
      ? null
      : t("sales.range", { low: money(q.low), high: money(q.high) });

  return (
    <Told
      className="home-sales"
      name={t("sales.name")}
      aside={aside}
      title={title}
      next={{ href: "/watch", label: t("sales.next") }}
      source={
        state.kind === "learning"
          ? `${source} · ${t("sales.whyLearning", { date: day(state.ready_on) })}`
          : source
      }
    >
      <div className="tu" ref={ref}>
        <svg
          width={width}
          height={TOP + H + 24}
          viewBox={`0 0 ${width} ${TOP + H + 24}`}
          role="img"
          aria-label={typeof title === "string" ? title : undefined}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setAt(null)}
          onPointerMove={(ev) => {
            const r = ev.currentTarget.getBoundingClientRect();
            const i = Math.round((ev.clientX - r.left - 6) / step);
            setAt(i >= 0 && i < points.length ? i : null);
          }}
          onPointerLeave={() => setAt(null)}
        >
          <defs>
            <LossStripes id={stripes} />
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line className="grid" x1={0} x2={plotR} y1={y(v)} y2={y(v)} />
              <text x={width} y={y(v) + 4} textAnchor="end">
                {money(v)}
              </text>
            </g>
          ))}
          {band && <path className="band" d={band} />}
          {missed.map((d) => (
            <path key={d} d={d} fill={`url(#${stripes})`} />
          ))}
          <path className="line" d={path(points.map((q, i) => [x(i), y(q.value)] as const))} />
          {points.map((q, i) =>
            q.off === null ? null : (
              <circle
                key={q.date}
                className={q.off === "under" ? "ring-low" : "ring-high"}
                cx={x(i)}
                cy={y(q.value)}
                r={4.5}
              />
            ),
          )}
          {p && at !== null && (
            <g>
              <line className="cross" x1={x(at)} x2={x(at)} y1={TOP} y2={TOP + H} />
              <circle className="dot" cx={x(at)} cy={y(p.value)} r={4.5} />
            </g>
          )}
          {points.map((q, i) =>
            i % every === 0 && (i === 0 || plotR - x(i) > 18) ? (
              <text
                key={q.date}
                x={x(i)}
                y={TOP + H + 18}
                textAnchor={i === 0 ? "start" : "middle"}
              >
                {day(q.date)}
              </text>
            ) : null,
          )}
        </svg>
        <p className="tu-read" aria-live="polite">
          {p ? (
            <>
              <b>{day(p.date)}</b> · {money(p.value)}
              {said(p) && ` · ${said(p)}`}
            </>
          ) : banded.length > 0 ? (
            t("sales.key")
          ) : null}
        </p>
      </div>
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <tbody>
            {points.map((q) => (
              <tr key={q.date}>
                <th scope="row">{day(q.date)}</th>
                <td>
                  {metric} {money(q.value)}
                </td>
                <td>{said(q)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Told>
  );
}
