// Execution connections — P3-20b (Session D, layer D0), rule 13.
//
// Write access is its own consent, never an upgrade. A write credential
// lives in the same `connections` table as the read-only ones, under
// purpose = "execute", and comes in through THIS door only. The read
// side's connect() refuses every write-capable scope (rule 9) and never
// sees these rows; this side accepts a credential only when what the
// provider says it was granted is EXACTLY the registry's write scopes
// plus the declared readback scopes — one scope more or fewer is refused
// by name, so the owner can see which permission to add or remove.
//
// The same order as the read side, and it must not be reordered: prove
// the credential (the injected verifier asks the platform), compare the
// scopes, encrypt, store. A credential that fails either check never
// touches the database. Nothing here returns a row with the secret on it.

import { and, eq, inArray, ne } from "drizzle-orm";
import type { DbTx } from "../../db";
import { db } from "../../db";
import { connections } from "../../db/schema";
import { decryptSecret, encryptSecret } from "../connectors/secrets";
import type { ExecutionProviderId } from "./scopes";
import { EXECUTION_SCOPE_REGISTRY, isExecutionProviderId } from "./scopes";
import type { CredentialVerifier } from "./verify";
import { ExecutionConnectionError, unique, verifyExecutionScopes } from "./verify";

// The pure half lives in ./verify so providers can refuse by name without
// a database; re-exported so callers keep one import.
export type { CredentialProof, CredentialVerifier } from "./verify";
export { ExecutionConnectionError, expectedExecutionScopes, verifyExecutionScopes } from "./verify";

export type ExecutionConnectionRow = typeof connections.$inferSelect;

/** What any API may say about an execute connection. No secret member exists on this type. */
export interface PublicExecutionConnection {
  id: string;
  account_id: string;
  provider: string;
  label: string;
  purpose: "execute";
  status: ExecutionConnectionRow["status"];
  granted_scopes: string[];
  failure_count: number;
  last_error: string | null;
  /** P3-22d: the Marketing API access tier Meta last reported (meta_ads), verbatim, and when. */
  access_tier: string | null;
  access_tier_seen_at: string | null;
  /** P4-15, email_campaign only: the name campaigns are sent as, and where replies go. */
  sender_name: string | null;
  reply_to: string | null;
  created_at: string;
  disconnected_at: string | null;
}

export function toPublicExecutionConnection(
  row: ExecutionConnectionRow,
): PublicExecutionConnection {
  const label = isExecutionProviderId(row.provider)
    ? EXECUTION_SCOPE_REGISTRY[row.provider].label
    : row.provider;
  return {
    id: row.id,
    account_id: row.account_id,
    provider: row.provider,
    label,
    purpose: "execute",
    status: row.status,
    granted_scopes: row.granted_scopes,
    failure_count: row.failure_count,
    last_error: row.last_error,
    access_tier: row.access_tier,
    access_tier_seen_at: row.access_tier_seen_at,
    sender_name: row.sender_name,
    reply_to: row.reply_to,
    created_at: row.created_at,
    disconnected_at: row.disconnected_at,
  };
}

/** The live execute connection for (account, provider), if any. Internal: carries the secret. */
export async function activeExecutionConnection(
  accountId: string,
  provider: ExecutionProviderId,
): Promise<ExecutionConnectionRow | null> {
  const [row] = await db
    .select()
    .from(connections)
    .where(
      and(
        eq(connections.account_id, accountId),
        eq(connections.provider, provider),
        eq(connections.purpose, "execute"),
        ne(connections.status, "disconnected"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Statuses a new sign-in may replace: the platform refused the old one, or its reads stopped. */
const STOPPED = ["paused", "failed"] as const;

/** Whether nothing working stands in the way of a new sign-in: no connection, or one that stopped. */
export function canSignInAgain(row: Pick<ExecutionConnectionRow, "status"> | null): boolean {
  return row === null || (STOPPED as readonly string[]).includes(row.status);
}

/** The credential at rest, decrypted for a provider call. Never logged, never returned. */
export function executionSecret(row: ExecutionConnectionRow): string {
  if (row.purpose !== "execute") {
    throw new ExecutionConnectionError("not an execute connection", 422);
  }
  if (row.encrypted_secret === null) {
    throw new ExecutionConnectionError("no credential at rest: reconnect the provider", 409);
  }
  return decryptSecret(row.encrypted_secret);
}

export interface ConnectForExecutionArgs {
  accountId: string;
  provider: string;
  secret: string;
  verify: CredentialVerifier;
  /**
   * What has to stand or fall with the connection (TASKS-TEDI 189: the consent
   * and the account's own row): run in the same transaction. Throwing undoes
   * all of it, and a stopped connection this one replaces stays as it was.
   */
  stored?: (tx: DbTx, row: ExecutionConnectionRow) => Promise<void>;
}

/**
 * Connect a write credential. Proven with the platform, scope-matched
 * exactly, encrypted and stored — in that order — and never returned.
 */
export async function connectForExecution(
  args: ConnectForExecutionArgs,
): Promise<PublicExecutionConnection> {
  if (!isExecutionProviderId(args.provider)) {
    throw new ExecutionConnectionError(`unknown execution provider "${args.provider}"`, 400);
  }
  const provider = args.provider;
  if (args.secret.trim() === "") {
    throw new ExecutionConnectionError("a credential is required", 400);
  }
  // P3-24b: a connection that STOPPED (paused or failed) is the one exception:
  // reconnecting is how the owner puts it right. A working one must be disconnected first.
  const existing = await activeExecutionConnection(args.accountId, provider);
  if (existing && !canSignInAgain(existing)) {
    throw new ExecutionConnectionError(
      `${EXECUTION_SCOPE_REGISTRY[provider].label} is already connected for execution: disconnect it first`,
      409,
    );
  }

  const proof = await args.verify(args.secret);
  verifyExecutionScopes(provider, proof.granted_scopes);

  // A reconnect retires the stopped row (secret wiped, row kept for every
  // execution and readback row that cites it) and stores the new credential
  // as a fresh row, in one transaction: there is never a moment with two
  // live rows, or none. The work the pause held resumes from the journal
  // (lib/execution/pause.ts) once the consent is on record.
  const row = await db.transaction(async (tx) => {
    if (existing) {
      const retired = await tx
        .update(connections)
        .set({
          status: "disconnected",
          encrypted_secret: null,
          disconnected_at: new Date().toISOString(),
        })
        .where(and(eq(connections.id, existing.id), inArray(connections.status, [...STOPPED])))
        .returning({ id: connections.id });
      if (retired.length !== 1) {
        throw new ExecutionConnectionError(
          `${EXECUTION_SCOPE_REGISTRY[provider].label} changed while reconnecting: try again`,
          409,
        );
      }
    }
    const [inserted] = await tx
      .insert(connections)
      .values({
        account_id: args.accountId,
        provider,
        purpose: "execute",
        status: "connected",
        encrypted_secret: encryptSecret(args.secret),
        granted_scopes: unique(proof.granted_scopes),
      })
      .returning();
    if (inserted) await args.stored?.(tx, inserted);
    return inserted;
  });
  if (!row) throw new ExecutionConnectionError("connection could not be stored", 500);
  console.log(
    JSON.stringify({
      event: "execution_connected",
      account_id: args.accountId,
      provider,
      connection_id: row.id,
      ...(existing ? { replaced: existing.id, replaced_status: existing.status } : {}),
    }),
  );
  return toPublicExecutionConnection(row);
}

/**
 * More access on a connection that works — TASKS-TEDI 189. Connecting again is
 * refused on a live one, and disconnecting first would leave the business
 * without its posting if anything went wrong. So the live row itself is
 * changed: same id, same account, a new secret and what the new consent
 * covers, with `stored` in the one transaction. If any of it fails, all of it
 * is undone and the old access works on.
 */
export async function widenForExecution(args: {
  accountId: string;
  provider: ExecutionProviderId;
  connectionId: string;
  secret: string;
  granted_scopes: readonly string[];
  /** Whether the stored credential is for the same account as the new one. */
  sameAccount: (storedSecret: string) => boolean;
  stored: (tx: DbTx, row: ExecutionConnectionRow) => Promise<void>;
}): Promise<PublicExecutionConnection> {
  verifyExecutionScopes(args.provider, args.granted_scopes);
  const row = await db.transaction(async (tx) => {
    const [live] = await tx
      .select()
      .from(connections)
      .where(
        and(
          eq(connections.id, args.connectionId),
          eq(connections.account_id, args.accountId),
          eq(connections.provider, args.provider),
          eq(connections.purpose, "execute"),
          eq(connections.status, "connected"),
        ),
      )
      .for("update");
    if (!live) throw new ExecutionConnectionError("connection not found", 404);
    if (!args.sameAccount(executionSecret(live))) {
      throw new ExecutionConnectionError("more access is for the same account only", 409);
    }
    const [widened] = await tx
      .update(connections)
      .set({
        encrypted_secret: encryptSecret(args.secret),
        granted_scopes: unique(args.granted_scopes),
      })
      .where(eq(connections.id, live.id))
      .returning();
    if (!widened) throw new ExecutionConnectionError("connection could not be stored", 500);
    await args.stored(tx, widened);
    return widened;
  });
  console.log(
    JSON.stringify({
      event: "execution_widened",
      account_id: args.accountId,
      provider: args.provider,
      connection_id: row.id,
    }),
  );
  return toPublicExecutionConnection(row);
}

/**
 * Revoke locally: the secret is wiped and the row stays, so every
 * execution and readback row that cites it keeps its provenance. Only a
 * connection this account owns; a foreign one is "not found".
 */
export async function disconnectExecution(
  accountId: string,
  connectionId: string,
): Promise<PublicExecutionConnection> {
  const [row] = await db
    .update(connections)
    .set({
      status: "disconnected",
      encrypted_secret: null,
      disconnected_at: new Date().toISOString(),
    })
    .where(
      and(
        eq(connections.id, connectionId),
        eq(connections.account_id, accountId),
        eq(connections.purpose, "execute"),
        ne(connections.status, "disconnected"),
      ),
    )
    .returning();
  if (!row) throw new ExecutionConnectionError("connection not found", 404);
  return toPublicExecutionConnection(row);
}

export async function listExecutionConnections(
  accountId: string,
): Promise<PublicExecutionConnection[]> {
  const rows = await db
    .select()
    .from(connections)
    .where(and(eq(connections.account_id, accountId), eq(connections.purpose, "execute")))
    .orderBy(connections.created_at);
  return rows.map(toPublicExecutionConnection);
}
