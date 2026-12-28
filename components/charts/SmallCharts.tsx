"use client";

// The smaller charts beside the market chart (specs/ux-spec-v1.md §2.1),
// each drawn only where there is a data story (lib/charts/small):
//
//   BookingsChart  completed appointments against no-shows and late
//                  cancellations, week by week — completed FILLED, no-shows
//                  HOLLOW, late cancellations tinted, stacked with a gap —
//                  and, in its own pane on its own axis, what the missed
//                  slots were worth (the low end solid, the range lighter)
//   AdsChart       per campaign, spend (a hollow bar) against what Meta
//                  attributes back (a filled bar) on one shared scale, the
//                  even line dashed; LOSING / PAYS BACK as worded flags
//
// Plain SVG, sheet tokens only (app/charts.css); keyboard stepping by
// ←/→ on the bookings chart; every value is also in a table.
//
// L-3b (TASKS-LANGUAGES.md): the fixed words are the "charts.small"
// catalogue, figures and dates in the reader's locale; each chart's
// summary and the bookings note are sentences lib/charts/small builds from
// data, in the reader's language from the server (L-4b, "chartsWords"),
// and a campaign's name and a source's brand are shown as they are.

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { stepKey } from "../../lib/charts/keys";
import { dayMoney, shortDate } from "../../lib/charts/model";
import { rangeWhole } from "../../lib/charts/opportunity";
import type { BookingsChartModel } from "../../lib/charts/small";
import { SheetCard } from "../sheet/PageHead";
import { textWidth, useChartWidth } from "./useChartWidth";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function BookingsChart({ model }: { model: BookingsChartModel }) {
  const words = useTranslations("charts.small.bookings");
  const { tr, locale } = useTr("charts.small");
  const { tr: sheet } = useTr("sheet");
  const word = (chunks: ReactNode) => <span className="word">{chunks}</span>;
  const [at, setAt] = useState<number | null>(null);
  const { ref, width, narrow } = useChartWidth<HTMLDivElement>(480);
  const weeks = model.weeks;
  const money = model.currency !== null;
  const TOP = 22;
  const COUNT_H = narrow ? 110 : 130;
  const MONEY_TOP = TOP + COUNT_H + 26;
  const MONEY_H = money ? 60 : 0;
  const height = (money ? MONEY_TOP + MONEY_H : TOP + COUNT_H) + 22;
  const maxCount = Math.max(1, ...weeks.map((w) => w.completed + w.no_show + (w.late ?? 0)));
  const maxLost = Math.max(1, ...weeks.map((w) => w.lost_high_minor ?? 0));
  const cur = model.currency ?? "";
  // The money at the axis gets the width it takes ("1 234 567 Ft"), so it is never cut.
  const AXIS_W = Math.max(62, 8 + (money ? textWidth([dayMoney(maxLost, cur, locale)]) : 0));
  const plotR = width - AXIS_W;
  const slot = (plotR - 4) / Math.max(1, weeks.length);
  const bw = Math.max(3, Math.min(26, slot * 0.6));
  const x = (i: number) => 4 + slot * (i + 0.5);
  const yc = (v: number) => TOP + COUNT_H - (v / maxCount) * COUNT_H;
  const ym = (v: number) => MONEY_TOP + MONEY_H - (v / maxLost) * MONEY_H;
  const every = Math.max(1, Math.ceil(weeks.length / (narrow ? 3 : 6)));
  const shown = at ?? weeks.length - 1;
  const w = weeks[shown];

  const onKey = (ev: KeyboardEvent<SVGSVGElement>) => {
    const { next, handled } = stepKey(ev.key, at, weeks.length);
    if (!handled) return;
    ev.preventDefault();
    setAt(next);
  };

  return (
    <SheetCard
      className="sc"
      label={tr("bookings.label")}
      title={tr("bookings.title")}
      meta={
        <>
          {capital(model.source)}
          <br />
          {words.rich("meta", {
            observed: sheet("basis.OBSERVED"),
            derived: sheet("basis.DERIVED"),
            word,
          })}
        </>
      }
      foot={model.lost_note}
    >
      <ul className="sc-keys" aria-label={tr("keyLabel")}>
        <li>
          <span className="sc-key completed" aria-hidden="true" /> {tr("bookings.keyCompleted")}
        </li>
        <li>
          <span className="sc-key noshow" aria-hidden="true" /> {tr("bookings.keyNoShow")}
        </li>
        {model.late_separated && (
          <li>
            <span className="sc-key late" aria-hidden="true" /> {tr("bookings.keyLate")}
          </li>
        )}
      </ul>
      <div className="sc-plot" ref={ref}>
        <svg
          className="sc-svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={model.summary}
          tabIndex={0}
          onKeyDown={onKey}
          onBlur={() => setAt(null)}
          onPointerMove={(ev) => {
            const r = ev.currentTarget.getBoundingClientRect();
            const i = Math.floor((ev.clientX - r.left - 4) / slot);
            setAt(i >= 0 && i < weeks.length ? i : null);
          }}
          onPointerLeave={() => setAt(null)}
        >
          {[0.5, 1].map((f) => (
            <line
              key={f}
              className="grid"
              x1={0}
              x2={plotR}
              y1={yc(maxCount * f)}
              y2={yc(maxCount * f)}
            />
          ))}
          <text className="tick" x={plotR + 6} y={yc(maxCount) + 4}>
            {num(maxCount, 0, locale)}
          </text>
          <text className="tick" x={plotR + 6} y={yc(0) + 4}>
            {num(0, 0, locale)}
          </text>
          {weeks.map((wk, i) => {
            const cx = x(i);
            const c0 = yc(wk.completed);
            const n0 = yc(wk.completed + wk.no_show);
            const l0 = yc(wk.completed + wk.no_show + (wk.late ?? 0));
            return (
              <g key={wk.start} className={at === i ? "on" : undefined}>
                <rect
                  className="completed"
                  x={cx - bw / 2}
                  y={c0}
                  width={bw}
                  height={Math.max(0, yc(0) - c0)}
                />
                {wk.no_show > 0 && (
                  <rect
                    className="noshow"
                    x={cx - bw / 2 + 0.75}
                    y={n0 + 0.75}
                    width={bw - 1.5}
                    height={Math.max(0.5, c0 - n0 - 2.5)}
                  />
                )}
                {(wk.late ?? 0) > 0 && (
                  <rect
                    className="late"
                    x={cx - bw / 2 + 0.5}
                    y={l0 + 0.5}
                    width={bw - 1}
                    height={Math.max(0.5, n0 - l0 - 2)}
                  />
                )}
                {money && wk.lost_high_minor !== null && wk.lost_high_minor > 0 && (
                  <>
                    <rect
                      className="lost-hi"
                      x={cx - bw / 2}
                      y={ym(wk.lost_high_minor)}
                      width={bw}
                      height={Math.max(0.5, ym(0) - ym(wk.lost_high_minor))}
                    />
                    <rect
                      className="lost-lo"
                      x={cx - bw / 2}
                      y={ym(wk.lost_low_minor ?? 0)}
                      width={bw}
                      height={Math.max(0, ym(0) - ym(wk.lost_low_minor ?? 0))}
                    />
                  </>
                )}
                {i % every === 0 && (
                  <text
                    className="tick"
                    x={i === 0 ? Math.max(0, cx - bw / 2) : cx}
                    y={height - 6}
                    textAnchor={i === 0 ? "start" : "middle"}
                  >
                    {shortDate(wk.start, locale)}
                  </text>
                )}
              </g>
            );
          })}
          <text className="pane-label" x={4} y={TOP - 8}>
            {tr("bookings.paneCount")}
          </text>
          {money && (
            <>
              <line className="grid" x1={0} x2={plotR} y1={ym(0)} y2={ym(0)} />
              <text className="pane-label" x={4} y={MONEY_TOP - 8}>
                {tr("bookings.paneMoney", { currency: cur })}
              </text>
              <text className="tick" x={plotR + 6} y={ym(maxLost) + 4}>
                {dayMoney(maxLost, cur, locale)}
              </text>
            </>
          )}
        </svg>
      </div>
      {w && (
        <p className="sc-readout" aria-live="polite">
          <b>{tr("bookings.weekOf", { day: shortDate(w.start, locale) })}</b> ·{" "}
          {tr("bookings.completed", { count: w.completed })} ·{" "}
          {tr("bookings.noShows", { count: w.no_show })}
          {w.late !== null && <> · {tr("bookings.late", { count: w.late })}</>}
          {money && w.lost_high_minor !== null && (
            <>
              {" "}
              ·{" "}
              {words.rich("missedWorth", {
                range: rangeWhole(
                  {
                    low_minor: w.lost_low_minor ?? 0,
                    high_minor: w.lost_high_minor,
                    currency: cur,
                  },
                  locale,
                ),
                b: (chunks: ReactNode) => <b>{chunks}</b>,
              })}
            </>
          )}
        </p>
      )}
      <div className="sr-only">
        <table>
          <caption>{tr("bookings.caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{tr("bookings.colWeek")}</th>
              <th scope="col">{tr("bookings.colCompleted")}</th>
              <th scope="col">{tr("bookings.colNoShows")}</th>
              {model.late_separated && <th scope="col">{tr("bookings.colLate")}</th>}
              {money && <th scope="col">{tr("bookings.colMissed", { currency: cur })}</th>}
            </tr>
          </thead>
          <tbody>
            {weeks.map((wk) => (
              <tr key={wk.start}>
                <th scope="row">{shortDate(wk.start, locale)}</th>
                <td>{num(wk.completed, 0, locale)}</td>
                <td>{num(wk.no_show, 0, locale)}</td>
                {model.late_separated && <td>{num(wk.late ?? 0, 0, locale)}</td>}
                {money && (
                  <td>
                    {rangeWhole(
                      {
                        low_minor: wk.lost_low_minor ?? 0,
                        high_minor: wk.lost_high_minor ?? 0,
                        currency: cur,
                      },
                      locale,
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SheetCard>
  );
}
