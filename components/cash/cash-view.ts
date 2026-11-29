// Pure helpers for Insights · Cash flow (P5-10): the words and the chart
// model the screen draws from GET /api/cash. No React, no fetch — tested
// in cash-view.test.ts.
//
// L-3b: the fixed words (labels, column titles, week names) come from the
// "cash" catalogue through optional words, English by default; figures and
// dates in the reader's locale, in the business's currency. L-4b: the
// sentences built from the forecast (the headline, the sources line, the
// chart's title, meta, foot and summary) come from the "cashWords"
// catalogue through optional `SentenceWords`, English by default; the
// basis names from "sheet".

import type { CashView } from "../../app/api/cash/route";
import type { CashForecast, CashReady, Range, SourceLine } from "../../lib/cash/model";
import { CASH, wholeMoney } from "../../lib/cash/model";
import type { ScenarioCell } from "../../lib/cash/scenarios";
import { cashEnglish } from "../../lib/cash/words";
import { shortDate } from "../../lib/charts/model";
import type { Basis } from "../report/basis";
import { basisName } from "../report/basis";
import { dayMonthYear } from "../../lib/i18n/format";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { englishTr } from "../../lib/i18n/tr";
import type { CashChartModel } from "../charts/CashChart";
import { num } from "../sheet/num";

/** The screen's words and the reader's locale: the "cash" catalogue. */
export interface CashWords {
  tr: Tr;
  locale: AppLocale;
}
const ENGLISH = (): CashWords => ({ tr: englishTr("cash"), locale: "en" });

/** The sentences' words: "cashWords", the basis names ("sheet"), and the locale (L-4b). */
export interface SentenceWords {
  tr: Tr;
  sheet: Tr;
  locale: AppLocale;
}
const SENTENCES = (): SentenceWords => ({ ...cashEnglish(), sheet: englishTr("sheet") });

const basisWord = (b: Basis, w: SentenceWords) => basisName(b, w.sheet);

/** Always on the screen, whatever state it is in (rule 26). The screen says it in the reader's language. */
export const PLANNING_NOTE = englishTr("cash")("planningNote");

/** A whole percent, "12%" — in another language its own way ("12 %"). */
export function percentText(whole: number, locale: AppLocale = "en"): string {
  if (locale === "en") return `${whole}%`;
  return new Intl.NumberFormat(intlTag(locale), {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(whole / 100);
}

/** A day the forecast names, in the reader's own date ("8 Nov 2025"). */
export function forecastDay(day: string, locale: AppLocale = "en"): string {
  return dayMonthYear(day, locale);
}

/** "€3,100 to €5,400" in the reader's language, or one figure when both ends round alike. */
export function rangeText(r: Range, currency: string, words: CashWords = ENGLISH()): string {
  const a = wholeMoney(r.low, currency, words.locale);
  const b = wholeMoney(r.high, currency, words.locale);
  return a === b ? a : words.tr("view.signedRange", { low: a, high: b });
}

/**
 * The head as the screen sets it (2026-11-18, "less text at once"): a short
 * title, and one line under it with the figures. A tight week is named in
 * the title and sized in the line; a clear forecast says so in the title
 * and what that means in the line; a refusal is its own headline.
 */
export function headTitle(view: CashView, words: SentenceWords = SENTENCES()): string {
  const f = view.forecast;
  if (f.status !== "ready" || !view.tight) return headline(view, words);
  return words.tr("view.headTight", {
    when: view.tight.index === 0 ? "now" : "later",
    day: shortDate(view.tight.start, words.locale),
  });
}

/** The line under the title; null when the title already says all there is (a refusal). */
export function headLede(
  view: CashView,
  words: SentenceWords = SENTENCES(),
  screen: CashWords = ENGLISH(),
): string | null {
  const f = view.forecast;
  if (f.status !== "ready") return null;
  const t = view.tight;
  if (!t) return screen.tr("warning.none");
  return words.tr("view.subTight", {
    low: wholeMoney(t.balance.low, f.currency, words.locale),
    line: t.line_kind,
    buffer: t.line_kind === "buffer" ? wholeMoney(t.line, f.currency, words.locale) : "",
  });
}

/** The three figures over the chart: cash today, the lowest point, the end of the 13 weeks. */
export interface CashTiles {
  today: { value: string; source: string; on: string | null; basis: Basis };
  lowest: { value: string; week: string; under: boolean };
  end: { value: string };
}

export function cashTiles(f: CashReady, words: CashWords = ENGLISH()): CashTiles {
  const { tr, locale } = words;
  const cur = f.currency;
  const low = f.weeks[f.lowest.index]!;
  return {
    today: {
      value: wholeMoney(f.start.amount_minor, cur, locale),
      source: f.start.source,
      on: f.start.on ? shortDate(f.start.on, locale) : null,
      basis: f.start.basis,
    },
    lowest: {
      value: wholeMoney(f.lowest.balance.low, cur, locale),
      week: tr("view.weekOf", { day: shortDate(low.start, locale) }),
      under: f.lowest.balance.low < f.line.amount_minor,
    },
    end: { value: rangeText(f.end, cur, words) },
  };
}

/** The page's main fact as one sentence: the browser tab's and the tests' wording. */
export function headline(view: CashView, words: SentenceWords = SENTENCES()): string {
  const { tr, locale } = words;
  const f = view.forecast;
  if (f.status !== "ready") return f.headline;
  if (view.tight) {
    return tr("view.headlineTight", {
      when: view.tight.index === 0 ? "now" : "later",
      day: shortDate(view.tight.start, locale),
      amount: wholeMoney(view.tight.balance.low, f.currency, locale),
    });
  }
  const weeks = num(CASH.horizon_weeks, 0, locale);
  return f.line.kind === "buffer"
    ? tr("view.headlineBuffer", {
        weeks,
        amount: wholeMoney(f.line.amount_minor, f.currency, locale),
      })
    : tr("view.headlineZero", { weeks });
}

/** The three inputs the sources line names, by their stable key, with their inline words. */
const SOURCES_LINE: Partial<Record<SourceLine["key"], string>> = {
  cash: "view.inline.cash",
  moneyIn: "view.inline.moneyIn",
  payout: "view.inline.payout",
};

/** The sources line, always shown: what the forecast is built on, in one line. */
export function sourcesLine(f: CashForecast, words: SentenceWords = SENTENCES()): string {
  const { tr, locale } = words;
  if (f.status !== "ready") {
    if (f.history) {
      return tr("view.sourcesHistory", {
        source: f.history.source,
        noun: f.history.noun,
        days: f.history.covered_days,
        from: shortDate(f.history.first_day, locale),
        to: shortDate(f.history.last_day, locale),
        // More than enough history (the cash figure is what's missing) reads
        // "8 of 8", not "13 of 8".
        complete: num(Math.min(f.history.complete_weeks, f.history.needed_weeks), 0, locale),
        needed: f.history.needed_weeks,
      });
    }
    return tr("view.sourcesNothing");
  }
  const parts = f.sources.flatMap((s) => {
    const inline = SOURCES_LINE[s.key];
    if (!inline) return [];
    const label = tr(inline);
    return [
      s.basis
        ? tr("view.sourcesPartBasis", { label, value: s.value, basis: basisWord(s.basis, words) })
        : tr("view.sourcesPart", { label, value: s.value }),
    ];
  });
  return tr("view.sourcesReady", { parts: parts.join(" · ") });
}

export function cashChartModel(
  f: CashReady,
  tightIndex: number | null,
  words: CashWords = ENGLISH(),
  sentences: SentenceWords = SENTENCES(),
): CashChartModel {
  const { tr, locale } = words;
  const s = sentences.tr;
  const cur = f.currency;
  const points = [
    {
      label: tr("view.today"),
      start: f.today,
      low: f.start.amount_minor,
      high: f.start.amount_minor,
    },
    ...f.weeks.map((w) => ({
      label: tr("view.weekOf", { day: shortDate(w.start, locale) }),
      start: w.start,
      low: w.balance.low,
      high: w.balance.high,
    })),
  ];
  const lineArgs = {
    line: f.line.kind,
    amount: f.line.kind === "buffer" ? wholeMoney(f.line.amount_minor, cur, locale) : "",
    day: tightIndex === null ? "" : shortDate(f.weeks[tightIndex]!.start, locale),
  };
  const pattern =
    f.pattern.kind === "season"
      ? s(f.pattern.growth ? "view.footGrowth" : "view.footSpan")
      : s("view.footRecent", { count: f.pattern.recent_complete });
  return {
    label: tr("view.chartLabel", { weeks: CASH.horizon_weeks }),
    title: s(tightIndex === null ? "view.titleAbove" : "view.titleUnder", lineArgs),
    meta: s("view.meta", {
      source: f.series.source,
      noun: f.series.noun,
      observed: basisWord("OBSERVED", sentences),
      stated: basisWord("STATED", sentences),
      assumed: basisWord("ASSUMED", sentences),
    }),
    foot: `${s("view.band")} ${pattern}`,
    summary: `${s("view.summary", {
      weeks: CASH.horizon_weeks,
      start: wholeMoney(f.start.amount_minor, cur, locale),
      end: rangeText(f.end, cur, words),
    })} ${s(tightIndex === null ? "view.summaryAbove" : "view.summaryUnder", lineArgs)}`,
    points,
    line: { amount: f.line.amount_minor, label: f.line.kind === "buffer" ? "BUFFER" : "ZERO" },
    tight: tightIndex === null ? null : tightIndex + 1,
    currency: cur,
  };
}

export interface WeekRow {
  key: string;
  week: string;
  money_in: string;
  going_out: string;
  due: string;
  balance: string;
  under: boolean;
}

/** The week-by-week table: every figure the chart draws, in words. */
export function weekRows(f: CashReady, words: CashWords = ENGLISH()): WeekRow[] {
  const { tr, locale } = words;
  const cur = f.currency;
  return f.weeks.map((w) => {
    const dated = w.fixed_out + w.debt_out;
    const out: Range = {
      low: dated + w.variable_out.low,
      high: dated + w.variable_out.high,
    };
    return {
      key: w.start,
      week: tr("view.weekOf", { day: shortDate(w.start, locale) }),
      money_in: rangeText(w.money_in, cur, words),
      going_out: rangeText(
        { low: Math.min(out.low, out.high), high: Math.max(out.low, out.high) },
        cur,
        words,
      ),
      due:
        w.due.length === 0
          ? "-"
          : w.due
              .map((d) => {
                const item = `${d.label} ${wholeMoney(d.amount_minor, cur, locale)}`;
                return d.set_aside ? tr("view.twelfth", { item }) : item;
              })
              .join(" · "),
      balance: rangeText(w.balance, cur, words),
      under: w.balance.low < f.line.amount_minor,
    };
  });
}

export interface ScenarioColumn {
  key: string;
  title: string;
  change: string;
  status: "ready" | "missing";
  lowest: string;
  lowest_week: string;
  end: string;
  vs_plain: string;
  tight: string;
  why: string | null;
  needs: { what: string; href: string }[];
}

const signedRange = (r: Range, cur: string, words: CashWords) => {
  const one = (v: number) =>
    v > 0 ? `+${wholeMoney(v, cur, words.locale)}` : wholeMoney(v, cur, words.locale);
  const a = one(r.low);
  const b = one(r.high);
  return a === b ? a : words.tr("view.signedRange", { low: a, high: b });
};

/** The plain forecast first, then each scenario, as columns. */
export function scenarioColumns(
  f: CashReady,
  tightIndex: number | null,
  cells: readonly ScenarioCell[],
  words: CashWords = ENGLISH(),
): ScenarioColumn[] {
  const { tr, locale } = words;
  const cur = f.currency;
  const weekOf = (day: string) => tr("view.weekOfLower", { day: shortDate(day, locale) });
  const tightWords = (k: number | null, of: CashReady) =>
    k === null ? tr("view.none") : weekOf(of.weeks[k]!.start);
  const plain: ScenarioColumn = {
    key: "plain",
    title: tr("view.plainTitle"),
    change: tr("view.plainChange"),
    status: "ready",
    lowest: wholeMoney(f.lowest.balance.low, cur, locale),
    lowest_week: weekOf(f.weeks[f.lowest.index]!.start),
    end: rangeText(f.end, cur, words),
    vs_plain: "-",
    tight: tightWords(tightIndex, f),
    why: null,
    needs: [],
  };
  return [
    plain,
    ...cells.map((c): ScenarioColumn => {
      if (c.status === "missing") {
        return {
          key: c.kind,
          title: c.title,
          change: "-",
          status: "missing",
          lowest: "-",
          lowest_week: "",
          end: "-",
          vs_plain: "-",
          tight: "-",
          why: c.why,
          needs: c.needs,
        };
      }
      const r = c.result;
      return {
        key: r.kind,
        title: r.title,
        change: r.change,
        status: "ready",
        lowest: wholeMoney(r.lowest.balance.low, cur, locale),
        lowest_week: weekOf(r.forecast.weeks[r.lowest.index]!.start),
        end: rangeText(r.end, cur, words),
        vs_plain: signedRange(r.vs_plain, cur, words),
        tight: r.tight === null ? tr("view.none") : weekOf(r.tight.start),
        why: null,
        needs: [],
      };
    }),
  ];
}

/** "Week 1 · 27 Oct", for the scenario week pickers. */
export function weekOptions(
  f: CashReady,
  words: CashWords = ENGLISH(),
): { value: number; label: string }[] {
  const { tr, locale } = words;
  return f.weeks.map((w) => ({
    value: w.index,
    label: tr("view.weekOption", {
      n: num(w.index + 1, 0, locale),
      day: shortDate(w.start, locale),
    }),
  }));
}

/* ── Said plainly (2026-11-29, the canvas design the owner approved) ──
   The same forecast in the owner's words: "if sales are slow" and "if sales
   are good" for the two ends of the range, the starting balance and its age
   said out loud, a week marked overdrawn or under the line as it is, and a
   what-if said as one result. Every figure is the one the forecast works
   out; nothing here computes a new one. The words are "cash.plain". */

const PLAIN = (): CashWords => ({ tr: englishTr("cash.plain"), locale: "en" });

const nowOr = (index: number) => (index === 0 ? "now" : "later");

/** "€26,039 to €58,005", or one figure when both ends round alike. */
export function plainRange(r: Range, currency: string, w: CashWords = PLAIN()): string {
  const a = wholeMoney(r.low, currency, w.locale);
  const b = wholeMoney(r.high, currency, w.locale);
  return a === b ? a : w.tr("range", { low: a, high: b });
}

/** The page's title, from the first tight week or the line it stays above. */
export function plainTitle(view: CashView, w: CashWords = PLAIN()): string {
  const f = view.forecast;
  if (f.status !== "ready") return f.headline;
  const t = view.tight;
  if (t) return w.tr("title.short", { when: nowOr(t.index), day: shortDate(t.start, w.locale) });
  return f.line.kind === "buffer"
    ? w.tr("title.clearBuffer", {
        weeks: CASH.horizon_weeks,
        amount: wholeMoney(f.line.amount_minor, f.currency, w.locale),
      })
    : w.tr("title.clearZero", { weeks: CASH.horizon_weeks });
}

/** The bills a week carries: their total, and their day when they share one. */
export function weekBills(week: Pick<CashReady["weeks"][number], "due">): {
  total: number;
  day: string | null;
} {
  const total = week.due.reduce((s, d) => s + d.amount_minor, 0);
  const days = new Set(week.due.map((d) => d.on));
  return { total, day: days.size === 1 ? [...days][0]! : null };
}

/** The line under the title: why the week runs short, in the forecast's own figures. */
export function plainLede(view: CashView, w: CashWords = PLAIN()): string | null {
  const f = view.forecast;
  if (f.status !== "ready") return null;
  const { tr, locale } = w;
  const money = (v: number) => wholeMoney(v, f.currency, locale);
  const t = view.tight;
  if (!t) {
    return tr(f.line.kind === "buffer" ? "lede.clearBuffer" : "lede.clearZero", {
      low: money(f.lowest.balance.low),
      amount: money(f.line.amount_minor),
    });
  }
  const week = f.weeks[t.index]!;
  const bills = weekBills(week);
  const parts: string[] = [];
  const start = money(f.start.amount_minor);
  if (t.index === 0) {
    parts.push(
      bills.total > 0
        ? tr(bills.day ? "lede.startBills" : "lede.startBillsWeek", {
            start,
            bills: money(bills.total),
            day: bills.day ? shortDate(bills.day, locale) : "",
          })
        : tr("lede.start", { start }),
    );
  } else if (bills.total > 0) {
    parts.push(
      tr(bills.day ? "lede.bills" : "lede.billsWeek", {
        bills: money(bills.total),
        day: shortDate(bills.day ?? t.start, locale),
      }),
    );
  }
  parts.push(
    tr("lede.ends", {
      when: nowOr(t.index),
      day: shortDate(t.start, locale),
      low: money(Math.abs(t.balance.low)),
      lowSign: t.balance.low < 0 ? "neg" : "pos",
      high: money(Math.abs(t.balance.high)),
      highSign: t.balance.high < 0 ? "neg" : "pos",
    }),
  );
  if (t.line_kind === "buffer") {
    parts.push(tr(t.both_ends ? "lede.bothUnder" : "lede.slowUnder", { amount: money(t.line) }));
  }
  return parts.join(" ");
}

/** Whether the starting balance is the owner's own word, so it can be updated from here. */
export const startIsTold = (f: CashReady): boolean =>
  f.start.source_key === "told" || f.start.source_key === "estimate";

/** The head's three quiet figures: the start, the lowest point, the end of the weeks. */
export interface PlainFigure {
  key: "start" | "lowest" | "end";
  value: string;
  label: string;
  negative: boolean;
}

export function plainFigures(f: CashReady, w: CashWords = PLAIN()): PlainFigure[] {
  const { tr, locale } = w;
  const money = (v: number) => wholeMoney(v, f.currency, locale);
  const low = f.weeks[f.lowest.index]!;
  const last = f.weeks[f.weeks.length - 1]!;
  return [
    {
      key: "start",
      value: money(f.start.amount_minor),
      label: f.start.on
        ? tr("fig.startOn", { day: shortDate(f.start.on, locale), source: f.start.source })
        : tr("fig.start", { source: f.start.source }),
      negative: f.start.amount_minor < 0,
    },
    {
      key: "lowest",
      value: money(f.lowest.balance.low),
      label: tr("fig.lowest", { when: nowOr(low.index), day: shortDate(low.start, locale) }),
      negative: f.lowest.balance.low < 0,
    },
    {
      key: "end",
      value: plainRange(f.end, f.currency, w),
      label: tr("fig.end", { day: shortDate(last.end, locale) }),
      negative: false,
    },
  ];
}

/** A week's mark: overdrawn when it can go below zero, else under the line, else none. */
export function weekMark(
  balance: Range,
  line: { amount_minor: number; kind: "buffer" | "zero" },
): "overdrawn" | "under" | null {
  if (balance.low < 0) return "overdrawn";
  if (balance.low < line.amount_minor) return "under";
  return null;
}

/** "Bills on 1 Dec, €4,805: Studio and shop unit €1,450, …", or null for a week with none. */
export function billsLine(
  week: Pick<CashReady["weeks"][number], "due">,
  currency: string,
  w: CashWords = PLAIN(),
): string | null {
  if (week.due.length === 0) return null;
  const { tr, locale } = w;
  const b = weekBills(week);
  const items = week.due
    .map((d) => {
      const item = `${d.label} ${wholeMoney(d.amount_minor, currency, locale)}`;
      return d.set_aside ? tr("twelfth", { item }) : item;
    })
    .join(", ");
  return tr(b.day ? "bills.on" : "bills.week", {
    day: b.day ? shortDate(b.day, locale) : "",
    total: wholeMoney(b.total, currency, locale),
    items,
  });
}

/** How a what-if's end compares with the plain forecast's, in words. */
export function diffWords(r: Range, currency: string, w: CashWords = PLAIN()): string {
  const { tr, locale } = w;
  const m = (v: number) => wholeMoney(Math.abs(v), currency, locale);
  const lo = Math.min(r.low, r.high);
  const hi = Math.max(r.low, r.high);
  if (m(lo) === m(0) && m(hi) === m(0)) return tr("diff.same");
  if (hi <= 0) {
    return m(lo) === m(hi)
      ? tr("diff.less", { amount: m(lo) })
      : tr("diff.lessRange", { low: m(hi), high: m(lo) });
  }
  if (lo >= 0) {
    return m(lo) === m(hi)
      ? tr("diff.more", { amount: m(hi) })
      : tr("diff.moreRange", { low: m(lo), high: m(hi) });
  }
  return tr("diff.mixed", { less: m(lo), more: m(hi) });
}

/** When a what-if runs short, and how low it goes if sales are slow. */
export function shortWords(
  r: { tight: { index: number; start: string } | null; lowest: CashReady["lowest"] },
  currency: string,
  w: CashWords = PLAIN(),
): string {
  const { tr, locale } = w;
  if (r.tight === null) return tr("short.never");
  return tr("short.when", {
    when: nowOr(r.tight.index),
    day: shortDate(r.tight.start, locale),
    lowest: wholeMoney(r.lowest.balance.low, currency, locale),
  });
}
