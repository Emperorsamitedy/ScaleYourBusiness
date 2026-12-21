"use client";

// The fact sheet — P1-59/60, set as the owner's fact-sheet design
// (2026-10-17) inside the rail shell: a page head stating the count and
// the basis mix, then one sheet with a search band and filters, the
// sections on the left, and the facts on the right — value, source,
// basis, since — with every superseded value struck through beneath the
// fact it used to be (rule 3: superseded, never erased).
//
// The owner's third round, L6: the record is what this screen is for, so it
// opens first; the charts (which Home also shows) are the screen's second
// part, one press away or straight from an address that names them
// (`?tab=charts`). A long written answer shows two lines until pressed.
//
// Everything rendered is the API's deterministic read of the snapshot
// plus the superseded field_records; components/profile/model.ts holds
// the rules (filing, basis words, filters) and their tests.
//
// L-3a: the screen's words are the "factsheet" catalogue in the reader's
// language, every figure and date the reader's own writing; the facts'
// labels and coded values arrive named by the server (app/api/profile).
//
// Said plainly (2026-11-29, the canvas design the owner approved): the head
// names the business and says how complete the picture is, with quiet
// figures for where the facts came from; the open questions are their own
// card at the top; each fact says where it came from in one line, its rule
// or measurement one press away, and an earlier value reads "Was ... until ..."
// beneath it. The charts and both spreadsheets are links in the record's
// head. Nothing in the record is removed.

import "../../app/factsheet.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useBusinessNoun } from "../nav/useBusinessNoun";
import { ChartsPanel } from "../charts/ChartsPanel";
import { PageHead } from "../sheet/PageHead";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { readTypedAmount } from "../../lib/intake/amount-input";
import { fillWire, rowCurrencyChoices } from "../../lib/intake/row-currency";
import { AmountChoice } from "../intake/controls/AmountChoice";
import { gapBuysWords } from "../../lib/profile/gap-words";
import { fmtDay } from "../report/figures";
import type { DisplaySection, FactSheet, FsPart, FsWords, GapRow, Mode } from "./model";
import {
  basisCounts,
  businessName,
  changedIn,
  currentSection,
  displaySections,
  factFigures,
  factRuns,
  filterSections,
  focusSection,
  gapKey,
  isLongValue,
  partFromSearch,
  valueView,
  whereView,
} from "./model";
import { WhyFold } from "../report/WhyFold";

interface Candidate {
  name: string;
  url: string;
  evidence: string;
}

const anchor = (section: string) => `fs-${section}`;

/** The sheet's words: the catalogue, the shared sheet words and the locale. */
function useFsWords(): FsWords {
  const fs = useTr("factsheet");
  const sheet = useTr("sheet");
  return { tr: fs.tr, st: sheet.tr, locale: fs.locale };
}

/** Competitors: the one section with an action — the agent goes and looks. */
function CompetitorFinder({ onChanged }: { onChanged: () => Promise<void> }) {
  const t = useTranslations("factsheet.finder");
  const [busy, setBusy] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const discover = useCallback(async () => {
    setBusy("discover");
    setNote(null);
    try {
      const res = await fetch("/api/research/discover", { method: "POST" });
      const payload = (await res.json()) as { candidates?: Candidate[]; error?: string };
      if (!res.ok || !payload.candidates) {
        setNote(payload.error ?? t("nothingUsable"));
        return;
      }
      setCandidates(payload.candidates);
    } catch {
      setNote(t("unreachable"));
    } finally {
      setBusy(null);
    }
  }, [t]);

  const confirm = useCallback(
    async (candidate: Candidate) => {
      setBusy(candidate.url);
      setNote(null);
      try {
        const res = await fetch("/api/research/competitor", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: candidate.name }),
        });
        const payload = (await res.json()) as { error?: string };
        if (!res.ok) {
          setNote(payload.error ?? t("failed"));
          return;
        }
        setCandidates((prev) => prev?.filter((c) => c.url !== candidate.url) ?? null);
        await onChanged();
      } catch {
        setNote(t("unreachable"));
      } finally {
        setBusy(null);
      }
    },
    [onChanged, t],
  );

  return (
    <div className="fs-finder">
      <button className="fs-btn" onClick={() => void discover()} disabled={busy !== null}>
        {busy === "discover" ? t("searching") : t("find")}
      </button>
      {busy !== null && (
        <p className="fs-status live" role="status" aria-live="polite">
          <span className="live-dot" aria-hidden="true" />{" "}
          {busy === "discover" ? t("searchingFrom") : t("readingPages")}
        </p>
      )}
      {note !== null && (
        <p className="fs-note" role="alert">
          {note}
        </p>
      )}
      {candidates !== null && candidates.length > 0 && (
        <ul className="fs-cands">
          {candidates.map((c) => (
            <li key={c.url}>
              <div>
                <strong>{c.name}</strong>{" "}
                <a href={c.url} target="_blank" rel="noreferrer noopener" className="fs-sub">
                  {c.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)}
                </a>
                <p>{c.evidence}</p>
              </div>
              <button className="fs-btn" onClick={() => void confirm(c)} disabled={busy !== null}>
                {busy === c.url ? t("readingPagesNow") : t("thatsOne")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A written answer of a sentence or more: two lines, and the rest on a press.
 * The answer itself is the control, so nothing is added to the row.
 */
function LongValue({ text, marked }: { text: string; marked: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className={`fs-long${open ? " open" : ""}`}
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
    >
      <span className="fs-long-t">{marked ? <span className="marked">{text}</span> : text}</span>
    </button>
  );
}

/** Where a fact came from, in one line; the rule or the measurement on a press. */
function Where({
  fact,
  earlier,
}: {
  fact: DisplaySection["facts"][number]["fact"];
  earlier: { value: string; date: string; gap: boolean }[];
}) {
  const w = useFsWords();
  const p = useTr("factsheet.plain").tr;
  const v = whereView(fact, w);
  return (
    <>
      {v.line}
      {v.how !== null && (
        <details className="fs-how">
          <summary>{p("where.how")}</summary>
          <p>{v.how}</p>
        </details>
      )}
      {earlier.map((e, i) => (
        <span className="fs-was" key={i}>
          {e.gap
            ? p("wasGap", { value: e.value, date: e.date })
            : p("was", { value: e.value, date: e.date })}
        </span>
      ))}
    </>
  );
}

function SectionTable({
  s,
  history,
  changed,
  showSuperseded,
}: {
  s: DisplaySection;
  history: NonNullable<FactSheet["history"]>;
  changed: ReadonlySet<string>;
  showSuperseded: boolean;
}) {
  const t = useTranslations("factsheet");
  const p = useTr("factsheet.plain").tr;
  const w = useFsWords();
  const gapText = (f: { status: string; source_kind: string }) => p(`value.${gapKey(f)}`);
  return (
    <table className="fs-table">
      <caption className="sr-only">{p("caption", { section: s.label })}</caption>
      <thead>
        <tr>
          <th scope="col">{t("col.fact")}</th>
          <th scope="col" className="num">
            {t("col.value")}
          </th>
          <th scope="col">{p("where.col")}</th>
          <th scope="col" className="num">
            {t("col.since")}
          </th>
        </tr>
      </thead>
      {/* A new topic starts visibly (the owner, 2026-12-20): each product,
          supplier, channel … is its own body under a heading naming it. */}
      {factRuns(s.facts).map((run) => (
        <tbody key={run.group?.id ?? "own"} className={run.group ? "fs-grp" : undefined}>
          {run.group && (
            <tr className="fs-grp-h">
              <th scope="rowgroup" colSpan={4}>
                {run.group.heading}
              </th>
            </tr>
          )}
          {run.facts.map((d) => {
            const v0 = valueView(d.fact, w);
            const v = v0.gap ? { ...v0, text: gapText(d.fact) } : v0;
            const where = whereView(d.fact, w);
            const earlier = (showSuperseded ? (history[d.key] ?? []) : []).map((h) => {
              const hv = valueView(h, w);
              return {
                value: hv.gap ? gapText(h) : hv.text,
                date: fmtDay(h.superseded_at, undefined, w.locale),
                gap: hv.gap,
              };
            });
            return (
              <tr key={d.key} id={`fact-${d.key}`} className={v.gap ? "fs-gap" : undefined}>
                <th scope="row">
                  {d.label}
                  {d.fact.note !== null && d.fact.value !== null && !where.noteInHow && (
                    <span className="fs-sub">{t("noted", { note: d.fact.note })}</span>
                  )}
                </th>
                <td
                  className={`num${v.figure ? "" : " fs-words"}${isLongValue(v) ? " fs-wide" : ""}`}
                  data-label={t("col.value")}
                >
                  {isLongValue(v) ? (
                    <LongValue text={v.text} marked={changed.has(d.key)} />
                  ) : changed.has(d.key) ? (
                    <span className="marked">{v.text}</span>
                  ) : (
                    v.text
                  )}
                </td>
                <td className="fs-src" data-label={p("where.col")}>
                  <Where fact={d.fact} earlier={earlier} />
                </td>
                <td className="num fs-since" data-label={t("col.since")}>
                  {fmtDay(d.fact.observed_at, undefined, w.locale)}
                </td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}

interface FillableField {
  key: string;
  prompt: string;
  input_type: string;
  options: { code: string; label: string }[];
  currency: string;
}
interface FillableRow {
  entity: string;
  question_id: string;
  name: string | null;
  fields: FillableField[];
  /** A competitor ScaleX is still looking up (D109): its site facts are never asked. */
  looking_up: boolean;
}

/** One re-read after a look-up started: it runs after the response and takes under a minute. */
const LOOKUP_REREAD_MS = 45_000;

/**
 * A saved row's never-recorded details (POST /api/intake/fill): one field at
 * a time, so filling a gap never re-enters the whole list.
 */
function MissingDetails({ onChanged }: { onChanged: () => Promise<void> }) {
  const t = useTranslations("factsheet.fill");
  const { locale } = useFsWords();
  const [rows, setRows] = useState<FillableRow[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  /** Which reading was meant, for a figure that could be read two ways. */
  const [readings, setReadings] = useState<Record<string, string>>({});
  const [currencies, setCurrencies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);

  const read = useCallback(async () => {
    try {
      const res = await fetch("/api/intake/fill");
      if (!res.ok) return setRows([]);
      setRows(((await res.json()) as { rows: FillableRow[] }).rows);
    } catch {
      setRows([]);
    }
  }, []);

  useEffect(() => {
    void read();
  }, [read]);

  // A look-up started by this visit fills its row in the background: read once more when it's done.
  const lookingUp = rows?.some((r) => r.looking_up) ?? false;
  const [reread, setReread] = useState(false);
  useEffect(() => {
    if (!lookingUp || reread) return;
    const timer = setTimeout(() => {
      setReread(true);
      void Promise.all([read(), onChanged()]);
    }, LOOKUP_REREAD_MS);
    return () => clearTimeout(timer);
  }, [lookingUp, reread, read, onChanged]);

  const save = useCallback(
    async (row: FillableRow, field: FillableField) => {
      const id = `${row.entity}.${field.key}`;
      const raw = (values[id] ?? "").trim();
      if (raw === "") return setNote({ id, text: t("empty") });
      const value = fillWire(
        field.input_type,
        raw,
        { reading: readings[id] ?? null, currency: currencies[id] ?? null },
        field.currency,
      );
      if (value === null) return; // the question under the box says what is missing
      setBusy(id);
      setNote(null);
      try {
        const res = await fetch("/api/intake/fill", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            entity: row.entity,
            field: field.key,
            value,
          }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          setNote({ id, text: payload.error ?? t("failed") });
          return;
        }
        setValues((v) => ({ ...v, [id]: "" }));
        await Promise.all([read(), onChanged()]);
      } catch {
        setNote({ id, text: t("failed") });
      } finally {
        setBusy(null);
      }
    },
    [values, readings, currencies, read, onChanged, t],
  );

  if (rows === null || rows.length === 0) return null;
  return (
    <section className="fs-card fs-open" aria-labelledby="fs-fill-h">
      <h2 id="fs-fill-h">{t("heading")}</h2>
      <p className="fs-lead">{t("lede")}</p>
      <ul className="fs-gaps">
        {rows
          .filter((row) => row.looking_up)
          .map((row) => (
            <li key={`${row.entity}.lookup`}>
              <p className="fs-sub" role="status">
                <span className="live-dot" aria-hidden="true" />{" "}
                {t("lookingUp", { name: row.name ?? t("unnamed") })}
              </p>
            </li>
          ))}
        {rows.flatMap((row) =>
          row.fields.map((field) => {
            const id = `${row.entity}.${field.key}`;
            const inputId = `fill-${id}`;
            const value = values[id] ?? "";
            const figure = field.input_type === "number" || field.input_type === "money";
            const set = (v: string) => setValues((s) => ({ ...s, [id]: v }));
            return (
              <li key={id}>
                <div>
                  <label className="fs-gap-q" htmlFor={inputId}>
                    {row.name ?? t("unnamed")} · {field.prompt}
                  </label>
                  {field.input_type === "single_select" || field.input_type === "boolean" ? (
                    <select id={inputId} value={value} onChange={(e) => set(e.target.value)}>
                      <option value="">{t("choose")}</option>
                      {(field.input_type === "boolean"
                        ? [
                            { code: "true", label: t("yes") },
                            { code: "false", label: t("no") },
                          ]
                        : field.options
                      ).map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : field.input_type === "long_text" ? (
                    <textarea
                      id={inputId}
                      rows={3}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                    />
                  ) : (
                    <input
                      id={inputId}
                      type="text"
                      inputMode={figure ? "decimal" : undefined}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                    />
                  )}
                  {field.input_type === "money" && (
                    <select
                      aria-label={`${field.prompt}: ${t("currency")}`}
                      value={currencies[id] ?? field.currency}
                      onChange={(e) => setCurrencies((s) => ({ ...s, [id]: e.target.value }))}
                    >
                      {rowCurrencyChoices(field.currency).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  )}
                  {figure && (
                    <AmountChoice
                      reading={readTypedAmount(value)}
                      picked={readings[id] ?? null}
                      onPick={(d) => setReadings((s) => ({ ...s, [id]: d }))}
                      locale={locale}
                    />
                  )}
                  {note?.id === id && (
                    <p className="fs-note" role="alert">
                      {note.text}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className="fs-btn"
                  onClick={() => void save(row, field)}
                  disabled={busy !== null}
                >
                  {busy === id ? t("saving") : t("save")}
                </button>
              </li>
            );
          }),
        )}
      </ul>
    </section>
  );
}

function OpenQuestions({ gaps }: { gaps: GapRow[] }) {
  const t = useTranslations("factsheet");
  const p = useTr("factsheet.plain").tr;
  const { locale } = useFsWords();
  const rw = useTr("reportWords").tr;
  const [all, setAll] = useState(false);
  const shown = all ? gaps : gaps.slice(0, 6);
  return (
    <section className="fs-card fs-open" aria-labelledby="fs-open-h">
      <h2 id="fs-open-h">{p("open.heading")}</h2>
      <p className="fs-lead">{p("open.lede")}</p>
      <ul className="fs-gaps">
        {shown.map((g) => (
          <li key={g.question_id}>
            <div>
              <p className="fs-gap-q">{g.prompt}</p>
              <p className="fs-sub">
                {gapBuysWords(g.buys, g.priority, rw, locale)}
                {g.blocking && <> · {t("blocking")}</>}
              </p>
            </div>
            <Link className="fs-btn" href={`/intake?ask=${encodeURIComponent(g.question_id)}`}>
              {p("open.answer")}
            </Link>
          </li>
        ))}
      </ul>
      {gaps.length > 6 && (
        <button className="fs-btn fs-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? t("showFewer") : t("showAll", { count: num(gaps.length, 0, locale) })}
        </button>
      )}
    </section>
  );
}

export function FactSheetScreen() {
  const t = useTranslations("factsheet");
  const p = useTr("factsheet.plain").tr;
  // Read from the address before anything is drawn: Home's chart tiles land here.
  const [part, setPart] = useState<FsPart>(() =>
    typeof window === "undefined" ? "record" : partFromSearch(window.location.search),
  );
  const w = useFsWords();
  const n = (x: number) => num(x, 0, w.locale);
  const [sheet, setSheet] = useState<FactSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>("all");
  const [showSuperseded, setShowSuperseded] = useState(true);
  const [active, setActive] = useState<string>("");
  const pane = useRef<HTMLDivElement>(null);
  const businessNoun = useBusinessNoun();
  // "your salon" is English's own table (lib/core/business-noun); another language says "your business".
  const noun = w.locale === "en" ? businessNoun : t("yourBusiness");
  const name = sheet ? businessName(sheet) : null;

  const load = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch("/api/profile");
      if (res.status === 401) {
        setError("no-session");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setSheet((await res.json()) as FactSheet);
    } catch {
      setError("failed");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sections = useMemo(() => (sheet ? displaySections(sheet, w) : []), [sheet, w]);
  const changed = useMemo(() => new Set(sheet?.changed ?? []), [sheet]);
  const history = useMemo(() => sheet?.history ?? {}, [sheet]);
  const visible = useMemo(
    () => filterSections(sections, { mode, query, changed }, w),
    [sections, mode, query, changed, w],
  );
  const allFacts = useMemo(() => sections.flatMap((s) => s.facts.map((d) => d.fact)), [sections]);
  const counts = useMemo(() => basisCounts(allFacts), [allFacts]);
  const figures = useMemo(() => factFigures(allFacts), [allFacts]);
  const supersededCount = useMemo(
    () => Object.values(history).reduce((x, l) => x + l.length, 0),
    [history],
  );
  const hasCompetitors = sections.some((s) => s.section === "competitors");
  const filtering = mode !== "all" || query.trim() !== "";
  const gaps = sheet?.gaps ?? [];
  // A narrow screen shows one section at a time (app/factsheet.css), so one
  // is always current: the reader's pick, else the section holding the fact
  // a deep link asks for (components/sheet/DeepLinkMark waits for it to be
  // visible), else the first.
  const [asked] = useState(() => (typeof window === "undefined" ? "" : window.location.search));
  const listed = useMemo(() => visible.map((s) => anchor(s.section)), [visible]);
  const holder = useMemo(() => {
    const s = focusSection(asked, sections);
    return s === null ? null : anchor(s);
  }, [asked, sections]);
  const current = currentSection(listed, active, holder);

  // The contents follow the pane's scroll: the section nearest its top is current.
  useEffect(() => {
    const root = pane.current;
    if (!root) return;
    const marked = Array.from(root.querySelectorAll("[data-sec]"));
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (seen[0]) setActive(seen[0].target.id);
      },
      { root: root.scrollHeight > root.clientHeight ? root : null, rootMargin: "0px 0px -70% 0px" },
    );
    marked.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [visible]);

  const jump = (id: string) => {
    const el = document.getElementById(id);
    const root = pane.current;
    if (!el || !root) return;
    setActive(id);
    // A section a narrow screen is not showing takes the place of the one it
    // is: nothing to scroll to, and the row of names stays where it was.
    if (el.getClientRects().length === 0) return;
    if (root.scrollHeight > root.clientHeight) {
      root.scrollTo({ top: el.offsetTop - root.offsetTop - 8, behavior: "smooth" });
    } else {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (error !== null || sheet === null) {
    return (
      <main className="screen fs">
        <PageHead kicker={t("kicker")} title={t("titleEmpty")} />
        <section className="fs-card fs-msg">
          {error === "no-session" ? (
            <p>
              {t.rich("noSession", {
                a: (chunks) => <Link href="/start">{chunks}</Link>,
              })}
            </p>
          ) : error !== null ? (
            <p role="alert">{t("failed")}</p>
          ) : (
            <p role="status">{t("reading")}</p>
          )}
        </section>
      </main>
    );
  }

  const filters: { m: Mode; label: string }[] = [
    { m: "all", label: t("filter.all") },
    { m: "changed", label: t("filter.changed", { count: n(changed.size) }) },
    // An assumption is rare: its tab is there only when one is recorded.
    ...(counts.assumed > 0 || mode === "assumed"
      ? [{ m: "assumed" as Mode, label: t("filter.assumed", { count: n(counts.assumed) }) }]
      : []),
  ];
  const pct = n(Math.round(sheet.completeness.overall * 100));
  const lede =
    gaps.length > 0
      ? p("lede", { count: allFacts.length, pct, open: gaps.length })
      : p("ledeDone", { count: allFacts.length, pct });

  return (
    <main className="screen fs">
      <PageHead kicker={t("kicker")} title={p("title", { name: name ?? noun })}>
        <p className="fs-lede">{lede}</p>
        {figures.length > 0 && (
          <dl className="fs-figs">
            {figures.map((f) => (
              <div key={f.key}>
                <dt>{p(`fig.${f.key}`)}</dt>
                <dd>{n(f.count)}</dd>
              </div>
            ))}
          </dl>
        )}
      </PageHead>

      {part === "charts" && (
        <section className="fs-charts" aria-label={p("all.chart")}>
          <p className="fs-back">
            <button type="button" className="fs-link" onClick={() => setPart("record")}>
              {p("all.back")}
            </button>
          </p>
          <ChartsPanel />
        </section>
      )}

      {/* Kept in the page while the charts are open: a search, a filter and the
          place the reader had scrolled to are still there on the way back. */}
      <div className="fs-part" hidden={part !== "record"}>
        {!filtering && gaps.length > 0 && <OpenQuestions gaps={gaps} />}
        {!filtering && <MissingDetails onChanged={load} />}

        <section className="fs-card" aria-labelledby="fs-all-h">
          <div className="fs-head">
            <h2 id="fs-all-h">{p("all.heading")}</h2>
            {/* Idea 49: the money facts for whoever keeps the books. Signed-in owners only. */}
            <p className="fs-links">
              <button type="button" className="fs-link" onClick={() => setPart("charts")}>
                {p("all.chart")}
              </button>
              <a href="/api/profile/export?part=current" download>
                {p("all.download")}
              </a>
              <a href="/api/profile/export?part=history" download>
                {p("all.earlier")}
              </a>
            </p>
          </div>
          <div className="fs-top">
            <div className="fs-search">
              <label className="fs-label" htmlFor="fs-q">
                {p("search")}
              </label>
              <input
                id="fs-q"
                type="search"
                className="fs-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="fs-filters" role="group" aria-label={t("filterLabel")}>
              {filters.map((f) => (
                <button
                  key={f.m}
                  type="button"
                  className={`fs-filter${mode === f.m ? " on" : ""}`}
                  aria-pressed={mode === f.m}
                  onClick={() => setMode(f.m)}
                >
                  {f.label}
                </button>
              ))}
              {supersededCount > 0 && (
                <label className="fs-check">
                  <input
                    type="checkbox"
                    checked={showSuperseded}
                    onChange={(e) => setShowSuperseded(e.target.checked)}
                  />
                  {p("showEarlier")}
                </label>
              )}
            </div>
          </div>

          <div className="fs-body">
            <nav className="fs-nav" aria-label={t("sectionsLabel")}>
              <ul>
                {visible.map((s) => (
                  <li key={s.section}>
                    <button
                      type="button"
                      className={`fs-nav-i${current === anchor(s.section) ? " on" : ""}`}
                      aria-current={current === anchor(s.section) ? "location" : undefined}
                      onClick={() => jump(anchor(s.section))}
                    >
                      <span>{s.label}</span>
                      <span className="fs-nav-n">{n(s.facts.length)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            <div className={filtering ? "fs-pane fs-all" : "fs-pane"} ref={pane}>
              {visible.length === 0 && (
                <p className="fs-empty" role="status">
                  {query.trim() !== ""
                    ? t("empty.query", { query: query.trim() })
                    : mode === "assumed"
                      ? t("empty.assumed")
                      : mode === "changed"
                        ? t("empty.changed")
                        : t("empty.none")}
                </p>
              )}
              {visible.map((s) => {
                const c = changedIn(s, changed);
                return (
                  <section
                    key={s.section}
                    id={anchor(s.section)}
                    data-sec
                    className={current === anchor(s.section) ? "fs-sec on" : "fs-sec"}
                    aria-labelledby={`${anchor(s.section)}-h`}
                  >
                    <header className="fs-sec-head">
                      <h2 id={`${anchor(s.section)}-h`}>{s.label}</h2>
                      {c > 0 && (
                        <span className="fs-meta">{t("sectionChanged", { count: c })}</span>
                      )}
                    </header>
                    <SectionTable
                      s={s}
                      history={history}
                      changed={changed}
                      showSuperseded={showSuperseded}
                    />
                    {s.section === "competitors" && <CompetitorFinder onChanged={load} />}
                  </section>
                );
              })}
              {!filtering && !hasCompetitors && (
                <section className="fs-sec" aria-labelledby="fs-comp-h">
                  <header className="fs-sec-head">
                    <h2 id="fs-comp-h">{t("section.competitors")}</h2>
                    <span className="fs-meta">{t("noneRecorded")}</span>
                  </header>
                  <CompetitorFinder onChanged={load} />
                </section>
              )}
            </div>
          </div>

          <footer className="fs-foot">
            <WhyFold summary={p("fold")}>
              {p("foot", {
                id: sheet.snapshot_id.slice(0, 8),
                date: fmtDay(sheet.taken_at, undefined, w.locale),
              })}
            </WhyFold>
          </footer>
        </section>
      </div>
    </main>
  );
}
