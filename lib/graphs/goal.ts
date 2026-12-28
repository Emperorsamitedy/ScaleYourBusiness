// How likely the goal is: where the business is, and the many ways it could go
// to the goal's deadline.
//
// The ruler is the goal's own (lib/care/progress.ts): the last 28 days, as a
// figure per 30 days. A goal is reached when that figure, on the deadline, is
// at the target or past it.
//
// Weeks are blocks of seven days ending yesterday. A week is a level that may
// wander and may be growing, plus chance; how much of each is read from this
// business's own weeks. Everything the weeks leave open stays open: each run
// draws its own level, growth, wander and noise from what fits them. Growth is
// assumed only when it is clear; otherwise the runs lean neither way. With more
// than a year measured, each week is set against the same week a year before,
// so a Christmas is not taken for growth.

import type { GoalMeasure } from "../care/goal-measure";
import {
  addDays,
  daysApart,
  density,
  mean,
  median,
  normal,
  quantile,
  rng,
  seedOf,
  sorted,
  sum,
} from "./maths";

export const GOAL_FIGURE = {
  runs: 1000,
  /** Runs drawn as hairlines. */
  shown: 32,
  /** The edges of the bands, and the middle. */
  quantiles: [0.05, 0.2, 0.38, 0.5, 0.62, 0.8, 0.95],
  /** Measured weeks needed before a chance is given. */
  min_weeks: 8,
  /** Weeks the level and the growth are read from, at most. */
  fit_weeks: 26,
  /** Without a year to go by, no further ahead than this many times the weeks measured. */
  reach: 2,
  /** Measured days a week needs to count, and the 28 days need (progress.ts's own). */
  week_days: 5,
  window_days: 28,
  min_window_days: 21,
  /** Weeks with a year-old partner needed to set this year against the last. */
  min_pairs: 3,
  /** Weeks of the past drawn. */
  drawn_weeks: 16,
  /** Growth counts as clear when it is this many of its own deviations from none. */
  clear: 1.5,
  /** From here up it is likely, and from here down unlikely; between, too close to call. */
  likely: 0.6,
  unlikely: 0.4,
} as const;

/** How much growth a week is plausible before looking: a share of the level. */
const GROWTH = { plain: 0.015, yearly: 0.007 } as const;
/** The wander against the noise (standard deviations), and how plausible each is before looking. */
const WANDER = [0, 0.14, 0.25, 0.45, 0.8, 1.4] as const;
const WANDER_PRIOR = [0.22, 0.2, 0.2, 0.17, 0.13, 0.08] as const;

export type GoalCase =
  | "likely"
  | "even"
  | "unlikely"
  /** At the target already: likely, or not, to still be there on the deadline. */
  | "holding"
  | "slipping"
  /** The deadline is behind us. */
  | "past_hit"
  | "past_missed";

export interface GoalFigure {
  goal_id: string;
  case: GoalCase;
  metric: GoalMeasure["metric"];
  direction: GoalMeasure["direction"];
  currency: string | null;
  target: number;
  deadline: string;
  /** The last measured day read: yesterday, or the deadline once it has passed. */
  from: string;
  now: number;
  /** The 28-day figure at the end of each week so far. */
  past: { day: string; v: number }[];
  /** Days from `from` of each place drawn ahead; the last is the deadline. */
  at: number[];
  bands: number[][];
  paths: number[][];
  ends: { at: number[]; k: number[] } | null;
  /** The share of runs that reach the target on the deadline; null once it has passed. */
  chance: number | null;
  growth: "up" | "down" | "none";
  /** Whether last year's same weeks were used. */
  yearly: boolean;
  weeks_read: number;
  source: string;
}

export interface GoalInputs {
  goal_id: string;
  measure: Pick<GoalMeasure, "metric" | "direction" | "currency" | "deadline" | "target_per_30d">;
  /** The goal's measured daily series. */
  values: ReadonlyMap<string, number>;
  /** The owner's date; read up to the day before. */
  today: string;
  source: string;
}

export type GoalResult =
  | { status: "ready"; figure: GoalFigure }
  | { status: "not_yet"; reason: "weeks" | "long" | "gap" | "zero"; have: number; need: number };

/* ── the past, measured the goal's own way ── */

const averageOver = (
  values: ReadonlyMap<string, number>,
  to: string,
  days: number,
  least: number,
): number | null => {
  const xs: number[] = [];
  for (let i = 0; i < days; i++) {
    const v = values.get(addDays(to, -i));
    if (v !== undefined) xs.push(v);
  }
  return xs.length >= least ? mean(xs) * 30 : null;
};
/** The last 28 days to `day`, per 30 days; null when too few of them were measured. */
export const levelOn = (values: ReadonlyMap<string, number>, day: string): number | null =>
  averageOver(values, day, GOAL_FIGURE.window_days, GOAL_FIGURE.min_window_days);

/** The 28 days to `t` weeks ahead, from whole weeks (0 the latest measured, 1 the next …). */
export function rolling(week: (i: number) => number | null, t: number): number {
  const k = Math.floor(t);
  const part = t - k;
  let total = 0;
  let weight = 0;
  for (const [i, w] of [
    [k + 1, part],
    [k, 1],
    [k - 1, 1],
    [k - 2, 1],
    [k - 3, 1 - part],
  ] as const) {
    const v = w > 0 ? week(i) : null;
    if (v === null) continue;
    total += w * v;
    weight += w;
  }
  return weight > 0 ? total / weight : Number.NaN;
}

/* ── what fits the weeks ── */

interface State {
  /** This state's share of the belief, and its noise and wander. */
  p: number;
  noise: number;
  wander: number;
  level: number;
  growth: number;
  /** Variances and covariance of the level and the growth. */
  ll: number;
  lg: number;
  gg: number;
}
export interface Fit {
  states: State[];
  growth: number;
  growth_sd: number;
  clear: boolean;
}

/**
 * Pure: every plausible reading of the weeks, each with its share. `z` runs
 * oldest first, one a week, null where a week wasn't measured, about 1 in size.
 * `known` is the week-to-week noise when a longer record has shown it.
 */
export function fitWeeks(z: readonly (number | null)[], growth: number, known?: number): Fit {
  const seen = z.filter((v): v is number => v !== null);
  const steps = z.flatMap((v, i) => {
    const before = z[i - 1];
    return v !== null && before !== null && before !== undefined ? [v - before] : [];
  });
  const guess = Math.max(
    0.005,
    known ?? Math.sqrt(mean(steps.map((s) => s * s)) / 2) * (steps.length > 0 ? 1 : 0),
  );
  const states: State[] = [];
  for (let a = -4; a <= 4; a++) {
    const noise = guess * Math.exp(a * (known === undefined ? 0.25 : 0.12));
    const held = known === undefined ? 1 : Math.exp(-((a / 2) ** 2) / 2);
    WANDER.forEach((ratio, b) => {
      const wander = noise * ratio;
      let level = 0;
      let g = 0;
      let ll = 0;
      let lg = 0;
      let gg = growth * growth;
      let log = Math.log(held * WANDER_PRIOR[b]!);
      let started = false;
      for (const v of z) {
        if (started) {
          level += g;
          ll += 2 * lg + gg + wander * wander;
          lg += gg;
        }
        if (v === null) continue;
        if (!started) {
          started = true;
          level = v;
          ll = noise * noise;
          continue;
        }
        const s = ll + noise * noise;
        const off = v - level;
        log -= (Math.log(s) + (off * off) / s) / 2;
        const kl = ll / s;
        const kg = lg / s;
        level += kl * off;
        g += kg * off;
        gg -= kg * lg;
        lg -= kg * ll;
        ll -= kl * ll;
      }
      states.push({ p: log, noise, wander, level, growth: g, ll, lg, gg });
    });
  }
  const top = Math.max(...states.map((s) => s.p));
  for (const s of states) s.p = Math.exp(s.p - top);
  const all = sum(states.map((s) => s.p));
  for (const s of states) s.p /= all;
  const g = sum(states.map((s) => s.p * s.growth));
  const sd = Math.sqrt(sum(states.map((s) => s.p * (s.gg + (s.growth - g) ** 2))));
  return {
    states,
    growth: g,
    growth_sd: sd,
    clear: seen.length > 2 && Math.abs(g) > GOAL_FIGURE.clear * sd,
  };
}

/** Pure: one way the next `weeks` weeks could go, drawn from the fit. */
export function drawAhead(f: Fit, weeks: number, r: () => number): number[] {
  let u = r();
  let s = f.states[0]!;
  for (const x of f.states) {
    s = x;
    u -= x.p;
    if (u <= 0) break;
  }
  const a = Math.sqrt(Math.max(0, s.ll));
  const z1 = normal(r);
  let level = s.level + a * z1;
  const slope = a > 0 ? s.lg / a : 0;
  // Growth that isn't clear leans neither way: its spread stays, its middle is none.
  const lean = f.clear ? 0 : f.growth;
  const g = s.growth - lean + slope * z1 + Math.sqrt(Math.max(0, s.gg - slope * slope)) * normal(r);
  const out: number[] = [];
  for (let i = 0; i < weeks; i++) {
    level += g + s.wander * normal(r);
    out.push(Math.max(0, level + s.noise * normal(r)));
  }
  return out;
}

/* ── the figure ── */

/** Pure: the weeks so far and the runs to the deadline, or what is missing. */
export function goalFigure(x: GoalInputs, tries: number = GOAL_FIGURE.runs): GoalResult {
  const G = GOAL_FIGURE;
  const { measure: m, values } = x;
  const yesterday = addDays(x.today, -1);
  const over = m.deadline <= yesterday;
  const from = over ? m.deadline : yesterday;

  // Week 0 is the seven days to `from`, -1 the seven before …
  const cache = new Map<number, number | null>();
  const week = (i: number): number | null => {
    if (i > 0) return null;
    if (!cache.has(i)) cache.set(i, averageOver(values, addDays(from, i * 7), 7, G.week_days));
    return cache.get(i)!;
  };
  let first = from;
  for (const day of values.keys()) if (day < first) first = day;
  const span = Math.floor((daysApart(first, from) + 1) / 7);
  const back = Array.from({ length: span + 1 }, (_, i) => -i);
  const measured = back.filter((i) => week(i) !== null).length;
  const now = levelOn(values, from);

  const drawn = Array.from({ length: G.drawn_weeks + 1 }, (_, i) => i - G.drawn_weeks);
  const base = {
    goal_id: x.goal_id,
    metric: m.metric,
    direction: m.direction,
    currency: m.currency,
    target: m.target_per_30d,
    deadline: m.deadline,
    from,
    past: drawn.flatMap((i) => {
      const day = addDays(from, i * 7);
      const v = levelOn(values, day);
      return v === null ? [] : [{ day, v: Math.round(v) }];
    }),
    source: x.source,
  };
  const s = m.direction === "increase" ? 1 : -1;
  if (over) {
    if (now === null) return { status: "not_yet", reason: "gap", have: 0, need: 0 };
    return {
      status: "ready",
      figure: {
        ...base,
        case: s * (now - m.target_per_30d) >= 0 ? "past_hit" : "past_missed",
        now: Math.round(now),
        at: [],
        bands: [],
        paths: [],
        ends: null,
        chance: null,
        growth: "none",
        yearly: false,
        weeks_read: measured,
      },
    };
  }
  if (measured < G.min_weeks || now === null || week(0) === null) {
    return {
      status: "not_yet",
      reason: measured < G.min_weeks ? "weeks" : "gap",
      have: measured,
      need: G.min_weeks,
    };
  }

  const ahead = daysApart(from, m.deadline);
  const H = Math.ceil(ahead / 7);

  // A week with its neighbours: what it would have been without its own luck.
  const smooth = (i: number): number | null => {
    if (week(i) === null) return null;
    return mean([i - 1, i, i + 1].map(week).filter((v): v is number => v !== null));
  };
  const lastYear = (i: number): number | null => {
    let j = i - 52;
    while (j > 0) j -= 52;
    // Last year's same week as it was; one with nothing in it borrows from its neighbours.
    return week(j) || smooth(j);
  };
  const pairs: number[] = [];
  for (let i = 0; i > -G.fit_weeks && (lastYear(i) ?? 0) > 0; i--) pairs.push(i);
  const yearly =
    pairs.length >= G.min_pairs &&
    Array.from({ length: H }, (_, h) => lastYear(h + 1)).every((v) => v !== null && v > 0);
  if (!yearly && H > G.reach * measured) {
    return { status: "not_yet", reason: "long", have: measured, need: Math.ceil(H / G.reach) };
  }

  const read = yearly ? pairs : back.slice(0, G.fit_weeks);
  const size = mean(read.flatMap((i) => week(i) ?? []));
  if (!(size > 0)) return { status: "not_yet", reason: "zero", have: measured, need: G.min_weeks };
  const against = (i: number): number => (yearly ? lastYear(i)! : size);
  const z = [...read].reverse().map((i) => {
    const v = week(i);
    return v === null ? null : v / against(i);
  });
  while (z[0] === null) z.shift();
  // A year's weeks against their neighbours show the noise. The middle one of them, so that the
  // few weeks a season starts or ends in don't count as noise. A third is hidden by the week's
  // own part in the average, and the year-old partner brings as much again.
  const strays = back.flatMap((i) => {
    const v = week(i);
    const n = smooth(i);
    return v === null || !n ? [] : [Math.abs(v / n - 1)];
  });
  const noise = yearly ? 1.4826 * median(strays) * Math.sqrt(1.5 * 2) : undefined;
  const fit = fitWeeks(z, yearly ? GROWTH.yearly : GROWTH.plain, noise);

  const at = Array.from({ length: H + 1 }, (_, i) => Math.min(ahead, i * 7));
  const r = rng(seedOf(`${x.goal_id}|${from}|${m.target_per_30d}`));
  const runs: number[][] = [];
  for (let n = 0; n < tries; n++) {
    const next = drawAhead(fit, H, r).map((v, i) => v * against(i + 1));
    const all = (i: number) => (i > 0 ? next[i - 1]! : week(i));
    runs.push(at.map((d) => (d === 0 ? now : rolling(all, d / 7))));
  }
  const last = sorted(runs.map((p) => p.at(-1)!));
  const chance = last.filter((v) => s * (v - m.target_per_30d) >= 0).length / tries;
  const by = at.map((_, i) => sorted(runs.map((p) => p[i]!)));
  const lo = quantile(last, 0.005);
  const hi = quantile(last, 0.995);
  const places = Array.from({ length: 61 }, (_, i) => lo + ((hi - lo) * i) / 60);
  const there = s * (now - m.target_per_30d) >= 0;
  return {
    status: "ready",
    figure: {
      ...base,
      case: there
        ? chance >= 0.5
          ? "holding"
          : "slipping"
        : chance >= G.likely
          ? "likely"
          : chance <= G.unlikely
            ? "unlikely"
            : "even",
      now: Math.round(now),
      at,
      bands: G.quantiles.map((q) => by.map((v) => Math.round(quantile(v, q)))),
      paths: Array.from({ length: G.shown }, (_, i) =>
        runs[Math.floor((i * tries) / G.shown)]!.map(Math.round),
      ),
      ends: {
        at: places.map(Math.round),
        k: density(
          last,
          places,
          Math.max((hi - lo) / 200, (quantile(last, 0.75) - quantile(last, 0.25)) / 4) || 1,
        ).map((v) => Math.round(v * 1000) / 1000),
      },
      chance,
      growth: fit.clear ? (fit.growth > 0 ? "up" : "down") : "none",
      yearly,
      weeks_read: measured,
    },
  };
}

/** Pure: the goal asked for, else the nearest deadline still open, else the latest one passed. */
export function pickGoal<T extends { goal_id: string; deadline: string }>(
  goals: readonly T[],
  today: string,
  subject?: string | null,
): T | null {
  const hit = subject ? goals.find((g) => g.goal_id === subject) : undefined;
  if (hit) return hit;
  const sortedBy = [...goals].sort((a, b) => a.deadline.localeCompare(b.deadline));
  return sortedBy.find((g) => g.deadline >= today) ?? sortedBy.at(-1) ?? null;
}
