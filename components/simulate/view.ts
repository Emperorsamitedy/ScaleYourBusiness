// Pure helpers for the campaign simulator screen (feature 36). Everything
// the screen shows that is wording or arithmetic lives here, so it is
// testable without a browser: the cell words, the headline, the default
// picks and the whisker chart's geometry.

import { listSep } from "../../lib/i18n/punctuation";
import type { AdsChartModel } from "../../lib/charts/small";
import type {
  Catalog,
  Cell,
  OptionResult,
  Range,
  SimInputs,
  SimOption,
  Unit,
} from "../../lib/simulate/model";
import { SIM, marginInput, optionKey, orderValueInput, valueText } from "../../lib/simulate/model";
import type { FirstPlan } from "../../lib/simulate/first";
import { minorUnitExponent } from "../../lib/core/money";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { UNSAID } from "../../lib/simulate/words";
import { englishTr } from "../../lib/i18n/tr";
import type { Basis } from "../report/basis";

/**
 * L-3b (TASKS-LANGUAGES.md): the simulator's words — the "simulate"
 * catalogue, basis names included — and the reader's locale, English by
 * default so English has one source. The arithmetic lines,
 * titles and reasons lib/simulate words are its own "simulateWords"
 * (lib/simulate/words.ts, L-4b), already worded when they reach here.
 */
export interface SimWords {
  tr: Tr;
  locale: AppLocale;
}
export const ENGLISH_SIM = (): SimWords => ({
  tr: englishTr("simulate"),
  locale: "en",
});

/** A budget share as a whole percent: "20%"; in another language, its own. */
export function sharePct(share: number, locale: AppLocale = "en", signed = false): string {
  const v = Math.round(Math.abs(share) * 100);
  const sign = signed ? (share > 0 ? "+" : "−") : "";
  if (locale === "en") return `${sign}${v}%`;
  const body = new Intl.NumberFormat(intlTag(locale), {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(v / 100);
  return `${sign}${body}`;
}

export interface CellView {
  /** The figure in mono, or a dash. */
  figure: string;
  /** The basis words of what it rests on, or the flag word. */
  basis: string;
  /** A worded flag for a gap; null for a figure. */
  flag: "MISSING" | "NOT READ" | null;
  /** The arithmetic, or what would fill the gap, or why it isn't read. */
  detail: string;
}

/** What a figure rests on, in plain words: "Measured · from you". */
export function basisWords(bases: readonly Basis[], w: SimWords = ENGLISH_SIM()): string {
  const said = bases.map((b) => w.tr(`basis.${b}`)).join(" · ");
  return said.charAt(0).toLocaleUpperCase(intlTag(w.locale)) + said.slice(1);
}

/** What every figure in the list rests on, so it is said once; null when they differ. */
export function sharedBasis(views: readonly CellView[]): string | null {
  const said = views.filter((v) => v.flag === null).map((v) => v.basis);
  return said.length > 1 && said[0] !== "" && said.every((b) => b === said[0]) ? said[0]! : null;
}

/** Pure: one table cell in words. A gap is never printed as a number. */
export function cellView(
  cell: Cell,
  unit: Unit,
  currency: string,
  w: SimWords = ENGLISH_SIM(),
): CellView {
  if (cell.status === "range") {
    return {
      figure: valueText(cell.range, unit, currency, cell.exact, w.locale),
      basis:
        cell.bases.length > 0
          ? basisWords(cell.bases, w)
          : cell.exact
            ? w.tr("cell.setByOption")
            : "",
      flag: null,
      detail: cell.formula,
    };
  }
  if (cell.status === "missing") {
    return {
      figure: "-",
      basis: "",
      flag: "MISSING",
      detail: w.tr("cell.needs", { list: cell.needs.join(listSep(w.locale)) }),
    };
  }
  return { figure: "-", basis: "", flag: "NOT READ", detail: cell.why };
}

/** A cell's flag in words: the code stays the screen's tone, the word is the reader's. */
export function flagWord(flag: "MISSING" | "NOT READ", tr: Tr = ENGLISH_SIM().tr): string {
  return flag === "MISSING" ? tr("cell.missing") : tr("cell.notRead");
}

/** Every option the catalog offers, at the default share for a budget change. */
export function allOptions(c: Catalog, share = DEFAULT_SHARE): SimOption[] {
  const out: SimOption[] = c.email.map((e) => ({ kind: "email", segment: e.key }));
  for (const k of c.campaigns) {
    out.push({ kind: "ads", change: "raise", campaign_ref: k.ref, share });
    out.push({ kind: "ads", change: "lower", campaign_ref: k.ref, share });
    out.push({ kind: "ads", change: "pause", campaign_ref: k.ref });
  }
  out.push({ kind: "content" });
  return out;
}

/** The budget change the screen starts at — P3-22a's own raise. */
export const DEFAULT_SHARE = 0.2;

/** The shares the picker offers: 5% steps inside the pinned bounds. */
export function shareSteps(): number[] {
  const out: number[] = [];
  for (let p = SIM.ads_min_change_share * 100; p <= SIM.ads_max_change_share * 100 + 1e-9; p += 5) {
    out.push(Math.round(p) / 100);
  }
  return out;
}

/**
 * Pure: the screen's one display line: what to do first (TASKS-TEDI 179).
 * With nothing worth doing it says so, and with nothing worked out yet it
 * says that instead.
 */
export function headline(
  first: FirstPlan | null,
  results: readonly OptionResult[],
  tr: Tr = ENGLISH_SIM().tr,
): string {
  if (first) return tr(`first.plan.${first.surety}`, { title: first.result.title });
  const known = results.some((r) => r.measures.profit.status === "range");
  return known ? tr("first.plan.none") : tr("headNone", { total: results.length });
}

/**
 * Pure: an expected profit in one plain sentence. The range is said whole,
 * never its better end alone; the arithmetic stays behind a press.
 */
export function plainProfit(
  cell: Cell,
  currency: string,
  period: string,
  w: SimWords = ENGLISH_SIM(),
): string {
  const { tr, locale } = w;
  if (cell.status !== "range") return tr("plain.missing");
  const { low, high } = cell.range;
  const unit = 10 ** minorUnitExponent(currency);
  const amount = (r: Range) => valueText(r, "money", currency, r.low === r.high, locale);
  const one = (v: number) => amount({ low: v, high: v });
  if (Math.abs(low) < unit && Math.abs(high) < unit) return tr("plain.same");
  if (low >= 0) return tr("plain.more", { amount: amount(cell.range), period });
  if (high <= 0) return tr("plain.less", { amount: amount({ low: -high, high: -low }), period });
  return tr("plain.either", { gain: one(high), loss: one(-low), period });
}

/* ── what a plan still needs from the owner (TASKS-TEDI 70) ── */

export type PlanGapKey = "margin" | "revenue" | "orders" | "customers" | "channel";

export interface PlanGap {
  key: PlanGapKey;
  /** The question that gives it, or the screen it is brought in on. */
  href: string;
}

/**
 * Pure: the facts a plan's figures rest on that aren't there yet and that the
 * owner can give, each with where. The model's own inputs decide what is
 * missing, so this never asks for a figure a connected shop already gives.
 */
export function planGaps(x: SimInputs): PlanGap[] {
  const out: PlanGap[] = [];
  if (marginInput(x.margin, UNSAID).range === null)
    out.push({ key: "margin", href: "/intake?ask=5.3a" });
  if (orderValueInput(x.aov, "aov", UNSAID).range === null) {
    // It is revenue ÷ orders: with the orders known, the revenue is what's missing.
    if (x.site.stated_orders_monthly === null) {
      out.push({ key: "orders", href: "/intake?ask=4.1b" });
    } else {
      out.push({ key: "revenue", href: "/intake?ask=4.1a" });
    }
  }
  if (x.email.contacts === 0) out.push({ key: "customers", href: "/customers" });
  if (x.content.social_channels === 0) out.push({ key: "channel", href: "/intake?ask=7.1" });
  return out;
}

/** Pure: add or remove an option, holding the side by side to its maximum. */
export function togglePick(picks: readonly SimOption[], o: SimOption): SimOption[] {
  const key = optionKey(o);
  if (picks.some((p) => optionKey(p) === key)) return picks.filter((p) => optionKey(p) !== key);
  if (picks.length >= SIM.max_options) return [...picks];
  return [...picks, o];
}

/* ── the whisker chart: expected profit, low to high, with the worst case ── */

export interface Whisker {
  key: string;
  label: string;
  /** Percent positions on the shared axis; null when profit wasn't worked out. */
  low: number | null;
  high: number | null;
  worst: number | null;
  text: string;
}

export interface WhiskerChart {
  zero: number;
  ticks: { at: number; label: string }[];
  rows: Whisker[];
  currency: string | null;
}

function step(span: number): number {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}

/** What a whisker is drawn from: a campaign option, or a price change (idea 43). */
export type WhiskerSource = Pick<OptionResult, "key" | "title" | "currency"> & {
  measures: { profit: Cell; worst: Cell };
};

/**
 * Pure: one whisker per option on one axis that always includes zero (an
 * effect is read against "nothing changes"). Only one currency can share an
 * axis (rule 1): with two, the chart is left out.
 */
export function whiskerChart(
  results: readonly WhiskerSource[],
  words: SimWords = ENGLISH_SIM(),
): WhiskerChart | null {
  const { tr, locale } = words;
  const currencies = new Set(results.map((r) => r.currency.toUpperCase()));
  if (currencies.size !== 1) return null;
  const currency = results[0]?.currency ?? null;
  const values: number[] = [0];
  for (const r of results) {
    const p = r.measures.profit;
    const w = r.measures.worst;
    if (p.status === "range") values.push(p.range.low, p.range.high);
    if (w.status === "range") values.push(w.range.low);
  }
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 100;
    max += 100;
  }
  const s = step(max - min);
  min = Math.floor(min / s) * s;
  max = Math.ceil(max / s) * s;
  const at = (v: number) => ((v - min) / (max - min)) * 100;
  const ticks: { at: number; label: string }[] = [];
  for (let v = min; v <= max + 1e-9; v += s) {
    ticks.push({
      at: at(v),
      label: valueText({ low: v, high: v }, "money", currency ?? "EUR", true, locale),
    });
  }
  return {
    zero: at(0),
    ticks,
    currency,
    rows: results.map((r) => {
      const p = r.measures.profit;
      const w = r.measures.worst;
      return {
        key: r.key,
        label: r.title,
        low: p.status === "range" ? at(p.range.low) : null,
        high: p.status === "range" ? at(p.range.high) : null,
        worst: w.status === "range" && p.status === "range" ? at(w.range.low) : null,
        text:
          p.status === "range"
            ? w.status === "range"
              ? tr("whisker.withWorst", {
                  range: valueText(p.range, "money", r.currency, false, locale),
                  worst: valueText(w.range, "money", r.currency, true, locale),
                })
              : valueText(p.range, "money", r.currency, false, locale)
            : tr("whisker.notWorkedOut"),
      };
    }),
  };
}

/* ── the ads chart beside the options: the one figure it doesn't print ── */

export interface AdsDays {
  key: string;
  name: string;
  /** Days of the chart's window the campaign was measured on. */
  days: number;
  window: number;
}

/** Pure: each drawn campaign's measured days of the chart's window; none without ads data. */
export function adsDays(ads: AdsChartModel | null | undefined): AdsDays[] {
  if (!ads) return [];
  return ads.campaigns.map((c) => ({
    key: `${c.platform ?? "meta"}:${c.campaign_ref}`,
    name: c.campaign_name,
    days: c.measured_days,
    window: ads.window.days,
  }));
}

/** The kind's label, for a card's mono kicker (English; the screen says "simulate.kind.<kind>"). */
export const KIND_LABEL: Record<SimOption["kind"], string> = {
  email: "Email",
  ads: "Meta ads",
  content: "Content",
};
