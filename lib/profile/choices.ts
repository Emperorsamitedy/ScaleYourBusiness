// A choice with what stands beside it, read in one query for the readers of
// lib/core/own-words.ts: the answer, what its own words are nearest to, and
// the words an older answer kept in a twin. Nothing here decides anything.

import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db";
import type { DbTx } from "../../db";
import { fieldRecords } from "../../db/schema";
import type { Facts, FactLike } from "../core/own-words";
import { besideWhich, nearestKey, twinKey } from "../core/own-words";
import { isOwnersAnswer } from "../core/source-ref";

/** A fact as it stands on record, with what its weight is. */
export interface ChoiceRow extends FactLike {
  status: string;
  source: unknown;
  note: string | null;
  confidence: string;
}
export type Choices = Map<string, ChoiceRow>;

/** Pure: the keys to read for these choices: each with its nearest and its old twin. */
export const choiceKeys = (keys: readonly string[]): string[] =>
  keys.flatMap((k) => [k, nearestKey(k), twinKey(k)]);

/**
 * Pure: the same facts without an answer that isn't the owner's own (one
 * ScaleX worked out and nobody said yes to). What stands beside an answer is
 * left in: its own reader says how much it is worth.
 */
export function ownersFacts(
  facts: ReadonlyMap<string, FactLike & { status: string }>,
): (key: string) => FactLike | undefined {
  return (key) => {
    const f = facts.get(key);
    const beside = besideWhich(key);
    return f && (isOwnersAnswer(f) || (beside !== null && facts.has(beside))) ? f : undefined;
  };
}

/** These choices as they stand now. */
export async function readChoices(
  profileId: string,
  keys: readonly string[],
  tx?: DbTx,
): Promise<Choices> {
  const rows = await (tx ?? db)
    .select({
      key: fieldRecords.field_key,
      value: fieldRecords.value,
      status: fieldRecords.status,
      source: fieldRecords.source,
      note: fieldRecords.note,
      confidence: fieldRecords.confidence,
    })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        inArray(fieldRecords.field_key, choiceKeys(keys)),
        isNull(fieldRecords.superseded_at),
      ),
    );
  return new Map(rows.map(({ key, ...row }) => [key, row]));
}

/** readChoices, the owner's own answers only, as the readers take them. */
export const readOwnersChoices = async (
  profileId: string,
  keys: readonly string[],
  tx?: DbTx,
): Promise<Facts> => ownersFacts(await readChoices(profileId, keys, tx));
