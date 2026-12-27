// "Details still missing", the reading side: the interview's own fillable
// rows (lib/intake/service) with the two things the table needs beside
// them: a product's recorded price, so a margin typed in money can be read
// as a percentage of it (TASKS-TEDI 59), and a cost's kind, so its boxes
// give an example of that kind (60). And the one write the interview has
// no answer shape for: a margin given in money.

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords } from "../../db/schema";
import { createField } from "../core/field";
import type { Field } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import type { Money } from "../core/money";
import type { AppLocale } from "../i18n/locales";
import { basisNote, ownerConfidence, readCell } from "../intake/basis";
import type { FillableRow } from "../intake/service";
import { fillableEntityRows, IntakeError, reportingCurrency } from "../intake/service";
import { coerceParsedValue, type WireValue } from "../parser/coerce";
import { readCurrentField, runFieldValidation, writeField } from "./field-store";
import type { MarginProblem } from "./margin";
import { MARGIN_AMOUNT_FIELD, MARGIN_FIELD, marginMethod, marginPercent } from "./margin";

export interface SheetFillRow extends FillableRow {
  /** A product's recorded price; null when it has none (never asked, or "I don't know"). */
  price: Money | null;
  /** A cost's category code ("marketing"), when recorded. */
  category: string | null;
}

/** Why a margin in money was not saved, worded by the screen (factsheet.fill.margin.*). */
export class MarginError extends Error {
  readonly status = 422;
  readonly code: `margin_${MarginProblem}`;
  readonly values: Record<string, string | number> = {};
  constructor(problem: MarginProblem) {
    super(`margin not saved: ${problem}`);
    this.name = "MarginError";
    this.code = `margin_${problem}`;
  }
}

const isMoney = (v: unknown): v is Money =>
  typeof v === "object" &&
  v !== null &&
  Number.isSafeInteger((v as Money).amount_minor) &&
  typeof (v as Money).currency === "string";

export async function sheetFillRows(
  profileId: string,
  locale: AppLocale = "en",
): Promise<SheetFillRow[]> {
  const rows = await fillableEntityRows(profileId, locale);
  const keyOf = (r: FillableRow) =>
    r.entity.startsWith("offers.")
      ? `${r.entity}.price`
      : r.entity.startsWith("costs.")
        ? `${r.entity}.category`
        : null;
  const keys = rows.map(keyOf).filter((k): k is string => k !== null);
  const held =
    keys.length === 0
      ? []
      : await db
          .select({ key: fieldRecords.field_key, value: fieldRecords.value })
          .from(fieldRecords)
          .where(
            and(
              eq(fieldRecords.profile_id, profileId),
              inArray(fieldRecords.field_key, keys),
              isNull(fieldRecords.superseded_at),
            ),
          );
  const values = new Map(held.map((h) => [h.key, h.value]));
  return rows.map((r) => {
    const value = values.get(keyOf(r) ?? "");
    const code = (value as { code?: unknown } | null | undefined)?.code;
    return {
      ...r,
      price: isMoney(value) ? value : null,
      category: typeof code === "string" ? code : null,
    };
  });
}

/** The margin as a percentage, worked out from the amount and the price it names (rule 6). */
export function marginFact(
  entity: string,
  margin: Money,
  price: Money,
  percent: number,
  /** The lower confidence of the two. */
  inputs: number,
  at: ReturnType<typeof isoDateTime>,
): Field<number> {
  return createField<number>({
    id: fieldId(`${entity}.${MARGIN_FIELD}`),
    value: percent,
    status: "inferred",
    // §8.1: min(inputs) × 0.9, as every other worked-out figure.
    confidence: Math.round(inputs * 0.9 * 1000) / 1000,
    source: {
      kind: "inferred",
      derived_from: [fieldId(`${entity}.${MARGIN_AMOUNT_FIELD}`), fieldId(`${entity}.price`)],
      method: marginMethod(margin, price),
    },
    observed_at: at,
    recorded_at: at,
  });
}

/**
 * Save a product's margin given in money. Two facts, together or not at
 * all: the amount as the owner stated it, and the percentage worked out
 * from it and the recorded price, which names both and its formula (rule
 * 6). With no price to work from, nothing is written.
 */
export async function fillMarginInMoney(
  profileId: string,
  entity: string,
  wire: unknown,
): Promise<{ field_key: string }> {
  // The same gate as every other box: a live row that never had a margin.
  const rows = await fillableEntityRows(profileId);
  const row = rows.find((r) => r.entity === entity);
  if (!row?.fields.some((f) => f.key === MARGIN_FIELD)) {
    throw new IntakeError(`${entity}.${MARGIN_FIELD} can't be filled here`, 409, "not_askable");
  }
  // A rough amount ("about 3,000") is an estimate, and so is what is worked out from it.
  const cell = readCell(wire);
  const basis = cell.estimate ? "estimate" : "stated";
  const confidence = ownerConfidence("answered", basis);
  const coerced = coerceParsedValue(
    { type: "money" },
    cell.wire as WireValue,
    [],
    await reportingCurrency(profileId),
  );
  if (!coerced.ok) throw new IntakeError(coerced.reason, 422, coerced.code, coerced.values ?? {});
  const margin = coerced.value as Money;

  const priceKey = `${entity}.price`;
  const recorded: Field<unknown> | null = await readCurrentField(profileId, priceKey);
  const price = isMoney(recorded?.value) ? recorded.value : null;
  const reading = marginPercent(margin, price);
  if (!reading.ok || price === null || recorded === null) {
    throw new MarginError(reading.ok ? "no_price" : reading.problem);
  }

  const at = isoDateTime(new Date().toISOString());
  const amountKey = `${entity}.${MARGIN_AMOUNT_FIELD}`;
  const marginKey = `${entity}.${MARGIN_FIELD}`;
  await db.transaction(async (tx) => {
    await writeField(
      profileId,
      createField<Money>({
        id: fieldId(amountKey),
        value: margin,
        status: "answered",
        confidence,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: basisNote(basis),
      }),
      { tx },
    );
    const inputs = Math.min(confidence, Number(recorded.confidence));
    await writeField(profileId, marginFact(entity, margin, price, reading.percent, inputs, at), {
      tx,
    });
  });
  await runFieldValidation(profileId, amountKey);
  await runFieldValidation(profileId, marginKey);
  return { field_key: marginKey };
}
