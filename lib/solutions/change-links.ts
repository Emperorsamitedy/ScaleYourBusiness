// Where each fact under a finding is changed (TASKS-TEDI 173): every row ends
// in "Change", so a wrong or missing answer is put right from the report. An
// answer of theirs opens with what it says now, a missing one opens its
// question. What an account measured or ScaleX worked out has no link: it
// changes when what it rests on does.

import { displaySourceKind } from "../connectors/measured";
import { VALUE_BEARING_STATUSES } from "../core/field-status";
import type { FieldStatus } from "../core/field-status";
import { isConfirmed } from "../core/source-ref";
import { ENTITY_KEY } from "../intake/record-view";
import { loadRecords, rowLists } from "../intake/service";
import { applicableQuestions } from "../resolver/applicability";

interface Held {
  status: string;
  source: unknown;
}

/** Pure: the link for one fact, or null. `asks` is what its question is asked by: its id, or the row's own key. */
export function changeHref(
  key: string,
  held: Held | undefined,
  asks: string | null,
): string | null {
  if (asks === null) return null;
  const known = held !== undefined && VALUE_BEARING_STATUSES.has(held.status as FieldStatus);
  if (!known) return `/intake?ask=${encodeURIComponent(asks)}`;
  const theirs =
    ["owner_input", "conversation"].includes(displaySourceKind(held.source)) ||
    isConfirmed(held.source);
  return theirs ? `/intake?change=${encodeURIComponent(key)}` : null;
}

/** The links of a report's facts, by their key; a fact without one is absent. */
export async function changeLinks(
  profileId: string,
  keys: readonly string[],
): Promise<Record<string, string>> {
  const [applicable, view] = await Promise.all([
    applicableQuestions(profileId),
    loadRecords(profileId),
  ]);
  const lists = rowLists(applicable, view);
  const asked = new Map(
    applicable
      .filter((q) => (q.input as { type?: unknown }).type !== "file")
      .map((q) => [q.writes_to as string, q.id as string]),
  );
  const out: Record<string, string> = {};
  for (const key of new Set(keys)) {
    const [, prefix, id] = ENTITY_KEY.exec(key) ?? [];
    const asks = id
      ? lists.some((l) => l.prefix === prefix && l.ids.includes(id))
        ? key
        : null
      : (asked.get(key) ?? null);
    const href = changeHref(key, view.byKey.get(key), asks);
    if (href !== null) out[key] = href;
  }
  return out;
}
