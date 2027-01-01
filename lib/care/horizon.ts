// The day a goal is due, from how long it was given (13.1): an option of the
// list, or the owner's own words where they say a length plainly ("18 months",
// "két év"). Anything else ("by Easter") is for the owner to say as a date: a
// nearest option would set a deadline they never gave. Pure; both sides use it.

import { readSpan } from "../core/interval";

const HORIZON_MONTHS: Readonly<Record<string, number>> = {
  "3_months": 3,
  "6_months": 6,
  "12_months": 12,
};

function addMonths(day: string, months: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** `horizon` as listGoals gives it: a code, or the owner's own words. Null when it names no length. */
export function deadlineFrom(horizon: string | null, setOn: string): string | null {
  if (horizon === null) return null;
  const listed = Object.hasOwn(HORIZON_MONTHS, horizon) ? HORIZON_MONTHS[horizon] : undefined;
  if (listed !== undefined) return addMonths(setOn, listed);
  const span = readSpan(horizon);
  if (span === null) return null;
  if (span.unit === "month" || span.unit === "year") {
    return addMonths(setOn, span.n * (span.unit === "year" ? 12 : 1));
  }
  const d = new Date(`${setOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + span.n * (span.unit === "week" ? 7 : 1));
  return d.toISOString().slice(0, 10);
}
