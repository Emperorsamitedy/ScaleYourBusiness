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
import { db } from "../../db";
import {
  businessProfiles,
  contentItems,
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
} from "../execution/providers/posting-service";
import type { PostingServiceProviderId } from "../execution/posting-service-route";
import { POSTING_SERVICE_ROUTE, SERVICE_PROVIDER } from "../execution/posting-service-route";
import type { ServicePlatform } from "../posting-service/client";
import { tellTeam } from "../posting-service/team";
import {
  SERVICE_TARGET_KEY,
  parsePostingServiceCredential,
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
      if (!row) return null;
      return {
        ...toPublishItem(row),
        publish_attempt: (row.publish_attempt as ServicePublishAttempt | null) ?? null,
        // Only footage known to be the business's own goes out without the AI label.
        media_is_ai: mediaOf(row.provenance)?.is_ai_generated !== false,
        tiktok_settings: parseTikTokSettings(row.tiktok_settings),
      };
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
  if (total > 0) {
    await db.insert(watchActivity).values(
      [...approvedOf].map(([profile_id, count]) => ({
        profile_id,
        kind: "publish_asked_again",
        detail: askedAgainLine(platform, count),
        meta: { platform, count },
      })),
    );
  }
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
