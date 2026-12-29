// The test-store exemption (the owner, 2026-11-30: "Yes, build it";
// TASKS-PHASE7.md, "The test-store exemption").
//
// The team's own dropshipping test stores are new and unregistered, which is
// exactly what two of the ladder's rules hold back: the v1 spec §4.2 keeps a
// new business in shadow for 30 days, and the multi-market spec §C keeps a
// sole trader at station 2 for good. A three-to-four-week test of what ScaleX
// does would end before either let one real action through.
//
// A business an operator marks here, on /ops with their name and a reason,
// is exempt from those two rules, its report needs no payment (D106,
// app/api/report/route.ts), and it skips the watch (TS-4, D107, the owner
// 2026-12-12; lib/mode/service.ts modeInForce). Nothing else is loosened:
//   - rule 12 holds: every action still needs its recorded yes;
//   - the tier's ceiling, the emergency stop, the ComplianceGate,
//     SESSION_D_REAL_WRITES and each write consent hold;
//   - a station is still raised only on the ledger's evidence, so a marked
//     store sits at station 3 (asks first), never 4, until it has earned it.
//
// The mark is three columns on the business (who, when, why), set and
// cleared only through this module, and every change is logged. It is not a
// fact about the business (no Field<T>): it is how ScaleX treats its own test.

import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "../../db";
import type { DbOrTx } from "../../db";
import { accounts, businessProfiles, users } from "../../db/schema";

export class TestStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TestStoreError";
  }
}

/** Whether this business is one of the team's marked test stores. */
export async function isTestStore(profileId: string, executor: DbOrTx = db): Promise<boolean> {
  const [row] = await executor
    .select({ since: businessProfiles.test_store_since })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  return row?.since != null;
}

/** Whether this account holds one of the team's marked test stores. */
export async function accountHasTestStore(
  accountId: string,
  executor: DbOrTx = db,
): Promise<boolean> {
  const [row] = await executor
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(
      and(eq(businessProfiles.account_id, accountId), isNotNull(businessProfiles.test_store_since)),
    )
    .limit(1);
  return row !== undefined;
}

export interface TestStoreRow {
  profile_id: string;
  account_id: string;
  since: string;
  by: string | null;
  reason: string | null;
  /** The account owner's sign-in email, so an operator can tell the stores apart. */
  owner_email: string | null;
}

/** Every marked test store, oldest first: what /ops shows. */
export async function listTestStores(): Promise<TestStoreRow[]> {
  const rows = await db
    .select({
      profile_id: businessProfiles.id,
      account_id: businessProfiles.account_id,
      since: businessProfiles.test_store_since,
      by: businessProfiles.test_store_by,
      reason: businessProfiles.test_store_reason,
      owner_email: users.email,
    })
    .from(businessProfiles)
    .innerJoin(accounts, eq(accounts.id, businessProfiles.account_id))
    .leftJoin(users, eq(users.id, accounts.owner_user_id))
    .where(isNotNull(businessProfiles.test_store_since))
    .orderBy(businessProfiles.test_store_since);
  return rows.map((r) => ({ ...r, since: r.since as string }));
}

/** The operating businesses a sign-in email can reach as a member of their account. */
async function profilesOfEmail(email: string): Promise<string[]> {
  const rows = await db
    .select({ id: businessProfiles.id })
    .from(users)
    .innerJoin(businessProfiles, eq(businessProfiles.account_id, users.account_id))
    .where(
      and(eq(users.email, email), isNull(users.removed_at), eq(businessProfiles.kind, "operating")),
    );
  return [...new Set(rows.map((r) => r.id))];
}

/**
 * Mark every operating business under this sign-in email as a test store.
 * Needs a person's name and a reason. Returns the businesses it marked;
 * one already marked keeps its first record.
 */
export async function markTestStores(args: {
  email: string;
  actor: string;
  reason: string;
  now?: Date;
}): Promise<string[]> {
  const email = args.email.trim().toLowerCase();
  const actor = args.actor.trim();
  const reason = args.reason.trim();
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new TestStoreError("give the sign-in email");
  if (actor === "") throw new TestStoreError("give your name: the record says who did this");
  if (reason === "") throw new TestStoreError("say why: the record keeps the reason");
  const ids = await profilesOfEmail(email);
  if (ids.length === 0) {
    throw new TestStoreError(
      "no operating business signs in with that email: start its interview first",
    );
  }
  const marked: string[] = [];
  for (const id of ids) {
    if (await isTestStore(id)) continue;
    await db
      .update(businessProfiles)
      .set({
        test_store_since: (args.now ?? new Date()).toISOString(),
        test_store_by: actor,
        test_store_reason: reason,
      })
      .where(eq(businessProfiles.id, id));
    marked.push(id);
  }
  if (marked.length > 0) await logChange("test_store_marked", marked, actor, reason);
  return marked;
}

/** Clear the mark: the business is treated like any other from now on. */
export async function unmarkTestStore(args: { profileId: string; actor: string }): Promise<void> {
  const actor = args.actor.trim();
  if (actor === "") throw new TestStoreError("give your name: the record says who did this");
  if (!(await isTestStore(args.profileId))) {
    throw new TestStoreError("that business isn't marked as a test store");
  }
  await db
    .update(businessProfiles)
    .set({ test_store_since: null, test_store_by: null, test_store_reason: null })
    .where(eq(businessProfiles.id, args.profileId));
  await logChange("test_store_unmarked", [args.profileId], actor, null);
}

async function logChange(
  event: string,
  profileIds: string[],
  actor: string,
  reason: string | null,
): Promise<void> {
  const rows = await db
    .select({ id: businessProfiles.id, account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(inArray(businessProfiles.id, profileIds));
  for (const r of rows) {
    console.log(
      JSON.stringify({ event, account_id: r.account_id, profile_id: r.id, actor, reason }),
    );
  }
}
