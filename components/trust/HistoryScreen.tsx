"use client";

// History — the ledger (the owner's History design, 2026-10-17), on the
// Session E record (P3-26/27), with SYB's own forecast track record above
// it (idea 54, ./TrackRecord). Every suggestion ever made, what the owner
// decided, what ran and what measurement then said about it, plus every
// fact that was superseded (rule 3), as one dated, append-only list. The
// figures in the head are counted from the same record; a verdict renders
// whatever it says — a backfired one gets the same typography as a helped
// one. The chosen tab downloads whole, as Excel or PDF (/api/trust/download).
//
// Said plainly on 2026-11-28 (the canvas design the owner approved, then
// made calmer at the owner's word): the title says how the changes that ran
// turned out, four quiet figures sit under it, and the record is a timeline,
// dates in the margin, one plain sentence per entry (who did what, and where
// it stands), no reference codes on screen (the file keeps them).
// Measured lines that read the same at the same moment, and figures updated
// together, show as one entry (ledger groupRows); suggestions never merge.
// The forecasts sit in a slim column beside it (./TrackRecord).
//
// 2026-12-27 (specs/screen-criteria-v1.md): the record opens on its latest
// entries, "Show more" brings the rest, how it is kept and counted folds
// under the card, and a failed read offers "Try again". The file
// still holds every entry of the chosen kind.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAppLocale, useTr } from "../sheet/useTr";
import { num } from "../sheet/num";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import { BusinessKicker } from "../nav/BusinessKicker";
import { DownloadButtons } from "../download/DownloadButtons";
import { Fold } from "../sheet/Fold";
import { PageHead, SheetCard } from "../sheet/PageHead";
import { splitSummary } from "../proposals/card-model";
import { keyWords } from "../report/figures";
import type { TrackView } from "../../lib/forecasts/view";
import type { FactChange } from "../../lib/trust/fact-change-view";
import type { ReportLine } from "../../lib/report/runs";
import type { SolutionLine } from "../../lib/solutions/lines";
import { RunBar } from "../report/RunBar";
import { useReportRun } from "../report/useReportRun";
import type { LedgerFilter, LedgerItem, LedgerOutcome, LedgerProposal, LedgerRow } from "./ledger";
import {
  byDay,
  factRow,
  filterRows,
  groupRows,
  proposalRows,
  rateArithmetic,
  reportRow,
  solutionRows,
} from "./ledger";
import { NeedsNow } from "./NeedsNow";
import { TrackRecord } from "./TrackRecord";
import { Figures } from "../graphs/Figures";
import "../../app/history.css";

interface Entry {
  proposal: LedgerProposal;
  outcome: LedgerOutcome | null;
}

interface Scorecard {
  made: number;
  blocked: number;
  pending: number;
  approved: number;
  rejected: number;
  expired: number;
  executed: number;
  approval_rate: { numerator: number; denominator: number; value: number | null };
  outcomes: Record<LedgerOutcome["verdict"], number>;
  arithmetic: string;
}

type State =
  | { phase: "loading" }
  | { phase: "signedout" }
  | { phase: "error" }
  | { phase: "ready"; scorecard: Scorecard; history: Entry[]; now: number };

/** How many entries the record opens on, and how many each "Show more" adds. */
const PAGE = 12;

const TABS: LedgerFilter[] = ["everything", "decisions", "ran", "measured", "facts"];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sat 17 Oct", "Wed 14 Oct" — fixed words in English; another language writes its own. */
function dayWords(at: number, locale: AppLocale): string {
  const d = new Date(at);
  if (locale !== "en") {
    return new Intl.DateTimeFormat(intlTag(locale), {
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(d);
  }
  return `${WEEKDAYS[d.getDay()] ?? ""} ${d.getDate()} ${MONTHS[d.getMonth()] ?? ""}`;
}

/** "28 Nov" for the day's margin, in the reader's writing. */
const dayMonth = (at: number, locale: AppLocale) =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : intlTag(locale), {
    day: "numeric",
    month: "short",
  }).format(new Date(at));

/** "Thursday" under it. */
const weekdayLong = (at: number, locale: AppLocale) =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : intlTag(locale), { weekday: "long" }).format(
    new Date(at),
  );

const clock = (at: number, locale: AppLocale) =>
  new Date(at).toLocaleTimeString(locale === "en" ? "en-GB" : intlTag(locale), {
    hour: "2-digit",
    minute: "2-digit",
  });

export function HistoryScreen({
  facts,
  track = null,
  reports = [],
  solutions = [],
}: {
  facts: FactChange[] | null;
  track?: TrackView | null;
  /** Every report of the business, the one being written on top (lib/report/runs). */
  reports?: ReportLine[];
  /** The findings being solved, with their moments (lib/solutions/lines). */
  solutions?: SolutionLine[];
}) {
  const t = useTranslations("history");
  const locale = useAppLocale();
  // L-4a: the ledger's own words in the reader's language (components/trust/ledger).
  const lwTr = useTr("ledgerWords").tr;
  const lw = useMemo(() => ({ tr: lwTr, locale }), [lwTr, locale]);
  const n = (x: number) => num(x, 0, locale);
  /** Said plainly (2026-11-28): the screen's own words, "history.plain". */
  const p = useTr("history.plain").tr;
  const [state, setState] = useState<State>({ phase: "loading" });
  const [filter, setFilter] = useState<LedgerFilter>("everything");
  const [shown, setShown] = useState(PAGE);
  // The one being written goes on while the page is open.
  const writing = reports.find((r) => r.percent !== null) ?? null;
  const run = useReportRun(
    writing && {
      id: writing.id,
      started_at: writing.at,
      step: "reading",
      percent: writing.percent ?? 0,
    },
  );

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/trust");
      if (res.status === 401) return setState({ phase: "signedout" });
      if (!res.ok) return setState({ phase: "error" });
      const j = (await res.json()) as { scorecard: Scorecard; history: Entry[] };
      setState({ phase: "ready", scorecard: j.scorecard, history: j.history, now: Date.now() });
    } catch {
      setState({ phase: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const all = useMemo<LedgerRow[]>(() => {
    if (state.phase !== "ready") return [];
    const rows = state.history.flatMap((e) => proposalRows(e.proposal, e.outcome, state.now, lw));
    for (const f of facts ?? [])
      rows.push(factRow({ ...f, label: f.label ?? keyWords(f.key, false) }, lw));
    for (const r of reports) {
      if (r.percent === null) rows.push(reportRow(r, lw));
      else if (run !== null)
        rows.push(reportRow({ ...r, percent: run === "done" ? null : run.percent }, lw));
    }
    for (const s of solutions) rows.push(...solutionRows(s, lw));
    return rows;
  }, [state, facts, reports, solutions, run, lw]);

  if (state.phase === "loading") {
    return (
      <main className="screen hi-screen">
        <PageHead kicker={<BusinessKicker />} title={t("title")} />
        <p className="hi-wait">{t("reading")}</p>
      </main>
    );
  }
  if (state.phase === "signedout" || state.phase === "error") {
    return (
      <main className="screen hi-screen">
        <PageHead kicker={<BusinessKicker />} title={t("title")} />
        <SheetCard title={state.phase === "signedout" ? t("signedOut.title") : t("failed.title")}>
          {state.phase === "error" && (
            <button
              type="button"
              className="act"
              onClick={() => {
                setState({ phase: "loading" });
                void load();
              }}
            >
              {t("failed.again")}
            </button>
          )}
          {state.phase === "signedout" && (
            <Link className="next" href="/start">
              {t("signedOut.start")}
            </Link>
          )}
        </SheetCard>
      </main>
    );
  }

  const { scorecard } = state;
  const decided = scorecard.approved + scorecard.rejected + scorecard.executed;
  const judged =
    scorecard.outcomes.helped + scorecard.outcomes.did_nothing + scorecard.outcomes.backfired;
  const of = (a: number, b: number) => p("of", { a: n(a), b: n(b) });
  // The heading already says how many ran and how many helped; the figures say the rest.
  const figures: { label: string; value: string }[] = [
    { label: p("figs.decided"), value: n(decided) },
    ...(judged > 0 && judged < scorecard.executed
      ? [{ label: p("figs.ran"), value: n(scorecard.executed) }]
      : []),
    ...(track && !track.too_soon && track.graded > 0
      ? [{ label: p("figs.forecasts"), value: of(track.inside, track.graded) }]
      : []),
  ];
  const title =
    all.length === 0
      ? t("title")
      : judged > 0
        ? scorecard.outcomes.helped === judged
          ? p("title.allHelped", { count: judged })
          : p("title.someHelped", { helped: n(scorecard.outcomes.helped), judged: n(judged) })
        : scorecard.executed > 0
          ? p("title.notYetMeasured", { count: scorecard.executed })
          : p("title.nothingRan");

  const tabs = facts === null ? TABS.filter((id) => id !== "facts") : TABS;
  const visible = filterRows(all, filter);
  // The latest entries first; a day is cut where the page ends and goes on after "Show more".
  const days = byDay(visible).map((g) => ({ day: g.day, at: g.at, items: groupRows(g.rows) }));
  const total = days.reduce((sum, d) => sum + d.items.length, 0);
  let room = shown;
  const groups = days.flatMap((d) => {
    const items = d.items.slice(0, room);
    room -= items.length;
    return items.length > 0 ? [{ ...d, items }] : [];
  });
  const today = (at: number) => new Date(state.now).toDateString() === new Date(at).toDateString();

  /** Who did what, in words: the kind, and for a run or a figure, who. */
  const whoOf = (item: LedgerItem): string => {
    const first = item.rows[0]!;
    if (item.kind === "superseded") {
      if (item.rows.length > 1) return p("kind.supersededMany", { count: item.rows.length });
      return first.actor === lw.tr("actor.you") ? p("kind.supersededYou") : p("kind.superseded");
    }
    if (item.kind === "report" && typeof first.percent === "number") return p("kind.reportWriting");
    if (item.kind === "ran")
      return first.actor === lw.tr("actor.you") ? p("kind.ranYou") : p("kind.ran");
    return p(`kind.${item.kind}`);
  };

  /** The line under the title: a reason or rule as written, or the result in words. */
  const subOf = (item: LedgerItem): string | null => {
    const first = item.rows[0]!;
    if (item.kind === "declined" && first.quote) return p("reason", { reason: first.quote });
    if (item.kind === "withheld" && first.quote) return p("rule", { rule: first.quote });
    if (item.kind === "expired" && first.detail) return first.detail;
    if (item.kind === "measured" && first.delta !== undefined && first.delta !== null) {
      return p("measured", {
        pct: n(Math.abs(Math.round(first.delta))),
        dir: first.delta > 0 ? "up" : first.delta < 0 ? "down" : "same",
      });
    }
    return null;
  };

  /** The word on the right: what waits on the owner, when it runs, what the measurement said. */
  const tagOf = (item: LedgerItem): { text: string; cls: string } | null => {
    const first = item.rows[0]!;
    if (item.kind === "measured" && first.verdict) {
      return { text: p(`verdict.${first.verdict}`), cls: first.tone ?? "low" };
    }
    if (first.waiting) return { text: p("waiting"), cls: "ink" };
    if (typeof first.percent === "number") return { text: first.note, cls: "ink" };
    if (first.runsAt) return { text: first.note, cls: "ink" };
    return null;
  };

  return (
    <main className="screen hi-screen">
      <PageHead kicker={<BusinessKicker screen="history" />} title={title}>
        {figures.length > 0 && all.length > 0 && (
          <dl className="hi-figs-row">
            {figures.map((f) => (
              <div key={f.label}>
                <dd>{f.value}</dd>
                <dt>{f.label}</dt>
              </div>
            ))}
          </dl>
        )}
      </PageHead>

      <NeedsNow />

      <div className={track ? "hi-cols" : "hi-one"}>
        <section className="cs hi-sheet" aria-labelledby="hi-record-title">
          <div className="hi-top">
            <h2 id="hi-record-title">{t("record")}</h2>
            {visible.length > 0 && <DownloadButtons href={`/api/trust/download?show=${filter}`} />}
          </div>
          <div className="hi-tabs-plain" role="group" aria-label={t("show")}>
            {tabs.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => {
                  setFilter(id);
                  setShown(PAGE);
                }}
              >
                {p(`tab.${id}`)}
              </button>
            ))}
          </div>

          <div aria-live="polite">
            {groups.length === 0 && <p className="hi-copy hi-empty">{t(`empty.${filter}`)}</p>}
            {groups.map((g) => (
              <section key={g.day} className="hi-dayrow" aria-label={dayWords(g.at, locale)}>
                <div className="hi-date">
                  <b>{dayMonth(g.at, locale)}</b>
                  <span>{today(g.at) ? p("today") : weekdayLong(g.at, locale)}</span>
                </div>
                <ol className="hi-line">
                  {g.items.map((item) => {
                    const first = item.rows[0]!;
                    const tag = tagOf(item);
                    const sub = subOf(item);
                    // A summary that runs on is cut where its writer paused; the rest opens under it.
                    const { title: what, rest } = splitSummary(first.title);
                    const more = item.rows.length - 1;
                    return (
                      <li key={item.key} className={`hi-entry hi-k-${item.kind}`}>
                        <i className="hi-dot" aria-hidden="true" />
                        <div className="hi-text">
                          <p className="hi-who">{whoOf(item)}</p>
                          {(item.kind !== "superseded" || more === 0) && (
                            <p className="hi-what">
                              {first.href ? <Link href={first.href}>{what}</Link> : what}
                              {more > 0 && <> {p("more", { count: more })}</>}
                            </p>
                          )}
                          {typeof first.percent === "number" && <RunBar percent={first.percent} />}
                          {sub && <p className="hi-sub">{sub}</p>}
                          {(item.kind === "measured" || more > 0 || rest !== null) && (
                            <details className="fold hi-more">
                              <summary>{p("details")}</summary>
                              <ul>
                                {item.rows.map((r) => (
                                  <li key={r.key}>
                                    {r.title}
                                    {r.detail && item.kind === "measured" && <> · {r.detail}</>}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                        <div className="hi-meta">
                          {(first.kind === "measured" || first.timed) && (
                            <span className="hi-clock">
                              {first.kind === "measured" ? t("now") : clock(first.at, locale)}
                            </span>
                          )}
                          {tag && <span className={`hi-tag ${tag.cls}`}>{tag.text}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
          {total > shown && (
            <button
              type="button"
              className="act hi-more-btn"
              onClick={() => setShown((x) => x + PAGE)}
            >
              {p("showMore")}
            </button>
          )}
          <Fold>
            {(scorecard.outcomes.too_early > 0 || scorecard.outcomes.unmeasured > 0) && (
              <p>
                {scorecard.outcomes.too_early > 0 &&
                  `${t("foot.tooEarly", { count: scorecard.outcomes.too_early })} `}
                {scorecard.outcomes.unmeasured > 0 &&
                  t("foot.unmeasured", { count: scorecard.outcomes.unmeasured })}
              </p>
            )}
            <p>
              {t("foot.rate", {
                arithmetic: locale === "en" ? scorecard.arithmetic : rateArithmetic(scorecard, lw),
              })}
            </p>
            <p>
              {t("foot.append")} {p("kept")}
            </p>
            <p>{t("foot.verdict")}</p>
          </Fold>
        </section>

        {track && (
          <div className="hi-side">
            <Figures keys={["track"]} />
            <TrackRecord track={track} />
          </div>
        )}
      </div>
    </main>
  );
}
