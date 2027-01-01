// What to do first (TASKS-TEDI 179): of everything the simulator can try,
// the one thing worth doing first, and the price that earns the most.
//
// Arithmetic over lib/simulate's own results, never a model's opinion. A
// range is judged by its worst end first: "sure" means it pays even when
// customers answer strongly, "maybe" means it pays in the middle of the
// range and can still lose. A gain too small to notice is no advice, and a
// missing cost or count is asked for, never guessed. How customers answer a
// price stays the ASSUMED band of pricing-bands.ts; the screen says so.
//
// Client-safe: pure, no server import.

import { minorUnitExponent } from "../core/money";
import type { ArchetypeKey } from "../charts/profiles";
import type { OptionResult, Range } from "./model";
import type { OwnKind, PriceItemRaw, PriceResult, PricingInputs } from "./pricing";
import {
  PRICING,
  newPriceOf,
  profitAfter,
  roomOf,
  simulatePrice,
  usableCost,
  volumeAfter,
} from "./pricing";
import { RESPONSE_BANDS } from "./pricing-bands";
import type { SimText } from "./words";
import { UNSAID, englishSimText } from "./words";

export const FIRST = {
  /** A price gain under this share of today's profit is not worth a new price tag. */
  min_gain_share: 0.02,
} as const;

/** "sure" pays across the whole range; "maybe" pays in its middle and can lose. */
export type Surety = "sure" | "maybe";

interface Found {
  profit: Range;
  surety: Surety;
}

const mid = (r: Range) => (r.low + r.high) / 2;

/** Pure: how a profit range reads against the least gain worth having; null is no advice. */
export function suretyOf(profit: Range, least: number): Surety | null {
  if (profit.low >= least) return "sure";
  return mid(profit) >= least ? "maybe" : null;
}

/** Pure: whether `a` comes before `b`: what surely pays first, then by what it is worth. */
function beats(a: Found, b: Found): boolean {
  if (a.surety !== b.surety) return a.surety === "sure";
  return a.surety === "sure" ? a.profit.low > b.profit.low : mid(a.profit) > mid(b.profit);
}

/** One whole unit of the currency: less than that is no gain anyone sees. */
const oneUnit = (currency: string) => 10 ** minorUnitExponent(currency);

/* ── plans ── */

export interface FirstPlan extends Found {
  result: OptionResult;
}

/**
 * Pure: the option to do first. Only options whose profit could be worked
 * out and that no guard refuses; money is never compared across currencies,
 * so the business's own currency is looked at, or the single other one.
 */
export function firstPlan(results: readonly OptionResult[], currency: string): FirstPlan | null {
  const open = results.filter((r) => r.guard === null && r.measures.profit.status === "range");
  const own = open.filter((r) => r.currency.toUpperCase() === currency.toUpperCase());
  const kinds = new Set(open.map((r) => r.currency.toUpperCase()));
  const pool = own.length > 0 ? own : kinds.size === 1 ? open : [];
  let best: FirstPlan | null = null;
  for (const result of pool) {
    const cell = result.measures.profit;
    if (cell.status !== "range") continue;
    const surety = suretyOf(cell.range, oneUnit(result.currency));
    if (surety === null) continue;
    const found = { result, profit: cell.range, surety };
    if (best === null || beats(found, best)) best = found;
  }
  return best;
}

/* ── prices ── */

export type PriceNeed = "unit_cost" | "volume";

export type FirstPrice =
  | { status: "missing"; needs: PriceNeed[] }
  | { status: Surety; result: PriceResult; profit: Range }
  /** No price tried earns noticeably more than today's. */
  | { status: "keep"; lowest_minor: number; highest_minor: number };

/** Every whole percent inside the bounds the band is a fair guide for, the smallest first. */
function tried(): number[] {
  const least = Math.round(PRICING.min_change_share * 100);
  const most = Math.round(PRICING.max_change_share * 100);
  const out: number[] = [];
  for (let p = least; p <= most; p++) out.push(-p / 100, p / 100);
  return out;
}

/** Pure: the least a new price must earn to be worth saying: a share of today's profit. */
function leastGain(item: PriceItemRaw): number {
  const cost = usableCost(item);
  const today =
    cost && item.price && item.volume
      ? item.volume.value * (item.price.amount_minor - cost.amount_minor)
      : 0;
  return Math.max(oneUnit(item.currency), Math.abs(today) * FIRST.min_gain_share);
}

/** Pure: which of the prices compared earns the most, read as bestPrice reads them; null when none does. */
export function bestOf(item: PriceItemRaw, results: readonly PriceResult[]): PriceResult | null {
  const least = leastGain(item);
  let best: (Found & { result: PriceResult }) | null = null;
  for (const result of results) {
    const cell = result.measures.profit;
    if (cell.status !== "range") continue;
    const surety = suretyOf(cell.range, least);
    if (surety === null) continue;
    const found = { result, profit: cell.range, surety };
    if (best === null || beats(found, best)) best = found;
  }
  return best?.result ?? null;
}

/**
 * Pure: the price that earns the most for one item, over every whole
 * percent the simulator covers. Among the prices that pay whatever
 * customers do, the one whose worst end is best; failing that, the one
 * with the best middle. The smaller change wins a tie. Null without a price.
 */
export function bestPrice(
  item: PriceItemRaw,
  archetype: ArchetypeKey,
  w: SimText = englishSimText(),
  own: OwnKind | null = null,
): FirstPrice | null {
  if (!item.price) return null;
  const cost = usableCost(item);
  const V = item.volume && item.volume.value > 0 ? item.volume.value : null;
  if (!cost || V === null) {
    return {
      status: "missing",
      needs: [...(cost ? [] : ["unit_cost" as const]), ...(V === null ? ["volume" as const] : [])],
    };
  }

  const P = item.price.amount_minor;
  const C = cost.amount_minor;
  const least = leastGain(item);
  const band = RESPONSE_BANDS[archetype];
  const room = roomOf(item);

  let best: (Found & { share: number }) | null = null;
  let lowest = P;
  let highest = P;
  for (const share of tried()) {
    const next = newPriceOf(P, { kind: "share", share });
    if (next <= 0 || next === P) continue;
    lowest = Math.min(lowest, next);
    highest = Math.max(highest, next);
    const volume = volumeAfter(V, (next - P) / P, band, room).range;
    const profit = profitAfter({ volume: V, price: P, next, cost: C }, volume);
    const surety = suretyOf(profit, least);
    if (surety === null) continue;
    const found = { share, profit, surety };
    if (best === null || beats(found, best)) best = found;
  }
  if (best === null) return { status: "keep", lowest_minor: lowest, highest_minor: highest };
  const result = simulatePrice(item, { kind: "share", share: best.share }, archetype, w, own);
  return { status: best.surety, result, profit: best.profit };
}

/**
 * Pure: the item with the most to gain from a new price, among those sold in
 * the business's own currency. Null when none of them has anything to gain.
 */
export function firstItem(x: PricingInputs): PriceItemRaw | null {
  let best: (Found & { item: PriceItemRaw }) | null = null;
  for (const item of x.items) {
    if (item.currency.toUpperCase() !== x.currency.toUpperCase()) continue;
    const p = bestPrice(item, x.archetype, UNSAID);
    if (!p || (p.status !== "sure" && p.status !== "maybe")) continue;
    const found = { item, profit: p.profit, surety: p.status };
    if (best === null || beats(found, best)) best = found;
  }
  return best?.item ?? null;
}
