// The accountant export — idea 49 (2026-10-26). The business's money facts
// for whoever keeps its books: one row per CURRENT fact, and a second file
// of the superseded history (rule 3 — the old figures are kept, so they can
// be handed over too). The rows are read here; money-download.ts makes the
// Excel or PDF document of them (TASKS-TEDI 129, instead of a CSV).
//
// What counts as a money fact is read from data, never from a list in
// code (rule 4): a value that IS money (integer minor units + currency,
// rule 1), or a field the current bank asks for as money — so a revenue
// the owner said they don't know still has its row, "unknown", because
// a gap is a finding (rule 5). Entity fields count the same way: the
// bank's entity schemas say which of an offer's fields are money.
//
// Amounts stay integer minor units with their currency (rule 1) — no
// float anywhere. Inferred figures carry their derived_from and formula
// (rule 6).
//
// Only the business's own facts: field_records hold no customer contacts
// (those live in the CRM tables, which this module never reads), and every
// query is scoped by the account AND the profile.

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "../../db";
import {
  bankEntitySchemas,
  bankQuestions,
  bankVersions,
  businessProfiles,
  fieldRecords,
} from "../../db/schema";
import { keyWords } from "../../components/report/figures";
import type { FactWords } from "../bank/fact-words";
import { displaySourceKind } from "../connectors/measured";
import type { Money } from "../core/money";
import { isIsoCurrency, money } from "../core/money";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import type { Tr } from "../i18n/tr";
import { fillRowName } from "../intake/fill-fields";
import { namingFieldsOf, numbered, unnamedKind } from "../intake/unnamed-row";
import { displayValue, sourceDetail } from "./factsheet";

/** Hard cap per file: the export is a record, and a runaway profile must not stream forever. */
export const EXPORT_ROW_CAP = 5_000;

/* ── what is money: read from the bank ── */

export interface MoneyKeys {
  /** Scalar field keys the bank asks for as money ("revenue.monthly_revenue"). */
  scalar: ReadonlySet<string>;
  /** Entity field names the bank's schemas type as money ("price", "amount"). */
  entityFields: ReadonlySet<string>;
}

const ENTITY_KEY =
  /^[a-z_]+\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.([a-z_]+)$/;

/** Pure: a stored value that is Money — a safe integer of minor units and an ISO currency. */
export function isMoneyValue(v: unknown): v is Money {
  if (typeof v !== "object" || v === null) return false;
  const o = v as { amount_minor?: unknown; currency?: unknown };
  return (
    typeof o.amount_minor === "number" &&
    Number.isSafeInteger(o.amount_minor) &&
    typeof o.currency === "string" &&
    isIsoCurrency(o.currency)
  );
}

/** Pure: whether a fact belongs in the money export. */
export function isMoneyFact(key: string, value: unknown, keys: MoneyKeys): boolean {
  if (isMoneyValue(value)) return true;
  if (keys.scalar.has(key)) return true;
  const entity = ENTITY_KEY.exec(key);
  return entity !== null && keys.entityFields.has(entity[1] ?? "");
}

const inputType = (input: unknown): unknown =>
  typeof input === "object" && input !== null ? (input as { type?: unknown }).type : undefined;

/** The money keys, from the CURRENT bank. */
export async function moneyKeysFromBank(): Promise<MoneyKeys> {
  const [bank] = await db
    .select({ version: bankVersions.version })
    .from(bankVersions)
    .where(eq(bankVersions.is_current, true));
  const scalar = new Set<string>();
  const entityFields = new Set<string>();
  if (!bank) return { scalar, entityFields };
  const [questions, schemas] = await Promise.all([
    db
      .select({
        writes_to: bankQuestions.writes_to,
        input: bankQuestions.input,
      })
      .from(bankQuestions)
      .where(eq(bankQuestions.bank_version, bank.version)),
    db
      .select({ fields: bankEntitySchemas.fields })
      .from(bankEntitySchemas)
      .where(eq(bankEntitySchemas.bank_version, bank.version)),
  ]);
  for (const q of questions) {
    if (inputType(q.input) === "money") scalar.add(q.writes_to);
  }
  for (const s of schemas) {
    for (const f of (s.fields as { key?: unknown; input?: unknown }[] | null) ?? []) {
      if (typeof f.key === "string" && inputType(f.input) === "money") entityFields.add(f.key);
    }
  }
  return { scalar, entityFields };
}

/* ── the rows ── */

export interface MoneyExportRow {
  field: string;
  /** The field in words, or the entity it belongs to ("Szörp 0.5L · price"). */
  label: string;
  /** Null when the fact holds no amount. */
  money: Money | null;
  /** What the fact says when it holds something other than an amount; null otherwise. */
  other: string | null;
  status: string;
  source: string;
  /** Question id, URL, or the formula — whatever the source names. */
  source_detail: string | null;
  confidence: number;
  /** The fact's note as stored: an estimate says so in it, a measurement its arithmetic. */
  note: string | null;
  observed_at: string;
  recorded_at: string;
  /** Inferred facts only (rule 6): the facts it was worked out from, in words. */
  derived_from: string[];
  /** Inferred facts only: the method / formula. */
  formula: string | null;
  /** History file only: when a newer record replaced this one. */
  superseded_at?: string;
}

export interface StoredFact {
  field_key: string;
  value: unknown;
  status: string;
  confidence: string;
  note: string | null;
  source: unknown;
  observed_at: string;
  recorded_at: string;
  superseded_at: string | null;
}

/** Pure: one stored record as an export row; `labelOf` words a field key. */
export function toExportRow(
  fact: StoredFact,
  labelOf: (key: string) => string,
  withSuperseded: boolean,
): MoneyExportRow {
  const src = (typeof fact.source === "object" && fact.source !== null ? fact.source : {}) as {
    kind?: unknown;
    derived_from?: unknown;
    method?: unknown;
  };
  const inferred = src.kind === "inferred";
  const amount = isMoneyValue(fact.value)
    ? money(fact.value.amount_minor, fact.value.currency)
    : null;
  return {
    field: fact.field_key,
    label: labelOf(fact.field_key),
    money: amount,
    other: amount ? null : displayValue(fact.value),
    status: fact.status,
    source: displaySourceKind(fact.source),
    source_detail: sourceDetail(fact.source),
    confidence: Number(fact.confidence),
    note: fact.note,
    observed_at: isoInstant(fact.observed_at),
    recorded_at: isoInstant(fact.recorded_at),
    derived_from:
      inferred && Array.isArray(src.derived_from)
        ? src.derived_from.filter((d): d is string => typeof d === "string").map(labelOf)
        : [],
    formula: inferred && typeof src.method === "string" ? src.method : null,
    ...(withSuperseded ? { superseded_at: isoInstant(fact.superseded_at) } : {}),
  };
}

/* ── the read ── */

export type ExportPart = "current" | "history";

/**
 * The money facts of ONE business, as rows. Scoped by account AND profile:
 * the join refuses a profile id that isn't this account's, so a mismatched
 * pair reads nothing rather than someone else's books.
 */
export async function moneyExportRows(args: {
  accountId: string;
  profileId: string;
  part: ExportPart;
  /** L-6: the bank's words in the reader's language, for the label column. English when absent. */
  words?: FactWords;
  locale?: AppLocale;
}): Promise<MoneyExportRow[]> {
  const keys = await moneyKeysFromBank();
  const scope = and(
    eq(fieldRecords.profile_id, args.profileId),
    eq(businessProfiles.account_id, args.accountId),
  );
  const columns = {
    field_key: fieldRecords.field_key,
    value: fieldRecords.value,
    status: fieldRecords.status,
    confidence: fieldRecords.confidence,
    note: fieldRecords.note,
    source: fieldRecords.source,
    observed_at: fieldRecords.observed_at,
    recorded_at: fieldRecords.recorded_at,
    superseded_at: fieldRecords.superseded_at,
  };
  const facts: StoredFact[] =
    args.part === "current"
      ? await db
          .select(columns)
          .from(fieldRecords)
          .innerJoin(businessProfiles, eq(businessProfiles.id, fieldRecords.profile_id))
          .where(and(scope, isNull(fieldRecords.superseded_at)))
          .orderBy(fieldRecords.field_key)
      : await db
          .select(columns)
          .from(fieldRecords)
          .innerJoin(businessProfiles, eq(businessProfiles.id, fieldRecords.profile_id))
          .where(and(scope, isNotNull(fieldRecords.superseded_at)))
          .orderBy(fieldRecords.field_key, desc(fieldRecords.superseded_at));

  // Row names, so "offers.<id>.price" reads as "Szörp 0.5L · price". Current names only.
  const nameRows = await db
    .select({
      field_key: fieldRecords.field_key,
      value: fieldRecords.value,
      recorded_at: fieldRecords.recorded_at,
    })
    .from(fieldRecords)
    .innerJoin(businessProfiles, eq(businessProfiles.id, fieldRecords.profile_id))
    .where(and(scope, isNull(fieldRecords.superseded_at)))
    .orderBy(fieldRecords.recorded_at, fieldRecords.field_key);
  const names = entityNames(
    nameRows,
    trFor(args.locale ?? "en", "factsheet.noName"),
    args.words ?? null,
  );
  const tr = trFor(args.locale ?? "en", "exports.money.names");
  const labelOf = (key: string): string => moneyLabel(key, names, tr, args.words ?? null);

  return facts
    .filter((f) => isMoneyFact(f.field_key, f.value, keys))
    .slice(0, EXPORT_ROW_CAP)
    .map((f) => toExportRow(f, labelOf, args.part === "history"));
}

/**
 * The figures with a short name of their own ("exports.money.names"): every
 * field the bank asks for as money, and the margin one is worked out from. A
 * file for a bank or an accountant names a figure ("Monthly revenue"); it
 * does not print the question the interview asked for it. A row's field goes
 * by its own key, one of the business itself by its whole key.
 */
export const MONEY_NAMES: ReadonlySet<string> = new Set([
  "presence_open_hour_cost",
  "offers_physical_inventory_storage_cost_monthly",
  "offers_physical_inventory_dead_stock_value",
  "revenue_monthly_revenue",
  "costs_debt",
  "costs_cash_available",
  "costs_cash_buffer",
  "costs_gross_margin",
  "marketing_monthly_ad_spend",
  "marketing_monthly_ad_ceiling",
  "marketing_cost_per_purchase",
  "price",
  "cost_to_deliver",
  "margin_amount_stated",
  "purchase_price",
  "revenue_monthly",
  "cost_monthly",
  "amount",
  "average_spend",
]);

/** Pure: a figure's name in the file, after its row's ("Blue mug · price"). */
export function moneyLabel(
  key: string,
  /** entityNames, by a row's prefix. */
  names: ReadonlyMap<string, string>,
  /** The "exports.money.names" catalogue. */
  tr: Tr,
  words: Pick<FactWords, "label"> | null,
): string {
  const field = ENTITY_KEY.exec(key)?.[1] ?? null;
  const name = field === null ? null : (names.get(key.slice(0, key.lastIndexOf("."))) ?? null);
  const short = field ?? key.replaceAll(".", "_");
  if (!MONEY_NAMES.has(short)) {
    const asked = words?.label(key, name);
    if (asked) return asked;
  }
  const said = MONEY_NAMES.has(short) ? tr(short) : keyWords(key, name !== null || field === null);
  return name !== null ? `${name} · ${said}` : said;
}

/**
 * Pure: a row's prefix ("offers.<id>") → what it is called, as the fact sheet
 * calls it: its name, a cost's or a channel's kind in the bank's own words, or
 * what it is when it has no name yet (TASKS-TEDI 127). Two of a list that would
 * read the same are numbered, in the order given (the oldest first).
 */
export function entityNames(
  rows: readonly { field_key: string; value: unknown }[],
  /** The "factsheet.noName" catalogue. */
  noName: Tr,
  words: Pick<FactWords, "value"> | null = null,
): Map<string, string> {
  const held = new Map<string, Map<string, unknown>>();
  for (const r of rows) {
    if (!ENTITY_KEY.test(r.field_key)) continue;
    const at = r.field_key.lastIndexOf(".");
    const id = r.field_key.slice(0, at);
    if (!held.has(id)) held.set(id, new Map());
    // A coded choice as its option's words; the owner's own text as typed.
    held.get(id)!.set(r.field_key.slice(at + 1), words?.value(r.field_key, r.value) ?? r.value);
  }
  const called = new Map<string, string>();
  const same = new Map<string, string[]>();
  for (const [id, facts] of held) {
    const list = id.slice(0, id.indexOf("."));
    const fields = namingFieldsOf(list).map((key) => ({ key, options: [] }));
    const name = fillRowName(fields, (key) => facts.get(key)) ?? unnamedKind(list, noName);
    if (name === null) continue;
    called.set(id, name);
    const alike = `${list} ${name}`;
    same.set(alike, [...(same.get(alike) ?? []), id]);
  }
  for (const ids of same.values()) {
    ids.forEach((id, i) => called.set(id, numbered(called.get(id)!, i + 1, ids.length)));
  }
  return called;
}

/** Pure: a stored timestamp as ISO 8601 UTC ("2026-09-30T20:10:07.079Z"), or as stored if unreadable. */
export function isoInstant(raw: string | null): string {
  if (raw === null) return "";
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toISOString();
}
