// One watch-log line in the language of the person who gets it: the weekly
// summary (lib/summary/compose) and the warning emails (lib/warnings/alerts).
//
// `watch_activity.detail` is written in English and never rewritten (rule 7).
// A line is said again, in this order:
//
//   1. from the figures its `meta` keeps, for the kinds whose sentence has
//      plurals or a list in it: a cash or stock warning, a goal's weekly
//      check, a competitor's change;
//   2. from its own English, read back through the "watchWords" catalogue
//      (lib/watch/words), its dates, amounts and names said the reader's way;
//   3. as stored, when it is neither: an entry from before its figures were
//      kept, or words a person or a model wrote.
//
// Amounts and dates come out in the reader's formats. Nothing here writes,
// reads the database or calls a model. Server only: it holds every catalogue.

import { sayServer } from "../../components/connections/server-words";
import type { ProgressExplain, ProgressVerdict } from "../care/progress-words";
import { checkDetail } from "../care/progress-words";
import { unnamedCostIn } from "../cash/cost-names";
import type { TightFacts, TightReason } from "../cash/warnings";
import { tightSentence } from "../cash/warnings";
import type { ChangeFacts, ChangeFlag } from "../competitors/changes";
import { changeIn } from "../competitors/changes";
import type { AppLocale } from "../i18n/locales";
import { oneStopTr } from "../i18n/punctuation";
import { trFor } from "../i18n/server-tr";
import { englishPatterns, matchStored } from "../i18n/stored";
import { titleIn } from "../proposals/title-words";
import type { StockWarningFacts } from "../stock/cover";
import { warningSentence } from "../stock/cover";
import { connectionLogWords, logWords } from "./words";

export interface LoggedLine {
  kind: string;
  /** The line as logged, in English. */
  detail: string;
  meta?: unknown;
}

const words = (locale: AppLocale, namespace: string) => ({
  tr: oneStopTr(trFor(locale, namespace)),
  locale,
});

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** A reason whose cost the owner gave no name: called by its category, in the reader's words. */
function reasonIn(r: TightReason, locale: AppLocale): TightReason {
  if (r.kind !== "quarterly" || !r.unnamed) return r;
  const label = unnamedCostIn(r.unnamed.category, locale);
  return label ? { ...r, label } : r;
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

/** The figures each reason of a cash warning needs before it can be said. */
const REASON_FIGURES: Readonly<Record<TightReason["kind"], readonly string[]>> = {
  quarterly: ["amount_minor"],
  monthly: ["amount_minor"],
  debt: ["count", "amount_minor"],
  quietWeek: ["index"],
  quietStretch: ["count", "low", "high"],
  outrun: ["amount_minor"],
  startClose: ["amount_minor"],
};

/** Pure: a cash warning's kept figures, when every one the sentence needs is there. */
function tightFacts(v: unknown): TightFacts | null {
  const f = record(v);
  const whole =
    f !== null &&
    typeof f.now === "boolean" &&
    isText(f.week_start) &&
    isText(f.currency) &&
    isNumber(f.low_minor) &&
    (f.high_minor === null || isNumber(f.high_minor)) &&
    (f.line_kind === "buffer" || f.line_kind === "zero") &&
    isNumber(f.line_minor) &&
    Array.isArray(f.reasons) &&
    f.reasons.length > 0 &&
    f.reasons.every((x) => {
      const reason = record(x);
      const needs = REASON_FIGURES[reason?.kind as TightReason["kind"]] as
        readonly string[] | undefined;
      if (!reason || !needs || !needs.every((k) => isNumber(reason[k]))) return false;
      return reason.kind !== "quarterly" || isText(reason.label);
    });
  return whole ? (f as unknown as TightFacts) : null;
}

/** The cases a goal's weekly check states: one this version doesn't know is not guessed at. */
const CHECK_KINDS: Readonly<Record<ProgressExplain["kind"], true>> = {
  not_in_care: true,
  under_care: true,
  watching: true,
  goal_new: true,
  no_baseline: true,
  few_days: true,
  no_current: true,
  path: true,
};

/** Pure: a stock warning's kept figures, when every one the sentence needs is there. */
function stockFacts(v: unknown): StockWarningFacts | null {
  const f = record(v);
  const stretch = record(f?.stretch);
  const whole =
    f !== null &&
    isText(f.name) &&
    isNumber(f.low) &&
    (f.high === null || isNumber(f.high)) &&
    (f.supplier === null || isText(f.supplier)) &&
    isNumber(f.lead_days) &&
    (f.stretch === null || isText(stretch?.ends_on) || isText(stretch?.starts_on));
  return whole ? (f as unknown as StockWarningFacts) : null;
}

/** The line from the figures kept beside it, in `locale`'s words; null when it keeps none, or not all. */
function fromFigures(
  kind: string,
  meta: Record<string, unknown>,
  detail: string,
  locale: AppLocale,
): string | null {
  switch (kind) {
    case "cash_warning": {
      const facts = tightFacts(meta.facts);
      if (!facts) return null;
      const reasons = facts.reasons.map((r) => reasonIn(r, locale));
      return tightSentence({ ...facts, reasons }, words(locale, "cashWords"));
    }
    case "stock_warning": {
      const facts = stockFacts(meta.facts);
      return facts && warningSentence(facts, words(locale, "stockWords"));
    }
    case "goal_progress":
      return String(record(meta.explain)?.kind) in CHECK_KINDS && typeof meta.verdict === "string"
        ? checkDetail(
            meta.verdict as ProgressVerdict,
            meta.explain as ProgressExplain,
            words(locale, "goalsWords"),
          )
        : null;
    case "competitor_change":
      return record(meta.facts)
        ? changeIn(
            detail,
            { flag: meta.flag as ChangeFlag, facts: meta.facts as ChangeFacts },
            words(locale, "competitorsWords"),
          )
        : null;
    default:
      return null;
  }
}

/** The rule lines of lib/proposals/new-rule: a proposal's title in them is said as the queue says it. */
const RULE_LINES: ReadonlySet<string> = new Set([
  "ruledOut",
  "ruledOutBegun",
  "ruleWaits",
  "ruleWaitsBegun",
  "ruleStopsUndo",
  "rulesUnread",
]);

/** A sentence that says one of the owner's rules held something, in the reader's language; any other as it came. */
export function ruleHeldIn(text: string, locale: AppLocale): string {
  const m = locale === "en" ? null : matchStored(text, "watchWords.log");
  if (!m || !RULE_LINES.has(m.key)) return text;
  const { title, ...rest } = m.values;
  return words(locale, "watchWords").tr(`log.${m.key}`, {
    ...rest,
    ...(title === undefined ? {} : { title: titleIn({ summary: title }, locale) ?? title }),
  });
}

/** An execution connection's label ("Meta ad management") in the reader's words; a brand as it is. */
function connectionLabel(english: string, locale: AppLocale): string {
  const hit = englishPatterns("connectionsWords.label").find(([, text]) => text === english);
  return hit ? trFor(locale, "connectionsWords")(`label.${hit[0]}`) : english;
}

/** One watch-log line in `locale`; its stored sentence when it can't be said again whole. */
export function lineIn(line: LoggedLine, locale: AppLocale): string {
  const { kind, detail } = line;
  if (locale === "en") return detail;
  if (kind === "held_by_rule") return ruleHeldIn(detail, locale);
  const meta = record(line.meta);
  if (meta) {
    try {
      const said = fromFigures(kind, meta, detail, locale);
      if (said !== null && said !== detail) return said;
    } catch {
      // Figures in a shape this version doesn't know: read the sentence instead.
    }
  }
  const w = words(locale, "watchWords");
  const connection = connectionLogWords(
    detail,
    w,
    (label) => connectionLabel(label, locale),
    (why) => {
      const said = sayServer(why, words(locale, "connectionsWords").tr, locale);
      return said === why ? null : said;
    },
  );
  return connection ?? logWords(detail, w);
}
