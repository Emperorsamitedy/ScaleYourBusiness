// The permission cards of /connections: where each one is, and which are in
// sight — TASKS-TEDI 103. Pure, so it is tested. Which permission belongs to
// which account is lib/execution/raises.ts's.

import type { Raise } from "../../lib/execution/raises";
import type { ExecutionProviderId } from "../../lib/execution/scopes";

/** The write consents this screen asks for; the rest are approved one by one, elsewhere. */
export type WriteCardId = Extract<
  ExecutionProviderId,
  | "meta_ads"
  | "meta_publish"
  | "instagram_publish"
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
}

/** In the order the cards are listed: social media, then everything else. */
export const WRITE_CARDS: Readonly<Record<WriteCardId, WriteCard>> = {
  meta_ads: { title: "cn-write-title-meta-ads", grant: "meta_ads", name: "Meta Ads" },
  meta_publish: { title: "cn-write-title-social", grant: "meta_publish", name: "Facebook" },
  instagram_publish: { title: "cn-instagram-title", grant: "instagram", name: "Instagram" },
  tiktok_publish: { title: "cn-tiktok-title", grant: "tiktok", name: "TikTok" },
  tiktok_ads: { title: "cn-ttads-title", grant: "tiktok-ads", name: "TikTok Ads" },
  shopify_write: { title: "cn-write-title-other", grant: "shopify_write", name: "Shopify" },
  google_business_reviews: { title: "cn-google-title", grant: "google", name: null },
  google_ads: { title: "cn-gads-title", grant: "gads", name: "Google Ads" },
  email_campaign: { title: "cn-email-title", grant: "email", name: null },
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

/**
 * Pure: of the accounts just said to be raisable, those that still are. One
 * disconnected or given since is no longer said, so the next time is said anew.
 */
export function stillRaisable(
  said: readonly WriteCardId[],
  rows: readonly Raise[],
): readonly WriteCardId[] {
  return said.filter((id) => rows.some((r) => r.write === id && r.how === "allow"));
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

/**
 * Pure: the card an address is about: the one it names (`?focus=`), or the
 * one a sign-in comes back for, whose answer is said inside it. It has to be
 * in sight, whatever is folded.
 */
export function cardFromSearch(search: string): WriteCardId | null {
  const q = new URLSearchParams(search);
  const focus = q.get("focus");
  const named = WRITE_CARD_IDS.find((id) => WRITE_CARDS[id].title === focus);
  if (named !== undefined) return named;
  if (q.has("meta")) return metaReturnCard(q.get("provider"));
  const back = Object.keys(RETURNS).find((key) => q.has(key));
  return back === undefined ? null : (RETURNS[back] ?? null);
}

export interface WritePlaces {
  /** Given already, working or paused. */
  given: WriteCardId[];
  /** Not given, and in sight: the one asked for, or those an account being read could have. */
  next: WriteCardId[];
  /** Not given, folded under one line. */
  rest: WriteCardId[];
}

/** Pure: which cards stand where. One not given is in sight only for a reason. */
export function writePlaces(i: {
  /** The cards this server could read. */
  drawn: readonly WriteCardId[];
  held: ReadonlySet<string>;
  raisable: ReadonlySet<string>;
  /** The one just asked for: the others not given fold away. */
  asked: WriteCardId | null;
  /** Cards in the middle of something, or that just said something. */
  kept: ReadonlySet<string>;
}): WritePlaces {
  const asked = i.asked !== null && !i.held.has(i.asked) ? i.asked : null;
  const out: WritePlaces = { given: [], next: [], rest: [] };
  for (const id of WRITE_CARD_IDS) {
    if (!i.drawn.includes(id)) continue;
    const wanted = asked === null ? i.raisable.has(id) : id === asked;
    if (i.held.has(id)) out.given.push(id);
    else if (wanted || i.kept.has(id)) out.next.push(id);
    else out.rest.push(id);
  }
  return out;
}
