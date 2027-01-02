// The publish path's database side — P3-21b/c/d/e (Session D, layer D2).
//
// lib/execution/providers/meta.ts sends; this file remembers. The Meta
// executor holds no database import of its own (the provider map stays
// importable without one) and reaches the item through PublishBackend,
// implemented here:
//
//   claim      drafted|queued → publishing, conditionally, BEFORE anything
//              is sent — with the run's execution id and what it will send
//   note       sent_at and the platform's interim ids as they happen
//   published  the platform's id and link, published_at, one watch-log
//              line ("Published 'Autumn menu' to Instagram."), and the
//              render released from public storage now the platform has it
//   failed     nothing went out; the sentence says why
//   uncertain  stays `publishing`: "I may have posted this — check the Page"
//   withdrawn  the undo: status withdrawn, the platform id kept forever
//   paused     P3-24b: Meta refused the sign-in — the connection pauses
//              itself and holds every queued item (lib/execution/pause.ts)
//   unclaim    P3-24c: the stop came on between steps, before sent_at —
//              publishing → queued, nothing having gone out
//
// Also here: the due runner's route for a publish proposal (publishPlan),
// the sweep that reconciles a run that died mid-publish by reading back
// (reconcilePublishing — never by posting again), and Withdraw for
// /content, which goes through the engine's undoExecution like any undo.

import { markLabellingPublished } from "../growth/library";
import { and, eq, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  businessProfiles,
  connections,
  contentItems,
  executions,
  proposals,
  watchActivity,
} from "../../db/schema";
import { encryptSecret } from "../connectors/secrets";
import type { InstagramCalls } from "../execution/providers/instagram";
import {
  INSTAGRAM_PROVIDER,
  InstagramRequestError,
  parseInstagramCredential,
  refreshDue,
} from "../execution/providers/instagram";
import { logSafeError } from "../core/log-safe";
import { activeExecutionConnection, executionSecret } from "../execution/connections";
import { pauseExecutionConnection } from "../execution/pause";
import type { DispatchPlan } from "../execution/due";
import { isHalted, undoExecution } from "../execution/engine";
import type { ExecutionRow } from "../execution/engine";
import type {
  MetaPublishProvider,
  PublishAttempt,
  PublishBackend,
  PublishItem,
  PostedPlatform,
  ReconcileOutcome,
} from "../execution/providers/meta";
import type { MetaExecutionCredential } from "../execution/providers/meta";
import { parseMetaExecutionCredential, publishOpFor } from "../execution/providers/meta";
import type { PostingServiceProviderId } from "../execution/posting-service-route";
import {
  POSTING_SERVICE_ROUTE,
  SERVICE_PROVIDER,
  isPostingServiceProvider,
} from "../execution/posting-service-route";
import type { PostingServicePublishProvider } from "../execution/providers/posting-service";
import { ProposalError, recordExecution } from "../proposals/service";
import type { ProposalRow } from "../proposals/service";
import type { MediaStore } from "./media";
import { vercelBlobStore } from "./media";
import { supersededByFootage } from "./media-item";
import { ContentError } from "./plan";
import { INSTAGRAM_LOGIN_ROUTE, isPublishProposal } from "./publish";

const LABEL: Readonly<Record<PostedPlatform, string>> = {
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
};

type ItemRow = typeof contentItems.$inferSelect;

export function toPublishItem(row: ItemRow): PublishItem {
  return {
    id: row.id,
    profile_id: row.profile_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    disclosure: row.disclosure,
    media_path: row.media_path,
    status: row.status,
    platform: row.platform,
    platform_post_id: row.platform_post_id,
    platform_url: row.platform_url,
    publish_proposal_id: row.publish_proposal_id,
    publish_attempt: (row.publish_attempt as PublishAttempt | null) ?? null,
    publish_approved_sha256: row.publish_approved_sha256,
    link: linkOf(row.provenance),
  };
}

/** The link a post carries, when its provenance names one — https only, never guessed from the text. */
function linkOf(provenance: unknown): string | null {
  const link = (provenance as { link?: unknown } | null)?.link;
  if (typeof link !== "string") return null;
  try {
    return new URL(link).protocol === "https:" ? link : null;
  } catch {
    return null;
  }
}

const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;

async function accountOfProfile(profileId: string): Promise<string | null> {
  const [row] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  return row?.account_id ?? null;
}

/** The render leaves public storage once the platform holds it (or it will never go out). */
export async function releaseMedia(
  item: Pick<PublishItem, "id" | "media_path">,
  store: MediaStore,
  accountId: string | null,
) {
  if (!item.media_path) return;
  try {
    await store.del(item.media_path);
    await db.update(contentItems).set({ media_path: null }).where(eq(contentItems.id, item.id));
    console.log(
      JSON.stringify({
        event: "content_media_released",
        account_id: accountId,
        item_id: item.id,
        store: store.kind,
      }),
    );
  } catch (error) {
    // The post stands; a render left in storage is tidied later, never a failed publish.
    console.error(
      JSON.stringify({
        event: "content_media_release_failed",
        account_id: accountId,
        item_id: item.id,
        ...logSafeError(error),
      }),
    );
  }
}

/** Instagram's own sign-in stopped working: the sentence on the paused connection. */
export const INSTAGRAM_SIGN_IN_LAPSED =
  "Instagram's sign-in expired or was withdrawn, so nothing was posted. Sign in with Instagram again on Connected platforms.";

/**
 * 2026-12-15: the live instagram_publish credential in the shape the publish
 * path reads, refreshed when it is due (a 60-day token, refreshed once it
 * has under 45 days left). The row is locked across read, refresh and
 * store, so two runs never refresh at once. A token Instagram refuses, or
 * one past its expiry, pauses the connection with one sentence.
 */
export async function instagramLoginCredential(
  accountId: string,
  opts: { calls?: Pick<InstagramCalls, "refresh">; now?: Date } = {},
): Promise<MetaExecutionCredential | { refused: string }> {
  const now = opts.now ?? new Date();
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(connections)
      .where(
        and(
          eq(connections.account_id, accountId),
          eq(connections.provider, INSTAGRAM_PROVIDER),
          eq(connections.purpose, "execute"),
          ne(connections.status, "disconnected"),
        ),
      )
      .limit(1)
      .for("update");
    if (!row) {
      return {
        refused:
          "Instagram isn't signed in. Sign in with Instagram on Connected platforms; nothing was sent.",
      } as const;
    }
    if (row.status !== "connected") {
      return {
        refused:
          "Instagram's sign-in needs fixing. Sign in again on Connected platforms; nothing was sent.",
      } as const;
    }
    let cred = parseInstagramCredential(executionSecret(row));
    if (refreshDue(cred, now)) {
      try {
        const calls =
          opts.calls ?? (await import("../execution/providers/instagram")).instagramCalls;
        const next = await calls.refresh(cred.access_token, now);
        cred = {
          ...cred,
          access_token: next.access_token,
          expires_at: next.expires_at,
          issued_at: now.getTime(),
        };
        await tx
          .update(connections)
          .set({ encrypted_secret: encryptSecret(JSON.stringify(cred)) })
          .where(eq(connections.id, row.id));
      } catch (error) {
        if (error instanceof InstagramRequestError && error.auth) return { lapsed: true } as const;
        // Didn't answer: the stored token still works until it expires.
      }
    }
    if (cred.expires_at <= now.getTime()) return { lapsed: true } as const;
    return {
      cred: {
        access_token: cred.access_token,
        page_id: null,
        ig_user_id: cred.ig_user_id,
        ad_account_id: null,
      } satisfies MetaExecutionCredential,
    } as const;
  });
  if ("refused" in outcome) return { refused: outcome.refused };
  if ("lapsed" in outcome) {
    await pauseExecutionConnection({
      accountId,
      provider: INSTAGRAM_PROVIDER,
      failure: { owner_sentence: INSTAGRAM_SIGN_IN_LAPSED, code: null },
      source: "publish",
    });
    return { refused: INSTAGRAM_SIGN_IN_LAPSED };
  }
  return outcome.cred;
}

/** The database behind the Meta publish executor. `store` is the media store (Blob by default). */
export function dbPublishBackend(
  opts: {
    store?: MediaStore;
    provider?: "meta_publish" | "instagram_publish";
    /** TASKS-TEDI 144: the posting service keeps the render a day longer (releaseServiceMedia). */
    keepMediaOnPublish?: boolean;
  } = {},
): PublishBackend {
  const store = () => opts.store ?? vercelBlobStore();
  // 2026-12-15: Instagram's own sign-in shares this database side; only the connection differs.
  const provider = opts.provider ?? "meta_publish";
  return {
    async item(itemId, profileId) {
      const [row] = await db
        .select()
        .from(contentItems)
        .where(and(eq(contentItems.id, itemId), eq(contentItems.profile_id, profileId)));
      return row ? toPublishItem(row) : null;
    },

    async credential(accountId) {
      if (provider === "instagram_publish") return instagramLoginCredential(accountId);
      const row = await activeExecutionConnection(accountId, "meta_publish");
      if (!row) {
        return {
          refused:
            "Meta publishing isn't connected. Connect it on Connected platforms; nothing was sent.",
        };
      }
      if (row.status !== "connected") {
        return {
          refused:
            "Meta publishing needs fixing. Reconnect it on Connected platforms; nothing was sent.",
        };
      }
      return parseMetaExecutionCredential(executionSecret(row), "meta_publish");
    },

    async claim(itemId, executionId, platform, attempt) {
      const rows = await db
        .update(contentItems)
        .set({
          status: "publishing",
          platform,
          publish_execution_id: executionId,
          publish_attempt: json(attempt),
          last_error: null,
        })
        .where(
          and(
            eq(contentItems.id, itemId),
            inArray(contentItems.status, ["drafted", "queued"]),
            // Its approval still stands: one put back for approval meanwhile has none (rule 12).
            isNotNull(contentItems.publish_approved_sha256),
          ),
        )
        .returning({ id: contentItems.id });
      return rows.length === 1;
    },

    async note(itemId, attempt) {
      await db
        .update(contentItems)
        .set({ publish_attempt: json(attempt) })
        .where(eq(contentItems.id, itemId));
    },

    async published(item, post, accountId) {
      const [row] = await db
        .update(contentItems)
        .set({
          status: "published",
          platform: post.platform,
          platform_post_id: post.platform_post_id,
          platform_url: post.url,
          published_at: new Date().toISOString(),
          last_error: null,
        })
        .where(and(eq(contentItems.id, item.id), eq(contentItems.status, "publishing")))
        .returning({ id: contentItems.id });
      if (!row) return; // already recorded — a second record is not a second post
      // §9.3: the labelling record says when it went out (the approval names who said yes).
      await markLabellingPublished(item.id, item.media_path ?? null, null);
      await db.insert(watchActivity).values({
        profile_id: item.profile_id,
        kind: "content_published",
        // TikTok has only taken it until there is a public link.
        detail:
          post.platform === "tiktok" && post.url === null
            ? `TikTok took '${item.title}'. Check it in the TikTok app.`
            : `Published '${item.title}' to ${LABEL[post.platform]}.`,
        meta: {
          item_id: item.id,
          platform: post.platform,
          platform_post_id: post.platform_post_id,
        },
      });
      if (!opts.keepMediaOnPublish) await releaseMedia(item, store(), accountId);
    },

    async failed(itemId, sentence, how = {}) {
      const [row] = await db
        .update(contentItems)
        .set({ status: "failed", last_error: sentence })
        .where(eq(contentItems.id, itemId))
        .returning();
      // Review D #10: a render that will never go out leaves public storage.
      if (row && !how.keepMedia) {
        await releaseMedia(toPublishItem(row), store(), await accountOfProfile(row.profile_id));
      }
    },

    async uncertain(itemId, sentence) {
      await db
        .update(contentItems)
        .set({ last_error: sentence })
        .where(and(eq(contentItems.id, itemId), eq(contentItems.status, "publishing")));
    },

    async deferred(itemId, sentence) {
      await db
        .update(contentItems)
        .set({ last_error: sentence })
        .where(eq(contentItems.id, itemId));
    },

    async withdrawn(item, platform, accountId) {
      const [row] = await db
        .update(contentItems)
        .set({ status: "withdrawn", last_error: null })
        .where(and(eq(contentItems.id, item.id), eq(contentItems.status, "published")))
        .returning({ id: contentItems.id });
      if (!row) return;
      await db.insert(watchActivity).values({
        profile_id: item.profile_id,
        kind: "content_withdrawn",
        detail: `Withdrew '${item.title}' from ${LABEL[platform]}.`,
        meta: { item_id: item.id, platform, platform_post_id: item.platform_post_id },
      });
      await releaseMedia(item, store(), accountId);
    },

    async paused({ account_id, failure, item_id }) {
      await pauseExecutionConnection({
        accountId: account_id,
        provider,
        failure,
        itemId: item_id ?? null,
        source: "publish",
      });
    },

    async lapsed(itemId, sentence, accountId) {
      const [row] = await db
        .update(contentItems)
        .set({ status: "failed", last_error: sentence })
        .where(
          and(eq(contentItems.id, itemId), inArray(contentItems.status, ["drafted", "queued"])),
        )
        .returning();
      if (row) await releaseMedia(toPublishItem(row), store(), accountId);
    },

    async unclaim(itemId, sentence) {
      // Only while nothing was sent: sent_at goes down just before the call
      // that makes a post public, so its absence proves nothing went out.
      await db
        .update(contentItems)
        .set({ status: "queued", last_error: sentence })
        .where(
          and(
            eq(contentItems.id, itemId),
            eq(contentItems.status, "publishing"),
            sql`${contentItems.publish_attempt}->>'sent_at' IS NULL`,
          ),
        );
    },
  };
}

interface PublishDetail {
  item_id?: unknown;
  platform?: unknown;
  target?: unknown;
  /**
   * "instagram_login" when approved for Instagram's own sign-in (2026-12-15),
   * "posting_service" when approved for the posting service (TASKS-TEDI 144).
   */
  route?: unknown;
}

function detailOf(proposal: Pick<ProposalRow, "action">): PublishDetail {
  return ((proposal.action as { detail?: PublishDetail } | null)?.detail ?? {}) as PublishDetail;
}

/**
 * The due runner's route for a per-item publish proposal (P3-21b). Built
 * from the database — the approved proposal and its own item — never from
 * a client. Null plan = unroutable, with the reason.
 */
export async function publishPlan(
  proposal: ProposalRow,
): Promise<{ plan: DispatchPlan } | { unroutable: string }> {
  if (!isPublishProposal(proposal.action)) return { unroutable: "not a publish proposal" };
  const d = detailOf(proposal);
  // 2026-11-08: TikTok posting, its own provider and its one op.
  if (d.platform === "tiktok") return tiktokPublishPlan(proposal, d);
  if (d.platform !== "facebook" && d.platform !== "instagram") {
    return { unroutable: "the publish proposal names no platform" };
  }
  const [item] = await db
    .select()
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, d.item_id as string),
        eq(contentItems.profile_id, proposal.profile_id),
        eq(contentItems.publish_proposal_id, proposal.id),
      ),
    );
  if (!item) return { unroutable: "the item this proposal publishes is gone" };
  // Session K: real footage wins — an approved generated version never goes out once it exists.
  if (await supersededByFootage(item)) {
    return {
      unroutable: "your own footage for this replaced the generated version, so it isn't published",
    };
  }
  const op = publishOpFor(d.platform, item.media_path);
  if (op === null) {
    return { unroutable: `nothing ScaleX publishes fits this item on ${LABEL[d.platform]}` };
  }
  return {
    plan: {
      // 2026-12-15: approved for Instagram's own sign-in, it goes out that way and no other.
      // TASKS-TEDI 144: the same for the posting service, one provider per platform.
      provider:
        d.route === POSTING_SERVICE_ROUTE
          ? SERVICE_PROVIDER[d.platform]
          : d.platform === "instagram" && d.route === INSTAGRAM_LOGIN_ROUTE
            ? "instagram_publish"
            : "meta_publish",
      op,
      params: { item_id: item.id, platform: d.platform, target: d.target ?? null },
    },
  };
}

/** The TikTok route: the approved proposal and its own item, never a client. */
async function tiktokPublishPlan(
  proposal: ProposalRow,
  d: PublishDetail,
): Promise<{ plan: DispatchPlan } | { unroutable: string }> {
  const [item] = await db
    .select()
    .from(contentItems)
    .where(
      and(
        eq(contentItems.id, d.item_id as string),
        eq(contentItems.profile_id, proposal.profile_id),
        eq(contentItems.publish_proposal_id, proposal.id),
      ),
    );
  if (!item) return { unroutable: "the item this proposal publishes is gone" };
  if (await supersededByFootage(item)) {
    return {
      unroutable: "your own footage for this replaced the generated version, so it isn't published",
    };
  }
  if (item.media_path === null)
    return { unroutable: "TikTok needs a video, and this item has none" };
  return {
    plan: {
      // Approved for the posting service, it goes out that way and no other.
      provider: d.route === POSTING_SERVICE_ROUTE ? SERVICE_PROVIDER.tiktok : "tiktok_publish",
      op: "publish_tiktok_video",
      params: { item_id: item.id, platform: "tiktok", target: d.target ?? null },
    },
  };
}

/** How long a `running` execution may sit before the sweep treats its run as dead. */
export const STALE_RUN_MS = 15 * 60_000;
/** The sweep reads back for this long after a send; after that the owner's note stands. */
export const RECONCILE_WINDOW_MS = 7 * 86_400_000;

export interface ReconcileSummary {
  checked: number;
  published: number;
  not_sent: number;
  uncertain: number;
}

/**
 * P3-21d: the sweep. Every item left `publishing` by a run that failed or
 * died (its execution `failed`, or `running` and stale) is READ BACK —
 * never re-posted. Found → published, and the execution and proposal
 * record it. Provably never sent → failed. Otherwise it stays
 * `publishing` with "I may have posted this — check the Page". A halted
 * account is skipped: the stop covers reads made on its behalf too.
 */
export async function reconcilePublishing(
  opts: {
    provider?: MetaPublishProvider;
    /** 2026-11-08: TikTok items read back through their own provider. */
    tiktokProvider?: Pick<MetaPublishProvider, "reconcile">;
    /** 2026-12-15: items sent through Instagram's own sign-in read back through it. */
    instagramProvider?: Pick<MetaPublishProvider, "reconcile">;
    /** TASKS-TEDI 144: items sent through the posting service read back through it. */
    serviceProviders?: Partial<
      Record<PostingServiceProviderId, Pick<PostingServicePublishProvider, "reconcile">>
    >;
    now?: () => Date;
    profileId?: string;
    /** Only the posting service's items, of every platform or one. */
    service?: "all" | PostingServiceProviderId;
    /** What isn't live yet is asked back even without a stop: the account is being disconnected, or a rule forbids the post. */
    takeBack?: boolean;
    /** Only this post. */
    itemId?: string;
  } = {},
): Promise<ReconcileSummary> {
  const now = opts.now ?? (() => new Date());
  const summary: ReconcileSummary = { checked: 0, published: 0, not_sent: 0, uncertain: 0 };
  const stale = new Date(now().getTime() - STALE_RUN_MS).toISOString();
  const conditions = [
    eq(contentItems.status, "publishing"),
    or(
      eq(executions.status, "failed"),
      and(eq(executions.status, "running"), lt(executions.started_at, stale)),
    ),
  ];
  if (opts.profileId) conditions.push(eq(contentItems.profile_id, opts.profileId));
  if (opts.itemId) conditions.push(eq(contentItems.id, opts.itemId));
  if (opts.service) {
    const only = opts.service === "all" ? Object.values(SERVICE_PROVIDER) : [opts.service];
    conditions.push(inArray(executions.provider, only));
  }
  const rows = await db
    .select({ item: contentItems, execution: executions, account_id: businessProfiles.account_id })
    .from(contentItems)
    .innerJoin(executions, eq(executions.id, contentItems.publish_execution_id))
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(and(...conditions));
  if (rows.length === 0) return summary;

  const meta = async () =>
    opts.provider ?? (await import("../execution/providers/meta")).metaExecution.publish;
  const tiktok = async () =>
    opts.tiktokProvider ?? (await import("../execution/providers/tiktok")).tiktokPublishExecutor;
  const instagram = async () =>
    opts.instagramProvider ??
    (await import("../execution/providers/meta")).instagramPublishExecutor;

  const service = async (id: PostingServiceProviderId) => {
    const given = opts.serviceProviders?.[id];
    if (given) return given;
    const m = await import("../execution/providers/posting-service");
    return m.SERVICE_EXECUTORS[id];
  };

  for (const { item, execution, account_id } of rows) {
    const viaService = isPostingServiceProvider(execution.provider) ? execution.provider : null;
    const sentAt = (item.publish_attempt as PublishAttempt | null)?.sent_at;
    if (sentAt && now().getTime() - Date.parse(sentAt) > RECONCILE_WINDOW_MS) continue;
    // A stopped account is left alone, except that a post waiting at the
    // posting service is taken back there: it would go out by itself.
    if (viaService === null && (await isHalted(account_id))) continue;
    const [proposal] = item.publish_proposal_id
      ? await db.select().from(proposals).where(eq(proposals.id, item.publish_proposal_id))
      : [];
    if (!proposal) continue;
    summary.checked += 1;
    const d = detailOf(proposal);
    let outcome: ReconcileOutcome;
    try {
      const provider =
        viaService !== null
          ? await service(viaService)
          : item.platform === "tiktok"
            ? await tiktok()
            : execution.provider === "instagram_publish"
              ? await instagram()
              : await meta();
      outcome = await provider.reconcile(
        { item_id: item.id, platform: d.platform, target: d.target },
        {
          profile_id: item.profile_id,
          account_id,
          ...(viaService !== null
            ? { halted: async () => opts.takeBack === true || (await isHalted(account_id)) }
            : {}),
        },
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "content_reconcile_failed",
          account_id,
          item_id: item.id,
          ...logSafeError(error),
        }),
      );
      summary.uncertain += 1;
      continue;
    }
    summary[outcome.kind === "found" ? "published" : outcome.kind] += 1;
    await settleExecution(execution, proposal, outcome, now());
    console.log(
      JSON.stringify({
        event: "content_reconciled",
        account_id,
        item_id: item.id,
        execution_id: execution.id,
        outcome: outcome.kind,
      }),
    );
  }
  return summary;
}

/** What the read-back found, recorded on the execution and the proposal. */
async function settleExecution(
  execution: ExecutionRow,
  proposal: ProposalRow,
  outcome: ReconcileOutcome,
  at: Date,
): Promise<void> {
  if (outcome.kind === "found") {
    await db
      .update(executions)
      .set({
        status: "succeeded",
        result: json(outcome.post),
        error: null,
        finished_at: at.toISOString(),
      })
      .where(
        and(eq(executions.id, execution.id), inArray(executions.status, ["failed", "running"])),
      );
    if (proposal.status === "approved") {
      try {
        await recordExecution({ proposalId: proposal.id, result: outcome.post });
      } catch (error) {
        if (!(error instanceof ProposalError)) throw error;
      }
    }
    return;
  }
  if (outcome.kind === "not_sent" && outcome.held_for) {
    // It waits for a new sign-in: the due runner picks this run up after it.
    await db
      .update(executions)
      .set({
        status: "failed",
        error: outcome.sentence,
        held_for: outcome.held_for,
        held_until: null,
        finished_at: at.toISOString(),
      })
      .where(
        and(eq(executions.id, execution.id), inArray(executions.status, ["failed", "running"])),
      );
    return;
  }
  // Nothing new is known, or nothing was sent: a dead run is closed as failed, honestly.
  await db
    .update(executions)
    .set({ status: "failed", error: outcome.sentence, finished_at: at.toISOString() })
    .where(and(eq(executions.id, execution.id), eq(executions.status, "running")));
}

/** An Instagram post that went out a way that has no delete. */
export const INSTAGRAM_NO_UNDO =
  "ScaleX can't take this post down from Instagram. Delete it in the Instagram app.";

/** A Page post the posting service sent, after its sign-in ended: nobody else can ask for it. */
export const PAGE_SIGN_IN_GONE =
  "ScaleX can't take this post down any more: the sign-in it went out with was disconnected. Delete it on the Page.";

/**
 * Withdraw on /content (P3-21e): the stored undo, through the engine's
 * undoExecution — halt, watch and ownership checks included. Deletes the
 * post on Meta; the item becomes `withdrawn` and keeps its platform id.
 */
export async function withdrawItem(args: {
  itemId: string;
  profileId: string;
  userId: string;
  provider?: MetaPublishProvider | PostingServicePublishProvider;
}): Promise<ExecutionRow> {
  const [item] = await db
    .select()
    .from(contentItems)
    .where(and(eq(contentItems.id, args.itemId), eq(contentItems.profile_id, args.profileId)));
  if (!item) throw new ContentError("no such content item", 404);
  if (item.status !== "published") {
    throw new ContentError(
      `only a published post can be withdrawn: this one is ${item.status}`,
      409,
    );
  }
  if (item.platform === "tiktok") {
    // TikTok's API has no delete: the op was labelled irreversible before approval.
    const { TIKTOK_NO_UNDO } = await import("../execution/providers/tiktok");
    throw new ContentError(TIKTOK_NO_UNDO, 409);
  }
  if (!item.publish_execution_id) {
    throw new ContentError("this post has no stored undo: check the Page by hand", 409);
  }
  if (item.platform === "instagram") {
    // Instagram's own sign-in and the posting service have no delete: their
    // runs kept no undo. One sent through the business's Meta sign-in did.
    const [run] = await db
      .select({ undo: executions.undo_payload })
      .from(executions)
      .where(eq(executions.id, item.publish_execution_id));
    if (run && run.undo === null) throw new ContentError(INSTAGRAM_NO_UNDO, 409);
  }
  const attempt = item.publish_attempt as { service_post_id?: unknown } | null;
  if (item.platform === "facebook" && attempt?.service_post_id) {
    const [profile] = await db
      .select({ account_id: businessProfiles.account_id })
      .from(businessProfiles)
      .where(eq(businessProfiles.id, args.profileId));
    const held = profile
      ? await activeExecutionConnection(profile.account_id, SERVICE_PROVIDER.facebook)
      : null;
    if (held === null) throw new ContentError(PAGE_SIGN_IN_GONE, 409);
  }
  return undoExecution({
    executionId: item.publish_execution_id,
    userId: args.userId,
    expectedProfileId: args.profileId,
    ...(args.provider ? { provider: args.provider } : {}),
  });
}
