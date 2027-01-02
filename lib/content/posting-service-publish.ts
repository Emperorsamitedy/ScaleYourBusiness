// The posting service's database side — TASKS-TEDI 144.
//
// lib/execution/providers/posting-service.ts sends; this file remembers. The
// rows and the rules are Meta's own route's (dbPublishBackend): claimed before
// anything is sent, `published` with the platform's link, `publishing` while
// nobody knows. What differs is here:
//
//   credential  ids only: whose profile at the service, which account in it
//   recalled    the service said no, or gave the post back: publishing →
//               queued, its ids there forgotten, so the next run is a new post
//   the render  kept a day after publishing (a Page's video can still be read
//               from its address then), and released by the daily job
//   the stop    pressing it takes back what still waits at the service
//   asked again a post approved for a sign-in posts no longer take is a draft
//               again, and its owner is asked again: an approval names the way
//               it goes out and whether it can come down, so neither is changed
//               behind it (rule 12)

import { and, eq, exists, inArray, isNotNull, lt, not, or, sql } from "drizzle-orm";
import type { DbOrTx, DbTx } from "../../db";
import { db } from "../../db";
import {
  businessProfiles,
  contentItems,
  decisionLog,
  executions,
  proposals,
  watchActivity,
} from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { activeExecutionConnection, executionSecret } from "../execution/connections";
import { pauseExecutionConnection } from "../execution/pause";
import type {
  PostingServicePublishProvider,
  ServiceBackend,
  ServicePublishAttempt,
  ServicePublishItem,
} from "../execution/providers/posting-service";
import type { PostingServiceProviderId } from "../execution/posting-service-route";
import { POSTING_SERVICE_ROUTE, SERVICE_PROVIDER } from "../execution/posting-service-route";
import type { ServicePlatform } from "../posting-service/client";
import { tellTeam } from "../posting-service/team";
import {
  SERVICE_TARGET_KEY,
  parsePostingServiceCredential,
  serviceMisfit,
} from "../execution/providers/posting-service";
import { parseTikTokSettings } from "../execution/providers/tiktok";
import type { MediaStore } from "./media";
import { vercelBlobStore } from "./media";
import { mediaOf } from "./media-item";
import type { ReconcileSummary } from "./publishing";
import { dbPublishBackend, reconcilePublishing, releaseMedia, toPublishItem } from "./publishing";

const NAME = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" } as const;

/** How long a published render stays readable at its address for the service. */
export const SERVICE_MEDIA_KEEP_MS = 24 * 3_600_000;

function toServiceItem(row: typeof contentItems.$inferSelect): ServicePublishItem {
  return {
    ...toPublishItem(row),
    publish_attempt: (row.publish_attempt as ServicePublishAttempt | null) ?? null,
    // Only footage known to be the business's own goes out without the AI label.
    media_is_ai: mediaOf(row.provenance)?.is_ai_generated !== false,
    tiktok_settings: parseTikTokSettings(row.tiktok_settings),
  };
}

/** `store` is the media store (Blob by default). */
export function dbPostingServiceBackend(opts: { store?: MediaStore } = {}): ServiceBackend {
  const base = dbPublishBackend({
    ...(opts.store ? { store: opts.store } : {}),
    keepMediaOnPublish: true,
  });
  return {
    async item(itemId, profileId) {
      const [row] = await db
        .select()
        .from(contentItems)
        .where(and(eq(contentItems.id, itemId), eq(contentItems.profile_id, profileId)));
      return row ? toServiceItem(row) : null;
    },

    async credential(accountId, platform) {
      const row = await activeExecutionConnection(accountId, SERVICE_PROVIDER[platform]);
      if (!row) {
        return {
          refused: `${NAME[platform]} isn't connected. Sign in on Connected platforms; nothing was sent.`,
        };
      }
      if (row.status !== "connected") {
        return {
          refused: `${NAME[platform]} waits for a new sign-in. Sign in again on Connected platforms; nothing was sent.`,
        };
      }
      return parsePostingServiceCredential(executionSecret(row));
    },

    claim: (itemId, executionId, platform, attempt) =>
      base.claim(itemId, executionId, platform, attempt),
    note: (itemId, attempt) => base.note(itemId, attempt),
    published: (item, post, accountId) => base.published(item, post, accountId),
    failed: (itemId, sentence) => base.failed(itemId, sentence),
    uncertain: (itemId, sentence) => base.uncertain(itemId, sentence),
    deferred: (itemId, sentence) => base.deferred(itemId, sentence),
    unclaim: (itemId, sentence) => base.unclaim(itemId, sentence),
    lapsed: (itemId, sentence, accountId) => base.lapsed(itemId, sentence, accountId),
    withdrawn: (item, platform, accountId) => base.withdrawn(item, platform, accountId),

    async recalled(itemId, sentence) {
      await db
        .update(contentItems)
        .set({
          status: "queued",
          last_error: sentence,
          // A new run is a new post: it must not find this one's ids.
          publish_attempt: sql`${contentItems.publish_attempt} - 'sent_at' - 'service_key' - 'service_post_id' - 'request'`,
        })
        .where(and(eq(contentItems.id, itemId), eq(contentItems.status, "publishing")));
    },

    async paused(accountId, platform, sentence) {
      await pauseExecutionConnection({
        accountId,
        provider: SERVICE_PROVIDER[platform],
        failure: { owner_sentence: sentence, code: null },
        source: "publish",
      });
      try {
        await askAgainPastOwnSignIn(accountId, platform);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "posting_service_put_back_failed",
            account_id: accountId,
            ...logSafeError(error),
          }),
        );
      }
    },

    team: (accountId, error) => tellTeam(accountId, error),
  };
}

/* ── approved for a sign-in that posts no longer take ──────────────── */

const detail = (key: "route" | "platform") =>
  sql`${proposals.action}->'detail'->>${sql.raw(`'${key}'`)}`;

/** Approved for this route and platform, and not sent: in the queue, or held for a new sign-in. */
const waitingHere = (platform: ServicePlatform) =>
  and(
    or(
      eq(contentItems.status, "queued"),
      and(eq(contentItems.status, "failed"), isNotNull(contentItems.paused_connection_id)),
    ),
    eq(proposals.status, "approved"),
    eq(detail("route"), POSTING_SERVICE_ROUTE),
    eq(detail("platform"), platform),
  );

/** Offered for this route and not decided yet: approving it would lead nowhere either. */
const offeredHere = (platform: ServicePlatform) =>
  and(
    eq(contentItems.status, "drafted"),
    eq(proposals.status, "pending"),
    eq(detail("route"), POSTING_SERVICE_ROUTE),
    eq(detail("platform"), platform),
  );

/**
 * Posts for `platform` that were to go out through the posting service become
 * drafts again and their approvals end, so each can be proposed on the way it
 * would go out now. `keep` leaves the ones made for that account: a new
 * sign-in to another Page only touches what was for the old one.
 *
 * Never one that is `publishing` (it may be live), nor one a run holds at this
 * moment. Returns how many the owner had approved; the ones not yet decided
 * are replaced without a word.
 */
export async function putBackForApproval(args: {
  accountId: string;
  platform: ServicePlatform;
  keep?: string;
}): Promise<number> {
  const { accountId, platform } = args;
  const targetKey = SERVICE_TARGET_KEY[platform];
  const running = db
    .select({ id: executions.id })
    .from(executions)
    .where(and(eq(executions.proposal_id, proposals.id), eq(executions.status, "running")));
  const rows = await db
    .select({
      item_id: contentItems.id,
      profile_id: contentItems.profile_id,
      proposal_id: proposals.id,
      target: sql<
        string | null
      >`${proposals.action}->'detail'->'target'->>${sql.raw(`'${targetKey}'`)}`,
    })
    .from(contentItems)
    .innerJoin(proposals, eq(proposals.id, contentItems.publish_proposal_id))
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(
      and(
        eq(businessProfiles.account_id, accountId),
        or(waitingHere(platform), offeredHere(platform)),
        not(exists(running)),
      ),
    );
  const approvedOf = new Map<string, number>();
  for (const row of rows) {
    if (args.keep !== undefined && row.target === args.keep) continue;
    const was = await db.transaction(async (tx) => {
      // The proposal first, as an approval locks them, so the two can't block each other.
      const [before] = await tx
        .select({ status: proposals.status })
        .from(proposals)
        .where(eq(proposals.id, row.proposal_id))
        .for("update");
      if (before?.status !== "pending" && before?.status !== "approved") return null;
      const [item] = await tx
        .update(contentItems)
        .set({
          status: "drafted",
          publish_proposal_id: null,
          publish_execution_id: null,
          publish_attempt: null,
          publish_approved_sha256: null,
          paused_connection_id: null,
          last_error: null,
        })
        .where(
          and(
            eq(contentItems.id, row.item_id),
            eq(contentItems.publish_proposal_id, row.proposal_id),
            inArray(contentItems.status, ["queued", "failed", "drafted"]),
          ),
        )
        .returning({ id: contentItems.id });
      if (!item) return null;
      await tx
        .update(proposals)
        .set({ status: "expired" })
        .where(eq(proposals.id, row.proposal_id));
      return before.status;
    });
    if (was === "approved") {
      approvedOf.set(row.profile_id, (approvedOf.get(row.profile_id) ?? 0) + 1);
    }
  }
  const total = [...approvedOf.values()].reduce((sum, n) => sum + n, 0);
  await sayAskedAgain(db, platform, approvedOf);
  console.log(
    JSON.stringify({
      event: "posting_service_put_back",
      account_id: accountId,
      platform,
      items: rows.length,
      approved: total,
    }),
  );
  return total;
}

/** One watch-log line for each business: how many of its approved posts are asked again. */
async function sayAskedAgain(
  executor: DbOrTx,
  platform: ServicePlatform,
  counts: ReadonlyMap<string, number>,
): Promise<void> {
  if (counts.size === 0) return;
  await executor.insert(watchActivity).values(
    [...counts].map(([profile_id, count]) => ({
      profile_id,
      kind: "publish_asked_again",
      detail: askedAgainLine(platform, count),
      meta: { platform, count },
    })),
  );
}

/* ── from the business's own sign-in to this one (TASKS-TEDI 191) ───── */

const jsonb = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;

/** A post sent this recently is still being read back through the sign-in it went out with. */
const STILL_SENDING_MS = 24 * 3_600_000;

/** Made for the business's own sign-in, and not over: what the switch looks at. */
const forOwnSignIn = (accountId: string, platform: ServicePlatform) =>
  and(
    eq(businessProfiles.account_id, accountId),
    inArray(proposals.status, ["pending", "approved"]),
    eq(detail("platform"), platform),
    sql`coalesce(${detail("route")}, '') <> ${POSTING_SERVICE_ROUTE}`,
    inArray(contentItems.status, ["drafted", "queued", "publishing", "failed"]),
  );

/** A post is going out through the business's own sign-in, or has just been sent and isn't confirmed. */
export async function ownPostGoingOut(
  accountId: string,
  platform: ServicePlatform,
  now: Date = new Date(),
  executor: DbOrTx = db,
): Promise<boolean> {
  const since = new Date(now.getTime() - STILL_SENDING_MS).toISOString();
  const [row] = await executor
    .select({ id: contentItems.id })
    .from(contentItems)
    .innerJoin(proposals, eq(proposals.id, contentItems.publish_proposal_id))
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .leftJoin(executions, eq(executions.proposal_id, proposals.id))
    .where(
      and(
        forOwnSignIn(accountId, platform),
        or(
          eq(executions.status, "running"),
          and(
            eq(contentItems.status, "publishing"),
            sql`${contentItems.publish_attempt}->>'started_at' > ${since}`,
          ),
        ),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * The business's posts for `platform` go over from its own sign-in to this
 * one, in the transaction that ends that sign-in. An approved one that waits
 * stays approved: the same words and the same file, at the same time, and what
 * the owner agreed to on that form says which way it goes now. Its approval is
 * rewritten to match, so what is on record is what happens. One that can't go
 * out this way as approved is asked again, and one not decided yet is offered
 * anew.
 *
 * The proposals are locked first: a run claims its post by a row that points
 * at the proposal, so none can begin until this is over, and one that began
 * before is seen here. Then nothing changes ("posting_now"). One sent long ago
 * and never confirmed is left as it is, and never sent again.
 */
export async function moveToService(
  tx: DbTx,
  args: { accountId: string; platform: ServicePlatform; target: string; now: Date },
): Promise<"posting_now" | { moved: string[]; asked: Map<string, number> }> {
  const { accountId, platform } = args;
  const open = await tx
    .select({ proposal_id: proposals.id })
    .from(contentItems)
    .innerJoin(proposals, eq(proposals.id, contentItems.publish_proposal_id))
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(forOwnSignIn(accountId, platform));
  const moved: string[] = [];
  const asked = new Map<string, number>();
  const ids = open.map((o) => o.proposal_id).sort();
  if (ids.length === 0) return { moved, asked };
  const locked = await tx
    .select()
    .from(proposals)
    .where(inArray(proposals.id, ids))
    .orderBy(proposals.id)
    .for("update");
  // Looked at before their runs are locked too: one that is just being written
  // down holds its row and needs the proposal.
  if (await ownPostGoingOut(accountId, platform, args.now, tx)) return "posting_now";
  // A held run is taken up again by changing its own row: that waits from here on.
  await tx
    .select({ id: executions.id })
    .from(executions)
    .where(inArray(executions.proposal_id, ids))
    .for("update");
  if (await ownPostGoingOut(accountId, platform, args.now, tx)) return "posting_now";

  const { serviceTerms } = await import("./publish");
  const { hashProposalPayload } = await import("../proposals/service");
  const terms = serviceTerms(platform);
  for (const proposal of locked) {
    const [row] = await tx
      .select()
      .from(contentItems)
      .where(eq(contentItems.publish_proposal_id, proposal.id))
      .for("update");
    if (!row) continue;
    const waits =
      proposal.status === "approved" &&
      (row.status === "queued" || (row.status === "failed" && row.paused_connection_id !== null));
    const undecided = proposal.status === "pending" && row.status === "drafted";
    if (!waits && !undecided) continue;
    const item = toServiceItem(row);
    if (waits && serviceMisfit(platform, item) === null) {
      const action = proposal.action as { detail?: Record<string, unknown> };
      const scenario = proposal.scenario as { downside_case?: Record<string, unknown> };
      const rewritten = {
        ...action,
        detail: {
          ...action.detail,
          route: POSTING_SERVICE_ROUTE,
          target: { [SERVICE_TARGET_KEY[platform]]: args.target },
          is_aigc: item.media_path !== null && item.media_is_ai,
          ...(terms.irreversible ? { irreversible: true } : {}),
          ...(platform === "tiktok" ? { audience: "everyone" } : {}),
        },
      };
      await tx
        .update(proposals)
        .set({
          action: jsonb(rewritten),
          ...(scenario.downside_case === undefined
            ? {}
            : {
                scenario: jsonb({
                  ...scenario,
                  downside_case: { ...scenario.downside_case, statement: terms.downside },
                }),
              }),
          reversibility: jsonb(terms.reversibility),
        })
        .where(eq(proposals.id, proposal.id));
      await tx
        .update(contentItems)
        .set({
          status: "queued",
          publish_execution_id: null,
          publish_attempt: null,
          paused_connection_id: null,
          last_error: null,
        })
        .where(eq(contentItems.id, row.id));
      // The log keeps a hash of what a proposal says, so a change made here is on it too.
      await tx.insert(decisionLog).values({
        profile_id: proposal.profile_id,
        actor: "system",
        kind: "proposal",
        ref_id: proposal.id,
        payload_hash: hashProposalPayload("proposal", {
          proposal_id: proposal.id,
          profile_id: proposal.profile_id,
          status: proposal.status,
          detail: { action: rewritten, blocked_by_limit: proposal.blocked_by_limit },
        }),
      });
      moved.push(proposal.id);
      continue;
    }
    await tx
      .update(contentItems)
      .set({
        status: "drafted",
        publish_proposal_id: null,
        publish_execution_id: null,
        publish_attempt: null,
        publish_approved_sha256: null,
        paused_connection_id: null,
        last_error: null,
      })
      .where(eq(contentItems.id, row.id));
    await tx.update(proposals).set({ status: "expired" }).where(eq(proposals.id, proposal.id));
    if (waits) asked.set(row.profile_id, (asked.get(row.profile_id) ?? 0) + 1);
  }
  await sayAskedAgain(tx, platform, asked);
  return { moved, asked };
}

/** Pure: the watch-log line. Read back in seven languages (watchWords.log), so no plural form in it. */
export function askedAgainLine(platform: ServicePlatform, count: number): string {
  return count === 1
    ? `1 post for ${NAME[platform]} needs approving again: the sign-in it was approved for isn't used any more.`
    : `${count} posts for ${NAME[platform]} need approving again: the sign-in they were approved for isn't used any more.`;
}

/** The same, and proposed again at once on the way posts go out now. */
export async function askAgain(accountId: string, platform: ServicePlatform): Promise<number> {
  const count = await putBackForApproval({ accountId, platform });
  const { proposeWaiting } = await import("../execution/instagram-login");
  const profiles = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId));
  for (const { id } of profiles) await proposeWaiting(id, accountId, SERVICE_PROVIDER[platform]);
  return count;
}

/**
 * The service's sign-in can't be used, and the business has its own for the
 * same platform: nobody can sign in to the service again beside that one, so
 * what waits for it would wait for ever.
 */
async function askAgainPastOwnSignIn(
  accountId: string,
  platform: ServicePlatform,
): Promise<number> {
  const row = await activeExecutionConnection(accountId, SERVICE_PROVIDER[platform]);
  if (row?.status === "connected") return 0;
  const { hasOwnSignIn } = await import("../execution/posting-service-login");
  return (await hasOwnSignIn(accountId, platform)) ? askAgain(accountId, platform) : 0;
}

/** The daily job: every business with such a post waiting. */
export async function askAgainWhereReplaced(
  opts: { accountIds?: readonly string[] } = {},
): Promise<number> {
  let count = 0;
  for (const platform of Object.keys(SERVICE_PROVIDER) as ServicePlatform[]) {
    const waiting = await db
      .selectDistinct({ account_id: businessProfiles.account_id })
      .from(contentItems)
      .innerJoin(proposals, eq(proposals.id, contentItems.publish_proposal_id))
      .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
      .where(
        and(
          or(waitingHere(platform), offeredHere(platform)),
          opts.accountIds ? inArray(businessProfiles.account_id, [...opts.accountIds]) : undefined,
        ),
      );
    for (const { account_id } of waiting)
      count += await askAgainPastOwnSignIn(account_id, platform);
  }
  return count;
}

/**
 * What ends with a sign-in at the service that posts no longer take: approved
 * posts that still wait for it, and posts on the Page that only it can ask
 * down. Instagram's and TikTok's can't be asked down at all.
 */
export async function leftoverPostsOf(
  accountId: string,
  platform: ServicePlatform,
): Promise<{ waiting: number; can_come_down: number }> {
  const [waiting] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(contentItems)
    .innerJoin(proposals, eq(proposals.id, contentItems.publish_proposal_id))
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(and(eq(businessProfiles.account_id, accountId), waitingHere(platform)));
  if (platform !== "facebook") return { waiting: waiting?.n ?? 0, can_come_down: 0 };
  const [up] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(contentItems)
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(
      and(
        eq(businessProfiles.account_id, accountId),
        eq(contentItems.status, "published"),
        eq(contentItems.platform, "facebook"),
        sql`${contentItems.publish_attempt}->>'service_post_id' IS NOT NULL`,
      ),
    );
  return { waiting: waiting?.n ?? 0, can_come_down: up?.n ?? 0 };
}

/**
 * Whether Withdraw can do anything for each published item: its run kept an
 * undo. A post through Instagram's own sign-in or through the service's
 * Instagram kept none, TikTok's neither.
 */
export async function withdrawable(profileId: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: contentItems.id })
    .from(contentItems)
    .innerJoin(executions, eq(executions.id, contentItems.publish_execution_id))
    .where(
      and(
        eq(contentItems.profile_id, profileId),
        eq(contentItems.status, "published"),
        eq(executions.status, "succeeded"),
        isNotNull(executions.undo_payload),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

/**
 * The emergency stop was pressed: every post of this account's still waiting
 * at the service is taken back there. One already on its way to the platform
 * can't be; it is read back and shown as it is. A run going on at
 * this moment looks at the stop itself.
 */
export async function takeBackOnStop(accountId: string): Promise<ReconcileSummary | null> {
  return takeBack(accountId, { service: "all" });
}

/** The owner disconnected one platform: the same, for that platform, before its account is removed. */
export async function takeBackOnDisconnect(
  accountId: string,
  provider: PostingServiceProviderId,
  through: PostingServicePublishProvider,
): Promise<ReconcileSummary | null> {
  return takeBack(accountId, {
    service: provider,
    takeBack: true,
    serviceProviders: { [provider]: through },
  });
}

async function takeBack(
  accountId: string,
  how: Parameters<typeof reconcilePublishing>[0],
): Promise<ReconcileSummary | null> {
  const profiles = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId));
  let summary: ReconcileSummary | null = null;
  for (const { id } of profiles) {
    summary = await reconcilePublishing({ profileId: id, ...how });
  }
  return summary;
}

/** The daily job: renders of posts the service published more than a day ago leave public storage. */
export async function releaseServiceMedia(
  opts: { now?: Date; store?: MediaStore } = {},
): Promise<number> {
  const before = new Date((opts.now ?? new Date()).getTime() - SERVICE_MEDIA_KEEP_MS);
  const rows = await db
    .select({ item: contentItems, account_id: businessProfiles.account_id })
    .from(contentItems)
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(
      and(
        inArray(contentItems.status, ["published", "withdrawn"]),
        isNotNull(contentItems.media_path),
        sql`${contentItems.publish_attempt}->>'service_post_id' IS NOT NULL`,
        lt(contentItems.published_at, before.toISOString()),
      ),
    );
  if (rows.length === 0) return 0;
  const store = opts.store ?? vercelBlobStore();
  for (const { item, account_id } of rows) {
    try {
      await releaseMedia(toPublishItem(item), store, account_id);
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "posting_service_media_release_failed",
          account_id,
          item_id: item.id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return rows.length;
}
