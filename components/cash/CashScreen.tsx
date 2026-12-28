"use client";

// Insights · Cash flow (P5-10), on the sheet system (app/sheet.css). When
// money gets tight over the next 13 weeks, read from the business's own
// numbers.
//
// Figures first (specs/screen-criteria-v1.md, 2026-12-27): a short headline
// with the bills behind it, three figures, the chart, three weeks of the
// table with the rest one press away, and the four what-ifs as one table,
// their sizes changed in a side sheet. The week's bills open under the week;
// what the forecast is built on and what "slow" and "good" mean open under
// the chart. Every figure is the forecast's own; nothing is worked out anew.
//
// Read-only (rule 26): there is no button that pays, moves, transfers or
// collects anything, and no proposal is made here. The head says "planning
// aid" in every state; the planning-aid note and the sources line are on
// the page in every state too, refusals included, folded under "How this
// works" (decluttered 2026-11-09 on the owner's instruction): reachable on
// every visit, read out on none (rule 25).
//
// L-3b: the screen's fixed words are the "cash" catalogue; figures and
// dates in the reader's locale, in the business's currency. L-4b: what the
// forecast says from data (its headline, sources, reasons, scenarios,
// assumptions) arrives from GET /api/cash in the reader's language, and
// the sentences this screen builds come from "cashWords".

import "../../app/cash.css";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { CashView } from "../../app/api/cash/route";
import type { CashForecast, CashReady } from "../../lib/cash/model";
import { CASH } from "../../lib/cash/model";
import { minorUnitExponent } from "../../lib/core/money";
import { shiftDays } from "../../lib/signals/holidays";
import type { OutsideView } from "../../lib/signals/view";
import { holidaysBetween } from "../../lib/signals/view";
import {
  cashHolidaySummary,
  holidaySource,
  regionName,
  weekHolidayLine,
} from "../signals/holiday-words";
import { DownloadButtons } from "../download/DownloadButtons";
import { CashChart } from "../charts/CashChart";
import { FigureList, takesPlace, useFigures, type FiguresRead } from "../graphs/Figures";
import { shortAhead } from "../../lib/graphs/cash";
import { shortDate } from "../../lib/charts/model";
import { wholeMoney } from "../../lib/cash/model";
import { num } from "../sheet/num";
import { Fold } from "../sheet/Fold";
import { PageHead, SheetCard } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import { Sheet } from "../ui/Sheet";
import { Skeleton } from "../ui/Skeleton";
import type { CashWords, SentenceWords } from "./cash-view";
import {
  billsLine,
  cashChartModel,
  diffWords,
  forecastDay,
  percentText,
  plainFigures,
  plainLede,
  plainRange,
  plainTitle,
  shortWords,
  sourcesLine,
  startIsTold,
  weekMark,
  weekOptions,
  weekRows,
} from "./cash-view";

/** How many weeks the table shows before "show all". */
const FIRST_WEEKS = 3;

/** The screen's words and the reader's locale. */
function useCashWords(): CashWords {
  return useTr("cash");
}

/** The plain words (2026-11-29): "cash.plain". */
function usePlain(): CashWords {
  return useTr("cash.plain");
}

/** The sentences' words (L-4b): "cashWords", the basis names, and the locale. */
function useSentenceWords(): SentenceWords {
  const { tr, locale } = useTr("cashWords");
  const sheet = useTr("sheet").tr;
  return { tr, sheet, locale };
}

function Frame({
  title,
  lede,
  aside,
  notes,
  forecast,
  built = false,
  children,
}: {
  title: ReactNode;
  /** One line under the title: why, in the forecast's own figures. */
  lede?: ReactNode;
  /** The one thing to do here: put the balance right. */
  aside?: ReactNode;
  /** Under the line: the figures. */
  notes?: ReactNode;
  forecast: CashForecast | null;
  /** The page shows its own "What this is built on", so the short sources line is not repeated. */
  built?: boolean;
  children?: ReactNode;
}) {
  const { tr } = useCashWords();
  const sentences = useSentenceWords();
  return (
    <main className="screen cf-screen">
      <PageHead title={title} aside={aside}>
        {lede && <p className="ph-lede">{lede}</p>}
        {notes}
      </PageHead>
      {children}
      {!built && (
        <Fold summary={tr("how")} className="on-desk cf-how">
          <p className="cf-note">
            {forecast ? sourcesLine(forecast, sentences) : tr("sourcesNone")}
          </p>
        </Fold>
      )}
      {/* Rule 26: said on the page in every state, refusals included. */}
      <p className="cf-plan">{tr("planningNote")}</p>
    </main>
  );
}

function Refused({ f }: { f: Extract<CashForecast, { status: "refused" }> }) {
  const { tr, locale } = useCashWords();
  return (
    <div className="cf-one">
      <SheetCard
        label={
          f.history ? tr("refused.labelFrom", { source: f.history.source }) : tr("refused.label")
        }
        title={
          f.history
            ? tr("refused.weeks", {
                // More than enough history (the cash figure is what's missing) reads
                // "8 of 8", not "13 of 8".
                complete: num(
                  Math.min(f.history.complete_weeks, f.history.needed_weeks),
                  0,
                  locale,
                ),
                needed: num(f.history.needed_weeks, 0, locale),
              })
            : tr("refused.nothing")
        }
        meta={
          f.ready_on ? tr("refused.readyOn", { day: forecastDay(f.ready_on, locale) }) : undefined
        }
      >
        {f.needs.length > 0 && (
          <ul className="cf-list">
            {f.needs.map((n) => (
              <li key={n.href + n.what}>
                <Link href={n.href}>{n.what}</Link>
              </li>
            ))}
          </ul>
        )}
        <Fold summary={tr("refused.gapLabel")}>
          <p className="cf-sub">{tr("refused.can")}</p>
          <ul className="cf-list">
            {f.can.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="cf-sub">{tr("refused.cannot")}</p>
          <ul className="cf-list">
            {f.cannot.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </Fold>
      </SheetCard>
    </div>
  );
}

/** The balance, or the least to keep in the account, put right in the interview. */
function HeadActions({ f }: { f: CashReady }) {
  const { tr } = usePlain();
  const told = startIsTold(f);
  return (
    <div className="cf-acts">
      {f.line.kind === "zero" && (
        <Link className="cf-btn on-desk" href="/intake?ask=5.3f">
          {tr("setMinimum")}
        </Link>
      )}
      {told && (
        <Link className="cf-btn on-desk cf-first" href="/intake?change=costs.cash_available">
          {tr("updateBalance")}
        </Link>
      )}
    </div>
  );
}

/** Under the headline: three figures. */
function HeadNotes({ f }: { f: CashReady }) {
  const plain = usePlain();
  return (
    <dl className="cf-figs">
      {plainFigures(f, plain).map((x) => (
        <div key={x.key} className={x.negative ? "neg" : undefined}>
          <dt>{x.label}</dt>
          <dd>{x.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Weeks({ f, outside }: { f: CashReady; outside: OutsideView | null }) {
  const words = useCashWords();
  const signals = useTr("signals");
  const { tr } = words;
  const plain = usePlain();
  const p = plain.tr;
  const rows = weekRows(f, words);
  const lineWords = wholeMoney(f.line.amount_minor, f.currency, plain.locale);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST_WEEKS);
  // Outside signals: the public holidays of these weeks, said under the table with the
  // law they come from. Every week is counted, the folded ones too. They change no figure.
  const holidays = cashHolidaySummary(
    outside,
    outside?.country ? regionName(outside.country, signals.locale) : null,
    signals.tr,
    signals.locale,
  );
  const source = holidaySource(outside, signals.tr, signals.locale);
  const anyHoliday = outside?.holidays.covered === true && outside.holidays.days.length > 0;
  /** A week's own line: the forecast's weeks are seven days from the day each starts. */
  const holidayOf = (weekStart: string) =>
    weekHolidayLine(
      holidaysBetween(outside, weekStart, shiftDays(weekStart, 6)),
      signals.tr,
      signals.locale,
    );
  return (
    <SheetCard
      className="cf-weeks-card"
      title={tr("weeks.label")}
      foot={
        holidays === null ? undefined : (
          <Fold>
            <p>{holidays}</p>
            {anyHoliday && <p>{signals.tr("cash.note")}</p>}
            {source !== null && <p>{source}</p>}
          </Fold>
        )
      }
      meta={
        <div className="cf-acts">
          {rows.length > FIRST_WEEKS && (
            <button
              type="button"
              className="cf-btn"
              aria-expanded={all}
              aria-controls="cf-weeks"
              onClick={() => setAll((v) => !v)}
            >
              {all ? tr("weeks.showFewer") : tr("weeks.showAll", { count: rows.length })}
            </button>
          )}
          <DownloadButtons href="/api/cash/download" />
        </div>
      }
    >
      <div className="cf-wrap">
        <table className="rt rt-stack cf-weeks" id="cf-weeks">
          <caption className="sr-only">{tr("weeks.meta")}</caption>
          <thead>
            <tr>
              <th scope="col">{tr("weeks.week")}</th>
              <th scope="col" className="num">
                {p("weeks.in")}
              </th>
              <th scope="col" className="num">
                {p("weeks.out")}
              </th>
              <th scope="col" className="num">
                {p("weeks.left")}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const week = f.weeks[i]!;
              const mark = weekMark(week.balance, {
                amount_minor: f.line.amount_minor,
                kind: f.line.kind,
              });
              const bills = billsLine(week, f.currency, plain);
              return (
                <tr key={r.key}>
                  <th scope="row">
                    <span className="cf-week">{i === 0 ? p("weeks.thisWeek") : r.week}</span>
                    {mark !== null && (
                      <span className={`cf-mark ${mark}`}>
                        {mark === "overdrawn"
                          ? p("mark.overdrawn")
                          : p("mark.under", { amount: lineWords })}
                      </span>
                    )}
                    {bills !== null && (
                      <Fold label={bills.title} className="cf-bills">
                        <dl>
                          {bills.items.map((b, n) => (
                            <div key={`${b.label}-${n}`}>
                              <dt>{b.label}</dt>
                              <dd>{b.amount}</dd>
                            </div>
                          ))}
                        </dl>
                      </Fold>
                    )}
                    {holidayOf(r.key) !== null && (
                      <span className="cf-due cf-holiday">{holidayOf(r.key)}</span>
                    )}
                  </th>
                  <td className="num" data-label={p("weeks.in")}>
                    {r.money_in}
                  </td>
                  <td className="num" data-label={p("weeks.out")}>
                    {r.going_out}
                  </td>
                  <td
                    className={`num${week.balance.low < 0 ? " cf-neg" : ""}`}
                    data-label={p("weeks.left")}
                  >
                    {r.balance}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SheetCard>
  );
}

/** The four what-ifs, one row each; their sizes are changed in a side sheet. */
function WhatIf({
  view,
  f,
  onRun,
  busy,
}: {
  view: CashView;
  f: CashReady;
  onRun: (q: URLSearchParams) => void;
  busy: boolean;
}) {
  const choice = view.choice!;
  const words = useCashWords();
  const { tr, locale } = words;
  const plain = usePlain();
  const p = plain.tr;
  const [sizing, setSizing] = useState(false);
  const cells = view.scenarios ?? [];
  const exp = minorUnitExponent(f.currency);
  const major = (minor: number | null) => (minor === null ? "" : String(minor / 10 ** exp));
  const weeks = weekOptions(f, words);
  const lastDay = shortDate(f.weeks[f.weeks.length - 1]!.end, locale);
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const q = new URLSearchParams();
    for (const [k, v] of new FormData(ev.currentTarget).entries()) {
      if (typeof v === "string" && v.trim() !== "") q.set(k, v.trim());
    }
    setSizing(false);
    onRun(q);
  };
  const assumptions = (view.scenarios ?? []).flatMap((c) =>
    c.status === "ready"
      ? c.result.assumptions.map((a) => ({ key: c.result.kind + a, text: a }))
      : [],
  );
  return (
    <>
      <SheetCard
        className="cf-what"
        title={p("whatif.title")}
        meta={
          <button type="button" className="cf-btn" onClick={() => setSizing(true)}>
            {p("whatif.change")}
          </button>
        }
        foot={
          assumptions.length > 0 ? (
            <Fold>
              <p>{p("whatif.meta")}</p>
              <ul className="cf-list">
                {assumptions.map((a) => (
                  <li key={a.key}>{a.text}</li>
                ))}
              </ul>
            </Fold>
          ) : undefined
        }
      >
        <div className={busy ? "cf-wrap is-busy" : "cf-wrap"} aria-busy={busy}>
          <table className="rt rt-stack cf-weeks cf-ifs">
            <caption className="sr-only">{p("whatif.title")}</caption>
            <thead>
              <tr>
                <th scope="col">{p("whatif.col")}</th>
                <th scope="col" className="num">
                  {p("whatif.by", { day: lastDay })}
                </th>
                <th scope="col" className="num">
                  {p("whatif.against")}
                </th>
                <th scope="col" className="num">
                  {p("whatif.lowest")}
                </th>
              </tr>
            </thead>
            <tbody>
              {cells.map((c) =>
                c.status === "missing" ? (
                  <tr key={c.kind}>
                    <th scope="row">
                      <span className="cf-week">{c.title}</span>
                      <span className="cf-due">{c.why}</span>
                    </th>
                    <td colSpan={3} className="num">
                      <span className="cf-card-links">
                        <button
                          type="button"
                          className="cf-linkbtn"
                          onClick={() => setSizing(true)}
                        >
                          {p("whatif.missing")}
                        </button>
                        {c.needs.map((n) => (
                          <Link key={n.href} href={n.href}>
                            {n.what}
                          </Link>
                        ))}
                      </span>
                    </td>
                  </tr>
                ) : (
                  <tr key={c.result.kind}>
                    <th scope="row">
                      <span className="cf-week">{c.result.title}</span>
                      <span className="cf-due">{c.result.change}</span>
                    </th>
                    <td className="num" data-label={p("whatif.by", { day: lastDay })}>
                      {plainRange(c.result.end, f.currency, plain)}
                    </td>
                    <td className="num" data-label={p("whatif.against")}>
                      {diffWords(c.result.vs_plain, f.currency, plain)}
                    </td>
                    <td className="num" data-label={p("whatif.lowest")}>
                      {wholeMoney(c.result.lowest.balance.low, f.currency, locale)}
                      <span className="cf-due">{shortWords(c.result, plain)}</span>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </SheetCard>
      <Sheet
        open={sizing}
        onClose={() => setSizing(false)}
        title={p("whatif.change")}
        kicker={p("whatif.title")}
        width={460}
        foot={
          <button type="submit" form="cf-sizes" className="act cf-run" disabled={busy}>
            {busy ? tr("scenarios.running") : tr("scenarios.run")}
          </button>
        }
      >
        <form id="cf-sizes" className="cf-form" onSubmit={submit} aria-label={p("whatif.change")}>
          <div className="cf-pair">
            <label>
              <span>{tr("scenarios.slow")}</span>
              <input
                name="slow"
                inputMode="numeric"
                defaultValue={Math.round(choice.slow_share * 100)}
                data-autofocus=""
              />
            </label>
            <label>
              <span>{tr("scenarios.from")}</span>
              <select name="slow_week" defaultValue={choice.slow_week}>
                {weeks.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="cf-pair">
            <label>
              <span>{tr("scenarios.order", { currency: f.currency })}</span>
              <input name="order" inputMode="decimal" defaultValue={major(choice.order_minor)} />
            </label>
            <label>
              <span>{tr("scenarios.in")}</span>
              <select name="order_week" defaultValue={choice.order_week}>
                {weeks.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="cf-pair">
            <label>
              <span>{tr("scenarios.hire", { currency: f.currency })}</span>
              <input name="hire" inputMode="decimal" defaultValue={major(choice.hire_minor)} />
            </label>
            <label>
              <span>{tr("scenarios.from")}</span>
              <select name="hire_week" defaultValue={choice.hire_week}>
                {weeks.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {view.price && view.price.items.length > 0 && (
            <div className="cf-pair">
              <label>
                <span>{tr("scenarios.priceOn")}</span>
                <select name="price_item" defaultValue={view.price.item ?? undefined}>
                  {view.price.items.map((i) => (
                    <option key={i.key} value={i.key}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{tr("scenarios.by")}</span>
                <select name="price_step" defaultValue={view.price.step}>
                  {view.price.steps.map((s) => (
                    <option key={s} value={s}>
                      {s > 0 ? "+" : "−"}
                      {percentText(Math.abs(Math.round(s * 100)), locale)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </form>
      </Sheet>
    </>
  );
}

/** What the forecast rests on, one line a source, with what it assumes, in one fold. */
function BuiltOn({ f, note }: { f: CashReady; note: string }) {
  const { tr, locale } = useCashWords();
  const p = usePlain().tr;
  return (
    <Fold className="cf-built">
      <p>{note}</p>
      <ul className="cf-list">
        {f.sources.map((s) => (
          <li key={s.key}>
            {p("built.line", { label: s.label, value: s.value, source: s.source })}
          </li>
        ))}
      </ul>
      <p className="cf-sub">
        {p("built.history", {
          from: forecastDay(f.pattern.from, locale),
          to: forecastDay(f.pattern.to, locale),
        })}
      </p>
      <p className="cf-sub">{p("built.assumed")}</p>
      <ul className="cf-list">
        {f.assumptions.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      {f.left_out.length > 0 && (
        <>
          <p className="cf-sub">{tr("sources.leftOut")}</p>
          <ul className="cf-list">
            {f.left_out.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      )}
      {f.needs.length > 0 && (
        <>
          <p className="cf-sub">{tr("sources.sharpen")}</p>
          <ul className="cf-list">
            {f.needs.map((n) => (
              <li key={n.href + n.what}>
                <Link href={n.href}>{n.what}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="cf-copy cf-quiet">{tr("sources.yours")}</p>
      <p className="cf-copy cf-quiet">{tr("warning.reading")}</p>
    </Fold>
  );
}

/**
 * The forecast drawn: the thousand runs (components/graphs) once they are
 * there, with what they are built on under them; the plain chart otherwise.
 */
function Ahead({ read, built, chart }: { read: FiguresRead; built: ReactNode; chart: ReactNode }) {
  if (!takesPlace(read, "cash")) return <>{chart}</>;
  return (
    <>
      <FigureList read={read} />
      {built}
    </>
  );
}

/** The page's shape while the forecast is read: the figures, then the chart. */
function Reading() {
  return (
    <div aria-busy="true">
      <div className="cf-figs">
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Skeleton lines={2} />
          </div>
        ))}
      </div>
      <div className="cs cf-wait">
        <Skeleton lines={6} />
      </div>
    </div>
  );
}

export function CashScreen() {
  const words = useCashWords();
  const sentences = useSentenceWords();
  const { tr } = words;
  const home = useTr("home").tr;
  const rich = useTranslations("cash");
  const [view, setView] = useState<CashView | null>(null);
  const [failed, setFailed] = useState<"signed_out" | "error" | null>(null);
  const [busy, setBusy] = useState(false);
  const plain = usePlain();
  const cp = plain.tr;
  const figures = useFigures(["cash"]);
  const load = useCallback(async (q?: URLSearchParams) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/cash${q && q.size > 0 ? `?${q.toString()}` : ""}`, {
        cache: "no-store",
      });
      if (res.status === 401) return setFailed("signed_out");
      if (!res.ok) return setFailed("error");
      setFailed(null);
      setView((await res.json()) as CashView);
    } catch {
      setFailed("error");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (failed === "signed_out") {
    return (
      <Frame title={tr("signedOut")} forecast={null}>
        <p className="cf-copy">
          {rich.rich("startInterview", { link: (c) => <Link href="/start">{c}</Link> })}
        </p>
      </Frame>
    );
  }
  if (failed && !view) {
    return (
      <Frame title={tr("failedTitle")} forecast={null}>
        <p className="cf-copy">{tr("failedBody")}</p>
        <p className="cf-copy">
          <button type="button" className="cf-btn on-desk" onClick={() => void load()}>
            {home("failed.retry")}
          </button>
        </p>
      </Frame>
    );
  }
  if (!view) {
    return (
      <Frame title={tr("reading")} forecast={null}>
        <Reading />
      </Frame>
    );
  }
  const f = view.forecast;
  if (f.status !== "ready") {
    return (
      <Frame title={plainTitle(view, plain)} forecast={f}>
        <Refused f={f} />
      </Frame>
    );
  }
  const model = cashChartModel(f, view.tight?.index ?? null, words, sentences);
  const built = (
    <BuiltOn
      f={f}
      note={cp(f.pattern.kind === "season" && !f.pattern.growth ? "chart.noteSpan" : "chart.note")}
    />
  );
  return (
    <Frame
      title={plainTitle(view, plain, shortAhead(figures.figures))}
      lede={plainLede(view, plain)}
      aside={<HeadActions f={f} />}
      notes={<HeadNotes f={f} />}
      forecast={f}
      built
    >
      {failed === "error" && (
        <p className="cf-fail" role="alert">
          {tr("failedTitle")} {tr("failedBody")}
        </p>
      )}
      <Ahead
        read={figures}
        built={built}
        chart={
          <CashChart
            model={{ ...model, label: cp("chart.title", { weeks: CASH.horizon_weeks }) }}
            tightWord={cp("chart.short")}
            plain={{
              good: (a) => cp("chart.good", { amount: a }),
              slow: (a) => cp("chart.slow", { amount: a }),
              line: (a) =>
                f.line.kind === "buffer"
                  ? cp("chart.line", { amount: a })
                  : cp("chart.zero", { amount: a }),
              under: f.line.kind === "buffer" ? cp("chart.under") : cp("chart.overdrawn"),
              meta: cp("chart.meta"),
              foot: built,
              slowCol: cp("chart.slowCol", { currency: f.currency }),
              goodCol: cp("chart.goodCol", { currency: f.currency }),
            }}
          />
        }
      />
      <Weeks f={f} outside={view.outside ?? null} />
      <WhatIf view={view} f={f} onRun={(q) => void load(q)} busy={busy} />
    </Frame>
  );
}
