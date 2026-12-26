// Questions the person left out because an earlier answer already settles
// them (TASKS-TEDI 42). A left-out question is one that does not apply to
// this business, exactly as if its condition did not hold: the resolver
// (lib/resolver/applicability) reads these keys, so the interview, the fact
// sheet, the menu, the bell and Getting started drop it together.
//
// Nothing is written to the question's own field. A skip stays a skip and an
// "I don't know" stays one (rule 5), so taking the question back leaves
// everything as it was. Whether it is still left out is worked out on every
// read: only while each fact it rested on is in force and still says the
// same, and only while the field itself holds no value. Change one of those
// facts, or what makes it count, and the question is open again with nothing
// to undo.

import { createHash } from "node:crypto";
import type { FieldView } from "../../conditions/evaluate";
import { VALUE_BEARING_STATUSES } from "../../core/field-status";

/** A fact a finding rests on: its field, and what it said at that moment. */
export interface RestsOn {
  key: string;
  hash: string;
}

/** What a stored value said, as a short fingerprint: a value recorded again unchanged keeps it. */
export function factHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}

type Views = ReadonlyMap<string, FieldView>;

const holdsValue = (view: FieldView | undefined): view is FieldView =>
  view !== undefined && VALUE_BEARING_STATUSES.has(view.status) && view.value !== null;

/** A field on a list's row: the list, the row's id, the field. */
export const ENTITY_ROW =
  /^([a-z_]+)\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(.+)$/;

/** A list answer's rows, as the current answer names them: a row a later answer replaced is history. */
function rowIds(value: unknown): string[] {
  const ids = (value as { entity_ids?: unknown } | null)?.entity_ids;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

/**
 * Pure: the facts in force, each with the question that asked for it. A
 * record stays current when its question stops applying or its row leaves the
 * list, so being recorded is not enough: a fact counts while its question
 * applies, or while a list that applies still names its row. `rows`: every
 * row those lists name.
 */
export function inForce<Q extends { writes_to: string }>(
  applicable: readonly Q[],
  records: Views,
): { facts: Map<string, Q>; rows: Map<string, Q> } {
  const facts = new Map<string, Q>();
  const rows = new Map<string, Q>();
  for (const q of applicable) {
    const view = records.get(q.writes_to);
    if (!holdsValue(view)) continue;
    facts.set(q.writes_to, q);
    for (const id of rowIds(view.value)) rows.set(id, q);
  }
  for (const key of records.keys()) {
    const list = rows.get(ENTITY_ROW.exec(key)?.[2] ?? "");
    if (list) facts.set(key, list);
  }
  return { facts, rows };
}

/** Pure: every fact is still in force, holds a value, and says what it said. None at all is no basis. */
export function stillSays(
  restsOn: readonly RestsOn[],
  records: Views,
  force: ReadonlyMap<string, unknown>,
): boolean {
  return (
    restsOn.length > 0 &&
    restsOn.every((f) => {
      const view = records.get(f.key);
      return force.has(f.key) && holdsValue(view) && factHash(view.value) === f.hash;
    })
  );
}

/** Pure: the fields whose questions are left out right now. */
export function leftOutKeys(
  rows: readonly { field_key: string; rests_on: readonly RestsOn[] }[],
  records: Views,
  force: ReadonlyMap<string, unknown>,
): Set<string> {
  return new Set(
    rows
      .filter((r) => !holdsValue(records.get(r.field_key)) && stillSays(r.rests_on, records, force))
      .map((r) => r.field_key),
  );
}
