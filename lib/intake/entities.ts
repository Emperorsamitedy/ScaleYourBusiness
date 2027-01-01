// Entity-list sub-form service — Session O (step 28, P0-68..70).
//
// An entity answer is rows, not a value: each row becomes a spine record
// plus per-entity field records ("offers.<id>.price"), so entity facts
// supersede and carry provenance exactly like profile facts. The chip
// collapses the whole list to "4 products · 3 with costs" with per-row
// detail lines for expansion.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import {
  bankEntitySchemas,
  bankVersions,
  channels,
  competitors,
  costItems,
  customerSegments,
  goals,
  offers,
  staffRoles,
  suppliers,
} from "../../db/schema";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import type { Money } from "../core/money";
import { presentAmount } from "../i18n/format";
import type { InputSpec } from "../interviewer/harness/answers";
import { coerceParsedValue } from "../parser/coerce";
import { writeField } from "../profile/field-store";
import { listAnswer } from "../profile/named-rows";
import type { ApplicableQuestion } from "../resolver/applicability";
import type { BankWords } from "../bank/words";
import { ENGLISH_WORDS } from "../bank/words";
import type { EntityField, IntakeOption, LeftOutField } from "./types";
import type { CellGap } from "./basis";
import {
  basisNote,
  basisOfRow,
  gapOfCell,
  ownerConfidence,
  readCell,
  valueSaysUnknown,
} from "./basis";
import { fillRowName } from "./fill-fields";
import { unnamedLine, unnamedRow } from "./unnamed-row";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { ownWordsIn } from "../core/enum-value";
import { takesOwnWords } from "./closed-lists";
import { nearestSent, settleBeside } from "./nearest";
import { readChoices } from "../profile/choices";
import { KIND_FACTS, UNPLACED_KIND, kindNotAsked, offerKindFrom } from "./offer-kind";
export { FILLABLE_INPUTS, missingEntityFields } from "./fill-fields";

export interface EntityFieldSpec extends EntityField {
  input: InputSpec;
}

const OFFER_KIND_BY_CODE: Readonly<
  Record<string, "physical" | "service" | "digital" | "subscription" | "marketplace_access">
> = {
  physical: "physical",
  service: "service",
  digital: "digital",
  subscription: "subscription",
  marketplace_access: "marketplace_access",
};

const NOUNS: Readonly<Record<string, string>> = {
  offer: "products",
  supplier: "suppliers",
  channel: "channels",
  competitor: "competitors",
  staff_role: "roles",
  cost_item: "costs",
  customer_segment: "segments",
  goal: "goals",
};

interface RawSchemaField {
  key: string;
  prompt?: Record<string, string>;
  help_text?: Record<string, string>;
  input: InputSpec;
  priority?: EntityField["priority"];
}

/** Load an entity schema's fields from the current bank, worded in the person's language (L-2). */
export async function loadEntityFields(
  schemaKey: string,
  optionsFor: (spec: InputSpec) => Promise<IntakeOption[]>,
  currency: string,
  words: BankWords = ENGLISH_WORDS,
): Promise<EntityFieldSpec[]> {
  const [current] = await db.select().from(bankVersions).where(eq(bankVersions.is_current, true));
  if (!current) return [];
  const [row] = await db
    .select()
    .from(bankEntitySchemas)
    .where(eq(bankEntitySchemas.bank_version, current.version))
    .then((rows) => rows.filter((r) => r.key === schemaKey));
  if (!row) return [];
  const fields = row.fields as RawSchemaField[];
  return Promise.all(
    fields.map(async (f) => ({
      key: f.key,
      prompt: words.entityField(schemaKey, f.key, (f.prompt?.en ?? f.key).trim()),
      help: words.entityHelp(schemaKey, f.key, f.help_text?.en ?? null),
      input_type: f.input.type,
      options: await optionsFor(f.input),
      ...(takesOwnWords(f.input) ? { own_words: true as const } : {}),
      priority: f.priority ?? "important",
      currency,
      input: f.input,
    })),
  );
}

/** Pure: a row's fields as one list asks them (InputSpec.row_fields); what is stored doesn't change. */
export function fieldsAsAsked<T extends EntityField>(
  fields: readonly T[],
  overrides: InputSpec["row_fields"],
): T[] {
  if (!overrides) return [...fields];
  return fields.flatMap((f) => {
    const own = overrides[f.key];
    if (!own) return [f];
    if (own.asked === false) return [];
    return [
      {
        ...f,
        priority: own.priority ?? f.priority,
        options: optionsOffered(f.options, own.options),
      },
    ];
  });
}

/** Pure: the options a question offers, in its own order; all of them when it names none. */
export function optionsOffered<T extends { code: string }>(
  options: readonly T[],
  offered: readonly string[] | undefined,
): T[] {
  if (!offered) return [...options];
  return offered.flatMap((code) => options.filter((o) => o.code === code));
}

/** Every table's field keys in the bank's order, by schema. */
export async function loadTableKeys(): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ key: bankEntitySchemas.key, fields: bankEntitySchemas.fields })
    .from(bankEntitySchemas)
    .innerJoin(bankVersions, eq(bankEntitySchemas.bank_version, bankVersions.version))
    .where(eq(bankVersions.is_current, true));
  return new Map(rows.map((r) => [r.key, (r.fields as RawSchemaField[]).map((f) => f.key)]));
}

/**
 * Which cost list a row was entered on is its question's target, so the
 * spine's bucket follows it: 5.1 (costs.fixed_monthly) files fixed, 5.2
 * (costs.variable) files variable. Until 2026-10-28 every row was filed
 * fixed, and unit economics counted per-sale costs among the monthly ones;
 * migration 0065 refiled the rows 5.2's answer names.
 */
export const COST_BUCKET_BY_TARGET: Readonly<Record<string, "fixed" | "variable">> = {
  "costs.fixed_monthly": "fixed",
  "costs.variable": "variable",
};

/** The bucket a cost row entered on this question belongs in; fixed when the target isn't a cost list. */
export function costBucketFor(writesTo: string): "fixed" | "variable" {
  return COST_BUCKET_BY_TARGET[writesTo] ?? "fixed";
}

/** An offer's kind lives on its spine row, which the economics reads. */
export async function setOfferKind(offerId: string, code: string): Promise<void> {
  const kind = OFFER_KIND_BY_CODE[code];
  if (kind) await db.update(offers).set({ kind }).where(eq(offers.id, offerId));
}

async function createSpineRow(
  profileId: string,
  schemaKey: string,
  kindCode: string | null,
  writesTo: string,
): Promise<string> {
  switch (schemaKey) {
    case "offer": {
      const kind =
        (kindCode && OFFER_KIND_BY_CODE[kindCode]) ||
        offerKindFrom(await readChoices(profileId, KIND_FACTS));
      const [r] = await db
        .insert(offers)
        .values({ profile_id: profileId, kind: kind ?? UNPLACED_KIND })
        .returning({ id: offers.id });
      if (!r) throw new Error("offer insert failed");
      if (kind === null) await writeField(profileId, kindNotAsked(r.id));
      return r.id;
    }
    case "supplier": {
      const [r] = await db
        .insert(suppliers)
        .values({ profile_id: profileId })
        .returning({ id: suppliers.id });
      if (!r) throw new Error("supplier insert failed");
      return r.id;
    }
    case "channel": {
      const [r] = await db
        .insert(channels)
        .values({ profile_id: profileId })
        .returning({ id: channels.id });
      if (!r) throw new Error("channel insert failed");
      return r.id;
    }
    case "competitor": {
      const [r] = await db
        .insert(competitors)
        .values({ profile_id: profileId, source: { kind: "owner_input" } })
        .returning({ id: competitors.id });
      if (!r) throw new Error("competitor insert failed");
      return r.id;
    }
    case "staff_role": {
      const [r] = await db
        .insert(staffRoles)
        .values({ profile_id: profileId })
        .returning({ id: staffRoles.id });
      if (!r) throw new Error("staff_role insert failed");
      return r.id;
    }
    case "cost_item": {
      const bucket = costBucketFor(writesTo);
      const [r] = await db
        .insert(costItems)
        .values({ profile_id: profileId, bucket, scales_with_sales: bucket === "variable" })
        .returning({ id: costItems.id });
      if (!r) throw new Error("cost_item insert failed");
      return r.id;
    }
    case "customer_segment": {
      const [r] = await db
        .insert(customerSegments)
        .values({ profile_id: profileId })
        .returning({ id: customerSegments.id });
      if (!r) throw new Error("customer_segment insert failed");
      return r.id;
    }
    case "goal": {
      const [r] = await db
        .insert(goals)
        .values({ profile_id: profileId })
        .returning({ id: goals.id });
      if (!r) throw new Error("goal insert failed");
      return r.id;
    }
    default:
      throw new Error(`unknown entity schema "${schemaKey}"`);
  }
}

export interface EntityWriteResult {
  entity_ids: string[];
  rows_with_costs: number;
  detail: string[];
  noun: string;
  /** The fields the person was asked for and gave no value (TASKS-TEDI 46). */
  left_out: LeftOutField[];
}

const COST_KEYS = new Set(["cost_to_deliver", "amount", "purchase_price", "cost_monthly"]);
const NAME_KEYS = ["name", "label", "role_title", "category"];

/**
 * Write entity rows: spine record per row, per-entity field records for
 * every provided sub-field, marker record at the question's writes_to.
 * Rows arrive as { fieldKey: wireValue }: a field left out on purpose, or
 * answered "not sure", arrives as its gap and is recorded as one (rule 5);
 * one nobody was asked for is absent.
 */
export async function writeEntityRows(args: {
  profileId: string;
  question: ApplicableQuestion;
  schemaKey: string;
  fields: readonly EntityFieldSpec[];
  rows: readonly Record<string, unknown>[];
  currency: string;
  /** Rows already on the list, which stay ahead of these. */
  keep?: readonly string[];
  /** The list in the person's own words, kept beside its rows or without any (TASKS-TEDI 153). */
  words?: string | null;
  /** Where the rows were read from, for recon's confirmed rows (specs/recon-v1.md R1). */
  note?: string | null;
  /** The language the fields left out are named in; English without one. */
  locale?: AppLocale;
  /**
   * Products read from the business's site and ticked (TASKS-TEDI 50): written
   * once every typed row is known to be good, ahead of them, with their own
   * answer to the question. Returns the whole list so far.
   */
  read?: (typed: string[]) => Promise<{ entity_ids: string[]; added: number; detail: string[] }>;
}): Promise<EntityWriteResult> {
  const prefix = args.question.writes_to.split(".")[0] ?? args.question.writes_to;
  const at = isoDateTime(new Date().toISOString());
  const byKey = new Map(args.fields.map((f) => [f.key, f]));
  const entityIds: string[] = [];
  const detail: string[] = [];
  const leftOut: LeftOutField[] = [];
  let rowsWithCosts = 0;

  // VALIDATE EVERY ROW BEFORE WRITING ANYTHING.
  //
  // These writes are not one transaction — writeField owns its own. So a
  // value that fails to coerce halfway through used to leave the earlier
  // rows written, the later ones lost, and (because the spine row exists)
  // the question no longer askable: an owner who mistyped one field lost
  // their whole product list with no way to re-enter it. Found on a live
  // run where a bad `purchase_type` code stranded a five-product list as
  // one nameless offer. Coerce first, write only if all of it is good.
  const prepared: {
    row: Record<string, unknown>;
    values: [string, unknown][];
    /** The cells whose own words hedged ("about 40"): those facts alone are estimates. */
    estimated: Set<string>;
    gaps: [string, CellGap][];
  }[] = [];
  for (const row of args.rows) {
    const values: [string, unknown][] = [];
    const estimated = new Set<string>();
    const gaps: [string, CellGap][] = [];
    for (const [key, raw] of Object.entries(row)) {
      const { wire, estimate } = readCell(raw);
      const gap = gapOfCell(raw);
      if (gap === null && (wire === null || wire === undefined || wire === "")) continue;
      // An offer's kind is a column of its own: a code is written there, and
      // words that are none of its codes are refused below, never dropped.
      if (args.schemaKey === "offer" && key === "kind" && gap === null && !ownWordsIn(wire)) {
        continue;
      }
      const field = byKey.get(key);
      if (!field) {
        // An unknown key used to be skipped silently, which turned a
        // caller's typo into invisible data loss: a row of channels sent
        // as {channel_type: "website"} created four spine rows with no
        // type at all, and every later reference to them fell back to
        // "Channel 1". Found live. A wrong key is a 422 like any other
        // bad input — loud, before anything is written.
        throw Object.assign(
          new Error(
            `unknown field "${key}" for ${args.schemaKey}; expected one of: ${[...byKey.keys()].join(", ")}`,
          ),
          { status: 422, code: "unknown_field", values: { field: key } },
        );
      }
      if (gap !== null) {
        gaps.push([key, gap]);
        continue;
      }
      const coerced = coerceParsedValue(
        field.input,
        wire,
        field.options.map((o) => o.code),
        args.currency,
      );
      if (!coerced.ok) {
        // The field's own words travel with the code, so the screen can say
        // which field in the person's language (intake.error.field).
        throw Object.assign(new Error(`${field.prompt}: ${coerced.reason}`), {
          status: 422,
          code: coerced.code,
          values: { ...(coerced.values ?? {}), field: field.prompt },
        });
      }
      values.push([key, coerced.value]);
      if (estimate) estimated.add(key);
    }
    prepared.push({ row, values, estimated, gaps });
  }

  if (args.read) {
    const typed = prepared.flatMap((p) =>
      p.values.flatMap(([k, v]) => (NAME_KEYS.includes(k) && typeof v === "string" ? [v] : [])),
    );
    const read = await args.read(typed);
    entityIds.push(...read.entity_ids);
    detail.push(...read.detail);
    if (prepared.length === 0) {
      return {
        entity_ids: entityIds,
        rows_with_costs: 0,
        detail,
        noun: NOUNS[args.schemaKey] ?? "items",
        left_out: [],
      };
    }
  }

  // The rows read from the site stand ahead of the typed ones.
  const readRows = entityIds.length;
  for (const { row, values, estimated, gaps } of prepared) {
    const kindWire = typeof row.kind === "string" ? row.kind : null;
    const entityId = await createSpineRow(
      args.profileId,
      args.schemaKey,
      kindWire,
      args.question.writes_to,
    );
    entityIds.push(entityId);

    let rowHasCost = false;
    const labelParts: string[] = [];
    // §8.1 (S1): a row whose own words say "(estimate)" or "(research)"
    // enters every one of its facts at that basis, not at 0.75.
    const rowBasis = basisOfRow(values.map(([, v]) => v));
    for (const [key, value] of values) {
      const basis = rowBasis === "stated" && estimated.has(key) ? "estimate" : rowBasis;
      // Rule 5 (S2): a cell that picked "Unsure", or says "not sure", is a gap,
      // never an answer. The row's first field names it, so its words stand.
      const type = byKey.get(key)?.input.type ?? "";
      const saysUnknown =
        (type === "single_select" || key !== args.fields[0]?.key) && valueSaysUnknown(type, value);
      const status = saysUnknown ? "unknown" : "answered";
      await writeField(
        args.profileId,
        createField<unknown>({
          id: fieldId(`${prefix}.${entityId}.${key}`),
          value: saysUnknown ? null : value,
          status,
          confidence: ownerConfidence(status, basis),
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
          note:
            [saysUnknown ? "owner chose unsure" : basisNote(basis), args.note]
              .filter(Boolean)
              .join("; ") || null,
        }),
      );
      const field = byKey.get(key);
      if (field) {
        await settleBeside({
          profileId: args.profileId,
          key: `${prefix}.${entityId}.${key}`,
          spec: field.input,
          offered: field.options.map((o) => o.code),
          value: saysUnknown ? null : value,
          sent: nearestSent(readCell(row[key]).wire),
        });
      }
      if (saysUnknown) continue;
      if (COST_KEYS.has(key)) rowHasCost = true;
      if (NAME_KEYS.includes(key) && labelParts.length === 0) {
        const code = (value as { code?: unknown } | null)?.code;
        const option = byKey.get(key)?.options.find((o) => o.code === code)?.label;
        labelParts.push(ownWordsIn(value) ?? option ?? String(code ?? value));
      }
      if (key === "price" || key === "amount") {
        const m = value as Money;
        labelParts.push(`${presentAmount(m, "en")} ${m.currency}`);
      }
    }
    const held = new Map(values);
    const name =
      fillRowName(args.fields, (key) => held.get(key)) ??
      unnamedLine(
        unnamedRow({
          prefix,
          writesTo: args.question.writes_to,
          fields: args.fields,
          valueOf: (key) => held.get(key),
          n: (args.keep?.length ?? 0) + entityIds.length,
          of: (args.keep?.length ?? 0) + readRows + prepared.length,
          blank: held.size === 0,
          removable: false,
          tr: trFor(args.locale ?? "en", "factsheet.noName"),
          locale: args.locale ?? "en",
        }),
      );
    for (const [key, gap] of gaps) {
      const id = `${prefix}.${entityId}.${key}`;
      await writeField(
        args.profileId,
        createField<unknown>({
          id: fieldId(id),
          value: null,
          status: gap,
          confidence: ownerConfidence(gap),
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
          note: null,
        }),
      );
      leftOut.push({ id, prompt: rowFieldPrompt(name, byKey.get(key)!), status: gap });
    }
    if (rowHasCost) rowsWithCosts++;
    detail.push(labelParts.join(" · ") || `Row ${entityIds.length}`);
  }

  await writeField(
    args.profileId,
    createField<unknown>({
      id: fieldId(args.question.writes_to),
      value: listAnswer([...(args.keep ?? []), ...entityIds], args.words ?? null),
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: null,
    }),
  );

  return {
    entity_ids: entityIds,
    rows_with_costs: rowsWithCosts,
    detail,
    noun: NOUNS[args.schemaKey] ?? "items",
    left_out: leftOut,
  };
}

/** One field of a saved row, asked on its own: "Mug · What does one cost you?" */
export const rowFieldPrompt = (name: string, field: Pick<EntityField, "prompt">): string =>
  `${name} · ${field.prompt}`;

/** "4 products · 3 with costs" — the collapsed chip line (P0-70). */
export function entityChipDisplay(result: EntityWriteResult): string {
  const head = `${result.entity_ids.length} ${result.noun}`;
  return result.rows_with_costs > 0 ? `${head} · ${result.rows_with_costs} with costs` : head;
}
