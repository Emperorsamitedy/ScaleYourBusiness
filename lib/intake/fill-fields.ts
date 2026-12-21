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

/**
 * Pure: what a saved row is called on the fact sheet's "Details still
 * missing". A sales channel has no name field, so it goes by its type, with
 * its platform when recorded ("Marketplace: Etsy").
 */
export function fillRowName(
  fields: readonly { key: string; options: readonly { code: string; label: string }[] }[],
  valueOf: (key: string) => unknown,
): string | null {
  const word = (key: string): string | null => {
    const value = valueOf(key);
    if (typeof value !== "string" || value.trim() === "") return null;
    const option = fields.find((f) => f.key === key)?.options.find((o) => o.code === value);
    return option?.label ?? value;
  };
  const name = word("name");
  if (name !== null) return name;
  if (fields.some((f) => f.key === "name")) return null;
  const type = word("type");
  const platform = word("platform");
  if (type === null) return platform;
  return platform === null || platform === type ? type : `${type}: ${platform}`;
}
