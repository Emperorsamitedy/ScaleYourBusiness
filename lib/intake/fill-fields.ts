// Which fields of a saved row the fact sheet may fill on their own. Pure:
// no database, so it is tested without one.

import type { InputSpec } from "../interviewer/harness/answers";
import { ownWordsIn } from "../core/enum-value";
import { namingFieldsOf } from "./unnamed-row";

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
 * filled on their own. A field with a value, or an "I don't know", is an
 * answer (rule 5), so it is left alone; one left out ("skipped") is still
 * missing, and the caller does not count it as recorded (TASKS-TEDI 46);
 * an offer's kind lives on its spine row, not in a field record, so it is asked
 * for only where that row was filed without knowing it (`kindOpen`). A cost is
 * an amount and how often, or a share of each sale: the one it has means
 * the other isn't missing. A share of 0 is no cost at all, so it stands in
 * for nothing (`zeroShare`): the amount is still wanted.
 */
export function missingEntityFields<F extends { key: string; input: InputSpec }>(
  schemaKey: string,
  fields: readonly F[],
  recordedKeys: ReadonlySet<string>,
  zeroShare = false,
  kindOpen = false,
): F[] {
  return fields.filter(
    (f) =>
      !recordedKeys.has(f.key) &&
      FILLABLE_INPUTS.has(f.input.type) &&
      !(schemaKey === "offer" && f.key === "kind" && !kindOpen) &&
      !givenAnotherWay(schemaKey, f.key, recordedKeys, zeroShare),
  );
}

/**
 * Pure: the fields that count as recorded, given what the row is called. A row
 * with no name is asked for the field that names it even after a "not sure"
 * (TASKS-TEDI 127): without one, nobody can tell which row the rest is about.
 */
export function recordedForFill(
  prefix: string,
  recorded: ReadonlySet<string>,
  name: string | null,
): ReadonlySet<string> {
  if (name !== null) return recorded;
  const naming = namingFieldsOf(prefix);
  return new Set([...recorded].filter((key) => !naming.includes(key)));
}

/** Pure: a row's fields with the ones that name it first, each group in the bank's order. */
export function namingFirst<F extends { key: string }>(prefix: string, fields: readonly F[]): F[] {
  const naming = namingFieldsOf(prefix);
  return [
    ...fields.filter((f) => naming.includes(f.key)),
    ...fields.filter((f) => !naming.includes(f.key)),
  ];
}

/** Pure: a cost's field the row's other fields already stand in for. */
export const givenAnotherWay = (
  schemaKey: string,
  key: string,
  recorded: ReadonlySet<string>,
  zeroShare: boolean,
): boolean => schemaKey === "cost_item" && costHasOther(key, recorded, zeroShare);

function costHasOther(key: string, recorded: ReadonlySet<string>, zeroShare: boolean): boolean {
  const share = recorded.has("share_of_sale") && !zeroShare;
  if (key === "share_of_sale") return recorded.has("amount");
  if (key === "amount") return share;
  if (key === "cadence") return share && !recorded.has("amount");
  return false;
}

/**
 * Pure: what a saved row is called on the fact sheet's "Details still
 * missing". A sales channel has no name field, so it goes by its type, with
 * its platform when recorded ("Marketplace: Etsy"); a cost by its label,
 * else its category.
 */
export function fillRowName(
  fields: readonly { key: string; options: readonly { code: string; label: string }[] }[],
  valueOf: (key: string) => unknown,
): string | null {
  const word = (key: string): string | null => {
    const raw = valueOf(key);
    const own = ownWordsIn(raw);
    if (own !== null) return own;
    // A choice is stored as {code}; a name as text.
    const value =
      raw !== null && typeof raw === "object" && "code" in raw
        ? (raw as { code: unknown }).code
        : raw;
    if (typeof value !== "string" || value.trim() === "") return null;
    const option = fields.find((f) => f.key === key)?.options.find((o) => o.code === value);
    return option?.label ?? value.trim();
  };
  // One field is the name of these: a product's name, a role's title, a goal's own words.
  for (const key of ["name", "role_title", "statement"]) {
    if (fields.some((f) => f.key === key)) return word(key);
  }
  // A cost goes by its label, else its category ("Software").
  const label = word("label") ?? word("category");
  if (label !== null) return label;
  const type = word("type");
  const platform = word("platform");
  if (type === null) return platform;
  return platform === null || platform === type ? type : `${type}: ${platform}`;
}
