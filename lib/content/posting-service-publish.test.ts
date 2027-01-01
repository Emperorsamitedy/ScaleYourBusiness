// Posting to Instagram, a Facebook Page and TikTok through the posting service, end to
// end (TASKS-TEDI 144): a fake of the service and the real database. The
// global fetch is the fake too, so the app's own client is what runs when a
// path makes one by itself (the emergency stop, the daily job).
//
// What these hold, each with a passing and a failing case:
//   · the route: the business's own sign-in first, this one where there is none
//   · the proposal says before approval whether the post can come down
//   · nothing goes out unapproved, stopped, switched off or while watching
//   · one post, however often the create is tried or its answer is lost
//   · refused media, and an account signed out there: nothing up, and why
//   · link and figures come back; a post on a Page can be taken down

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  connections,
  connectorSyncs,
  contentItems,
  executions,
  metricObservations,
  proposals,
  watchActivity,
} from "../../db/schema";
import {
  connectForExecution,
  disconnectExecution,
  expectedExecutionScopes,
} from "../execution/connections";
import { executeProposal, haltExecutions, resumeExecutions } from "../execution/engine";
import {
  SERVICE_TEAM,
  TIKTOK_DAY_FULL,
  TIKTOK_PUBLIC_ONLY,
  serviceSignInEnded,
} from "../execution/providers/posting-service";
import { TIKTOK_NO_UNDO, approvedTikTokHash } from "../execution/providers/tiktok";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { FakePostingService } from "../posting-service/fake";
import { teamTroubleOver, teamTroubles } from "../posting-service/team";
import { postObservations } from "./insights";
import {
  LABEL,
  type ServiceBusiness,
  cleanUpServiceBusinesses,
  itemRow,
  limitsLlm,
  noSleep,
  serviceBusiness,
} from "./posting-service-fixture";
import {
  askedAgainLine,
  dbPostingServiceBackend,
  leftoverPostsOf,
  putBackForApproval,
  releaseServiceMedia,
  withdrawable,
} from "./posting-service-publish";
import {
  runPostingServiceDaily,
  runServicePostReadback,
  serviceFigures,
} from "./posting-service-readback";
import { SENTENCE_RUNNERS } from "../assistant/sentence-actions";
import { draftAction } from "../assistant/showing";
import { liveConnectedReader } from "../research/social-connected";
import { approveProposal } from "../proposals/service";
import {
  SERVICE_PUBLISH_UNDO,
  TIKTOK_PUBLIC,
  postingServiceAssets,
  publishReadiness,
} from "./publish";
import {
  saveTikTokSettings,
  tiktokCreatorView,
  tiktokSeen,
  tiktokViewForItem,
} from "./tiktok-publish";
import { filledIn, serviceTikTokSettings } from "./tiktok-service-settings";
import { INSTAGRAM_NO_UNDO, PAGE_SIGN_IN_GONE, withdrawItem } from "./publishing";

let service: FakePostingService = fakePostingService();
const before = { gate: process.env.SESSION_D_REAL_WRITES, key: process.env.ZERNIO_API_KEY };
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const gate = (on: boolean) => put("SESSION_D_REAL_WRITES", on ? "on" : undefined);

beforeAll(() => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await service.fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
});
beforeEach(() => {
  service = fakePostingService();
  gate(true);
  put("ZERNIO_API_KEY", FAKE_KEY);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  put("SESSION_D_REAL_WRITES", before.gate);
  put("ZERNIO_API_KEY", before.key);
  await teamTroubleOver();
  await cleanUpServiceBusinesses();
});

const creates = () => service.sent("POST", "/posts");
const connectionOf = async (id: string) =>
  (await db.select().from(connections).where(eq(connections.id, id)))[0]!;
const runOf = async (proposalId: string) =>
  (await db.select().from(executions).where(eq(executions.proposal_id, proposalId)))[0]!;
/** The sweep reads back once a run is an hour old. */
const age = (proposalId: string) =>
  db
    .update(executions)
    .set({ started_at: new Date(Date.now() - 60 * 60_000).toISOString() })
    .where(eq(executions.proposal_id, proposalId));

const carryOut = (b: ServiceBusiness, proposalId: string) =>
  executeProposal({
    proposalId,
    provider: b.provider("instagram"),
    op: "publish_ig_media",
    params: {},
    sleep: noSleep,
  });

describe("which connection a post takes (pure)", () => {
  const item = {
    kind: "video",
    status: "drafted",
    channel_label: "instagram",
    scheduled_for: "2026-12-30",
    media_path: "https://blob.test.invalid/r/a.mp4",
    publish_proposal_id: null,
  };
  const via = { instagram: "ig-service", facebook: "page-service", tiktok: "tt-service" };
  const ready = (over: Partial<Parameters<typeof publishReadiness>[0]>) =>
    publishReadiness({
      item,
      platform: "instagram",
      assets: null,
      service: via,
      zone: "Europe/Budapest",
      ...over,
    });

  it("the service where the business has no sign-in of its own", () => {
    expect(ready({})).toMatchObject({
      ok: true,
      route: "posting_service",
      target: { ig_user_id: "ig-service" },
    });
    expect(ready({ platform: "facebook" })).toMatchObject({
      ok: true,
      route: "posting_service",
      target: { page_id: "page-service" },
    });
    expect(ready({ platform: "tiktok" })).toEqual({
      ok: true,
      platform: "tiktok",
      route: "posting_service",
      target: { open_id: "tt-service" },
    });
  });

  it("the business's own Meta or Instagram sign-in comes first, never both", () => {
    const own = ready({ assets: { page_id: "own-page", ig_user_id: "own-ig" } });
    expect(own).toMatchObject({ ok: true, target: { ig_user_id: "own-ig" } });
    expect(own).not.toHaveProperty("route");
    expect(ready({ instagramLogin: { ig_user_id: "own-login" } })).toMatchObject({
      route: "instagram_login",
      target: { ig_user_id: "own-login" },
    });
    const tiktok = ready({ platform: "tiktok", tiktok: { open_id: "own-tt" } });
    expect(tiktok).toEqual({ ok: true, platform: "tiktok", target: { open_id: "own-tt" } });
    // A Page of its own without an Instagram behind it: the Page stays, Instagram goes this way.
    const pageOnly = { page_id: "own-page", ig_user_id: null };
    expect(ready({ assets: pageOnly })).toMatchObject({ route: "posting_service" });
    expect(ready({ assets: pageOnly, platform: "facebook" })).not.toHaveProperty("route");
  });

  it("neither: it asks to connect, as it always did", () => {
    expect(ready({ service: null })).toMatchObject({ ok: false });
    expect(ready({ service: { instagram: null, facebook: "p", tiktok: null } })).toMatchObject({
      ok: false,
    });
    expect(ready({ platform: "tiktok", service: { ...via, tiktok: null } })).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/TikTok/),
    });
  });

  it("without the service's key there is no such route, connected or not", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    expect(await postingServiceAssets(b.account_id)).toEqual({
      instagram: "17841400000000001",
      facebook: null,
      tiktok: null,
    });
    put("ZERNIO_API_KEY", undefined);
    expect(await postingServiceAssets(b.account_id)).toBeNull();
  });
});

describe("the proposal", () => {
  it("says before approval that an Instagram post can't be taken down, and a Page's can be asked down", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram", "facebook"] });
    const ig = (await b.propose((await b.draft("instagram")).id)).created[0]!;
    expect(ig.reversibility).toEqual({
      level: "hard",
      if_you_change_your_mind: SERVICE_PUBLISH_UNDO.instagram,
    });
    expect(ig.action).toMatchObject({
      detail: {
        platform: "instagram",
        route: "posting_service",
        is_aigc: true,
        // The queue reads this: "Irreversible", not "Reversible · hard to undo".
        irreversible: true,
      },
    });
    const fb = (await b.propose((await b.draft("facebook")).id)).created[0]!;
    expect(fb.reversibility).toEqual({
      level: "moderate",
      if_you_change_your_mind: SERVICE_PUBLISH_UNDO.facebook,
    });
    expect((fb.action as { detail: object }).detail).not.toHaveProperty("irreversible");
    expect(service.calls).toHaveLength(0);
  });
});

describe("through the engine", () => {
  it("one approved video goes out once, as approved, with its link; a second run sends nothing", async () => {
    service.state.legs = [{ status: "pending" }, { status: "processing" }, { status: "published" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    const approvedMedia = (await itemRow(item_id)).media_path;
    await b.run();
    const row = await itemRow(item_id);
    const post = service.posts[0]!;
    expect(row).toMatchObject({
      status: "published",
      platform: "instagram",
      platform_post_id: `live-${post.id}`,
      platform_url: `https://www.instagram.com/p/${post.id}`,
    });
    expect(creates()).toHaveLength(1);
    expect(creates()[0]!.body).toMatchObject({
      content: `The soup is back.\n\n${LABEL}`,
      mediaItems: [{ type: "video", url: approvedMedia }],
      platforms: [
        {
          platform: "instagram",
          accountId: b.connected.instagram!.account.id,
          platformOptions: { isAiGenerated: true },
        },
      ],
      publishNow: true,
    });
    const lines = await db
      .select({ detail: watchActivity.detail })
      .from(watchActivity)
      .where(eq(watchActivity.profile_id, b.profile_id));
    expect(lines.map((l) => l.detail)).toContain("Published 'Autumn menu' to Instagram.");
    await b.run();
    expect(creates()).toHaveLength(1);
    // Kept a day so the platform can still read it, then released.
    expect(row.media_path).toBe(approvedMedia);
    await releaseServiceMedia({ now: new Date(Date.now() + 25 * 3_600_000), store: b.store });
    expect((await itemRow(item_id)).media_path).toBeNull();
    await expect(
      withdrawItem({ itemId: item_id, profileId: b.profile_id, userId: b.user_id }),
    ).rejects.toThrow();
    expect(service.sent("POST", /platform-deletions/)).toHaveLength(0);
  });

  it("own footage goes out without the AI label, a picture and plain words go to a Page", async () => {
    const b = await serviceBusiness(service, { connect: ["facebook"] });
    await b.approved("facebook", { generated: false });
    await b.approved("facebook", { media: "png" });
    await b.approved("facebook", { media: null });
    await b.run();
    const sent = creates().map((c) => c.body as Record<string, unknown>);
    expect(sent).toHaveLength(3);
    const label = (x: Record<string, unknown>) =>
      (x["platforms"] as { platformOptions: { isAiGenerated: boolean } }[])[0]!.platformOptions
        .isAiGenerated;
    const kindOf = (x: Record<string, unknown>) =>
      (x["mediaItems"] as { type: string }[] | undefined)?.[0]?.type ?? "words";
    expect(Object.fromEntries(sent.map((x) => [kindOf(x), label(x)]))).toEqual({
      video: false,
      image: true,
      words: false,
    });
  });

  it("a post nobody approved is refused, and changed words after approval are too", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const item = await b.draft("instagram");
    const proposal = (await b.propose(item.id)).created[0]!;
    await expect(carryOut(b, proposal.id)).rejects.toMatchObject({ code: "not_approved" });
    await b.run();
    expect(creates()).toHaveLength(0);

    const changed = await b.approved("instagram");
    await db
      .update(contentItems)
      .set({ body: `Another soup.\n\n${LABEL}` })
      .where(eq(contentItems.id, changed.item_id));
    await b.run();
    expect(creates()).toHaveLength(0);
    expect((await itemRow(changed.item_id)).status).not.toBe("published");
  });

  it("with the switch for real writes off, it is refused by name and the service isn't asked", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    gate(false);
    const summary = await b.run();
    expect(summary.outcomes.map((o) => o.result)).toContain("refused");
    expect(service.calls).toHaveLength(0);
    expect((await itemRow(item_id)).status).toBe("queued");
  });

  it("while ScaleX is only watching, nothing goes out", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"], mode: "watching" });
    const { item_id, proposal_id } = await b.approved("instagram");
    await b.run();
    await expect(carryOut(b, proposal_id)).rejects.toMatchObject({ code: "watching" });
    expect((await itemRow(item_id)).status).toBe("queued");
    expect(creates()).toHaveLength(0);
  });

  it("the stop: nothing goes out, and one waiting at the service is taken back there", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const first = await b.approved("instagram");
    await haltExecutions({ accountId: b.account_id, userId: b.user_id, reason: "test" });
    await b.run();
    expect(creates()).toHaveLength(0);
    await resumeExecutions(b.account_id, b.user_id);

    // Accepted there and not live yet when the stop is pressed.
    service.state.legs = [{ status: "pending" }];
    await b.run();
    expect((await itemRow(first.item_id)).status).toBe("publishing");
    await age(first.proposal_id);
    await haltExecutions({ accountId: b.account_id, userId: b.user_id, reason: "test" });
    const row = await itemRow(first.item_id);
    expect(service.posts[0]!.gone).toBe(true);
    expect(row.status).toBe("failed");
    expect(row.last_error).toMatch(/took this back before it went out/);
    // It doesn't come back by itself: what was taken back needs a new plan.
    await resumeExecutions(b.account_id, b.user_id);
    await b.run();
    expect(creates()).toHaveLength(1);
  });
});

describe("the stop, and the account, at the last moment", () => {
  it("one that has left for Instagram by the time of the stop is left alone and read back", async () => {
    service.state.legs = [{ status: "pending" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id, proposal_id } = await b.approved("instagram");
    await b.run();
    await age(proposal_id);
    // The first read says it waits; the next says it is on its way.
    service.posts[0]!.next = [{ status: "pending" }, { status: "processing" }];
    await haltExecutions({ accountId: b.account_id, userId: b.user_id, reason: "test" });
    expect(service.sent("DELETE", /posts/)).toHaveLength(0);
    expect((await itemRow(item_id)).status).toBe("publishing");
    service.posts[0]!.leg = { status: "published" };
    await b.run();
    expect((await itemRow(item_id)).status).toBe("published");
    expect(creates()).toHaveLength(1);
    await resumeExecutions(b.account_id, b.user_id);
  });

  it("the same id at the service with another account behind it takes nothing", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    b.connected.instagram!.account.platformUserId = "17841400000000777";
    await b.run();
    expect(creates()).toHaveLength(0);
    expect((await itemRow(item_id)).last_error).toMatch(/a different Instagram account/);
  });

  it("another business's approval finds neither the item nor the account", async () => {
    const mine = await serviceBusiness(service, { connect: ["instagram"] });
    const other = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await mine.approved("instagram");
    const refusal = await other.provider("instagram").preflight!(
      "publish_ig_media",
      { item_id, platform: "instagram", target: { ig_user_id: "17841400000000001" } },
      { profile_id: other.profile_id, account_id: other.account_id },
    );
    expect(refusal).toMatchObject({ code: "refused" });
    expect(service.calls).toHaveLength(0);
  });
});

describe("one post, never two", () => {
  it("a lost answer: the same request again under the same key, and one post there", async () => {
    service.state.creates = ["lost", "ok"];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    await b.run();
    expect(creates()).toHaveLength(2);
    expect(new Set(creates().map((c) => c.headers["idempotency-key"])).size).toBe(1);
    expect(service.posts).toHaveLength(1);
    expect((await itemRow(item_id)).status).toBe("published");
  });

  it("no answer at all, though the post was made: it is found by ScaleX's own id, not sent again", async () => {
    service.state.creates = ["lost", "lost", "lost"];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    await b.run();
    expect(service.posts).toHaveLength(1);
    expect(service.sent("GET", "/posts").length).toBeGreaterThan(0);
    expect((await itemRow(item_id)).status).toBe("published");
  });

  it("a lost answer and then a refusal: looked up, because the first may be up", async () => {
    service.state.creates = ["lost", { status: 422, code: "invalid_request" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    await b.run();
    expect(service.posts).toHaveLength(1);
    expect((await itemRow(item_id)).status).toBe("published");
  });

  it("never arrived: it says it can't tell yet, sends nothing more, and says so once it can", async () => {
    service.state.creates = ["dropped", "dropped", "dropped"];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id, proposal_id } = await b.approved("instagram");
    await b.run();
    expect((await itemRow(item_id)).status).toBe("publishing");
    expect(creates()).toHaveLength(3);
    await age(proposal_id);
    const later = () => new Date(Date.now() + 30 * 60_000);
    await b.run({
      providers: { instagram_service: b.provider("instagram", later) },
    });
    const row = await itemRow(item_id);
    expect(row.status).toBe("failed");
    expect(row.last_error).toMatch(/Nothing was published/);
    expect(creates()).toHaveLength(3);
  });

  it("still going at the end of a run: the next one reads it, and posts nothing", async () => {
    service.state.legs = [{ status: "processing" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id, proposal_id } = await b.approved("instagram");
    await b.run();
    expect((await itemRow(item_id)).status).toBe("publishing");
    service.posts[0]!.leg = { status: "published" };
    await age(proposal_id);
    await b.run();
    expect((await itemRow(item_id)).status).toBe("published");
    expect(creates()).toHaveLength(1);
  });
});

describe("refused", () => {
  it("media the platform doesn't take: nothing is up, it is off the service, and the reason is said", async () => {
    service.state.legs = [{ status: "failed", category: "user_content" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    await b.run();
    const row = await itemRow(item_id);
    expect(row.status).toBe("failed");
    expect(row.last_error).toMatch(/Instagram/);
    expect(service.posts[0]!.gone).toBe(true);
    await b.run();
    expect(creates()).toHaveLength(1);
  });

  it("signed out at the service: the connection pauses and the post waits for a new sign-in", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    const { account, connection_id } = b.connected.instagram!;
    account.needsReconnection = true;
    await b.run();
    expect(creates()).toHaveLength(0);
    expect(await connectionOf(connection_id)).toMatchObject({
      status: "paused",
      last_error: serviceSignInEnded("instagram"),
    });
    expect((await itemRow(item_id)).paused_connection_id).toBe(connection_id);
  });

  it("signed out between the check and the post: taken back, held for the sign-in, not lost", async () => {
    service.state.legs = [{ status: "failed", category: "auth_expired" }];
    const b = await serviceBusiness(service, { connect: ["facebook"] });
    const { item_id, proposal_id } = await b.approved("facebook");
    await b.run();
    expect(service.posts[0]!.gone).toBe(true);
    expect((await connectionOf(b.connected.facebook!.connection_id)).status).toBe("paused");
    expect(await runOf(proposal_id)).toMatchObject({ status: "failed", held_for: "reconnect" });
    expect((await itemRow(item_id)).paused_connection_id).not.toBeNull();
  });

  it("the team's bill is never the customer's problem: the post waits and goes out later", async () => {
    service.state.creates = [{ status: 402, code: "payment_required" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id, proposal_id } = await b.approved("instagram");
    await b.run();
    const row = await itemRow(item_id);
    expect(row.status).toBe("queued");
    expect(row.last_error).toBe(SERVICE_TEAM);
    expect(row.last_error).not.toMatch(/pay|bill|key|plan/i);
    // It says ScaleX has been told, so the team's page has it.
    expect((await teamTroubles()).map((t) => t.trouble)).toEqual(["billing"]);
    expect((await runOf(proposal_id)).held_for).toBe("remaining");
  });
});

describe("taking a post down", () => {
  it("a Page's post: Facebook is asked, and the item says it is down only when it is", async () => {
    const b = await serviceBusiness(service, { connect: ["facebook"] });
    const { item_id } = await b.approved("facebook");
    await b.run();
    const withdraw = () =>
      withdrawItem({
        itemId: item_id,
        profileId: b.profile_id,
        userId: b.user_id,
        provider: b.provider("facebook"),
      });
    service.state.takeDown = "failed";
    await withdraw().catch(() => undefined);
    expect((await itemRow(item_id)).status).toBe("published");
    service.state.takeDown = "succeeded";
    await withdraw();
    expect((await itemRow(item_id)).status).toBe("withdrawn");
    expect(service.sent("POST", /platform-deletions/).at(-1)!.body).toEqual({
      platform: "facebook",
      accountId: b.connected.facebook!.account.id,
    });
  });

  it("after its sign-in was disconnected: it says to delete it on the Page, and nobody is asked", async () => {
    const b = await serviceBusiness(service, { connect: ["facebook"] });
    const { item_id } = await b.approved("facebook");
    await b.run();
    await disconnectExecution(b.account_id, b.connected.facebook!.connection_id);
    await expect(
      withdrawItem({
        itemId: item_id,
        profileId: b.profile_id,
        userId: b.user_id,
        provider: b.provider("facebook"),
      }),
    ).rejects.toThrow(PAGE_SIGN_IN_GONE);
    expect(service.sent("POST", /platform-deletions/)).toHaveLength(0);
    expect((await itemRow(item_id)).status).toBe("published");
  });
});

describe("where nothing can be taken down", () => {
  it("Instagram's says where to delete it, and nobody is asked", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram", "facebook"] });
    const ig = await b.approved("instagram");
    const fb = await b.approved("facebook");
    await b.run();
    const calls = service.calls.length;
    await expect(
      withdrawItem({
        itemId: ig.item_id,
        profileId: b.profile_id,
        userId: b.user_id,
        provider: b.provider("instagram"),
      }),
    ).rejects.toThrow(INSTAGRAM_NO_UNDO);
    expect(service.calls).toHaveLength(calls);
    expect((await itemRow(ig.item_id)).status).toBe("published");
    // What the screen offers Withdraw for: the Page's post only.
    expect(await withdrawable(b.profile_id)).toEqual(new Set([fb.item_id]));
  });
});

describe("TikTok", () => {
  const settingsOf = async (id: string) => (await itemRow(id)).tiktok_settings;
  const choose = (b: ServiceBusiness, itemId: string, input: Record<string, unknown>) =>
    saveTikTokSettings({
      profileId: b.profile_id,
      accountId: b.account_id,
      itemId,
      input: { privacy_level: "PUBLIC_TO_EVERYONE", ...input },
      service: service.client,
    });

  it("the proposal says everyone can see it and that it can't be taken down", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const item = await b.draft("tiktok");
    const p = (await b.propose(item.id)).created[0]!;
    expect(p.reversibility).toEqual({
      level: "hard",
      if_you_change_your_mind: SERVICE_PUBLISH_UNDO.tiktok,
    });
    expect(p.action).toMatchObject({
      detail: {
        platform: "tiktok",
        route: "posting_service",
        irreversible: true,
        audience: "everyone",
        tiktok: {
          privacy_level: "PUBLIC_TO_EVERYONE",
          allow_comment: false,
          allow_duet: false,
          allow_stitch: false,
          brand_organic: true,
        },
      },
    });
    expect(JSON.stringify(p.scenario)).toContain(TIKTOK_PUBLIC);
    expect(filledIn(await settingsOf(item.id))).toBe(true);
    // An Instagram proposal says nothing of the kind.
    await b.connect("instagram");
    const ig = (await b.propose((await b.draft("instagram")).id)).created[0]!;
    expect(JSON.stringify([ig.scenario, ig.action])).not.toMatch(/everyone/i);
    expect(service.calls).toHaveLength(0);
  });

  it("what the owner chose on Content goes out, and a switched-off duet can't be chosen", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    service.state.limits = { allow_comment: true, allow_duet: false, allow_stitch: true };
    const item = await b.draft("tiktok");
    const p = (await b.propose(item.id)).created[0]!;
    expect(await tiktokCreatorView(b.account_id, { service: service.client })).toMatchObject({
      nickname: "Corner shop",
      privacy_options: ["PUBLIC_TO_EVERYONE"],
      audited: true,
      duet_disabled: true,
      through: "posting_service",
    });
    await expect(choose(b, item.id, { privacy_level: "SELF_ONLY" })).rejects.toThrow();
    await choose(b, item.id, { allow_comment: true, allow_duet: true });
    expect(filledIn(await settingsOf(item.id))).toBe(false);
    await approveProposal({
      proposalId: p.id,
      userId: b.user_id,
      profileId: b.profile_id,
      executeNotBefore: new Date(Date.now() - 3_600_000).toISOString(),
    });
    await b.run();
    expect((await itemRow(item.id)).status).toBe("published");
    expect(creates()[0]!.body).toMatchObject({
      platforms: [
        {
          platformOptions: {
            allowComment: true,
            allowDuet: false,
            allowStitch: false,
            commercialContentType: "none",
          },
        },
      ],
    });
  });

  it("a yes covers what the card showed: the settings as they are now, and nothing else", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok", "instagram"] });
    const item = await b.draft("tiktok");
    const p = (await b.propose(item.id)).created[0]!;
    const seen = async () => (await tiktokSeen(b.profile_id, [p]))[p.id]!;
    const first = await seen();
    expect(first).toMatchObject({
      item_id: item.id,
      settings: { allow_comment: false, brand_organic: true },
    });
    const yes = (with_: string | null) =>
      approveProposal({
        proposalId: p.id,
        userId: b.user_id,
        profileId: b.profile_id,
        seen: with_,
      });
    // Comments turned on after the card was drawn: the card's yes isn't for that.
    await choose(b, item.id, { allow_comment: true, brand_organic: true });
    const now = await seen();
    expect(now.settings.allow_comment).toBe(true);
    for (const stale of [first.sha256, null]) {
      await expect(yes(stale)).rejects.toMatchObject({ status: 409, key: "tiktok.changed" });
    }
    expect((await itemRow(item.id)).status).toBe("drafted");
    expect((await yes(now.sha256)).status).toBe("approved");
    expect((await itemRow(item.id)).publish_approved_sha256).toBe(now.sha256);
    // Every other post has nothing of the kind, and its yes needs none.
    const ig = (await b.propose((await b.draft("instagram")).id)).created[0]!;
    expect(await tiktokSeen(b.profile_id, [ig])).toEqual({});
    const igYes = { proposalId: ig.id, userId: b.user_id, profileId: b.profile_id, seen: null };
    expect((await approveProposal(igYes)).status).toBe("approved");
  });

  it("Lex shows the same settings and music terms with the words", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok", "instagram"] });
    await b.draft("tiktok");
    const ctx = {
      profileId: b.profile_id,
      accountId: b.account_id,
      text: "Publish the autumn menu video",
      role: "owner" as const,
      userId: b.user_id,
      onWord: true,
      showFirst: false,
      locale: "en" as const,
      now: new Date(),
      limitLlm: limitsLlm,
    };
    const run = await SENTENCE_RUNNERS.publish_post(ctx);
    expect(run.created).toHaveLength(1);
    const said = (run.show ?? []).join("\n");
    expect(said).toContain("The soup is back.");
    expect(said).toContain("Comments off, duets off, stitches off.");
    expect(said).toContain("Music Usage Confirmation");
    const drafted = async (proposal: (typeof run.created)[number]) =>
      (await draftAction("publish_post", { profileId: b.profile_id, proposal } as never))!.draft;
    const draft = await drafted(run.created[0]!);
    expect(draft.exact!.tiktok).toMatchObject({ allow_comment: false, brand_organic: true });
    const ig = (await b.propose((await b.draft("instagram")).id)).created[0]!;
    expect((await drafted(ig)).exact).not.toHaveProperty("tiktok");
  });

  it("an own sign-in added later doesn't change the choices of a post that waits", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const item = await b.draft("tiktok");
    await b.propose(item.id);
    await connectForExecution({
      accountId: b.account_id,
      provider: "tiktok_publish",
      secret: JSON.stringify({
        v: 1,
        open_id: "own-open-id",
        access_token: "t",
        refresh_token: "r",
        access_expires_at: Date.now() + 3_600_000,
        refresh_expires_at: Date.now() + 86_400_000,
        scopes: ["video.publish"],
        username: "corner_shop",
        nickname: "Corner shop",
      }),
      verify: async () => ({ granted_scopes: expectedExecutionScopes("tiktok_publish") }),
    });
    const own = vi.fn(async () => {
      throw new Error("the own sign-in is not asked");
    });
    const calls = { creatorInfo: own, fresh: own } as never;
    const args = { profileId: b.profile_id, accountId: b.account_id, itemId: item.id };
    expect(await tiktokViewForItem({ ...args, calls, service: service.client })).toMatchObject({
      through: "posting_service",
      privacy_options: ["PUBLIC_TO_EVERYONE"],
    });
    await saveTikTokSettings({
      ...args,
      input: { privacy_level: "PUBLIC_TO_EVERYONE", allow_comment: true },
      calls,
      service: service.client,
    });
    expect(own).not.toHaveBeenCalled();
    await expect(
      tiktokViewForItem({ ...args, itemId: crypto.randomUUID(), service: service.client }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("one approved video goes out once, labelled; its link comes later; it can't be taken down", async () => {
    service.state.legs = [{ status: "pending" }, { status: "published", noUrl: true }];
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const { item_id } = await b.approved("tiktok");
    await b.run();
    await b.run();
    expect(creates()).toHaveLength(1);
    expect(creates()[0]!.body).toMatchObject({
      content: `The soup is back.\n\n${LABEL}`,
      platforms: [
        {
          platform: "tiktok",
          accountId: b.connected.tiktok!.account.id,
          platformOptions: { privacyLevel: "PUBLIC_TO_EVERYONE", videoMadeWithAi: true },
        },
      ],
    });
    expect(await itemRow(item_id)).toMatchObject({
      status: "published",
      platform: "tiktok",
      platform_url: null,
    });
    const logged = await db
      .select({ detail: watchActivity.detail })
      .from(watchActivity)
      .where(eq(watchActivity.profile_id, b.profile_id));
    expect(logged.some((l) => l.detail.startsWith("TikTok took '"))).toBe(true);
    expect(logged.some((l) => l.detail.startsWith("Published '"))).toBe(false);
    const post = service.posts[0]!;
    post.leg = { status: "published" };
    service.figures.set(post.id, {
      postId: post.id,
      platformPostId: `live-${post.id}`,
      syncStatus: "synced",
      lastSyncedAt: "2026-12-27T21:00:00.000Z",
      metrics: { views: 300, reach: 0, likes: 7, comments: 2, shares: 1, saves: 0 },
    });
    await runServicePostReadback(new Date(), {
      client: service.client,
      accountIds: [b.account_id],
    });
    expect((await itemRow(item_id)).platform_url).toBe(`https://www.tiktok.com/p/${post.id}`);
    const rows = await db
      .select()
      .from(metricObservations)
      .where(eq(metricObservations.connection_id, b.connected.tiktok!.connection_id));
    expect(Object.fromEntries(rows.map((r) => [r.metric_key, Number(r.value_num)]))).toEqual({
      "content.views.daily": 300,
      "content.interactions.daily": 10,
    });
    const calls = service.calls.length;
    await expect(
      withdrawItem({
        itemId: item_id,
        profileId: b.profile_id,
        userId: b.user_id,
        provider: b.provider("tiktok"),
      }),
    ).rejects.toThrow(TIKTOK_NO_UNDO);
    expect(service.calls).toHaveLength(calls);
    expect(await withdrawable(b.profile_id)).toEqual(new Set());
  });

  it("the business's own footage isn't labelled as AI", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    await b.approved("tiktok", { generated: false });
    await b.run();
    expect(creates()[0]!.body).toMatchObject({
      platforms: [{ platformOptions: { videoMadeWithAi: false } }],
    });
  });

  it("the day's room used up: it waits, says so, and goes out without a second post", async () => {
    service.state.legs = [{ status: "pending", deferral: "tiktok_daily_cap" }];
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const { item_id, proposal_id } = await b.approved("tiktok");
    await b.run();
    const waits = await itemRow(item_id);
    expect(waits.status).toBe("publishing");
    expect([waits.last_error, (await runOf(proposal_id)).error].join()).toContain(TIKTOK_DAY_FULL);
    service.posts[0]!.leg = { status: "published" };
    await age(proposal_id);
    await b.run();
    expect((await itemRow(item_id)).status).toBe("published");
    expect(creates()).toHaveLength(1);
  });

  it("the stop takes back one that waits for room", async () => {
    service.state.legs = [{ status: "pending", deferral: "tiktok_daily_cap" }];
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    await b.approved("tiktok");
    await b.run();
    await haltExecutions({ accountId: b.account_id, userId: b.user_id, reason: "test" });
    expect(service.posts[0]!.gone).toBe(true);
    await resumeExecutions(b.account_id, b.user_id);
  });

  it("not approved, changed after approval, or set to fewer people: nothing goes out", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const open = (await b.propose((await b.draft("tiktok")).id)).created[0]!;
    await executeProposal({
      proposalId: open.id,
      provider: b.provider("tiktok"),
      op: "publish_tiktok_video",
      params: {},
      sleep: noSleep,
    }).catch(() => undefined);
    const { item_id } = await b.approved("tiktok");
    await db
      .update(contentItems)
      .set({
        tiktok_settings: {
          privacy_level: "SELF_ONLY",
          allow_comment: false,
          allow_duet: false,
          allow_stitch: false,
          brand_organic: true,
        },
      })
      .where(eq(contentItems.id, item_id));
    await b.run();
    expect((await itemRow(item_id)).status).not.toBe("published");
    expect(creates()).toHaveLength(0);
  });

  it("approved for fewer people: it is never widened, and the owner is told what to do", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const { item_id, proposal_id } = await b.approved("tiktok");
    const tiktok_settings = {
      privacy_level: "SELF_ONLY",
      allow_comment: false,
      allow_duet: false,
      allow_stitch: false,
      brand_organic: true,
    };
    const publish_approved_sha256 = approvedTikTokHash({
      ...(await itemRow(item_id)),
      tiktok_settings,
    });
    await db
      .update(contentItems)
      .set({ tiktok_settings, publish_approved_sha256 })
      .where(eq(contentItems.id, item_id));
    await b.run();
    const said = [(await itemRow(item_id)).last_error, (await runOf(proposal_id))?.error].join();
    expect(said).toContain(TIKTOK_PUBLIC_ONLY);
    expect(creates()).toHaveLength(0);
  });

  it("put back for approval by its account, like the others", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const { item_id } = await b.approved("tiktok");
    const back = (keep?: string) =>
      putBackForApproval({
        accountId: b.account_id,
        platform: "tiktok",
        ...(keep === undefined ? {} : { keep }),
      });
    expect(await leftoverPostsOf(b.account_id, "tiktok")).toEqual({ waiting: 1, can_come_down: 0 });
    expect(await back(b.connected.tiktok!.account.platformUserId)).toBe(0);
    expect(await back()).toBe(1);
    expect((await itemRow(item_id)).status).toBe("drafted");
    await b.run();
    expect(creates()).toHaveLength(0);
  });

  it("is counted as connected for posting when the profiles are looked at", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const read = await liveConnectedReader(b.account_id, new Date());
    expect(read.posting).toEqual(["tiktok"]);
    const none = await serviceBusiness(service);
    expect((await liveConnectedReader(none.account_id, new Date())).posting ?? []).toEqual([]);
  });

  it("a picture can't go: TikTok takes videos", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    const out = await b.propose((await b.draft("tiktok", { media: "jpg" })).id);
    expect(out.created).toHaveLength(0);
  });

  it("settings filled in here are never taken for a choice (pure)", () => {
    const chosen = { privacy_level: "SELF_ONLY", allow_comment: true };
    expect(serviceTikTokSettings(null)).toMatchObject({ filled: true, allow_comment: false });
    expect(serviceTikTokSettings(chosen)).toMatchObject({
      privacy_level: "PUBLIC_TO_EVERYONE",
      allow_comment: true,
      brand_organic: false,
    });
    expect(filledIn(serviceTikTokSettings(chosen))).toBe(false);
    expect(filledIn(serviceTikTokSettings(serviceTikTokSettings(null)))).toBe(true);
  });
});

describe("approved for a sign-in posts no longer take", () => {
  it("is a draft again, its approval ended, and the log says so", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id, proposal_id } = await b.approved("instagram");
    const offered = await b.draft("instagram");
    const open = (await b.propose(offered.id)).created[0]!;
    expect(await leftoverPostsOf(b.account_id, "instagram")).toEqual({
      waiting: 1,
      can_come_down: 0,
    });
    // Only what the owner had approved is counted; the one never decided goes without a word.
    expect(await putBackForApproval({ accountId: b.account_id, platform: "instagram" })).toBe(1);
    for (const id of [item_id, offered.id]) {
      expect(await itemRow(id)).toMatchObject({
        status: "drafted",
        publish_proposal_id: null,
        publish_approved_sha256: null,
        paused_connection_id: null,
      });
    }
    for (const id of [proposal_id, open.id]) {
      const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
      expect(row!.status).toBe("expired");
    }
    const [line] = await db
      .select()
      .from(watchActivity)
      .where(eq(watchActivity.profile_id, b.profile_id));
    expect(line).toMatchObject({
      kind: "publish_asked_again",
      detail: askedAgainLine("instagram", 1),
    });
    await b.run();
    expect(creates()).toHaveLength(0);
  });

  it("another platform's, the same account's, and one that may be live are left alone", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram", "facebook"] });
    const fb = await b.approved("facebook");
    const ig = await b.approved("instagram");
    const put = (keep?: string) =>
      putBackForApproval({
        accountId: b.account_id,
        platform: "instagram",
        ...(keep === undefined ? {} : { keep }),
      });
    expect(await put(b.connected.instagram!.account.platformUserId)).toBe(0);
    await db
      .update(contentItems)
      .set({ status: "publishing" })
      .where(eq(contentItems.id, ig.item_id));
    expect(await put()).toBe(0);
    expect((await itemRow(ig.item_id)).status).toBe("publishing");
    expect((await itemRow(fb.item_id)).status).toBe("queued");
  });

  it("a run that had read it as approved can't send it once it is put back", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const gone = await b.approved("instagram");
    const claim = (id: string) =>
      dbPostingServiceBackend({ store: b.store }).claim(id, null, "instagram", {
        started_at: new Date().toISOString(),
        caption_sha256: "x",
      });
    await putBackForApproval({ accountId: b.account_id, platform: "instagram" });
    expect(await claim(gone.item_id)).toBe(false);
    expect((await itemRow(gone.item_id)).status).toBe("drafted");
    const stands = await b.approved("instagram");
    expect(await claim(stands.item_id)).toBe(true);
  });

  it("its line has one form for one post and one for more", () => {
    expect(askedAgainLine("facebook", 1)).toMatch(/^1 post for Facebook needs approving again/);
    expect(askedAgainLine("facebook", 4)).toMatch(/^4 posts for Facebook need approving again/);
  });
});

describe("the figures", () => {
  it("in ScaleX's own terms, with what isn't reported left out (pure)", () => {
    expect(
      serviceFigures("instagram", { views: 90, reach: 60, likes: 5, comments: 1, shares: 2 }),
    ).toEqual({ views: 90, reach: 60, interactions: 8, shares: 2 });
    expect(serviceFigures("facebook", { views: 9, likes: 3, shares: 4 })).toEqual({
      views: 9,
      reach: null,
      interactions: 3,
      shares: null,
    });
    expect(serviceFigures("instagram", {}).interactions).toBeNull();
    // TikTok's reach reads 0 for a day or two: not a figure yet.
    expect(
      serviceFigures("tiktok", { views: 9, reach: 0, likes: 3, comments: 1, shares: 4 }),
    ).toEqual({ views: 9, reach: null, interactions: 8, shares: null });
  });

  it("land where every other post's do, dated when they were read; one not read writes nothing", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const one = await b.approved("instagram");
    const two = await b.approved("instagram");
    await b.run();
    const [p1, p2] = [one, two].map(({ item_id }) =>
      service.posts.find((p) => p.externalId.includes(item_id))!,
    );
    service.figures.set(p1!.id, {
      postId: p1!.id,
      platformPostId: `live-${p1!.id}`,
      syncStatus: "synced",
      lastSyncedAt: "2026-12-27T21:00:00.000Z",
      metrics: { views: 120, reach: 80, likes: 7, comments: 2, shares: 1, saves: null },
    });
    service.figures.set(p2!.id, { postId: p2!.id, syncStatus: "pending", metrics: { views: 0 } });
    const summary = await runServicePostReadback(new Date(), {
      client: service.client,
      accountIds: [b.account_id],
    });
    expect(summary).toMatchObject({ connections: 1, ok: 1, failed: 0, observations: 4 });
    const rows = await db
      .select()
      .from(metricObservations)
      .where(eq(metricObservations.connection_id, b.connected.instagram!.connection_id));
    expect(Object.fromEntries(rows.map((r) => [r.metric_key, Number(r.value_num)]))).toEqual({
      "content.views.daily": 120,
      "content.reach.daily": 80,
      "content.interactions.daily": 10,
      "content.shares.daily": 1,
    });
    const like = postObservations(
      { platform: "instagram", platform_post_id: `live-${p1!.id}` },
      { views: 1, reach: null, interactions: null, shares: null },
      "2026-12-27",
      "2026-12-27T21:00:00.000Z",
    )[0]!;
    expect(rows.every((r) => r.period_date === "2026-12-27")).toBe(true);
    expect(rows[0]!.dimensions).toEqual(like.dimensions);
    const [sync] = await db
      .select()
      .from(connectorSyncs)
      .where(eq(connectorSyncs.connection_id, b.connected.instagram!.connection_id));
    expect(sync).toMatchObject({ kind: "readback", ok: true });
  });

  it("a link that can't be read costs no figures", async () => {
    service.state.legs = [{ status: "published", noUrl: true }];
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    await b.approved("tiktok");
    await b.run();
    const post = service.posts[0]!;
    service.figures.set(post.id, {
      postId: post.id,
      platformPostId: `live-${post.id}`,
      syncStatus: "synced",
      lastSyncedAt: "2026-12-27T21:00:00.000Z",
      metrics: { views: 300, likes: 7, comments: 2, shares: 1 },
    });
    const postRead = vi.fn(async () => {
      throw new Error("no answer");
    });
    const client = {
      ...service.client,
      figures: async (ids: readonly string[]) =>
        (await service.client.figures(ids)).map((f) => ({ ...f, url: null })),
      postRead,
    };
    const summary = await runServicePostReadback(new Date(), {
      client,
      accountIds: [b.account_id],
    });
    expect(postRead).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ ok: 1, failed: 0, observations: 2 });
  });

  it("an account signed out there pauses on the daily job, before a post finds out", async () => {
    const b = await serviceBusiness(service, { connect: ["facebook"] });
    b.connected.facebook!.account.needsReconnection = true;
    await runPostingServiceDaily(new Date(), { accountIds: [b.account_id] });
    expect((await connectionOf(b.connected.facebook!.connection_id)).status).toBe("paused");
  });

  it("without the key the daily job does nothing", async () => {
    const b = await serviceBusiness(service, { connect: ["facebook"] });
    put("ZERNIO_API_KEY", undefined);
    const summary = await runPostingServiceDaily(new Date(), { accountIds: [b.account_id] });
    expect(summary.connections).toBe(0);
    expect(service.calls).toHaveLength(0);
  });
});

it("a business's own Meta connection keeps its posts to itself", async () => {
  const b = await serviceBusiness(service, { connect: ["instagram"] });
  await connectForExecution({
    accountId: b.account_id,
    provider: "meta_publish",
    secret: JSON.stringify({
      access_token: "t",
      page_id: "100000000000009",
      ig_user_id: "17841400000000009",
    }),
    verify: async () => ({ granted_scopes: expectedExecutionScopes("meta_publish") }),
  });
  const p = (await b.propose((await b.draft("instagram", { media: "jpg" })).id)).created[0]!;
  const detail = (p.action as { detail: Record<string, unknown> }).detail;
  expect(detail["route"]).toBeUndefined();
  expect(detail["target"]).toMatchObject({ ig_user_id: "17841400000000009" });
});
