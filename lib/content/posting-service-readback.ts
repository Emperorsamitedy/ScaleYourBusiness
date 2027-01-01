// The figures of posts that went out through the posting service —
// TASKS-TEDI 144, on the daily job, reads only.
//
// Same place and same metric keys as every other post's (content.*.daily, one
// row per post and day), so what reads them needs no second path. For each
// connected Instagram or Page the service is asked two things: is the account
// still signed in there, and what are the figures of ScaleX's own posts by
// their ids. A figure carries the time the service read it from the platform;
// one it has not read writes nothing (rule 5).

import { and, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, connections, connectorSyncs, contentItems } from "../../db/schema";
import type { Observation } from "../connectors/provider";
import { upsertObservations } from "../connectors/service";
import type { ReadbackRunSummary } from "../connectors/sync";
import { logSafeError } from "../core/log-safe";
import { postingServiceEnv } from "../env";
import { executionSecret } from "../execution/connections";
import { pauseExecutionConnection } from "../execution/pause";
import { SERVICE_PLATFORM, SERVICE_PROVIDER } from "../execution/posting-service-route";
import type { PostingServiceProviderId } from "../execution/posting-service-route";
import type { PostFigures } from "../execution/providers/meta";
import type { ServicePublishAttempt } from "../execution/providers/posting-service";
import {
  parsePostingServiceCredential,
  serviceSignInEnded,
} from "../execution/providers/posting-service";
import type {
  PostingServiceClient,
  ServicePlatform,
  ServicePostFigures,
} from "../posting-service/client";
import { accountTrouble, postingServiceClient } from "../posting-service/client";
import { POST_INSIGHTS, postObservations } from "./insights";

/**
 * Pure: the service's figures in ScaleX's own terms. Interactions are what the
 * platform's own sign-in would give: on Instagram likes, comments, shares and
 * saves together; on a Page the reactions, with shares not counted there; on
 * TikTok the views, and likes, comments and shares together. TikTok's reach and
 * saves are left out: the service shows them as 0 until a day or two after the
 * post, and a 0 nobody measured isn't a figure (rule 5).
 */
export function serviceFigures(
  platform: ServicePlatform,
  figures: Readonly<Record<string, number>>,
): PostFigures {
  const n = (name: string): number | null => figures[name] ?? null;
  const counted: Readonly<Record<ServicePlatform, readonly string[]>> = {
    instagram: ["likes", "comments", "shares", "saves"],
    facebook: ["likes"],
    tiktok: ["likes", "comments", "shares"],
  };
  const parts = counted[platform].map(n);
  return {
    views: n("views"),
    reach: platform === "tiktok" ? null : n("reach"),
    interactions: parts.every((p) => p === null)
      ? null
      : parts.reduce<number>((sum, p) => sum + (p ?? 0), 0),
    shares: platform === "instagram" ? n("shares") : null,
  };
}

/** Pure: one row as observations, dated when the service read it. Not read yet = nothing. */
export function serviceObservations(
  platform: ServicePlatform,
  platformPostId: string,
  row: ServicePostFigures,
): Observation[] {
  const at = row.read_at === null ? NaN : Date.parse(row.read_at);
  if (Number.isNaN(at) || row.sync_status === "pending") return [];
  const iso = new Date(at).toISOString();
  return postObservations(
    { platform, platform_post_id: platformPostId },
    serviceFigures(platform, row.figures),
    iso.slice(0, 10),
    iso,
  );
}

type ConnectionRow = typeof connections.$inferSelect;

async function readOne(
  row: ConnectionRow,
  platform: ServicePlatform,
  client: PostingServiceClient,
  now: Date,
): Promise<{ posts: number; observations: number }> {
  const cred = parsePostingServiceCredential(executionSecret(row));
  const account = (await client.accounts(cred.profile_id, platform)).find(
    (a) => a.id === cred.account_id,
  );
  // Gone from the service, or signed out at the platform: say so before a post finds out.
  if (!account || accountTrouble(account) === "reconnect") {
    await pauseExecutionConnection({
      accountId: row.account_id,
      provider: SERVICE_PROVIDER[platform],
      failure: { owner_sentence: serviceSignInEnded(platform), code: null },
      source: "readback",
    });
    if (!account) return { posts: 0, observations: 0 };
  }
  const since = new Date(now.getTime() - POST_INSIGHTS.horizon_days * 86_400_000).toISOString();
  const items = await db
    .select({
      id: contentItems.id,
      platform_post_id: contentItems.platform_post_id,
      platform_url: contentItems.platform_url,
      publish_attempt: contentItems.publish_attempt,
    })
    .from(contentItems)
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(
      and(
        eq(businessProfiles.account_id, row.account_id),
        eq(contentItems.status, "published"),
        eq(contentItems.platform, platform),
        isNotNull(contentItems.platform_post_id),
        sql`${contentItems.publish_attempt}->>'service_post_id' IS NOT NULL`,
        gte(contentItems.published_at, since),
      ),
    )
    .orderBy(contentItems.published_at)
    .limit(POST_INSIGHTS.max_posts_per_run);
  if (items.length === 0) return { posts: 0, observations: 0 };
  const byServiceId = new Map(
    items.flatMap((it) => {
      const id = (it.publish_attempt as ServicePublishAttempt | null)?.service_post_id;
      return id ? [[id, it] as const] : [];
    }),
  );
  // TikTok gives a video its link some minutes after it is up, sometimes later.
  const noLink = new Set(
    platform === "tiktok" ? items.filter((it) => it.platform_url === null).map((it) => it.id) : [],
  );
  const obs: Observation[] = [];
  for (const figures of await client.figures([...byServiceId.keys()])) {
    const item = figures.post_id === null ? undefined : byServiceId.get(figures.post_id);
    if (!item?.platform_post_id) continue;
    // The platform's own id and link, where the service had neither when it went out.
    const id = figures.platform_post_id ?? item.platform_post_id;
    if (id !== item.platform_post_id || (item.platform_url === null && figures.url !== null)) {
      await db
        .update(contentItems)
        .set({ platform_post_id: id, platform_url: item.platform_url ?? figures.url })
        .where(eq(contentItems.id, item.id));
      if (figures.url !== null) noLink.delete(item.id);
    }
    obs.push(...serviceObservations(platform, id, figures));
  }
  // Kept before the links are asked for: a link that can't be read costs no figures.
  const observations = await upsertObservations(row.id, row.provider, obs);
  for (const [serviceId, item] of byServiceId) {
    if (!noLink.has(item.id)) continue;
    const post = await client.postRead(serviceId).catch((error: unknown) => {
      console.error(
        JSON.stringify({
          event: "posting_service_link_failed",
          account_id: row.account_id,
          item_id: item.id,
          ...logSafeError(error),
        }),
      );
      return null;
    });
    const leg = post?.legs.find((l) => l.account_id === cred.account_id);
    if (!leg?.url || leg.unconfirmed) continue;
    await db
      .update(contentItems)
      .set({
        platform_url: leg.url,
        ...(leg.platform_post_id ? { platform_post_id: leg.platform_post_id } : {}),
      })
      .where(eq(contentItems.id, item.id));
  }
  return { posts: byServiceId.size, observations };
}

/** Every connected Instagram, Page and TikTok account on this route. Nothing at all without the service's key. */
export async function runServicePostReadback(
  now = new Date(),
  opts: { client?: PostingServiceClient; accountIds?: readonly string[] } = {},
): Promise<ReadbackRunSummary> {
  const summary: ReadbackRunSummary = {
    connections: 0,
    ok: 0,
    failed: 0,
    skipped: 0,
    observations: 0,
  };
  if (postingServiceEnv() === null) return summary;
  const client = opts.client ?? postingServiceClient;
  const rows = await db
    .select()
    .from(connections)
    .where(
      and(
        eq(connections.purpose, "execute"),
        inArray(connections.provider, Object.values(SERVICE_PROVIDER)),
        eq(connections.status, "connected"),
        opts.accountIds ? inArray(connections.account_id, [...opts.accountIds]) : undefined,
      ),
    )
    .orderBy(connections.created_at);
  summary.connections = rows.length;
  for (const row of rows) {
    const started = Date.now();
    let read = { posts: 0, observations: 0 };
    let error: string | null = null;
    try {
      read = await readOne(
        row,
        SERVICE_PLATFORM[row.provider as PostingServiceProviderId],
        client,
        now,
      );
    } catch (e) {
      const facts = logSafeError(e);
      error = `${facts.error_name}: ${facts.error_message}`;
    }
    const ok = error === null;
    if (ok) summary.ok += 1;
    else summary.failed += 1;
    summary.observations += read.observations;
    const duration_ms = Date.now() - started;
    console.log(
      JSON.stringify({
        event: "post_readback",
        provider: row.provider,
        account_id: row.account_id,
        connection_id: row.id,
        ok,
        ...read,
        duration_ms,
        error,
      }),
    );
    try {
      await db.insert(connectorSyncs).values({
        connection_id: row.id,
        account_id: row.account_id,
        kind: "readback",
        duration_ms,
        pages: read.posts,
        observations_upserted: read.observations,
        ok,
        error,
      });
    } catch (persist) {
      console.error(
        JSON.stringify({
          event: "post_readback_persist_failed",
          account_id: row.account_id,
          ...logSafeError(persist),
        }),
      );
    }
  }
  return summary;
}

/**
 * The daily job's whole visit: the figures, then the accounts whose removal
 * the service still has to confirm, then those a sign-in left there that
 * connected nothing, then posts waiting for a sign-in the business replaced,
 * then renders nobody needs any more. Each on its own, so one that stops
 * leaves the others done.
 */
export async function runPostingServiceDaily(
  now = new Date(),
  opts: { client?: PostingServiceClient; accountIds?: readonly string[] } = {},
): Promise<ReadbackRunSummary> {
  const none: ReadbackRunSummary = {
    connections: 0,
    ok: 0,
    failed: 0,
    skipped: 0,
    observations: 0,
  };
  if (postingServiceEnv() === null) return none;
  const step = async <T>(name: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work();
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "posting_service_daily_failed",
          step: name,
          ...logSafeError(error),
        }),
      );
      return null;
    }
  };
  const summary = await step("figures", () => runServicePostReadback(now, opts));
  await step("removals", async () => {
    const { finishServiceRemovals } = await import("../execution/posting-service-login");
    return finishServiceRemovals({ now, ...opts });
  });
  await step("leftovers", async () => {
    const { removeLeftovers } = await import("../execution/posting-service-login");
    return removeLeftovers({ now, ...opts });
  });
  await step("asked_again", async () => {
    const { askAgainWhereReplaced } = await import("./posting-service-publish");
    return askAgainWhereReplaced(
      opts.accountIds === undefined ? {} : { accountIds: opts.accountIds },
    );
  });
  if (opts.accountIds === undefined) {
    await step("media", async () => {
      const { releaseServiceMedia } = await import("./posting-service-publish");
      return releaseServiceMedia({ now });
    });
  }
  return summary ?? none;
}
