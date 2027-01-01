// What each answer names, for the list of platforms to connect (TASKS-TEDI 139
// and 140, lib/connectors/wanted.ts). Pure, no model, server only in use.
//
// A coded answer names a platform through WANTED_CODES, which is data keyed by
// the bank's own codes (wanted.test.ts holds every code to the bank); a written
// one by the platform's own name, where it says it is used and not that it
// isn't (in-use.ts). A name that isn't in the table names nothing: none is
// ever made up.

import { enumCode, ownWordsIn } from "../core/enum-value";
import { namesPlatform } from "../presence/detect";
import { saidInUse } from "./in-use";
import type { NamedBy, WantedId, WantedWhy } from "./wanted";
import { WANTED_IDS } from "./wanted";

/** Bookkeeping, whichever answer names it. */
const BOOKS: ReadonlySet<WantedId> = new Set(["quickbooks", "xero", "billingo", "szamlazz"]);
const ADS: ReadonlySet<WantedId> = new Set(["meta_ads", "google_ads", "tiktok_ads"]);

/** A channel's platform lives under its own id: `channels.<id>.platform`. */
const CHANNEL = "channels.*.platform";
/** 4.2b, who pays them out. */
const PAYMENT_PROVIDER = "revenue.payment.provider";

interface CodedAnswer {
  vocabulary: string;
  why: WantedWhy;
  codes: Readonly<Record<string, WantedId>>;
  /** Another answer that says this one is about the past: what it names is no longer in use. */
  past?: { field: string; codes: readonly string[] };
}

/** Coded answer → what it names. A code that names no account to connect is not here. */
export const WANTED_CODES: Readonly<Record<string, CodedAnswer>> = {
  "marketing.platforms": {
    vocabulary: "marketing_platform",
    why: "marketing",
    codes: {
      instagram: "instagram",
      facebook: "facebook",
      tiktok: "tiktok",
      youtube: "youtube",
      google: "google_business_reviews",
      whatsapp: "whatsapp",
      pinterest: "pinterest",
      linkedin: "linkedin",
    },
  },
  "marketing.ad_platforms": {
    vocabulary: "marketing_channel",
    why: "ads",
    // 8.1b asks "or did before" too: ads that stopped leave no account to connect.
    past: { field: "marketing.advertising_status", codes: ["previously", "no"] },
    codes: {
      facebook_ads: "meta_ads",
      instagram_ads: "meta_ads",
      google_ads: "google_ads",
      tiktok_ads: "tiktok_ads",
      youtube: "youtube",
    },
  },
  "presence.platforms": {
    vocabulary: "ecommerce_platform",
    why: "sells",
    codes: {
      shopify: "shopify",
      woocommerce: "woocommerce",
      wordpress: "wordpress",
      webflow: "webflow",
      wix: "wix",
      squarespace: "squarespace",
      amazon: "amazon",
      etsy: "etsy",
      ebay: "ebay",
      tiktok_shop: "tiktok",
      instagram_shop: "instagram",
      facebook_shop: "facebook",
    },
  },
  [CHANNEL]: {
    vocabulary: "channel_platform",
    why: "sells",
    codes: {
      instagram: "instagram",
      facebook: "facebook",
      tiktok: "tiktok",
      youtube: "youtube",
      google_ads: "google_ads",
      meta_ads: "meta_ads",
      tiktok_ads: "tiktok_ads",
      amazon: "amazon",
      etsy: "etsy",
      ebay: "ebay",
      shopify_shop: "shopify",
      linkedin: "linkedin",
      pinterest: "pinterest",
      whatsapp: "whatsapp",
      messenger: "messenger",
    },
  },
  [PAYMENT_PROVIDER]: {
    vocabulary: "payment_provider",
    why: "tools",
    codes: {
      stripe: "stripe",
      paypal: "paypal",
      square: "square",
      adyen: "adyen",
      mollie: "mollie",
      klarna: "klarna",
      shopify_payments: "shopify",
    },
  },
};

/** The answers written in the owner's own words that can name a platform. */
export const WANTED_WRITTEN: Readonly<Record<string, WantedWhy>> = {
  "marketing.social_accounts": "social",
  "marketing.has_reviews": "marketing",
  "legal.platform_dependency": "sells",
  "service.booking_tool": "tools",
  "digital.tech_stack": "tools",
  "tooling.tools": "tools",
};
const REVIEWS = "marketing.has_reviews";

/** Every answer read, for the query: the channels' own come by their pattern. */
export const WANTED_FIELDS: readonly string[] = [
  ...Object.keys(WANTED_CODES).filter((k) => k !== CHANNEL),
  ...Object.values(WANTED_CODES).flatMap((c) => (c.past ? [c.past.field] : [])),
  ...Object.keys(WANTED_WRITTEN),
];

/** Pure: the answers without those another of them says are about the past. */
export function stillUsed<A extends { field: string; value: unknown }>(answers: readonly A[]): A[] {
  return answers.filter((a) => {
    const past = Object.hasOwn(WANTED_CODES, a.field) ? WANTED_CODES[a.field]?.past : undefined;
    if (past === undefined) return true;
    const said = enumCode(answers.find((o) => o.field === past.field)?.value);
    return said === null || !past.codes.includes(said);
  });
}

/** A letter or figure that would make it another word. Chinese writes no space beside a name. */
const LETTER = "(?!\\p{Script=Han})[\\p{L}\\p{N}]";
/** What Hungarian puts on a name: "Etsyn", "Stripe-ot", "Booksyval", "Salonickal". */
const ENDING =
  "[aeoö]?t|[oeö]?n|b[ae]n?|r[ae]|b[oóöő]l|r[oóöő]l|[uü]nk|(?:v|[bcdfghjklmnpqrstxyz]{1,2})[ae]l";
/** A name on its own, or with one of those endings. */
const named = (name: string): RegExp =>
  new RegExp(`(?<!${LETTER})(?:${name})(?:-?(?:${ENDING}))?(?!${LETTER})`, "iu");

/**
 * Names that can only mean the platform. "Square" is an ordinary word, so it
 * counts only as a coded answer; the three socials have their own reader.
 */
const WRITTEN: Partial<Record<WantedId, RegExp>> = {
  shopify: named("shopify"),
  woocommerce: named("woo ?commerce"),
  stripe: named("stripe"),
  meta_ads: named("(?:meta|facebook|instagram) ads"),
  google_ads: named("google ads"),
  tiktok_ads: named("tiktok ads"),
  ga4: named("google analytics|ga4"),
  search_console: named("search console"),
  google_business_reviews: named("google (?:business(?: profile)?|my business)"),
  youtube: named("youtube"),
  pinterest: named("pinterest"),
  linkedin: named("linkedin"),
  whatsapp: named("whatsapp"),
  etsy: named("etsy"),
  amazon: named("amazon"),
  ebay: named("ebay"),
  wordpress: named("wordpress"),
  webflow: named("webflow"),
  wix: named("wix"),
  squarespace: named("squarespace"),
  unas: named("unas"),
  shoprenter: named("shoprenter"),
  paypal: named("paypal"),
  adyen: named("adyen"),
  klarna: named("klarna"),
  barion: named("barion"),
  simplepay: named("simple ?pay"),
  booksy: named("booksy"),
  fresha: named("fresha"),
  treatwell: named("treatwell"),
  calendly: named("calendly"),
  salonic: named("salonic"),
  mailchimp: named("mailchimp"),
  klaviyo: named("klaviyo"),
  quickbooks: named("quickbooks"),
  xero: named("xero"),
  billingo: named("billing[oó]"),
  szamlazz: named("sz[aá]ml[aá]zz(?:\\.hu)?"),
};
/** Reviews on Google are on the Business Profile; anywhere else "Google" could be anything. */
const GOOGLE = named("google");

function writtenNames(clause: string, id: WantedId, field: string): boolean {
  if (id === "instagram" || id === "facebook" || id === "tiktok") {
    // "Facebook ads" is the ads account, not the page.
    return namesPlatform(clause.replace(/\b(?:facebook|instagram|tiktok) ads\b/giu, " "), id);
  }
  if (id === "google_business_reviews" && field === REVIEWS && GOOGLE.test(clause)) return true;
  return WRITTEN[id]?.test(clause) === true;
}

const text = (v: unknown): string =>
  Array.isArray(v) ? v.map(text).join("\n") : typeof v === "string" ? v : "";

/** Pure: the payment providers an answer to 4.2b names, by the list's own codes. */
export function providersNamed(value: unknown): string[] {
  const names = new Set(wantedIn(PAYMENT_PROVIDER, value).map((n) => n.id));
  return Object.entries(WANTED_CODES[PAYMENT_PROVIDER]!.codes).flatMap(([code, id]) =>
    names.has(id) ? [code] : [],
  );
}

/** Pure: the platforms one answer names, each with the reason it is on the list. */
export function wantedIn(field: string, value: unknown): NamedBy[] {
  const why = (id: WantedId, said: WantedWhy): WantedWhy =>
    BOOKS.has(id) ? "books" : ADS.has(id) ? "ads" : said;
  const written = Object.hasOwn(WANTED_WRITTEN, field) ? WANTED_WRITTEN[field] : undefined;
  if (written !== undefined) {
    return saidInUse(text(value), WANTED_IDS, (clause, id) => writtenNames(clause, id, field)).map(
      (id) => ({ id, why: why(id, written) }),
    );
  }
  const key = /^channels\.[^.]+\.platform$/.test(field) ? CHANNEL : field;
  const coded = Object.hasOwn(WANTED_CODES, key) ? WANTED_CODES[key] : undefined;
  if (!coded) return [];
  const out = new Set<WantedId>();
  for (const v of Array.isArray(value) ? value : [value]) {
    const code = enumCode(v);
    if (code === null) continue;
    const id = Object.hasOwn(coded.codes, code) ? coded.codes[code] : undefined;
    if (id !== undefined) out.add(id);
    // "Something else", in their own words.
    const own = ownWordsIn(v);
    if (own !== null) {
      for (const o of saidInUse(own, WANTED_IDS, (clause, n) => writtenNames(clause, n, field))) {
        out.add(o);
      }
    }
  }
  return [...out].map((id) => ({ id, why: why(id, coded.why) }));
}
