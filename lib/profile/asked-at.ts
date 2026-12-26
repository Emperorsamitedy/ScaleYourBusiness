// When a question still open was first put to the person: the date in the
// bell's list and on its row in the fact sheet. Read from what is recorded,
// never guessed. Two things say a question was asked: the form saying it
// showed it (intake_events' question_shown), and the oldest record the person
// themselves left in the question's field, which a skip and an answer since
// taken back both are (rule 3 keeps every one). A value Lex worked out, read
// on a page or measured was asked of nobody, so it gives no date; and a
// question with neither has none.

import { and, eq, inArray, min, sql } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords, intakeEvents } from "../../db/schema";

/** Pure: the earlier of the two records, as an instant; null when there is neither. */
export function firstAsked(
  shown: string | null | undefined,
  recorded: string | null | undefined,
): string | null {
  const times = [shown, recorded]
    .map((at) => (at ? Date.parse(at) : Number.NaN))
    .filter((t) => Number.isFinite(t));
  return times.length === 0 ? null : new Date(Math.min(...times)).toISOString();
}

/** When each of these questions was first asked, by question id. Never asked = not in the map. */
export async function firstAskedAt(
  profileId: string,
  questions: readonly { id: string; writes_to: string }[],
): Promise<Map<string, string>> {
  if (questions.length === 0) return new Map();
  const [shown, recorded] = await Promise.all([
    db
      .select({ id: intakeEvents.question_id, at: min(intakeEvents.at) })
      .from(intakeEvents)
      .where(
        and(
          eq(intakeEvents.profile_id, profileId),
          eq(intakeEvents.kind, "question_shown"),
          inArray(
            intakeEvents.question_id,
            questions.map((q) => q.id),
          ),
        ),
      )
      .groupBy(intakeEvents.question_id),
    db
      .select({ key: fieldRecords.field_key, at: min(fieldRecords.recorded_at) })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          inArray(
            fieldRecords.field_key,
            questions.map((q) => q.writes_to),
          ),
          sql`${fieldRecords.source} ->> 'kind' = 'owner_input'`,
        ),
      )
      .groupBy(fieldRecords.field_key),
  ]);
  const shownAt = new Map(shown.map((r) => [r.id, r.at]));
  const recordedAt = new Map(recorded.map((r) => [r.key, r.at]));
  const out = new Map<string, string>();
  for (const q of questions) {
    const at = firstAsked(shownAt.get(q.id), recordedAt.get(q.writes_to));
    if (at !== null) out.set(q.id, at);
  }
  return out;
}

/**
 * Pure: the order the bell lists them in. What has already been asked comes
 * first, the longest waiting at the top; the rest keep the order given.
 */
export function longestWaitingFirst<Q extends { asked_at: string | null }>(
  questions: readonly Q[],
): Q[] {
  const asked = questions.filter((q) => q.asked_at !== null);
  const never = questions.filter((q) => q.asked_at === null);
  asked.sort((a, b) => Date.parse(a.asked_at as string) - Date.parse(b.asked_at as string));
  return [...asked, ...never];
}
