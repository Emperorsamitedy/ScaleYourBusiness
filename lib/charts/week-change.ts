// What changed since last week (specs/chart-screens-v1.md, design 5). Pure.
//
//   sales = visits × share who bought × average order
//
// Each part is changed in that order with the others as they stood, so:
//   visits        sales before × (visits now ÷ visits before), less sales before
//   share         sales before × (orders now ÷ orders before), less the step above
//   order size    sales now, less the step above
// The last step takes any rounding, so the parts add up to the cent. With no
// visits measured there are two parts: orders, and their average. Another
// order of parts would split it a little differently; the screen says so.
//
// A usual week is the middle half of the last thirteen full weeks (as the
// cash forecast reads them), from eight.

import type { Series } from "../anomaly/baseline";
import { shiftDay, weekdayOf } from "../anomaly/baseline";

export const WEEK_CHANGE = { usual_weeks: 13, usual_min_weeks: 8 } as const;

export type WeekPartKey = "visits" | "share" | "orders" | "size";

export interface WeekChange {
  currency: string;
  /** What `orders` counts here. */
  counted: "orders" | "bookings";
  /** The last full week, Monday to Sunday. */
  from: string;
  to: string;
  before: number;
  now: number;
  parts: { key: WeekPartKey; amount: number; was: number; is: number }[];
  /** The middle half of the weeks before; null while there are too few. */
  usual: { low: number; high: number; weeks: number } | null;
  verdict: "usual" | "up" | "down" | "same";
  /** The part that says most of it: the biggest going the change's way, at least half of it. */
  because: WeekPartKey | null;
  /** The biggest part that pulled the other way, when it is worth a line. */
  against: WeekPartKey | null;
}

/** Pure: a week's sum, or null when a day of it is missing. */
function weekSum(series: Series, monday: string): number | null {
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const v = series.get(shiftDay(monday, i));
    if (v === undefined) return null;
    sum += v;
  }
  return sum;
}

/** Pure: the Monday of the last week that had ended by `today`. */
export function lastFullWeek(today: string): string {
  const sinceMonday = (weekdayOf(today) + 6) % 7;
  return shiftDay(today, -sinceMonday - 7);
}

/** Pure: the value a share of the way through the sorted list, between two when it falls there. */
function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

export function weekChange(x: {
  today: string;
  currency: string;
  sales: Series;
  orders: Series | null;
  visits: Series | null;
  counted?: "orders" | "bookings";
}): WeekChange | null {
  const from = lastFullWeek(x.today);
  const prior = shiftDay(from, -7);
  const now = weekSum(x.sales, from);
  const before = weekSum(x.sales, prior);
  if (now === null || before === null || before <= 0) return null;

  const pair = (s: Series | null) => {
    if (s === null) return null;
    const a = weekSum(s, prior);
    const b = weekSum(s, from);
    return a !== null && b !== null && a > 0 && b > 0 ? { was: a, is: b } : null;
  };
  const orders = pair(x.orders);
  const visits = orders === null ? null : pair(x.visits);
  const parts: WeekChange["parts"] = [];
  if (orders !== null && now > 0) {
    const afterOrders = Math.round((before * orders.is) / orders.was);
    if (visits !== null) {
      const afterVisits = Math.round((before * visits.is) / visits.was);
      parts.push(
        { key: "visits", amount: afterVisits - before, ...visits },
        {
          key: "share",
          amount: afterOrders - afterVisits,
          was: orders.was / visits.was,
          is: orders.is / visits.is,
        },
      );
    } else parts.push({ key: "orders", amount: afterOrders - before, ...orders });
    parts.push({
      key: "size",
      amount: now - afterOrders,
      was: before / orders.was,
      is: now / orders.is,
    });
  }

  const weeks: number[] = [];
  for (let i = 1; i <= WEEK_CHANGE.usual_weeks; i++) {
    const sum = weekSum(x.sales, shiftDay(from, -7 * i));
    if (sum !== null) weeks.push(sum);
  }
  weeks.sort((a, b) => a - b);
  const usual =
    weeks.length >= WEEK_CHANGE.usual_min_weeks
      ? {
          low: Math.round(quantile(weeks, 0.25)),
          high: Math.round(quantile(weeks, 0.75)),
          weeks: weeks.length,
        }
      : null;

  const change = now - before;
  const inside = (v: number) => usual !== null && v >= usual.low && v <= usual.high;
  const verdict =
    inside(now) && inside(before) ? "usual" : change === 0 ? "same" : change > 0 ? "up" : "down";
  const way = Math.sign(change);
  const biggest = (sign: number) =>
    parts
      .filter((p) => Math.sign(p.amount) === sign)
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0] ?? null;
  const main = way === 0 ? null : biggest(way);
  const other = way === 0 ? null : biggest(-way);
  return {
    currency: x.currency,
    counted: x.counted ?? "orders",
    from,
    to: shiftDay(from, 6),
    before,
    now,
    parts,
    usual,
    verdict,
    because: main !== null && Math.abs(main.amount) * 2 >= Math.abs(change) ? main.key : null,
    // Worth a line from a tenth of the change.
    against: other !== null && Math.abs(other.amount) * 10 >= Math.abs(change) ? other.key : null,
  };
}
