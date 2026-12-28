// One press of Connect, from the redirect out to the owner's return
// (connect_attempts). What protects it:
//   · state — names the row and is signed over the row's own facts (account,
//     platform, shop, the nonce's hash) with a key derived from the server's
//     secret, so it can't be made up or moved to another account.
//   · the browser — the nonce sits in an httpOnly cookie of the browser that
//     pressed the button; the row holds only its hash.
//   · once — the row is claimed the first time its state comes back, in one
//     statement, whatever the answer. A state that came back to the wrong
//     browser or the wrong account is claimed too: it is burnt, with any key
//     waiting in it.
//   · twenty minutes — long enough to find a password, no longer.

import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { db } from "../../../db";
import { connectAttempts } from "../../../db/schema";
import { derivedKey } from "../../core/derived-key";
import { secretMatches } from "../../core/secret-compare";
import { decryptSecret, encryptSecret } from "../secrets";
import { OneButtonError } from "./errors";
import type { OneButtonPlatform } from "./platforms";

export const ATTEMPT_TTL_MS = 20 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type AttemptRow = typeof connectAttempts.$inferSelect;

const hashOf = (nonce: string): string => createHash("sha256").update(nonce).digest("hex");

function sign(
  row: Pick<AttemptRow, "id" | "account_id" | "provider" | "target" | "nonce_hash">,
): string {
  return createHmac("sha256", derivedKey("scalex-one-button-state-v1"))
    .update(JSON.stringify([row.id, row.account_id, row.provider, row.target, row.nonce_hash]))
    .digest("base64url");
}

/** Forget every press whose time is over, with any key still waiting in it. The daily sync does this too. */
export async function clearEndedAttempts(now = new Date()): Promise<void> {
  await db.delete(connectAttempts).where(lt(connectAttempts.expires_at, now.toISOString()));
}

/** Begin: the state for the platform's address and the nonce for this browser's cookie. */
export async function beginAttempt(args: {
  accountId: string;
  platform: OneButtonPlatform;
  target?: string | null;
  now?: Date;
}): Promise<{ state: string; nonce: string }> {
  const now = args.now ?? new Date();
  const nonce = randomBytes(24).toString("base64url");
  // Only the last press counts, and what is over is cleared away.
  await db
    .delete(connectAttempts)
    .where(
      and(
        eq(connectAttempts.account_id, args.accountId),
        eq(connectAttempts.provider, args.platform),
      ),
    );
  await clearEndedAttempts(now);
  const [row] = await db
    .insert(connectAttempts)
    .values({
      account_id: args.accountId,
      provider: args.platform,
      nonce_hash: hashOf(nonce),
      target: args.target ?? null,
      created_at: now.toISOString(),
      expires_at: new Date(now.getTime() + ATTEMPT_TTL_MS).toISOString(),
    })
    .returning();
  if (!row) throw new OneButtonError("internal");
  return { state: `${row.id}.${sign(row)}`, nonce };
}

/** The row a state names, when the state is ours and for this platform; null otherwise. */
async function rowOf(
  state: string | null | undefined,
  platform: OneButtonPlatform,
): Promise<AttemptRow | null> {
  const [id, mac, ...rest] = (state ?? "").split(".");
  if (id === undefined || mac === undefined || rest.length > 0 || !UUID.test(id)) return null;
  const [row] = await db.select().from(connectAttempts).where(eq(connectAttempts.id, id));
  if (!row || row.provider !== platform || !secretMatches(mac, sign(row))) return null;
  return row;
}

export interface ClaimedAttempt {
  account_id: string;
  target: string | null;
  /** What WooCommerce's server left here, decrypted; null when nothing came. */
  handoff: string | null;
}

/** Take the attempt a state names, once. Throws `start_again` or `foreign`; either way it is spent. */
export async function claimAttempt(args: {
  state: string | null | undefined;
  platform: OneButtonPlatform;
  accountId: string;
  nonce: string | null | undefined;
  now?: Date;
}): Promise<ClaimedAttempt> {
  const now = args.now ?? new Date();
  const found = await rowOf(args.state, args.platform);
  if (found === null) throw new OneButtonError("start_again");
  const taken = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(connectAttempts)
      .where(and(eq(connectAttempts.id, found.id), isNull(connectAttempts.used_at)))
      .for("update");
    if (!row) return null;
    await tx
      .update(connectAttempts)
      .set({ used_at: now.toISOString(), encrypted_handoff: null })
      .where(eq(connectAttempts.id, row.id));
    return row;
  });
  if (taken === null) throw new OneButtonError("start_again");
  if (taken.account_id !== args.accountId) throw new OneButtonError("foreign");
  if (!args.nonce || !secretMatches(hashOf(args.nonce), taken.nonce_hash)) {
    throw new OneButtonError("start_again");
  }
  if (Date.parse(taken.expires_at) <= now.getTime()) throw new OneButtonError("start_again");
  return {
    account_id: taken.account_id,
    target: taken.target,
    handoff: taken.encrypted_handoff === null ? null : decryptSecret(taken.encrypted_handoff),
  };
}

/**
 * WooCommerce only: the shop's server hands its key over, with no browser and
 * no cookie. It is kept only for a live press of ours, and only the first one.
 */
export async function leaveHandoff(args: {
  state: string | null | undefined;
  platform: OneButtonPlatform;
  handoff: string;
  now?: Date;
}): Promise<{ account_id: string } | null> {
  const now = args.now ?? new Date();
  const row = await rowOf(args.state, args.platform);
  if (row === null) return null;
  const [kept] = await db
    .update(connectAttempts)
    .set({ encrypted_handoff: encryptSecret(args.handoff) })
    .where(
      and(
        eq(connectAttempts.id, row.id),
        isNull(connectAttempts.used_at),
        isNull(connectAttempts.encrypted_handoff),
        gt(connectAttempts.expires_at, now.toISOString()),
      ),
    )
    .returning({ account_id: connectAttempts.account_id });
  return kept ?? null;
}

/** Whoever came back is signed out of ScaleX, or may not connect: the press is over, and a waiting key goes with it. */
export async function spendAttempt(
  state: string | null | undefined,
  platform: OneButtonPlatform,
): Promise<void> {
  const row = await rowOf(state, platform);
  if (row !== null) await db.delete(connectAttempts).where(eq(connectAttempts.id, row.id));
}
