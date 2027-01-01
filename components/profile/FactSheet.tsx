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
//
// Held to specs/screen-criteria-v1.md (2026-12-27): the head is one strip of
// figures, the questions stand side by side and the record right under them;
// where the facts came from, counted, is in the record's "How this works".

import "../../app/factsheet.css";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { FoundAnswer, decideFoundAnswer } from "../intake/FoundAnswer";
import { LeftoverPanel, useLeftover } from "../intake/LeftoverPanel";
import { NearestLine } from "../intake/Nearest";
import { useBusinessNoun } from "../nav/useBusinessNoun";
import { Fold } from "../sheet/Fold";
import { ChartsPanel } from "../charts/ChartsPanel";
import { useRole } from "../auth/RoleContext";
import { DownloadButtons } from "../download/DownloadButtons";
import { BusinessKicker } from "../nav/BusinessKicker";
import { useNavRefresh } from "../nav/NavContext";
import { PageHead } from "../sheet/PageHead";
import { num } from "../sheet/num";
import { useAppLocale, useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import { decimalsOf } from "../../lib/intake/amount-input";
import { estimatedCell } from "../../lib/intake/basis";
import { rowCurrencyChoices } from "../../lib/intake/row-currency";
import type { FoundCheck } from "../../lib/intake/types";
import { nameHash, rowInHash, unnamedLine, type UnnamedRow } from "../../lib/intake/unnamed-row";
import { MARGIN_FIELD } from "../../lib/profile/margin";
import {
  columnOf,
  editedIds,
  exampleOf,
  fillTracks,
  fillWire,
  marginCurrency,
  marginInMoney,
  marginPreview,
  MAX_LEDGER_COLUMNS,
  errorsAfter,
  fieldId,
  groupFillRows,
  PERCENT,
  missingCount,
  namingFieldOf,
  rowTitle,
  type FillableField,
  type FillableRow,
  type FillColumn,
  type FillGroupKey,
} from "./fill-table";
import { readFillWords } from "./fill-read";
import { fmtDay } from "../report/figures";
import { ToConnect } from "./ToConnect";
import type {
  DisplaySection,
  FactGroupRef,
  FactSheet,
  FsPart,
  FsWords,
  GapRow,
  Mode,
  WithLexRow,
} from "./model";
import {
  basisCounts,
  businessName,
  changedIn,
  currentSection,
  displaySections,
  entityDetails,
  factFigures,
  factRuns,
  filterSections,
  focusSection,
  gapKey,
  isLongValue,
  mayTakeMoneyFigures,
  partFromSearch,
  valueView,
  whereView,
} from "./model";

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
 * The answer itself is the control, so nothing is added to the row. One that
 * fits its two lines is plain text: a press on it would change nothing.
 */
function LongValue({ text, marked }: { text: string; marked: boolean }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const shown = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = shown.current;
    // Open, nothing is cut: the button stays, to close it again.
    if (!el || open) return;
    const read = () => setCut(el.scrollHeight > el.clientHeight + 1);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open, cut]);
  const words = (
    <span className="fs-long-t" ref={shown}>
      {marked ? <span className="marked">{text}</span> : text}
    </span>
  );
  if (!cut && !open) return words;
  return (
    <button
      type="button"
      className={`fs-long${open ? " open" : ""}`}
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
    >
      {words}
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
  withLex,
  unnamed,
  onNameIt,
  onChanged,
}: {
  s: DisplaySection;
  history: NonNullable<FactSheet["history"]>;
  changed: ReadonlySet<string>;
  showSuperseded: boolean;
  /** The facts Lex looks for, or found nothing for, by field. */
  withLex: ReadonlyMap<string, WithLexRow>;
  /** The records with no name yet, as "Details still missing" calls them, by id. */
  unnamed: ReadonlyMap<string, UnnamedRow>;
  /** A press on "Name it": a search or filter hides the boxes it leads to. */
  onNameIt: (entity: string) => void;
  /** They said what an answer in their own words is closest to. */
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("factsheet");
  const lookUp = useTranslations("lookUp");
  const own = useTranslations("intake.own");
  const p = useTr("factsheet.plain").tr;
  const w = useFsWords();
  const gapText = (f: { status: string; source_kind: string }) => p(`value.${gapKey(f)}`);
  const heading = (group: FactGroupRef) => {
    const u = unnamed.get(group.id);
    if (!u) return group.heading;
    return (
      <>
        {unnamedLine(u)}{" "}
        <a
          className="fs-link fs-name-it"
          href={nameHash(group.id)}
          aria-label={`${t("noName.nameIt")}: ${unnamedLine(u)}`}
          onClick={() => onNameIt(group.id)}
        >
          {t("noName.nameIt")}
        </a>
      </>
    );
  };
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
                {heading(run.group)}
              </th>
            </tr>
          )}
          {run.facts.map((d) => {
            const v0 = valueView(d.fact, w);
            const lex = v0.gap ? withLex.get(d.key) : undefined;
            const gap = lex && lex.looks !== false ? lookUp(`state.${lex.state}`) : gapText(d.fact);
            const v = v0.gap ? { ...v0, text: gap } : v0;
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
                  {d.fact.said !== undefined && (
                    <span className="fs-sub">{own("nearestYours", { words: d.fact.said })}</span>
                  )}
                  {d.fact.nearest && (
                    <NearestLine
                      key={`${d.fact.nearest.text}:${d.fact.nearest.basis}`}
                      look="sheet"
                      nearest={d.fact.nearest}
                      onSaid={() => void onChanged()}
                    />
                  )}
                  {lex && (
                    <>
                      {" "}
                      <Link
                        className="fs-link"
                        href={`/intake?ask=${encodeURIComponent(lex.question_id)}`}
                        aria-label={`${p("open.answer")}: ${d.label}`}
                      >
                        {p("open.answer")}
                      </Link>
                    </>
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

/** Why a typed value wasn't saved: a line saying so, or a figure that reads two ways. */
type FillError =
  | { kind: "text"; text: string; /** A margin refused for its price. */ ofPrice?: boolean }
  | { kind: "which"; grouped: string; decimal: string; ofPrice?: never };

function without<T>(record: Record<string, T>, id: string): Record<string, T> {
  const next = { ...record };
  delete next[id];
  return next;
}

/** One re-read after a look-up started: it runs after the response and takes under a minute. */
const LOOKUP_REREAD_MS = 45_000;

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};
const hashNow = () => window.location.hash;
const noHash = () => "";

/**
 * A saved row's never-recorded details (POST /api/intake/fill), as one
 * table per list (the canvas design the owner approved on 2026-12-21): a
 * row per record, a column per missing field, units inside the boxes, and
 * one "Save changes" for everything typed. Each value still goes to the
 * server on its own, so filling a gap never re-enters the whole list.
 */
function MissingDetails({
  details,
  main,
  onChanged,
  onUnnamed,
}: {
  /** The records with no name yet, by id, each time the table is read. */
  onUnnamed: (rows: ReadonlyMap<string, UnnamedRow>) => void;
  /** Its "Save changes" is the screen's one filled button: no question is open. */
  main: boolean;
  /** What tells same-named records apart, by id: as the facts' headings say it. */
  details: ReadonlyMap<string, string>;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("factsheet.fill");
  const nameless = useTranslations("factsheet.noName");
  const noun = useTranslations("factsheet.spine");
  const say = useTranslations("intake");
  const locale = useAppLocale();
  const [rows, setRows] = useState<FillableRow[] | null>(null);
  const [atStart, setAtStart] = useState<number | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, FillError>>({});
  /** Which reading was meant, for a figure that reads two ways ("1.200"). */
  const [picks, setPicks] = useState<Record<string, string>>({});
  /** The currency picked for an amount, when it is billed in another (rule 1, S5). */
  const [currencies, setCurrencies] = useState<Record<string, string>>({});
  /** A box's text when it was read from hedged words ("about 40"): saved as an estimate. */
  const hedged = useRef<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  /** Null until one is picked: the first list, so forty boxes don't open at once. */
  const [tab, setTab] = useState<FillGroupKey | "all" | null>(null);

  const read = useCallback(async () => {
    try {
      const res = await fetch("/api/intake/fill");
      if (!res.ok) return setRows((r) => r ?? []);
      const next = ((await res.json()) as { rows: FillableRow[] }).rows;
      setRows(next);
      setAtStart((n) => n ?? missingCount(next));
      onUnnamed(new Map(next.flatMap((r) => (r.unnamed ? [[r.entity, r.unnamed] as const] : []))));
    } catch {
      // A failed re-read leaves the table, and anything typed in it, as it was.
      setRows((r) => r ?? []);
    }
  }, [onUnnamed]);

  // Read again when the language changes: the fields' names come from the server.
  useEffect(() => {
    void read();
  }, [read, locale]);

  // A look-up started by this visit fills its row in the background: read once more when it's done.
  const lookingUp = useMemo(() => (rows ?? []).filter((r) => r.looking_up), [rows]);
  const [reread, setReread] = useState(false);
  useEffect(() => {
    if (lookingUp.length === 0 || reread) return;
    const timer = setTimeout(() => {
      setReread(true);
      void Promise.all([read(), onChanged()]);
    }, LOOKUP_REREAD_MS);
    return () => clearTimeout(timer);
  }, [lookingUp, reread, read, onChanged]);

  const form = useRef<HTMLElement>(null);
  const groups = useMemo(() => groupFillRows(rows ?? []), [rows]);
  const edited = useMemo(() => editedIds(rows ?? [], values), [rows, values]);
  const typing = useMemo(() => ({ values, picks, currencies }), [values, picks, currencies]);

  // "#name-channels.<id>" (lib/intake/unnamed-row nameHref): its list opens, its naming box ready.
  const asked = rowInHash(useSyncExternalStore(onHash, hashNow, noHash));
  const askedRow = asked === null ? undefined : (rows ?? []).find((r) => r.entity === asked);
  const askedBox = askedRow && (namingFieldOf(askedRow) ?? askedRow.fields[0]);
  const askedId = askedRow && askedBox ? `fill-${fieldId(askedRow, askedBox)}` : null;
  const askedGroup = asked === null ? undefined : groups.find((g) => asked.startsWith(`${g.key}.`));
  /** The address already followed: a save's re-read must not take the reader back to it. */
  const followed = useRef<string | null>(null);
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    // Another row's link is a new visit, whatever list was open.
    return onHash(() => {
      followed.current = null;
      setTab(null);
      setVisit((n) => n + 1);
    });
  }, []);
  useEffect(() => {
    if (askedId === null || followed.current === asked) return;
    const box = document.getElementById(askedId);
    if (!box) return;
    followed.current = asked;
    box.scrollIntoView({ block: "center" });
    box.focus({ preventScroll: true });
  }, [asked, askedId, tab, visit]);

  const saveAll = useCallback(async () => {
    if (!rows || edited.length === 0) return;
    setBusy(true);
    const failed: Record<string, FillError> = {};
    const done: string[] = [];
    // One value at a time, as the interview writes them (rule 3 and the decision log, rule 7).
    for (const row of rows) {
      for (const field of row.fields) {
        const id = fieldId(row, field);
        const raw = (values[id] ?? "").trim();
        if (raw === "") continue;
        // A margin typed in money goes as an amount: the server works out the % from the price.
        const inMoney = field.key === MARGIN_FIELD && marginInMoney(id, typing);
        const wire = fillWire(inMoney ? "money" : field.input_type, raw, picks[id] ?? null, {
          picked: inMoney ? marginCurrency(row, field, typing) : (currencies[id] ?? null),
          reporting: field.currency,
        });
        if (wire.kind === "which") {
          failed[id] = wire;
          continue;
        }
        if (wire.kind === "unreadable") {
          // Words the box can't read are read and put back in it, saved on the next press.
          const got = await readFillWords(row, field, raw, currencies[id] ?? null, locale);
          if (got.kind === "filled") {
            setValues((v) => ({ ...v, [id]: got.filled.text }));
            if (got.filled.estimate) hedged.current[id] = got.filled.text;
            const named = got.filled.currency;
            if (named !== null) setCurrencies((c) => ({ ...c, [id]: named }));
          }
          failed[id] = {
            kind: "text",
            text:
              got.kind === "filled"
                ? say("typed.readBackSave", { said: raw, value: got.filled.value })
                : say(got.kind === "unknown" ? "typed.leaveEmpty" : got.say),
          };
          continue;
        }
        try {
          const res = await fetch("/api/intake/fill", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              entity: row.entity,
              field: field.key,
              value: estimatedCell(wire.value, hedged.current[id] === raw),
            }),
          });
          if (res.ok) done.push(id);
          else {
            const payload = (await res.json().catch(() => ({}))) as {
              code?: string;
              values?: Record<string, string | number>;
            };
            // The refusal in the reader's language, by its code; a general line otherwise.
            const key = `error.${payload.code ?? ""}` as "error.invalid";
            const margin = (payload.code ?? "").replace(/^margin_/, "margin.") as "margin.no_price";
            const ofPrice = margin.startsWith("margin.");
            const text = ofPrice
              ? t(margin)
              : say.has(key)
                ? say("error.field", {
                    field: columnOf(field).label,
                    problem: say(key, payload.values ?? {}),
                  })
                : t("failed");
            failed[id] = { kind: "text", text, ofPrice };
          }
        } catch {
          failed[id] = { kind: "text", text: t("failed") };
        }
      }
    }
    setValues((v) => {
      const next = { ...v };
      for (const id of done) delete next[id];
      return next;
    });
    setErrors(failed);
    if (done.length > 0) await Promise.all([read(), onChanged()]);
    setBusy(false);
  }, [rows, edited, values, picks, currencies, typing, read, onChanged, t, say, locale]);

  const type = useCallback((id: string, value: string) => {
    setValues((v) => ({ ...v, [id]: value }));
    setErrors((r) => errorsAfter(r, id));
    setPicks((r) => without(r, id));
  }, []);

  const pick = useCallback((id: string, decimal: string) => {
    setPicks((p) => ({ ...p, [id]: decimal }));
    setErrors((r) => errorsAfter(r, id));
  }, []);

  const pickUnit = useCallback((id: string, unit: string) => {
    setCurrencies((s) => ({ ...s, [id]: unit }));
    setErrors((r) => errorsAfter(r, id));
  }, []);

  const discard = useCallback(() => {
    setValues({});
    setErrors({});
    setPicks({});
    setCurrencies({});
  }, []);

  if (rows === null || rows.length === 0) return null;
  // Nothing typed yet: the press goes to the first box that can be filled.
  const save = () => {
    if (edited.length > 0) void saveAll();
    else form.current?.querySelector<HTMLElement>(".fs-fill-in:enabled")?.focus();
  };
  const left = missingCount(rows);
  const total = Math.max(atStart ?? left, left);
  const filled = total - left;
  // A list whose last gap was just filled has no tab any more: the next one opens.
  const first = askedGroup?.key ?? groups[0]?.key ?? "all";
  const open = tab === "all" || groups.some((g) => g.key === tab) ? (tab ?? first) : first;
  const shown = open === "all" ? groups : groups.filter((g) => g.key === open);

  return (
    <section className="fs-card fs-fill" aria-labelledby="fs-fill-h" ref={form}>
      <header className="fs-fill-head">
        <div className="fs-fill-title">
          <h2 id="fs-fill-h">{t("heading")}</h2>
        </div>
        {left > 0 && (
          <div className="fs-fill-tools">
            <div className="fs-fill-meter">
              <span>{t.rich("filled", { filled, total, b: (c) => <b>{c}</b> })}</span>
              <span
                className="fs-fill-track"
                role="progressbar"
                aria-label={t("filledLabel")}
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={filled}
              >
                <span
                  style={{ width: `${total === 0 ? 0 : Math.round((filled / total) * 100)}%` }}
                />
              </span>
            </div>
            {edited.length > 0 && (
              <button type="button" className="fs-fill-btn" onClick={discard} disabled={busy}>
                {t("discard")}
              </button>
            )}
            <button
              type="button"
              className={main ? "fs-fill-btn go" : "fs-fill-btn"}
              onClick={save}
              disabled={busy}
            >
              {busy ? t("saving") : t("saveCount", { count: edited.length })}
            </button>
          </div>
        )}
      </header>

      {(groups.length > 1 || lookingUp.length > 0) && (
        <div className="fs-fill-bar">
          {groups.length > 1 ? (
            <div className="fs-fill-tabs" role="group" aria-label={t("show")}>
              {(["all", ...groups.map((g) => g.key)] as const).map((k) => (
                <button key={k} type="button" aria-pressed={open === k} onClick={() => setTab(k)}>
                  {k === "all" ? t("all") : t(`group.${k}`)}{" "}
                  <span>{k === "all" ? left : (groups.find((g) => g.key === k)?.count ?? 0)}</span>
                </button>
              ))}
            </div>
          ) : (
            <span />
          )}
          {lookingUp.length > 0 && (
            <p className="fs-fill-research" role="status">
              <span className="fs-fill-spin" aria-hidden="true" />
              <span>
                <b>{t("researching", { count: lookingUp.length })}</b>
                {" · "}
                {lookingUp
                  .map((r) => r.name ?? (r.unnamed ? unnamedLine(r.unnamed) : ""))
                  .join(", ")}
                {" · "}
                {t("researchingNote")}
              </span>
            </p>
          )}
        </div>
      )}

      {shown.map((group) => {
        // Read only where the columns fit (app/factsheet.css); elsewhere each box carries its name.
        const cols = { "--fill-cols": fillTracks(group.columns) } as CSSProperties;
        // One line for the list, not one a row: which box gives a row its name.
        const naming = group.rows.map(namingFieldOf).find((f) => f !== null);
        return (
          <div className="fs-fill-group" key={group.key}>
            {naming && (
              <p className="fs-fill-note">{nameless("first", { field: columnOf(naming).label })}</p>
            )}
            <div
              className="fs-fill-table"
              role="table"
              aria-label={t(`group.${group.key}`)}
              data-cols={group.columns.length > MAX_LEDGER_COLUMNS ? "many" : group.columns.length}
              style={cols}
            >
              <div className="fs-fill-tr fs-fill-th" role="row">
                <span role="columnheader">
                  {noun(group.key)} <i>· {group.rows.length}</i>
                </span>
                {group.columns.map((c) => (
                  <span role="columnheader" className="fs-fill-col" key={c.key}>
                    {c.label}
                  </span>
                ))}
                <span role="columnheader" className="fs-fill-status">
                  <span className="sr-only">{t("status.head")}</span>
                </span>
              </div>
              {group.rows.map((row) => {
                const name = rowTitle(row, details.get(row.entity) ?? null, values);
                const failed = row.fields.filter((f) => errors[fieldId(row, f)] !== undefined);
                const typed = row.fields.some((f) => (values[fieldId(row, f)] ?? "").trim() !== "");
                // A cost with no category yet takes the one being chosen beside it.
                const category = row.category ?? (values[`${row.entity}.category`] || null);
                const marginField = row.fields.find((f) => f.key === MARGIN_FIELD);
                const margin =
                  marginField && errors[fieldId(row, marginField)] === undefined
                    ? marginPreview(row, marginField, typing)
                    : null;
                return (
                  <div className="fs-fill-rowset" key={row.entity}>
                    <div className="fs-fill-tr" role="row" data-edited={typed || undefined}>
                      <span role="cell" className="fs-fill-name">
                        <b>{name.lead}</b>
                        {name.rest && <span>{name.rest}</span>}
                        {row.unnamed?.remove && (
                          <Link className="fs-link" href={row.unnamed.remove}>
                            {nameless("remove")}
                          </Link>
                        )}
                      </span>
                      <span className="fs-fill-cells" role="presentation">
                        {group.columns.map((c) => {
                          const f = row.fields.find((x) => x.key === c.key);
                          if (!f) {
                            return (
                              <span
                                role="cell"
                                key={c.key}
                                className="fs-fill-rec"
                                data-label={c.label}
                              >
                                {t("recorded")}
                              </span>
                            );
                          }
                          const id = fieldId(row, f);
                          const isMargin = f.key === MARGIN_FIELD;
                          const inMoney = isMargin && marginInMoney(id, typing);
                          const currency = isMargin
                            ? marginCurrency(row, f, typing)
                            : (currencies[id] ?? f.currency);
                          const ex = exampleOf(group.key, f, {
                            category,
                            currency,
                            marginInMoney: inMoney,
                          });
                          const shown =
                            ex === null
                              ? null
                              : ex.kind === "figure"
                                ? num(ex.value, decimalsOf(String(ex.value)), locale)
                                : t.has(`example.${ex.key}` as "eg")
                                  ? t(`example.${ex.key}` as "eg")
                                  : null;
                          return (
                            <span role="cell" key={c.key} data-label={c.label}>
                              <FillControl
                                id={`fill-${id}`}
                                field={f}
                                column={c}
                                label={`${[name.lead, name.rest].filter(Boolean).join(" ")} · ${c.label}`}
                                value={values[id] ?? ""}
                                bad={errors[id] !== undefined}
                                disabled={busy}
                                choose={t("choose")}
                                yes={t("yes")}
                                no={t("no")}
                                onChange={(v) => type(id, v)}
                                example={shown === null ? undefined : t("eg", { example: shown })}
                                units={
                                  isMargin
                                    ? {
                                        label: t("margin.unit"),
                                        value: inMoney ? currency : PERCENT,
                                        choices: [PERCENT, currency],
                                      }
                                    : c.unit === "money" && c.currency !== ""
                                      ? {
                                          label: t("currency"),
                                          value: currency,
                                          choices: rowCurrencyChoices(c.currency),
                                        }
                                      : null
                                }
                                onUnit={(u) => pickUnit(id, u)}
                              />
                            </span>
                          );
                        })}
                      </span>
                      <span
                        role="cell"
                        className="fs-fill-status"
                        data-state={failed.length > 0 ? "failed" : typed ? "edited" : "missing"}
                      >
                        {failed.length > 0 ? t("status.failed") : typed && t("status.edited")}
                      </span>
                    </div>
                    {margin !== null && (
                      <p className="fs-fill-note" role="status">
                        {margin.ok
                          ? t("margin.reads", {
                              percent: num(
                                margin.percent,
                                decimalsOf(String(margin.percent)),
                                locale,
                              ),
                            })
                          : t(`margin.${margin.problem}`)}
                      </p>
                    )}
                    {failed.length > 0 && (
                      <div className="fs-fill-err" role="alert">
                        {failed.map((f) => {
                          const id = fieldId(row, f);
                          const error = errors[id];
                          if (!error) return null;
                          if (error.kind === "text") return <p key={id}>{error.text}</p>;
                          return (
                            <p key={id}>
                              {columnOf(f).label}: {say("amount.which")}{" "}
                              {[error.grouped, error.decimal].map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  className="fs-link"
                                  onClick={() => pick(id, d)}
                                >
                                  {num(Number(d), decimalsOf(d), locale)}
                                </button>
                              ))}
                            </p>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** One box in the table: the unit sits inside it, so the column lines up. */
function FillControl({
  id,
  field,
  column,
  label,
  value,
  bad,
  disabled,
  choose,
  yes,
  no,
  onChange,
  example,
  units,
  onUnit,
}: {
  id: string;
  field: FillableField;
  column: FillColumn;
  label: string;
  value: string;
  bad: boolean;
  disabled: boolean;
  choose: string;
  yes: string;
  no: string;
  onChange: (v: string) => void;
  /** What to write, as a short example: "e.g. Facebook ads". */
  example: string | undefined;
  /** The unit picked inside the box: an amount's currency, or "%" and money for a margin. */
  units: { label: string; value: string; choices: readonly string[] } | null;
  onUnit: (unit: string) => void;
}) {
  const state = bad ? "bad" : value.trim() !== "" ? "edited" : undefined;
  if (field.input_type === "single_select" || field.input_type === "boolean") {
    const options =
      field.input_type === "boolean"
        ? [
            { code: "true", label: yes },
            { code: "false", label: no },
          ]
        : field.options;
    return (
      <select
        id={id}
        className="fs-fill-in"
        aria-label={label}
        data-state={state}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{choose}</option>
        {options.map((o) => (
          <option key={o.code} value={o.code}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  const numeric = field.input_type === "number" || field.input_type === "money";
  return (
    <span className="fs-fill-box" data-unit={units ? "money" : (column.unit ?? undefined)}>
      {units && (
        <select
          className="fs-fill-unit pre fs-fill-cur"
          aria-label={`${label} · ${units.label}`}
          value={units.value}
          disabled={disabled}
          onChange={(e) => onUnit(e.target.value)}
        >
          {units.choices.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      )}
      <input
        id={id}
        className="fs-fill-in"
        aria-label={label}
        data-state={state}
        data-num={numeric || undefined}
        type={field.input_type === "date" ? "date" : "text"}
        inputMode={numeric ? "decimal" : undefined}
        placeholder={example}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {!units && column.unit === "percent" && <span className="fs-fill-unit post">%</span>}
    </span>
  );
}

/**
 * The head's figures: the facts held, how complete the picture is, and the
 * questions answered, open and "Not sure" (rule 5: two different answers).
 */
function Sums({ sheet, facts }: { sheet: FactSheet; facts: number }) {
  const p = useTr("factsheet.plain").tr;
  const { locale } = useFsWords();
  const n = (x: number) => num(x, 0, locale);
  const q = sheet.questions;
  const total = q ? q.answered + q.unknown + q.open : 0;
  const figures = [
    { key: "facts", label: p("sum.facts"), value: n(facts) },
    {
      key: "complete",
      label: p("sum.complete"),
      value: new Intl.NumberFormat(locale, { style: "percent" }).format(sheet.completeness.overall),
    },
    ...(q && total > 0
      ? [
          {
            key: "answered",
            label: p("sum.answered"),
            value: p("sum.of", { answered: n(q.answered), total: n(total) }),
          },
          ...(q.open > 0 ? [{ key: "open", label: p("open.heading"), value: n(q.open) }] : []),
          ...(q.unknown > 0
            ? [{ key: "notSure", label: p("notSure.heading"), value: n(q.unknown) }]
            : []),
        ]
      : []),
  ];
  return (
    <dl className="fs-card fs-sum">
      {figures.map((f) => (
        <div key={f.key}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What Lex found for the questions handed over, each waiting for a yes or a no. */
function FoundList({
  checks,
  onChanged,
}: {
  checks: readonly FoundCheck[];
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("lookUp");
  const router = useRouter();
  return (
    <section className="fs-card fs-open" aria-labelledby="fs-found-h">
      <h2 id="fs-found-h">{t("heading")}</h2>
      <ul className="fs-gaps found">
        {checks.map((c) => (
          <li key={c.id}>
            <FoundAnswer
              check={c}
              look="sheet"
              onDecide={async (choice) => {
                const out = await decideFoundAnswer(c.id, choice);
                if ("problem" in out) {
                  if (out.problem === "moved") await onChanged();
                  return out.problem;
                }
                // A no opens the question itself.
                if (choice === "no") {
                  router.push(`/intake?ask=${encodeURIComponent(c.question_id)}`);
                } else await onChanged();
                return null;
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Rows shown before "Show all": the record below starts in the first screenful. */
const FIRST_ROWS = 3;

/**
 * Questions to answer now, each opening its own: the ones still open, and
 * the ones answered "Not sure" (TASKS-TEDI 85), which are two lists because
 * they are two answers (rule 5).
 */
function QuestionList({
  list,
  gaps,
  reasons,
}: {
  list: "open" | "notSure";
  gaps: GapRow[];
  /** Why one still matters for this business (lib/intake/leftover), by question. */
  reasons: ReadonlyMap<string, string>;
}) {
  const t = useTranslations("factsheet");
  const p = useTr("factsheet.plain").tr;
  const { locale } = useFsWords();
  const [all, setAll] = useState(false);
  const shown = all ? gaps : gaps.slice(0, FIRST_ROWS);
  const head = list === "open" ? "fs-open-h" : "fs-notsure-h";
  // What is particular to this question; what every open one does is said by none.
  const about = (g: GapRow): string =>
    [
      reasons.get(g.question_id),
      g.blocking ? t("blocking") : null,
      g.asked_at ? t("firstAsked", { date: fmtDay(g.asked_at, undefined, locale) }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <section className="fs-card fs-open" aria-labelledby={head}>
      <h2 id={head}>{p(`${list}.heading`)}</h2>
      <ul className="fs-gaps">
        {shown.map((g) => (
          <li key={g.question_id}>
            <div>
              <p className="fs-gap-q">{g.prompt}</p>
              {about(g) !== "" && <p className="fs-sub">{about(g)}</p>}
            </div>
            <Link className="fs-btn" href={`/intake?ask=${encodeURIComponent(g.question_id)}`}>
              {p("open.answer")}
            </Link>
          </li>
        ))}
      </ul>
      {gaps.length > FIRST_ROWS && (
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
  // Through the router: on the way in from another page (a tile, or Lex going to
  // a fact) this is drawn before the address bar holds the new address.
  const address = useSearchParams();
  const [part, setPart] = useState<FsPart>(() => partFromSearch(address.toString()));
  const w = useFsWords();
  const takesFigures = mayTakeMoneyFigures(useRole().access);
  const n = (x: number) => num(x, 0, w.locale);
  const [sheet, setSheet] = useState<FactSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>("all");
  const [showSuperseded, setShowSuperseded] = useState(true);
  const [active, setActive] = useState<string>("");
  const [unnamed, setUnnamed] = useState<ReadonlyMap<string, UnnamedRow>>(() => new Map());
  /** The boxes are not drawn while a search or filter is on. */
  const nameIt = useCallback((entity: string) => {
    setQuery("");
    setMode("all");
    // The same link pressed twice leaves the address as it was: said again, so it still leads there.
    if (window.location.hash === nameHash(entity))
      window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, []);
  const pane = useRef<HTMLDivElement>(null);
  const businessNoun = useBusinessNoun();
  // "your salon" is English's own table (lib/core/business-noun); another language says "your business".
  const noun = w.locale === "en" ? businessNoun : t("yourBusiness");
  const name = sheet ? businessName(sheet) : null;

  const load = useCallback(async (): Promise<void> => {
    setError(null);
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
  // An answer given here closes a question: the menu's number is read again too.
  const refreshNav = useNavRefresh();
  const answered = useCallback(async (): Promise<void> => {
    await load();
    refreshNav();
  }, [load, refreshNav]);
  const leftover = useLeftover(answered);

  useEffect(() => {
    void load();
  }, [load]);

  const sections = useMemo(() => (sheet ? displaySections(sheet, w) : []), [sheet, w]);
  const details = useMemo(() => entityDetails(sheet?.entities ?? []), [sheet]);
  const changed = useMemo(() => new Set(sheet?.changed ?? []), [sheet]);
  const history = useMemo(() => sheet?.history ?? {}, [sheet]);
  const visible = useMemo(
    () => filterSections(sections, { mode, query, changed }, w),
    [sections, mode, query, changed, w],
  );
  const allFacts = useMemo(() => sections.flatMap((s) => s.facts.map((d) => d.fact)), [sections]);
  const counts = useMemo(() => basisCounts(allFacts), [allFacts]);
  const notSure = useMemo(() => sheet?.not_sure ?? [], [sheet]);
  const checks = sheet?.checks ?? [];
  const withLex = useMemo(
    () => new Map((sheet?.with_lex ?? []).map((q) => [q.field_key, q] as const)),
    [sheet],
  );
  // One the panel above has an answer for, or says no longer applies, is asked there, once.
  const notSureHere = notSure.filter((g) => !leftover.offered.has(g.question_id));
  const figures = useMemo(
    () => factFigures(allFacts, [...notSure.map((g) => g.field_key), ...withLex.keys()]),
    [allFacts, notSure, withLex],
  );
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
  const [asked] = useState(() => address.toString());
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
      // The pane is positioned, so a section's own top is counted from it.
      root.scrollTo({ top: el.offsetTop - 8, behavior: "smooth" });
    } else {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (error !== null || sheet === null) {
    return (
      <main className="screen fs">
        <PageHead kicker={<BusinessKicker screen="factsheet" />} title={t("titleEmpty")} />
        <section className="fs-card fs-msg">
          {error === "no-session" ? (
            <p>
              {t.rich("noSession", {
                a: (chunks) => <Link href="/start">{chunks}</Link>,
              })}
            </p>
          ) : error !== null ? (
            <>
              <p role="alert">{t("failed")}</p>
              <button type="button" className="fs-btn" onClick={() => void load()}>
                {t("retry")}
              </button>
            </>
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
  const firstOpen = gaps[0];

  return (
    <main className="screen fs">
      <PageHead
        kicker={<BusinessKicker screen="factsheet" />}
        title={p("title", { name: name ?? noun })}
        aside={
          (firstOpen || sheet.completeness.core_complete) && (
            <span className="fs-acts on-desk">
              {/* TASKS-TEDI 70: the basic facts are in, so there is something to test a plan with. */}
              {sheet.completeness.core_complete && (
                <Link className="act" href="/simulate">
                  {t("testPlan")}
                </Link>
              )}
              {firstOpen && (
                <Link
                  className="act solid"
                  href={`/intake?ask=${encodeURIComponent(firstOpen.question_id)}`}
                >
                  {p("answerAll")}
                </Link>
              )}
            </span>
          )
        }
      />
      <Sums sheet={sheet} facts={allFacts.length} />

      {part === "charts" && (
        <section className="fs-charts" aria-label={p("all.chart")}>
          <p className="fs-back">
            <InPlaceLink className="fs-link" href="/profile" onOpen={() => setPart("record")}>
              {p("all.back")}
            </InPlaceLink>
          </p>
          <ChartsPanel />
        </section>
      )}

      {/* Kept in the page while the charts are open: a search, a filter and the
          place the reader had scrolled to are still there on the way back. */}
      <div className="fs-part" hidden={part !== "record"}>
        {!filtering && checks.length > 0 && <FoundList checks={checks} onChanged={answered} />}
        {!filtering && (gaps.length > 0 || notSureHere.length > 0) && (
          <div className="fs-pair">
            {gaps.length > 0 && <QuestionList list="open" gaps={gaps} reasons={leftover.reasons} />}
            {notSureHere.length > 0 && (
              <QuestionList list="notSure" gaps={notSureHere} reasons={leftover.reasons} />
            )}
          </div>
        )}

        <section className="fs-card" aria-labelledby="fs-all-h">
          <div className="fs-head">
            <h2 id="fs-all-h">{p("all.heading")}</h2>
            {/* Idea 49: the money facts for whoever keeps the books. Signed-in owners only. */}
            <div className="fs-links">
              <InPlaceLink
                className="fs-link"
                href="/profile?tab=charts"
                onOpen={() => setPart("charts")}
              >
                {p("all.chart")}
              </InPlaceLink>
              {takesFigures && (
                <>
                  <DownloadButtons
                    href="/api/profile/export?part=current"
                    label={p("all.download")}
                  />
                  <DownloadButtons
                    href="/api/profile/export?part=history"
                    label={p("all.earlier")}
                  />
                </>
              )}
            </div>
          </div>
          <div className="fs-top">
            <div className="fs-search">
              <label className="sr-only" htmlFor="fs-q">
                {p("search")}
              </label>
              <input
                id="fs-q"
                type="search"
                className="fs-input"
                placeholder={p("search")}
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
                      withLex={withLex}
                      unnamed={unnamed}
                      onNameIt={nameIt}
                      onChanged={answered}
                    />
                    {s.section === "competitors" && <CompetitorFinder onChanged={answered} />}
                  </section>
                );
              })}
              {!filtering && !hasCompetitors && (
                <section className="fs-sec" aria-labelledby="fs-comp-h">
                  <header className="fs-sec-head">
                    <h2 id="fs-comp-h">{t("section.competitors")}</h2>
                    <span className="fs-meta">{t("noneRecorded")}</span>
                  </header>
                  <CompetitorFinder onChanged={answered} />
                </section>
              )}
            </div>
          </div>

          <footer className="fs-foot">
            <Fold>
              {figures.length > 0 && (
                <ul className="fs-from">
                  {figures.map((f) => (
                    <li key={f.key}>
                      <b>{n(f.count)}</b> {p(`fig.${f.key}`, { count: f.count })}
                    </li>
                  ))}
                </ul>
              )}
              <p>
                {p("foot", {
                  id: sheet.snapshot_id.slice(0, 8),
                  date: fmtDay(sheet.taken_at, undefined, w.locale),
                })}
              </p>
              <p>{t("fill.foot")}</p>
            </Fold>
          </footer>
        </section>

        {!filtering && <LeftoverPanel leftover={leftover} place="sheet" />}
        {!filtering && <ToConnect />}
        {!filtering && (
          <MissingDetails
            details={details}
            main={gaps.length === 0}
            onChanged={answered}
            onUnnamed={setUnnamed}
          />
        )}
      </div>
    </main>
  );
}
