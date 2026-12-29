// The platforms a business named in its answers, and where each stands
// (TASKS-TEDI 139 and 140): "Connect your data" is done when all of them that
// can be connected are, not when any one is. Pure, no model, safe in the
// browser; lib/connectors/wanted-read.ts reads one business.
//
// What an answer names is read in wanted-names.ts.

export type WantedState =
  | "connected"
  | "to_connect"
  /** ScaleX can't connect it today. */
  | "not_yet"
  /** The owner said so. */
  | "not_needed";

/** Which answer named it. */
export type WantedWhy = "marketing" | "sells" | "tools" | "ads" | "social" | "books";

export interface WantedPlatform {
  /** The id of its row in the list on /connections; its own where it has none yet. */
  id: string;
  /** Its own name, the same in every language. */
  label: string;
  why: WantedWhy;
  state: WantedState;
}

/**
 * Every platform that can be named, in the order they are listed: first those
 * with a row on /connections, then those ScaleX can't connect today.
 */
export const WANTED_NAMES = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  google_business_reviews: "Google Business Profile",
  shopify: "Shopify",
  woocommerce: "WooCommerce",
  stripe: "Stripe",
  square: "Square",
  meta_ads: "Meta Ads",
  google_ads: "Google Ads",
  tiktok_ads: "TikTok Ads",
  ga4: "Google Analytics",
  search_console: "Google Search Console",
  youtube: "YouTube",
  pinterest: "Pinterest",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  messenger: "Messenger",
  etsy: "Etsy",
  amazon: "Amazon",
  ebay: "eBay",
  wordpress: "WordPress",
  webflow: "Webflow",
  wix: "Wix",
  squarespace: "Squarespace",
  unas: "UNAS",
  shoprenter: "Shoprenter",
  paypal: "PayPal",
  adyen: "Adyen",
  mollie: "Mollie",
  klarna: "Klarna",
  barion: "Barion",
  simplepay: "SimplePay",
  booksy: "Booksy",
  fresha: "Fresha",
  treatwell: "Treatwell",
  calendly: "Calendly",
  salonic: "Salonic",
  mailchimp: "Mailchimp",
  klaviyo: "Klaviyo",
  quickbooks: "QuickBooks",
  xero: "Xero",
  billingo: "Billingo",
  szamlazz: "Számlázz.hu",
} as const satisfies Readonly<Record<string, string>>;
export type WantedId = keyof typeof WANTED_NAMES;

export const WANTED_IDS = Object.keys(WANTED_NAMES) as readonly WantedId[];

export function isWantedId(v: unknown): v is WantedId {
  return typeof v === "string" && Object.hasOwn(WANTED_NAMES, v);
}

/** A platform one answer names, and which answer that was. */
export interface NamedBy {
  id: WantedId;
  why: WantedWhy;
}

export interface WantedInput {
  /** What each of the owner's answers names (wanted-names.ts), one after the other. */
  named: readonly NamedBy[];
  /** The rows of /connections that are connected and working. */
  connected: ReadonlySet<string>;
  /** The rows that can be connected here today. */
  open: ReadonlySet<string>;
  /** Those the owner said they don't need. */
  notNeeded: ReadonlySet<string>;
}

/** What a sign-in that can act holds, by the row it is on /connections. */
const SIGN_IN_ROW: Readonly<Record<string, WantedId>> = {
  google_business_reviews: "google_business_reviews",
  google_ads: "google_ads",
  tiktok_ads: "tiktok_ads",
  tiktok_publish: "tiktok",
  instagram_publish: "instagram",
  instagram_service: "instagram",
  facebook_service: "facebook",
  meta_publish: "facebook",
};

/** Pure: the rows that connections working now stand for. Meta's Instagram is asked apart. */
export function connectedRows(
  held: readonly { provider: string; purpose: string }[],
): Set<WantedId> {
  const out = new Set<WantedId>();
  for (const c of held) {
    if (c.purpose === "execute") {
      const row = Object.hasOwn(SIGN_IN_ROW, c.provider) ? SIGN_IN_ROW[c.provider] : undefined;
      if (row !== undefined) out.add(row);
    } else if (isWantedId(c.provider)) out.add(c.provider);
  }
  return out;
}

/** What named it first counts: the question about marketing, then the rest in this order. */
const WHY_ORDER: readonly WantedWhy[] = ["marketing", "sells", "social", "ads", "tools", "books"];

/** Pure: every platform the answers name, once, in the order of WANTED_NAMES. */
export function wantedPlatforms(input: WantedInput): WantedPlatform[] {
  const why = new Map<WantedId, WantedWhy>();
  for (const n of input.named) {
    const had = why.get(n.id);
    if (had === undefined || WHY_ORDER.indexOf(n.why) < WHY_ORDER.indexOf(had)) {
      why.set(n.id, n.why);
    }
  }
  return WANTED_IDS.flatMap((id): WantedPlatform[] => {
    const because = why.get(id);
    if (because === undefined) return [];
    const state: WantedState = input.connected.has(id)
      ? "connected"
      : input.notNeeded.has(id)
        ? "not_needed"
        : input.open.has(id)
          ? "to_connect"
          : "not_yet";
    return [{ id, label: WANTED_NAMES[id], why: because, state }];
  });
}

/**
 * Pure: how many of them are connected, of those that can be. What can't be
 * connected yet, and what the owner doesn't need, count in neither figure. With
 * nothing left to count it is done only when the owner is who said so.
 */
export function wantedDone(list: readonly WantedPlatform[]): {
  connected: number;
  total: number;
  done: boolean;
} {
  const of = (s: WantedState) => list.filter((p) => p.state === s).length;
  const connected = of("connected");
  const total = connected + of("to_connect");
  return {
    connected,
    total,
    done: total > 0 ? connected === total : of("not_needed") > 0,
  };
}

/**
 * Pure: whether "Connect your data" is done, the one answer for every place
 * that says so. Where the answers name nothing that can be connected, any one
 * working connection is enough, as it always was.
 */
export function connectStepDone(
  list: readonly WantedPlatform[],
  /** Connections working now. */
  connections: number,
): boolean {
  const d = wantedDone(list);
  return d.done || (d.total === 0 && connections > 0);
}
