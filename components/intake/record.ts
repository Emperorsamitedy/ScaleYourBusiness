// The intake's wording — pure, so it is testable without a DOM.
//
// Everything here re-words what the server already decided: area status
// comes from lib/intake/areas.ts, facts and their sources from the
// record (lib/intake/record-view.ts), the basis class from
// components/report/basis.ts. Money and figures print through
// components/sheet/num.ts. Nothing here reads a question's content to
// decide anything (rule 4).
//
// L-2: every word comes from the "intake" catalogue (messages/*.json)
// through a translator, English by default (./words EN_TR), and every
// figure through the locale's own formatting.

import type {
  AreaBar,
  IntakeArea,
  IntakeQuestion,
  IntakeRecord,
  IntakeState,
  LeftOpen,
  RecordFact,
} from "@/lib/intake/types";
import { toDecimalString } from "@/lib/core/money";
import type { NearestShown } from "@/lib/intake/nearest-view";
import { basisOf, gapWord } from "../report/basis";
import { keyWords } from "../report/figures";
import { moneyText, num } from "../sheet/num";
import { nameKey } from "@/lib/site-products/types";
import { fileIdsOf } from "@/lib/uploads/kinds";
import type { AppLocale } from "@/lib/i18n/locales";
import { partialDate } from "@/lib/i18n/format";
import { STEP_HREF } from "@/lib/journey/stage";
import type { Tr } from "./words";
import { EN_TR, tapeNameKey } from "./words";

/* ── areas ── */

/** Owner-facing names for the fourteen profile sections — the one map. */
export const AREA_NAME: Readonly<Record<string, string>> = {
  identity: "Business basics",
  presence: "Premises & website",
  offers: "What you sell",
  revenue: "Sales & revenue",
  costs: "Running costs",
  customers: "Customers",
  channels: "Sales channels",
  marketing: "Marketing",
  operations: "Operations & delivery",
  tooling: "Tools & software",
  legal: "Legal & tax",
  competitors: "Competitors",
  goals: "Your targets",
  assets: "Files & documents",
};

export const areaName = (section: string, tr: Tr = EN_TR): string =>
  AREA_NAME[section] !== undefined ? tr(`area.${section}`) : section.replace(/_/g, " ");

export interface AreaWord {
  word: string;
  /** Tint for the word; the word carries the meaning. "live" is cobalt: the area being asked. */
  tone: "ok" | "drift" | "live" | null;
}

/** "01": a tile's channel number, from its 0-based place in the row. */
export const channelNo = (index: number): string => String(index + 1);

/** Bars that hold a response — the owner's, a measurement, a derivation, an explicit unknown. */
const RESPONDED_BARS = new Set<AreaBar>(["owner", "measured", "derived", "unknown"]);

/** True when the area has responses and every one of them was read from a connection. */
export function measuredOnly(area: Pick<IntakeArea, "bars">): boolean {
  const responded = area.bars.filter((b) => RESPONDED_BARS.has(b));
  return responded.length > 0 && responded.every((b) => b === "measured");
}

/**
 * The tile's mono status word, re-worded from what the server computed.
 * The area being asked is MEASURING; a blocked area names the channel it
 * needs; a finished area is DONE; an unfinished one whose every response
 * came from a connection is READ ONLY.
 */
export function areaStatusWord(
  area: IntakeArea,
  opts: { active?: boolean; channelOf?: (section: string) => string | null; tr?: Tr } = {},
): AreaWord {
  const tr = opts.tr ?? EN_TR;
  if (opts.active) return { word: tr("status.measuring"), tone: "live" };
  switch (area.status) {
    case "completed":
      return { word: tr("status.done"), tone: "ok" };
    case "blocked": {
      const ch = area.needs ? (opts.channelOf?.(area.needs) ?? null) : null;
      if (ch) return { word: tr("status.needsChannel", { channel: ch }), tone: "drift" };
      return {
        word: area.needs
          ? tr("status.needsArea", { area: areaName(area.needs, tr) })
          : tr("status.notOpen"),
        tone: "drift",
      };
    }
    case "not_started":
      return { word: tr("status.notStarted"), tone: null };
    case "in_progress":
      return measuredOnly(area)
        ? { word: tr("status.readOnly"), tone: null }
        : { word: tr("status.inProgress"), tone: null };
  }
}

/**
 * Columns for the channel bank: one row for up to ten areas, past that
 * two balanced rows — so a tile never gets too narrow for its name.
 */
export const tileColumns = (n: number): number => (n <= 10 ? Math.max(1, n) : Math.ceil(n / 2));

/** Whole percent of the area's applicable questions holding a response (an unknown counts). */
export function areaPercent(area: Pick<IntakeArea, "answered" | "open" | "skipped">): number {
  const total = area.answered + area.open + area.skipped;
  return total === 0 ? 0 : Math.round((area.answered / total) * 100);
}

/** Questions still to ask in an area: its open ones (the current one among them) and its skips. */
export const leftInArea = (area: Pick<IntakeArea, "open" | "skipped">): number =>
  area.open + area.skipped;

/**
 * Seconds one question takes, on average, for the "about M min" line. A
 * planning constant, not a measurement — which is why the screen says
 * "about".
 */
export const SECONDS_PER_QUESTION = 45;

/** Whole minutes for n questions left, rounded up; at least 1 while any are left. */
export const minutesFor = (n: number): number =>
  n <= 0 ? 0 : Math.max(1, Math.ceil((n * SECONDS_PER_QUESTION) / 60));

/**
 * The legend's connector name: the providers measurements came from, most
 * facts first — one or two named, more counted. "a connection" when the
 * record holds no measurement.
 */
export function connectorLegend(sources: IntakeRecord["sources"], tr: Tr = EN_TR): string {
  const names: string[] = [];
  for (const s of sources) {
    if (s.kind !== "connector") continue;
    const name = s.provider ?? tr("provenance.aConnection");
    if (!names.includes(name)) names.push(name);
  }
  if (names.length === 0) return tr("provenance.aConnection");
  if (names.length <= 2) return names.join(" & ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

/* ── the closing card ── */

/** Where the closing card can send someone: back through the questions, or on. */
export type ClosingAct = "questions" | "diagnosis" | "home" | "factsheet";

export const CLOSING_HREF: Readonly<Record<Exclude<ClosingAct, "questions">, string>> = {
  diagnosis: STEP_HREF.diagnosis,
  home: "/home",
  factsheet: "/profile",
};

/** "Answer the 12 questions …" (intake.done.answer): how many, and which. */
export interface AnswerName {
  /** How many questions the button goes through, each once. */
  count: number;
  /**
   * Which ones those are, as the button names them (intake.done.answer).
   * "open" is the menu's word: never asked, or skipped.
   */
  kind: "skipped" | "unsure" | "skippedUnsure" | "open" | "openUnsure";
}

/**
 * Pure: the button's name, the same wherever it stands. A field left out of a
 * list is asked as a question of its own, so it counts as one.
 */
export function answerName(left: LeftOpen): AnswerName {
  const { not_asked: notAsked, details } = left;
  const skipped = left.skipped + details.skipped;
  const unknown = left.unknown + details.unknown;
  return {
    count: skipped + unknown + notAsked,
    kind:
      notAsked > 0
        ? unknown > 0
          ? "openUnsure"
          : "open"
        : skipped === 0
          ? "unsure"
          : unknown === 0
            ? "skipped"
            : "skippedUnsure",
  };
}

export interface Closing extends AnswerName {
  /** The interview step is done and fewer than QUESTIONS_LEFT are open. */
  enough: boolean;
  /** The open questions the first diagnosis still waits for; null when it doesn't. */
  toDiagnosis: number | null;
  /** With few enough open: the core ones it still waits for; null when it doesn't. */
  coreOpen: number | null;
  /** The ways onward, the first one first (TASKS-TEDI 54). */
  acts: ClosingAct[];
}

/**
 * Pure: what the closing card says and where it leads. Questions without an
 * answer come first, then Home; with none left, the next step of getting
 * started when that is the diagnosis. Whether it is, and whether the interview
 * is done, comes from the journey (lib/journey/stage), so this and Getting
 * started cannot disagree. A file passed over keeps its place in the button
 * but not the first one: someone with nothing to add would never get past it.
 * Once every one left is a "Not sure" they came back to, the button goes.
 */
export function closingOf(readout: NonNullable<IntakeState["readout"]>): Closing {
  const { keep_answering: keep, next } = readout;
  const name = answerName(readout);
  const onward: ClosingAct[] = next === "diagnosis" ? ["diagnosis"] : [];
  // Gone through again and still not sure: that is their answer, so it isn't asked for once more.
  const questions: ClosingAct[] = name.count > 0 && !readout.settled ? ["questions"] : [];
  return {
    ...name,
    enough: keep === null && readout.interview_done,
    toDiagnosis: next === "language" || next === "interview" ? keep : null,
    coreOpen: keep === null && !readout.interview_done ? readout.core_open : null,
    acts:
      questions.length > 0 && name.count > readout.files
        ? [...questions, "home", ...onward, "factsheet"]
        : [...onward, "home", ...questions, "factsheet"],
  };
}

/** A tile can be chosen when its area has something to ask: open questions, or skips. */
export const areaAskable = (area: IntakeArea): boolean => area.open > 0 || area.skipped > 0;

/**
 * The folded bank's one line: the channel being asked (null when none
 * is), and how many areas are done out of all of them.
 */
export function bankSummary(
  areas: readonly IntakeArea[],
  active: string | null,
  tr: Tr = EN_TR,
): { current: { ch: string; name: string; pct: number } | null; done: number; total: number } {
  const i = active ? areas.findIndex((a) => a.section === active) : -1;
  const at = areas[i];
  return {
    current: at ? { ch: channelNo(i), name: areaName(at.section, tr), pct: areaPercent(at) } : null,
    done: areas.filter((a) => a.status === "completed").length,
    total: areas.length,
  };
}

/** The bank's own question: for a field of a saved row, the table it belongs to. */
export const bankId = (q: Pick<IntakeQuestion, "id" | "row_field">): string =>
  q.row_field?.question_id ?? q.id;

/* ── facts ── */

const isMoney = (v: unknown): v is { amount_minor: number; currency: string } =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as { amount_minor?: unknown }).amount_minor === "number" &&
  typeof (v as { currency?: unknown }).currency === "string";

const cap = (s: string): string => (s === "" ? s : s.charAt(0).toUpperCase() + s.slice(1));

/**
 * "Monthly revenue", "Mug · price", and for an unnamed entity "Channels · platform".
 * In another language the server names the fact from the bank's overlay
 * (lib/bank/fact-words, RecordFact.label); English keeps the key's words.
 */
export function factLabel(fact: RecordFact): string {
  if (fact.label) return fact.label;
  if (fact.entity) return `${fact.entity} · ${keyWords(fact.field, false)}`;
  const isEntityFact = fact.field !== fact.key;
  const short = keyWords(fact.key, !isEntityFact);
  // A lone word ("type", "status") says nothing without its section.
  return cap(/^\w+$/.test(short) ? keyWords(fact.key, false) : short);
}

/** A share of a hundred as the language writes it: "60%", "60 %". */
const percentOf = (v: number, locale: AppLocale): string =>
  new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(v / 100);

/** Longest value text the record column prints before it truncates. */
export const VALUE_MAX = 44;

/**
 * The value cell. Money prints through moneyText, numbers through num;
 * a gap prints what it is (rule 5); anything else is the fact sheet's
 * own text. A structured value with no plain reading says so instead of
 * dumping JSON.
 */
export function factValue(
  fact: RecordFact,
  tr: Tr = EN_TR,
  locale: AppLocale = "en",
): { text: string; full: string; figure: boolean } {
  if (fact.status === "unknown") {
    const w = tr("fact.notKnown");
    return { text: w, full: w, figure: false };
  }
  if (fact.status === "skipped") {
    const w = tr("fact.skipped");
    return { text: w, full: w, figure: false };
  }
  const v = fact.value;
  if (isMoney(v)) {
    const t = moneyText(v.amount_minor, v.currency, locale);
    return { text: t, full: t, figure: true };
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    const decimals = Number.isInteger(v) ? 0 : Math.min(2, String(v).split(".")[1]?.length ?? 0);
    const t = fact.percent ? percentOf(v, locale) : num(v, decimals, locale);
    return { text: t, full: t, figure: true };
  }
  if (typeof v === "boolean") {
    const w = tr(v ? "fact.yes" : "fact.no");
    return { text: w, full: w, figure: false };
  }
  // An entity list's marker reads as a count ("3 on file"), in the person's words.
  const ids =
    typeof v === "object" && v !== null ? (v as { entity_ids?: unknown }).entity_ids : null;
  if (Array.isArray(ids)) {
    const w = ids.length === 0 ? tr("fact.none") : tr("fact.entityCount", { count: ids.length });
    return { text: w, full: w, figure: false };
  }
  const fileIds = fileIdsOf(v);
  if (fileIds !== null) {
    const w = tr("files.count", { count: fileIds.length });
    return { text: w, full: w, figure: false };
  }
  // A date in the person's own writing, as precise as it is ("1 Mar 2019", "Mar 2019").
  if (typeof v === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(v)) {
    const w = partialDate(v, locale, true);
    return { text: w, full: w, figure: true };
  }
  // A code's option label, from the bank's overlay (RecordFact.value_words).
  const raw = fact.value_words ?? fact.text ?? "";
  const full = /^[[{]/.test(raw) ? tr("fact.onFile") : raw;
  const text = full.length > VALUE_MAX ? `${full.slice(0, VALUE_MAX - 1).trimEnd()}…` : full;
  return { text, full, figure: false };
}

/** Where a fact came from, in the owner's words. */
export function sourceWord(
  fact: Pick<RecordFact, "source_kind" | "provider">,
  tr: Tr = EN_TR,
): string {
  switch (fact.source_kind) {
    case "connector":
      return fact.provider ?? tr("source.connected");
    case "owner_input":
    case "conversation":
      return tr("source.you");
    case "inferred":
      return tr("source.workedOut");
    case "web_research":
      return tr("source.pages");
    case "document":
      return tr("source.document");
    case "system_default":
      return tr("source.default");
    default:
      return fact.source_kind.replace(/_/g, " ");
  }
}

/** Where a fact without an answer to change is kept: the account it is read from, or its line on the fact sheet. */
export function factHome(fact: Pick<RecordFact, "key" | "source_kind">): {
  href: string;
  word: "connections" | "sheet";
} {
  return fact.source_kind === "connector"
    ? { href: "/connections", word: "connections" }
    : { href: `/profile?focus=${encodeURIComponent(`fact-${fact.key}`)}`, word: "sheet" };
}

/** Gap statuses the catalogue words; anything else prints as gapWord does. */
const GAP_KEYS = new Set(["unknown", "skipped", "unasked", "not_applicable"]);

/**
 * The basis column: a named class from what produced the fact, or what the
 * gap is. Null where the value beside it already reads "not known" or
 * "skipped" (factValue): the same word twice on a row says nothing more.
 */
export function basisWord(fact: RecordFact, tr: Tr = EN_TR): string | null {
  if (fact.status === "unknown" || fact.status === "skipped") return null;
  const basis = basisOf(fact);
  if (basis) return tr(`basis.${basis}`);
  return GAP_KEYS.has(fact.status) ? tr(`basis.${fact.status}`) : gapWord(fact.status, tr);
}

/**
 * The provenance lines under the count: "31 read from Shopify · 16 from
 * you", then the gaps on record, each kind named apart (rule 5).
 */
export function provenanceLines(record: IntakeRecord, tr: Tr = EN_TR): string[] {
  // Merged by message and its words, so two sources that read alike count once.
  const merged = new Map<string, { key: string; values: Record<string, string>; n: number }>();
  for (const s of record.sources) {
    let key: string;
    let values: Record<string, string> = {};
    switch (s.kind) {
      case "connector":
        key = "provenance.readFrom";
        values = { provider: s.provider ?? tr("provenance.aConnectedAccount") };
        break;
      case "owner_input":
      case "conversation":
        key = "provenance.fromYou";
        break;
      case "inferred":
        key = "provenance.workedOut";
        break;
      case "web_research":
        key = "provenance.readPages";
        break;
      case "document":
        key = "provenance.documents";
        break;
      case "system_default":
        key = "provenance.defaults";
        break;
      default:
        key = "provenance.other";
        values = { kind: s.kind.replace(/_/g, " ") };
    }
    const id = `${key}\u0000${JSON.stringify(values)}`;
    const at = merged.get(id);
    if (at) at.n += s.count;
    else merged.set(id, { key, values, n: s.count });
  }
  const lines: string[] = [];
  const first = [...merged.values()].map((m) => tr(m.key, { ...m.values, count: m.n })).join(" · ");
  if (first) lines.push(first);
  const gaps: string[] = [];
  if (record.not_known > 0) gaps.push(tr("provenance.notKnown", { count: record.not_known }));
  if (record.skipped > 0) gaps.push(tr("provenance.skipped", { count: record.skipped }));
  if (gaps.length > 0) lines.push(gaps.join(" · "));
  return lines;
}

/** "1 fact on file" / "47 facts on file". */
export const factCountText = (n: number, tr: Tr = EN_TR): string =>
  tr("provenance.factsOnFile", { count: n });

/** A measurement already on record, as the inset's sentence. */
export function alreadyReadText(
  fact: RecordFact,
  tr: Tr = EN_TR,
  locale: AppLocale = "en",
): { label: string; value: string } {
  return { label: factLabel(fact), value: factValue(fact, tr, locale).text };
}

/* ── money input ── */

/** The currency's mark and which side it sits, read from moneyText: "€" before, "HUF" after. */
export function currencyMark(
  currency: string,
  locale: AppLocale = "en",
): { mark: string; before: boolean } {
  const sample = moneyText(0, currency, locale);
  const mark = sample.replace(/[\d.,\s\u00a0\u202f−-]/g, "");
  return { mark, before: !/^\d/.test(sample) };
}

/* ── keys ── */

/** Whether a question's tiles have number keys: all of them, or none when there are more than nine. */
export const keysShown = (tiles: number): boolean => tiles <= 9;

/**
 * Number keys 1–9 pick a row, but never while the owner is typing: the
 * digit belongs to the field then. Pure over the event target's shape.
 */
export function numberKeyIndex(
  key: string,
  target: { tagName?: string; isContentEditable?: boolean } | null,
  modifiers: { ctrl: boolean; meta: boolean; alt: boolean },
): number | null {
  if (modifiers.ctrl || modifiers.meta || modifiers.alt) return null;
  if (!/^[1-9]$/.test(key)) return null;
  const tag = (target?.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
    return null;
  }
  return Number(key) - 1;
}

/* ── going back ── */

/** Source kinds that mean the owner gave the fact — the only ones going back can reopen. */
const OWNER_SOURCES = new Set(["owner_input", "conversation"]);

/**
 * The question "← Q …" returns to: the newest answer (or explicit unknown)
 * the owner gave through a question other than the current one. Going
 * back runs through the reopen path, which needs a response to reopen —
 * so a skip, a measurement or a derivation is never offered. Null when
 * there is none, and right after a list that can't be taken back (its rows
 * stay): going past it would take back an answer nobody meant.
 */
export function previousQuestion(
  facts: readonly RecordFact[],
  currentId: string | null,
): string | null {
  const hit = facts.find(
    (f) =>
      f.question_id !== null &&
      f.question_id !== currentId &&
      (f.status === "answered" || f.status === "unknown") &&
      OWNER_SOURCES.has(f.source_kind),
  );
  return hit && !hit.kept_list ? hit.question_id : null;
}

/**
 * Whether a record row can be changed or answered from the record
 * (components/intake/RecordSheet): the person's own answers and gaps, never
 * what follows by itself.
 */
export const changeable = (fact: RecordFact): boolean =>
  fact.ask !== undefined ||
  (fact.question_id !== null &&
    !fact.kept_list &&
    (["answered", "unknown", "skipped"].includes(fact.status) || fact.confirmed === true));

/**
 * Whether a question that begins above the window is brought into view from
 * its start: always where it stays beside the cards, and on one column only
 * when it was asked from the record below it, out of sight.
 */
export const showFromStart = (at: { above: boolean; stays: boolean; asked: boolean }): boolean =>
  at.above && (at.stays || at.asked);

/**
 * What the answer just given is closest to, in its own words: of the facts
 * newer than any on the record before it, those ScaleX placed and nobody has
 * confirmed yet.
 */
export function justNear(
  before: readonly RecordFact[],
  now: readonly RecordFact[],
): NearestShown[] {
  const last = before.reduce((at, f) => (f.recorded_at > at ? f.recorded_at : at), "");
  return now.flatMap((f) =>
    f.recorded_at > last && f.nearest?.basis === "nearest" && f.can_change ? [f.nearest] : [],
  );
}

/* ── the tape ── */

/**
 * A recorded_at as Postgres prints it ("2026-10-17 21:00:49.983+00") or
 * as ISO, to a Date. Null when unreadable.
 */
export function parseRecordedAt(raw: string): Date | null {
  let t = raw.trim().replace(" ", "T");
  if (/[+-]\d{2}$/.test(t)) t = `${t}:00`;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:01" for a fact recorded today (the browser's clock), "16 Oct" for an earlier day. */
export function tapeStamp(raw: string, now: Date, locale: AppLocale = "en"): string {
  const d = parseRecordedAt(raw);
  if (!d) return "";
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  if (locale !== "en") {
    // The locale's own short day-and-month ("16. Okt.", "10月16日"), on the browser's clock.
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(d);
  }
  return `${d.getDate()} ${MONTHS[d.getMonth()] ?? ""}`;
}

export interface TapeEntry {
  id: string;
  stamp: string;
  label: string;
  value: string;
  source: string;
  /** The fact it is. */
  key: string;
  /** Its answer opens to change (RecordFact.can_change); any other opens to read (FactCard). */
  opens: boolean;
}

/** Longest name the tape prints: outside English a fact without a short name is named by its question. */
export const TAPE_LABEL_MAX = 60;

/** A name cut to fit, after a whole word where the language puts spaces between them. */
function shortened(text: string): string {
  if (text.length <= TAPE_LABEL_MAX) return text;
  const cut = text.slice(0, TAPE_LABEL_MAX);
  const space = cut.lastIndexOf(" ");
  const kept = space > TAPE_LABEL_MAX / 2 ? cut.slice(0, space) : cut.slice(0, -1);
  return `${kept.replace(/[\s,;:·]+$/, "")}…`;
}

/**
 * A fact's name in the tape: the short one of messages/ (intake.tape.name)
 * where there is one. The value follows it, so no "(%)" and, on a row's own
 * name, no row.
 */
function tapeLabel(fact: RecordFact, value: string, tr: Tr): string {
  const row = fact.entity === null ? "" : `${fact.entity} · `;
  const named = tapeNameKey(fact.key);
  const isRow = fact.field !== fact.key;
  // A row without a name keeps the label, which says what kind of row it is.
  if (named !== null && (row !== "" || !isRow)) {
    return shortened(row === "" ? cap(tr(named)) : `${row}${tr(named)}`);
  }
  const full = factLabel(fact);
  const own = row !== "" && fact.entity === value && full.startsWith(row);
  const text = (own ? cap(full.slice(row.length)) : full).replace(/\s*[(（]%[)）]\s*$/, "");
  return shortened(text);
}

/** The tape: the listed facts, newest first, as "HH:MM label value · source". */
export function tapeEntries(
  facts: readonly RecordFact[],
  now: Date,
  tr: Tr = EN_TR,
  locale: AppLocale = "en",
): TapeEntry[] {
  return facts.map((f) => {
    const value = factValue(f, tr, locale).text;
    return {
      id: `${f.key}@${f.recorded_at}`,
      key: f.key,
      stamp: tapeStamp(f.recorded_at, now, locale),
      label: tapeLabel(f, value, tr),
      value,
      source: sourceWord(f, tr),
      opens: f.can_change === true,
    };
  });
}

/* ── report readiness ── */

/** How many of `cells` squares a 0..1 readiness fills: proportional, rounded, clamped. */
export function readinessCells(fraction: number, cells = 25): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.min(cells, Math.max(0, Math.round(fraction * cells)));
}

/* ── the dial ── */

/**
 * A point on a semicircle dial for a 0–100 value: 0 at the left end, 100
 * at the right, over the top. Values off the scale pin to its ends.
 */
export function dialPoint(
  pct: number,
  cx: number,
  cy: number,
  r: number,
): { x: number; y: number } {
  const p = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
  const angle = Math.PI * (1 - p / 100);
  return { x: cx + r * Math.cos(angle), y: cy - r * Math.sin(angle) };
}

/* ── the money ruler ── */

/** Nice steps for the ruler's labelled ticks, within one power of ten. */
const NICE_STEPS = [1, 2, 2.5, 3, 5];

export interface RulerScale {
  max: number;
  step: number;
  /** The six labelled ticks, 0 … max, in major units. */
  labels: number[];
  /** The reference's place along the axis, 0..1. */
  at: number;
}

/**
 * A ruler axis around a reference (major units): five nice steps from
 * zero, wide enough that the reference sits at most 5/8 of the way along.
 * Null for a non-positive or unreadable reference.
 */
export function rulerScale(reference: number): RulerScale | null {
  if (!Number.isFinite(reference) || reference <= 0) return null;
  const raw = (reference * 1.6) / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = (NICE_STEPS.find((n) => n * pow >= raw - 1e-9) ?? 10) * pow;
  const max = step * 5;
  return {
    max,
    step,
    labels: [0, 1, 2, 3, 4, 5].map((i) => Math.round(i * step * 1e6) / 1e6),
    at: reference / max,
  };
}

/** The measured reference for a money question: its already-read value, when that is money. */
export function moneyReference(
  question: Pick<IntakeQuestion, "already_read">,
  locale: AppLocale = "en",
): { major: number; currency: string; text: string } | null {
  const v = question.already_read?.value;
  if (!isMoney(v)) return null;
  return {
    // The ruler's scale, read from the exact decimal string — never a divided float.
    major: Number(toDecimalString(v)),
    currency: v.currency,
    text: moneyText(v.amount_minor, v.currency, locale),
  };
}

/* ── option tiles ── */

/** Columns for n option tiles: one row up to four, then rows of three or four. */
export function optionColumns(n: number): number {
  if (n <= 4) return Math.max(1, n);
  if (n % 4 === 0 || n > 9) return 4;
  return 3;
}

/** How wide Archivo's letters are at the tiles' weight, in ems, rounded up (measured 2027-01-01). */
const LETTER_WIDTHS: readonly (readonly [number, string])[] = [
  [0.24, "ijl"],
  [0.28, "I'’"],
  [0.32, "ft.,:;/!"],
  [0.36, "r()[]-"],
  [0.53, "cksvxyz"],
  [0.56, "aeL"],
  [0.585, "bdghnopquJ0123456789–"],
  [0.63, "FTZß"],
  [0.705, "ABEKPSVXY"],
  [0.74, "CDHNRUw"],
  [0.8, "GOQ"],
  [0.86, "mM"],
  [0.94, "W"],
];
const LETTER_WIDTH = new Map(
  LETTER_WIDTHS.flatMap(([wide, letters]) => [...letters].map((c) => [c, wide] as const)),
);
// Archivo has no Cyrillic, so the device's own face stands in, and some run wide.
const CYRILLIC = /\p{Script=Cyrillic}/u;
const WIDE_CYRILLIC = /[жмфшщыюДЖМФШЩЫЮ]/u;
const SQUARE_LETTER = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u;

function letterWidth(c: string): number {
  if (CYRILLIC.test(c)) return WIDE_CYRILLIC.test(c) ? 1.09 : /\p{Lu}/u.test(c) ? 0.83 : 0.69;
  // An accent adds nothing to its letter.
  return LETTER_WIDTH.get(c.normalize("NFD").charAt(0)) ?? 0.95;
}

/**
 * Pure: about how wide the longest word of these names is, in ems of the
 * tiles' own face. A tile is never narrower than this, so no word is cut in
 * two: a row holds fewer tiles instead (app/intake.css). A name may turn to a
 * new line at a space, after a hyphen, and between Chinese characters.
 */
export function longestWordEm(labels: readonly string[]): number {
  let most = 0;
  for (const label of labels) {
    for (const word of label.split(/\s+|(?<=[-–—])/u)) {
      let run = 0;
      for (const c of word) {
        run = SQUARE_LETTER.test(c) ? 1 : run + letterWidth(c);
        most = Math.max(most, run);
      }
    }
  }
  return Math.ceil(most * 100) / 100;
}

/** The closing card gives completeness as a word, never a percentage. */
export const completenessWord = (overall: number): "good" | "moderate" | "low" =>
  overall >= 0.7 ? "good" : overall >= 0.4 ? "moderate" : "low";

/** More choices than this are searched rather than looked over (controls/Find). */
export const FIND_OVER = 20;

/** Pure: the choices whose words hold every word typed, whatever its case or accents. */
export function matching<T extends { label: string }>(all: readonly T[], typed: string): T[] {
  const words = nameKey(typed).split(" ");
  return all.filter((c) => {
    const label = nameKey(c.label);
    return words.every((w) => label.includes(w));
  });
}
