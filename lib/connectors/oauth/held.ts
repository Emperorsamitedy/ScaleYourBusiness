// The access a one-button connection holds, as it is encrypted at rest: one
// JSON object the provider module reads like any other credential, plus what a
// renewal needs. A pasted key has no `via` and is never renewed.

export const ONE_BUTTON_VIA = "one_button";

export interface HeldAccess {
  via: typeof ONE_BUTTON_VIA;
  access_token: string;
  refresh_token: string;
  /** When this access began and when it ends, ISO. */
  obtained_at: string;
  expires_at: string;
  /** What the provider module needs beside the token (shop, environment, scopes). */
  [extra: string]: string;
}

const NEEDED = ["access_token", "refresh_token", "obtained_at", "expires_at"] as const;

/** The access held in a decrypted credential; null for a pasted key. */
export function heldAccess(secret: string): HeldAccess | null {
  if (!secret.startsWith("{")) return null;
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(secret) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (value["via"] !== ONE_BUTTON_VIA) return null;
  if (!NEEDED.every((k) => typeof value[k] === "string" && value[k] !== "")) return null;
  return Object.values(value).every((v) => typeof v === "string") ? (value as HeldAccess) : null;
}

/** Whether a pasted secret claims to be a sign-in's. The paste box refuses one: only a callback makes them. */
export function claimsHeld(secret: string): boolean {
  try {
    // Trimmed as the provider modules trim it, so nothing in front can hide the mark.
    const value = JSON.parse(secret.trim()) as unknown;
    return typeof value === "object" && value !== null && "via" in value;
  } catch {
    return false;
  }
}

/** How a renewal ended. `ended` is the platform's own word that the permission is over. */
export type Renewal =
  | { kind: "renewed"; held: HeldAccess }
  | { kind: "ended" }
  /** Refused without saying whose fault it is: the owner's permission or ScaleX's own keys. */
  | { kind: "refused" }
  | { kind: "no_answer" };
