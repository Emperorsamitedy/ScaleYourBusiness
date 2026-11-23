// Presence: the live page, and the two things the owner can do to it from
// the Website page (TASKS-PRESENCE.md P-4a). Both go through the execution
// engine, the one way anything goes public (rule 12; architecture-v2):
//
//   publishNow  runs the APPROVED presence:website proposal at once, instead
//               of waiting for the next run of the due runner. The engine's
//               guards decide: the stop, the approval, the Trust Ladder, the
//               ComplianceGate, the Proof Ledger, the idempotency claim
//   takeDown    the engine's undo of that execution (rule 16): the row is
//               kept, the page stops being served, a page it replaced comes back
//
// This is the only file in lib/presence that touches the engine
// (lib/presence/fence.test.ts holds that).

import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import { executions, presenceSites, proposals } from "../../db/schema";
import { executeProposal, undoExecution } from "../execution/engine";
import { executionProvider } from "../execution/providers/index";
import { presenceRef } from "./detect";
import { PRESENCE_SITE_PROVIDER, PUBLISH_SITE_OP } from "./publish";

export interface LiveSite {
  slug: string;
  published_at: string;
  /** The execution that put it up: its undo takes it down. */
  execution_id: string | null;
}

/** The business's live page, or null. */
export async function liveSite(profileId: string): Promise<LiveSite | null> {
  const [row] = await db
    .select({
      slug: presenceSites.slug,
      published_at: presenceSites.published_at,
      proposal_id: presenceSites.proposal_id,
    })
    .from(presenceSites)
    .where(and(eq(presenceSites.profile_id, profileId), isNull(presenceSites.taken_down_at)));
  if (!row) return null;
  const [execution] = await db
    .select({ id: executions.id })
    .from(executions)
    .where(
      and(
        eq(executions.proposal_id, row.proposal_id),
        eq(executions.provider, PRESENCE_SITE_PROVIDER),
        eq(executions.status, "succeeded"),
      ),
    );
  return { slug: row.slug, published_at: row.published_at, execution_id: execution?.id ?? null };
}

/** The live page served at /s/<slug>, by its slug only; null when none is live. */
export async function servedPage(slug: string): Promise<string | null> {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const [row] = await db
    .select({ html: presenceSites.html })
    .from(presenceSites)
    .where(and(eq(presenceSites.slug, slug), isNull(presenceSites.taken_down_at)));
  return row?.html ?? null;
}

export class PresenceLiveError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.name = "PresenceLiveError";
    this.status = status;
  }
}

/** Put the approved page up now, through the engine. */
export async function publishNow(
  profileId: string,
): Promise<{ slug: string | null; status: string }> {
  const [proposal] = await db
    .select({ id: proposals.id, status: proposals.status })
    .from(proposals)
    .where(
      and(
        eq(proposals.profile_id, profileId),
        eq(proposals.originating_finding, presenceRef("website")),
      ),
    )
    .orderBy(desc(proposals.created_at))
    .limit(1);
  if (!proposal) throw new PresenceLiveError("there is no website proposal yet", 404);
  if (proposal.status !== "approved" && proposal.status !== "executed") {
    throw new PresenceLiveError(
      "approve the website proposal first: nothing goes up without your yes",
    );
  }
  const execution = await executeProposal({
    proposalId: proposal.id,
    provider: executionProvider(PRESENCE_SITE_PROVIDER),
    op: PUBLISH_SITE_OP,
    params: { proposal_id: proposal.id },
  });
  const live = await liveSite(profileId);
  return { slug: live?.slug ?? null, status: execution.status };
}

/** Take the live page down: the engine's undo of the execution that put it up. */
export async function takeDown(profileId: string, userId: string): Promise<void> {
  const live = await liveSite(profileId);
  if (!live?.execution_id) throw new PresenceLiveError("no page of yours is live", 404);
  await undoExecution({ executionId: live.execution_id, userId, expectedProfileId: profileId });
}
