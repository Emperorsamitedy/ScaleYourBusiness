"use client";

// Insights · Watching — the owner's Watching design (2026-10-17) on the
// watch status screen of Session H (P1-47/48) and P2-24. Answers "what is
// it doing right now" with real activity only: the day count comes from
// the mode decision, every signal is a series a connection actually
// holds (judged by the anomaly layer's own rules, lib/watch/watch-view),
// every note and log line is a watch_activity row for work performed.
// Module selection (P1-48), the weekly summary's switch (idea 42) and
// phone alerts (idea 53) moved to their own settings screen on 2026-11-15
// (/settings, WatchSettingsScreen below): this screen says what is
// being watched, and one line at its foot points to where they now live.
//
// L-3a: the screen's words are the "watch" catalogue in the reader's
// language, and every figure and date their own writing. A signal's noun,
// a rule's text and a log line are written by lib/ (L-4 of
// TASKS-LANGUAGES.md) or stored as they happened; L-4a reads them in the
// reader's language through lib/watch/words ("watchWords").

import "../../app/watch.css";
import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Fold } from "../sheet/Fold";
import { BusinessKicker } from "../nav/BusinessKicker";
import { PageHead, SheetCard } from "../sheet/PageHead";
import type { Manner } from "../../lib/assistant/manner";
import { AssistantCard } from "./AssistantForm";
import { InstallCard } from "./InstallCard";
import { PhoneAlertsCard } from "./PhoneAlertsCard";
import { Spark, Trend } from "../charts/Viz";
import { Sheet } from "../ui/Sheet";
import { WhyFold } from "../report/WhyFold";
import { moneyText, num } from "../sheet/num";
import { useAppLocale, useTr } from "../sheet/useTr";
import { minorUnitExponent } from "../../lib/core/money";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { WatchReading } from "../../lib/watch/signals";
import type { SignalStatus, WatchDays, WatchSignal } from "../../lib/watch/watch-view";
import {
  NOTED_KINDS,
  anomalySpan,
  notedLines,
  parseInstant,
  watchDays,
} from "../../lib/watch/watch-view";
import { MIN_BASELINE_DAYS, RUN_DAYS } from "../../lib/anomaly/baseline";
import type { OutsideView } from "../../lib/signals/view";
import { quietHolidayReasons } from "../signals/holiday-words";
import type { WatchWords } from "../../lib/watch/words";
import {
  logWords,
  moduleWords,
  plainLogWords,
  plainRuleWords,
  ruleWords,
  signalNoun,
  sourceWords,
} from "../../lib/watch/words";
import { Retry } from "../sheet/Retry";

/** L-4a: the watch's lib-built words in the reader's language. */
function useWatchWords(): WatchWords {
  return useTr("watchWords");
}

interface LogEntry {
  at: string;
  kind: string;
  detail: string;
  /** The same line in the reader's language (lib/watch/line). */
  line?: string;
  /** What the line is about, when the line itself doesn't say (a goal's statement). */
  subject?: string | null;
  /** A goal check's verdict (lib/care/progress), and the day judging starts while it is too soon. */
  verdict?: string;
  judged_from?: string;
}
/** A line with what it is about in front: "this goal is off track" names the goal. */
const aboutLine = (e: LogEntry, line: string): string =>
  e.subject ? `${e.subject} · ${line}` : line;

interface WatchView {
  decision: {
    mode: "instant" | "watching";
    watch_weeks: number | null;
    review_at: string;
  } | null;
  days_remaining: number | null;
  /** P2-24: each rule says whether code enforces it yet. */
  thresholds: { text: string; enforced: boolean }[];
  /** Open anomalies that crossed an enforced rule. */
  interruptions: { id: string; detail: string; detected_at: string; metric_key: string }[];
  log: LogEntry[];
}
interface ModulesView {
  /** `why` marks a switch that isn't "for when I start acting" (P5-18's team module). */
  modules: { module: string; enabled: boolean; why?: string }[];
  analytics: { enabled: boolean; fixed: boolean; why: string };
}
/** Idea 42: the weekly summary email switch (GET /api/summary). */
export interface SummaryView {
  enabled: boolean;
  owner: boolean;
  in_care: boolean;
  sending: boolean;
  configured: boolean;
  last_sent_at: string | null;
  /** The next run by the real schedule, on the business's own calendar (lib/summary/next). */
  next?: { weekday: "monday" | "sunday"; in_days: number };
  /** P6-07: email (the default), WhatsApp, or both. */
  channel?: "email" | "whatsapp" | "both";
  /** Warnings sent at once (2026-11-20): one email the day a warning appears. On unless switched off. */
  warnings?: boolean;
  whatsapp?: {
    /** This server can send it. */
    can_send: boolean;
    opted_in: boolean;
    /** The last three digits only ("•••123"). */
    number: string | null;
    opted_in_at: string | null;
    /** The caller is the owner the summary goes to: only they can give a number. */
    yours: boolean;
  };
}

const DAY_MS = 86_400_000;
/** The window THIN is judged over (lib/watch/watch-view THIN_RULE). */
const THIN_WINDOW_DAYS = 28;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "26 Oct" / "Mon 26 Oct", in UTC so server and browser agree; another language writes its own. */
export function dayText(iso: string, weekday = false, locale: AppLocale = "en"): string {
  const d = new Date(parseInstant(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
  if (locale !== "en") {
    return new Intl.DateTimeFormat(intlTag(locale), {
      day: "numeric",
      month: "short",
      ...(weekday ? { weekday: "short" as const } : {}),
      timeZone: "UTC",
    }).format(d);
  }
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return weekday ? `${WEEKDAYS[d.getUTCDay()]} ${day}` : day;
}

const STATUS_CLASS: Record<SignalStatus, string> = {
  steady: "ok",
  drifting: "drift",
  interrupted: "alarm",
  thin: "low",
};

/** A signal's state said plainly: a drift says which way it went (2026-11-23). */
function statusKey(s: WatchSignal): "steady" | "interrupted" | "thin" | "up" | "down" | "unusual" {
  if (s.status !== "drifting") return s.status;
  return s.direction === "drop" ? "down" : s.direction === "spike" ? "up" : "unusual";
}

/** A per-day figure: whole units from 100 up, cents below; counts to one decimal when small. */
function perDay(signal: WatchSignal, value: number, locale: AppLocale): string {
  if (signal.currency === null) return num(value, value < 100 ? 1 : 0, locale);
  const exp = minorUnitExponent(signal.currency);
  const major = value / 10 ** exp;
  return Math.abs(major) < 100
    ? moneyText(Math.round(value), signal.currency, locale)
    : moneyText(Math.round(major) * 10 ** exp, signal.currency, locale);
}

function weeks(signal: WatchSignal, locale: AppLocale): string {
  if (signal.last_week === null) return "-";
  const last = perDay(signal, signal.last_week, locale);
  return signal.first_week === null
    ? last
    : `${perDay(signal, signal.first_week, locale)} → ${last}`;
}

/** One day's figure: a count is whole, so it is printed whole. */
function dayFigure(signal: WatchSignal, value: number, locale: AppLocale): string {
  return signal.currency === null && Number.isInteger(value)
    ? num(value, 0, locale)
    : perDay(signal, value, locale);
}

/** The signal's days since the watch began, the open anomaly's days tinted. */
function SignalSpark({ signal, label }: { signal: WatchSignal; label: string }) {
  const locale = useAppLocale();
  const days = signal.series ?? [];
  return (
    <Spark
      values={days.map((p) => p.value)}
      labels={days.map((p) => dayText(p.date, false, locale))}
      format={(v) => dayFigure(signal, v, locale)}
      label={label}
      span={anomalySpan(days, signal.since)}
      width={96}
    />
  );
}

/**
 * A signal opened in place (docs/DASHBOARD-OVERHAUL.md, L9): the days the
 * row's small line is drawn from, large enough to read, with the figures the
 * row states and each day's own reading. Nothing is worked out here that the
 * row does not already hold: the series is the one the watch read.
 */
function SignalSheet({
  signal,
  name,
  outside,
  onClose,
}: {
  signal: WatchSignal | null;
  /** The signal as the table names it. */
  name: string;
  /** The public holidays of the days shown, when the country has a calendar. */
  outside: OutsideView | null;
  onClose: () => void;
}) {
  const t = useTranslations("watch");
  const ww = useWatchWords();
  // The sheet itself stays in the page and is only opened and closed: taken
  // away whole, it could not hand the cursor back to the row that opened it.
  return (
    <Sheet
      open={signal !== null}
      onClose={onClose}
      title={name}
      kicker={
        signal ? `${t("signals.col.from")} · ${sourceWords(signal.read_from, ww)}` : undefined
      }
      width={560}
    >
      {signal && <SignalDays signal={signal} name={name} outside={outside} />}
    </Sheet>
  );
}

function SignalDays({
  signal,
  name,
  outside,
}: {
  signal: WatchSignal;
  name: string;
  outside: OutsideView | null;
}) {
  const t = useTranslations("watch");
  const locale = useAppLocale();
  const { tr: signalsTr } = useTr("signals");
  const days = signal.series ?? [];
  const read = days.flatMap((p) => (p.value === null ? [] : [{ date: p.date, value: p.value }]));
  // S-6: a quiet day that was a public holiday says so beside it; its figure is untouched.
  const holidayReasons = quietHolidayReasons(outside, read, signalsTr, locale);
  const latest = read.at(-1) ?? null;
  const high = read.reduce<(typeof read)[number] | null>(
    (best, p) => (best === null || p.value > best.value ? p : best),
    null,
  );
  const low = read.reduce<(typeof read)[number] | null>(
    (best, p) => (best === null || p.value < best.value ? p : best),
    null,
  );
  const figure = (p: { date: string; value: number } | null): string =>
    p === null ? "-" : `${dayFigure(signal, p.value, locale)} · ${dayText(p.date, false, locale)}`;
  return (
    <>
      <p className="wt-sig-status">
        <span className={`word ${STATUS_CLASS[signal.status]}`}>
          {t(`status.${statusKey(signal)}`)}
        </span>
        {signal.since && (
          <span>
            {t(signal.direction === "drop" ? "signals.below" : "signals.above", {
              date: dayText(signal.since, false, locale),
            })}
          </span>
        )}
      </p>
      <Trend
        points={days.map((p) => ({ label: dayText(p.date, false, locale), value: p.value }))}
        format={(v) => dayFigure(signal, v, locale)}
        label={`${name} · ${t("signals.col.daily")}`}
        columns={[t("signals.col.daily"), name]}
        step={signal.currency === null ? 1 : 10 ** minorUnitExponent(signal.currency)}
      />
      <dl className="wt-sig-figs">
        <div>
          <dt>{t("signals.col.perDay", { week: 1 })}</dt>
          <dd>{weeks(signal, locale)}</dd>
        </div>
        <div>
          <dt>{t("signals.latest")}</dt>
          <dd>{figure(latest)}</dd>
        </div>
        <div>
          <dt>{t("signals.high")}</dt>
          <dd>{figure(high)}</dd>
        </div>
        <div>
          <dt>{t("signals.low")}</dt>
          <dd>{figure(low)}</dd>
        </div>
        <div>
          <dt>{t("signals.col.days")}</dt>
          <dd>{num(signal.readings, 0, locale)}</dd>
        </div>
      </dl>
      {read.length > 0 && (
        <Fold summary={t("signals.col.daily")}>
          <table className="rt wt-sig-days">
            <tbody>
              {[...read].reverse().map((p) => (
                <tr key={p.date}>
                  <th scope="row">{dayText(p.date, true, locale)}</th>
                  <td className="num">{dayFigure(signal, p.value, locale)}</td>
                  <td className="wt-sig-why">{holidayReasons.get(p.date.slice(0, 10)) ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Fold>
      )}
    </>
  );
}

/**
 * The weeks as one bar (2026-11-23, said plainly): how many days are left,
 * when it started and ends, and what happens after.
 */
function DayStrip({ w }: { w: WatchDays }) {
  const t = useTranslations("watch");
  const locale = useAppLocale();
  const complete = w.days_remaining === 0;
  const span = { start: dayText(w.start, true, locale), end: dayText(w.end, true, locale) };
  return (
    <section className="wt-days" aria-label={t("days.label", { day: w.day, of: w.of })}>
      <p className="wt-days-head">
        <b>
          {complete
            ? t("days.allDone", { count: w.of })
            : t("days.left", { count: w.days_remaining })}
        </b>
        <span>{t(complete ? "days.spanDone" : "days.span", span)}</span>
      </p>
      <ol className="wt-strip" aria-hidden="true" style={{ ["--wt-of" as string]: w.of }}>
        {Array.from({ length: w.of }, (_, i) => i + 1).map((d) => (
          <li
            key={d}
            className={`wt-day${d < w.day || complete ? " past" : ""}${d === w.day && !complete ? " today" : ""}`}
          />
        ))}
      </ol>
      <p className="wt-after">
        {complete
          ? t("days.afterDone")
          : t.rich("days.after", {
              date: dayText(w.end, false, locale),
              b: (chunks) => <b>{chunks}</b>,
            })}
      </p>
    </section>
  );
}

/** What Lex reads every day: one card a signal, its figure now and which way it is going. */
function SignalsCard({ reading }: { reading: WatchReading }) {
  const t = useTranslations("watch");
  const ww = useWatchWords();
  const locale = useAppLocale();
  const { signals } = reading;
  // The signal opened in place, by its key: read again from the list, so the
  // sheet shows the latest reading when the watch is read again behind it.
  const [open, setOpen] = useState<string | null>(null);
  const opened = signals.find((x) => x.key === open) ?? null;
  /** A signal as the cards name it: with its currency when two share a noun. */
  const nameOf = (x: WatchSignal): string =>
    signalNoun(x.metric_key, x.noun, ww) +
    (x.currency && signals.filter((y) => y.noun === x.noun).length > 1 ? ` (${x.currency})` : "");
  const hasThin = signals.some((s) => s.status === "thin");
  const hasDrift = signals.some((s) => s.status === "drifting" || s.status === "interrupted");
  const foot =
    hasThin || hasDrift ? (
      <Fold>
        {hasThin && (
          <p>{t("signals.thinRule", { min: MIN_BASELINE_DAYS, of: THIN_WINDOW_DAYS })}</p>
        )}
        {hasDrift && <p>{t("signals.driftRule", { days: RUN_DAYS })}</p>}
      </Fold>
    ) : undefined;
  return (
    <SheetCard title={t("signals.label")} foot={foot}>
      {signals.length === 0 ? (
        <p className="wt-empty">
          {reading.connections === 0
            ? t.rich("signals.connect", {
                a: (chunks) => <Link href="/connections">{chunks}</Link>,
              })
            : t("signals.noDaily")}
        </p>
      ) : (
        <ul className="wt-sigs">
          {signals.map((s) => {
            const source = sourceWords(s.read_from, ww);
            const name = t("signals.name", { noun: nameOf(s) });
            return (
              <li
                key={s.key}
                className={`wt-sig ${STATUS_CLASS[s.status]}${open === s.key ? " on" : ""}`}
              >
                {/* The name is the card's control, and it covers the whole card. */}
                <button
                  type="button"
                  className="wt-pick"
                  aria-haspopup="dialog"
                  onClick={() => setOpen(s.key)}
                >
                  {name}
                </button>
                <p className="wt-sig-now">
                  {s.last_week === null ? "-" : perDay(s, s.last_week, locale)}
                </p>
                <p
                  className={`word ${STATUS_CLASS[s.status]}`}
                  title={
                    s.since
                      ? t(s.direction === "drop" ? "signals.below" : "signals.above", {
                          date: dayText(s.since, false, locale),
                        })
                      : undefined
                  }
                >
                  {t(`status.${statusKey(s)}`)}
                </p>
                <p className="wt-sig-was">
                  {s.first_week === null
                    ? t("signals.from", { source })
                    : t("signals.firstWeek", { value: perDay(s, s.first_week, locale) })}
                </p>
                <div className="wt-spark">
                  <SignalSpark signal={s} label={`${name}: ${weeks(s, locale)}`} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <SignalSheet
        signal={opened}
        name={opened ? nameOf(opened) : ""}
        outside={reading.outside ?? null}
        onClose={() => setOpen(null)}
      />
    </SheetCard>
  );
}

/** How many noticed lines show before the rest fold away. */
const FIRST_NOTES = 5;

/**
 * A long line's headline: what stands before its figures ("Money could get
 * tight this week"). Null when the line is short enough to be read whole.
 */
export function noteHead(line: string): string | null {
  if (line.length <= 100) return null;
  // A colon inside a time ("14:00") or an address is not the end of a headline.
  const at = line.search(/\s*(?::\s+|：)/u);
  return at > 12 && at < 100 ? line.slice(0, at) : null;
}

/**
 * What Lex noticed and left alone. A long line is said in its first words,
 * with its figures and its working, as stored, one press away.
 */
function NotedCard({ log, w }: { log: LogEntry[]; w: WatchDays }) {
  const t = useTranslations("watch");
  const { tr: said } = useTr("watch");
  const ww = useWatchWords();
  const locale = useAppLocale();
  const noted = notedLines(log, w);
  const row = (e: LogEntry, i: number) => {
    const plain = plainLogWords(e.detail, ww, (k, v) => said(`plain.${k}`, v));
    // A stored line dates in figures ("2026-12-26"); read here as a day.
    const line = aboutLine(e, plain ?? e.line ?? logWords(e.detail, ww)).replace(
      /\b\d{4}-\d{2}-\d{2}\b/g,
      (d) => dayText(d, false, locale),
    );
    const head = noteHead(line);
    return (
      <li key={`${e.at}-${e.kind}-${i}`}>
        <span className="wt-at">{dayText(e.at, false, locale)}</span>
        <div>
          <p>{head ?? line}</p>
          {(head !== null || plain !== null) && (
            <Fold summary={t("activity.details")}>
              {head !== null && <p>{line}</p>}
              {plain !== null && <p className="wt-work">{e.line ?? logWords(e.detail, ww)}</p>}
            </Fold>
          )}
        </div>
      </li>
    );
  };
  return (
    <SheetCard title={t("noted.title")}>
      {noted.length === 0 ? (
        <p className="wt-empty">{t("noted.empty")}</p>
      ) : (
        <>
          <ul className="wt-notes">{noted.slice(0, FIRST_NOTES).map(row)}</ul>
          {noted.length > FIRST_NOTES && (
            <Fold summary={t("activity.more", { count: noted.length - FIRST_NOTES })}>
              <ul className="wt-notes">{noted.slice(FIRST_NOTES).map(row)}</ul>
            </Fold>
          )}
        </>
      )}
    </SheetCard>
  );
}

/**
 * Each goal once, with its latest weekly check (2026-11-23): the log used to
 * carry every goal's line every week. Drawn only when a goal has been checked.
 */
function GoalsCard({ log }: { log: LogEntry[] }) {
  const t = useTranslations("watch");
  const { tr: goalTr } = useTr("goalsWords");
  const ww = useWatchWords();
  const locale = useAppLocale();
  const seen = new Set<string>();
  const goals = log.filter((e) => {
    if (e.kind !== "goal_progress" || !e.subject || seen.has(e.subject)) return false;
    seen.add(e.subject);
    return true;
  });
  if (goals.length === 0) return null;
  return (
    <SheetCard title={t("goals.title")}>
      <ul className="wt-goals">
        {goals.map((g) => (
          <li key={g.subject}>
            <Link href="/progress">{g.subject}</Link>
            <span>
              {g.judged_from
                ? t("goals.from", { date: dayText(g.judged_from, false, locale) })
                : g.verdict
                  ? goalTr(`check.verdict.${g.verdict}`)
                  : (g.line ?? logWords(g.detail, ww))}
            </span>
          </li>
        ))}
      </ul>
    </SheetCard>
  );
}

/** Everything Lex read and checked: folded, for anyone who wants it. */
function ActivityCard({ log }: { log: LogEntry[] }) {
  const t = useTranslations("watch");
  const ww = useWatchWords();
  const locale = useAppLocale();
  const work = log.filter((e) => !NOTED_KINDS.has(e.kind) && e.kind !== "goal_progress");
  const row = (e: LogEntry, i: number) => (
    <li key={`${e.at}-${e.kind}-${i}`}>
      <span className="wt-at">{dayText(e.at, false, locale)}</span>
      <p>{aboutLine(e, e.line ?? logWords(e.detail, ww))}</p>
    </li>
  );
  return (
    <section className="wt-log">
      <Fold summary={t("activity.label")} className="on-desk wt-log-fold">
        {work.length === 0 ? (
          <p className="wt-empty">{t("activity.empty")}</p>
        ) : (
          <>
            <ul className="wt-notes">{work.slice(0, 8).map(row)}</ul>
            {work.length > 8 && (
              <Fold
                summary={t("activity.more", { count: Math.min(work.length, 20) - 8 })}
                className="on-desk"
              >
                <ul className="wt-notes">{work.slice(8, 20).map(row)}</ul>
              </Fold>
            )}
          </>
        )}
      </Fold>
    </section>
  );
}

/** What would end the watch early, said plainly; the rule as code still decides. */
function RulesCard({ thresholds }: { thresholds: WatchView["thresholds"] }) {
  const t = useTranslations("watch");
  const { tr: said } = useTr("watch");
  const ww = useWatchWords();
  return (
    <SheetCard
      title={t("rules.label")}
      foot={
        <p className="wt-how">
          {t.rich("rules.how", { a: (chunks) => <Link href="/mode">{chunks}</Link> })}
        </p>
      }
    >
      <ul className="wt-rules">
        {thresholds.map((r) => (
          <li key={r.text}>
            <span>
              {plainRuleWords(r.text, (k, v) => said(`plain.${k}`, v)) ?? ruleWords(r.text, ww)}
            </span>
            <span className={`word ${r.enforced ? "ok" : "low"}`}>
              {r.enforced ? t("rules.checked") : t("rules.notChecked")}
            </span>
          </li>
        ))}
      </ul>
    </SheetCard>
  );
}

/**
 * I-45b: what was noticed when no watch is running (instant mode, or no
 * decision yet), review alerts among them. Dated by day, since there is no
 * watch day to number them by; drawn only when there is a line to show.
 */
function NoticedCard({ log }: { log: LogEntry[] }) {
  const t = useTranslations("watchNoticed");
  const locale = useAppLocale();
  const noted = notedLines(log, null);
  const newest = noted[0];
  if (!newest) return null;
  const fresh = Date.now() - parseInstant(newest.at) < 2 * DAY_MS;
  return (
    <SheetCard title={t("title")}>
      <ul className="wt-notes">
        {noted.map((e, i) => (
          <li key={`${e.at}-${e.kind}-${i}`}>
            <span className="wt-at">{dayText(e.at, false, locale)}</span>
            <p>
              {i === 0 && fresh ? (
                <span className="marked">{aboutLine(e, e.line ?? e.detail)}</span>
              ) : (
                aboutLine(e, e.line ?? e.detail)
              )}
            </p>
          </li>
        ))}
      </ul>
    </SheetCard>
  );
}

/** The four warnings that email the owner, in the order the card lists them (lib/push/plan WARNING_KINDS). */
export const WARNING_LINES = [
  "cash_warning",
  "stock_warning",
  "goal_alert",
  "season_warning",
] as const;

function ModulesCard({
  modules,
  unsaved,
  onToggle,
}: {
  modules: ModulesView;
  /** The last switch pressed here didn't save. */
  unsaved: boolean;
  onToggle: (module: string, enabled: boolean) => void;
}) {
  const t = useTranslations("watch");
  const ww = useWatchWords();
  return (
    <SheetCard title={t("modules.label")}>
      <fieldset className="wt-modules">
        <legend className="sr-only">{t("modules.label")}</legend>
        {modules.modules
          .filter((m) => !m.why)
          .map((m) => (
            <label key={m.module} className="wt-module">
              <input
                type="checkbox"
                checked={m.enabled}
                onChange={(e) => onToggle(m.module, e.target.checked)}
              />
              <span>{t("modules.name", { module: m.module })}</span>
            </label>
          ))}
        <label className="wt-module fixed" title={moduleWords(modules.analytics.why, ww)}>
          <input type="checkbox" checked disabled />
          <span>{t("modules.analytics")}</span>
        </label>
      </fieldset>
      {modules.modules
        .filter((m) => m.why)
        .map((m) => (
          <div key={m.module} id={`module-${m.module}`} className="wt-module-now">
            <label className="wt-module">
              <input
                type="checkbox"
                checked={m.enabled}
                onChange={(e) => onToggle(m.module, e.target.checked)}
              />
              <span>{t("modules.rolesNotPeople", { module: m.module })}</span>
            </label>
            {m.enabled && (
              <p className="wt-why">
                <Link href="/team">{t("modules.teamLink")}</Link>
              </p>
            )}
          </div>
        ))}
      {unsaved && (
        <p className="wt-why" role="alert">
          {t("summary.whatsapp.failed")}
        </p>
      )}
      <WhyFold className="wt-fold">
        <p>{moduleWords(modules.analytics.why, ww)}</p>
        {modules.modules
          .filter((m) => m.why)
          .map((m) => (
            <p key={m.module}>{moduleWords(m.why ?? "", ww)}</p>
          ))}
      </WhyFold>
    </SheetCard>
  );
}

export function SummaryCard({
  summary,
  unsaved = false,
  onToggle,
  onWarnings,
  onChanged,
}: {
  summary: SummaryView;
  /** The last switch pressed here didn't save. */
  unsaved?: boolean;
  onToggle: (enabled: boolean) => void;
  /** The email a warning sends the day it appears. */
  onWarnings: (enabled: boolean) => void;
  onChanged: () => void;
}) {
  const t = useTranslations("watch.summary");
  const locale = useAppLocale();
  const status = !summary.owner
    ? t("signUp")
    : !summary.enabled
      ? t("off")
      : !summary.in_care
        ? t("notDecided")
        : !summary.configured
          ? t("noEmail")
          : [
              summary.next && t("next", { day: summary.next.weekday, days: summary.next.in_days }),
              summary.last_sent_at &&
                t("lastSent", { date: dayText(summary.last_sent_at, false, locale) }),
            ]
              .filter(Boolean)
              .join(locale === "zh-Hans" ? "" : " ");
  const warningsOn = summary.owner && summary.warnings !== false;
  const list = useId();
  return (
    <SheetCard title={t("title")}>
      <label className="wt-module">
        <input
          type="checkbox"
          checked={summary.enabled}
          disabled={!summary.owner}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <span>{t("switch")}</span>
      </label>
      {status && <p className="wt-why">{status}</p>}
      {/* Warnings sent at once: a warning that looks ahead is worth one email the day it appears. */}
      <label className="wt-module">
        <input
          type="checkbox"
          checked={warningsOn}
          disabled={!summary.owner}
          aria-describedby={list}
          onChange={(e) => onWarnings(e.target.checked)}
        />
        <span>{t("warningsSwitch")}</span>
      </label>
      {/* The list ends the switch's own sentence, so it stays there switched off too. */}
      <ul className="wt-when" id={list}>
        {WARNING_LINES.map((kind) => (
          <li key={kind}>{t(`warning.${kind}`)}</li>
        ))}
      </ul>
      {summary.owner && !warningsOn ? (
        <p className="wt-why">{t("warningsOff")}</p>
      ) : (
        summary.owner &&
        !summary.configured &&
        status !== t("noEmail") && <p className="wt-why">{t("noEmail")}</p>
      )}
      {unsaved && (
        <p className="wt-why" role="alert">
          {t("whatsapp.failed")}
        </p>
      )}
      {summary.owner && summary.whatsapp && (
        <WhatsAppSettings summary={summary} onChanged={onChanged} />
      )}
    </SheetCard>
  );
}

const CHANNELS = ["email", "whatsapp", "both"] as const;

/**
 * P6-07: the channel, beside the switch, and the WhatsApp yes (rule 19):
 * the number, and the exact sentence agreed to — sent back as shown, so the
 * server records the words the owner read. Withdrawing is one click.
 */
function WhatsAppSettings({ summary, onChanged }: { summary: SummaryView; onChanged: () => void }) {
  const t = useTranslations("watch.summary");
  const locale = useAppLocale();
  const wa = summary.whatsapp!;
  const channel = summary.channel ?? "email";
  const [number, setNumber] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const consent = t("whatsapp.consent");
  const canSend = wa.can_send;
  const join = locale === "zh-Hans" ? "" : " ";

  const call = async (init: RequestInit, url = "/api/summary/whatsapp") => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(url, init);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setProblem(
          body.error === "invalid_number"
            ? t("whatsapp.invalid")
            : body.error === "consent_mismatch"
              ? t("whatsapp.changed")
              : t("whatsapp.failed"),
        );
        return;
      }
      setNumber("");
      setAgreed(false);
      onChanged();
    } catch {
      setProblem(t("whatsapp.failed"));
    } finally {
      setBusy(false);
    }
  };

  const setChannel = (c: (typeof CHANNELS)[number]) =>
    void call(
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: c }),
      },
      "/api/summary",
    );

  return (
    <div className="wt-whatsapp">
      <fieldset className="wt-modules">
        <legend>{t("channel.legend")}</legend>
        {CHANNELS.map((c) => (
          <label key={c} className="wt-module">
            <input
              type="radio"
              name="summary-channel"
              checked={channel === c}
              disabled={busy}
              onChange={() => setChannel(c)}
            />
            <span>{t(`channel.${c}`)}</span>
          </label>
        ))}
      </fieldset>
      {wa.opted_in ? (
        <>
          {/* "Goes to" only when it does: this server can send, the summary is on, WhatsApp is chosen. */}
          <p className="wt-why">
            {canSend && summary.enabled && channel !== "email"
              ? t("whatsapp.on", {
                  number: wa.number ?? "",
                  date: wa.opted_in_at ? dayText(wa.opted_in_at, false, locale) : "",
                })
              : [
                  t("whatsapp.saved", { number: wa.number ?? "" }),
                  !canSend
                    ? t("whatsapp.notSetUp")
                    : channel === "email" && t("whatsapp.notChosen"),
                ]
                  .filter(Boolean)
                  .join(join)}
          </p>
          {wa.yours && (
            <p className="wt-actions">
              <button type="button" disabled={busy} onClick={() => void call({ method: "DELETE" })}>
                {t("whatsapp.withdraw")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void call({ method: "DELETE" }, "/api/summary/whatsapp?erase=1")}
              >
                {t("whatsapp.forget")}
              </button>
            </p>
          )}
        </>
      ) : (
        <>
          {(wa.yours || !canSend) && (
            <p className="wt-why">
              {[
                wa.yours && canSend && t("whatsapp.none"),
                t(canSend ? "whatsapp.only" : "whatsapp.notSetUp"),
              ]
                .filter(Boolean)
                .join(join)}
            </p>
          )}
          {canSend && channel !== "email" && <p className="wt-why">{t("whatsapp.needsYes")}</p>}
          {/* No number is asked for while nothing can be sent to it. */}
          {!canSend ? null : wa.yours ? (
            <form
              className="wt-whatsapp-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!agreed) return;
                void call({
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ number, locale, consent }),
                });
              }}
            >
              <label>
                <span>{t("whatsapp.numberLabel")}</span>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                />
              </label>
              <p className="wt-why">{t("whatsapp.numberHint")}</p>
              <label className="wt-module">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                <span>{consent}</span>
              </label>
              <button type="submit" disabled={busy || !agreed || number.trim() === ""}>
                {t("whatsapp.agree")}
              </button>
            </form>
          ) : (
            <p className="wt-why">{t("whatsapp.notYours")}</p>
          )}
        </>
      )}
      {problem && (
        <p className="wt-why" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * Settings' second stack: the weekly summary with the modules under it
 * (TASKS-TEDI 151). It keeps its place while they are read; when neither
 * could be, it is not there at all and the first stack takes the whole width.
 */
export function SwitchesColumn({
  summary,
  modules,
  failed,
  unsaved,
  save,
  onChanged,
}: {
  summary: SummaryView | null;
  modules: ModulesView | null;
  /** The modules couldn't be read just now; ones read before stay on the page. */
  failed: boolean;
  /** The card whose last switch didn't save. */
  unsaved: "modules" | "summary" | null;
  save: (card: "modules" | "summary", body: Record<string, unknown>) => void;
  onChanged: () => void;
}) {
  const s = useTranslations("settings");
  if (failed && !summary && !modules) return null;
  return (
    <div className="wt-settings-col">
      {summary && (
        <SummaryCard
          summary={summary}
          unsaved={unsaved === "summary"}
          onToggle={(enabled) => save("summary", { enabled })}
          onWarnings={(warnings) => save("summary", { warnings })}
          onChanged={onChanged}
        />
      )}
      {modules && (
        <ModulesCard
          modules={modules}
          unsaved={unsaved === "modules"}
          onToggle={(module, enabled) => save("modules", { module, enabled })}
        />
      )}
      {!modules && !failed && <p className="wt-wait">{s("loading")}</p>}
    </div>
  );
}

function Frame({
  title,
  notes,
  children,
}: {
  title: ReactNode;
  notes?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main className="screen wt-screen">
      <PageHead title={title}>{notes}</PageHead>
      {children}
    </main>
  );
}

/**
 * Settings (TASKS-TEDI 19): the pages of its own first, then what used to sit
 * at the foot of Watching (until 2026-11-15): the weekly summary, phone
 * notifications and the modules, on the same APIs. Deleting the business is
 * the last line of the page. The list and that line stand even when the
 * switches can't be read.
 *
 * Two stacks side by side, each its own column (TASKS-TEDI 151), so a card
 * that is long, open or missing moves only the cards under it. On a narrower
 * screen the second stack follows the first: the order in the page is always
 * the order on screen.
 */
export function WatchSettingsScreen({
  assistant,
  language,
  signedIn,
}: {
  /** What the assistant is called and how it talks; null when there is no business to name it for. */
  assistant: { name: string; manner: Manner } | null;
  /** What is chosen now: "English · HUF". */
  language: string;
  /** There is a team once someone has signed up (idea 52). */
  signedIn: boolean;
}) {
  const t = useTranslations("watch");
  const s = useTranslations("settings");
  const nav = useTranslations("nav.item");
  const [modules, setModules] = useState<ModulesView | null>(null);
  const [summary, setSummary] = useState<SummaryView | null>(null);
  const [failed, setFailed] = useState(false);
  const [unsaved, setUnsaved] = useState<"modules" | "summary" | null>(null);

  const load = useCallback(async () => {
    const read = async (path: string): Promise<unknown> => {
      try {
        const r = await fetch(path);
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    };
    // Read together, so the cards appear once. The summary is optional: the screen stands without it.
    const [m, s] = await Promise.all([read("/api/modules"), read("/api/summary")]);
    setFailed(m === null);
    if (m !== null) setModules(m as ModulesView);
    setSummary(s as SummaryView | null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A switch shows what is stored: one that didn't save stays as it was, and its card says so.
  const save = async (card: "modules" | "summary", body: Record<string, unknown>) => {
    setUnsaved(null);
    const ok = await fetch(`/api/${card}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).then(
      (r) => r.ok,
      () => false,
    );
    if (!ok) return setUnsaved(card);
    await load();
  };

  return (
    <main className="screen wt-screen">
      <PageHead kicker={<BusinessKicker />} title={nav("settings")} />
      <div className="wt-settings">
        <div className="wt-settings-col">
          <ul className="cs wt-pages">
            <li>
              <Link href="/settings/language">
                <b>{nav("language")}</b>
                <span>{language}</span>
              </Link>
            </li>
            {signedIn && (
              <li>
                <Link href="/settings/team">
                  <b>{nav("team_access")}</b>
                  <span>{s("team")}</span>
                </Link>
              </li>
            )}
            <li>
              <Link href="/settings/mandates">
                <b>{nav("mandates")}</b>
                <span>{s("mandates")}</span>
              </Link>
            </li>
          </ul>
          {assistant !== null && <AssistantCard {...assistant} />}
          <PhoneAlertsCard />
          <InstallCard />
        </div>
        <SwitchesColumn
          summary={summary}
          modules={modules}
          failed={failed}
          unsaved={unsaved}
          save={(card, body) => void save(card, body)}
          onChanged={() => void load()}
        />
      </div>
      {failed && (
        <>
          <p className="wt-wait">{t("failed.lede")}</p>
          <Retry />
        </>
      )}
      <p className="wt-delete">
        <Link href="/settings/data">{nav("erasure")}</Link>
      </p>
    </main>
  );
}

export function WatchScreen({ reading }: { reading: WatchReading | null }) {
  const t = useTranslations("watch");
  const [view, setView] = useState<WatchView | null>(null);
  const [failed, setFailed] = useState<"signed_out" | "error" | null>(null);

  const load = useCallback(async () => {
    try {
      const w = await fetch("/api/watch");
      if (w.status === 401) return setFailed("signed_out");
      if (!w.ok) return setFailed("error");
      setView((await w.json()) as WatchView);
    } catch {
      setFailed("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (failed === "signed_out") {
    return (
      <Frame title={t("signedOut.title")}>
        <p className="wt-wait">
          {t.rich("signedOut.lede", { a: (chunks) => <Link href="/start">{chunks}</Link> })}
        </p>
      </Frame>
    );
  }
  if (failed) {
    return (
      <Frame title={t("failed.title")}>
        <p className="wt-wait">{t("failed.lede")}</p>
        <Retry />
      </Frame>
    );
  }
  if (!view) {
    return <Frame title={t("reading")} />;
  }

  const w = watchDays(view.decision, new Date());
  const moved = (
    <p className="wt-moved">
      {t.rich("moved", { a: (chunks) => <Link href="/settings">{chunks}</Link> })}
    </p>
  );

  if (!w) {
    return (
      <Frame
        title={view.decision === null ? t("none.title") : t("none.instantTitle")}
        notes={
          <p>
            {view.decision === null ? t("none.notDecided") : t("none.instant")}{" "}
            <Link href="/mode">{t("none.link")}</Link>
          </p>
        }
      >
        <div className="wt-body">
          <div className="wt-grid">
            <div className="wt-side">
              <NoticedCard log={view.log} />
              <GoalsCard log={view.log} />
            </div>
            <div className="wt-side">
              <RulesCard thresholds={view.thresholds} />
            </div>
          </div>
          <ActivityCard log={view.log} />
          {moved}
        </div>
      </Frame>
    );
  }

  const ran = reading?.executions_since_start ?? 0;
  const complete = w.days_remaining === 0;
  const conns = reading?.connections ?? 0;

  return (
    <Frame
      title={complete ? t("title.learned") : t("title.learning", { day: w.day, of: w.of })}
      notes={
        <>
          <p className="wt-lede">{t("lede")}</p>
          {conns === 0 && (
            <p className="wt-live">
              <span className="wt-sq" aria-hidden="true" />
              <span>
                {t.rich("notes.none", {
                  a: (chunks) => <Link href="/connections">{chunks}</Link>,
                })}
              </span>
            </p>
          )}
          {ran > 0 && (
            <p className="wt-live">
              <span className="wt-sq" aria-hidden="true" />
              <span>{t("notes.changes", { count: ran })}</span>
            </p>
          )}
        </>
      }
    >
      <div className="wt-body">
        <DayStrip w={w} />
        {reading ? (
          <SignalsCard reading={reading} />
        ) : (
          <SheetCard title={t("signals.label")}>
            <p className="wt-empty">{t("signals.nothing")}</p>
          </SheetCard>
        )}
        <div className="wt-grid">
          <div className="wt-side">
            <NotedCard log={view.log} w={w} />
          </div>
          <div className="wt-side">
            <GoalsCard log={view.log} />
            <RulesCard thresholds={view.thresholds} />
          </div>
        </div>
        <ActivityCard log={view.log} />
        {moved}
      </div>
    </Frame>
  );
}
