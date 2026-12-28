// When customers buy: a usual week, hour by hour, in the business's own clock.
//
// Each weekday-hour is its mean over the measured days of that weekday, and
// every share is out of that usual week. A trading day runs from 05:00 to
// 05:00 (lib/hours/trading), so Friday's sale at one in the morning is
// Friday's; hours after midnight are 24, 25 …
//
// The best hours are found, not assumed: every four-hour window, on its best
// one to seven weekdays. Said of two to six days ("three evenings"), it must lie
// wholly inside the part of the day it is named by; otherwise its hours name it.
// What wins is the block that takes the most above an even spread. A block's
// best single week is not counted when choosing, so one big order can't make a
// habit; the share printed is what was really taken.

import { mean, sum, weekdayOf } from "./maths";

export const HOURS_FIGURE = {
  weeks: 12,
  /** Measured days of each weekday before a usual week can be told. */
  min_weeks: 4,
  /** Day-hours with a sale in them before the shape means anything. */
  min_selling: 60,
  /** Hours in the block looked for. */
  block: 4,
  /** The block must take this many times its even share… */
  stands_out: 1.3,
  /** …and a few days are named over all seven only when each beats the others by this. */
  days_apart: 1.4,
  /** The parts of the day a block may be named by: all four hours lie inside it. */
  parts: [
    ["morning", 5, 12],
    ["midday", 11, 15],
    ["afternoon", 13, 18],
    ["evening", 17, 23],
    ["night", 22, 29],
  ],
  /** With nothing standing out, a block that alone holds this much of the week is still said. */
  mostly: 0.6,
  /** An hour is one of the business's hours with this share of the busiest one. */
  open_share: 0.05,
  /** A weekday with less than this share of the week is a day off. */
  day_off: 0.02,
  first: 5,
  last: 29,
} as const;

export type PartOfDay = (typeof HOURS_FIGURE.parts)[number][0];

export interface HoursFigure {
  source: string;
  /** Money taken, or orders where no money by the hour is measured. */
  measure: "sales" | "orders";
  currency: string | null;
  /** Mean of each hour of the usual week: [Monday … Sunday][hour 5 … 28]. Minor units, or orders. */
  week: number[][];
  /** Each weekday's share of the usual week. */
  shares: number[];
  /** The hours drawn. */
  from: number;
  to: number;
  best: {
    /** The part of the day all its hours lie in; always there when it is said of several days. */
    part: PartOfDay | null;
    from: number;
    to: number;
    /** Every day that sells, or a few that stand apart. */
    every: boolean;
    /** 0 Monday … 6 Sunday, in order. */
    days: number[];
    share: number;
  } | null;
  /** Measured weeks behind it: the most any weekday has. */
  weeks: number;
}

export type HoursResult =
  | { status: "ready"; figure: Omit<HoursFigure, "source" | "measure" | "currency"> }
  | { status: "not_yet"; reason: "weeks" | "selling"; have: number; need: number };

/** Pure: what each trading day took by the hour, and which days were measured. */
export function hoursFigure(
  byDay: ReadonlyMap<string, ReadonlyMap<number, number>>,
  measured: readonly string[],
): HoursResult {
  const H = HOURS_FIGURE;
  const by: string[][] = Array.from({ length: 7 }, () => []);
  for (const d of measured) by[weekdayOf(d)]!.push(d);
  const have = Math.min(...by.map((d) => d.length));
  if (have < H.min_weeks) return { status: "not_yet", reason: "weeks", have, need: H.min_weeks };
  const of = (day: string, h: number) => Math.max(0, byDay.get(day)?.get(h) ?? 0);
  const hours = Array.from({ length: H.last - H.first }, (_, i) => H.first + i);
  const selling = sum(measured.map((d) => hours.filter((h) => of(d, h) > 0).length));
  if (selling < H.min_selling)
    return { status: "not_yet", reason: "selling", have: selling, need: H.min_selling };

  const means = by.map((days) => hours.map((h) => mean(days.map((d) => of(d, h)))));
  const total = sum(means.flat());
  const perHour = hours.map((_, i) => sum(means.map((d) => d[i]!)));
  const busiest = Math.max(...perHour);
  const active = hours.filter((_, i) => perHour[i]! >= busiest * H.open_share);

  // A weekday that sells next to nothing is a day off, not a quiet day.
  const openDays = means.flatMap((d, i) => (sum(d) > total * H.day_off ? [i] : []));
  const block = (weekday: number, a: number) =>
    by[weekday]!.map((d) => sum(Array.from({ length: H.block }, (_, i) => of(d, a + i))));
  const even = (days: number) => (days * H.block) / (openDays.length * active.length);
  // Two blocks are compared on what they take when their best week is left out.
  const steady = (xs: readonly number[]) => (sum(xs) - Math.max(...xs)) / (xs.length - 1);
  const calm = sum(
    by.map((_, d) => {
      const all = by[d]!.map((day) => sum(hours.map((h) => of(day, h))));
      return steady(all);
    }),
  );
  let best: HoursFigure["best"] = null;
  let most = 0;
  if (active.length > H.block && calm > 0) {
    for (let from = H.first; from + H.block <= H.last; from++) {
      const part = H.parts.find(([, a, b]) => from >= a && from + H.block <= b)?.[0] ?? null;
      const ranked = openDays
        .map((d) => ({
          d,
          calm: steady(block(d, from)) / calm,
          real: mean(block(d, from)) / total,
        }))
        .sort((x, y) => y.calm - x.calm || x.d - y.d);
      // Where some days clearly beat the rest, those days are the news and not the whole week.
      let apart = false;
      for (let k = 1; k <= ranked.length; k++) {
        const top = ranked.slice(0, k);
        const next = ranked[k];
        if (next && top[k - 1]!.calm < next.calm * H.days_apart) continue;
        if (next) apart = true;
        const every = !next;
        // Said of several days, the hours need a name.
        if (every ? apart : part === null && k > 1) continue;
        const share = sum(top.map((x) => x.calm));
        const real = sum(top.map((x) => x.real));
        if (Math.min(share, real) < even(k) * H.stands_out) continue;
        if (share - even(k) <= most) continue;
        most = share - even(k);
        best = {
          part,
          from,
          to: from + H.block,
          every,
          days: top.map((x) => x.d).sort((x, y) => x - y),
          share: real,
        };
      }
    }
  }
  // A shop open on one day, or hardly longer than a block, has nothing for its
  // hours to stand out from. They are its answer all the same: not "spread out".
  if (best === null && openDays.length > 0) {
    const taken = (a: number, b: number) =>
      sum(openDays.map((d) => sum(means[d]!.slice(a - H.first, b - H.first)))) / total;
    const all = { from: Math.min(...active), to: Math.max(...active) + 1 };
    const blocks = Array.from({ length: H.last - H.first - H.block + 1 }, (_, i) => ({
      from: H.first + i,
      to: H.first + i + H.block,
    }));
    const { from, to } =
      openDays.length === 1
        ? all
        : blocks.reduce((x, y) => (taken(y.from, y.to) > taken(x.from, x.to) + 1e-9 ? y : x));
    const share = taken(from, to);
    if (openDays.length === 1 || share > H.mostly) {
      const part = H.parts.find(([, a, b]) => from >= a && to <= b)?.[0] ?? null;
      const some = openDays.length === 1 || (openDays.length < 7 && part !== null);
      best = { part, from, to, every: !some, days: openDays, share };
    }
  }
  const lo = Math.min(...active, best?.from ?? 99);
  const hi = Math.max(...active.map((h) => h + 1), best?.to ?? 0);
  return {
    status: "ready",
    figure: {
      week: means.map((d) => d.map((v) => Math.round(v * 100) / 100)),
      shares: means.map((d) => sum(d) / total),
      ...drawn(lo, hi),
      best,
      weeks: Math.max(...by.map((d) => d.length)),
    },
  };
}

/** Pure: the weekday an hour of a trading day is called by: after midnight it is already the next one. */
export const nameDay = (weekday: number, hour: number): number =>
  hour >= 24 ? (weekday + 1) % 7 : weekday;

/** The hours drawn: the business's own with an hour's room, twelve at least, inside one trading day. */
function drawn(lo: number, hi: number): { from: number; to: number } {
  const H = HOURS_FIGURE;
  let from = Math.max(H.first, lo - 1);
  let to = Math.min(H.last, hi + 1);
  while (to - from < 12) {
    if (from > H.first) from--;
    if (to - from < 12 && to < H.last) to++;
  }
  return { from, to };
}

/** Pure, for the drawing: a day's hours as one smooth hill, on `at` (hours); its area is the day's. */
export function hillOf(hours: readonly number[], at: readonly number[]): number[] {
  const wide = 0.7;
  return at.map((x) =>
    sum(
      hours.map((v, i) => {
        const u = (HOURS_FIGURE.first + i + 0.5 - x) / wide;
        return Math.abs(u) > 4 ? 0 : (v * Math.exp(-(u * u) / 2)) / (wide * Math.sqrt(2 * Math.PI));
      }),
    ),
  );
}
