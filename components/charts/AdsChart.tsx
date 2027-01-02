"use client";

// Ads against break-even (specs/chart-screens-v1.md, design 3). Every ad on
// one scale: the money it brought in for each hundred spent. Pale up to the
// line where an ad has paid for itself and for what it sold, green beyond it,
// striped red for what is missing. The line is the business's own margin with
// the costs of a sale off it (lib/ads/margin), the one the proposals use, so
// the chart and the queue can't disagree about an ad.

import { minorUnitExponent } from "../../lib/core/money";
import { shortDate } from "../../lib/charts/model";
import type { AdRow, AdsChartModel } from "../../lib/charts/small";
import { niceTicks } from "../../lib/charts/ticks";
import { whole } from "../home/format";
import { useTr } from "../sheet/useTr";
import { Told } from "./Told";

/** Brand names, the same in every language. */
const PLATFORM: Readonly<Record<AdsChartModel["platforms"][number], string>> = {
  meta: "Meta",
  google: "Google",
  tiktok: "TikTok",
};

/** The scale is money back for this many whole units spent. */
const PER = 100;

const pct = (v: number, max: number) =>
  `${Math.min(100, Math.max(0, (v / max) * 100)).toFixed(2)}%`;
/** A mark's words stay inside the plot. */
const edge = (v: number, max: number) =>
  v / max < 0.12 ? "at-start" : v / max > 0.86 ? "at-end" : undefined;

export function AdsChart({ model, act = true }: { model: AdsChartModel; act?: boolean }) {
  const { tr: t, locale } = useTr("charts.told");
  const currency = model.campaigns[0]!.currency;
  /** A return, as money back for each hundred spent. */
  const back = (ratio: number) =>
    whole(Math.round(ratio * PER) * 10 ** minorUnitExponent(currency), currency, locale);
  /** The word beside it says which way it went. */
  const amount = (c: AdRow) => whole(Math.abs(c.earned_minor!), c.currency, locale);

  const margin = model.margin;
  const total = model.campaigns.length;
  const even = model.campaigns.find((c) => c.even !== null)?.even ?? null;
  const oneLine = even !== null && model.campaigns.every((c) => c.even === even);
  const most = Math.max(1, ...model.campaigns.flatMap((c) => [c.roas ?? 0, c.even ?? 0]));
  const max = most * 1.08;
  const ticks = niceTicks(0, max * PER).filter((v) => v / PER <= max);

  const title =
    model.total !== null && model.total.earned_minor !== 0
      ? t(model.total.earned_minor > 0 ? "ads.earned" : "ads.lost", {
          amount: whole(Math.abs(model.total.earned_minor), model.total.currency, locale),
          losing: model.losing,
          total,
        })
      : model.losing > 0
        ? t("ads.losing", { losing: model.losing, total })
        : margin === null
          ? t("ads.unknown")
          : t("ads.even");
  return (
    <Told
      name={t("ads.name", { count: model.window.days })}
      title={title}
      next={
        !act
          ? null
          : margin === null
            ? { href: "/intake?ask=5.3a", label: t("ads.answer") }
            : { href: "/simulate", label: t("ads.next") }
      }
      source={t("ads.source", {
        platform: model.platforms.map((p) => PLATFORM[p]).join(", "),
        from: shortDate(model.window.from, locale),
        to: shortDate(model.window.to, locale),
      })}
    >
      <p className="sr-only">{model.summary}</p>
      <ul className="ta">
        {oneLine && (
          <li className="ta-foot" aria-hidden="true">
            <span />
            <div className="ta-even">
              <span className={edge(even, max)} style={{ left: pct(even, max) }}>
                {t("ads.breaksEven", { back: back(even) })}
              </span>
            </div>
            <span />
          </li>
        )}
        {model.campaigns.map((c) => {
          const got = c.roas ?? 0;
          const need = c.even;
          return (
            <li className="ta-row" key={`${c.platform ?? "meta"}:${c.campaign_ref}`}>
              <div>
                <p className="ta-name">{c.campaign_name}</p>
                <p className="ta-sub">
                  {t("ads.spentBack", {
                    spent: whole(c.spend_minor, c.currency, locale),
                    back: whole(c.value_minor, c.currency, locale),
                  })}
                </p>
              </div>
              <div className="ta-track" aria-hidden="true">
                <span
                  className={`told-bar ${need === null ? "ink" : "pale"}`}
                  style={{ left: 0, width: pct(need === null ? got : Math.min(got, need), max) }}
                />
                {need !== null && got > need && (
                  <span
                    className="told-bar good"
                    style={{ left: pct(need, max), width: pct(got - need, max) }}
                  />
                )}
                {need !== null && got < need && (
                  <span
                    className="told-bar bad"
                    style={{ left: pct(got, max), width: pct(need - got, max) }}
                  />
                )}
                {need !== null && <span className="told-line" style={{ left: pct(need, max) }} />}
              </div>
              <div className="ta-end">
                {c.earned_minor !== null && (
                  <p className={`ta-fig ${c.earned_minor < 0 ? "is-lost" : "is-earned"}`}>
                    {t(c.earned_minor < 0 ? "ads.rowLost" : "ads.rowEarned", { amount: amount(c) })}
                  </p>
                )}
                <p className="ta-call">{t(`ads.call.${c.call}`)}</p>
              </div>
            </li>
          );
        })}
        <li className="ta-foot" aria-hidden="true">
          <span />
          <div className="ta-scale">
            {ticks.map((v) => (
              <span
                key={v}
                className={v === 0 ? "at-start" : undefined}
                style={{ left: pct(v / PER, max) }}
              >
                {back(v / PER)}
              </span>
            ))}
            <p>{t("ads.axis", { spent: back(1) })}</p>
          </div>
          <span />
        </li>
      </ul>
    </Told>
  );
}
