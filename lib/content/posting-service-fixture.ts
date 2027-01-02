// A business that posts through the posting service, for tests — TASKS-TEDI
// 144: a real database row for everything the engine reads, a posting service
// in memory (lib/posting-service/fake.ts), and no network. Tests only.

import { eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  channels,
  connectAttempts,
  connections,
  connectorSyncs,
  contentItems,
  executionAttempts,
  executions,
  fieldRecords,
  intakeEvents,
  metricObservations,
  modeDecisions,
  offers,
  profileSnapshots,
  proposals,
  rateLimits,
  ownPosts,
  snapshotRecords,
  socialErasures,
  socialPosts,
  socialThreads,
  users,
  watchActivity,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { connectForExecution } from "../execution/connections";
import type { DueRunOptions } from "../execution/due";
import { runDueExecutions } from "../execution/due";
import { SERVICE_PROVIDER } from "../execution/posting-service-route";
import type { PostingServiceCredential } from "../execution/providers/posting-service";
import { createPostingServiceProvider } from "../execution/providers/posting-service";
import { labelledForTest } from "../growth/test-support";
import { bootstrapIntake } from "../intake/service";
import type { ServiceArea, ServicePlatform } from "../posting-service/client";
import type { FakePostingService } from "../posting-service/fake";
import { writeField } from "../profile/field-store";
import { saveSocialAccount } from "../social/accounts";
import { scopesForAreas } from "../social/areas";
import type { LimitLlm } from "../proposals/hard-limits";
import { approveProposal, createProposal } from "../proposals/service";
import { memoryMediaStore } from "./media";
import { dbPostingServiceBackend } from "./posting-service-publish";
import { proposePublishing } from "./publish";

export const LABEL = "AI-generated video. Not real footage.";
export const noSleep = async (): Promise<void> => undefined;
export const limitsLlm: LimitLlm = async () => ({
  text: JSON.stringify({ limits: [] }),
  calls: [],
});

const created: { account_id: string; profile_id: string }[] = [];

export async function cleanUpServiceBusinesses(): Promise<void> {
  const ids = created.map((s) => s.profile_id);
  const accountIds = created.map((s) => s.account_id);
  if (ids.length === 0) return;
  // The decision log is append-only (rule 7): its rows outlive the test.
  await db.delete(watchActivity).where(inArray(watchActivity.profile_id, ids));
  await db.delete(contentItems).where(inArray(contentItems.profile_id, ids));
  const runs = await db
    .select({ id: executions.id })
    .from(executions)
    .where(inArray(executions.profile_id, ids));
  if (runs.length > 0) {
    await db.delete(executionAttempts).where(
      inArray(
        executionAttempts.execution_id,
        runs.map((r) => r.id),
      ),
    );
  }
  await db.delete(executions).where(inArray(executions.profile_id, ids));
  await db.delete(proposals).where(inArray(proposals.profile_id, ids));
  await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
  const conns = await db
    .select({ id: connections.id })
    .from(connections)
    .where(inArray(connections.account_id, accountIds));
  if (conns.length > 0) {
    const cids = conns.map((c) => c.id);
    await db.delete(metricObservations).where(inArray(metricObservations.connection_id, cids));
    await db.delete(connectorSyncs).where(inArray(connectorSyncs.connection_id, cids));
  }
  await db.delete(connections).where(inArray(connections.account_id, accountIds));
  await db.delete(ownPosts).where(inArray(ownPosts.account_id, accountIds));
  await db.delete(socialPosts).where(inArray(socialPosts.account_id, accountIds));
  await db.delete(socialThreads).where(inArray(socialThreads.account_id, accountIds));
  await db.delete(socialErasures).where(inArray(socialErasures.account_id, accountIds));
  await db.delete(connectAttempts).where(inArray(connectAttempts.account_id, accountIds));
  await db.delete(rateLimits).where(
    inArray(
      rateLimits.key,
      accountIds.map((id) => `mark:posting_service_started:${id}`),
    ),
  );
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  const taken = (
    await db
      .select({ id: profileSnapshots.id })
      .from(profileSnapshots)
      .where(inArray(profileSnapshots.profile_id, ids))
  ).map((t) => t.id);
  await db.delete(snapshotRecords).where(inArray(snapshotRecords.snapshot_id, taken));
  await db.delete(profileSnapshots).where(inArray(profileSnapshots.id, taken));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(channels).where(inArray(channels.profile_id, ids));
  await db.delete(offers).where(inArray(offers.profile_id, ids));
  await db.delete(users).where(inArray(users.account_id, accountIds));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
}

/** One answer the owner gave. */
export async function owner(profileId: string, key: string, value: unknown): Promise<void> {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

export async function serviceBusiness(
  service: FakePostingService,
  opts: {
    connect?: readonly ServicePlatform[];
    mode?: "instant" | "watching";
    /** What the connections were given; posting and figures only, as before TASKS-TEDI 189. */
    areas?: readonly ServiceArea[];
    /** Its web shop is all it sells through: no platform is a sales channel (TASKS-TEDI 198). */
    webShopOnly?: boolean;
  } = {},
) {
  const s = await bootstrapIntake();
  created.push(s);
  await owner(s.profile_id, "legal.country", "Hungary");
  const mode = opts.mode ?? "instant";
  await db.insert(modeDecisions).values({
    profile_id: s.profile_id,
    mode,
    watch_weeks: mode === "watching" ? 6 : null,
    inputs: { reasons: ["test fixture"] },
    reasoning: "test fixture",
    confidence: "0.900",
    review_at: new Date(Date.now() + 42 * 86_400_000).toISOString(),
  });
  const channelOf: Partial<Record<ServicePlatform, string>> = {};
  const sells = async (type: string, platform: string) => {
    const [ch] = await db
      .insert(channels)
      .values({ profile_id: s.profile_id })
      .returning({ id: channels.id });
    await owner(s.profile_id, `channels.${ch!.id}.type`, type);
    await owner(s.profile_id, `channels.${ch!.id}.platform`, platform);
    return ch!.id;
  };
  if (opts.webShopOnly) await sells("website", "shopify_shop");
  else
    for (const platform of ["instagram", "facebook", "tiktok"] as const)
      channelOf[platform] = await sells("social_organic", platform);
  const [u] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `ps-${crypto.randomUUID()}@test.local`,
      display_name: "Posting owner",
      role: "owner",
    })
    .returning({ id: users.id });

  /** Connected as the sign-in would leave it, without walking through the sign-in. */
  const connect = async (
    platform: ServicePlatform,
    areas: readonly ServiceArea[] = opts.areas ?? ["posting", "analytics"],
    /** The platform's own id, to sign in to an account that was connected before. */
    over: { platformUserId?: string } = {},
  ) => {
    const profile = { id: `prof-${s.account_id}`, externalId: s.account_id };
    // The business's own profile there, which a later sign-in finds again.
    if (!service.profiles.some((p) => p.id === profile.id)) service.profiles.push(profile);
    const account = service.account({
      platform,
      profileId: profile.id,
      areas: [...areas],
      ...over,
    });
    const cred: PostingServiceCredential = {
      v: 1,
      service: "zernio",
      platform,
      profile_id: account.profileId,
      account_id: account.id,
      platform_user_id: account.platformUserId,
      username: account.username,
      display_name: null,
      profile_url: null,
      areas: [...areas],
    };
    const row = await connectForExecution({
      accountId: s.account_id,
      provider: SERVICE_PROVIDER[platform],
      secret: JSON.stringify(cred),
      verify: async () => ({ granted_scopes: scopesForAreas(platform, areas) }),
      stored: async (tx, row) => {
        await saveSocialAccount(tx, {
          connectionId: row.id,
          accountId: s.account_id,
          profileId: s.profile_id,
          cred,
          asked: areas,
          refused: [],
          now: new Date(),
        });
      },
    });
    return { account, connection_id: row.id };
  };
  const connected: Partial<Record<ServicePlatform, Awaited<ReturnType<typeof connect>>>> = {};
  for (const platform of opts.connect ?? []) connected[platform] = await connect(platform);

  const plan = await createProposal({
    profile_id: s.profile_id,
    module: "content",
    action: { kind: "content_publishing", summary: "A plan", detail: { items: [] } },
    scenario: {} as never,
    reversibility: { level: "easy", if_you_change_your_mind: "drafts are drafts" },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  const store = memoryMediaStore();

  const draft = async (
    platform: ServicePlatform,
    over: { media?: "mp4" | "png" | "jpg" | null; generated?: boolean; body?: string } = {},
  ) => {
    const kind = over.media === undefined ? "mp4" : over.media;
    const generated = over.generated ?? true;
    const media =
      kind === null
        ? null
        : (
            await store.put(
              `renders/test/${crypto.randomUUID()}/${crypto.randomUUID().replace(/-/g, "")}.${kind}`,
              new Uint8Array(2048),
              kind === "mp4" ? "video/mp4" : `image/${kind === "jpg" ? "jpeg" : "png"}`,
            )
          ).url;
    const [row] = await db
      .insert(contentItems)
      .values({
        profile_id: s.profile_id,
        proposal_id: plan.id,
        kind: kind === "mp4" ? "video" : "post",
        channel_label: platform,
        scheduled_for: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
        title: "Autumn menu",
        body: over.body ?? `The soup is back.\n\n${LABEL}`,
        disclosure: LABEL,
        media_path: media,
        provenance: {
          item: { channel_id: channelOf[platform] },
          evidence: [`channels.${channelOf[platform]}.type`],
          ...(media
            ? {
                media: {
                  origin: "generated_video",
                  source_item_id: "x",
                  is_ai_generated: generated,
                },
              }
            : {}),
        },
      })
      .returning();
    // §10.6: render writes a generated item's labelling record; this stands in for render.
    if (generated && row!.media_path) {
      await labelledForTest(s.profile_id, row!.id, row!.media_path, LABEL);
    }
    return row!;
  };

  const propose = async (itemId: string) =>
    proposePublishing(s.profile_id, [itemId], { limitLlm: limitsLlm });

  /** Proposed, and approved to go out an hour ago. */
  const approved = async (platform: ServicePlatform, over: Parameters<typeof draft>[1] = {}) => {
    const item = await draft(platform, over);
    const proposal = (await propose(item.id)).created[0]!;
    await approveProposal({
      proposalId: proposal.id,
      userId: u!.id,
      profileId: s.profile_id,
      executeNotBefore: new Date(Date.now() - 3_600_000).toISOString(),
    });
    return { item_id: item.id, proposal_id: proposal.id };
  };

  const provider = (platform: ServicePlatform, now?: () => Date) =>
    createPostingServiceProvider(platform, {
      client: service.client,
      backend: dbPostingServiceBackend({ store }),
      sleep: noSleep,
      ...(now ? { now } : {}),
    });
  const run = (over: DueRunOptions = {}) =>
    runDueExecutions({
      profileId: s.profile_id,
      sleep: noSleep,
      providers: {
        instagram_service: provider("instagram"),
        facebook_service: provider("facebook"),
        tiktok_service: provider("tiktok"),
      },
      ...over,
    });

  return {
    ...s,
    user_id: u!.id,
    store,
    connected,
    connect,
    draft,
    propose,
    approved,
    provider,
    run,
  };
}

export type ServiceBusiness = Awaited<ReturnType<typeof serviceBusiness>>;

export const itemRow = async (id: string) =>
  (await db.select().from(contentItems).where(eq(contentItems.id, id)))[0]!;
