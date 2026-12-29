// The step that puts a refused connection right (TASKS-MARKETING G-4). A
// refusal is read by its key in the server's own sentences (server-words.ts),
// a sign-in's by its reason code, a pasted key by key-kind.ts; each comes to a
// place in the connection, and the place to a numbered step. Pure.

import type { GuideData } from "./guide-data";
import { GUIDE_DATA } from "./guide-data";
import type { Answer } from "./guide";
import { answerWith, pathOf } from "./guide/ask";
import type { ConnectId } from "./openings";
import { writtenSteps } from "./openings";
import { serverKey } from "./server-words";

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

/** The places a refusal can send the owner to, and the written step each one is. */
export const POINTS: Readonly<Record<ConnectId, Readonly<Partial<Record<FixPoint, string>>>>> = {
  stripe: { start: "s1", make_key: "s2", permissions: "s3", copy_key: "s6" },
  shopify: {
    start: "s1",
    permissions: "s4",
    customer_data: "s6",
    install: "s7",
    copy_key: "s8",
    address: "s9",
  },
  woocommerce: { permissions: "s4", copy_key: "s5", address: "s6" },
  ga4: { copy_key: "s5", reader: "s6", number: "s8" },
  search_console: { copy_key: "s5", reader: "s6", address: "s8" },
  square: { copy_key: "s3" },
  meta_ads: {
    reader: "s7",
    make_key: "s8",
    permissions: "s9",
    copy_key: "s10",
    number: "s11",
  },
  instagram: { account: "s2", sign_in: "s4", permissions: "s4" },
  // A personal account is asked to change while signing in, so that is its written step.
  instagram_service: { account: "sign_in", sign_in: "sign_in", permissions: "allow" },
  facebook_service: { sign_in: "sign_in", permissions: "allow" },
  tiktok_publish: { sign_in: "sign_in", permissions: "allow" },
  tiktok_ads: { sign_in: "sign_in", permissions: "allow" },
  google_ads: { sign_in: "sign_in", permissions: "allow" },
  google_business_reviews: { sign_in: "sign_in", permissions: "allow" },
  "own_app.meta_publish": {
    start: "s0",
    reader: "s4",
    permissions: "s5",
    copy_key: "s5",
    number: "s6",
  },
  "own_app.meta_ads": {
    start: "s0",
    reader: "s4",
    permissions: "s5",
    copy_key: "s5",
    number: "s6",
  },
  "own_app.shopify_write": { start: "s0", permissions: "s2", install: "s3", copy_key: "s4" },
};

export interface FixStep {
  /** The step's id, in the walk or in the written steps. */
  id: string;
  /** Its number as the owner sees it. */
  n: number;
}

/**
 * The step at a place, numbered as it is shown; null when there is none to go
 * back to. Where the walk's question was answered so that it has no such step,
 * it is numbered as on the other answer, which showing it then takes (useFixStep).
 */
export function stepAt(
  id: ConnectId,
  point: FixPoint,
  data: GuideData = GUIDE_DATA,
  answer: Answer | null = null,
): FixStep | null {
  const written = POINTS[id][point];
  if (written === undefined) return null;
  const walk = data[id];
  if (walk !== undefined) {
    const shown = pathOf(walk, answerWith(walk, answer, point));
    const at = shown.steps.findIndex((s) => s.id === point);
    return at < 0 ? null : { id: point, n: at + 1 };
  }
  // The owner's own app counts its written steps from s0.
  if (id.startsWith("own_app.")) return { id: written, n: Number(written.slice(1)) + 1 };
  const at = (writtenSteps(id) ?? []).indexOf(written);
  return at < 0 ? null : { id: written, n: at + 1 };
}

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
  "source.gaPropertyId": "number",
  "source.gaCantRead": "reader",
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
  "metaCred.oneLine": "copy_key",
  "metaCred.pageToken": "copy_key",
  "metaCred.numberPage": "number",
  "metaCred.numberIg": "number",
  "metaCred.numberAd": "number",
  "metaCred.publishPage": "number",
  "metaCred.adsAccount": "number",
  "metaCred.noPageToken": "reader",
  "google.authLost": "sign_in",
  "meta.auth": "copy_key",
};

/** Where a refusal the server said, or a stored last error, is put right; null when no step does. */
export function refusedAt(said: string): FixPoint | null {
  const key = serverKey(said);
  return key === null ? null : (REFUSED_AT[key] ?? null);
}

/** Sign-in reasons no step of the owner's can put right. */
const NOT_THEIRS: ReadonlySet<string> = new Set([
  "owner_only",
  "signed_out",
  "unavailable",
  "already_connected",
  "access_level",
  "google_permission",
  "tiktok_permission",
  "google_busy",
  "tiktok_busy",
  "internal",
]);

/** Where a sign-in that came back without connecting is put right, by its reason code. */
export function reasonAt(code: string | null): FixPoint | null {
  if (code !== null && NOT_THEIRS.has(code)) return null;
  if (code === "not_professional") return "account";
  return code === "scope" ? "permissions" : "sign_in";
}

/** The same for a sign-in that stood: one that paused was refused by its platform, and is signed in again. */
export function heldAt(status: string, lastError: string | null): FixPoint | null {
  return (
    (lastError === null ? null : refusedAt(lastError)) ?? (status === "paused" ? "sign_in" : null)
  );
}

/** Whether a connection waits for the owner: it stopped, or was refused for something a step puts right. */
export function needsFixing(status: string, lastError: string | null): boolean {
  if (status === "failed" || status === "paused") return true;
  return status === "connected" && lastError !== null && refusedAt(lastError) !== null;
}

/** The places where what was typed into ScaleX has to change; elsewhere the platform's side does. */
const IN_THE_FORM: readonly (FixPoint | null)[] = [
  "start",
  "make_key",
  "copy_key",
  "number",
  "address",
];

/**
 * Whether only another key mends it. One that stopped is never read again on
 * its own (lib/connectors/sync.ts), so it is always connected anew.
 */
export function needsNewKey(status: string, point: FixPoint | null): boolean {
  return status === "failed" || status === "paused" || IN_THE_FORM.includes(point);
}

/** The refusals with a step, for the test that holds them to the server's sentences. */
export const refusedKeys = (): readonly string[] => Object.keys(REFUSED_AT);
