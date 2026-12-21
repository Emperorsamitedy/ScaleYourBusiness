// Pure: how "Details still missing" lays a saved row's never-recorded
// fields out as a table (the canvas design the owner approved on
// 2026-12-21). Rows are grouped by their list (products, suppliers,
// competitors, channels); each group's columns are the fields any of its
// rows still lacks: figures first, then in the order the bank asks them.

import { amountWire, readFigure } from "../../lib/intake/row-currency";

export interface FillableField {
  key: string;
  prompt: string;
  input_type: string;
  options: { code: string; label: string }[];
  currency: string;
}

export interface FillableRow {
  /** "offers.<id>": the list's prefix, a dot, the row's id. */
  entity: string;
  question_id: string;
  name: string | null;
  fields: FillableField[];
  /** A competitor ScaleX is still looking up (D109): its site facts are never asked. */
  looking_up: boolean;
}

/** The lists a field can be filled on, in the order their groups are shown (FILL_SPINES). */
export const FILL_GROUPS = ["offers", "costs", "suppliers", "competitors", "channels"] as const;
export type FillGroupKey = (typeof FILL_GROUPS)[number];

export interface FillColumn {
  key: string;
  /** The field's question with a trailing "(%)" taken off: the box carries the unit. */
  label: string;
  unit: "percent" | "money" | null;
  /** A figure: a narrow box, so figures line up from one group to the next. */
  numeric: boolean;
  currency: string;
}

export interface FillGroup {
  key: FillGroupKey;
  rows: FillableRow[];
  columns: FillColumn[];
  /** How many fields the group still lacks. */
  count: number;
}

/** The input's id for one field of one row; also the key its typed value is kept under. */
export function fieldId(
  row: Pick<FillableRow, "entity">,
  field: Pick<FillableField, "key">,
): string {
  return `${row.entity}.${field.key}`;
}

const PERCENT_TAIL = /\s*\(\s*%\s*\)\s*$/;

/** A column from a field: its unit read from its type, or from a "(%)" at the end of its question. */
export function columnOf(field: FillableField): FillColumn {
  const percent = PERCENT_TAIL.test(field.prompt);
  return {
    key: field.key,
    label: percent ? field.prompt.replace(PERCENT_TAIL, "") : field.prompt,
    unit: field.input_type === "money" ? "money" : percent ? "percent" : null,
    numeric: field.input_type === "number" || field.input_type === "money",
    currency: field.currency,
  };
}

function groupKeyOf(entity: string): FillGroupKey | null {
  const prefix = entity.slice(0, Math.max(0, entity.indexOf(".")));
  return (FILL_GROUPS as readonly string[]).includes(prefix) ? (prefix as FillGroupKey) : null;
}

/**
 * The table's groups. A row with nothing left to type (a competitor that is
 * only being looked up) is left out: the look-up has its own line.
 */
export function groupFillRows(rows: readonly FillableRow[]): FillGroup[] {
  const groups = new Map<FillGroupKey, FillGroup>();
  for (const row of rows) {
    if (row.fields.length === 0) continue;
    const key = groupKeyOf(row.entity);
    if (key === null) continue;
    let group = groups.get(key);
    if (!group) {
      group = { key, rows: [], columns: [], count: 0 };
      groups.set(key, group);
    }
    group.rows.push(row);
    group.count += row.fields.length;
    // Every row lists its gaps in the bank's order: a new one goes right after the one before it.
    let at = 0;
    for (const field of row.fields) {
      const found = group.columns.findIndex((c) => c.key === field.key);
      if (found === -1) group.columns.splice(at, 0, columnOf(field));
      at = (found === -1 ? at : found) + 1;
    }
  }
  return FILL_GROUPS.flatMap((k) => {
    const g = groups.get(k);
    if (!g) return [];
    // Figures first, so a column keeps its place when a save fills some rows' gaps.
    const columns = [...g.columns.filter((c) => c.numeric), ...g.columns.filter((c) => !c.numeric)];
    return [{ ...g, columns }];
  });
}

/** How many fields the rows still lack, in all. */
export function missingCount(rows: readonly FillableRow[]): number {
  return rows.reduce((sum, r) => sum + r.fields.length, 0);
}

/** A row's name split at its first ": ", so "Cat-Eye: Motion Sensor Light Bar" reads as name and kind. */
export function splitRowName(
  name: string,
  /** What tells it from another of the same name (model.ts entityDetails): "2", "China". */
  detail: string | null = null,
): { lead: string; rest: string | null } {
  const at = name.indexOf(": ");
  const split = at > 0 && at + 2 < name.length;
  const tag = detail !== null && !name.includes(detail) ? `(${detail})` : null;
  const rest = [split ? name.slice(at + 2) : null, tag].filter((p) => p !== null).join(" ");
  return { lead: split ? name.slice(0, at) : name, rest: rest === "" ? null : rest };
}

/** The ids of fields with something typed in them that are still on the table. */
export function editedIds(
  rows: readonly FillableRow[],
  values: Readonly<Record<string, string>>,
): string[] {
  const out: string[] = [];
  for (const row of rows) {
    for (const field of row.fields) {
      const id = fieldId(row, field);
      if ((values[id] ?? "").trim() !== "") out.push(id);
    }
  }
  return out;
}

/** More columns than this don't fit beside the name: each box then carries its own name instead. */
export const MAX_LEDGER_COLUMNS = 3;

/**
 * The ledger's grid tracks: the name, a column per field, the status. The
 * name and every figure have one width in all groups, so they line up down
 * the page; text takes what is left, or the status does when all are figures.
 */
export function fillTracks(columns: readonly FillColumn[]): string {
  const text = columns.some((c) => !c.numeric);
  return [
    "28%",
    ...columns.map((c) => (c.numeric ? "168px" : "minmax(0, 1fr)")),
    text ? "88px" : "minmax(88px, 1fr)",
  ].join(" ");
}

/** What a typed value goes to the server as, or why it can't yet. */
export type FillWire =
  | { kind: "send"; value: unknown }
  /** "1.200" reads two ways: the person says which (never guessed). */
  | { kind: "which"; grouped: string; decimal: string }
  | { kind: "unreadable" };

/**
 * Pure: a typed value in the shape /api/intake/fill coerces. A figure goes
 * as a number and an amount as its exact decimal, through the interview's
 * own reader; until 2026-12-21 both went as text and were always refused.
 * A figure with letters or signs ("450k", "€500") is unreadable, never
 * read without them; an amount carries the currency picked beside it,
 * when that isn't the reporting one (rule 1, S5).
 */
export function fillWire(
  inputType: string,
  raw: string,
  picked: string | null = null,
  currency: { picked: string | null; reporting: string } | null = null,
): FillWire {
  if (inputType === "boolean") return { kind: "send", value: raw === "true" };
  if (inputType !== "number" && inputType !== "money") return { kind: "send", value: raw.trim() };
  const reading = readFigure(inputType, raw);
  let decimal: string;
  if (reading.kind === "value") decimal = reading.decimal;
  else if (reading.kind === "ambiguous") {
    if (picked !== reading.grouped && picked !== reading.decimal) {
      return { kind: "which", grouped: reading.grouped, decimal: reading.decimal };
    }
    decimal = picked;
  } else return { kind: "unreadable" };
  return {
    kind: "send",
    value:
      inputType === "money"
        ? amountWire(decimal, currency?.picked ?? null, currency?.reporting ?? "")
        : Number(decimal),
  };
}
