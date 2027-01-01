// Whether what was just pasted belongs in this box, and what it is when it
// doesn't (TASKS-MARKETING G-4). Read in the browser from its shape alone,
// before anything is sent; the key itself is never shown or kept. It says
// "wrong" only for what the platform or its connector would refuse
// (key-kind.test.ts holds it to the connectors' own checks), and nothing at all
// when the shape can't tell. Pure.

import { shopAddress } from "../../lib/connectors/oauth/shop-address";
import type { FixPoint } from "./fix";
import { isGoogleKeyFile } from "./key-file";
import type { ConnectId } from "./openings";

/** What a pasted text is: the keys of connections.keyKind.is. */
export type KeyKind =
  | "stripe_full"
  | "stripe_public"
  | "stripe_webhook"
  | "stripe_limited"
  | "shopify_token"
  | "shopify_secret"
  | "shopify_id"
  | "woo_key"
  | "woo_secret"
  | "google_file"
  | "google_client"
  | "google_api"
  | "google_measurement"
  | "meta_token"
  | "meta_secret"
  | "square_app"
  | "email"
  | "address"
  | "number"
  // Nothing known, in a box that takes one shape only.
  | "not_key"
  | "not_file"
  | "not_address"
  | "not_number";

export type Verdict =
  | { state: "right" }
  /** Works, but on the platform's test side. */
  | { state: "test"; point: FixPoint }
  | { state: "wrong"; kind: KeyKind; point: FixPoint };

const HEX = /^[0-9a-f]{32}$/i;

function parsed(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Pure: what a text is by its shape, or null when its shape doesn't say. */
export function whatIs(text: string): KeyKind | null {
  const v = text.trim();
  if (/^sk_/.test(v)) return "stripe_full";
  if (/^pk_/.test(v)) return "stripe_public";
  if (/^whsec_/.test(v)) return "stripe_webhook";
  if (/^rk_/.test(v)) return "stripe_limited";
  if (/^shp(at|ca|pa|ua)_/.test(v)) return "shopify_token";
  if (/^shpss_/.test(v)) return "shopify_secret";
  if (/^ck_/.test(v)) return "woo_key";
  if (/^cs_/.test(v)) return "woo_secret";
  if (/^(sandbox-)?sq0(id|cs)[a-z]-/.test(v)) return "square_app";
  // Square's own tokens open with EAAA, and some of Meta's may too: those two stay unsaid.
  if (/^EAA[B-Z]/.test(v)) return "meta_token";
  if (/^AIza/.test(v)) return "google_api";
  if (/^GOCSPX-/.test(v) || /\.apps\.googleusercontent\.com$/.test(v)) return "google_client";
  if (/^(G|UA|GTM|AW)-[A-Z0-9-]{4,}$/i.test(v)) return "google_measurement";
  if (v.startsWith("{")) {
    if (isGoogleKeyFile(v)) return "google_file";
    const file = parsed(v);
    return file !== null && ("web" in file || "installed" in file) ? "google_client" : null;
  }
  if (/^(act_)?\d{4,}$/.test(v)) return "number";
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(v)) return "email";
  if (/^https?:\/\/\S+$/i.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\/?$/i.test(v)) {
    return "address";
  }
  return null;
}

interface Box {
  /** This is what the box takes. */
  takes: (v: string) => boolean;
  /** Where to get the right one. */
  point: FixPoint;
  /** Said of a text of no known kind that the connector is sure to refuse; without it, nothing is said. */
  otherwise?: KeyKind;
  /** The sort of thing it takes: named only when it is in another box. */
  same?: KeyKind;
  /** Not a key: a right one is not remarked on. */
  plain?: true;
}

/** The store's address in the ways Shopify's connector reads it: its name, its address, the admin's. */
function isShop(v: string): boolean {
  const at = v.toLowerCase().replace(/^[a-z]+:\/\//, "");
  if (/^admin\.shopify\.com\/store\/[a-z0-9-]+/.test(at)) return true;
  const host = at
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "")
    .replace(/^www\./, "");
  return /^[a-z0-9][a-z0-9-]{0,60}(\.myshopify(\.com)?)?$/.test(host);
}

const isUrl = (v: string): boolean => {
  try {
    const url = new URL(v);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

const KEY_FILE: Box = { takes: isGoogleKeyFile, point: "copy_key", otherwise: "not_file" };
const SHOP: Record<string, Box> = {
  shop: { takes: isShop, point: "address", otherwise: "not_address", same: "address", plain: true },
  client_id: { takes: (v) => HEX.test(v), point: "copy_key" },
  client_secret: { takes: (v) => HEX.test(v) || v.startsWith("shpss_"), point: "copy_key" },
};
const META_TOKEN: Box = { takes: (v) => /^EAA\S+$/.test(v), point: "copy_key" };
const metaNumber = (takes: RegExp): Box => ({
  takes: (v) => takes.test(v),
  point: "number",
  otherwise: "not_number",
  same: "number",
  plain: true,
});

const BOXES: Readonly<Partial<Record<ConnectId, Readonly<Record<string, Box>>>>> = {
  stripe: {
    key: {
      takes: (v) => v.startsWith("rk_live_"),
      point: "copy_key",
      otherwise: "not_key",
      same: "stripe_limited",
    },
  },
  shopify: SHOP,
  "own_app.shopify_write": SHOP,
  woocommerce: {
    site_url: {
      // Typed without its beginning, or copied from a page of the shop: connecting makes it whole.
      takes: (v) => shopAddress(v) !== null,
      point: "address",
      otherwise: "not_address",
      same: "address",
      plain: true,
    },
    consumer_key: { takes: (v) => v.startsWith("ck_"), point: "copy_key", otherwise: "not_key" },
    consumer_secret: { takes: (v) => v.startsWith("cs_"), point: "copy_key", otherwise: "not_key" },
  },
  ga4: {
    property_id: {
      takes: (v) => /^(properties\/)?\d{4,}$/.test(v),
      point: "number",
      otherwise: "not_number",
      same: "number",
      plain: true,
    },
    service_account_json: KEY_FILE,
  },
  search_console: {
    site_url: {
      takes: (v) => /^sc-domain:[a-z0-9.-]+\.[a-z]{2,}$/i.test(v) || isUrl(v),
      point: "address",
      otherwise: "not_address",
      same: "address",
      plain: true,
    },
    service_account_json: KEY_FILE,
  },
  square: {
    access_token: {
      takes: (v) => /^(EAAA|(sandbox-)?sq0at[a-z]-)\S{16,}$/.test(v),
      point: "copy_key",
    },
  },
  meta_ads: { ad_account_id: metaNumber(/^(act_)?\d{5,}$/), access_token: META_TOKEN },
  "own_app.meta_ads": { ad_account_id: metaNumber(/^(act_)?\d{5,}$/), access_token: META_TOKEN },
  "own_app.meta_publish": {
    page_id: metaNumber(/^\d{5,}$/),
    ig_user_id: metaNumber(/^\d{5,}$/),
    access_token: META_TOKEN,
  },
};

/**
 * Pure: whether a text belongs in a box, and where to go back to when it
 * doesn't. Null when the box is empty or its shape can't tell.
 */
export function checkKey(
  id: ConnectId,
  field: string,
  value: string,
  /** The form's other boxes, for one pasted twice. */
  others: Readonly<Record<string, string>> = {},
): Verdict | null {
  const box = BOXES[id]?.[field];
  const v = value.trim();
  if (box === undefined || v === "") return null;
  if (id === "stripe" && v.startsWith("rk_test_")) return { state: "test", point: "start" };
  // Shopify's ID and an older secret look alike: only the same one twice can be told.
  if (field === "client_secret" && v === others["client_id"]?.trim()) {
    return { state: "wrong", kind: "shopify_id", point: box.point };
  }
  if (box.takes(v)) return box.plain ? null : { state: "right" };
  // Meta's app secret has the shape of Shopify's client ID, so it is known only in Meta's box.
  if (box === META_TOKEN && HEX.test(v)) {
    return { state: "wrong", kind: "meta_secret", point: box.point };
  }
  const kind = whatIs(v);
  // Stripe's full-access key means the right one was never made: that starts at the beginning.
  if (id === "stripe" && kind === "stripe_full") {
    return { state: "wrong", kind, point: "start" };
  }
  if (kind !== null && kind !== box.same) {
    return { state: "wrong", kind, point: box.point };
  }
  return box.otherwise === undefined
    ? null
    : { state: "wrong", kind: box.otherwise, point: box.point };
}
