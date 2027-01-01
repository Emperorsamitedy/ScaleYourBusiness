// How each connection opens (TASKS-MARKETING G-4): what it gives, roughly how
// many steps, and what to have ready. The words are connections.opening; this
// is which connections there are and what can be counted. Pure, and safe in the
// browser.

import type { ProviderId } from "../../lib/connectors/scopes";
import type { GuideData } from "./guide-data";
import { GUIDE_DATA } from "./guide-data";
import type { Answer } from "./guide";
import { pathOf } from "./guide/ask";
import { INSTAGRAM_STEPS, SETUP_STEPS } from "./setup-steps";

/** Connected with a key pasted into ScaleX's own form. */
export type ReadId = Exclude<ProviderId, "fixture">;
/** Connected by signing in on the platform's own page. */
export type SignInId =
  | "instagram"
  | "instagram_service"
  | "facebook_service"
  | "tiktok_service"
  | "tiktok_publish"
  | "tiktok_ads"
  | "google_ads"
  | "google_business_reviews";
/** Connected with the owner's own app, under write access. */
export type OwnAppId = "own_app.meta_publish" | "own_app.meta_ads" | "own_app.shopify_write";
export type ConnectId = ReadId | SignInId | OwnAppId;

/** Whether a phone will do: a key file has to be saved, or the platform's pages need a wide screen. */
export const NEEDS_COMPUTER: Readonly<Record<ConnectId, boolean>> = {
  stripe: true,
  shopify: true,
  woocommerce: false,
  ga4: true,
  square: false,
  search_console: true,
  meta_ads: true,
  instagram: false,
  instagram_service: false,
  facebook_service: false,
  tiktok_service: false,
  tiktok_publish: false,
  tiktok_ads: false,
  google_ads: false,
  google_business_reviews: false,
  "own_app.meta_publish": true,
  "own_app.meta_ads": true,
  "own_app.shopify_write": true,
};

/** Connected on the platform's own page: there is no key to fetch first. */
export const SIGNS_IN: Readonly<Record<ConnectId, boolean>> = {
  stripe: false,
  shopify: false,
  woocommerce: false,
  ga4: false,
  square: false,
  search_console: false,
  meta_ads: false,
  instagram: true,
  instagram_service: true,
  facebook_service: true,
  tiktok_service: true,
  tiktok_publish: true,
  tiktok_ads: true,
  google_ads: true,
  google_business_reviews: true,
  "own_app.meta_publish": false,
  "own_app.meta_ads": false,
  "own_app.shopify_write": false,
};

export const CONNECT_IDS = Object.keys(NEEDS_COMPUTER) as readonly ConnectId[];

export function isConnectId(id: string): id is ConnectId {
  return Object.hasOwn(NEEDS_COMPUTER, id);
}

/** Where a connection's opening words are: a catalogue key holds no dot of its own. */
export const openingKey = (id: ConnectId): string => `opening.${id.replace(".", "_")}`;

/** Where the line on what ScaleX can do now is, said once it is connected. */
export const nowKey = (id: ConnectId): string => `firstRead.now.${id.replace(".", "_")}`;

/**
 * The steps of a sign-in with no walk of its own (words: connections.opening.signIn):
 * the word, the platform's own page, allowing it there; TikTok's ads want a code
 * from the email too, and Google asks which account.
 */
export const SIGN_IN_STEPS: Readonly<Partial<Record<ConnectId, readonly string[]>>> = {
  instagram_service: ["word", "sign_in", "allow"],
  facebook_service: ["word", "sign_in", "allow"],
  tiktok_service: ["word", "sign_in", "allow"],
  tiktok_publish: ["word", "sign_in", "allow"],
  tiktok_ads: ["word", "sign_in", "allow", "code"],
  google_ads: ["word", "sign_in", "allow", "pick"],
  google_business_reviews: ["word", "sign_in", "allow", "pick"],
};

/** The written steps of a connection, in order; null for the owner's own app, whose steps the server holds. */
export function writtenSteps(id: ConnectId): readonly string[] | null {
  if (id === "instagram") return INSTAGRAM_STEPS;
  return SETUP_STEPS[id]?.steps ?? SIGN_IN_STEPS[id] ?? null;
}

/**
 * Roughly how many steps: where there is a walk, as many as it counts itself,
 * the result included, and only those the answer to its question leaves. Null
 * when nothing can be counted.
 */
export function stepCount(
  id: ConnectId,
  /** The steps written on the server, for the owner's own app. */
  written: number | null = null,
  data: GuideData = GUIDE_DATA,
  answer: Answer | null = null,
): number | null {
  const walk = data[id];
  if (walk !== undefined) return pathOf(walk, answer).steps.length + 1;
  return writtenSteps(id)?.length ?? written;
}
