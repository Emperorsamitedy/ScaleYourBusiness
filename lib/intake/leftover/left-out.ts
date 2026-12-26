// Questions the person left out because an earlier answer already settles
// them (TASKS-TEDI 42). A left-out question is one that does not apply to
// this business, exactly as if its condition did not hold: the resolver
// (lib/resolver/applicability) reads these keys, so the interview, the fact
// sheet, the menu, the bell and Getting started drop it together.
//
// Nothing is written to the question's own field. A skip stays a skip and an
// "I don't know" stays one (rule 5), so taking the question back leaves
// everything as it was. Whether it is still left out is worked out on every
// read: only while each fact it rested on still says the same, and only
// while the field itself holds no value. Change one of those facts and the
// question is open again with nothing to undo.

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

/** Pure: every fact is still current, holds a value, and says what it said. None at all is no basis. */
export function stillSays(restsOn: readonly RestsOn[], records: Views): boolean {
  return (
    restsOn.length > 0 &&
    restsOn.every((f) => {
      const view = records.get(f.key);
      return holdsValue(view) && factHash(view.value) === f.hash;
    })
  );
}

/** Pure: the fields whose questions are left out right now. */
export function leftOutKeys(
  rows: readonly { field_key: string; rests_on: readonly RestsOn[] }[],
  records: Views,
): Set<string> {
  return new Set(
    rows
      .filter((r) => !holdsValue(records.get(r.field_key)) && stillSays(r.rests_on, records))
      .map((r) => r.field_key),
  );
}
