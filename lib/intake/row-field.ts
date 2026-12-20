// Audit 2026-12-20, S6: a row on the fact sheet that was entered without
// one of its details (a product with no cost to deliver, a supplier with
// no lead time) had no way to get it: the list's question is answered, so
// the intake no longer asks it, and re-entering the list would make a
// second row. Here the owner adds the one missing detail to the row that
// already exists.
//
// Which prefix is which list comes from the bank (every entity_list
// question's writes_to head and schema, rule 4); the value goes through
// the intake's own coercion, and the write is a new record through the
// supersession store (rule 3), at the owner's basis (§8.1).

import { and, eq, isNull, like } from "drizzle-orm";
import { db } from "../../db";
import { bankQuestions, bankVersions, fieldRecords } from "../../db/schema";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import type { AppLocale } from "../i18n/locales";
import type { InputSpec } from "../interviewer/harness/answers";
import { coerceParsedValue } from "../parser/coerce";
import type { WireValue } from "../parser/coerce";
import { writeField } from "../profile/field-store";
import { basisNote, basisOfAnswer, choiceSaysUnknown, ownerConfidence } from "./basis";
import type { EntityFieldSpec } from "./entities";
import { entityFieldsFor, IntakeError } from "./service";
import type { IntakeOption } from "./types";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ROW_ID = new RegExp(`^([a-z_]+)\\.(${UUID})$`);

/** Details the sheet offers to add: what the bank calls core or important. */
const OFFERED = new Set(["core", "important"]);
/** Fields that are a spine column, not a fact, per schema. */
const SPINE_COLUMNS: Readonly<Record<string, ReadonlySet<string>>> = {
  offer: new Set(["kind"]),
};
/**
 * A detail that another one already stands in for: a cost given as a
 * share of each sale needs no amount or cadence, and one with an amount
 * needs no share; a product with its cost needs no stated margin.
 */
const STANDS_IN: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  cost_item: { amount: ["share_of_sale"], cadence: ["share_of_sale"], share_of_sale: ["amount"] },
  offer: { margin_stated: ["cost_to_deliver"] },
};
/** The field that names a row, in the order the sheet looks for one. */
const NAMERS = ["name", "label", "role_title", "platform", "type", "category", "statement"];

export interface RowFieldGap {
  /** "offers.<uuid>" — the row. */
  row: string;
  /** The row's own name, when it has one. */
  row_name: string | null;
  schema: string;
  field: string;
  label: string;
  input_type: EntityFieldSpec["input_type"];
  options: IntakeOption[];
  currency: string;
  priority: EntityFieldSpec["priority"];
}

interface RowSeen {
  schema: string;
  have: Set<string>;
  name: string | null;
  /** The field the name came from. */
  named_by: string | null;
}

interface CurrentRecord {
  field_key: string;
  status: string;
  value: unknown;
}

/** A value's words for naming its row: text as it is, a code as its code. */
function nameOf(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (value !== null && typeof value === "object") {
    const code = (value as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return null;
}

/**
 * Pure: the rows among these records, each with the fields it has a value
 * for and its name. Only prefixes that are an entity list count.
 */
export function rowsOf(
  records: readonly CurrentRecord[],
  prefixes: ReadonlyMap<string, string>,
): Map<string, RowSeen> {
  const key = new RegExp(`^([a-z_]+)\\.(${UUID})\\.([a-z_]+)$`);
  const rows = new Map<string, RowSeen>();
  const names = new Map<string, Map<string, string>>();
  for (const r of records) {
    const m = key.exec(r.field_key);
    if (!m) continue;
    const [, prefix, id, field] = m as unknown as [string, string, string, string];
    const schema = prefixes.get(prefix);
    if (schema === undefined) continue;
    const rowId = `${prefix}.${id}`;
    const row = rows.get(rowId) ?? { schema, have: new Set<string>(), name: null, named_by: null };
    rows.set(rowId, row);
    // A detail the owner said they don't know is still a detail to add
    // (rule 5 keeps the "unknown" record; adding a value supersedes it).
    const valued = (r.status === "answered" || r.status === "inferred") && r.value !== null;
    if (!valued) continue;
    row.have.add(field);
    const word = nameOf(r.value);
    if (word !== null && NAMERS.includes(field)) {
      const byField = names.get(rowId) ?? new Map<string, string>();
      byField.set(field, word);
      names.set(rowId, byField);
    }
  }
  for (const [rowId, byField] of names) {
    const row = rows.get(rowId);
    if (!row) continue;
    const namer = NAMERS.find((f) => byField.has(f)) ?? null;
    row.name = namer !== null ? (byField.get(namer) ?? null) : null;
    row.named_by = namer;
  }
  return rows;
}

/** Pure: a row's offered fields that hold no value yet, in the schema's order. */
export function missingFields(
  schema: string,
  fields: readonly Pick<EntityFieldSpec, "key" | "priority">[],
  have: ReadonlySet<string>,
): string[] {
  const spine = SPINE_COLUMNS[schema];
  const standsIn = STANDS_IN[schema] ?? {};
  return fields
    .filter((f) => OFFERED.has(f.priority) && !have.has(f.key) && !spine?.has(f.key))
    .filter((f) => !(standsIn[f.key] ?? []).some((other) => have.has(other)))
    .map((f) => f.key);
}

/** writes_to head → entity schema, for every entity_list question in the current bank. */
async function entityPrefixes(): Promise<Map<string, string>> {
  const [current] = await db
    .select({ version: bankVersions.version })
    .from(bankVersions)
    .where(eq(bankVersions.is_current, true));
  if (!current) return new Map();
  const rows = await db
    .select({ writes_to: bankQuestions.writes_to, input: bankQuestions.input })
    .from(bankQuestions)
    .where(eq(bankQuestions.bank_version, current.version));
  const out = new Map<string, string>();
  for (const r of rows) {
    const input = r.input as InputSpec;
    if (input.type !== "entity_list" || !input.entity_schema) continue;
    const head = r.writes_to.split(".")[0];
    if (head) out.set(head, input.entity_schema);
  }
  return out;
}

async function currentRecords(profileId: string, prefix?: string): Promise<CurrentRecord[]> {
  return db
    .select({
      field_key: fieldRecords.field_key,
      status: fieldRecords.status,
      value: fieldRecords.value,
    })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        isNull(fieldRecords.superseded_at),
        ...(prefix ? [like(fieldRecords.field_key, `${prefix}.%`)] : []),
      ),
    );
}

/** Every existing row's missing core and important details, for the fact sheet. */
export async function rowFieldGaps(
  profileId: string,
  locale: AppLocale = "en",
): Promise<RowFieldGap[]> {
  const prefixes = await entityPrefixes();
  const rows = rowsOf(await currentRecords(profileId), prefixes);
  const schemas = new Map<string, EntityFieldSpec[]>();
  const out: RowFieldGap[] = [];
  for (const [rowId, row] of rows) {
    let fields = schemas.get(row.schema);
    if (!fields) {
      fields = await entityFieldsFor(profileId, row.schema, locale);
      schemas.set(row.schema, fields);
    }
    const byKey = new Map(fields.map((f) => [f.key, f]));
    // A row named by a code (a channel's platform) reads as that option's words.
    const namer = row.named_by !== null ? byKey.get(row.named_by) : undefined;
    const rowName = namer?.options.find((o) => o.code === row.name)?.label ?? row.name;
    for (const key of missingFields(row.schema, fields, row.have)) {
      const f = byKey.get(key);
      if (!f) continue;
      out.push({
        row: rowId,
        row_name: rowName,
        schema: row.schema,
        field: f.key,
        label: f.prompt,
        input_type: f.input_type,
        options: f.options,
        currency: f.currency,
        priority: f.priority,
      });
    }
  }
  return out;
}

/**
 * Add one detail to an existing row. The row must already be this
 * profile's; the field must be its schema's; the value is checked by the
 * intake's own coercion. A changed mind is a new record, never an edit.
 */
export async function addRowField(args: {
  profileId: string;
  row: string;
  field: string;
  value: WireValue;
  estimate?: boolean;
  locale?: AppLocale;
}): Promise<{ key: string; status: "answered" | "unknown" }> {
  const m = ROW_ID.exec(args.row);
  if (!m) throw new IntakeError("not a row", 422, "invalid", {});
  const [, prefix, id] = m as unknown as [string, string, string];
  const schema = (await entityPrefixes()).get(prefix);
  if (schema === undefined) throw new IntakeError("not a row", 422, "invalid", {});
  const existing = await currentRecords(args.profileId, `${prefix}.${id}`);
  if (existing.length === 0) {
    throw new IntakeError("no such row on this profile", 404, "not_askable", {});
  }

  const fields = await entityFieldsFor(args.profileId, schema, args.locale ?? "en");
  const field = fields.find((f) => f.key === args.field);
  if (!field || SPINE_COLUMNS[schema]?.has(field.key)) {
    throw new IntakeError(`unknown field "${args.field}" for ${schema}`, 422, "unknown_field", {
      field: args.field,
    });
  }
  const coerced = coerceParsedValue(
    field.input,
    args.value,
    field.options.map((o) => o.code),
    field.currency,
  );
  if (!coerced.ok) {
    throw new IntakeError(`${field.prompt}: ${coerced.reason}`, 422, coerced.code, {
      ...(coerced.values ?? {}),
      field: field.prompt,
    });
  }

  // Rule 5 (S2): "Unsure" picked here is a gap, as in the intake's rows.
  const saysUnknown = field.input.type === "single_select" && choiceSaysUnknown(coerced.value);
  const status = saysUnknown ? "unknown" : "answered";
  const basis = basisOfAnswer(coerced.value, args.estimate === true);
  const at = isoDateTime(new Date().toISOString());
  const key = `${prefix}.${id}.${field.key}`;
  await writeField(
    args.profileId,
    createField<unknown>({
      id: fieldId(key),
      value: saysUnknown ? null : coerced.value,
      status,
      confidence: ownerConfidence(status, basis),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: saysUnknown ? "owner chose unsure" : basisNote(basis),
    }),
  );
  return { key, status };
}
