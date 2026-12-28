// Keeping one-button access alive — TASKS-TEDI 120. Whoever is about to read
// with a stored credential asks here for it; access that is about to end is
// renewed first, and the new pair takes the old one's place, encrypted.
//
//   Stripe, Shopify — the access lasts an hour, so nearly every read renews.
//   Square          — it lasts thirty days; Square asks for a renewal at least
//                     every seven, so the daily read renews after six.
//
// One renewal at a time per connection (an advisory lock): two at once would
// each end the other's new access. A pasted key passes straight through.

import { and, eq, ne } from "drizzle-orm";
import { db } from "../../../db";
import { withAdvisoryLock } from "../../../db/advisory-lock";
import { connections } from "../../../db/schema";
import { ProviderError } from "../provider";
import { decryptSecret, encryptSecret } from "../secrets";
import { oneButtonConfig } from "./config";
import { AccessEndedError } from "./errors";
import type { HeldAccess, Renewal } from "./held";
import { heldAccess } from "./held";
import { RENEW_ATTEMPTS } from "./http";
import type { OneButtonPlatform } from "./platforms";
import { isOneButtonPlatform } from "./platforms";
import { shopifyRenew } from "./shopify";
import { squareRenew } from "./square";
import { stripeRenew } from "./stripe";

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Access with less than this left is renewed: longer than any one read takes. */
export const RENEW_AHEAD_MS = 15 * MINUTE;
export const SQUARE_RENEW_AFTER_MS = 6 * DAY;
const LOCK_TRIES = 40;
const LOCK_WAIT_MS = 250;

export function renewalDue(platform: OneButtonPlatform, held: HeldAccess, now: Date): boolean {
  if (Date.parse(held.expires_at) - now.getTime() <= RENEW_AHEAD_MS) return true;
  return (
    platform === "square" && now.getTime() - Date.parse(held.obtained_at) >= SQUARE_RENEW_AFTER_MS
  );
}

async function renewAt(platform: OneButtonPlatform, held: HeldAccess, now: Date): Promise<Renewal> {
  const config = oneButtonConfig(platform);
  // ScaleX's own side was switched off: not the owner's doing.
  if (config === null) return { kind: "refused" };
  switch (platform) {
    case "square":
      return squareRenew(config, held, now);
    case "stripe":
      return stripeRenew(config, held, now);
    case "shopify":
      return shopifyRenew(config, held, now);
    case "woocommerce":
      return { kind: "refused" };
  }
}

type StoredConnection = Pick<
  typeof connections.$inferSelect,
  "id" | "account_id" | "provider" | "encrypted_secret"
>;

function secretOf(row: StoredConnection): string {
  if (row.encrypted_secret === null) {
    throw new Error("no credential at rest: reconnect the provider");
  }
  return decryptSecret(row.encrypted_secret);
}

/** Under the lock: renew what is stored now, unless someone just did. */
async function renewStored(id: string, now: Date): Promise<string> {
  const [row] = await db
    .select()
    .from(connections)
    .where(and(eq(connections.id, id), ne(connections.status, "disconnected")));
  if (!row) throw new Error("no credential at rest: reconnect the provider");
  const secret = secretOf(row);
  const held = heldAccess(secret);
  if (held === null || !isOneButtonPlatform(row.provider)) return secret;
  if (!renewalDue(row.provider, held, now)) return secret;

  const renewal = await renewAt(row.provider, held, now);
  console.log(
    JSON.stringify({
      event: "one_button_renewal",
      account_id: row.account_id,
      connection_id: row.id,
      provider: row.provider,
      outcome: renewal.kind,
    }),
  );
  if (renewal.kind === "renewed") {
    const next = JSON.stringify(renewal.held);
    await db
      .update(connections)
      .set({ encrypted_secret: encryptSecret(next) })
      // Disconnected meanwhile: what was wiped stays wiped.
      .where(and(eq(connections.id, id), ne(connections.status, "disconnected")));
    return next;
  }
  if (renewal.kind === "ended") throw new AccessEndedError(row.provider);
  // No clear answer: what is held is used for as long as it lasts.
  if (Date.parse(held.expires_at) > now.getTime() + MINUTE) return secret;
  if (renewal.kind === "no_answer") {
    throw new ProviderError(`${row.provider}: network failure after ${RENEW_ATTEMPTS} attempts`);
  }
  // Square alone doesn't say whose fault a refusal is; after thirty days of them it is over.
  if (row.provider === "square") throw new AccessEndedError(row.provider);
  throw new ProviderError(`${row.provider}: ScaleX couldn't renew its access just now`);
}

/** The credential to read with now. Renews it first when it is about to end. */
export async function usableSecret(row: StoredConnection, now = new Date()): Promise<string> {
  const secret = secretOf(row);
  const held = heldAccess(secret);
  if (held === null || !isOneButtonPlatform(row.provider)) return secret;
  if (!renewalDue(row.provider, held, now)) return secret;
  for (let attempt = 0; attempt < LOCK_TRIES; attempt += 1) {
    const got = await withAdvisoryLock<string | null>(
      `one_button_renewal:${row.id}`,
      () => renewStored(row.id, now),
      () => null,
    );
    if (got !== null) return got;
    await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS));
  }
  throw new ProviderError(`${row.provider}: ScaleX couldn't renew its access just now`);
}
