// Did the forecasts come true: every forecast with a result, on one scale.
//
// 0 and 1 are the two ends of the range Lex gave, whatever it was a range of:
// money, a count, or days. What happened lands inside it or out of it. The
// verdict is the one on record (lib/forecasts/grade.ts), never judged again
// here; a forecast nobody can tell about is counted apart and has no dot.

import type { TrackRow, TrackView } from "../forecasts/view";
import { daysApart } from "./maths";

export const TRACK_FIGURE = {
  /** Dots drawn, the newest. */
  shown: 12,
  /** Half and more inside is "some"; under half is said as few. */
  most: 0.5,
  /** A range that is one value has no width: this share of it stands in. */
  single: 0.1,
  /** How far outside the range a dot is still drawn at its own place. */
  edge: 0.42,
} as const;

/** A forecast's columns, with what happened. */
export type TrackedRow = Pick<
  TrackRow,
  | "id"
  | "kind"
  | "unit"
  | "subject"
  | "window_start"
  | "window_end"
  | "low_minor"
  | "high_minor"
  | "currency"
  | "low_num"
  | "high_num"
  | "low_date"
  | "high_date"
  | "graded_at"
  | "verdict"
> & {
  metric: string;
  actual_minor: number | null;
  actual_num: string | null;
  actual_date: string | null;
};

export interface TrackDot {
  id: string;
  kind: string;
  /** "revenue.daily", "orders.daily": which week's figure it was. */
  metric: string;
  subject: string;
  /** The day the forecast was about: the week's first day, or the last day of its window. */
  day: string;
  unit: "money" | "count" | "date";
  currency: string | null;
  low: number | string;
  high: number | string;
  actual: number | string | null;
  verdict: "inside" | "above" | "below";
  /** Where it landed: 0 the low end, 1 the high end. */
  at: number;
  /** It landed further out than the drawing goes. */
  far: boolean;
}

export type TrackCase = "all" | "some" | "few" | "none";

export interface TrackFigure {
  case: TrackCase;
  inside: number;
  graded: number;
  cant_tell: number;
  waiting: number;
  /** Oldest first, at most TRACK_FIGURE.shown. */
  dots: TrackDot[];
}

/** Pure: where a result lies on its own range, 0 the low end and 1 the high; null when it isn't on record. */
export function placeOf(r: TrackedRow): number | null {
  const on = (low: number, high: number, v: number) => {
    if (high > low) return (v - low) / (high - low);
    if (v === low) return 0.5;
    const width = Math.max(Math.abs(low) * TRACK_FIGURE.single, 1);
    return 0.5 + (v - low) / width;
  };
  if (r.unit === "money" && r.low_minor !== null && r.high_minor !== null) {
    return r.actual_minor === null ? null : on(r.low_minor, r.high_minor, r.actual_minor);
  }
  if (r.unit === "count" && r.low_num !== null && r.high_num !== null) {
    return r.actual_num === null
      ? null
      : on(Number(r.low_num), Number(r.high_num), Number(r.actual_num));
  }
  if (r.unit === "date" && r.low_date && r.high_date) {
    // A day has a width of its own: the range runs from its first morning to its last night.
    return r.actual_date === null
      ? null
      : (daysApart(r.low_date, r.actual_date) + 0.5) / (daysApart(r.low_date, r.high_date) + 1);
  }
  return null;
}

const VERDICTS = ["inside", "above", "below"] as const;

/** Pure: a forecast with a result as a dot; null when it has none. */
export function dotOf(r: TrackedRow): TrackDot | null {
  const verdict = VERDICTS.find((v) => v === r.verdict);
  if (r.graded_at === null || !verdict) return null;
  const { edge } = TRACK_FIGURE;
  const place = placeOf(r) ?? (verdict === "inside" ? 0.5 : verdict === "above" ? 9 : -9);
  // The side is the verdict's own; the place only says how far along.
  const at =
    verdict === "inside"
      ? Math.min(1, Math.max(0, place))
      : verdict === "above"
        ? Math.min(1 + edge, Math.max(1.05, place))
        : Math.max(-edge, Math.min(-0.05, place));
  const unit = r.unit === "money" || r.unit === "date" ? r.unit : "count";
  const [low, high, actual] =
    unit === "money"
      ? [r.low_minor!, r.high_minor!, r.actual_minor]
      : unit === "date"
        ? [r.low_date!, r.high_date!, r.actual_date]
        : [Number(r.low_num), Number(r.high_num), r.actual_num === null ? null : +r.actual_num];
  return {
    id: r.id,
    kind: r.kind,
    metric: r.metric,
    subject: r.subject,
    day: r.kind === "season_week" ? r.window_start : r.window_end,
    unit,
    currency: r.currency,
    low,
    high,
    actual,
    verdict,
    at: Math.round(at * 1000) / 1000,
    far: verdict === "above" ? place > 1 + edge : verdict === "below" ? place < -edge : false,
  };
}

/** Pure: the figure, its counts the track record's own; null when none has a result to draw. */
export function trackFigure(
  rows: readonly TrackedRow[],
  record: Pick<TrackView, "inside" | "graded" | "cant_tell" | "waiting">,
): TrackFigure | null {
  const dots = rows
    .map(dotOf)
    .filter((d): d is TrackDot => d !== null)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id < b.id ? -1 : 1))
    .slice(-TRACK_FIGURE.shown);
  const { inside, graded, cant_tell, waiting } = record;
  if (graded === 0 || dots.length === 0) return null;
  return {
    case:
      inside === graded
        ? "all"
        : inside === 0
          ? "none"
          : inside / graded >= TRACK_FIGURE.most
            ? "some"
            : "few",
    inside,
    graded,
    cant_tell,
    waiting,
    dots,
  };
}
