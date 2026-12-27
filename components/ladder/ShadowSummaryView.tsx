// The day-30 shadow summary, as the owner and anyone they share it with see
// it (the v1 spec §4.2). Losses in plain sight; a business with no gains
// gets the same honest lines with zeros in them. The net figure first, then
// gained against lost in money, then how every change turned out
// (specs/screen-criteria-v1.md, 2026-12-27: each figure said once).

import { Fragment } from "react";
import type { ReactNode } from "react";
import type { ShadowSummary } from "../../lib/ladder/shadow-summary";
import type { AppLocale } from "../../lib/i18n/locales";
import { dayMonthYear, presentMoney } from "../../lib/i18n/format";
import type { Tr } from "../../lib/i18n/tr";
import { HBars, SegBar } from "../charts/Viz";
import { num } from "../sheet/num";
import { gainLoss, shadowSegs } from "./shadow-viz";
import "../../app/shadow-summary.css";

function amounts(
  list: { amount_minor: number; currency: string }[],
  locale: AppLocale,
  zero: string,
) {
  return list.length === 0
    ? zero
    : list.map((m) => presentMoney(m, locale, { whole: true })).join(" · ");
}

export function ShadowSummaryView({
  summary,
  tr,
  locale,
  zeroWith,
  whenEmpty,
}: {
  summary: ShadowSummary;
  tr: Tr;
  locale: AppLocale;
  /** The business's own currency, for a "0" when nothing was measured in money. */
  zeroWith: string;
  /** What the owner can do while nothing is measured yet; a shared page has nothing to offer. */
  whenEmpty?: ReactNode;
}) {
  const whole = (m: { amount_minor: number; currency: string }) =>
    presentMoney(m, locale, { whole: true });
  const zero = whole({ amount_minor: 0, currency: zeroWith });
  const segs = shadowSegs(summary, (o) => tr(`viz.${o}`));
  const pairs = gainLoss(summary.gained.total, summary.lost.total);
  return (
    <section className="card">
      <span className="auth-eyebrow">{tr("title")}</span>
      <p className="auth-copy">
        {tr("period", {
          from: dayMonthYear(summary.from.slice(0, 10), locale),
          to: dayMonthYear(summary.to.slice(0, 10), locale),
        })}
      </p>
      {summary.changes === 0 && summary.still_open === 0 ? (
        <>
          <p className="auth-copy">{tr("empty")}</p>
          {whenEmpty}
        </>
      ) : (
        <>
          <dl className="shs-figs">
            <div>
              <dt>{tr("net")}</dt>
              <dd>{amounts(summary.net, locale, zero)}</dd>
            </div>
            <div>
              <dt>{tr("changes")}</dt>
              <dd>{num(summary.changes, 0, locale)}</dd>
            </div>
          </dl>
          {pairs.map((p) => (
            <Fragment key={p.currency}>
              {pairs.length > 1 && <p className="vz-cap">{p.currency}</p>}
              <HBars
                label={tr("title")}
                max={p.max}
                rows={[
                  {
                    key: "gained",
                    label: tr("viz.gained"),
                    value: Math.abs(p.gained.amount_minor),
                    display: whole(p.gained),
                    tone: "ok",
                  },
                  {
                    key: "lost",
                    label: tr("viz.lost"),
                    value: Math.abs(p.lost.amount_minor),
                    display: whole(p.lost),
                    tone: "alarm",
                  },
                ]}
              />
            </Fragment>
          ))}
          {segs.length > 0 && (
            <div className="shs-counts">
              {/* The bar's own name says every count, for a reader who can't see its key. */}
              <SegBar segs={segs} label={segs.map((x) => `${x.label}: ${x.value}`).join(", ")} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
