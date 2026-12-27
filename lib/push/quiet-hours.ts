// The hours in which no phone alert goes (TASKS-TEDI 80). Pure and safe in
// the browser: the Phone notifications card, the API and ./plan read the
// same rule here.
//
// They belong to the business, like the one alert a day they work with:
// every phone it alerts keeps them, on the business's own clock, and an
// owner sets them. Never set, they are 21:00 to 08:00.
//
// Whole hours, read off the clock on the wall:
//   21 to 8  over midnight: from 21:00 until 08:00 the next day.
//   1 to 6   inside one day: from 01:00 until 06:00.
//   the same hour twice: no quiet hours, an alert may come at any hour. One
//   still waits for the day's cap, until DEFAULT_QUIET's 08:00.
//   One hour open and no more (7 to 6) can't be set: what waited goes on a
//   beat that runs once in each hour of UTC (app/api/cron/push-held), and where
//   the clock is half an hour off UTC it could miss that hour day after day.
//   Two open hours always hold a whole one of UTC's.

export interface QuietHours {
  /** The first quiet hour, 0 to 23. */
  from: number;
  /** The hour alerts start again, 0 to 23. */
  until: number;
}

export const DEFAULT_QUIET: Readonly<QuietHours> = { from: 21, until: 8 };

/** Every hour a clock shows, for the card's two choices. */
export const HOURS: readonly number[] = Array.from({ length: 24 }, (_, h) => h);

export const isHour = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 23;

/** Pure: the hours a request or a row holds, or null when they aren't two whole hours. */
export function parseQuiet(from: unknown, until: unknown): QuietHours | null {
  return isHour(from) && isHour(until) ? { from, until } : null;
}

export const hasQuiet = (q: QuietHours): boolean => q.from !== q.until;

/** Whether at least two hours of the day stay open (above). */
export const leavesRoom = (q: QuietHours): boolean => (q.until + 1) % 24 !== q.from;

export function isQuietHour(hour: number, q: QuietHours): boolean {
  return q.from < q.until
    ? hour >= q.from && hour < q.until
    : q.from > q.until && (hour >= q.from || hour < q.until);
}

/** "08:00". */
export const hourText = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;
