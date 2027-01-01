// The intake's record sheet — what is on file right now, newest first.
//
// Read from the current field_records (the very rows the fact sheet
// snapshots) and humanised with the fact sheet's own repr(), so the two
// screens can never describe one fact two ways. It is not a snapshot on
// purpose: the intake state is re-read after every answer, and taking a
// snapshot per answer would write a frozen copy of the profile each time
// for a view nobody needs to reproduce later. The fact sheet and the
// report keep snapshotting as before.
//
// Pure functions: rows in, view out. The service does the reading.

import { displaySourceKind, measuredProvider } from "../connectors/measured";
import { repr } from "../profile/factsheet";
import type { FactWords } from "../bank/fact-words";
import type { LookUps } from "./look-up/standing";
import { NO_LOOK_UPS, isHeld } from "./look-up/standing";
import { fileCountWords } from "../uploads/kinds";
import type { IntakeRecord, RecordFact } from "./types";
import { isConfirmed } from "../core/source-ref";
import { answerWithWords, bareOther, saidBeside, standsBeside } from "../core/own-words";
import { nearestLine } from "./nearest-view";

export interface CurrentRow {
  field_key: string;
  status: string;
  value: unknown;
  source: unknown;
  note: string | null;
  confidence: string | number;
  observed_at: string;
  recorded_at: string;
}

/** How many rows the record sheet carries; the fact sheet holds the rest. */
export const RECORD_ROWS = 40;
/** How many derived facts the "already says" block shows. */
export const DERIVED_ROWS = 3;

/** "offers.<id>.price": a field of a saved row. */
export const ENTITY_KEY =
  /^([a-z_]+)\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(.+)$/;

/** Statuses the record sheet lists: facts, and the gaps the owner chose (rule 5). */
const LISTED = new Set(["answered", "inferred", "unknown", "skipped"]);
const VALUE_BEARING = new Set(["answered", "inferred"]);

/** What the owner said, on the form or in a conversation: theirs to change where they said it. */
const OWNER_KINDS = new Set(["owner_input", "conversation"]);

const ROW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** An answer that points at a saved row ("which sells the most?") as that row's name, never its id. */
function rowNamed(value: unknown, names: ReadonlyMap<string, string>): string | null {
  // A choice is stored as { code }, and a row's code is its id.
  const id = typeof value === "string" ? value : (value as { code?: unknown } | null)?.code;
  if (typeof id !== "string" || !ROW_ID.test(id)) return null;
  for (const [key, name] of names) if (key.endsWith(`.${id}`)) return name;
  return null;
}

/** An entity marker ({ entity_ids: [...] }) and a list of files read as a count, not JSON. */
function textOf(value: unknown): string | null {
  const files = fileCountWords(value);
  if (files !== null) return files;
  if (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { entity_ids?: unknown }).entity_ids)
  ) {
    const n = (value as { entity_ids: unknown[] }).entity_ids.length;
    return n === 0 ? "none" : `${n} on file`;
  }
  return repr(value);
}

function methodOf(source: unknown): string | null {
  if (typeof source !== "object" || source === null) return null;
  const m = (source as { method?: unknown }).method;
  return typeof m === "string" ? m : null;
}

export interface RecordInput {
  rows: readonly CurrentRow[];
  /** writes_to → the applicable question that writes it. */
  questionIdByKey: ReadonlyMap<string, string>;
  /** "offers.<id>" for every row the current answers name: a replaced row is history. */
  liveRows?: ReadonlySet<string>;
  /** Keys of the lists that can't be taken back whole (RecordFact.kept_list). */
  keptLists?: ReadonlySet<string>;
  /** The keys whose question, or row, can be opened to change (RecordFact.can_change). */
  canChange?: (key: string) => boolean;
  /** The keys whose own words keep what they are nearest to beside them (./closed-lists). */
  takesNearest?: (key: string) => boolean;
  /** The keys whose question takes files (RecordFact.files). */
  fileKeys?: ReadonlySet<string>;
  /** Where the questions handed to Lex stand (RecordFact.with_lex). */
  lookUps?: LookUps;
  /** Keys Lex never looks for (a file, consent, a wish): not known, never "didn't find it". */
  neverLooked?: ReadonlySet<string>;
  /** Provider id → owner-facing name ("shopify" → "Shopify"). */
  providerLabel: (id: string) => string;
  /** L-3a: labels and coded values in the person's language; English names nothing. */
  factWords?: FactWords;
}

export function toRecordFact(
  row: CurrentRow,
  input: RecordInput,
  names: ReadonlyMap<string, string>,
  facts: ReadonlyMap<string, CurrentRow> = new Map(),
): RecordFact {
  const entity = ENTITY_KEY.exec(row.field_key);
  const provider = measuredProvider(row.source);
  const entityName = entity ? (names.get(`${entity[1]}.${entity[2]}`) ?? null) : null;
  const words = input.factWords;
  const sourceKind = displaySourceKind(row.source);
  const standing = input.lookUps?.get(row.field_key);
  const canChange =
    (OWNER_KINDS.has(sourceKind) || isConfirmed(row.source)) &&
    input.canChange?.(row.field_key) === true;
  const near = nearestLine(
    row.field_key,
    facts,
    (code) => words?.value(row.field_key, { code }) ?? repr({ code }) ?? code,
    canChange && input.takesNearest?.(row.field_key) === true,
  );
  // Left out, or "not sure": a gap the owner chose, which they can fill later.
  const ask =
    entity !== null &&
    (row.status === "skipped" || row.status === "unknown") &&
    sourceKind === "owner_input" &&
    input.liveRows?.has(`${entity[1]}.${entity[2]}`) === true;
  const { said, note } = saidBeside(row.note);
  return {
    key: row.field_key,
    entity: entityName,
    field: entity ? (entity[3] ?? row.field_key) : row.field_key,
    value: VALUE_BEARING.has(row.status) ? row.value : null,
    text: VALUE_BEARING.has(row.status) ? (rowNamed(row.value, names) ?? textOf(row.value)) : null,
    status: row.status,
    source_kind: sourceKind,
    ...(isConfirmed(row.source) ? { confirmed: true } : {}),
    provider: provider === null ? null : input.providerLabel(provider),
    note,
    ...(said === null ? {} : { said }),
    confidence: Number(row.confidence),
    observed_at: row.observed_at,
    recorded_at: row.recorded_at,
    method: methodOf(row.source),
    question_id: input.questionIdByKey.get(row.field_key) ?? null,
    ...(near ? { nearest: near } : {}),
    ...(ask ? { ask: row.field_key } : {}),
    ...(isHeld(standing) && !input.neverLooked?.has(row.field_key)
      ? { with_lex: standing === "looking" ? ("looking" as const) : ("not_found" as const) }
      : {}),
    ...(canChange ? { can_change: true as const } : {}),
    ...(input.fileKeys?.has(row.field_key) ? { files: true as const } : {}),
    ...(words?.percent(row.field_key) ? { percent: true as const } : {}),
    ...(input.keptLists?.has(row.field_key) ? { kept_list: true as const } : {}),
    ...(words
      ? {
          label: words.label(row.field_key, entityName),
          value_words: VALUE_BEARING.has(row.status)
            ? (rowNamed(row.value, names) ?? words.value(row.field_key, row.value))
            : null,
        }
      : {}),
  };
}

/**
 * The fields that name a row, the best first: a cost has no name, but a label
 * or what it is for; a role goes by its title, a goal by its own words.
 */
const NAMING = ["name", "label", "category", "role_title", "statement"];
/** A sales channel is known by its type, else its platform (TASKS-TEDI 127). */
const NAMING_CHANNEL = ["type", "platform"];

/** Entity names, from each entity's own naming field: "offers.<id>" → "Mug", "costs.<id>" → "Rent". */
function entityNames(rows: readonly CurrentRow[], words?: FactWords): Map<string, string> {
  const names = new Map<string, { text: string; rank: number }>();
  for (const row of rows) {
    const m = ENTITY_KEY.exec(row.field_key);
    const naming = m?.[1] === "channels" ? NAMING_CHANNEL : NAMING;
    const rank = m ? naming.indexOf(m[3] ?? "") : -1;
    if (!m || rank === -1 || !VALUE_BEARING.has(row.status)) continue;
    const id = `${m[1]}.${m[2]}`;
    const text = words?.value(row.field_key, row.value) ?? repr(row.value);
    if (text && rank < (names.get(id)?.rank ?? NAMING.length)) names.set(id, { text, rank });
  }
  return new Map([...names].map(([id, n]) => [id, n.text]));
}

// Ordinal, not locale, comparison: every timestamp comes from the same
// database in the same text form, so code-unit order is time order.
const ordinal = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
const newestFirst = (a: RecordFact, b: RecordFact): number =>
  ordinal(b.recorded_at, a.recorded_at) || ordinal(a.key, b.key);

/**
 * Every listed fact and recorded gap, newest first, uncapped. A record that
 * only stands beside an answer in the person's own words is no fact of its own
 * (data-model §3.4): the words an old "Other" kept apart are read in the answer
 * itself. Left open after a bare "Other", that question is still a gap.
 */
export function listFacts(input: RecordInput): RecordFact[] {
  const names = entityNames(input.rows, input.factWords);
  const facts = new Map(input.rows.map((r) => [r.field_key, r]));
  return input.rows
    .filter((r) => LISTED.has(r.status))
    .filter(
      (r) =>
        !standsBeside(
          r.field_key,
          (key) =>
            facts.has(key) && (VALUE_BEARING.has(r.status) || !bareOther(facts.get(key)!.value)),
        ),
    )
    .map((r) => {
      const value = VALUE_BEARING.has(r.status) ? answerWithWords(r.field_key, facts) : r.value;
      return toRecordFact({ ...r, value }, input, names, facts);
    })
    .sort(newestFirst);
}

/**
 * The record sheet's view of a listFacts() result. A question handed to Lex
 * is no "not known" of theirs (lib/profile/open-questions notSure).
 */
export function buildRecord(
  listed: readonly RecordFact[],
  lookUps: LookUps = NO_LOOK_UPS,
): IntakeRecord {
  const facts = listed.filter((f) => VALUE_BEARING.has(f.status));
  const sources = new Map<string, { kind: string; provider: string | null; count: number }>();
  for (const f of facts) {
    const id = `${f.source_kind}:${f.provider ?? ""}`;
    const entry = sources.get(id) ?? { kind: f.source_kind, provider: f.provider, count: 0 };
    entry.count += 1;
    sources.set(id, entry);
  }

  // displaySourceKind() already calls a measurement "connector", so
  // "inferred" here is only ever a derivation from the owner's own facts.
  const derived = facts.filter((f) => f.source_kind === "inferred").slice(0, DERIVED_ROWS);

  return {
    fact_count: facts.length,
    sources: [...sources.values()].sort(
      (a, b) => b.count - a.count || a.kind.localeCompare(b.kind),
    ),
    not_known: listed.filter((f) => f.status === "unknown" && !lookUps.has(f.key)).length,
    skipped: listed.filter((f) => f.status === "skipped").length,
    facts: listed.slice(0, RECORD_ROWS),
    more: Math.max(0, listed.length - RECORD_ROWS),
    derived,
  };
}

/**
 * A measurement already on record for a question: the current measured
 * fact at its writes_to key, or the newest one beneath it. Null when the
 * record holds none — the "already read" box is never invented.
 */
export function alreadyRead(writesTo: string, record: readonly RecordFact[]): RecordFact | null {
  const hits = record.filter(
    (f) =>
      f.source_kind === "connector" &&
      f.provider !== null &&
      f.text !== null &&
      (f.key === writesTo || f.key.startsWith(`${writesTo}.`)),
  );
  return hits.find((f) => f.key === writesTo) ?? hits[0] ?? null;
}

/** How many rows the area's record card carries. */
export const AREA_ROWS = 6;

/**
 * The record card's view of one area: its facts and recorded gaps, newest
 * first (capped), and how many value-bearing facts it holds in all. A
 * fact's area is the section of the question that writes it — the area
 * the owner would answer it in — else its key's home section; the caller
 * supplies that mapping. A row's field left out is listed past the cap too
 * (as many again): this is where it is answered later.
 */
export function areaRecord(
  listed: readonly RecordFact[],
  section: string,
  sectionOf: (fact: RecordFact) => string | null,
  cap: number = AREA_ROWS,
): { section: string; facts: RecordFact[]; fact_count: number } {
  const inArea = listed.filter((f) => sectionOf(f) === section);
  return {
    section,
    facts: [
      ...inArea.slice(0, cap),
      ...inArea
        .slice(cap)
        .filter((f) => f.ask)
        .slice(0, cap),
    ],
    fact_count: inArea.filter((f) => VALUE_BEARING.has(f.status)).length,
  };
}
