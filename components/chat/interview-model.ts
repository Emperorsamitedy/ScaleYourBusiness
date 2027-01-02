// The interview with Lex, the rules (the owner's fourth round, 2026-11-20:
// "give the user the option to complete the interview himself and/or use lex
// instead ... as lex asks the questions with options and the user answers").
//
// Lex asks the interview's own questions in the conversation. Nothing here
// decides which question comes next or what a question says: both arrive
// from the interview's API (lib/intake/service, the resolver over the bank:
// rule 4), and an answer goes back through the same endpoint the form uses,
// so the same fact lands on the fact sheet with the same source. No model
// takes part. This file is only how a question is answered in a
// conversation and how the answer is put into the shape that endpoint takes.
//
// Since 2026-11-20 (the owner: "work on the three things you said it doesn't
// do") every kind of question is answered here: a date is typed, a table
// is built one row and one field at a time, and a file says what the form
// says (uploads are not open yet). Typed words that plainly ask for the
// interview start it, with no model.

import { OTHER_CODE, ownWordsIn } from "../../lib/core/enum-value";
import { readBoxFigure } from "../../lib/intake/amount-input";
import type { CellGap } from "../../lib/intake/basis";
import { gapOfCell, readCell } from "../../lib/intake/basis";
import { ownAnswer } from "../../lib/intake/own-answer";
import { saysUnknown } from "../../lib/intake/said-words";
import { localToday, readTypedDate } from "../../lib/intake/typed-date";
import type { AppLocale } from "../../lib/i18n/locales";
import type { AnswerAction, EntityField, IntakeQuestion } from "../../lib/intake/types";

/** Where the interview is begun from. */
export interface InterviewStart {
  /** A question to begin with; the usual order when null. */
  ask: string | null;
  /** Going back through every question still open: "start", or when that began. */
  again: string | null;
}

/** Pure: the interview an address asks for ("?interview=1"); null when it asks for none. */
export function interviewAsked(
  query: Readonly<Record<string, string | string[] | undefined>>,
): InterviewStart | null {
  const one = (key: string) => [query[key]].flat()[0] || null;
  if (one("interview") !== "1") return null;
  return { ask: one("ask"), again: one("again") };
}

/** Pure: the read that begins it there; null when the usual order will do. */
export function openingRead({ ask, again }: InterviewStart): string | null {
  const q = new URLSearchParams({ ...(ask ? { ask } : {}), ...(again ? { again } : {}) });
  return q.toString() === "" ? null : `/api/intake?${q}`;
}

/**
 * How a question is answered in the conversation:
 *   "choice"  one of its options is pressed (a yes or no among them)
 *   "many"    several options are picked, then Next
 *   "words"   a sentence or a name is typed
 *   "figure"  a number is typed
 *   "amount"  an amount of money is typed, in the business's currency
 *   "date"    a date is typed the way the person writes it ("dec 23", "2026 december")
 *   "rows"    a table: one row at a time, one field of it at a time
 *   "file"    files, dropped or chosen (components/intake/FileUpload)
 *   "form"    a kind of question this conversation has no way to take yet:
 *             Lex gives the way to it on the form
 */
export type AnswerKind =
  "choice" | "many" | "words" | "figure" | "amount" | "date" | "rows" | "file" | "form";

export function answerKind(question: Pick<IntakeQuestion, "input_type">): AnswerKind {
  switch (question.input_type) {
    case "single_select":
    case "boolean":
      return "choice";
    case "multi_select":
      return "many";
    case "text":
    case "long_text":
      return "words";
    case "number":
      return "figure";
    case "money":
      return "amount";
    case "date":
      return "date";
    case "entity_list":
      return "rows";
    case "file":
      return "file";
    default:
      return "form";
  }
}

export interface Choice {
  id: string;
  label: string;
  /** What the interview's endpoint takes for this choice. */
  wire: unknown;
}

/** The buttons of a question that is answered by pressing: its options, or Yes and No. */
export function choicesOf(
  question: Pick<IntakeQuestion, "input_type" | "options">,
  words: { yes: string; no: string },
): Choice[] {
  if (question.input_type === "boolean") {
    return [
      { id: "yes", label: words.yes, wire: true },
      { id: "no", label: words.no, wire: false },
    ];
  }
  return question.options.map((o) => ({ id: o.code, label: o.label, wire: o.code }));
}

export type Typed =
  | {
      ok: true;
      action: AnswerAction;
      /** The other dates the same figures could mean: shown before it is sent. */
      others?: string[];
    }
  /** Nothing was typed. */
  | { ok: false; reason: "empty" }
  /** Not a number at all. */
  | { ok: false; reason: "unreadable" }
  /** "1.200": twelve hundred, or one point two? Never guessed (lib/intake/amount-input). */
  | { ok: false; reason: "unclear" }
  /** A month, for a question that asks for the day. */
  | { ok: false; reason: "needs_day" }
  /** "Not sure", typed: the same answer as the button (rule 5). */
  | { ok: false; reason: "unknown" };

/** Whose box it is: what a figure or a date in it is read by. */
export interface BoxContext {
  /** The amount's own currency; null for anything else. */
  currency: string | null;
  locale: AppLocale;
  precision?: "month" | "day" | undefined;
  /** "Not sure" in a text box is that answer here. A row's first field takes its words as they are. */
  takesUnknown?: boolean;
  /** The person's own day; this device's when left out. */
  today?: string;
}

/**
 * Pure: what was typed, as the answer the interview's endpoint takes. Money
 * stays a decimal the server turns into minor units with the business's
 * currency (rule 1); a figure that can be read two ways is not guessed. A
 * date is as precise as it was typed (TASKS-TEDI 43). What none of this can
 * read is "unreadable", and the box has it read (TASKS-TEDI 45).
 */
export function typedAnswer(
  kind: AnswerKind,
  raw: string,
  box: BoxContext = { currency: null, locale: "en" },
): Typed {
  const text = raw.trim();
  if (text === "") return { ok: false, reason: "empty" };
  if (kind === "words") {
    return box.takesUnknown && saysUnknown(text)
      ? { ok: false, reason: "unknown" }
      : { ok: true, action: { kind: "value", wire: text } };
  }
  if (kind !== "figure" && kind !== "amount" && kind !== "date") {
    return { ok: false, reason: "unreadable" };
  }
  if (saysUnknown(text)) return { ok: false, reason: "unknown" };
  if (kind === "date") {
    const { locale, precision, today = localToday() } = box;
    const date = readTypedDate(text, { today, locale, precision });
    if (date.kind === "value") {
      const action: AnswerAction = { kind: "value", wire: date.date };
      return date.others.length > 0
        ? { ok: true, action, others: date.others }
        : { ok: true, action };
    }
    return { ok: false, reason: date.kind };
  }
  const read = readBoxFigure(text, kind === "amount" ? box.currency : null, box.locale);
  if (read.kind === "empty") return { ok: false, reason: "empty" };
  if (read.kind === "ambiguous") return { ok: false, reason: "unclear" };
  if (read.kind === "unreadable") return { ok: false, reason: "unreadable" };
  const n = Number(read.decimal);
  if (!Number.isFinite(n)) return { ok: false, reason: "unreadable" };
  return {
    ok: true,
    action: { kind: "value", wire: kind === "amount" ? { amount_major: n } : n },
  };
}

/**
 * Pure: a choice with the person's own words (TASKS-TEDI 100) as its answer
 * goes and as the conversation keeps it: among the options where several can be
 * picked, in place of one where only one can.
 */
export function withOwnWords(
  several: boolean,
  choices: readonly Choice[],
  ids: readonly string[],
  words: string | null,
): { wire: unknown; said: string } {
  // "Other" said in words is the words alone.
  const picked = choices.filter(
    (c) => ids.includes(c.id) && (words === null || c.id !== OTHER_CODE),
  );
  if (!several && words !== null) return { wire: ownAnswer(words), said: words };
  if (!several) return { wire: picked[0]?.wire, said: picked[0]?.label ?? "" };
  return {
    wire: [...picked.map((c) => c.wire), ...(words === null ? [] : [ownAnswer(words)])],
    said: [...picked.map((c) => c.label), ...(words === null ? [] : [words])].join(", "),
  };
}

/** One exchange of the interview, as the conversation shows it afterwards. */
export interface Exchange {
  id: string;
  prompt: string;
  /** The answer in words: the option's label, what was typed, or that it was skipped. */
  answer: string;
  /** Whether it holds an answer to change. A skip has none: it is answered now (TASKS-TEDI 46). */
  answered: boolean;
}

/** An exchange as the conversation keeps it. */
export interface Kept extends Exchange {
  n: number;
  /** The table a row's field belongs to. */
  of?: string;
  /** A list whose rows stay: its fields are answered one by one, the list is not taken back. */
  stays?: boolean;
}

/** Pure: a question and what was said to it. One field of a saved row stays tied to its table. */
export function exchangeOf(
  question: Pick<IntakeQuestion, "id" | "prompt" | "row_field">,
  answer: string,
  answered: boolean,
): Exchange & { of?: string } {
  const { id, prompt, row_field } = question;
  return { id, prompt, answer, answered, ...(row_field ? { of: row_field.question_id } : {}) };
}

/** Pure: an answer taken back leaves the list, and so does what was left out of a table built anew. */
export const withoutTakenBack = (past: readonly Kept[], x: Kept): Kept[] =>
  past.filter((e) => e.n !== x.n && e.of !== x.id);

/* ── a table of rows, built in the conversation ── */

/** As many rows as the form's own table takes. */
export const ROWS_MAX = 20;

/**
 * How one field of a row is answered. The same kinds as a question, less the
 * ones a row cannot hold here: a date in a row is typed, as on the form, and
 * a table or a file inside a row is not asked.
 */
export function fieldKind(field: Pick<EntityField, "input_type">): AnswerKind | null {
  switch (field.input_type) {
    case "date":
      return "words";
    case "entity_list":
    case "file":
      return null;
    default:
      return answerKind(field);
  }
}

/** The fields of a table's row in the order they are asked. */
export interface RowsPlan {
  /** The field a row cannot do without: the first one, as on the form. */
  anchor: EntityField;
  /** Asked for every row, the anchor first. */
  core: EntityField[];
  /** Asked only when the owner wants to add detail to a row. */
  rest: EntityField[];
}

/** Pure: the plan for a table's rows, or null when it has no field that can be asked. */
export function rowsPlan(fields: readonly EntityField[]): RowsPlan | null {
  const askable = fields.filter((f) => fieldKind(f) !== null);
  const core = askable.filter((f) => f.priority === "core");
  const anchor = core[0] ?? askable[0];
  if (!anchor) return null;
  return {
    anchor,
    core: core.length > 0 ? core : [anchor],
    rest: askable.filter((f) => f.priority !== "core" && f !== anchor),
  };
}

export interface RowsDraft {
  /** The finished rows, each as the endpoint takes it. */
  rows: Record<string, unknown>[];
  /** The row being built or given its detail; null between rows. */
  current: Record<string, unknown> | null;
  /** The key of the field being asked; null between rows. */
  asking: string | null;
  /** The finished row `current` is the detail of; null while a new row is built. */
  editing: number | null;
  /** Whether the last row has been given its detail already. */
  detailed: boolean;
  /** Only the field being asked is asked, then the row is finished again. */
  once?: boolean;
  /** What stands in the box for the person's own words, not sent yet (TASKS-TEDI 153). */
  written?: string;
}

/** Pure: a table before anything is said: the first row's first field is asked. */
export function startRows(plan: RowsPlan): RowsDraft {
  return { rows: [], current: {}, asking: plan.anchor.key, editing: null, detailed: false };
}

/** Pure: whether anything was said for the table yet. */
export const begun = (draft: RowsDraft): boolean =>
  draft.rows.length > 0 || Object.keys(draft.current ?? {}).length > 0;

/**
 * Pure: the draft after the field being asked was answered or left without a
 * value (`wire` is then its gap, lib/intake/basis gapCell, and goes with the
 * row: TASKS-TEDI 46). The next field of the same pass is asked; after the
 * last one the row is finished and nothing is asked until the owner says
 * what next (another row, detail for this one, or that is all).
 */
export function fieldAnswered(draft: RowsDraft, plan: RowsPlan, wire: unknown): RowsDraft {
  if (draft.current === null || draft.asking === null) return draft;
  const current = { ...draft.current, [draft.asking]: wire };
  const pass = draft.editing === null ? plan.core : plan.rest;
  const next = draft.once ? undefined : pass[pass.findIndex((f) => f.key === draft.asking) + 1];
  if (next) return { ...draft, current, asking: next.key };
  if (draft.editing !== null) {
    const at = draft.editing;
    return {
      rows: draft.rows.map((r, i) => (i === at ? current : r)),
      current: null,
      asking: null,
      editing: null,
      detailed: draft.once ? draft.detailed : true,
    };
  }
  // A row with no first field is no row: the form does not send one either.
  const first = current[plan.anchor.key];
  const named = first !== undefined && gapOfCell(first) === null;
  return {
    rows: named ? [...draft.rows, current] : draft.rows,
    current: null,
    asking: null,
    editing: null,
    detailed: false,
  };
}

/** Pure: another row is started, while the table has room for one. */
export function anotherRow(draft: RowsDraft, plan: RowsPlan): RowsDraft {
  if (draft.current !== null || draft.rows.length >= ROWS_MAX) return draft;
  return { ...draft, current: {}, asking: plan.anchor.key, editing: null };
}

/**
 * Pure: a row that was started and not wanted after all is dropped, and the
 * rows already finished stay as they are (TASKS-TEDI 47). The table's first
 * row has nothing to go back to: the question itself is skipped instead.
 */
export function withoutNewRow(draft: RowsDraft): RowsDraft {
  if (draft.current === null || draft.editing !== null || draft.rows.length === 0) return draft;
  return { ...draft, current: null, asking: null };
}

/** Pure: the last row is given its detail: the fields that are not asked for every row. */
export function rowDetail(draft: RowsDraft, plan: RowsPlan): RowsDraft {
  const at = draft.rows.length - 1;
  const first = plan.rest[0];
  const row = draft.rows[at];
  if (draft.current !== null || !row || !first) return draft;
  return { ...draft, current: { ...row }, asking: first.key, editing: at };
}

/** Pure: one field of a finished row is asked again, whatever it holds. */
export function askAgain(draft: RowsDraft, index: number, key: string): RowsDraft {
  const row = draft.rows[index];
  if (draft.current !== null || !row) return draft;
  return { ...draft, current: { ...row }, asking: key, editing: index, once: true };
}

/** Pure: the fields of a row the person gave no value, in the table's own order. */
export function rowGaps(
  fields: readonly EntityField[],
  row: Readonly<Record<string, unknown>>,
): { field: EntityField; gap: CellGap }[] {
  return fields.flatMap((field) => {
    const gap = gapOfCell(row[field.key]);
    return gap === null ? [] : [{ field, gap }];
  });
}

/** Pure: a finished row taken out again. With none left, the first row is asked for anew. */
export function withoutRow(draft: RowsDraft, plan: RowsPlan, index: number): RowsDraft {
  if (draft.current !== null || index < 0 || index >= draft.rows.length) return draft;
  const rows = draft.rows.filter((_, i) => i !== index);
  return rows.length === 0 ? startRows(plan) : { ...draft, rows, detailed: false };
}

/** How a row's values are said. Figures are formatted by the screen, in the reader's language. */
export interface RowSay {
  yes: string;
  no: string;
  money: (major: number, currency: string) => string;
  figure: (n: number) => string;
}

/**
 * Pure: a row in words, one entry per field that holds a value, in the
 * table's own order. A code is said by its option's label.
 */
export function rowWords(
  fields: readonly EntityField[],
  row: Readonly<Record<string, unknown>>,
  say: RowSay,
): string[] {
  const out: string[] = [];
  for (const f of fields) {
    const v = readCell(row[f.key]).wire;
    if (v === undefined || v === null || v === "") continue;
    const label = (code: unknown): string =>
      ownWordsIn(code) ?? f.options.find((o) => o.code === code)?.label ?? String(code);
    if (Array.isArray(v)) {
      if (v.length > 0) out.push(v.map(label).join(", "));
    } else if (typeof v === "boolean") out.push(v ? say.yes : say.no);
    else if (typeof v === "number") out.push(say.figure(v));
    else if (typeof v === "object" && "amount_major" in v) {
      const amount = v as { amount_major: unknown; currency?: string };
      out.push(say.money(Number(amount.amount_major), amount.currency ?? f.currency));
    } else out.push(f.options.length > 0 ? label(v) : String(v));
  }
  return out;
}

/* ── asking for the interview in words ── */

const DO = String.raw`(?:do|start|begin|continue|resume|finish|take)`;
const IT = String.raw`(?:the|my|our|this|that)\s+interview`;

/** Words that plainly ask for the interview. English, like the change catalogue's cues. */
const ASKS: readonly RegExp[] = [
  new RegExp(
    String.raw`^(?:please\s+|ok(?:ay)?[,\s]+|yes[,\s]+)?(?:let'?s|let us)\s+${DO}\s+${IT}\b`,
  ),
  new RegExp(String.raw`^(?:please\s+|ok(?:ay)?[,\s]+|yes[,\s]+)?${DO}\s+${IT}\b`),
  new RegExp(String.raw`^(?:can|could|will|would)\s+(?:you|we)\s+(?:please\s+)?${DO}\s+${IT}\b`),
  new RegExp(String.raw`^i(?:'d| would)?\s+(?:like|want)\s+to\s+${DO}\s+${IT}\b`),
  /^(?:please\s+)?interview me\b/,
  /^(?:please\s+)?ask me (?:the|your|those|my)\s+(?:interview\s+)?questions\b/,
];

/** Said about another time or another place: not a request to begin here and now. */
const NOT_NOW =
  /\b(later|tomorrow|another (?:time|day)|not now|next week|on the form|in the form)\b/;

/**
 * Pure: whether these words plainly ask for the interview, here and now.
 * Deterministic and English only, as the change catalogue's cues are
 * (lib/assistant/catalogue.ts): what it does not recognise goes to Lex like
 * any other message, and his reply offers the same thing as a button. A
 * question about the interview ("how long does it take?") is never a request.
 */
export function asksForInterview(text: string): boolean {
  const said = text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[’‘]/g, "'");
  if (said === "" || said.length > 120) return false;
  if (NOT_NOW.test(said)) return false;
  return ASKS.some((cue) => cue.test(said));
}
