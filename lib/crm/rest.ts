// Nobody is written to twice within CONTACT_REST_DAYS (TASKS-TEDI 125).
//
// One rule for every marketing email ScaleX sends: the day's list leaves
// these people out, and the campaign sender checks it again for each
// recipient at the moment of sending, so a win-back, a thank-you, a cart
// reminder and the day's list can never add up on one person.
//
// Counted by the address's keyed hash as well as by the contact, so the same
// address under a second contact rests too. An email whose outcome is
// unknown counts as sent: it may have arrived.

import { and, eq, gte, inArray, ne, or } from "drizzle-orm";
import type { DbOrTx } from "../../db";
import { db } from "../../db";
import { campaignSends } from "../../db/schema";
import { emailHashCandidates } from "./contacts";

/** A choice, on the careful side of "at most two in 30 days" (specs/evidence-marketing-v1.md, change 7). */
export const CONTACT_REST_DAYS = 30;

/** How a day-list campaign names its segment: "today:late". Unknown to lib/crm/segments, so no comparison group. */
export const TODAY_PREFIX = "today:";
/** A yes to a day's list is good for this long: the people on it move on (they buy, or write). */
export const TODAY_GOOD_DAYS = 7;

/** An approved day list that never went out and no longer may. Its people come up again on the new list. */
export function listLapsed(
  p: { action: unknown; status: string; decided_at: string | null },
  now: Date,
): boolean {
  const segment = (p.action as { detail?: { segment?: unknown } } | null)?.detail?.segment;
  return (
    p.status === "approved" &&
    typeof segment === "string" &&
    segment.startsWith(TODAY_PREFIX) &&
    p.decided_at !== null &&
    now.getTime() - Date.parse(p.decided_at) > TODAY_GOOD_DAYS * 86_400_000
  );
}

const REACHED = ["sending", "sent", "unknown"] as const;

export const restSince = (now: Date): string =>
  new Date(now.getTime() - CONTACT_REST_DAYS * 86_400_000).toISOString();

/** Whether this person had a marketing email within the rest, from any other campaign. */
export async function writtenRecently(args: {
  accountId: string;
  contactId: string | null;
  email?: string | null;
  /** The address's hash, where the address itself is no longer at hand. */
  emailHash?: string;
  now: Date;
  exceptProposal?: string;
  executor?: DbOrTx;
}): Promise<boolean> {
  const who = or(
    ...(args.contactId ? [eq(campaignSends.contact_id, args.contactId)] : []),
    ...(args.email ? [inArray(campaignSends.email_hash, emailHashCandidates(args.email))] : []),
    ...(args.emailHash ? [eq(campaignSends.email_hash, args.emailHash)] : []),
  );
  if (who === undefined) return false;
  const [row] = await (args.executor ?? db)
    .select({ id: campaignSends.id })
    .from(campaignSends)
    .where(
      and(
        eq(campaignSends.account_id, args.accountId),
        inArray(campaignSends.status, [...REACHED]),
        gte(campaignSends.claimed_at, restSince(args.now)),
        who,
        ...(args.exceptProposal ? [ne(campaignSends.proposal_id, args.exceptProposal)] : []),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** Everyone resting now: contact ids, and address hashes for the same address under another contact. */
export async function restingNow(
  accountId: string,
  now: Date,
): Promise<{ ids: Set<string>; hashes: Set<string> }> {
  const rows = await db
    .select({ contact_id: campaignSends.contact_id, email_hash: campaignSends.email_hash })
    .from(campaignSends)
    .where(
      and(
        eq(campaignSends.account_id, accountId),
        inArray(campaignSends.status, [...REACHED]),
        gte(campaignSends.claimed_at, restSince(now)),
      ),
    );
  return {
    ids: new Set(rows.map((r) => r.contact_id).filter((x): x is string => x !== null)),
    hashes: new Set(rows.map((r) => r.email_hash).filter((x): x is string => x !== null)),
  };
}
