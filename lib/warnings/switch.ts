// Warnings sent at once: the email's switch. Pure, so its rule is pinned by a
// unit test. lib/summary/prefs reads and writes users.notification_prefs;
// this decides.
//
//   warning_emails: true | false | absent.
// Absent means on: a warning that looks ahead (money tight in the weeks
// ahead, something that may run out before its next delivery) is worth one
// email the first time it appears, and it reached only the app and the
// Monday summary before. An explicit false is the owner's word and always
// wins. The switch is the owner's own, on Alerts and modules.

import { createHmac, timingSafeEqual } from "node:crypto";
import { stableKey } from "../core/derived-key";

export const WARNING_PREF_KEY = "warning_emails";

/** What the owner said, if anything: true, false, or null for "never said". */
export function warningPref(prefs: unknown): boolean | null {
  if (prefs === null || typeof prefs !== "object") return null;
  const value = (prefs as Record<string, unknown>)[WARNING_PREF_KEY];
  return typeof value === "boolean" ? value : null;
}

/** Whether a warning's email goes out: unless the owner switched it off. */
export function warningEmailOn(pref: boolean | null): boolean {
  return pref !== false;
}

// W-6: the stop link, which needs no sign-in. A signed token,
// `<user id>.<HMAC>`, keyed by its own purpose label over CONNECTOR_KEY
// (lib/core/derived-key's stableKey), so a link in an old email keeps
// working. It is not the weekly summary's token (lib/summary/switch): a
// different label and a different message, so neither verifies as the other.
// The token is the whole credential and does one thing: switch this owner's
// warning emails off.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `<uuid>.<43 base64url chars>`. Checked before anything else. */
export const WARNING_STOP_TOKEN_RE = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/i;

const stopMac = (userId: string) =>
  createHmac("sha256", stableKey("syb-warning-email-stop-v1"))
    .update(`warning-email-stop:${userId.toLowerCase()}`)
    .digest("base64url");

export function warningStopToken(userId: string): string {
  return `${userId.toLowerCase()}.${stopMac(userId)}`;
}

/** The user a warning stop token was minted for, or null for anything SYB didn't sign for this. */
export function verifyWarningStopToken(token: string): string | null {
  if (!WARNING_STOP_TOKEN_RE.test(token)) return null;
  const dot = token.indexOf(".");
  const userId = token.slice(0, dot);
  if (!UUID_RE.test(userId)) return null;
  const want = Buffer.from(stopMac(userId));
  const got = Buffer.from(token.slice(dot + 1));
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  return userId.toLowerCase();
}
