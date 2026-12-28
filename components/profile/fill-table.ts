// Pure: how "Details still missing" lays a saved row's never-recorded
// fields out as a table (the canvas design the owner approved on
// 2026-12-21). Rows are grouped by their list (products, suppliers,
// competitors, channels); each group's columns are the fields any of its
// rows still lacks: the ones that name a row first (TASKS-TEDI 127), then
// figures, then in the order the bank asks them.

import { displayDecimals } from "../../lib/core/currency-table";
import type { Money } from "../../lib/core/money";
import { parseAmountMinor } from "../../lib/core/money";
import { fillRowName } from "../../lib/intake/fill-fields";
import { amountWire, readFigure } from "../../lib/intake/row-currency";
import { namingFieldsOf, type UnnamedRow } from "../../lib/intake/unnamed-row";
import type { MarginReading } from "../../lib/profile/margin";
import { MARGIN_FIELD, marginPercent } from "../../lib/profile/margin";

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
  /** What it is called until it has a name (lib/intake/unnamed-row). */
  unnamed?: UnnamedRow | null;
  fields: FillableField[];
  /** A competitor ScaleX is still looking up (D109): its site facts are never asked. */
  looking_up: boolean;
  /** A product's recorded price, which turns a margin in money into %. */
  price?: Money | null;
  /** A cost's category code, which picks the example its name box shows. */
  category?: string | null;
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

/** "(%)" at a question's end, in Latin or full-width brackets (Chinese). */
const PERCENT_TAIL = /\s*[(（]\s*%\s*[)）]\s*$/;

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
    // What names a row, then figures: a column keeps its place when a save fills some rows' gaps.
    const naming = namingFieldsOf(k);
    const names = naming.flatMap((key) => g.columns.filter((c) => c.key === key));
    const rest = g.columns.filter((c) => !naming.includes(c.key));
    const columns = [...names, ...rest.filter((c) => c.numeric), ...rest.filter((c) => !c.numeric)];
    return [{ ...g, columns }];
  });
}

/** The box that names a row, when it has no name: the first one it still lacks. */
export function namingFieldOf(row: Pick<FillableRow, "entity" | "name" | "fields">) {
  if (row.name !== null) return null;
  const naming = namingFieldsOf(row.entity.slice(0, Math.max(0, row.entity.indexOf("."))));
  for (const key of naming) {
    const field = row.fields.find((f) => f.key === key);
    if (field) return field;
  }
  return null;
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

/**
 * Pure: what stands at the head of a row. One with no name takes the name
 * being typed in its own box; until then it says what it is and which one.
 */
export function rowTitle(
  row: Pick<FillableRow, "entity" | "name" | "unnamed" | "fields">,
  detail: string | null,
  values: Readonly<Record<string, string>>,
): { lead: string; rest: string | null } {
  if (row.name !== null) return splitRowName(row.name, detail);
  const typed = fillRowName(row.fields, (key) => values[fieldId(row, { key })] ?? null);
  if (typed !== null) return splitRowName(typed);
  return { lead: row.unnamed?.called ?? "", rest: row.unnamed?.detail ?? null };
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

/**
 * Pure: the row errors left once the box `id` changed. A new price, currency
 * or reading of it also answers what a margin in money was refused for
 * (`ofPrice`); a margin that could not be read at all still can't be.
 */
export function errorsAfter<E extends { ofPrice?: boolean }>(
  errors: Readonly<Record<string, E>>,
  id: string,
): Record<string, E> {
  const next = { ...errors };
  delete next[id];
  if (id.endsWith(".price")) {
    const margin = id.replace(/price$/, MARGIN_FIELD);
    if (next[margin]?.ofPrice) delete next[margin];
  }
  return next;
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

/* ── an example in every box (TASKS-TEDI 60) ── */

/**
 * The figure each number box shows as its example. An amount is in a
 * currency priced like the euro; in one written without decimals (HUF,
 * JPY) it reads a hundred times that, so it stays a believable price.
 */
const EXAMPLE_FIGURES: Readonly<Record<string, number>> = {
  "offers.price": 45,
  "offers.cost_to_deliver": 18,
  "offers.margin_stated": 60,
  "offers.volume_period": 120,
  "costs.amount": 60,
  "costs.share_of_sale": 2.9,
  "suppliers.purchase_price": 12,
  "suppliers.moq": 50,
  "suppliers.lead_time_days": 14,
  "channels.monthly_sales": 40,
  "channels.revenue_monthly": 900,
  "channels.cost_monthly": 150,
  "channels.monthly_leads": 25,
  "channels.conversion_rate": 2.5,
};
/** A margin of 60% on the example price, as money. */
const EXAMPLE_MARGIN_AMOUNT = 27;

export type FillExample =
  /** A number for the reader's own formatter. */
  | { kind: "figure"; value: number }
  /** A key under factsheet.fill.example. */
  | { kind: "words"; key: string };

/** Written without decimals: its amounts run to hundreds and thousands. */
function wholeAmounts(currency: string): boolean {
  try {
    return displayDecimals(currency) === 0;
  } catch {
    return false;
  }
}

/**
 * Pure: the example a typed box shows, by its list and field; a cost's name
 * by its category ("Facebook ads" for marketing). Null for a choice, which
 * says "Choose…", and for a field with no example.
 */
export function exampleOf(
  group: FillGroupKey,
  field: Pick<FillableField, "key" | "input_type">,
  row: { category: string | null; currency: string; marginInMoney: boolean },
): FillExample | null {
  if (field.input_type === "number" || field.input_type === "money") {
    const inMoney = field.key === MARGIN_FIELD && row.marginInMoney;
    const base = inMoney ? EXAMPLE_MARGIN_AMOUNT : EXAMPLE_FIGURES[`${group}.${field.key}`];
    if (base === undefined) return null;
    const amount = field.input_type === "money" || inMoney;
    return { kind: "figure", value: amount && wholeAmounts(row.currency) ? base * 100 : base };
  }
  if (field.input_type !== "text" && field.input_type !== "long_text") return null;
  return {
    kind: "words",
    key: group === "costs" ? `costs.${row.category ?? "other"}` : `${group}.${field.key}`,
  };
}

/* ── a margin in % or in money (TASKS-TEDI 59) ── */

/** The choice that means "in %", beside the currency code that means "in money". */
export const PERCENT = "%";

/** What the row's boxes hold so far, by field id. */
export interface Typed {
  values: Readonly<Record<string, string>>;
  picks: Readonly<Record<string, string>>;
  currencies: Readonly<Record<string, string>>;
}

/** Whether a margin box is being filled in money: anything but "%" was picked. */
export function marginInMoney(id: string, typed: Pick<Typed, "currencies">): boolean {
  return (typed.currencies[id] ?? PERCENT) !== PERCENT;
}

/** The amount a money box holds, when it reads one way only (or the reading was picked). */
function amountIn(raw: string, picked: string | null, currency: string): Money | null {
  if (raw.trim() === "") return null;
  const wire = fillWire("money", raw, picked, { picked: currency, reporting: "" });
  if (wire.kind !== "send") return null;
  const { amount_major } = wire.value as { amount_major: string };
  const read = parseAmountMinor(amount_major, currency, "dot_decimal");
  return read.ok ? { amount_minor: read.minor, currency } : null;
}

/** The row's price: the recorded one, else the one being typed beside it. Null when there is none. */
export function rowPrice(row: FillableRow, typed: Typed): Money | null {
  if (row.price) return row.price;
  const field = row.fields.find((f) => f.key === "price");
  if (!field) return null;
  const id = fieldId(row, field);
  const currency = typed.currencies[id] ?? field.currency;
  return amountIn(typed.values[id] ?? "", typed.picks[id] ?? null, currency);
}

/** A margin in money is in the price's own currency; with no price yet, the one the price box is set to. */
export function marginCurrency(
  row: FillableRow,
  field: Pick<FillableField, "currency">,
  typed: Typed,
): string {
  const price = row.fields.find((f) => f.key === "price");
  return (
    row.price?.currency ??
    (price ? typed.currencies[fieldId(row, price)] : undefined) ??
    field.currency
  );
}

/**
 * What a margin in money comes to as % of the price, or what stops it. Null
 * while there is nothing to say: it is in %, or no amount is typed yet and
 * the price is there.
 */
export function marginPreview(
  row: FillableRow,
  field: FillableField,
  typed: Typed,
): MarginReading | null {
  const id = fieldId(row, field);
  if (field.key !== MARGIN_FIELD || !marginInMoney(id, typed)) return null;
  const price = rowPrice(row, typed);
  if (price === null) return { ok: false, problem: "no_price" };
  const margin = amountIn(
    typed.values[id] ?? "",
    typed.picks[id] ?? null,
    marginCurrency(row, field, typed),
  );
  return margin === null ? null : marginPercent(margin, price);
}
