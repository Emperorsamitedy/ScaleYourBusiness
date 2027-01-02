// The whole way for a business whose only sales channel is its web shop and that
// posts on Instagram (TASKS-TEDI 198): the plan, the yes, the drafts, a publish
// proposal for the connected account, the post, and its figures. Once through
// Instagram's own sign-in and once through the posting service. A real database;
// Instagram and the service are in memory, and no model is called.

import "dotenv/config";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  channels,
  connections,
  contentItems,
  marketingPlans,
  metricObservations,
  offers,
  proposals,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { setNeeded } from "../connectors/wanted-read";
import { connectForExecution, expectedExecutionScopes } from "../execution/connections";
import { INSTAGRAM_PROVIDER } from "../execution/providers/instagram";
import type { InstagramCredential } from "../execution/providers/instagram";
import type { MetaExecFetch } from "../execution/providers/meta";
import {
  INSTAGRAM_GRAPH_ORIGIN,
  createInstagramLoginPublish,
  createInstagramLoginReadback,
} from "../execution/providers/meta";
import type { MarketingPlanBody } from "../marketing/types";
import { addNote } from "../notes/store";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { FakePostingService } from "../posting-service/fake";
import type { LimitLlm } from "../proposals/hard-limits";
import { approveProposal, createProposal } from "../proposals/service";
import { proposeFromSimulation } from "../simulate/propose";
import { beginLive } from "../solutions/begin";
import { loadPostSnapshots } from "../trust/post-readback";
import type { DraftLlm } from "./draft";
import { runPostReadback } from "./insights";
import { lessonsForChannel } from "./lessons-load";
import { placeMedia } from "./media-item";
import { listPlaces } from "./places";
import type { PlannedItem } from "./plan";
import { ContentError, listChannels, proposeContentPlan, waitingPlan } from "./plan";
import type { ServiceBusiness } from "./posting-service-fixture";
import {
  cleanUpServiceBusinesses,
  itemRow,
  limitsLlm,
  noSleep,
  owner,
  serviceBusiness,
} from "./posting-service-fixture";
import { runServicePostReadback } from "./posting-service-readback";
import type { ContentItemRow } from "./produce";
import { produceFromProposal } from "./produce";
import { proposePublishing } from "./publish";
import { dbPublishBackend } from "./publishing";
import { proposeShotList } from "./shotlist";

const IG = "17800000000000042";
let service: FakePostingService = fakePostingService();
let clip = "";
const before = { gate: process.env.SESSION_D_REAL_WRITES, key: process.env.ZERNIO_API_KEY };
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
  const dir = await fs.mkdtemp(join(tmpdir(), "plan-accounts-"));
  clip = join(dir, "film.mp4");
  await fs.writeFile(clip, new Uint8Array(2048));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await service.fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
}, 60_000);
beforeEach(() => {
  service = fakePostingService();
  put("SESSION_D_REAL_WRITES", "on");
  put("ZERNIO_API_KEY", FAKE_KEY);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  put("SESSION_D_REAL_WRITES", before.gate);
  put("ZERNIO_API_KEY", before.key);
  await cleanUpServiceBusinesses();
});

const draftLlm: DraftLlm = async () => ({ text: "New this week." });
const itemsOf = (p: { action: unknown }) =>
  (p.action as { detail: { items: PlannedItem[] } }).detail.items;
const count = (items: readonly PlannedItem[]) => {
  const n: Record<string, number> = {};
  for (const i of items) n[i.channel_label] = (n[i.channel_label] ?? 0) + 1;
  return n;
};
const places = (items: readonly PlannedItem[]) => new Set(items.map((i) => i.channel_id));
const plan = (b: ServiceBusiness, limitLlm: LimitLlm = limitsLlm, now = new Date()) =>
  proposeContentPlan(b.profile_id, { limitLlm, now });
const yes = (b: ServiceBusiness, proposalId: string, past = false) =>
  approveProposal({
    proposalId,
    userId: b.user_id,
    profileId: b.profile_id,
    ...(past ? { executeNotBefore: new Date(Date.now() - 3_600_000).toISOString() } : {}),
  });

/** The fixture's own plan is out of the way: each of these businesses starts with none waiting. */
async function business(opts: Parameters<typeof serviceBusiness>[1]) {
  const b = await serviceBusiness(service, opts);
  await lapse(eq(proposals.profile_id, b.profile_id));
  return b;
}
const lapse = (which: SQL) =>
  db
    .update(proposals)
    .set({ expires_at: new Date(Date.now() - 1000).toISOString() })
    .where(which);

/** Signed in through Instagram itself, as its own sign-in leaves it. */
async function signInToInstagram(b: ServiceBusiness) {
  const cred: InstagramCredential = {
    v: 1,
    access_token: "IGFakePlanToken",
    ig_user_id: IG,
    username: "harbour.example",
    scopes: [...expectedExecutionScopes(INSTAGRAM_PROVIDER)],
    issued_at: Date.now(),
    expires_at: Date.now() + 59 * 86_400_000,
  };
  await connectForExecution({
    accountId: b.account_id,
    provider: INSTAGRAM_PROVIDER,
    secret: JSON.stringify(cred),
    verify: async () => ({ granted_scopes: expectedExecutionScopes(INSTAGRAM_PROVIDER) }),
  });
}

/** graph.instagram.com for one account: a container, its publish, and the post's link. */
function fakeInstagram() {
  const posted: string[] = [];
  const captions = new Map<string, string>();
  const ok = (body: unknown) => ({ status: 200, json: async () => body, header: () => null });
  const fetch: MetaExecFetch = async (raw, init) => {
    const url = new URL(raw);
    if (url.origin !== INSTAGRAM_GRAPH_ORIGIN) throw new Error(`not Instagram: ${url.origin}`);
    const form = new URLSearchParams(typeof init.body === "string" ? init.body : "");
    const path = url.pathname.replace(/^\/v[\d.]+/, "");
    if (path === `/${IG}/content_publishing_limit`)
      return ok({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] });
    if (path === `/${IG}/media` && init.method === "POST") {
      captions.set("c1", form.get("caption") ?? "");
      return ok({ id: "c1" });
    }
    if (path === `/${IG}/media_publish`) {
      posted.push(captions.get(form.get("creation_id") ?? "") ?? "");
      return ok({ id: "m1" });
    }
    if (path === `/${IG}/media`) return ok({ data: [] });
    if (path === "/c1") return ok({ id: "c1", status_code: "FINISHED" });
    if (url.searchParams.get("fields") === "like_count,comments_count")
      return ok({ id: "m1", like_count: 7, comments_count: 2 });
    return ok({ id: "m1", permalink: "https://www.instagram.com/p/m1/" });
  };
  return { fetch, posted };
}

/** The plan, its yes, its drafts, and the film put on the first Instagram slot. */
async function filmed(b: ServiceBusiness) {
  const proposal = await plan(b);
  const items = itemsOf(proposal);
  const slots = items.filter((i) => i.channel_id === "account:instagram");
  expect(slots).toHaveLength(7);
  expect(items[0]!.channel_id).toBe("account:instagram");
  await yes(b, proposal.id);
  const made = await produceFromProposal(proposal.id, { draftLlm, limitLlm: limitsLlm });
  expect(made.items).toHaveLength(items.length);
  const slot = made.items.find(
    (i) =>
      (i.provenance as { item?: PlannedItem }).item?.channel_id === "account:instagram" &&
      i.scheduled_for === slots[0]!.date,
  ) as ContentItemRow;
  expect(slot).toMatchObject({ kind: "shot_list", channel_label: "instagram" });
  const placed = await placeMedia({
    target: slot,
    file: clip,
    source: {
      kind: "footage",
      render_id: crypto.randomUUID(),
      clips: 1,
      ai: false,
      metrics: { duration_ms: 1, bytes: 2048, output_s: 9, segments: 1 },
    },
    caption: "New this week",
    store: b.store,
    limitLlm: limitsLlm,
  });
  expect(placed.publishing.skipped).toEqual([]);
  const publish = placed.publishing.created[0]!;
  return {
    item: placed.item,
    publish,
    detail: (publish.action as { detail: Record<string, unknown> }).detail,
  };
}

describe("a web shop that posts on Instagram, the whole way", () => {
  it("by Instagram's own sign-in: planned, approved, filmed, proposed for that account, posted", async () => {
    put("ZERNIO_API_KEY", undefined);
    const b = await business({ webShopOnly: true });
    await signInToInstagram(b);
    const { item, publish, detail } = await filmed(b);
    expect(detail).toMatchObject({
      platform: "instagram",
      target: { ig_user_id: IG },
      route: "instagram_login",
    });
    // Nothing goes out on the yes to the plan.
    const instagram = fakeInstagram();
    const provider = createInstagramLoginPublish({
      fetch: instagram.fetch,
      sleep: noSleep,
      backend: dbPublishBackend({ store: b.store, provider: INSTAGRAM_PROVIDER }),
    });
    await b.run({ providers: { instagram_publish: provider } });
    expect(instagram.posted).toEqual([]);

    await yes(b, publish.id, true);
    await b.run({ providers: { instagram_publish: provider } });
    expect(instagram.posted).toHaveLength(1);
    expect(instagram.posted[0]).toContain("New this week");
    expect(await itemRow(item.id)).toMatchObject({ status: "published", platform: "instagram" });

    // The day after, its likes and comments: what this sign-in may read of a post.
    const run = await runPostReadback(new Date(), {
      accountIds: [b.account_id],
      readback: createInstagramLoginReadback({ fetch: instagram.fetch, sleep: noSleep }),
    });
    expect(run).toMatchObject({ connections: 1, ok: 1, observations: 1 });
    const snapshots = await loadPostSnapshots(b.account_id, "instagram", ["m1"]);
    expect([...snapshots.get("m1")!.values()]).toEqual([
      { views: null, reach: null, interactions: 9, shares: null },
    ]);
  }, 120_000);

  it("by the posting service: the same way, and the post's figures land where every other's do", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    const { item, publish, detail } = await filmed(b);
    expect(detail).toMatchObject({ platform: "instagram", route: "posting_service" });
    await yes(b, publish.id, true);
    await b.run();
    expect(await itemRow(item.id)).toMatchObject({ status: "published", platform: "instagram" });

    const post = service.posts.find((p) => p.externalId.includes(item.id))!;
    service.figures.set(post.id, {
      postId: post.id,
      platformPostId: `live-${post.id}`,
      syncStatus: "synced",
      lastSyncedAt: new Date().toISOString(),
      metrics: { views: 50, reach: 40, likes: 3, comments: 1, shares: 0, saves: null },
    });
    await runServicePostReadback(new Date(), {
      client: service.client,
      accountIds: [b.account_id],
    });
    const rows = await db
      .select()
      .from(metricObservations)
      .where(eq(metricObservations.connection_id, b.connected.instagram!.connection_id));
    expect(rows.find((r) => r.metric_key === "content.views.daily")?.value_num).toBeTruthy();
    // What the next drafts learn from is read for the account as for a sales channel.
    await expect(lessonsForChannel(b.profile_id, "account:instagram")).resolves.not.toThrow();
  }, 120_000);
});

describe("which places a plan covers", () => {
  it("the connected one and the one they named, and it stays no sales channel", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await owner(b.profile_id, "marketing.platforms", ["instagram", "tiktok"]);
    const sold = await listChannels(b.profile_id);
    expect(sold).toHaveLength(1);
    const proposal = await plan(b);
    expect(places(itemsOf(proposal))).toEqual(
      new Set(["account:instagram", "account:tiktok", sold[0]!.channel_id]),
    );
    const said = (proposal.scenario as { assumptions: { statement: string }[] }).assumptions;
    expect(said.map((a) => a.statement)).toEqual(
      expect.arrayContaining([
        "Connected to ScaleX: Instagram",
        "You said you post on: TikTok",
        "You sell through: your web shop",
      ]),
    );
    // No row was made for either, so nothing that counts sales channels changed.
    expect(
      await db.select().from(channels).where(eq(channels.profile_id, b.profile_id)),
    ).toHaveLength(1);
    expect(await listChannels(b.profile_id)).toEqual(sold);
  });

  it("with nothing connected and nothing named, the web shop alone", async () => {
    const b = await business({ webShopOnly: true });
    expect(places(itemsOf(await plan(b))).size).toBe(1);
  });

  it("a platform they sell on and connected is planned once, as that channel", async () => {
    const b = await business({ connect: ["instagram"] });
    const items = itemsOf(await plan(b));
    const labels = items.map((i) => `${i.channel_label} ${i.date}`);
    expect(new Set(labels).size).toBe(labels.length);
    expect([...places(items)].some((id) => id.startsWith("account:"))).toBe(false);
  });

  it("not one they ruled out, don't need, or won't try again", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await owner(b.profile_id, "marketing.platforms", ["tiktok", "youtube", "pinterest"]);
    await owner(b.profile_id, "goals.owner_boundaries", "Never on TikTok.");
    await owner(b.profile_id, "goals.do_not_repeat", "Pinterest");
    await setNeeded(b.account_id, "youtube", false);
    const never: LimitLlm = async () => ({
      text: JSON.stringify({ limits: [{ code: "no_new_platforms", quote: "Never on TikTok" }] }),
      calls: [],
    });
    const proposal = await plan(b, never);
    expect(proposal.status).toBe("pending");
    const posted = [...places(itemsOf(proposal))].filter((id) => id.startsWith("account:"));
    expect(posted).toEqual(["account:instagram"]);
    // Taken back, it is one of their places again.
    await setNeeded(b.account_id, "youtube", true);
    expect((await listPlaces(b.profile_id)).map((p) => p.channel_id)).toContain("account:youtube");
  });
});

describe("a plan that waits", () => {
  it("is where a second press and a plan to begin lead, until its last day", async () => {
    const b = await business({ webShopOnly: true });
    expect(await waitingPlan(b.profile_id)).toBeNull();
    const first = await plan(b);
    expect(await waitingPlan(b.profile_id)).toBe(first.id);
    const second = await plan(b).catch((e: unknown) => e);
    expect(second).toBeInstanceOf(ContentError);
    expect(second).toMatchObject({ status: 409, waiting: first.id });
    expect(await beginLive("posts", { profileId: b.profile_id, userId: null })).toEqual({
      href: `/proposals/${first.id}`,
    });
    await lapse(eq(proposals.id, first.id));
    expect(await waitingPlan(b.profile_id)).toBeNull();
    expect((await plan(b)).id).not.toBe(first.id);
  });

  it("made before this, is still carried out", async () => {
    const b = await business({ webShopOnly: true });
    const [sold] = await listChannels(b.profile_id);
    const old = await createProposal({
      profile_id: b.profile_id,
      module: "content",
      action: {
        kind: "content_publishing",
        summary: "A 2-week content calendar: 1 pieces across 1 channel",
        detail: {
          items: [
            {
              date: "2027-01-11",
              channel_id: sold!.channel_id,
              channel_label: "shopify_shop",
              format: "post",
              goal_id: null,
              focus: "the business itself",
              brief: "A post about the business, in the owner's voice.",
              evidence: [`channels.${sold!.channel_id}.type`],
            },
          ],
        },
      },
      scenario: {} as never,
      reversibility: { level: "easy", if_you_change_your_mind: "drafts are drafts" },
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await yes(b, old.id);
    const made = await produceFromProposal(old.id, { draftLlm, limitLlm: limitsLlm });
    expect(made.items).toHaveLength(1);
    expect(made.items[0]).toMatchObject({ kind: "post", channel_label: "shopify_shop" });
  });
});

describe("a video with no calendar", () => {
  it("is filmed for the connected account; with nothing to sell, there is nothing to film", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await expect(proposeShotList(b.profile_id, { limitLlm: limitsLlm })).rejects.toThrow(
      /no offers/,
    );
    const [offer] = await db
      .insert(offers)
      .values({ profile_id: b.profile_id, kind: "physical" })
      .returning({ id: offers.id });
    await owner(b.profile_id, `offers.${offer!.id}.name`, "Linen apron");
    const list = await proposeShotList(b.profile_id, { limitLlm: limitsLlm });
    expect((list.action as { detail: unknown }).detail).toMatchObject({
      channel_id: "account:instagram",
      channel_label: "instagram",
    });
  });
});

describe("an account that comes and goes", () => {
  it("named and never connected: a yes leaves things to film, and nothing to publish", async () => {
    const b = await business({ webShopOnly: true });
    await owner(b.profile_id, "marketing.platforms", ["tiktok"]);
    const plan = await proposeContentPlan(b.profile_id, { limitLlm: limitsLlm });
    await approveProposal({ proposalId: plan.id, userId: b.user_id, profileId: b.profile_id });
    const made = await produceFromProposal(plan.id, {
      limitLlm: limitsLlm,
      draftLlm: async () => ({ text: "Hello." }),
    });
    expect(made.publishing.created).toEqual([]);
    const slot = made.items.find((i) => i.channel_label === "tiktok")!;
    await db
      .update(contentItems)
      .set({ kind: "video", media_path: "https://x.example/v.mp4" })
      .where(eq(contentItems.id, slot.id));
    const run = await proposePublishing(b.profile_id, [slot.id], { limitLlm: limitsLlm });
    expect(run.created).toEqual([]);
    expect(run.blocks?.[slot.id]?.code).toBe("connectTikTok");
  });

  it("disconnected after the yes: the piece knows its platform and nothing is proposed for it", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    const plan = await proposeContentPlan(b.profile_id, { limitLlm: limitsLlm });
    await approveProposal({ proposalId: plan.id, userId: b.user_id, profileId: b.profile_id });
    const made = await produceFromProposal(plan.id, {
      limitLlm: limitsLlm,
      draftLlm: async () => ({ text: "Hello." }),
    });
    await db
      .update(connections)
      .set({ status: "disconnected" })
      .where(eq(connections.account_id, b.account_id));
    const slot = made.items.find((i) => i.channel_label === "instagram")!;
    await db
      .update(contentItems)
      .set({ kind: "video", media_path: "https://x.example/v.mp4" })
      .where(eq(contentItems.id, slot.id));
    const run = await proposePublishing(b.profile_id, [slot.id], { limitLlm: limitsLlm });
    expect(run.created).toEqual([]);
    expect(run.blocks?.[slot.id]?.code).toBe("connect");
    expect((await listPlaces(b.profile_id)).map((p) => p.channel_id)).not.toContain(
      "account:instagram",
    );
  });

  it("is the business's own: another one's connection is never its place", async () => {
    await business({ webShopOnly: true, connect: ["instagram"] });
    const other = await business({ webShopOnly: true });
    expect((await listPlaces(other.profile_id)).every((p) => !p.account)).toBe(true);
  });

  it("with no channels at all, a connected account is enough, and nothing at all is refused", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await db.delete(channels).where(eq(channels.profile_id, b.profile_id));
    expect(count(itemsOf(await proposeContentPlan(b.profile_id, { limitLlm: limitsLlm })))).toEqual(
      { instagram: 7 },
    );
    const none = await business({ webShopOnly: true });
    await db.delete(channels).where(eq(channels.profile_id, none.profile_id));
    await expect(proposeContentPlan(none.profile_id, { limitLlm: limitsLlm })).rejects.toThrow(
      /no plannable/,
    );
  });
});

/** A channel in the owner's own words that names two platforms. */
async function twoInOne(profileId: string) {
  const [ch] = await db
    .insert(channels)
    .values({ profile_id: profileId })
    .returning({ id: channels.id });
  await owner(profileId, `channels.${ch!.id}.type`, "social_organic");
  await owner(profileId, `channels.${ch!.id}.platform`, {
    code: "other",
    label_raw: "Insta and Facebook",
  });
  return ch!.id;
}

describe("a calendar proposed from the simulator", () => {
  const simulated = async (b: ServiceBusiness) => {
    const out = await proposeFromSimulation(
      b.profile_id,
      { kind: "content" },
      { limitLlm: limitsLlm },
    );
    const [row] = await db.select().from(proposals).where(eq(proposals.id, out.proposal!.id));
    return count(itemsOf(row!));
  };

  it("holds the posts it counted, also once a two-platform channel is told apart", async () => {
    const alone = await business({ webShopOnly: true });
    await twoInOne(alone.profile_id);
    expect(await simulated(alone)).toEqual({ "Insta and Facebook": 14, shopify_shop: 4 });
    const joined = await business({ webShopOnly: true, connect: ["instagram"] });
    await twoInOne(joined.profile_id);
    expect(await simulated(joined)).toEqual({ instagram: 14, shopify_shop: 4 });
  });

  it("is made where that channel is the only one", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await db.delete(channels).where(eq(channels.profile_id, b.profile_id));
    await twoInOne(b.profile_id);
    expect(await simulated(b)).toEqual({ instagram: 14 });
  });
});

describe("a calendar while an approved marketing plan runs", () => {
  const approve = async (b: ServiceBusiness, channel: string, per_week: number) => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const body = {
      version: 1,
      from: day(-1),
      to: day(40),
      goal: null,
      audience: null,
      offer: null,
      channels: {
        value: { main: { channel, name: "x", per_week }, second: null, leave: [] },
        because: [],
      },
      money: null,
      jobs: { get_noticed: 2, build_trust: 2, ask_for_the_sale: 2 },
      test: null,
      missing: [],
    } as unknown as MarketingPlanBody;
    await db.insert(marketingPlans).values({
      account_id: b.account_id,
      profile_id: b.profile_id,
      body,
      basis: {},
      status: "approved",
      approved_at: new Date().toISOString(),
      approved_by: b.user_id,
    });
  };
  const said = (p: { scenario: unknown }) =>
    (p.scenario as { assumptions: { statement: string }[] }).assumptions.map((a) => a.statement);

  it("keeps to its pace, and the connected account takes its share of it", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await owner(b.profile_id, "marketing.platforms", ["instagram", "tiktok", "facebook"]);
    const [sold] = await listChannels(b.profile_id);
    await approve(b, sold!.channel_id, 1);
    const proposal = await plan(b);
    expect(count(itemsOf(proposal))).toEqual({ shopify_shop: 1, instagram: 1 });
    expect(said(proposal)).toEqual(
      expect.arrayContaining([
        "It follows the marketing plan you approved: one piece a week on your web shop",
        "Some of those pieces go where you also post: Instagram",
      ]),
    );
    expect(said(proposal).join(" ")).not.toContain("TikTok");
  });

  it("is followed where its channel was told apart", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await approve(b, await twoInOne(b.profile_id), 2);
    const proposal = await plan(b);
    expect(count(itemsOf(proposal))).toEqual({ instagram: 4 });
    expect(said(proposal)).toContain(
      "It follows the marketing plan you approved: 2 pieces a week on Instagram",
    );
  });
});

describe("a note that plainly rules a platform out", () => {
  it.each([
    "Never on TikTok",
    "Please don't post on TikTok",
    "Ne posztolj TikTokra",
    "Avoid TikTok",
  ])("keeps it out of the plan, and one that says nothing of it doesn't: %s", async (ban) => {
    const b = await business({ webShopOnly: true });
    await owner(b.profile_id, "marketing.platforms", ["tiktok"]);
    await addNote({ profileId: b.profile_id, words: "We pack on Mondays", kind: "way" });
    const ids = async () => (await listPlaces(b.profile_id)).map((p) => p.channel_id);
    expect(await ids()).toContain("account:tiktok");
    await addNote({ profileId: b.profile_id, words: ban, kind: "way" });
    expect(await ids()).not.toContain("account:tiktok");
  });
});
