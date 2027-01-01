// The platforms an owner can connect with one button, and why a press came
// back without connecting — TASKS-TEDI 120, specs/one-button-connect-v1.md.
// Pure, and safe in the browser.

export const ONE_BUTTON_PLATFORMS = ["square", "stripe", "shopify", "woocommerce"] as const;
export type OneButtonPlatform = (typeof ONE_BUTTON_PLATFORMS)[number];

export function isOneButtonPlatform(value: unknown): value is OneButtonPlatform {
  return typeof value === "string" && (ONE_BUTTON_PLATFORMS as readonly string[]).includes(value);
}

/** What /api/connections says of a platform whose button is ready; null when it isn't. */
export interface OneButtonOffer {
  /** Where the button's form goes. */
  start: string;
  /** WooCommerce lives on the shop's own website, so its address is asked for. */
  asks_address: boolean;
}

/**
 * The address carries only one of these codes; the screen says the fixed
 * sentence for it (connections.oneButton.reason.*), and an unknown code reads
 * as "unfinished". No text from an address is ever shown.
 */
export const ONE_BUTTON_REASONS = [
  "start_here",
  "signed_out",
  "owner_only",
  "unavailable",
  "already_connected",
  "address",
  "start_again",
  "foreign",
  "too_much",
  "not_readable",
  "sandbox",
  "busy",
  "refused",
  "unfinished",
  "internal",
] as const;
export type OneButtonReason = (typeof ONE_BUTTON_REASONS)[number];

export function isOneButtonReason(value: unknown): value is OneButtonReason {
  return typeof value === "string" && (ONE_BUTTON_REASONS as readonly string[]).includes(value);
}

export type OneButtonResult =
  | { platform: OneButtonPlatform; kind: "connected" | "cancelled" }
  | { platform: OneButtonPlatform; kind: "failed"; reason: OneButtonReason };

/** The address of the connections screen with how a press ended. */
export function oneButtonReturn(origin: string, result: OneButtonResult): string {
  const url = new URL("/connections", origin);
  url.searchParams.set("onebutton", result.kind);
  url.searchParams.set("platform", result.platform);
  if (result.kind === "failed") url.searchParams.set("reason", result.reason);
  return url.toString();
}

/** The same read back from an address; null when it says nothing of a press. */
export function readOneButtonReturn(search: string): OneButtonResult | null {
  const q = new URLSearchParams(search);
  const platform = q.get("platform");
  const kind = q.get("onebutton");
  if (!isOneButtonPlatform(platform)) return null;
  if (kind === "connected" || kind === "cancelled") return { platform, kind };
  if (kind !== "failed") return null;
  const reason = q.get("reason");
  return { platform, kind, reason: isOneButtonReason(reason) ? reason : "unfinished" };
}

export const ONE_BUTTON_KEYS = ["onebutton", "platform", "reason"] as const;
