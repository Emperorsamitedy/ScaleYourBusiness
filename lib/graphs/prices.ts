// The prices a product really had, and what it sold at each. A price holds
// from the day it was recorded until the next one replaced it (rule 3 keeps
// both); before the first record the price isn't known, and those days are
// never used. A day counts only when the shop's own figures were read for it,
// so a day with no sale is a zero and a day not read is a gap. Pure.

import { addDays } from "./maths";

/** The app's own month: a product's sales are counted over thirty days (lib/connectors/derive.ts). */
export const MONTH_DAYS = 30;

export interface PriceSpan {
  /** The day it was recorded. */
  from: string;
  /** The last day it held for certain. */
  to: string;
  price_minor: number;
}
export interface DailyUnits {
  /** Day → sold of this product. */
  units: ReadonlyMap<string, number>;
  /** The days the shop's figures were read for. */
  read: ReadonlySet<string>;
}
export interface PriceMonth {
  from: string;
  price_minor: number;
  units: number;
}

/** Spans from the records, oldest first; `null` is a time with no usable price. The last holds until `until`. */
export function spansOf(
  records: readonly { day: string; price_minor: number | null }[],
  until: string,
): PriceSpan[] {
  const out: PriceSpan[] = [];
  records.forEach((r, i) => {
    const next = records[i + 1];
    const to = next ? addDays(next.day, -1) : until;
    if (r.price_minor === null || to < r.day) return;
    const last = out.at(-1);
    if (last && last.price_minor === r.price_minor && addDays(last.to, 1) === r.day) last.to = to;
    else out.push({ from: r.day, to, price_minor: r.price_minor });
  });
  return out;
}

/** Whole months at one price, laid end to end from the first full day it held. */
export function monthsAtOnePrice(spans: readonly PriceSpan[], d: DailyUnits): PriceMonth[] {
  const out: PriceMonth[] = [];
  for (const s of spans) {
    let at = addDays(s.from, 1);
    while (addDays(at, MONTH_DAYS - 1) <= s.to) {
      const days = Array.from({ length: MONTH_DAYS }, (_, i) => addDays(at, i));
      const gap = days.reduce((last, x, i) => (d.read.has(x) ? last : i), -1);
      if (gap >= 0) {
        at = addDays(at, gap + 1);
        continue;
      }
      out.push({
        from: at,
        price_minor: s.price_minor,
        units: days.reduce((n, x) => n + (d.units.get(x) ?? 0), 0),
      });
      at = addDays(at, MONTH_DAYS);
    }
  }
  return out;
}

/** Full calendar months with a price and a count on every day: the price is what was paid on average. */
export function pastMonths(
  spans: readonly PriceSpan[],
  d: DailyUnits,
  until: string,
  most = 12,
): PriceMonth[] {
  const priceOn = (day: string) => spans.find((s) => s.from <= day && day <= s.to)?.price_minor;
  const out: PriceMonth[] = [];
  const first = spans[0]?.from;
  if (first === undefined) return out;
  for (let month = `${first.slice(0, 7)}-01`; month <= until;) {
    const next = `${addDays(month, 32).slice(0, 7)}-01`;
    let units = 0;
    let paid = 0;
    let listed = 0;
    let days = 0;
    let whole = next <= addDays(until, 1);
    for (let day = month; whole && day < next; day = addDays(day, 1)) {
      const p = priceOn(day);
      if (p === undefined || !d.read.has(day)) whole = false;
      else {
        const n = d.units.get(day) ?? 0;
        units += n;
        paid += n * p;
        listed += p;
        days += 1;
      }
    }
    if (whole) {
      const paidEach = Math.round(units > 0 ? paid / units : listed / days);
      out.push({ from: month, price_minor: paidEach, units });
    }
    month = next;
  }
  return out.slice(-most);
}
