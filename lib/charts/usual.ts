// Sales against a usual day (specs/chart-screens-v1.md, design 6). Pure and
// safe in the browser.
//
// "Usual" is the anomaly layer's own (lib/anomaly/baseline): the 28 days
// before a day, each weekday against its own kind, and a band of three times
// the usual surprise either side. One odd day is ordinary; two in a row on
// the same side are not. The drawn band is that rule's own edges, so the
// chart and an alert on Watching can't disagree.

import type { Series } from "../anomaly/baseline";
import {
  MAD_K,
  MIN_BASELINE_DAYS,
  BASELINE_WINDOW_DAYS,
  RUN_DAYS,
  evaluateDay,
  shiftDay,
} from "../anomaly/baseline";

export interface UsualPoint {
  date: string;
  value: number;
  /** The band's edges that day; null while too few days are known. */
  low: number | null;
  high: number | null;
  /** Part of two or more days in a row outside the band, and which side. */
  off: "under" | "over" | null;
}

export type UsualState =
  /** Too few days to know what is usual; the day it will be known, if a day is measured every day. */
  | { kind: "learning"; ready_on: string }
  | { kind: "usual" }
  /** Outside now: how many days, and how much less or more than usual they brought. */
  | { kind: "under" | "over"; days: number; amount: number; from: string; to: string }
  /** Under within the last week and back since. */
  | { kind: "back"; days: number; amount: number; from: string; to: string };

export interface UsualModel {
  points: UsualPoint[];
  state: UsualState;
  /** The last seven days on the calendar: what they brought, and how many of them were measured. */
  week: { total: number; days: number };
}

const WEEK = 7;

/** Pure: the last `show` measured days, each against its own usual, and what they say. */
export function usualModel(
  days: readonly { date: string; value: number }[],
  show: number,
): UsualModel | null {
  const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : 1));
  const last = sorted.at(-1);
  if (!last) return null;
  const series: Series = new Map(sorted.map((d) => [d.date, d.value]));
  const drawn = sorted.slice(-Math.max(1, show));
  // The days just before the drawn ones too, so a run that began there is whole.
  const read = sorted.slice(-(Math.max(1, show) + RUN_DAYS));
  const verdict = new Map(read.map((d) => [d.date, evaluateDay(series, d.date)]));
  const side = (date: string): "under" | "over" | null => {
    const v = verdict.get(date);
    return v?.beyond ? (v.direction === "drop" ? "under" : "over") : null;
  };
  /** The run of days on one side that this day belongs to. */
  const run = (date: string): string[] => {
    const s = side(date);
    if (s === null) return [];
    const out = [date];
    for (let d = shiftDay(date, -1); side(d) === s; d = shiftDay(d, -1)) out.unshift(d);
    for (let d = shiftDay(date, 1); side(d) === s; d = shiftDay(d, 1)) out.push(d);
    return out;
  };
  const points = drawn.map((d): UsualPoint => {
    const v = verdict.get(d.date) ?? null;
    return {
      date: d.date,
      value: d.value,
      low: v === null ? null : Math.max(0, v.expected - MAD_K * v.baseline.scale),
      high: v === null ? null : v.expected + MAD_K * v.baseline.scale,
      off: run(d.date).length >= RUN_DAYS ? side(d.date) : null,
    };
  });

  const from = shiftDay(last.date, -(WEEK - 1));
  const inWeek = sorted.filter((d) => d.date >= from);
  const week = { total: inWeek.reduce((n, d) => n + d.value, 0), days: inWeek.length };

  const told = (dates: string[], kind: "under" | "over" | "back"): UsualState => ({
    kind,
    days: dates.length,
    amount: Math.round(
      Math.abs(dates.reduce((n, d) => n + verdict.get(d)!.actual - verdict.get(d)!.expected, 0)),
    ),
    from: dates[0]!,
    to: dates.at(-1)!,
  });
  const now = verdict.get(last.date) ?? null;
  let state: UsualState = { kind: "usual" };
  if (now === null) {
    const since = shiftDay(last.date, -(BASELINE_WINDOW_DAYS - 1));
    const known = sorted.filter((d) => d.date >= since).length;
    state = {
      kind: "learning",
      ready_on: shiftDay(last.date, Math.max(1, MIN_BASELINE_DAYS - known + 1)),
    };
  } else {
    const current = run(last.date);
    if (current.length >= RUN_DAYS) state = told(current, side(last.date)!);
    else {
      const quiet = [...inWeek]
        .reverse()
        .map((d) => run(d.date))
        .find((r) => r.length >= RUN_DAYS && side(r[0]!) === "under");
      if (quiet) state = told(quiet, "back");
    }
  }
  return { points, state, week };
}
