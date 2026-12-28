// Why "Continue with Google" came back without connecting (task 120). Pure,
// and safe in the browser: the address carries only a code from this closed
// set, and the screen says it from the catalogue
// (connections.googleData.reason). A code it doesn't know reads as the
// generic sentence, so no text from an address is ever shown as ScaleX's.

import type { GoogleDataProvider } from "./grant";

export const GOOGLE_DATA_REASONS = [
  "start_here",
  "signed_out",
  "owner_only",
  "unavailable",
  "already_connected",
  "start_again",
  "foreign",
  "admin_blocked",
  "google_error",
  "too_much",
  "nothing_allowed",
  "no_refresh",
  "google_auth",
  "google_permission",
  "google_busy",
  "google_refused",
  "internal",
] as const;

export type GoogleDataReason = (typeof GOOGLE_DATA_REASONS)[number];

export function isGoogleDataReason(value: unknown): value is GoogleDataReason {
  return GOOGLE_DATA_REASONS.some((r) => r === value);
}

/** What the redirect back to /connections says. */
export interface GoogleDataReturn {
  kind: "pick" | "cancelled" | "error";
  /** The card the sign-in was started from. */
  at: GoogleDataProvider;
  reason: GoogleDataReason | null;
}

/** Pure: the address's word on a sign-in that just came back, or null when there is none. */
export function returnFrom(search: string): GoogleDataReturn | null {
  const q = new URLSearchParams(search);
  const kind = q.get("google_data");
  if (kind !== "pick" && kind !== "cancelled" && kind !== "error") return null;
  const reason = q.get("reason");
  return {
    kind,
    at: q.get("at") === "search_console" ? "search_console" : "ga4",
    reason: isGoogleDataReason(reason) ? reason : null,
  };
}
