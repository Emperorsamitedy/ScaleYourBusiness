// Audit 2026-12-20, S1/S2, for the records written before the fix: the
// intake now enters an owner's estimate at 0.55, research at 0.50, a gap at
// 0 and an "Unsure" pick as status unknown (lib/intake/basis). Records
// written earlier still say 0.75 and "answered". This plans the correction
// of each and, when asked, writes it, always as a NEW record through the
// supersession store (rule 3): the old record stays, superseded, and
// writeField logs the change (rule 7). Nothing is updated in place.
//
// Only the owner's own records are touched (source owner_input); a
// measurement, a derivation or a conversation fact keeps its own basis.

import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords } from "../../db/schema";
import { createField } from "../core/field";
import type { FieldStatus } from "../core/field-status";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import type { AnswerBasis } from "./basis";
import {
  basisNote,
  basisOfRow,
  basisOfText,
  choiceSaysUnknown,
  GAP_CONFIDENCE,
  ownerConfidence,
} from "./basis";

export interface RebaseRow {
  field_key: string;
  status: FieldStatus;
  value: unknown;
  confidence: number;
  source: unknown;
  note: string | null;
  observed_at: string;
}

export interface Correction {
  field_key: string;
  why: "estimate" | "research" | "gap" | "unsure";
  from: { status: FieldStatus; confidence: number };
  to: { status: FieldStatus; confidence: number; value: unknown; note: string | null };
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ROW_KEY = new RegExp(`^([a-z_]+\\.${UUID})\\.[a-z_]+$`);
const GAPS: ReadonlySet<FieldStatus> = new Set<FieldStatus>(["unknown", "skipped", "unasked"]);

const isOwner = (source: unknown): boolean =>
  source !== null &&
  typeof source === "object" &&
  (source as { kind?: unknown }).kind === "owner_input";

/**
 * Pure: the corrections these current records need. A table row's basis is
 * the weakest any of its own texts claims, as the intake now writes rows.
 */
export function planRebase(rows: readonly RebaseRow[]): Correction[] {
  const own = rows.filter((r) => isOwner(r.source));
  const rowBasis = new Map<string, AnswerBasis>();
  const byRow = new Map<string, unknown[]>();
  for (const r of own) {
    const m = ROW_KEY.exec(r.field_key);
    if (!m?.[1]) continue;
    byRow.set(m[1], [...(byRow.get(m[1]) ?? []), r.value]);
  }
  for (const [row, values] of byRow) rowBasis.set(row, basisOfRow(values));

  const out: Correction[] = [];
  for (const r of own) {
    const from = { status: r.status, confidence: r.confidence };

    // Rule 5 (S2): a pick of "Unsure" is the owner saying they don't know.
    if (r.status === "answered" && choiceSaysUnknown(r.value)) {
      const code = (r.value as { code: string }).code;
      out.push({
        field_key: r.field_key,
        why: "unsure",
        from,
        to: {
          status: "unknown",
          confidence: GAP_CONFIDENCE,
          value: null,
          note: `owner chose "${code}"`,
        },
      });
      continue;
    }

    // §8.1: a record with no value carries no confidence.
    if (GAPS.has(r.status)) {
      if (r.confidence > GAP_CONFIDENCE) {
        out.push({
          field_key: r.field_key,
          why: "gap",
          from,
          to: { status: r.status, confidence: GAP_CONFIDENCE, value: null, note: r.note },
        });
      }
      continue;
    }

    if (r.status !== "answered") continue;
    // S1: the answer's own words, or its row's, say estimate or research.
    const rowId = ROW_KEY.exec(r.field_key)?.[1];
    const fromText = basisOfText(r.value);
    const basis: AnswerBasis =
      fromText !== "stated"
        ? fromText
        : rowId !== undefined
          ? (rowBasis.get(rowId) ?? "stated")
          : "stated";
    if (basis === "stated") continue;
    const confidence = ownerConfidence("answered", basis);
    // Lower only: an estimate the owner already marked (0.55) stays as it is.
    if (r.confidence <= confidence) continue;
    out.push({
      field_key: r.field_key,
      why: basis,
      from,
      to: { status: "answered", confidence, value: r.value, note: r.note ?? basisNote(basis) },
    });
  }
  return out;
}

async function currentRows(profileId: string): Promise<RebaseRow[]> {
  const rows = await db
    .select({
      field_key: fieldRecords.field_key,
      status: fieldRecords.status,
      value: fieldRecords.value,
      confidence: fieldRecords.confidence,
      source: fieldRecords.source,
      note: fieldRecords.note,
      observed_at: fieldRecords.observed_at,
    })
    .from(fieldRecords)
    .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at)));
  return rows.map((r) => ({ ...r, confidence: Number(r.confidence) }));
}

/**
 * Plan a profile's corrections and, with `apply`, write each as a new
 * record. The owner's observed_at is kept: what they said, and when, has
 * not changed; only what it is worth has.
 */
export async function rebaseProfile(
  profileId: string,
  apply: boolean,
): Promise<{ planned: Correction[]; written: number }> {
  const rows = await currentRows(profileId);
  const planned = planRebase(rows);
  if (!apply) return { planned, written: 0 };
  const byKey = new Map(rows.map((r) => [r.field_key, r]));
  const at = isoDateTime(new Date().toISOString());
  let written = 0;
  for (const c of planned) {
    const was = byKey.get(c.field_key);
    if (!was) continue;
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(c.field_key),
        value: c.to.value,
        status: c.to.status,
        confidence: c.to.confidence,
        // The owner's own source, as it was: who said it has not changed either.
        source: was.source as Parameters<typeof createField>[0]["source"],
        observed_at: isoDateTime(new Date(was.observed_at).toISOString()),
        recorded_at: at,
        note: c.to.note,
      }),
    );
    written += 1;
  }
  return { planned, written };
}
