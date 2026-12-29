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

import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, contentItems } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { activeExecutionConnection, executionSecret } from "../execution/connections";
import { pauseExecutionConnection } from "../execution/pause";
import type {
  PostingServicePublishProvider,
  ServiceBackend,
  ServicePublishAttempt,
} from "../execution/providers/posting-service";
import type { PostingServiceProviderId } from "../execution/posting-service-route";
import { SERVICE_PROVIDER } from "../execution/posting-service-route";
import { parsePostingServiceCredential } from "../execution/providers/posting-service";
import type { MediaStore } from "./media";
import { vercelBlobStore } from "./media";
import { mediaOf } from "./media-item";
import type { ReconcileSummary } from "./publishing";
import { dbPublishBackend, reconcilePublishing, releaseMedia, toPublishItem } from "./publishing";

const NAME = { instagram: "Instagram", facebook: "Facebook" } as const;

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
    },
  };
}

/**
 * The emergency stop was pressed: every post of this account's still waiting
 * at the service is taken back there. One already on its way to Instagram or
 * Facebook can't be; it is read back and shown as it is. A run going on at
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
