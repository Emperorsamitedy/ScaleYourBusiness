// "Check on my website" on the product list (TASKS-TEDI 50): the shapes and
// limits the screen and the server share. Pure, safe in the browser.

export const SITE_PRODUCT_LIMITS = {
  /** Products one reading holds; past it, the count is said and the rest left out. */
  products: 500,
  /** Product pages opened in one go, when each product has to be read off its own page. */
  pages: 60,
  name_chars: 120,
  /** New readings one business may start in 24 hours. */
  reads_per_day: 10,
  /** The same across every business: an interview is cheap to start. */
  reads_per_day_all: 600,
} as const;

/** One product as it was read. Nothing here is a fact until the person adds it. */
export interface FoundProduct {
  name: string;
  /** The page it was read from; null for one from a connected shop. */
  url: string | null;
  /** Null when no price could be read for certain. */
  price: { amount_minor: number; currency: string } | null;
  /** The price is the lowest of several. */
  from: boolean;
  /** The connected shop's own id for it. */
  ref?: string;
}

/** Why there is nothing to show; each has its words in the catalogue (intake.site.why). */
export type ReadWhy =
  | "no_address"
  | "private"
  | "refused"
  | "password"
  | "slow"
  | "unreachable"
  | "none"
  | "busy"
  | "cap"
  | "shop"
  | "failed";

/** What a reading answers with. */
export interface ProductsView {
  read_id: string;
  /** "fernhill.com", or the connected shop's name. */
  from: string;
  /** How many products there are, those not shown among them. */
  found: number;
  /** Product pages still to read; asking again reads the next ones. */
  left: number;
  /** The site doesn't say which of its pages are products: `found` is then no number of them. */
  unsure: boolean;
  products: (FoundProduct & {
    /** A product of this name is already on the list. */
    listed: boolean;
  })[];
}

/** Where products can be read from, before anything is read. */
export interface ProductSources {
  /** The website already in the answers. */
  website: string | null;
  /** A connected shop that lists its products. */
  shop: { id: string; label: string } | null;
}

/**
 * Pure: the currency for a product found without a price: the one most of the
 * others have, or the business's own when none has one.
 */
export function usualCurrency(products: readonly FoundProduct[], own: string): string {
  const times = new Map<string, number>();
  for (const { price } of products) {
    if (price) times.set(price.currency, (times.get(price.currency) ?? 0) + 1);
  }
  return [...times].sort((a, b) => b[1] - a[1])[0]?.[0] ?? own;
}

/** One ticked product; name and price only where the person changed them. */
export interface ProductPick {
  i: number;
  name?: string;
  /** Null: the price was emptied. */
  price?: { amount_major: string; currency: string } | null;
}

/**
 * Pure: when two product names are the same product: letters and digits
 * only, no accents, no case. Unlike the competitor reader's key it keeps
 * every alphabet, so two Russian or Chinese names are never one.
 */
export function nameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
