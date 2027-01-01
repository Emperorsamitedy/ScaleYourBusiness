// Intake wire contract — shared between route handlers and the client.

import type { JourneyStep } from "../journey/stage";
import type { NearestOpen, NearestShown } from "./nearest-view";

export interface IntakeOption {
  code: string;
  label: string;
}

export interface IntakeQuestion {
  id: string;
  priority: "core" | "important" | "deep" | "optional";
  cost: number;
  prompt: string;
  /** What the "i" beside it says: what is asked, what counts and what doesn't. */
  help: string | null;
  input_type:
    | "text"
    | "long_text"
    | "number"
    | "money"
    | "boolean"
    | "date"
    | "single_select"
    | "multi_select"
    | "entity_list"
    | "file";
  options: IntakeOption[];
  allow_unknown: boolean;
  /**
   * Words no option fits can be the answer themselves (TASKS-TEDI 100). Absent
   * on a yes or no, and where the answer decides what is asked next.
   */
  own_words?: true;
  /** With own_words: an option of this list decides what is asked next (lib/intake/closed-lists). */
  decides_next?: true;
  /** "Lex, check it yourself" is offered beside "Not sure" (TASKS-TEDI 101). */
  can_look_up?: true;
  /** For entity_list: "None" is a real answer here, and is offered (TASKS-TEDI 74). */
  allow_none?: true;
  /**
   * For entity_list: one answer in the person's own words comes first, and the
   * rows after it (TASKS-TEDI 153). `said`: what they wrote before taking the
   * answer back, to write on from.
   */
  in_words?: { example: string; said: string | null };
  /** ScaleX knows enough to suggest an answer, and "Suggest one" is offered (TASKS-TEDI 75). */
  can_suggest?: true;
  /** ScaleX looks for the pages this question asks about and shows them for a yes (lib/own-pages). */
  finds_pages?: true;
  /** For money controls: the account's reporting currency. */
  currency: string;
  /** For entity_list: which entity schema (offer, supplier, …). */
  entity_schema: string | null;
  /** For a date: the grain the bank asks for (1.5c the day; absent, a month). */
  date_precision?: "month" | "day";
  /** For entity_list: the row sub-fields (P0-68). */
  entity_fields?: EntityField[];
  /** The field this question writes (the bank's writes_to). */
  writes_to: string;
  /** The profile section (area) the bank files this question under. */
  section: string;
  /** 1-based position within its area: earlier answers and skips there, plus one. */
  area_position: number;
  /**
   * A connector measurement already on record for this question's
   * writes_to field (or a field beneath it) — null when there is none.
   * Never invented: only a current, value-bearing, measured record.
   */
  already_read: RecordFact | null;
  /**
   * True when `already_read` sits beneath this question's writes_to rather than
   * on it: a connection measured part of what the question asks, and the
   * question is still open for the rest.
   */
  missing_piece: boolean;
  /**
   * The bank's own `unlocks` list for this question: each follow-up it
   * leads to, and whether that follow-up applies to this business yet.
   * Empty when the bank names none.
   */
  unlocks: IntakeUnlock[];
  /**
   * Set when this is one field of a saved row, asked again on its own after
   * it was left out (TASKS-TEDI 46): the list's question and the field. The
   * question's `id` is then the field's own key ("offers.<id>.price").
   */
  row_field?: { question_id: string; field: string };
}

/** A row's field the person was asked for and gave no value. Its id can be asked for again. */
export interface LeftOutField {
  /** "offers.<id>.price" */
  id: string;
  prompt: string;
  status: "skipped" | "unknown";
}

/** One follow-up a question unlocks (bank `unlocks`), as the intake shows it. */
export interface IntakeUnlock {
  id: string;
  section: string;
  prompt: string;
  /** Its condition holds on the record now (or it has none). */
  open: boolean;
}

export interface IntakeChip {
  question_id: string;
  prompt: string;
  /** Human display of what was recorded. */
  display: string;
  /** The mono provenance line, e.g. "1.4 · owner · stated". */
  provenance: string;
  /** solid = recorded fact, hollow = gap. */
  dot: "solid" | "hollow";
  /** Per-row lines for entity chips — expands on click (P0-70). */
  detail?: string[];
}

/** One sub-field of an entity row (P0-68/69). */
export interface EntityField {
  key: string;
  prompt: string;
  /** What the "i" beside it says, for a field that can be misread. */
  help?: string | null;
  input_type: IntakeQuestion["input_type"];
  options: IntakeOption[];
  /** As on a question: words no option fits can be the answer themselves. */
  own_words?: true;
  priority: "core" | "important" | "deep" | "optional";
  currency: string;
}

export interface IntakeProgress {
  core_done: number;
  core_total: number;
  /** 0..1 for the hairline fill. */
  fraction: number;
}

/** An open validation finding, surfaced to the intake UI (P0-82). */
export interface IntakeFinding {
  id: string;
  rule_id: string;
  kind: "gap" | "contradiction" | "implausible" | "stale";
  /** Both statements, factual — the panel supplies the tone. */
  message: string;
  /** Questions whose answers are involved; their chips take the ember. */
  question_ids: string[];
}

/**
 * One area of the intake — a bank section — and where it stands (computed
 * by lib/intake/areas.ts from the bank's ConditionExpr data, never from
 * per-question code):
 *   not_started  applicable questions open, none responded or skipped
 *   in_progress  questions open (or skipped) and some responded, or it is
 *                the area being asked right now
 *   blocked      nothing to ask there now, and some question there waits
 *                on a fact another area records; `needs` names that area
 *   completed    nothing to ask and nothing waiting: every applicable
 *                question there has a response
 * A section with no applicable question and nothing waiting on an
 * unrecorded fact does not apply to this business and is left out.
 */
export interface IntakeArea {
  section: string;
  status: "completed" | "in_progress" | "not_started" | "blocked";
  needs: string | null;
  /** Applicable questions with a response (answered, inferred, or an explicit unknown). */
  answered: number;
  /** Applicable questions with no response and not skipped. */
  open: number;
  /** Applicable questions skipped — distinct from open and from unknown (rule 5). */
  skipped: number;
  /**
   * One bar per applicable question in bank order (lib/intake/areas.ts
   * areaBars): the owner's answer, a connector measurement, a derivation,
   * the question being asked now, open, an explicit unknown, or a skip.
   */
  bars: AreaBar[];
}

export type AreaBar = "owner" | "measured" | "derived" | "current" | "open" | "unknown" | "skipped";

/**
 * The live reading card: one derived figure, computed by lib/economics on
 * the current records (never a snapshot), with the formula it came from.
 */
export interface LiveReading {
  /** What the figure is, in plain words: "What you keep from each sale". */
  label: string;
  /** Percentage points, 0–100 scale; null while it can't be worked out. */
  value_pct: number | null;
  /**
   * What the figure is a share of: all the money taken in, or only the
   * average across the offers that have a price and a cost, while an offer's
   * price, cost or monthly sales is missing. Null with no value.
   */
  basis: "takings" | "average" | null;
  /** The first thing still missing, while there is no value (TASKS-TEDI 53). */
  missing: "offers" | "price" | "cost" | "currency" | null;
  /** The currency of the prices it rests on, for "of every 100 you take in". */
  currency: string;
  /** The formula, in words (rule 6). */
  formula: string;
  /** How many recorded facts it rests on. */
  inputs: number;
  /** The owner's own stated figure for the same thing, when on record. */
  stated_pct: number | null;
}

/** The record card: the facts of the area being asked, newest first. */
export interface AreaRecord {
  section: string;
  /** Value-bearing facts and recorded gaps in that area (capped). */
  facts: RecordFact[];
  /** Value-bearing facts in that area, uncapped. */
  fact_count: number;
}

/**
 * One current fact on the record, as the intake's record sheet shows it.
 * Read from the same current field_records the fact sheet snapshots, and
 * humanised with the fact sheet's own repr() — the raw value travels too,
 * so the browser prints money through components/sheet/num.ts.
 */
export interface RecordFact {
  key: string;
  /** For an entity fact ("offers.<id>.price"): the entity's own name, when known. */
  entity: string | null;
  /** The field part of the key, without any entity prefix. */
  field: string;
  /** The stored value, untouched (money stays integer minor units + currency). */
  value: unknown;
  /** The fact sheet's humanised text of the value; null for a gap. */
  text: string | null;
  status: string;
  /** "connector" for a measurement, else the source's own kind. */
  source_kind: string;
  /** A worked-out value the owner said yes to: theirs to change, like an answer. */
  confirmed?: boolean;
  /** Owner-facing provider name ("Shopify") for a measurement; null otherwise. */
  provider: string | null;
  note: string | null;
  confidence: number;
  observed_at: string;
  recorded_at: string;
  /** The formula, for a derived fact (rule 6). */
  method: string | null;
  /** The applicable bank question that writes this key — what a change reopens. */
  question_id: string | null;
  /** A field of a saved row the owner left without a value: asked for again by its own key. */
  ask?: string;
  /** "Not sure", handed to Lex (lib/intake/look-up): being looked for, or not found. */
  with_lex?: "looking" | "not_found";
  /** What the person's own words are closest to on the list, shown under them (data-model §3.4). */
  nearest?: NearestShown | NearestOpen;
  /** What they typed beside the option picked, where the option can't hold it. */
  said?: string;
  /** Its question, or its row, opens with today's answer in it, to change (TASKS-TEDI 73). */
  can_change?: true;
  /** Its answer is files: they are given, and taken back, on their own question. */
  files?: true;
  /** A share of a hundred: the figure reads with its percent sign. */
  percent?: true;
  /** A list whose rows stay: it can't be taken back whole, so no change is offered. */
  kept_list?: true;
  /**
   * L-3a: the fact's label in the person's language, from the bank's
   * overlay (lib/bank/fact-words) — absent or null in English, where the
   * screen names the fact by its key as it always has.
   */
  label?: string | null;
  /** L-3a: a coded value's option label in the person's language; null when it isn't a code. */
  value_words?: string | null;
}

export interface IntakeRecord {
  /** Value-bearing facts (answered or inferred). */
  fact_count: number;
  /** Where the facts came from, by source kind (and provider, for measurements). */
  sources: { kind: string; provider: string | null; count: number }[];
  /** Explicit "I don't know" answers on record — gaps, not facts (rule 5). */
  not_known: number;
  /** Skipped questions on record — distinct from unknown (rule 5). */
  skipped: number;
  /** Facts and recorded gaps, newest first (capped; the fact sheet has the rest). */
  facts: RecordFact[];
  /** How many rows `facts` left out. */
  more: number;
  /** Facts computed from other facts (not measurements), newest first. */
  derived: RecordFact[];
}

/**
 * Everything without an answer, as going back through the interview asks it:
 * each once. The kinds stay apart (rule 5).
 */
export interface LeftOpen {
  /** Questions skipped. */
  skipped: number;
  /** Questions answered "I don't know". */
  unknown: number;
  /** Never asked, or taken back to be asked again. */
  not_asked: number;
  /** Fields of the lists' rows left without a value (TASKS-TEDI 46). */
  details: { skipped: number; unknown: number };
  /** Of the questions passed over, those that ask for a file: someone can have none. */
  files: number;
  /**
   * Every one of them is a "Not sure" the person has come back to and left as
   * it is: nothing is offered to go through again. The fact sheet still takes
   * an answer to any.
   */
  settled: boolean;
}

export interface IntakeState {
  profile_id: string;
  /** identity.legal_name when it holds a value; null otherwise. */
  business_name: string | null;
  /** One entry per area that applies to this business, in profile-section order. */
  areas: IntakeArea[];
  /** The record as it stands, for the record sheet. */
  record: IntakeRecord;
  done: boolean;
  question: IntakeQuestion | null;
  on_deck: string | null;
  progress: IntakeProgress;
  /** Open findings — contradictions drive the reconcile panel (§4.5). */
  findings: IntakeFinding[];
  /** Report readiness: lib/scorer completeness overall, 0..1, on the current records. */
  readiness: number;
  /** One derived figure that moves as answers land; null when none can be computed. */
  live_reading: LiveReading | null;
  /**
   * What Lex found for a question handed over (TASKS-TEDI 101), waiting for a
   * yes or a no: shown before anything else is asked. Null when nothing waits.
   */
  check: FoundCheck | null;
  /** The current area's facts, for the record card; null when nothing is being asked. */
  area_record: AreaRecord | null;
  /**
   * The person is going back through what is open: when they began (sent back
   * with every request) and how many are left in this part, this one included.
   */
  again: { since: string; left: number } | null;
  /**
   * Populated when done: the closing readout. What has no answer is counted
   * by kind (LeftOpen), and all of it can be gone through.
   */
  readout:
    | (LeftOpen & {
        answered: number;
        completeness: number;
        /** Getting started's own interview step is done (lib/journey/stage). */
        interview_done: boolean;
        /** Core questions with no answer; "I don't know" is one. */
        core_open: number;
        /** How many are open while that is still too many (lib/journey/stage); null when it isn't. */
        keep_answering: number | null;
        /** The next step of getting started, as Getting started has it. */
        next: JourneyStep | null;
      })
    | null;
}

/** An answer Lex found (lib/intake/look-up): nothing is recorded until the person says yes. */
export interface FoundCheck {
  id: string;
  question_id: string;
  prompt: string;
  /** The value, in the reader's words. */
  answer: string;
  from:
    | { kind: "page"; url: string; quote: string }
    /** where: "Measured by Shopify". */
    | { kind: "measured"; where: string }
    /** where: what it follows from; figures: each product's own, the best first. */
    | { kind: "facts"; where: string; figures: string[] };
}

/** Response of the reconcile endpoint (P0-83). */
export interface ReconcileResponse {
  /** Question ids returned to the centre by "Let me fix one". */
  reopened: string[];
  state: IntakeState;
}

export type AnswerAction =
  /** suggested: the words are the ones ScaleX suggested, kept as they were. */
  /** said: what they typed beside an option that can't hold it ("yes, but only in summer"). */
  | { kind: "value"; wire: unknown; estimate?: boolean; suggested?: boolean; said?: string }
  | { kind: "unknown" }
  /** Not known, and handed to Lex to look for (TASKS-TEDI 101). */
  | { kind: "look_up" }
  /** A list with nothing on it: an answer of its own, never a gap (rule 5). */
  | { kind: "none" }
  | { kind: "skip" }
  /** P0-75: return an answered question to the centre; reason is recorded. */
  | { kind: "reopen"; reason: string };

/** One saved row, each cell as a row is sent: { cell, estimate } where it was an estimate. */
export interface StoredRow {
  id: string;
  cells: Record<string, unknown>;
}

/** What a card opened to change showed: the rows, and the newest record there was then. */
export interface Shown {
  ids: string[];
  at: string;
}

/** An answer opened from the record to change (TASKS-TEDI 73): its question, and what it says now. */
export interface ChangeCard {
  /** The fact it was opened from; the save names it. */
  key: string;
  question: IntakeQuestion;
  /** What the person was shown; the save sends it back. */
  shown: Shown;
  now:
    | { kind: "value"; wire: unknown; estimate: boolean }
    | { kind: "unknown" }
    /** Skipped, or taken back: nothing to show. */
    | { kind: "empty" }
    | {
        kind: "rows";
        rows: StoredRow[];
        /** The list's answer in the person's own words, when it has one. */
        words: string | null;
        /** Set when one row was opened: the field pressed. The list itself then stays as it is. */
        field: string | null;
        /** Rows can be taken off this list. */
        can_remove: boolean;
      };
}

export interface AnswerResponse {
  chip: IntakeChip;
  /** For a table: the fields of its rows left without a value. */
  left_out?: LeftOutField[];
  /** For a table: its rows stay, so it can't be taken back whole (RecordFact.kept_list). */
  kept_list?: boolean;
  state: IntakeState;
}
