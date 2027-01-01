// The step that puts a refused connection right (TASKS-MARKETING G-4). A
// refusal is read by its key in the server's own sentences (server-words.ts),
// a sign-in's by its reason code, a pasted key by key-kind.ts; each comes to a
// place in the connection, and the place to a numbered step. Pure. Which
// refusal is mended where, and whether one waits for the owner, is
// lib/connectors/needs-fixing.ts: the menu and the lists ask it too.

import type { GuideData } from "./guide-data";
import { GUIDE_DATA } from "./guide-data";
import type { Answer } from "./guide";
import { answerWith, pathOf } from "./guide/ask";
import type { ConnectId } from "./openings";
import { writtenSteps } from "./openings";
import type { FixPoint } from "../../lib/connectors/needs-fixing";
import { refusedAt } from "../../lib/connectors/needs-fixing";

export type { FixPoint } from "../../lib/connectors/needs-fixing";
export { needsFixing, refusedAt, refusedKeys } from "../../lib/connectors/needs-fixing";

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
  tiktok_service: { sign_in: "sign_in", permissions: "allow" },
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

/** Whether a sign-in can be made here now: there is none, or the one there stopped (lib/execution/connections canSignInAgain). */
export function canSignIn(held: { status: string } | null): boolean {
  return held === null || held.status === "paused" || held.status === "failed";
}

/**
 * The same for a sign-in that stood (never for a key): one that paused was
 * refused by its platform, one that failed is never read again by itself, and
 * both are signed in again.
 */
export function heldAt(status: string, lastError: string | null): FixPoint | null {
  return (
    (lastError === null ? null : refusedAt(lastError)) ??
    (status === "paused" || status === "failed" ? "sign_in" : null)
  );
}

/** The places where what ScaleX holds has to change; elsewhere the platform's side does. */
const IN_THE_FORM: readonly (FixPoint | null)[] = [
  "start",
  "make_key",
  "copy_key",
  "number",
  "address",
  "sign_in",
];

/** Whether another key, or signing in again, mends it. */
export function needsNewKey(point: FixPoint | null): boolean {
  return IN_THE_FORM.includes(point);
}

/**
 * Whether a source that stopped can read again with the key it has
 * (/api/connections/sync). Not once the permission itself ended: then only
 * signing in again helps.
 */
export function canTryAgain(status: string, point: FixPoint | null): boolean {
  return (status === "failed" || status === "paused") && point !== "sign_in";
}
