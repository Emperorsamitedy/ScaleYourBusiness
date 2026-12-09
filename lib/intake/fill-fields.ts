// Which fields of a saved row the fact sheet may fill on their own. Pure:
// no database, so it is tested without one.

import type { InputSpec } from "../interviewer/harness/answers";

/** Input types a single field can be filled with from the fact sheet. */
export const FILLABLE_INPUTS: ReadonlySet<string> = new Set([
  "text",
  "long_text",
  "number",
  "money",
  "single_select",
  "boolean",
]);

/**
 * Pure: the fields of a saved row that were never recorded and can be
 * filled on their own. A field with any current record (even "I don't
 * know" or a skip) is an answer, not a gap (rule 5), so it is left alone;
 * an offer's kind lives on its spine row, not in a field record.
 */
export function missingEntityFields<F extends { key: string; input: InputSpec }>(
  schemaKey: string,
  fields: readonly F[],
  recordedKeys: ReadonlySet<string>,
): F[] {
  return fields.filter(
    (f) =>
      !recordedKeys.has(f.key) &&
      FILLABLE_INPUTS.has(f.input.type) &&
      !(schemaKey === "offer" && f.key === "kind"),
  );
}
