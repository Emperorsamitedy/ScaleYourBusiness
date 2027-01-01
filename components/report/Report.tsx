"use client";

// The diagnosis report (P1-34..41, UX spec §7), laid out as a list-first
// page (specs/screen-criteria-v1.md, 2026-12-27): the headline range with
// Print and Share beside it, then the findings and the key figures side by
// side, then the recommendations with their two equal answers, what was
// measured against what was said (rule 11), margins, trading hours, and the
// questions that would sharpen it.
//
// Every figure is real: the key figures are the unit economics the service
// computed (each with derived_from + formula, rule 6) or refused to compute
// (with the reason); "Why" on a figure turns the card into its explanation,
// whose history is the superseded field_records of its inputs (rule 3).
// Prose, evidence, cases and assumptions open under each row and are printed
// in full on paper (details.rq-proof).

import "../../app/report.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { CheckoutOptions } from "../../app/api/checkout/route";
import { paymentConfirmed, readStatus } from "./payment-return";
import { RunBar } from "./RunBar";
import { RUN_EVERY_MS, readRun } from "./useReportRun";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { quietLine, splitByMateriality } from "../../lib/connectors/materiality";
import { gapBuysWords } from "../../lib/profile/gap-words";
import { hoursLineWords } from "../../lib/hours/words";
import type { AppLocale } from "../../lib/i18n/locales";
import { rangeOf } from "../../lib/i18n/range";
import { intlTag } from "../../lib/i18n/locales";
import { wholeMoney } from "../../lib/cash/model";
import { delta, moneyText, num } from "../sheet/num";
import { Fold } from "../sheet/Fold";
import { useNavRefresh } from "../nav/NavContext";
import { RelatedLinks } from "../nav/RelatedLinks";
import type { RunningReport } from "../../lib/report/run-progress";
import { solutionKey, waitsForPerson } from "../../lib/solutions/types";
import type { Advice } from "./Solve";
import { Solve } from "./Solve";
import type { Solving } from "./useSolving";
import { useSolving } from "./useSolving";
import { SheetCard } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import { useRole } from "../auth/RoleContext";
import type { LeftOpen } from "../../lib/intake/types";
import { answerName } from "../intake/record";
import { ShareCard } from "./ShareCard";
import { basisMeaning, basisOf, gapWord, sourceLabel } from "./basis";
import type { BasisInput } from "./basis";
import {
  columnDecimals,
  fmtDate,
  fmtDay,
  forecastRange,
  isMoneyLike,
  numberDecimals,
  signedMoney,
} from "./figures";
import type { MoneyLike, Severity } from "./figures";
import type { MeasureRow, PanelWords } from "./panel";
import {
  NOT_RECORDED,
  fig,
  headline,
  historyLines,
  inputLines,
  inputWords,
  panelRows,
  severityTally,
  valueText,
} from "./panel";
import type {
  FactInfo,
  FactMap,
  Finding,
  Gap,
  Rec,
  ReportView,
  StatedVsMeasuredRow,
} from "./types";
import { Logo } from "../brand/Mark";
import { niceTicks } from "../../lib/charts/ticks";
import { HBars } from "../charts/Viz";
import { Retry } from "../sheet/Retry";

/** The menu's business name (app/api/nav), for a printed report without one of its own. */
interface NavCounts {
  business: string | null;
}

/** UX spec §7: reasons pre-filled as chips — a required field produces junk. */
const DECLINE_CHIPS = ["tried", "market", "now"] as const;

const CASES = new Set(["base", "downside", "upside"]);

const NONE = <span className="rq-none">-</span>;

/** The severity word's ink: only what is urgent is tinted. */
const SEVERITY_TONE: Readonly<Record<Severity, string>> = {
  critical: "alarm",
  high: "drift",
  medium: "low",
  low: "low",
};

/** How many measured lines and open questions show before the rest fold away. */
const FIRST_ROWS = 5;
const FIRST_GAPS = 3;

const upper = (x: string): string => x.replace(/^./, (c) => c.toUpperCase());

/** The report's translator, its shared sheet words, and the reader's locale. */
function useWords() {
  const t = useTranslations("report");
  const sheet = useTr("sheet");
  const report = useTr("report");
  const econ = useTr("econWords");
  const words = useTr("reportWords");
  const hours = useTr("hoursWords");
  const w: PanelWords = { tr: report.tr, locale: report.locale, econ: econ.tr };
  return { t, st: sheet.tr, tr: report.tr, locale: report.locale, w, rw: words.tr, hw: hours.tr };
}

function useNav(): NavCounts | null {
  const [nav, setNav] = useState<NavCounts | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch("/api/nav")
      .then(async (r) => (r.ok ? ((await r.json()) as NavCounts) : null))
      .then((n) => {
        if (alive && n) setNav(n);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return nav;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sat 17 Oct 2026 · 14:06" — the viewer's own clock; another language writes its own date. */
export function clockText(d: Date, locale: AppLocale = "en"): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const day =
    locale === "en"
      ? `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
      : new Intl.DateTimeFormat(intlTag(locale), {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        }).format(d);
  return `${day} · ${hh}:${mm}`;
}

/** The viewer's own clock, read after mount. */
function useClock(locale: AppLocale): string | null {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(clockText(new Date(), locale));
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [locale]);
  return now;
}

/* ── the masthead: paper only, the app shows its own bar on a screen ── */

function Masthead({
  map,
  currency,
  nav,
}: {
  map: FactMap | null;
  currency: string | null;
  nav: NavCounts | null;
}) {
  const { locale } = useWords();
  const clock = useClock(locale);
  const business =
    map?.["identity.business_name"]?.value ??
    map?.["identity.legal_name"]?.value ??
    nav?.business ??
    null;
  const platform = map?.["presence.platforms"]?.value ?? null;
  const context = [business, platform, currency].filter((x): x is string => !!x);
  return (
    <header className="rq-mast rq-mast-print">
      <div className="rq-mast-l">
        <span className="rq-mark">
          <Logo onDark />
        </span>
        {context.length > 0 && <span className="rq-ctx">{context.join(" · ")}</span>}
      </div>
      <div className="rq-mast-r">{clock && <span className="rq-clock">{clock}</span>}</div>
    </header>
  );
}

/* ── the provenance of one recorded fact ── */

/** "You told me", and "your own estimate" where it was one. */
function useSourceWords() {
  const { st } = useWords();
  return (f: BasisInput): string => {
    const basis = basisOf(f);
    if (basis === null) return gapWord(f.status, st).toLocaleLowerCase();
    const source = sourceLabel(f.source_kind, st);
    return basis === "ESTIMATED" ? `${source} · ${basisMeaning(basis, st)}` : source;
  };
}

function FactLine({ f }: { f: FactInfo | undefined }): ReactNode {
  const { t, locale } = useWords();
  const source = useSourceWords();
  if (!f) return <>{t("fact.notInSnapshot")}</>;
  if (f.withheld && f.value === null) return <>{t("fact.withheld")}</>;
  return (
    <>
      {source(f)}
      {f.observed_at !== undefined && <> · {fmtDate(f.observed_at, locale)}</>}
      {f.withheld && <> · {t("fact.withheld")}</>}
    </>
  );
}

/* ── the head and the key figures ── */

/** "+€212": whole money with its sign, for a range read at a glance. */
function signedWhole(m: MoneyLike, locale: AppLocale): string {
  const text = wholeMoney(Math.abs(m.amount_minor), m.currency, locale);
  return `${m.amount_minor < 0 ? "−" : m.amount_minor > 0 ? "+" : ""}${text}`;
}

/**
 * L-5: the model wrote this report in its generator's language. A reader
 * in another language is told which, named in their own language; the
 * words are shown as written, never machine-translated on the way.
 */
function WrittenIn({ written, locale }: { written: string; locale: AppLocale }) {
  const mw = useTranslations("modelWords");
  if (written === locale) return null;
  let language = written;
  try {
    language =
      new Intl.DisplayNames([intlTag(locale)], { type: "language" }).of(written) ?? written;
  } catch {
    /* an unknown tag prints as itself */
  }
  return <p className="rq-label">{mw("reportWrittenIn", { language })}</p>;
}

/** The first sentence of the model's summary; the rest stays under the fold. */
export function firstSentence(text: string): string {
  const m = /^.*?[.!?。！？](?=\s|$|[^\s\d])/u.exec(text.trim());
  return m ? m[0] : text.trim();
}

/** The title says what the report is worth; Print and Share stand beside it. */
function Head({
  report,
  rows,
  actions,
}: {
  report: ReportView;
  rows: MeasureRow[];
  actions?: ReactNode;
}) {
  const { t, locale } = useWords();
  const head = headline(report.recommendations, report.diagnosis_grade ?? "D");
  const computed = rows.filter((r) => r.result !== null).length;
  const whole = (m: MoneyLike) => {
    const text = wholeMoney(Math.abs(m.amount_minor), m.currency, locale);
    return m.amount_minor < 0 ? `−${text}` : text;
  };
  return (
    <header className="ph rq-ph">
      <div className="ph-main">
        <h1 className="ph-title">
          {head
            ? t(head.range.low.amount_minor < 0 ? "head.change" : "head.more", {
                range: rangeOf(whole(head.range.low), whole(head.range.high), locale),
              })
            : rows.length > 0
              ? t("head.computed", {
                  computed: num(computed, 0, locale),
                  total: num(rows.length, 0, locale),
                })
              : t("panel.diagnosis")}
        </h1>
        <p className="ph-lede">
          {head && <>{t("head.if", { title: head.title })} · </>}
          {fmtDate(report.generated_at, locale)}
          {report.changed_since && report.changed_since.count > 0 && (
            // S8: the facts under this report have moved since it was written.
            <span role="status">
              {" "}
              · {t("panel.changedSince", { count: report.changed_since.count })}
            </span>
          )}
        </p>
        <WrittenIn written={report.language ?? "en"} locale={locale} />
      </div>
      {actions && <div className="ph-aside rq-actions noprint">{actions}</div>}
    </header>
  );
}

/** The measures as a short list; "Why" turns the card into one figure's working. */
function KeyFigures({ report, rows }: { report: ReportView; rows: MeasureRow[] }) {
  const { t, locale } = useWords();
  const [selected, setSelected] = useState<string | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const current = rows.find((r) => r.id === selected) ?? null;
  const prior = report.prior ?? null;
  useEffect(() => {
    if (selected !== null) back.current?.focus();
  }, [selected]);
  if (current) {
    return (
      <SheetCard
        className="rq-figs"
        title={current.name}
        meta={
          <button ref={back} type="button" className="act" onClick={() => setSelected(null)}>
            {t("why.back")}
          </button>
        }
      >
        <Working report={report} row={current} />
      </SheetCard>
    );
  }
  return (
    <SheetCard
      className="rq-figs"
      title={t("why.figures")}
      meta={prior ? t("panel.prior", { date: fmtDate(prior.generated_at, locale) }) : undefined}
    >
      {rows.length === 0 ? (
        <p className="rq-empty">{t("panel.empty")}</p>
      ) : (
        <table className="rq-key">
          <caption className="sr-only">{t("panel.caption")}</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">{t("col.measure")}</th>
              <th scope="col">{t("col.result")}</th>
              <th scope="col">{t("col.derivation")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">
                  {r.name}
                  {r.flag && r.result && (
                    <span className={`word ${r.flag.tone}`}>{r.flag.word}</span>
                  )}
                </th>
                <td className="num">
                  {r.result ? (
                    fig(r.result)
                  ) : (
                    <span className="rq-none">{r.flag?.word ?? "-"}</span>
                  )}
                  {r.prior && (
                    <span className="rq-was">{t("why.was", { figure: fig(r.prior) })}</span>
                  )}
                </td>
                <td className="rq-key-why noprint">
                  <button type="button" className="rq-link" onClick={() => setSelected(r.id)}>
                    {t("why.button")}
                    <span className="sr-only">{t("why.buttonSr", { name: r.name })}</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </SheetCard>
  );
}

/* ── how one figure was worked out ── */

function Working({ report, row }: { report: ReportView; row: MeasureRow }) {
  const { t, st, w } = useWords();
  const source = useSourceWords();
  const map = report.fact_map;
  const keys =
    row.computed?.derived_from ?? row.refusal?.missing.filter((k) => !k.includes("<")) ?? [];
  const inputs = inputLines(keys, map, w, st);
  const missingWords =
    row.refusal?.missing.filter((k) => k.includes("<")).map((k) => inputWords(k, map, w.tr)) ?? [];
  const lines = historyLines({
    row,
    issuedAt: report.generated_at,
    priorAt: report.prior?.generated_at ?? null,
    keys,
    history: report.history ?? {},
    map,
    words: w,
  });
  return (
    <div className="rq-working" aria-live="polite">
      {row.result && (
        <p className="rq-why-fig">
          <span className="rq-why-num">{fig(row.result)}</span>
          {row.flag && <span className={`word ${row.flag.tone}`}>{row.flag.word}</span>}
        </p>
      )}
      <p className="rq-prose">{row.computed ? row.words : row.refusal?.why}</p>
      {row.computed && <p className="rq-why-formula">{row.computed.formula}</p>}
      {(inputs.length > 0 || missingWords.length > 0) && (
        <>
          <p className="rq-label">{row.computed ? t("why.inputs") : t("why.missingInputs")}</p>
          <ul className="rq-inputs">
            {inputs.map((i) => {
              const f = map[i.key];
              return (
                <li key={i.key}>
                  <div>
                    <span className="rq-in-name">{i.name}</span>
                    <span className="rq-in-src">
                      {i.source === NOT_RECORDED
                        ? row.computed
                          ? t("fact.notInSnapshot")
                          : t("why.missing")
                        : f
                          ? f.withheld
                            ? t("fact.withheld")
                            : source(f)
                          : i.source}
                    </span>
                  </div>
                  {i.value !== null && <span className="rq-in-val">{i.value}</span>}
                </li>
              );
            })}
            {missingWords.map((m) => (
              <li key={m}>
                <span className="rq-in-name">{upper(m)}</span>
                <span className="rq-in-src">{t("why.missing")}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {lines.length > 1 && (
        <Fold label={t("why.history")}>
          <ul className="rq-hist">
            {lines.map((l, i) => (
              <li key={`${l.date}-${i}`}>
                <span className="rq-hist-d">{l.date}</span>
                <span className="rq-hist-t">{l.text}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

/* ── below the figures ── */

function Evidence({
  keys,
  map,
  change,
}: {
  keys: string[];
  map: FactMap;
  /** Where each of them is changed or answered; a fact nobody can change here has no link. */
  change?: Record<string, string> | undefined;
}) {
  const { t, tr, locale } = useWords();
  return (
    <ul className="rq-evidence">
      {keys.map((k) => {
        const f = map[k];
        const value = f ? valueText(f, locale) : null;
        return (
          <li key={k}>
            <span className="rq-ev-key">{inputWords(k, map, tr)}</span>
            {value !== null && (
              <>
                {" "}
                = <span className="fig">{value}</span>
              </>
            )}{" "}
            · <FactLine f={f} />
            {change?.[k] !== undefined && (
              <Link
                className="rq-ev-go noprint"
                href={change[k]}
                aria-label={`${t(value === null ? "gaps.answer" : "findings.change")}: ${inputWords(k, map, tr)}`}
              >
                {t(value === null ? "gaps.answer" : "findings.change")}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Said and measured as two places on one zero-based scale, in percent of
 * the larger; null unless both are figures in one unit.
 */
export function svmPair(stated: unknown, measured: unknown): { a: number; b: number } | null {
  const amount = (v: unknown) =>
    typeof v === "number" ? v : isMoneyLike(v) ? v.amount_minor : null;
  const a = amount(stated);
  const b = amount(measured);
  if (a === null || b === null || a < 0 || b < 0) return null;
  if (isMoneyLike(stated) !== isMoneyLike(measured)) return null;
  if (isMoneyLike(stated) && isMoneyLike(measured) && stated.currency !== measured.currency) {
    return null;
  }
  const top = Math.max(a, b);
  if (top === 0) return null;
  return { a: (a / top) * 94 + 3, b: (b / top) * 94 + 3 };
}

function StatedVsMeasured({ rows, map }: { rows: StatedVsMeasuredRow[]; map: FactMap }) {
  const { t, tr, locale } = useWords();
  const monies = rows.flatMap((r) =>
    [r.stated.value, r.measured.value].filter((v): v is MoneyLike => isMoneyLike(v)),
  );
  const dec = columnDecimals(monies);
  const show = (v: unknown): ReactNode => {
    if (typeof v === "number") return num(v, numberDecimals([v]), locale);
    if (isMoneyLike(v)) return moneyText(v.amount_minor, v.currency, locale);
    // Words against a measurement (no-shows, specs/bookings.md §4): shown, not subtracted.
    if (typeof v === "string" && v.trim() !== "") return v;
    return NONE;
  };
  return (
    <div className="rq-table-wrap">
      <table className="rt rq-svm">
        <caption className="sr-only">{t("svm.caption")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("svm.measure")}</th>
            <th scope="col" className="num">
              <span className="vz-key vz-hollow" aria-hidden="true" /> {t("svm.said")}
            </th>
            <th scope="col" className="num">
              <span className="vz-key vz-ink" aria-hidden="true" /> {t("svm.measured")}
            </th>
            <th scope="col" className="rq-svm-viz" aria-hidden="true" />
            <th scope="col" className="num">
              {t("svm.difference")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const d = s.delta;
            const pair = svmPair(s.stated.value, s.measured.value);
            return (
              <tr key={s.field_key}>
                {/* Where the two figures come from is under the card's fold (SvmSources). */}
                <th scope="row">
                  {inputWords(s.field_key, map, tr).replace(/^./, (c) => c.toUpperCase())}
                </th>
                <td className="num" data-label={t("svm.said")}>
                  {s.stated.value === null ? t("svm.notKnown") : show(s.stated.value)}
                </td>
                <td className="num" data-label={t("svm.measured")}>
                  {show(s.measured.value)}
                </td>
                <td className="rq-svm-viz" aria-hidden="true">
                  {pair !== null && (
                    <span className="vz-dumb-track">
                      <span
                        className="vz-dumb-join"
                        style={{
                          left: `${Math.min(pair.a, pair.b).toFixed(2)}%`,
                          width: `${Math.abs(pair.a - pair.b).toFixed(2)}%`,
                        }}
                      />
                      <span className="vz-dumb-a" style={{ left: `${pair.a.toFixed(2)}%` }} />
                      <span className="vz-dumb-b" style={{ left: `${pair.b.toFixed(2)}%` }} />
                    </span>
                  )}
                </td>
                <td className="num" data-label={t("svm.difference")}>
                  {d === null
                    ? null
                    : d.pct !== null
                      ? `${delta(d.pct, 0, locale)} %`
                      : d.currency !== null
                        ? signedMoney({ amount_minor: d.amount, currency: d.currency }, dec, locale)
                        : delta(d.amount, numberDecimals([d.amount]), locale)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Where each row's two figures come from: the account that measured it and
 * over which days, and the owner's own answer with its basis and its date.
 * It stood as two lines under every measure in the table (sixteen lines of
 * small print for eight measures, nearly all alike); it is one list under
 * the card's fold now, and is printed in full on paper (rule 2: no figure
 * without its provenance in reach).
 */
function SvmSources({ rows, map }: { rows: StatedVsMeasuredRow[]; map: FactMap }) {
  const { t, tr, locale } = useWords();
  const source = useSourceWords();
  return (
    <ul className="rq-evidence rq-svm-src">
      {rows.map((s) => {
        const period = /over (\S+)\.\.(\S+)/.exec(s.measured.method);
        return (
          <li key={s.field_key}>
            <span className="rq-ev-key">
              {inputWords(s.field_key, map, tr).replace(/^./, (c) => c.toUpperCase())}
            </span>
            <span className="src rq-src">
              {t("svm.observed", {
                provider: s.provider,
                when: period
                  ? rangeOf(
                      fmtDate(period[1] ?? "", locale),
                      fmtDate(period[2] ?? "", locale),
                      locale,
                    )
                  : t("svm.read", { date: fmtDate(s.measured.observed_at, locale) }),
              })}
            </span>
            <span className="src rq-src">
              {t("svm.yours", {
                source: source(s.stated),
                date: fmtDate(s.stated.observed_at, locale),
              })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Rule 11, with materiality (lib/connectors/materiality.ts): a delta that
 * matters is shown in full; the rest collapse into one quiet line with
 * their detail one click away. Nothing is dropped, and the analysis uses
 * the measured figure either way.
 */
function StatedVsMeasuredCard({ rows, map }: { rows: StatedVsMeasuredRow[]; map: FactMap }) {
  const { t, rw, locale } = useWords();
  const split = useMemo(() => splitByMateriality(rows), [rows]);
  const [open, setOpen] = useState(false);
  const line = quietLine(split.quiet, rows.length, rw, locale);
  return (
    <SheetCard
      className="rq-card"
      title={split.material.length === 0 ? t("svm.titleHeld") : t("svm.title")}
      foot={
        <Fold className="rq-proof">
          <p>{t("svm.foot")}</p>
          <SvmSources rows={rows} map={map} />
        </Fold>
      }
    >
      {split.material.length > 0 && (
        <StatedVsMeasured rows={split.material.slice(0, FIRST_ROWS)} map={map} />
      )}
      {split.material.length > FIRST_ROWS && (
        <Fold className="rq-proof" label={t("more", { count: split.material.length - FIRST_ROWS })}>
          <StatedVsMeasured rows={split.material.slice(FIRST_ROWS)} map={map} />
        </Fold>
      )}
      {line !== null && (
        <div className="rq-svm-quiet">
          <p className="rq-summary">{line}</p>
          <button
            type="button"
            className="rq-link"
            aria-expanded={open}
            aria-controls="rq-svm-quiet-detail"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? t("svm.hide") : t("svm.show")}
          </button>
          {open && (
            <div id="rq-svm-quiet-detail" className="rq-svm-quiet-detail">
              <StatedVsMeasured rows={split.quiet.map((q) => q.row)} map={map} />
            </div>
          )}
        </div>
      )}
    </SheetCard>
  );
}

function Decline({ onSubmit, busy }: { onSubmit: (reason: string) => void; busy: boolean }) {
  const { t } = useWords();
  const [reason, setReason] = useState("");
  // The chip's words are what is recorded as the reason: the owner's language, as given.
  const chips = DECLINE_CHIPS.map((c) => t(`decline.chip.${c}`));
  return (
    <div className="rp-decline">
      <p>{t("decline.lede")}</p>
      <div className="rp-chips">
        {chips.map((c) => (
          <button
            key={c}
            className={reason === c ? "rp-chip on" : "rp-chip"}
            aria-pressed={reason === c}
            onClick={() => setReason(reason === c ? "" : c)}
            disabled={busy}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="rp-decline-row">
        <input
          className="field"
          aria-label={t("decline.label")}
          placeholder={t("decline.placeholder")}
          value={chips.includes(reason) ? "" : reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
        />
        <button className="ghost" onClick={() => onSubmit(reason)} disabled={busy}>
          {busy ? t("decline.recording") : t("decline.record")}
        </button>
      </div>
    </div>
  );
}

/** The three worked cases behind a recommendation's range, with their arithmetic. */
function ForecastCases({ rec }: { rec: Rec }) {
  const { t, locale } = useWords();
  const s = rec.scenario;
  const cases = [s.base_case, s.downside_case, s.upside_case];
  const range = forecastRange(s.downside_case, s.upside_case, s.base_case);
  const monies = cases.map((c) => c.profit_delta_monthly ?? null);
  const hasFigures = monies.some((m) => m !== null);
  const dec = columnDecimals(monies);
  const cur = range?.currency ?? monies.find((m) => m !== null)?.currency ?? null;
  return (
    <div className="rq-forecast">
      <div className="rq-table-wrap">
        <table className="rt rq-cases">
          <caption className="sr-only">{t("forecast.caption", { title: rec.title })}</caption>
          <thead>
            <tr>
              <th scope="col">{t("forecast.case")}</th>
              {hasFigures && (
                <th scope="col" className="num">
                  {cur !== null ? t("col.perMonth", { currency: cur }) : t("forecast.perMonth")}
                </th>
              )}
              <th scope="col">{t("forecast.what")}</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((o) => (
              <tr key={o.case}>
                <th scope="row">{CASES.has(o.case) ? t(`case.${o.case as "base"}`) : o.case}</th>
                {hasFigures && (
                  <td
                    className="num"
                    data-label={
                      cur !== null ? t("col.perMonth", { currency: cur }) : t("forecast.perMonth")
                    }
                  >
                    {o.profit_delta_monthly
                      ? signedMoney(o.profit_delta_monthly, dec, locale)
                      : NONE}
                  </td>
                )}
                <td data-label={t("forecast.whatShort")}>
                  {o.statement}
                  {o.formula !== null && <code className="rq-formula">{o.formula}</code>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Why a recommendation holds: its reason, break-even, what it rests on and the three cases. */
function RecWhy({
  rec,
  map,
  findings,
}: {
  rec: Rec;
  map: FactMap;
  /** Named where it stands apart from them. */
  findings: readonly Finding[] | null;
}) {
  const { t, tr } = useWords();
  const addresses = (findings === null ? [] : rec.addresses).flatMap((i) =>
    findings?.[i] ? [findings[i].title] : [],
  );
  return (
    <>
      <p className="rq-prose">{rec.rationale}</p>
      {addresses.length > 0 && (
        <p className="rq-prose">
          <strong>{t("rec.answers")}</strong> {addresses.join(" · ")}
        </p>
      )}
      <p className="rq-prose">
        <strong>{t("rec.breakEven")}</strong> {rec.scenario.breakeven_condition}
      </p>
      {rec.sensitivity_callouts.map((c) => (
        <p className="rq-prose" key={c}>
          <strong>{t("rec.highSensitivity")}</strong> {c}
        </p>
      ))}
      <p className="rq-prose">
        <strong>{t("rec.changeMind")}</strong> {rec.reversibility.if_you_change_your_mind}
      </p>
      <ForecastCases rec={rec} />
      <p className="rq-label rq-sub-h">{t("rec.assumptions")}</p>
      <ul className="rq-evidence">
        {rec.scenario.assumptions.map((a) => {
          const f = a.source_field !== null ? map[a.source_field] : undefined;
          return (
            <li key={a.statement}>
              <span className="rq-ev-text">{a.statement}</span> ·{" "}
              {a.source_field !== null ? (
                <>
                  <FactLine f={f} /> ·{" "}
                  {t("rec.from", { input: inputWords(a.source_field, map, tr) })}
                </>
              ) : (
                t("rec.nobody")
              )}{" "}
              · {t("rec.sensitivity", { level: a.sensitivity })}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Answering one recommendation: "Look into this", or "Not for us" with a reason if they give one. */
function useRespond(reportId: string, index: number, onChanged: () => Promise<void>) {
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);
  const respond = useCallback(
    async (response: "look_into" | "not_for_us", reason?: string) => {
      setBusy(true);
      try {
        await fetch("/api/report/respond", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ report_id: reportId, index, response, reason }),
        });
        await onChanged();
      } finally {
        setBusy(false);
        setDeclining(false);
      }
    },
    [reportId, index, onChanged],
  );
  return { declining, setDeclining, busy, respond };
}

/** A recommendation's range in one line, where it has one. */
function RecRange({ rec }: { rec: Rec }) {
  const { t, locale } = useWords();
  const range = forecastRange(
    rec.scenario.downside_case,
    rec.scenario.upside_case,
    rec.scenario.base_case,
  );
  return range === null ? null : (
    <p className="rq-rec-range">
      <span className="fig rq-range-fig">
        {rangeOf(signedWhole(range.low, locale), signedWhole(range.high, locale), locale)}
      </span>
      <span className="rq-label">{t("forecast.range")}</span>
    </p>
  );
}

/** What opens under a recommendation picked at its finding: its numbers, and "Not for us". */
function RecNumbers({
  rec,
  index,
  reportId,
  map,
  onChanged,
}: {
  rec: Rec;
  index: number;
  reportId: string;
  map: FactMap;
  onChanged: () => Promise<void>;
}) {
  const { t } = useWords();
  const { declining, setDeclining, busy, respond } = useRespond(reportId, index, onChanged);
  return (
    <>
      <RecRange rec={rec} />
      <RecWhy rec={rec} map={map} findings={null} />
      {rec.status !== "proposed" ? null : declining ? (
        <Decline busy={busy} onSubmit={(reason) => void respond("not_for_us", reason)} />
      ) : (
        <div className="rp-actions noprint">
          <button type="button" className="act" onClick={() => setDeclining(true)} disabled={busy}>
            {t("rec.notForUs")}
          </button>
        </div>
      )}
    </>
  );
}

function RecommendationItem({
  rec,
  index,
  reportId,
  map,
  findings,
  onChanged,
  readOnly,
}: {
  rec: Rec;
  index: number;
  reportId: string;
  map: FactMap;
  findings: readonly Finding[];
  onChanged: () => Promise<void>;
  /** A shared link (idea 51): the recommendation as written, without the owner's answers. */
  readOnly: boolean;
}) {
  const { declining, setDeclining, busy, respond } = useRespond(reportId, index, onChanged);
  const { t } = useWords();
  return (
    <li className="rq-item rq-rec">
      <div className="rq-rec-main">
        <h3 className="rq-item-title">{rec.title}</h3>
        <p className="rq-label">
          {t("rec.meta", { effort: rec.effort, undo: rec.reversibility.level })}
        </p>
      </div>
      <RecRange rec={rec} />
      <Fold label="why" className="rq-proof">
        <RecWhy rec={rec} map={map} findings={findings} />
      </Fold>

      {/* §8: two actions, equal visual weight — "no" is a legitimate answer */}
      {!readOnly && rec.status === "proposed" && !declining && (
        <div className="rp-actions">
          <button className="act" onClick={() => void respond("look_into")} disabled={busy}>
            {t("rec.lookInto")}
          </button>
          <button className="act" onClick={() => setDeclining(true)} disabled={busy}>
            {t("rec.notForUs")}
          </button>
        </div>
      )}
      {!readOnly && declining && (
        <Decline busy={busy} onSubmit={(reason) => void respond("not_for_us", reason)} />
      )}
      {!readOnly && rec.status === "accepted" && (
        <p className="rq-responded">{t("rec.lookingInto")}</p>
      )}
      {!readOnly && rec.status === "rejected" && (
        <p className="rq-responded">
          {t("rec.declined")}
          {rec.rejection_reason !== null &&
            ` · ${t("rec.reason", { reason: rec.rejection_reason })}`}
        </p>
      )}
    </li>
  );
}

/**
 * The report itself, below the masthead — shared by the owner's screen and
 * the read-only shared link (idea 51). Read-only drops every action and
 * every link into the account: the recommendation answers, "Answer now",
 * "See every weekday".
 */
export function ReportBody({
  report,
  readOnly,
  solving = null,
  onChanged,
  foot,
  actions,
  children,
}: {
  report: ReportView;
  readOnly: boolean;
  /** Solving the findings where they stand (./Solve); null on a shared link, and until it is read. */
  solving?: Solving | null;
  onChanged: () => Promise<void>;
  /** The footer's last line: the snapshot reference, or the shared-link note. */
  foot?: ReactNode;
  /** Owner-only actions beside the title: update, share, print. */
  actions?: ReactNode;
  /** Owner-only sections drawn above the footer (the share card). */
  children?: ReactNode;
}) {
  const { t, w, tr, rw, hw, locale } = useWords();
  const tb = useTranslations("reportBenchmark");
  const rows = useMemo(
    () => panelRows(report.unit_economics, report.prior?.unit_economics ?? null, w),
    [report, w],
  );
  // A report on paper carries its proof: a closed fold prints nothing, so the
  // folds that hold evidence, cases and assumptions open for the print and
  // close again after it (their own line is not printed, app/report.css).
  useEffect(() => {
    const opened: HTMLDetailsElement[] = [];
    const before = () => {
      for (const d of document.querySelectorAll<HTMLDetailsElement>("details.rq-proof")) {
        if (!d.open) {
          d.open = true;
          opened.push(d);
        }
      }
    };
    const after = () => {
      for (const d of opened.splice(0)) d.open = false;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  const eco = report.unit_economics;
  const map = report.fact_map;
  const measured = eco.stated_vs_measured ?? [];
  const margins = useMemo(
    () =>
      eco.offers
        .flatMap((o) => (o.margin_pct ? [{ ...o, margin: o.margin_pct.value }] : []))
        .sort((a, b) => b.margin - a.margin),
    [eco.offers],
  );
  // A product sold for less than it costs runs left of zero, as far as it loses.
  const worst = margins.at(-1)?.margin ?? 0;
  const marginTicks = worst < 0 ? niceTicks(worst, 100, 5) : [0, 20, 40, 60, 80, 100];

  // A margin the chart below already draws is not repeated among the figures; one
  // that could not be worked out, or needs attention, stays in the list.
  const figures =
    margins.length > 1
      ? rows.filter((r) => !r.id.startsWith("offer:") || r.result === null || r.flag !== null)
      : rows;
  const tally = severityTally(report.findings, tr);
  const lead = firstSentence(report.summary);
  const lang = report.language ?? "en";
  // A recommendation is decided at the first finding it answers (TASKS-TEDI 173);
  // one that answers none here keeps its place in the list below.
  const recs = report.recommendations.map((rec, index) => ({ rec, index }));
  const homeOf = (rec: Rec) => rec.addresses.find((i) => report.findings[i] !== undefined);
  const atFinding = solving?.may === true;
  const listed = atFinding ? recs.filter(({ rec }) => homeOf(rec) === undefined) : recs;
  const adviceFor = (i: number): Advice[] =>
    !atFinding
      ? []
      : recs
          .filter(({ rec }) => homeOf(rec) === i)
          .map(({ rec, index }) => ({
            id: `r${index}`,
            title: rec.title,
            how: firstSentence(rec.rationale),
            numbers: (
              <RecNumbers
                rec={rec}
                index={index}
                reportId={report.id}
                map={map}
                onChanged={onChanged}
              />
            ),
            settled:
              rec.status === "rejected"
                ? [
                    t("rec.declined"),
                    ...(rec.rejection_reason !== null
                      ? [t("rec.reason", { reason: rec.rejection_reason })]
                      : []),
                  ].join(" · ")
                : null,
          }));
  const solutionFor = (f: Finding) =>
    solving?.solutions.find((s) => s.finding_key === solutionKey(f)) ?? null;
  // Begun on an earlier report whose finding this one no longer has: it goes on below.
  const elsewhere = (solving?.solutions ?? []).filter(
    (s) => s.status !== "done" && !report.findings.some((f) => solutionKey(f) === s.finding_key),
  );
  const gapRow = (g: Gap) => (
    <li className="rq-gap" key={g.question_id}>
      <div>
        <p className="rq-gap-q">{g.prompt}</p>
        {/* What an answer buys, only where it says more than that it helps. */}
        {(g.blocking || /\d/.test(g.buys)) && (
          <p className="rq-gap-b">
            {g.blocking && <span className="word drift">{t("gaps.blocking")}</span>}
            {gapBuysWords(g.buys, g.priority, rw, locale)}
          </p>
        )}
      </div>
      {!readOnly && (
        <Link className="act noprint" href={`/intake?ask=${encodeURIComponent(g.question_id)}`}>
          {t("gaps.answer")}
        </Link>
      )}
    </li>
  );

  return (
    <>
      <Head report={report} rows={rows} actions={actions} />
      <div className="rq-top">
        {/* ── findings: a worded flag; colour only tints the word ── */}
        <SheetCard
          id="rq-findings"
          title={
            report.findings.length === 0
              ? t("findings.none")
              : t("findings.title", { count: report.findings.length })
          }
          meta={
            tally.length > 0
              ? tally.map((x) => `${num(x.n, 0, locale)} ${x.word}`).join(" · ")
              : undefined
          }
          foot={
            <Fold label={t("findings.summary")} className="rq-proof">
              <p lang={lang}>{report.summary}</p>
            </Fold>
          }
        >
          {report.findings.length > 0 ? (
            <ol className="rq-list rq-finds">
              {report.findings.map((f, i) => {
                const solution = solutionFor(f);
                return (
                  <li key={f.title} id={`rq-f${i + 1}`}>
                    <details className="rq-proof rq-find">
                      <summary>
                        <span className={`word ${SEVERITY_TONE[f.severity]}`}>
                          {upper(t(`tally.${f.severity}`))}
                        </span>
                        <h3 className="rq-item-title">{f.title}</h3>
                        <span className="rq-label">
                          {f.area.replace(/_/g, " ")}
                          {f.kind === "measured" && (
                            <span title={t("findings.measuredTitle")}>
                              {" "}
                              · {t("findings.measured")}
                            </span>
                          )}
                          {f.kind === "benchmark" && (
                            <span title={tb("title")}> · {tb("label")}</span>
                          )}
                          {solution && (
                            <span className={waitsForPerson(solution) ? "sv-tag on" : "sv-tag"}>
                              {" "}
                              · {t(`solve.tag.${solution.status as "asking"}`)}
                            </span>
                          )}
                        </span>
                      </summary>
                      <div className="rq-find-body">
                        <p className="rq-prose">{f.detail}</p>
                        {solving && (
                          <Solve
                            title={f.title}
                            at={i}
                            reportId={report.id}
                            advice={adviceFor(i)}
                            solution={solution}
                            solving={solving}
                          />
                        )}
                        {f.evidence.length > 0 && (
                          <Fold label={t("findings.facts")} className="rq-proof rq-find-facts">
                            <Evidence keys={f.evidence} map={map} change={solving?.change} />
                          </Fold>
                        )}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ol>
          ) : lead !== "" ? (
            <p className="rq-prose" lang={lang}>
              {lead}
            </p>
          ) : undefined}
        </SheetCard>
        <KeyFigures report={report} rows={figures} />
      </div>

      {/* ── solved from an earlier report: the plan goes on though its finding is gone ── */}
      {solving && elsewhere.length > 0 && (
        <SheetCard className="rq-card" title={t("solve.elsewhere")}>
          <ul className="rq-list">
            {elsewhere.map((s) => (
              <li className="rq-item" key={s.id} id={`rq-s-${s.id}`}>
                <h3 className="rq-item-title">{s.title}</h3>
                <Solve
                  title={s.title}
                  at={null}
                  reportId={report.id}
                  advice={[]}
                  solution={s}
                  solving={solving}
                />
              </li>
            ))}
          </ul>
        </SheetCard>
      )}

      {/* ── recommendations with scenarios and the two equal actions ──
          The person who decides them finds each at its finding; here are those
          that answer none, and all of them for everybody else. */}
      {(listed.length > 0 || !atFinding) && (
        <SheetCard
          id="rq-recs"
          className="rq-card"
          title={listed.length === 0 ? t("recs.none") : t("recs.title", { count: listed.length })}
        >
          {listed.length > 0 ? (
            <ol className="rq-list">
              {listed.map(({ rec, index }) => (
                <RecommendationItem
                  key={rec.title}
                  rec={rec}
                  index={index}
                  reportId={report.id}
                  map={map}
                  findings={report.findings}
                  onChanged={onChanged}
                  readOnly={readOnly}
                />
              ))}
            </ol>
          ) : undefined}
        </SheetCard>
      )}

      {/* Rule 11 (P2-11): a measurement replaced an estimate, and both are shown. */}
      {measured.length > 0 && <StatedVsMeasuredCard rows={measured} map={map} />}

      {margins.length > 1 && (
        <SheetCard
          className="rq-card"
          title={t("viz.marginsTitle")}
          foot={
            <Fold className="rq-proof">
              <p>{t("measure.offer.words")}</p>
            </Fold>
          }
        >
          <HBars
            label={t("viz.marginsTitle")}
            max={100}
            axis={{ ticks: marginTicks, format: (v) => `${num(v, 0, locale)} %` }}
            {...(eco.blended_margin_pct
              ? {
                  refAt: eco.blended_margin_pct.value,
                  refLabel: `${t("measure.blended_margin.name")} ${num(eco.blended_margin_pct.value, 1, locale)} %`,
                }
              : {})}
            rows={margins.map((o) => ({
              key: o.offer_id,
              label: o.name,
              note:
                o.cost_to_deliver !== null
                  ? t("viz.priceCost", {
                      price: moneyText(o.price.amount_minor, o.price.currency, locale),
                      cost: moneyText(
                        o.cost_to_deliver.amount_minor,
                        o.cost_to_deliver.currency,
                        locale,
                      ),
                    })
                  : undefined,
              value: o.margin,
              display: `${num(o.margin, 1, locale)} %`,
              tone: o.margin < 0 ? ("loss" as const) : ("ok" as const),
            }))}
          />
        </SheetCard>
      )}

      {/* ── trading hours (P2-30): measured, deterministic, the arithmetic shown ── */}
      {report.trading_hours && (
        <SheetCard
          className="rq-card"
          title={
            report.trading_hours.findings.length === 0
              ? t("hours.none")
              : t("hours.title", { count: report.trading_hours.findings.length })
          }
          meta={!readOnly ? <Link href="/hours">{t("hours.link")}</Link> : undefined}
          foot={
            <Fold className="rq-proof">
              <p>
                {t("hours.label", {
                  from: fmtDay(report.trading_hours.from, undefined, locale),
                  to: fmtDay(report.trading_hours.to, undefined, locale),
                })}{" "}
                · {hoursLineWords(report.trading_hours.coverage, hw, locale)}
              </p>
              <p>{hoursLineWords(report.trading_hours.limit, hw, locale)}</p>
              <ul className="rq-evidence">
                {report.trading_hours.findings.flatMap((f) =>
                  [f.detail, ...f.arithmetic].map((a) => <li key={f.signal + a}>{a}</li>),
                )}
              </ul>
            </Fold>
          }
        >
          <ul className="rq-list">
            {report.trading_hours.findings.map((f) => (
              <li className="rq-item" key={f.signal}>
                <h3 className="rq-item-title">{f.title}</h3>
                {f.signal === "too_early" && <p className="rq-label">{t("hours.tooEarly")}</p>}
              </li>
            ))}
          </ul>
        </SheetCard>
      )}

      {/* ── what would sharpen this ── */}
      {report.data_gaps.length > 0 && (
        <SheetCard className="rq-card" title={t("gaps.label")}>
          <ul className="rq-list">{report.data_gaps.slice(0, FIRST_GAPS).map(gapRow)}</ul>
          {report.data_gaps.length > FIRST_GAPS && (
            <Fold
              className="rq-proof"
              label={t("more", { count: report.data_gaps.length - FIRST_GAPS })}
            >
              <ul className="rq-list">{report.data_gaps.slice(FIRST_GAPS).map(gapRow)}</ul>
            </Fold>
          )}
        </SheetCard>
      )}

      {children}

      <footer className="rq-foot">
        <p>{t("foot")}</p>
        {foot && <p>{foot}</p>}
      </footer>
    </>
  );
}

/* ── the screen ── */

function Shell({
  map,
  currency,
  nav,
  children,
}: {
  map: FactMap | null;
  currency: string | null;
  nav: NavCounts | null;
  children: ReactNode;
}) {
  return (
    <div className="rq">
      <Masthead map={map} currency={currency} nav={nav} />
      <main className="screen rq-main">
        {children}
        <RelatedLinks />
      </main>
    </div>
  );
}

/**
 * I-52a: one checkout for several businesses. This business at the report
 * price, each ticked one at the extra price; the total is shown before
 * Stripe opens.
 */
export function CheckoutChoice({
  options,
  also,
  onToggle,
  onPay,
  onCancel,
}: {
  options: CheckoutOptions;
  also: string[];
  onToggle: (profileId: string) => void;
  onPay: () => void;
  onCancel: () => void;
}) {
  const { first_price: price, extra_price } = options;
  const total = checkoutTotal(price.amount_minor, extra_price.amount_minor, also.length);
  const returning = price.amount_minor !== options.price.amount_minor;
  const { t, locale } = useWords();
  const tc = useTranslations("common");
  const money = (minor: number, currency: string) => moneyText(minor, currency, locale);
  return (
    <>
      <p className="rq-prose">
        {returning
          ? t("checkout.priceReturning", { price: money(price.amount_minor, price.currency) })
          : t("checkout.price", { price: money(price.amount_minor, price.currency) })}
        {options.others.length > 0 && (
          <>
            {" "}
            {t("checkout.others", {
              count: options.others.length,
              price: money(extra_price.amount_minor, extra_price.currency),
            })}
          </>
        )}
      </p>
      {options.others.length > 0 && (
        <ul className="rp-also">
          {options.others.map((o) => (
            <li key={o.profile_id}>
              <label>
                <input
                  type="checkbox"
                  checked={also.includes(o.profile_id)}
                  onChange={() => onToggle(o.profile_id)}
                />{" "}
                {o.business ?? tc("businessUnnamed")} ·{" "}
                {money(extra_price.amount_minor, extra_price.currency)}
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="rq-prose">
        {t("checkout.total", { total: money(total, price.currency), count: also.length + 1 })}
      </p>
      <p className="rq-prose">{t("checkout.code")}</p>
      <div className="rp-actions">
        <button className="rp-act" onClick={onPay}>
          {t("checkout.pay", { total: money(total, price.currency) })}
        </button>
        <button className="rp-act" onClick={onCancel}>
          {t("checkout.notNow")}
        </button>
      </div>
    </>
  );
}

/** Pure: one checkout's total, this business in full and each added one at the extra price. */
export function checkoutTotal(full: number, extra: number, added: number): number {
  return full + extra * Math.max(0, added);
}

/** Review 2026-11-01: how long to wait for Stripe's confirmation after coming back (about 30 s). */
const CONFIRM_TRIES = 10;
const CONFIRM_WAIT_MS = 3_000;

/** The address Stripe sends a finished checkout back to; it stays until the payment is confirmed. */
const backFromStripe = () =>
  new URLSearchParams(window.location.search).get("checkout") === "success";

/** Asked for a moment ago: the first reading of how far it is has not come back yet. */
const STARTING: RunningReport = { id: "", started_at: "", step: "reading", percent: 0 };

/** The report being written: which step it is on, and the line from 0 to 100. */
function BeingWritten({ run, again }: { run: RunningReport; again: boolean }) {
  const { t } = useWords();
  return (
    <>
      {/* An honest status line, live only while the run is. */}
      <p className="rq-status live">
        <span className="live-dot" aria-hidden="true" />{" "}
        <span role="status" aria-live="polite">
          {again && `${t("state.again")}: `}
          {t(`state.step.${run.step}`)}
        </span>
        <b className="run-pct">{t("state.percent", { percent: run.percent })}</b>
      </p>
      <RunBar percent={run.percent} />
      <p className="rq-prose">{t("state.readingLede")}</p>
    </>
  );
}

export function ReportScreen() {
  const nav = useNav();
  const refreshNav = useNavRefresh();
  const { tr: intake } = useTr("intake");
  const { t } = useWords();
  const [report, setReport] = useState<ReportView | null>(null);
  const [state, setState] = useState<
    "loading" | "none" | "generating" | "choosing" | "ready" | "error"
  >("loading");
  const [step, setStep] = useState<"reading" | "checkout" | "confirming">("reading");
  const [error, setError] = useState<string | null>(null);
  // I-52a: the owner's other unpaid businesses, offered in the same checkout.
  const [options, setOptions] = useState<CheckoutOptions | null>(null);
  const [also, setAlso] = useState<string[]>([]);
  /** The report has to be paid for first, so the discount code is worth a line. */
  /** What going back through the interview would ask, as its closing card counts it. */
  const [open, setOpen] = useState<LeftOpen | null>(null);
  const [toPay, setToPay] = useState(false);
  /** The report being written now, asked for here or before this page was opened. */
  const [run, setRun] = useState<RunningReport | null>(null);
  /** This page's own request is still waiting for its answer. */
  const asked = useRef(false);
  /** The run the menu has been told about. */
  const told = useRef("");
  /** Only the owner may have it written again (lib/auth/role-actions.ts). */
  const mayUpdate = useRole().can("report.generate");
  const solving = useSolving(report?.id ?? null, useRole().can("report.respond"), refreshNav);
  // The bell and History open one finding being solved: /report?solve=<its id>.
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    wanted.current = new URLSearchParams(window.location.search).get("solve");
  }, []);
  useEffect(() => {
    const id = wanted.current;
    if (id === null || solving === null || report === null) return;
    wanted.current = null;
    const s = solving.solutions.find((x) => x.id === id);
    if (!s) return;
    const at = report.findings.findIndex((f) => solutionKey(f) === s.finding_key);
    const row = document.getElementById(at < 0 ? `rq-s-${s.id}` : `rq-f${at + 1}`);
    const fold = row?.querySelector("details");
    if (fold) fold.open = true;
    row?.scrollIntoView({ block: "start" });
  }, [solving, report]);

  const load = useCallback(async (): Promise<boolean> => {
    const res = await fetch("/api/report");
    if (res.ok) {
      const found = (await res.json()) as ReportView & { running?: RunningReport | null };
      setReport(found);
      if (!asked.current) setRun(found.running ?? null);
      setState("ready");
      return true;
    }
    const none = (await res.json().catch(() => null)) as {
      payment_required?: boolean;
      open?: LeftOpen | null;
      running?: RunningReport | null;
    } | null;
    if (none?.running) {
      setRun(none.running);
      setStep("reading");
      setState("generating");
      return true;
    }
    setToPay(none?.payment_required === true);
    setOpen(none?.open ?? null);
    return false;
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        // Only from "loading": back from Stripe the report is already being
        // asked for, and its button must not come back to start a second checkout.
        if (!(await load())) setState((cur) => (cur === "loading" ? "none" : cur));
      } catch {
        setState((cur) => (cur === "loading" ? "error" : cur));
      }
    })();
  }, [load]);

  // While it is being written: how far it is, every few seconds. The page may
  // have been closed and opened again in between; the run goes on without it.
  const going = run !== null;
  useEffect(() => {
    if (!going) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void readRun().then(async (now) => {
        if (!alive || !now) return;
        if (now.running) {
          setRun(now.running);
          // The bell shows it too, from now on.
          if (told.current !== now.running.id) refreshNav();
          told.current = now.running.id;
          return;
        }
        // Over. The answer to this page's own request says how it ended.
        if (asked.current) return;
        if (!now.done) setError(t("state.stopped"));
        if (!(await load().catch(() => false))) {
          setRun(null);
          setState("none");
        }
        refreshNav();
      });
    }, RUN_EVERY_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [going, load, refreshNav, t]);

  const pay = useCallback(
    async (ids: string[]) => {
      setState("generating");
      setStep("checkout");
      setError(null);
      try {
        const checkout = await fetch("/api/checkout", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ also: ids }),
        });
        const payload = (await checkout.json().catch(() => null)) as {
          checkout_url?: string;
          error?: string;
        } | null;
        if (checkout.ok && payload?.checkout_url) {
          window.location.href = payload.checkout_url;
          return;
        }
        setError(payload?.error ?? t("state.payFailed"));
      } catch {
        setError(t("state.payUnreachable"));
      }
      setState(report ? "ready" : "none");
    },
    [report, t],
  );

  const generate = useCallback(
    async (afterPayment = false) => {
      // The report they have stays readable while the next one is written.
      if (report === null || afterPayment) setState("generating");
      setStep(afterPayment ? "confirming" : "reading");
      setError(null);
      try {
        // Review 2026-11-01: back from Stripe, the webhook may still be on its
        // way. Wait for it rather than open another checkout, which could
        // charge twice (and, since I-52a, offer just-paid businesses again).
        // Only read while waiting: the mark goes from the address before the
        // report is asked for, so a refresh can't start a second one.
        if (afterPayment) {
          let confirmed = false;
          for (let tries = 0; !confirmed && tries <= CONFIRM_TRIES; tries += 1) {
            if (tries > 0) await new Promise((r) => setTimeout(r, CONFIRM_WAIT_MS));
            confirmed = paymentConfirmed(await fetch("/api/report").then(readStatus));
          }
          if (!confirmed) {
            setError(t("state.notConfirmed"));
            setState(report ? "ready" : "none");
            return;
          }
          window.history.replaceState(null, "", "/report");
          setStep("reading");
        }
        setRun(STARTING);
        asked.current = true;
        const res = await fetch("/api/report", { method: "POST" });
        asked.current = false;
        if (res.status === 202) {
          // One is being written already: this page follows that one.
          const { running } = (await res.json()) as { running: RunningReport | null };
          setRun(running ?? STARTING);
          return;
        }
        setRun(null);
        // Anything but "pay first" means there is no next page to enter a code on.
        if (res.status !== 402) setToPay(false);
        if (res.status === 402) {
          // P1-50: the report is paid. Start checkout and hand the browser
          // to Stripe; the webhook makes it real, and coming back here with
          // ?checkout=success retries generation against the paid record.
          // I-52a: an owner with other unpaid businesses is offered them first.
          setState("generating");
          setStep("checkout");
          const opts = await fetch("/api/checkout")
            .then((r) => (r.ok ? (r.json() as Promise<CheckoutOptions>) : null))
            .catch(() => null);
          // I-52e: a lower first price is said before Stripe opens, too.
          if (
            opts &&
            (opts.others.length > 0 || opts.first_price.amount_minor !== opts.price.amount_minor)
          ) {
            setOptions(opts);
            setAlso([]);
            setState("choosing");
            return;
          }
          await pay([]);
          return;
        }
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as { error?: string } | null;
          setError(payload?.error ?? t("state.generationFailed"));
          setState(report ? "ready" : "none");
          return;
        }
        setReport((await res.json()) as ReportView);
        setState("ready");
        refreshNav();
      } catch {
        asked.current = false;
        // The line dropped, not the run: it is followed to its end.
        const now = await readRun();
        if (now?.running) {
          setRun(now.running);
          return;
        }
        setRun(null);
        setError(t("state.unreachable"));
        setState(report ? "ready" : "none");
      }
    },
    [report, pay, refreshNav, t],
  );

  // Back from Stripe: kick generation once, waiting for the webhook if it
  // is still in flight (never a second checkout). The address keeps
  // ?checkout=success until then, so a refresh waits again. Mount-only.
  const kicked = useRef(false);
  useEffect(() => {
    if (kicked.current) return;
    kicked.current = true;
    if (backFromStripe()) void generate(true);
  }, [generate]);

  /* ── P1-41: the three non-report states ── */
  if (state !== "ready" || report === null) {
    const answer = open && answerName(open);
    return (
      <Shell map={null} currency={null} nav={nav}>
        <SheetCard title={state === "none" ? t("state.noReport") : t("panel.diagnosis")}>
          {state === "loading" && (
            <p className="rq-prose" role="status">
              {t("state.checking")}
            </p>
          )}
          {state === "error" && (
            <>
              <p className="rq-prose" role="alert">
                {t("state.error")}
              </p>
              <Retry />
            </>
          )}
          {state === "generating" &&
            (step === "reading" ? (
              <BeingWritten run={run ?? STARTING} again={false} />
            ) : (
              <p className="rq-status live" role="status" aria-live="polite">
                <span className="live-dot" aria-hidden="true" />{" "}
                {step === "checkout" ? t("state.openingCheckout") : t("state.confirming")}
              </p>
            ))}
          {state === "choosing" && options && (
            <CheckoutChoice
              options={options}
              also={also}
              onToggle={(id) =>
                setAlso((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
              }
              onPay={() => void pay(also)}
              onCancel={() => setState(report ? "ready" : "none")}
            />
          )}
          {(state === "none" || (state === "ready" && report === null)) && (
            <>
              {error !== null && (
                <p className="rq-prose" role="alert">
                  {error}
                </p>
              )}
              {toPay && !backFromStripe() && <p className="rq-prose">{t("checkout.code")}</p>}
              <div className="rp-actions">
                <button className="rp-act" onClick={() => void generate(backFromStripe())}>
                  {t("state.readNow")}
                </button>
                {!open?.settled && (
                  <Link className="rp-act" href="/intake?again=start">
                    {/* The name and number this has on the interview's closing card. */}
                    {answer && answer.count > 0
                      ? intake("done.answer", { count: answer.count, kind: answer.kind })
                      : t("state.answerMore")}
                  </Link>
                )}
              </div>
            </>
          )}
        </SheetCard>
      </Shell>
    );
  }

  return (
    <Shell map={report.fact_map} currency={report.unit_economics.currency} nav={nav}>
      {error !== null && (
        <p className="rq-alert" role="alert">
          {error}
        </p>
      )}
      {run !== null && (
        <div className="rq-again">
          <BeingWritten run={run} again />
        </div>
      )}
      <ReportBody
        report={report}
        readOnly={false}
        solving={solving}
        onChanged={async () => {
          await load();
        }}
        actions={
          <>
            {run === null &&
              mayUpdate &&
              report.changed_since &&
              report.changed_since.count > 0 && (
                <button type="button" className="act solid" onClick={() => void generate()}>
                  {t("head.update")}
                </button>
              )}
            <a className="act" href="#rq-share">
              {t("head.share")}
            </a>
            <button type="button" className="act" onClick={() => window.print()}>
              {t("sub.print")}
            </button>
          </>
        }
      >
        {/* Idea 51: a read-only link to this report. */}
        <ShareCard />
      </ReportBody>
    </Shell>
  );
}
