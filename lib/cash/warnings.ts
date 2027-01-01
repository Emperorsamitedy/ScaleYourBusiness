// "Money gets tight" — Phase 5 Session B (P5-08). Pure.
//
// The first week of the 13 whose CAUTIOUS end (the low end of the range)
// dips under the owner's buffer, or under an empty account when no buffer is
// stated, with the reason in words: the lumps due that week ("the VAT return
// (€3,900, quarterly)"), a quiet stretch where last year's same weeks ran
// under the normal week, or simply more going out than coming in.
//
// It is a warning for the owner to read, never a push to act (rule 26, and
// rule 12: nothing here proposes anything). The words state what the
// forecast shows and why; they never tell the owner to move, borrow, chase
// or pay anything, and warnings.test.ts holds them to that. The warning goes
// to the watch log (lib/watch/job.ts, logCashWarning) and from there to the
// weekly summary's "What I noticed"; nothing else is sent.
//
// L-4b: the sentence and reasons come from the "cashWords" catalogue through
// optional words, English by default — the watch log is written with the
// default, so what is stored stays English (rule 7); the screen's copy is in
// the reader's language. The log keeps the sentence's figures beside it
// (`facts`), and the owner's emails say it again from them in the owner's
// language (lib/watch/line). clearedSentence is only ever logged, in English,
// and read back by its pattern ("watchWords.log", lib/watch/words).

import { shortDate } from "../charts/model";
import { rangeOf } from "../i18n/range";
import type { CashReady, CashWeek, Range } from "./model";
import { CASH, wholeMoney } from "./model";
import type { Words } from "./words";
import { andList, cashEnglish, timesText } from "./words";

export interface TightWeek {
  index: number;
  start: string;
  end: string;
  balance: Range;
  line: number;
  line_kind: "buffer" | "zero";
  /** How far the cautious end falls under the line, in minor units (> 0). */
  shortfall: number;
  /** The hopeful end is under the line too. */
  both_ends: boolean;
  reasons: string[];
  sentence: string;
  /** The sentence's figures: `tightSentence(facts)` is `sentence`. */
  facts: TightFacts;
  /** What the watch log compares, so an unchanged warning is said once. */
  signature: string;
}

/** Words a warning never uses: it reports, it doesn't push (P5-08). */
export const PUSH_WORDS =
  /\b(should|must|need to|have to|you'll want|consider|try|recommend|urge|borrow|transfer|move money|chase|act now|urgent|immediately)\b/i;

/** One reason a week is tight, as figures: what `reasonText` says in any language. */
export type TightReason =
  | {
      kind: "quarterly";
      label: string;
      /** Set when the owner gave the cost no name: `label` is ScaleX's English for this category. */
      unnamed?: { category: string | null };
      amount_minor: number;
    }
  | { kind: "monthly"; amount_minor: number }
  | { kind: "debt"; count: number; amount_minor: number }
  | { kind: "quietWeek"; index: number }
  | { kind: "quietStretch"; count: number; low: number; high: number }
  | { kind: "outrun"; amount_minor: number }
  | { kind: "startClose"; amount_minor: number };

/**
 * The warning's figures, as the watch log keeps them beside its English
 * sentence, so an email can say it again in its reader's language.
 */
export interface TightFacts {
  /** The tight week is the one running now. */
  now: boolean;
  week_start: string;
  currency: string;
  low_minor: number;
  /** The hopeful end, when it is under the line too; null otherwise. */
  high_minor: number | null;
  line_kind: "buffer" | "zero";
  line_minor: number;
  reasons: TightReason[];
}

/** Pure: the reasons a week is tight, most specific first. */
export function tightReasons(f: CashReady, k: number): TightReason[] {
  const week = f.weeks[k]!;
  const reasons: TightReason[] = [];
  const total = (due: readonly { amount_minor: number }[]) =>
    due.reduce((s, d) => s + d.amount_minor, 0);

  // Lumps due that week: a quarterly cost by name; the monthly ones together.
  for (const d of week.due.filter((x) => x.cadence === "quarterly" && !x.debt)) {
    reasons.push({
      kind: "quarterly",
      label: d.label,
      ...(d.unnamed ? { unnamed: d.unnamed } : {}),
      amount_minor: d.amount_minor,
    });
  }
  // What goes out every week is no lump of this one.
  const monthly = week.due.filter(
    (x) => !x.debt && x.cadence !== "quarterly" && x.cadence !== "weekly",
  );
  if (monthly.length > 0) reasons.push({ kind: "monthly", amount_minor: total(monthly) });
  const debt = week.due.filter((x) => x.debt);
  if (debt.length > 0) {
    reasons.push({ kind: "debt", count: debt.length, amount_minor: total(debt) });
  }

  // A quiet stretch: last year's same weeks under the normal week, up to this one.
  const quiet: CashWeek[] = [];
  for (let j = k; j >= 0; j--) {
    const ly = f.weeks[j]!.last_year;
    if (ly === null || ly.index > CASH.quiet_index) break;
    quiet.unshift(f.weeks[j]!);
  }
  if (quiet.length === 1) {
    reasons.push({ kind: "quietWeek", index: quiet[0]!.last_year!.index });
  } else if (quiet.length > 1) {
    const idx = quiet.map((w) => w.last_year!.index);
    reasons.push({
      kind: "quietStretch",
      count: quiet.length,
      low: Math.min(...idx),
      high: Math.max(...idx),
    });
  }

  // Nothing lumpy and nothing quiet: the weeks to it take out more than they bring in.
  const nets = f.weeks.slice(0, k + 1).map((w) => w.net.low);
  const avg = nets.reduce((s, v) => s + v, 0) / nets.length;
  if (avg < 0 && reasons.length === 0) {
    reasons.push({ kind: "outrun", amount_minor: Math.round(-avg) });
  }
  if (reasons.length === 0) {
    reasons.push({ kind: "startClose", amount_minor: f.start.amount_minor });
  }
  return reasons;
}

/** Pure: one reason in words. */
function reasonText(r: TightReason, currency: string, { tr, locale }: Words): string {
  const whole = (minor: number) => wholeMoney(minor, currency, locale);
  const x1 = (v: number) => timesText(v, 1, locale);
  switch (r.kind) {
    case "quarterly":
      return tr("tight.quarterly", { label: r.label, amount: whole(r.amount_minor) });
    case "monthly":
      return tr("tight.monthly", { day: 1, amount: whole(r.amount_minor) });
    case "debt":
      return tr("tight.debt", { count: r.count, amount: whole(r.amount_minor) });
    case "quietWeek":
      return tr("tight.quietWeek", { index: x1(r.index) });
    case "quietStretch": {
      // "0.6 to 0.8×", or "0.3×" when both ends round alike.
      const [a, b] = [x1(r.low), x1(r.high)];
      const spread = a === b ? a : rangeOf(a.slice(0, -1), b, locale);
      return tr("tight.quietStretch", { count: r.count, spread });
    }
    case "outrun":
      return tr("tight.outrun", { amount: whole(r.amount_minor) });
    case "startClose":
      return tr("tight.startClose", { amount: whole(r.amount_minor) });
  }
}

/** Pure: the warning's sentence, from its figures. English by default. */
export function tightSentence(t: TightFacts, words: Words = cashEnglish()): string {
  const { tr, locale } = words;
  const whole = (minor: number) => wholeMoney(minor, t.currency, locale);
  return tr("tight.sentence", {
    when: t.now ? "now" : "later",
    day: shortDate(t.week_start, locale),
    low: whole(t.low_minor),
    line: t.line_kind,
    buffer: t.line_kind === "buffer" ? whole(t.line_minor) : "",
    both: t.high_minor !== null ? "yes" : "no",
    high: t.high_minor !== null ? whole(t.high_minor) : "",
    reasons: andList(
      t.reasons.map((r) => reasonText(r, t.currency, words)),
      locale,
    ),
  });
}

/** Pure: the first week whose cautious end dips under the line, or null. */
export function tightWeek(f: CashReady, words: Words = cashEnglish()): TightWeek | null {
  const line = f.line.amount_minor;
  const week = f.weeks.find((w) => w.balance.low < line);
  if (!week) return null;
  const cur = f.currency;
  const both = week.balance.high < line;
  const facts: TightFacts = {
    now: week.index === 0,
    week_start: week.start,
    currency: cur,
    low_minor: week.balance.low,
    high_minor: both ? week.balance.high : null,
    line_kind: f.line.kind,
    line_minor: line,
    reasons: tightReasons(f, week.index),
  };
  return {
    index: week.index,
    start: week.start,
    end: week.end,
    balance: week.balance,
    line,
    line_kind: f.line.kind,
    shortfall: line - week.balance.low,
    both_ends: both,
    reasons: facts.reasons.map((r) => reasonText(r, cur, words)),
    sentence: tightSentence(facts, words),
    facts,
    signature: `${week.start}|${f.line.kind}|${line}|${cur}`,
  };
}

/** The watch log's sentence when a warning logged before no longer holds. */
export function clearedSentence(f: CashReady): string {
  return f.line.kind === "buffer"
    ? `Cash: no week of the next ${CASH.horizon_weeks} dips under your ${wholeMoney(f.line.amount_minor, f.currency)} buffer at the cautious end any more.`
    : `Cash: no week of the next ${CASH.horizon_weeks} dips below zero at the cautious end any more.`;
}
