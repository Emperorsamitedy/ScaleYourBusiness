// The fact sheet's model — pure, so its rules are unit tested
// (components/profile/model.test.ts). It turns GET /api/profile into the
// owner's fact-sheet design (2026-10-17): sections with counts, one row
// per fact with value · source · basis · since, the superseded values
// struck through beneath the fact they used to be (rule 3), and the
// filters the design offers — all, assumed, changed this month, show
// superseded — over a free-text search.

//
// L-3a: every word comes from the "factsheet" catalogue (and the shared
// "sheet" one) through FsWords, English by default — so the tests' English
// is the screen's English. In another language the server names each fact
// and coded value from the bank's overlay (app/api/profile).

import type { Basis, BasisInput } from "../report/basis";
import { basisName, basisOf, gapWord } from "../report/basis";
import { isFigureText, keyWords, refigureNumber } from "../report/figures";
import type { Seg, Tone } from "../charts/Viz";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { englishTr } from "../../lib/i18n/tr";

/** The fact sheet's words and the reader's locale. */
export interface FsWords {
  /** The "factsheet" catalogue. */
  tr: Tr;
  /** The shared "sheet" catalogue (basis names, gap words). */
  st: Tr;
  locale: AppLocale;
}
export const ENGLISH_FS = (): FsWords => ({
  tr: englishTr("factsheet"),
  st: englishTr("sheet"),
  locale: "en",
});

/* ── the API's shapes (lib/profile/factsheet.ts) ── */

export interface FactRow extends BasisInput {
  key: string;
  value: string | null;
  status: string;
  confidence: number;
  source_kind: string;
  source_detail: string | null;
  observed_at: string;
  recorded_at?: string;
  note: string | null;
  /** L-3a: the fact's (or entity field's) label in the reader's language; absent in English. */
  label?: string | null;
  /** L-3a: a coded value's option label in the reader's language; absent in English. */
  value_words?: string | null;
}
export interface EntityGroup {
  id: string;
  spine: string;
  name: string | null;
  facts: FactRow[];
}
export interface GapRow {
  question_id: string;
  prompt: string;
  section: string;
  priority: "core" | "important" | "deep" | "optional";
  buys: string;
  blocking: boolean;
}
export interface SupersededFact {
  key: string;
  value: string | null;
  status: string;
  source_kind: string;
  source_detail: string | null;
  observed_at: string;
  recorded_at: string;
  superseded_at: string;
  note: string | null;
}
export interface FactSheet {
  profile_id: string;
  snapshot_id: string;
  taken_at: string;
  fact_count: number;
  completeness: { overall: number; core_complete: boolean };
  provenance: { kind: string; count: number }[];
  sections: { section: string; facts: FactRow[] }[];
  entities: EntityGroup[];
  gaps: GapRow[];
  /** Absent from a server older than the history view. */
  history?: Record<string, SupersededFact[]>;
  changed_since?: string;
  changed?: string[];
  /** S6: core and important details rows on the sheet are missing. Absent from an older server. */
  row_gaps?: RowFieldGap[];
}
/** One missing detail of one row (lib/intake/row-field RowFieldGap, as the wire carries it). */
export interface RowFieldGap {
  row: string;
  row_name: string | null;
  schema: string;
  field: string;
  label: string;
  input_type: string;
  options: { code: string; label: string }[];
  currency: string;
  priority: string;
}

/* ── sections, in the data model's order, in the owner's words ── */

export const SECTION_LABEL: Record<string, string> = {
  identity: "Who you are",
  presence: "Where you trade",
  offers: "What you sell",
  revenue: "Revenue",
  costs: "Costs",
  customers: "Customers",
  channels: "Channels",
  marketing: "Marketing",
  operations: "Operations",
  tooling: "Tools",
  legal: "Legal & tax",
  competitors: "Competitors",
  goals: "Your targets",
  assets: "Files",
};
const ORDER = Object.keys(SECTION_LABEL);

/** Where an entity's facts are filed — data-model §5.1, the entity spines. */
const SPINE_SECTION: Record<string, string> = {
  offers: "offers",
  suppliers: "offers",
  competitors: "competitors",
  channels: "channels",
  staff_roles: "operations",
  locations: "presence",
};
const SPINE_NOUN: Record<string, string> = {
  offers: "Product",
  suppliers: "Supplier",
  competitors: "Competitor",
  channels: "Channel",
  staff_roles: "Role",
  locations: "Location",
};

export interface DisplayFact {
  /** The full field_key — what history and "changed" are keyed by. */
  key: string;
  label: string;
  fact: FactRow;
}
export interface DisplaySection {
  section: string;
  label: string;
  facts: DisplayFact[];
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every fact, scalar and entity, filed under its section, sections in order. */
export function displaySections(sheet: FactSheet, w: FsWords = ENGLISH_FS()): DisplaySection[] {
  const by = new Map<string, DisplayFact[]>();
  const add = (section: string, f: DisplayFact) => by.set(section, [...(by.get(section) ?? []), f]);

  for (const s of sheet.sections) {
    for (const f of s.facts)
      add(s.section, { key: f.key, label: f.label ?? sentence(keyWords(f.key)), fact: f });
  }
  for (const g of sheet.entities) {
    const section = SPINE_SECTION[g.spine] ?? g.spine;
    const noun =
      SPINE_NOUN[g.spine] !== undefined
        ? w.tr(`spine.${g.spine}`)
        : sentence(g.spine.replace(/_/g, " "));
    // A channel has no name field; its platform or type says which one it is.
    const namer =
      g.facts.find((f) => f.key === "platform") ?? g.facts.find((f) => f.key === "type") ?? null;
    const named = g.name ?? (namer ? (namer.value_words ?? namer.value) : null);
    for (const f of g.facts) {
      const field = f.label ?? keyWords(f.key, false);
      const label =
        f.key === "name"
          ? w.tr("entityName", { noun })
          : `${named !== null ? sentence(named) : noun} · ${field}`;
      add(section, { key: `${g.id}.${f.key}`, label, fact: f });
    }
  }
  return [...by.entries()]
    .map(([section, facts]) => ({
      section,
      label: SECTION_LABEL[section] !== undefined ? w.tr(`section.${section}`) : sentence(section),
      facts,
    }))
    .sort((a, b) => rank(a.section) - rank(b.section));
}

const rank = (s: string) => {
  const i = ORDER.indexOf(s);
  return i < 0 ? ORDER.length : i;
};

/* ── the basis word the design prints, and its tint ── */

export type BasisTone = "ink" | "you" | "drift" | "low";

export interface BasisWord {
  word: string;
  tone: BasisTone;
  basis: Basis | null;
}

/**
 * The design's basis column: OBSERVED, DERIVED, FROM YOU, ASSUMED. The
 * owner's own answers (basis STATED or ESTIMATED) read FROM YOU; an
 * estimate says so in the word, so it is never shown as exact. A fact
 * with no value prints its gap status instead (rule 5).
 */
export function basisWord(f: BasisInput, w: FsWords = ENGLISH_FS()): BasisWord {
  const basis = basisOf(f);
  switch (basis) {
    case "OBSERVED":
    case "DERIVED":
      return { word: basisName(basis, w.st), tone: "ink", basis };
    case "STATED":
      return { word: w.tr("basis.fromYou"), tone: "you", basis };
    case "ESTIMATED":
      return { word: w.tr("basis.fromYouEstimate"), tone: "you", basis };
    case "ASSUMED":
      return { word: basisName(basis, w.st), tone: "drift", basis };
    default:
      return { word: gapWord(f.status, w.st), tone: "low", basis: null };
  }
}

/** The header line: "118 observed · 41 derived · 37 from you · 16 assumed". */
export function basisCounts(facts: readonly BasisInput[]): {
  observed: number;
  derived: number;
  fromYou: number;
  assumed: number;
  gaps: number;
} {
  const out = { observed: 0, derived: 0, fromYou: 0, assumed: 0, gaps: 0 };
  for (const f of facts) {
    const b = basisOf(f);
    if (b === "OBSERVED") out.observed += 1;
    else if (b === "DERIVED") out.derived += 1;
    else if (b === "STATED" || b === "ESTIMATED") out.fromYou += 1;
    else if (b === "ASSUMED") out.assumed += 1;
    else out.gaps += 1;
  }
  return out;
}

const BASIS_BAR: readonly (readonly [Basis, Tone])[] = [
  ["OBSERVED", "ink"],
  ["DERIVED", "ink2"],
  ["STATED", "hollow"],
  ["ESTIMATED", "okband"],
  ["ASSUMED", "faint"],
];
const GAP_BAR = ["unknown", "skipped", "unasked", "not_applicable"];

/**
 * The header line as one bar: a segment per basis class in the line's
 * order — an exact answer hollow, an estimate the dashed band, so the two
 * halves of "from you" are never drawn alike — then one per gap status,
 * each kept apart (rule 5). The label is the basis column's own word.
 */
export function basisSegs(facts: readonly BasisInput[], w: FsWords = ENGLISH_FS()): Seg[] {
  const counted = new Map<string, { label: string; value: number }>();
  for (const f of facts) {
    const b = basisWord(f, w);
    const key = b.basis ?? `gap.${f.status}`;
    const at = counted.get(key);
    if (at) at.value += 1;
    else counted.set(key, { label: b.word, value: 1 });
  }
  const seg = (key: string, tone: Tone): Seg[] => {
    const c = counted.get(key);
    counted.delete(key);
    return c ? [{ key, label: c.label, value: c.value, tone }] : [];
  };
  return [
    ...BASIS_BAR.flatMap(([basis, tone]) => seg(basis, tone)),
    ...GAP_BAR.flatMap((status) => seg(`gap.${status}`, "soft")),
    ...[...counted.keys()].sort().flatMap((key) => seg(key, "soft")),
  ];
}

/* ── the source column ── */

const tidyUrl = (d: string) => d.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** "you · answer", "measured · stripe charges", "computed · price − cost" … */
export function sourceText(
  f: { source_kind: string; source_detail: string | null },
  w: FsWords = ENGLISH_FS(),
): string {
  const d = f.source_detail;
  const tr = w.tr;
  switch (f.source_kind) {
    case "owner_input":
      return tr("source.interview");
    case "conversation":
      return tr("source.conversation");
    case "connector":
      return d ? tr("source.measured", { detail: d }) : tr("source.measuredConnected");
    case "web_research":
      return d ? tr("source.researchedAt", { detail: tidyUrl(d) }) : tr("source.researched");
    case "inferred":
      return d ? tr("source.computedAs", { detail: d }) : tr("source.computed");
    case "document":
      return tr("source.document");
    case "system_default":
      return tr("source.default");
    default:
      return f.source_kind.replace(/_/g, " ");
  }
}

/* ── values ── */

export interface ValueView {
  text: string;
  /** A figure (money or a number) — set in mono. */
  figure: boolean;
  /** No value: the gap as what it is (rule 5). */
  gap: boolean;
}

export function valueView(
  f: {
    value: string | null;
    status: string;
    source_kind: string;
    value_words?: string | null;
  },
  w: FsWords = ENGLISH_FS(),
): ValueView {
  if (f.value === null) {
    return { text: w.tr(`value.${gapKey(f)}`), figure: false, gap: true };
  }
  if (isFigureText(f.value)) {
    return { text: refigureNumber(f.value, w.locale), figure: true, gap: false };
  }
  return { text: f.value_words ?? f.value, figure: false, gap: false };
}

/* ── filters ── */

/**
 * The screen's two parts (the owner's third round, L6): the record is what
 * the screen is for and opens first; the charts are one press away.
 */
export type FsPart = "record" | "charts";

/** Pure: the part an address opens on. `?tab=charts` is Home's link to a chart. */
export function partFromSearch(search: string): FsPart {
  return new URLSearchParams(search).get("tab") === "charts" ? "charts" : "record";
}

/**
 * A written answer longer than this is a sentence or two, not a word: the
 * record shows its first two lines and the rest on a press, so one long
 * answer does not stretch its row down the page.
 */
export const LONG_VALUE = 70;

/** Pure: whether a value's text is shown folded to two lines. Figures never are. */
export function isLongValue(v: { text: string; figure: boolean }): boolean {
  return !v.figure && v.text.length > LONG_VALUE;
}

/**
 * Pure: the section whose fact an address asks to be shown
 * (`?focus=fact-<key>`, a chat card's "Open the page"), or null.
 */
export function focusSection(search: string, sections: readonly DisplaySection[]): string | null {
  const focus = new URLSearchParams(search).get("focus");
  if (!focus || !focus.startsWith("fact-")) return null;
  const key = focus.slice("fact-".length);
  return sections.find((s) => s.facts.some((d) => d.key === key))?.section ?? null;
}

/**
 * Pure: the section that is current. A narrow screen shows one section at a
 * time, so there is always one: the reader's own pick while it is listed,
 * else the one holding the fact the address asks for, else the first.
 */
export function currentSection(
  listed: readonly string[],
  picked: string,
  holder: string | null,
): string | null {
  if (listed.includes(picked)) return picked;
  if (holder !== null && listed.includes(holder)) return holder;
  return listed[0] ?? null;
}

export type Mode = "all" | "assumed" | "changed";

/**
 * The visible sections under the design's filters: ASSUMED keeps facts
 * whose basis is ASSUMED; CHANGED keeps facts replaced since the month
 * began; the query matches a fact's label, value, source, basis word or
 * its section's name. Sections left empty drop out.
 */
export function filterSections(
  sections: readonly DisplaySection[],
  opts: { mode: Mode; query: string; changed: ReadonlySet<string> },
  w: FsWords = ENGLISH_FS(),
): DisplaySection[] {
  const q = opts.query.trim().toLowerCase();
  return sections
    .map((s) => ({
      ...s,
      facts: s.facts.filter((d) => {
        if (opts.mode === "assumed" && basisOf(d.fact) !== "ASSUMED") return false;
        if (opts.mode === "changed" && !opts.changed.has(d.key)) return false;
        if (q === "") return true;
        const hay = [
          d.label,
          d.fact.value_words ?? d.fact.value ?? "",
          sourceText(d.fact, w),
          basisWord(d.fact, w).word,
          s.label,
          d.key,
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      }),
    }))
    .filter((s) => s.facts.length > 0);
}

/** How many facts of a section changed since the month began. */
export const changedIn = (s: DisplaySection, changed: ReadonlySet<string>): number =>
  s.facts.filter((d) => changed.has(d.key)).length;

/* ── said plainly (2026-11-29, the canvas design the owner approved) ──
   One line says where a fact came from, in words: the source and its
   basis together ("You, in your answers", "Measured by Shopify"), the
   rule or the measurement one press away. Every fact, source, date and
   earlier value is still shown; only the words change. */

/** The gap statuses, each kept apart (rule 5), as the record's own word keys. */
export function gapKey(f: { status: string; source_kind: string }): string {
  if (f.status === "unknown") return f.source_kind === "web_research" ? "pagesSilent" : "unknown";
  if (f.status === "skipped") return "skipped";
  if (f.status === "not_applicable") return "notApplicable";
  return "unasked";
}

/** The business's own name, when the interview recorded one. */
export function businessName(sheet: Pick<FactSheet, "sections">): string | null {
  const facts = sheet.sections.flatMap((s) => s.facts);
  for (const key of ["identity.trading_name", "identity.business_name", "identity.legal_name"]) {
    const v = facts.find((f) => f.key === key)?.value;
    if (typeof v === "string" && v.trim() !== "") return v.trim();
  }
  return null;
}

export type FigureKey =
  | "fromYou"
  | "observed"
  | "derived"
  | "assumed"
  | "unknown"
  | "skipped"
  | "unasked"
  | "notApplicable";

/**
 * The head's quiet figures: how many facts came from the owner, were
 * measured, were worked out or assumed, and each kind of gap on its own
 * (rule 5: not known and skipped are different answers). A zero is left out.
 */
export function factFigures(
  facts: readonly (BasisInput & { source_kind: string })[],
): { key: FigureKey; count: number }[] {
  const order: FigureKey[] = [
    "fromYou",
    "observed",
    "derived",
    "assumed",
    "unknown",
    "skipped",
    "unasked",
    "notApplicable",
  ];
  const n = new Map<FigureKey, number>();
  const add = (k: FigureKey) => n.set(k, (n.get(k) ?? 0) + 1);
  for (const f of facts) {
    const b = basisOf(f);
    if (b === "STATED" || b === "ESTIMATED") add("fromYou");
    else if (b === "OBSERVED") add("observed");
    else if (b === "DERIVED") add("derived");
    else if (b === "ASSUMED") add("assumed");
    else {
      const g = gapKey(f);
      add(g === "pagesSilent" ? "unknown" : (g as FigureKey));
    }
  }
  return order.flatMap((key) => {
    const count = n.get(key) ?? 0;
    return count > 0 ? [{ key, count }] : [];
  });
}

/** The service a measurement names at its end: "… from Shopify" → "Shopify". */
export function providerOf(detail: string | null): string | null {
  if (!detail) return null;
  const m = /\bfrom ([A-Z][A-Za-z0-9 .]*[A-Za-z0-9])\s*$/.exec(detail);
  return m ? m[1]! : null;
}

export interface WhereView {
  /** "You, in your answers", "Measured by Shopify", "Worked out by Lex". */
  line: string;
  /** The rule or the measurement, shown on a press; null when there is none to show. */
  how: string | null;
  /** Whether the fact's note is said by `how` (so it is not repeated under the name). */
  noteInHow: boolean;
}

/** Where a fact came from, in one plain line (the words are "factsheet.plain.where"). */
export function whereView(
  f: BasisInput & {
    source_kind: string;
    source_detail: string | null;
    note: string | null;
  },
  w: FsWords = ENGLISH_FS(),
): WhereView {
  const tr = (k: string, v?: Record<string, string>) => w.tr(`plain.where.${k}`, v);
  const d = f.source_detail;
  const basis = basisOf(f);
  switch (f.source_kind) {
    case "owner_input":
      // S9: an owner record is an interview answer, a later gap fill or a
      // product match alike, so the line names no one place for it.
      return {
        line: tr(basis === "ESTIMATED" ? "estimate" : "interview"),
        how: null,
        noteInHow: false,
      };
    case "conversation":
      return {
        line: tr(basis === "ESTIMATED" ? "conversationEstimate" : "conversation"),
        how: null,
        noteInHow: false,
      };
    case "connector": {
      const p = providerOf(d);
      return {
        line: p ? tr("measuredBy", { provider: p }) : tr("measured"),
        how: f.note ?? d,
        noteInHow: f.note !== null,
      };
    }
    case "web_research":
      return {
        line: d ? tr("readOn", { site: tidyUrl(d) }) : tr("read"),
        how: f.note,
        noteInHow: f.note !== null,
      };
    case "inferred":
      return { line: tr("worked"), how: d, noteInHow: false };
    case "document":
      return { line: tr("document"), how: d, noteInHow: false };
    case "system_default":
      return { line: tr("default"), how: d, noteInHow: false };
    default:
      return { line: sourceText(f, w), how: null, noteInHow: false };
  }
}
