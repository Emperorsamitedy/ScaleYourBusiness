// The permission cards of /connections: where each one is, and in which
// platform's row it stands — TASKS-TEDI 103, 142. Pure, so it is tested. Which
// permission belongs to which account is lib/execution/raises.ts's.

import type { ExecutionProviderId } from "../../lib/execution/scopes";
import { SERVICE_ID, readPostingReturn } from "./posting";

/** The write consents this screen asks for; the rest are approved one by one, elsewhere. */
export type WriteCardId = Extract<
  ExecutionProviderId,
  | "meta_ads"
  | "meta_publish"
  | "instagram_publish"
  | "instagram_service"
  | "facebook_service"
  | "tiktok_service"
  | "tiktok_publish"
  | "tiktok_ads"
  | "shopify_write"
  | "google_business_reviews"
  | "google_ads"
  | "email_campaign"
>;

export interface WriteCard {
  /** The id of the card's title: links lead to it (lib/connectors/named-tools.ts). */
  title: string;
  /** What its form opens as: `cn-grant-<grant>`. */
  grant: string;
  /** The platform's own name, the same in every language; null where the catalogue has one. */
  name: string | null;
  /** The platform's row in the list, where the card is drawn. */
  row: string;
  /**
   * How the platform is read: with a key of its own, a connection apart; with
   * this same permission, where the platform gives one for both; or not at all.
   */
  reads: "apart" | "together" | "none";
}

export const WRITE_CARDS: Readonly<Record<WriteCardId, WriteCard>> = {
  meta_ads: {
    title: "cn-write-title-meta-ads",
    grant: "meta_ads",
    name: "Meta Ads",
    row: "meta_ads",
    reads: "apart",
  },
  meta_publish: {
    title: "cn-write-title-social",
    grant: "meta_publish",
    name: "Facebook",
    row: "facebook",
    reads: "none",
  },
  instagram_publish: {
    title: "cn-instagram-title",
    grant: "instagram",
    name: "Instagram",
    row: "instagram",
    reads: "none",
  },
  // The same platforms through the posting service, while the business has
  // no sign-in of its own there: one card stands in the row (posting.ts).
  instagram_service: {
    title: "cn-posting-instagram-title",
    grant: "posting-instagram",
    name: "Instagram",
    row: "instagram",
    reads: "together",
  },
  facebook_service: {
    title: "cn-posting-facebook-title",
    grant: "posting-facebook",
    name: "Facebook",
    row: "facebook",
    reads: "together",
  },
  tiktok_service: {
    title: "cn-posting-tiktok-title",
    grant: "posting-tiktok",
    name: "TikTok",
    row: "tiktok",
    reads: "together",
  },
  tiktok_publish: {
    title: "cn-tiktok-title",
    grant: "tiktok",
    name: "TikTok",
    row: "tiktok",
    reads: "none",
  },
  tiktok_ads: {
    title: "cn-ttads-title",
    grant: "tiktok-ads",
    name: "TikTok Ads",
    row: "tiktok_ads",
    reads: "together",
  },
  shopify_write: {
    title: "cn-write-title-other",
    grant: "shopify_write",
    name: "Shopify",
    row: "shopify",
    reads: "apart",
  },
  google_business_reviews: {
    title: "cn-google-title",
    grant: "google",
    name: null,
    row: "google_business_reviews",
    reads: "together",
  },
  google_ads: {
    title: "cn-gads-title",
    grant: "gads",
    name: "Google Ads",
    row: "google_ads",
    reads: "together",
  },
  email_campaign: {
    title: "cn-email-title",
    grant: "email",
    name: null,
    row: "email_campaign",
    reads: "none",
  },
};

export const WRITE_CARD_IDS = Object.keys(WRITE_CARDS) as readonly WriteCardId[];

export function isWriteCard(id: string): id is WriteCardId {
  return Object.hasOwn(WRITE_CARDS, id);
}

/**
 * Pure: can this server ask for the permission now? A card with a sign-in of
 * its own only where that sign-in is set up (null: its data couldn't be read,
 * so the card isn't drawn); the others where the write side lists them.
 */
export function canAsk(
  id: string,
  i: {
    signIns: Partial<Record<WriteCardId, { configured: boolean } | null>>;
    listed: readonly string[];
  },
): boolean {
  if (!isWriteCard(id)) return false;
  const signIn = i.signIns[id];
  return signIn === undefined ? i.listed.includes(id) : signIn?.configured === true;
}

/** Meta's sign-in returns for one of two permissions; one it doesn't name is said on the first. */
export function metaReturnCard(provider: string | null): "meta_ads" | "meta_publish" {
  return provider === "meta_ads" ? "meta_ads" : "meta_publish";
}

/** The other sign-ins' own key in the address they come back to. */
const RETURNS: Readonly<Record<string, WriteCardId>> = {
  instagram: "instagram_publish",
  tiktok: "tiktok_publish",
  tiktokads: "tiktok_ads",
  google: "google_business_reviews",
  gads: "google_ads",
};

/** Pure: the card a sign-in comes back for, whose answer is said inside it. */
export function returnCard(search: string): WriteCardId | null {
  const q = new URLSearchParams(search);
  if (q.has("meta")) return metaReturnCard(q.get("provider"));
  const posting = readPostingReturn(search);
  if (posting !== null) return posting.platform === null ? null : SERVICE_ID[posting.platform];
  const back = Object.keys(RETURNS).find((key) => q.has(key));
  return back === undefined ? null : (RETURNS[back] ?? null);
}
