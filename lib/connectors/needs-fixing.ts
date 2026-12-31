// Whether a connection waits for its owner, and the place that puts it right
// (TASKS-MARKETING G-4; shared since TASKS-TEDI 159). The row on /connections,
// the menu, the bell, Home, Getting started and Lex all ask this one rule.
// Pure; components/connections/fix.ts turns a place into a numbered step.

import { serverKey } from "../../components/connections/server-words";

/** A place in a connection. In a walk (guide-data.ts) it is the id of the step that shows it. */
export type FixPoint =
  | "start"
  | "make_key"
  | "permissions"
  | "customer_data"
  | "copy_key"
  | "reader"
  | "install"
  | "number"
  | "address"
  | "account"
  | "sign_in";

/** The place each of the server's refusals is put right at (connectionsWords.said). */
const REFUSED_AT: Readonly<Record<string, FixPoint>> = {
  // Another key is made from the page where Stripe's button stands.
  "source.stripeFullAccess": "start",
  // The right one may stand below it in the same list.
  "source.stripePublishable": "copy_key",
  "source.stripeNotRestricted": "copy_key",
  // Stripe shows a live key once, so one refused later is made again.
  "source.stripeRejected": "start",
  "source.stripeMissingSaid": "permissions",
  "source.keyMissing": "permissions",
  "source.wooMissingSaid": "permissions",
  "source.wooRejected": "copy_key",
  "source.wooKeyPrefix": "copy_key",
  "source.wooFullAddress": "address",
  "source.wooHttps": "address",
  "source.wooUserinfo": "address",
  "source.wooPublic": "address",
  "source.wooNoApi": "address",
  "source.wooNoResolve": "address",
  "source.tokenNeeded": "copy_key",
  "source.squareNotToken": "copy_key",
  "source.squareRejected": "copy_key",
  "source.shopifyBothNeeded": "copy_key",
  "source.shopifyRejected": "copy_key",
  "source.shopifyUnknownApp": "copy_key",
  "source.shopifyAddress": "address",
  "source.shopifyNoStore": "address",
  "source.shopifyNotInstalled": "install",
  "source.shopifyStopped": "install",
  "source.shopifyOtherOrg": "start",
  "source.shopifyMissing": "permissions",
  // Orders wait for a yes of their own, beside the permissions.
  "source.shopifyProtected": "customer_data",
  "source.shopifyNeeds": "permissions",
  "source.shopifyExtra": "permissions",
  "source.shopifyExtraNow": "permissions",
  "source.accessEnded": "sign_in",
  "source.stripeSandbox": "start",
  "source.wooWebPage": "address",
  "source.wooMoved": "address",
  "source.gaPropertyId": "number",
  "source.gaCantRead": "reader",
  // Signed in with Google: with an account that may read it.
  "source.gaSignedInCantRead": "sign_in",
  "source.scSignedInCantRead": "sign_in",
  "source.scCantRead": "reader",
  "source.scProperty": "address",
  "source.pasteKey": "copy_key",
  "source.notKey": "copy_key",
  "source.privateKey": "copy_key",
  "source.googleRejected": "copy_key",
  "source.metaAccountId": "number",
  "source.metaPasteToken": "copy_key",
  // A system user's token ends when Meta said it would: a new one is generated.
  "source.metaRejected": "make_key",
  "source.metaCantRead": "reader",
  "source.metaNeedsAdsRead": "permissions",
  "shop.notAccepted": "install",
  "shop.stopped": "install",
  "metaCred.oneLine": "copy_key",
  "metaCred.pageToken": "copy_key",
  "metaCred.numberPage": "number",
  "metaCred.numberIg": "number",
  "metaCred.numberAd": "number",
  "metaCred.publishPage": "number",
  "metaCred.adsAccount": "number",
  "metaCred.noPageToken": "reader",
  "google.authLost": "sign_in",
  "google.accessEnded": "sign_in",
  // Another Google account manages the profile now: that one signs in.
  "google.notManaged": "sign_in",
  "tiktokAds.auth": "sign_in",
  "tiktokAds.permission": "sign_in",
  "meta.auth": "copy_key",
};

/** Where a refusal the server said, or a stored last error, is put right; null when no step does. */
export function refusedAt(said: string): FixPoint | null {
  const key = serverKey(said);
  return key === null ? null : (REFUSED_AT[key] ?? null);
}

/** Whether a connection waits for the owner: it stopped, or was refused for something a step puts right. */
export function needsFixing(status: string, lastError: string | null): boolean {
  if (status === "failed" || status === "paused") return true;
  return status === "connected" && lastError !== null && refusedAt(lastError) !== null;
}

/** The refusals with a step, for the test that holds them to the server's sentences. */
export const refusedKeys = (): readonly string[] => Object.keys(REFUSED_AT);
