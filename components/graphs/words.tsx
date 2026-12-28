"use client";

// A figure's words in the reader's language ("graphs.<key>"), and how it
// prints money, days and shares. In a message, <g>…</g> is the figure in green
// (kept, likely) and <b>…</b> the figure in red (lost, short).

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { FigureKey } from "../../lib/graphs/kinds";
import { percentText } from "../../lib/charts/words";
import { intlTag } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { shortDay, tagOf, whole } from "../home/format";
import { moneyText, num } from "../sheet/num";
import { useTr } from "../sheet/useTr";

/** Kept to its first three figures. */
export function rough(n: number): number {
  if (n === 0) return 0;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(n))) - 2);
  return Math.round(n / step) * step;
}

/**
 * A chance worked out from runs or samples is never certain: past these it is
 * said as "over" or "under" (the figure's own `over` and `less`), never as 100% or 0%.
 */
export const CHANCE_EDGE = { most: 0.99, least: 0.01 } as const;
export const chanceOf = (share: number): "over" | "less" | null =>
  share > CHANCE_EDGE.most ? "over" : share < CHANCE_EDGE.least ? "less" : null;

type Values = Record<string, string | number>;

export function useFigureWords(key: FigureKey) {
  const { tr, locale } = useTr(`graphs.${key}`);
  const raw = useTranslations(`graphs.${key}` as "common") as unknown as {
    rich: (k: string, v: Record<string, unknown>) => ReactNode;
  };
  return {
    tr: tr as Tr,
    locale,
    /** A sentence with its figure in colour. */
    rich: (k: string, v: Values = {}): ReactNode =>
      raw.rich(k, {
        ...v,
        g: (c: ReactNode) => <span className="is-kept">{c}</span>,
        b: (c: ReactNode) => <span className="is-lost">{c}</span>,
      }),
    /** Whole units: axis figures and headlines ("€3,000"). */
    money: (minor: number, currency: string) => whole(minor, currency, locale),
    /** A worked-out amount, no finer than it is known: three figures ("€103,000"). */
    about: (minor: number, currency: string) => whole(rough(minor), currency, locale),
    /** To the minor unit where it has one ("€2.15"). */
    exact: (minor: number, currency: string) => moneyText(Math.round(minor), currency, locale),
    count: (n: number, decimals = 0) => num(n, decimals, locale),
    /** A share 0..1 as a whole percentage. */
    pct: (share: number) => percentText(Math.round(share * 100), locale),
    /** "18 Jan". */
    day: (iso: string) => shortDay(iso, locale),
    /** "18 January". */
    longDay: (iso: string) =>
      new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(tagOf(locale), {
        day: "numeric",
        month: "long",
        timeZone: "UTC",
      }),
    month: (iso: string, style: "short" | "long" = "short") =>
      new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(tagOf(locale), {
        month: style,
        timeZone: "UTC",
      }),
    /** 0 Monday … 6 Sunday. */
    weekday: (i: number, style: "short" | "long" = "short") =>
      new Date(Date.UTC(2024, 0, 1 + i, 12)).toLocaleDateString(tagOf(locale), {
        weekday: style,
        timeZone: "UTC",
      }),
    tag: intlTag(locale),
  };
}
export type FigureWords = ReturnType<typeof useFigureWords>;
