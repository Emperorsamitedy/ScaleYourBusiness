// The live reading card (owner design intake-v2, right column): one
// derived figure from lib/economics on the current records, drawn as a
// semicircle dial — plain SVG arcs, no gradients — with the value as a big
// mono figure and an ink needle.
//
// The design's coloured bands ("normal 45–60 %", "act now below 40 %")
// and its ACT NOW · BELOW flag need a reference range. None exists in the
// data — no benchmark and no margin target in the owner's goals — so the
// track is neutral and the card says "no reference range yet". When the
// owner stated a margin of their own, it is marked on the dial as theirs.
// TASKS-TEDI 53: "Blended margin" said nothing to the people it is for, so
// the card is named for what the figure is and says it once more in their
// own money ("of every €100 you take in, about €38 is left"). That is said
// only of the whole takings: while a price, a cost or the monthly sales of
// something is missing, the line says it is an average and what to add.
// While it can't be worked out the dial stays, without a needle, and the
// line says what is still missing.
// Decluttered 2026-11-09 on the owner's instruction: no caption; how the
// figure was worked out and the missing range sit under "How this works".

"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { LiveReading as Reading } from "@/lib/intake/types";
import { currencyMark, dialPoint, readinessCells } from "./record";
import { num } from "../sheet/num";
import { useIntakeWords } from "./words";

const CX = 110;
const CY = 108;
const R = 88;
/** Labelled scale points on the 0–100 dial. */
const LABELS = [0, 50, 100];

function arc(from: number, to: number, r: number): string {
  const a = dialPoint(from, CX, CY, r);
  const b = dialPoint(to, CX, CY, r);
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${r} ${r} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

export function LiveReading({ reading }: { reading: Reading }) {
  const pct = reading.value_pct;
  const tip = pct === null ? null : dialPoint(pct, CX, CY, R - 20);
  const ticks = Array.from({ length: 21 }, (_, i) => i * 5);
  const stated = reading.stated_pct;
  const statedAt = stated !== null ? dialPoint(stated, CX, CY, R + 9) : null;
  const t = useTranslations("intake.live");
  const tHow = useTranslations("intake");
  const { locale } = useIntakeWords();
  const fig = (chunks: ReactNode) => <span className="fig">{chunks}</span>;
  const value = pct === null ? null : num(pct, 1, locale);
  const { mark, before } = currencyMark(reading.currency, locale);
  const inMoney = (n: number): string => {
    const figure = num(n, 0, locale);
    // A no-break space keeps "100 Ft" on one line.
    return before ? `${mark}${figure}` : `${figure}\u00a0${mark}`;
  };
  const missing = {
    offers: "missingOffers",
    price: "missingPrice",
    cost: "missingCost",
    currency: "missingCurrency",
  } as const;
  const average = reading.basis === "average";
  const meaning =
    pct === null
      ? t(missing[reading.missing ?? "offers"])
      : pct < 0
        ? t(average ? "averageLost" : "lost", { hundred: inMoney(100), lost: inMoney(-pct) })
        : t(average ? "averageKept" : "kept", { hundred: inMoney(100), kept: inMoney(pct) });
  const dialWords = {
    label: reading.label,
    value: value ?? "",
    min: num(0, 0, locale),
    max: num(100, 0, locale),
  };
  return (
    <section className="ix-card" aria-labelledby="ix-live-h">
      <header className="ix-card-head">
        <h2 className="ix-card-title" id="ix-live-h">
          {reading.label}
        </h2>
      </header>
      <div className="ix-live">
        <svg
          className="ix-dial"
          viewBox="0 0 220 128"
          role="img"
          // With no figure there is nothing to read off it: the line beside it says why.
          aria-hidden={value === null}
          aria-label={
            stated !== null
              ? t("dialStated", { ...dialWords, stated: num(stated, 1, locale) })
              : t("dial", dialWords)
          }
        >
          <path className="ix-dial-track" d={arc(0, 100, R)} />
          {ticks.map((t) => {
            const a = dialPoint(t, CX, CY, R - 9);
            const b = dialPoint(t, CX, CY, R - (t % 25 === 0 ? 19 : 14));
            return (
              <line
                key={t}
                className={t % 25 === 0 ? "ix-dial-tick major" : "ix-dial-tick"}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
              />
            );
          })}
          {LABELS.map((t) => {
            const p = dialPoint(t, CX, CY, R + 4);
            return (
              <text
                key={t}
                className="ix-dial-label"
                x={t === 50 ? p.x : t === 0 ? p.x + 2 : p.x - 2}
                y={t === 50 ? p.y - 5 : p.y + 16}
                textAnchor={t === 0 ? "start" : t === 100 ? "end" : "middle"}
              >
                {num(t, 0, locale)}
              </text>
            );
          })}
          {statedAt && <circle className="ix-dial-stated" cx={statedAt.x} cy={statedAt.y} r={4} />}
          {tip && (
            <>
              <line className="ix-dial-needle" x1={CX} y1={CY} x2={tip.x} y2={tip.y} />
              <rect className="ix-dial-hub" x={CX - 7} y={CY - 7} width={14} height={14} />
            </>
          )}
        </svg>
        <div className="ix-live-fig">
          {value !== null && (
            <p className="ix-big fig">
              {value} <span className="ix-big-unit">%</span>
            </p>
          )}
          <p className="ix-live-says">{meaning}</p>
          {average && <p className="ix-note">{t("averageNeeds")}</p>}
          {stated !== null && (
            <p className="ix-note">
              <span className="ix-stated-sw" aria-hidden="true" />{" "}
              {t.rich("stated", { value: num(stated, 1, locale), fig })}
            </p>
          )}
        </div>
      </div>
      {/* Provenance (rule 6), folded, never dropped. */}
      {value !== null && (
        <details className="ix-how ix-card-foot">
          <summary>{tHow("how")}</summary>
          <p>
            {t.rich("foot", {
              formula: reading.formula,
              inputs: reading.inputs,
              fig,
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </p>
          <p>{t("noRange")}</p>
        </details>
      )}
    </section>
  );
}

export function Readiness({ fraction }: { fraction: number }) {
  const cells = 25;
  const filled = readinessCells(fraction, cells);
  const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  const t = useTranslations("intake.live");
  const { locale } = useIntakeWords();
  return (
    <section className="ix-card" aria-labelledby="ix-ready-h">
      <header className="ix-card-head row">
        <h2 className="ix-cap" id="ix-ready-h">
          {t("readiness")}
        </h2>
        <p className="ix-ready-pct fig">{t("readinessPct", { pct: num(pct, 0, locale) })}</p>
      </header>
      <div
        className="ix-cells"
        role="meter"
        aria-labelledby="ix-ready-h"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        {Array.from({ length: cells }, (_, i) => (
          <span key={i} className={i < filled ? "ix-cell on" : "ix-cell"} />
        ))}
      </div>
    </section>
  );
}
