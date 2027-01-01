// Where a question handed to Lex stands (TASKS-TEDI 101, 102). Pure: the one
// reading of a look-up's row that every list and count of open questions uses
// (lib/profile/open-questions), so no screen can count one another leaves out.
//
// A look-up says something only while its field still holds "not sure". The
// field's own record is never touched by it (rule 5).

import type { FieldStatus } from "../../core/field-status";

export type Standing =
  /** Lex is looking: nothing for the person to do, so it is in no list. */
  | "looking"
  /** An answer waits for the person's yes: one thing open. */
  | "found"
  /** Nothing found: asked once more, in other words. Open. */
  | "back"
  /** Asked once more and passed over: open, as any skipped question is. */
  | "passed"
  /** Asked once more and still "not sure": in no list until they open it themselves. */
  | "given_up";

export type LookUps = ReadonlyMap<string, Standing>;
export const NO_LOOK_UPS: LookUps = new Map();

/** What of a look-up's row says where it stands. */
export interface LookUpRow {
  field_key: string;
  state: "looking" | "found" | "not_found" | "confirmed" | "declined";
  passed_at: string | null;
  given_up_at: string | null;
  closed_at: string | null;
}

/** Pure: where one look-up stands; null when it no longer says anything about its question. */
export function standingOf(
  row: Omit<LookUpRow, "field_key">,
  status: FieldStatus | undefined,
): Standing | null {
  if (row.closed_at !== null || status !== "unknown") return null;
  switch (row.state) {
    case "looking":
    case "found":
      return row.state;
    case "not_found":
      if (row.given_up_at !== null) return "given_up";
      return row.passed_at !== null ? "passed" : "back";
    default:
      return null;
  }
}

/** Pure: every standing look-up of a business, by the field its question writes. */
export function lookUpsOf(
  rows: readonly LookUpRow[],
  statusOf: (key: string) => FieldStatus | undefined,
): LookUps {
  return new Map(
    rows.flatMap((r) => {
      const standing = standingOf(r, statusOf(r.field_key));
      return standing === null ? [] : [[r.field_key, standing] as const];
    }),
  );
}

/** Pure: with Lex, or given up on: in no list of questions and in no count. */
export const isHeld = (s: Standing | undefined): boolean => s === "looking" || s === "given_up";

/* ── how many times "not sure" ── */

/** "Not sure" this many times on one question, and Lex looks without being asked. */
export const TIMES_NOT_SURE = 5;

/** The note of a record written when an "I don't know" is only passed over again: no new answer. */
export const PASSED_OVER_NOTE = "passed over again, still not known";
/** The note of a record written when the question is handed to Lex. */
export const HANDED_NOTE = "handed to ScaleX to look up";

const GAPS_NOT_CHOSEN: ReadonlySet<string> = new Set([PASSED_OVER_NOTE, HANDED_NOTE]);

/**
 * Pure: how many times the person chose "not sure" since they last knew.
 * `history`: the field's records, newest first. Every choice writes its own
 * record (rule 3), and only a choice counts: a skip, a question passed over
 * and one handed to Lex do not (rule 5).
 */
export function timesNotSure(
  history: readonly { status: FieldStatus; note: string | null; source: unknown }[],
): number {
  let times = 0;
  for (const r of history) {
    if (r.status === "answered" || r.status === "inferred") break;
    const kind = (r.source as { kind?: unknown } | null)?.kind;
    if (
      r.status === "unknown" &&
      (kind === "owner_input" || kind === "conversation") &&
      !GAPS_NOT_CHOSEN.has(r.note ?? "")
    ) {
      times += 1;
    }
  }
  return times;
}

/**
 * Pure: whether the person came back to a "not sure" and left it as it is:
 * chosen again, or passed over. `history` as above. The first time is an
 * answer they may still think about; the second is their answer.
 */
export function leftNotSure(
  history: readonly { status: FieldStatus; note: string | null; source: unknown }[],
): boolean {
  let times = 0;
  for (const r of history) {
    if (r.status !== "unknown") break;
    const kind = (r.source as { kind?: unknown } | null)?.kind;
    if ((kind === "owner_input" || kind === "conversation") && r.note !== HANDED_NOTE) times += 1;
  }
  return times >= 2;
}

/* ── what there is to look at ── */

/** The business's own website and its connected accounts, as one line that says what was looked at. */
export function lookedWith(site: string | null, providers: readonly string[]): string {
  return JSON.stringify({ site, providers: [...providers].sort() });
}

/** In place of that line, for a question Lex never looks for (./offered): nothing new makes it look. */
export const NEVER_LOOKED = "never";

/** Pure: a website or an account that was not there the last time. Losing one is no reason to look again. */
export function somethingNew(before: string | null, now: string): boolean {
  if (before === null) return true;
  if (before === NEVER_LOOKED) return false;
  const read = (s: string) => JSON.parse(s) as { site: string | null; providers: string[] };
  const was = read(before);
  const is = read(now);
  return (
    (is.site !== null && is.site !== was.site) ||
    is.providers.some((p) => !was.providers.includes(p))
  );
}
