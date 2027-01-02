// The accounts ScaleX posts to, one row per connection — TASKS-TEDI 189.
//
// What the business really gave, and how far each reading has come. One key
// serves every business at the posting service, so the account's id there
// belongs to one business at a time: a second one is refused, never moved.

import { and, desc, eq, ne } from "drizzle-orm";
import type { DbOrTx } from "../../db";
import { db } from "../../db";
import { businessProfiles, decisionLog, socialAccounts } from "../../db/schema";
import type { ExecutionConnectionRow } from "../execution/connections";
import { executionSecret } from "../execution/connections";
import { SERVICE_PLATFORM, isPostingServiceProvider } from "../execution/posting-service-route";
import type { PostingServiceCredential } from "../execution/providers/posting-service";
import {
  parsePostingServiceCredential,
  serviceTargetId,
} from "../execution/providers/posting-service";
import { POSTING_SERVICE_NEEDED } from "../posting-service/client";
import type { Areas } from "./areas";
import { areasAfterSignIn, storedAreas } from "./areas";

export type SocialAccountRow = typeof socialAccounts.$inferSelect;

/** Another business holds this account: nothing was changed. */
export class AccountHeldElsewhereError extends Error {
  constructor() {
    super("this account is connected by another business");
    this.name = "AccountHeldElsewhereError";
  }
}

const HOUR_MS = 3_600_000;

/**
 * Keep the row beside its connection, in the connection's own transaction.
 * The same account keeps its history and starting points; another one of the
 * same business starts again.
 */
export async function saveSocialAccount(
  tx: DbOrTx,
  args: {
    connectionId: string;
    accountId: string;
    profileId: string;
    cred: PostingServiceCredential;
    /** What a sign-in asked for, and what the platform named as refused. */
    asked: readonly string[];
    refused: readonly string[];
    now: Date;
  },
): Promise<SocialAccountRow> {
  const { cred } = args;
  const [had] = await tx
    .select()
    .from(socialAccounts)
    .where(eq(socialAccounts.service_account_id, cred.account_id))
    .for("update");
  if (had && had.account_id !== args.accountId) throw new AccountHeldElsewhereError();
  await tx
    .delete(socialAccounts)
    .where(
      and(
        eq(socialAccounts.account_id, args.accountId),
        eq(socialAccounts.platform, cred.platform),
        ne(socialAccounts.service_account_id, cred.account_id),
      ),
    );
  const before = had ? storedAreas(had.areas) : null;
  const areas: Areas = areasAfterSignIn({
    asked: args.asked,
    opened: cred.areas,
    refused: args.refused,
    before,
  });
  // The service copies older Instagram and Facebook messages in by itself and
  // tells nobody when it is done: looked at once more an hour later.
  const messagesOpened =
    cred.platform !== "tiktok" && areas.messaging === "granted" && before?.messaging !== "granted";
  const now = {
    connection_id: args.connectionId,
    profile_id: args.profileId,
    service_profile_id: cred.profile_id,
    handle: cred.username,
    areas,
    areas_read_at: null,
    ...(messagesOpened
      ? { second_sweep_at: new Date(args.now.getTime() + HOUR_MS).toISOString() }
      : {}),
  };
  const [row] = had
    ? await tx.update(socialAccounts).set(now).where(eq(socialAccounts.id, had.id)).returning()
    : await tx
        .insert(socialAccounts)
        .values({
          ...now,
          account_id: args.accountId,
          platform: cred.platform,
          service_account_id: cred.account_id,
          account_key: serviceTargetId(cred),
        })
        .returning();
  if (!row) throw new Error("the connected account could not be stored");
  return row;
}

/** The business a connection's consent was given for; else the account's first one. */
async function profileOf(connection: ExecutionConnectionRow): Promise<string | null> {
  const [consent] = await db
    .select({ id: businessProfiles.id })
    .from(decisionLog)
    .innerJoin(businessProfiles, eq(businessProfiles.id, decisionLog.profile_id))
    .where(
      and(
        eq(decisionLog.kind, "consent"),
        eq(decisionLog.ref_id, connection.id),
        eq(businessProfiles.account_id, connection.account_id),
      ),
    )
    .orderBy(desc(decisionLog.at))
    .limit(1);
  if (consent) return consent.id;
  const [first] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, connection.account_id))
    .orderBy(businessProfiles.created_at)
    .limit(1);
  return first?.id ?? null;
}

/**
 * The connection's row, made from its stored ids where it has none yet: one
 * connected before this existed. Null when it isn't a working connection
 * through the posting service, or its ids can't be read.
 */
export async function ensureSocialAccount(
  connection: ExecutionConnectionRow,
  now: Date = new Date(),
): Promise<SocialAccountRow | null> {
  if (!isPostingServiceProvider(connection.provider) || connection.status !== "connected") {
    return null;
  }
  const [row] = await db
    .select()
    .from(socialAccounts)
    .where(eq(socialAccounts.connection_id, connection.id));
  if (row) return row;
  let cred: PostingServiceCredential;
  try {
    cred = parsePostingServiceCredential(executionSecret(connection));
  } catch {
    return null;
  }
  if (cred.platform !== SERVICE_PLATFORM[connection.provider]) return null;
  const profileId = await profileOf(connection);
  if (profileId === null) return null;
  return db.transaction((tx) =>
    saveSocialAccount(tx, {
      connectionId: connection.id,
      accountId: connection.account_id,
      profileId,
      cred,
      asked: POSTING_SERVICE_NEEDED,
      refused: [],
      now,
    }),
  );
}

/** The row of one live connection, or null. */
export async function socialAccountOf(
  connectionId: string,
  executor: DbOrTx = db,
): Promise<SocialAccountRow | null> {
  const [row] = await executor
    .select()
    .from(socialAccounts)
    .where(eq(socialAccounts.connection_id, connectionId));
  return row ?? null;
}

/** Disconnected: from here on nothing that comes in is this business's. */
export async function dropSocialAccount(connectionId: string): Promise<void> {
  await db.delete(socialAccounts).where(eq(socialAccounts.connection_id, connectionId));
}
