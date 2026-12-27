// A long product list in a prompt (TASKS-TEDI 50). "Check on my website" can
// add five hundred products in one press, and the diagnosis and every question
// to Lex carry the business's facts: in full, each call would pay for all of
// them. Past a set number the prompt carries the products most is known about,
// and one line for the rest: how many, and their prices per currency.

import type { Field } from "../core/field";
import type { Money } from "../core/money";
import { isMoneyValue } from "./money-export";
import { repr } from "./factsheet";

/** Products a prompt carries one by one. */
export const PRODUCTS_IN_PROMPT = 30;

const OFFER_KEY = /^offers\.([0-9a-f-]{36})\.(.+)$/;
/** What a product read from a site or a shop has; anything else was told about it. */
const PLAIN = /^(?:name|price|product_ref\..+)$/;

/**
 * Pure: the products left out of a prompt, by id, and the line that stands for
 * them; none and null for a list short enough to give whole.
 */
export function longProductList(facts: ReadonlyMap<string, Field<unknown>>): {
  left_out: ReadonlySet<string>;
  line: string | null;
  total: number;
} {
  const products = new Map<string, { told: number; price: Money | null }>();
  for (const [key, field] of facts) {
    const m = OFFER_KEY.exec(key);
    if (!m) continue;
    const p = products.get(m[1]!) ?? { told: 0, price: null };
    if (!PLAIN.test(m[2]!)) p.told += 1;
    if (m[2] === "price" && isMoneyValue(field.value)) p.price = field.value;
    products.set(m[1]!, p);
  }
  const total = products.size;
  if (total <= PRODUCTS_IN_PROMPT) return { left_out: new Set(), line: null, total };
  const rest = [...products].sort(([, a], [, b]) => b.told - a.told).slice(PRODUCTS_IN_PROMPT);
  const prices = new Map<string, Money[]>();
  for (const [, { price }] of rest) {
    if (price) prices.set(price.currency, [...(prices.get(price.currency) ?? []), price]);
  }
  const ranges = [...prices.values()].map((all) => {
    const sorted = [...all].sort((a, b) => a.amount_minor - b.amount_minor);
    return `${all.length} from ${repr(sorted[0])} to ${repr(sorted[sorted.length - 1])}`;
  });
  const without = rest.length - [...prices.values()].reduce((n, all) => n + all.length, 0);
  if (without > 0) ranges.push(`${without} with no price on record`);
  return {
    left_out: new Set(rest.map(([id]) => id)),
    line: `${rest.length} more products of ${total} on record, not listed here one by one: ${ranges.join("; ")}`,
    total,
  };
}

/** Pure: whether a fact belongs to a product that was left out. */
export const isLeftOut = (key: string, left_out: ReadonlySet<string>): boolean =>
  left_out.size > 0 && left_out.has(OFFER_KEY.exec(key)?.[1] ?? "");
