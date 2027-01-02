// Reading the connected accounts (TASKS-TEDI 189) against a fake of the
// posting service and the real database: whose post a post is, nothing read
// twice or left out over several runs, a hard number of calls, and a figure
// nobody gave never written as 0.

import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  connections,
  contentItems,
  metricObservations,
  ownPosts,
  socialAccounts,
} from "../../db/schema";
import { readSignIn } from "../connectors/sign-in-reads";
import type { ServiceBusiness } from "../content/posting-service-fixture";
import {
  cleanUpServiceBusinesses,
  itemRow,
  noSleep,
  serviceBusiness,
} from "../content/posting-service-fixture";
import { disconnectExecution, widenForExecution } from "../execution/connections";
import type { PostingServiceCredential } from "../execution/providers/posting-service";
import type { FakeAccountPost } from "../posting-service/fake";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { ServicePlatform } from "../posting-service/client";
import {
  LAST_START_MS,
  SOCIAL_READ,
  followerShares,
  readSocialAccount,
  runSocialReads,
  splitPosts,
  windowsOf,
} from "./account-read";
import { dropSocialAccount, saveSocialAccount, socialAccountOf } from "./accounts";
import { scopesForAreas } from "./areas";
import { followersOn } from "./figures";
import { ownPostsOf } from "./own-posts";

const DAY = 86_400_000;
/** A Wednesday: neither the weekly look at who follows nor the wide one. */
const NOW = new Date("2027-01-20T05:00:00.000Z");
const ago = (days: number, hour = 10) =>
  `${new Date(NOW.getTime() - days * DAY).toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00:00.000Z`;

const saved = { key: process.env.ZERNIO_API_KEY, gate: process.env.SESSION_D_REAL_WRITES };
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
let service = fakePostingService();
beforeEach(() => {
  service = fakePostingService();
  put("ZERNIO_API_KEY", FAKE_KEY);
  put("SESSION_D_REAL_WRITES", "on");
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(async () => {
  vi.restoreAllMocks();
  put("ZERNIO_API_KEY", saved.key);
  put("SESSION_D_REAL_WRITES", saved.gate);
  await cleanUpServiceBusinesses();
});

async function shop(platform: ServicePlatform = "instagram") {
  const b = await serviceBusiness(service, { connect: [platform] });
  const held = b.connected[platform]!;
  const post = (id: string, days: number, over: Partial<FakeAccountPost> = {}) =>
    service.accountPosts.push({
      accountId: held.account.id,
      platformPostId: id,
      publishedAt: ago(days),
      lastSyncedAt: ago(0, 4),
      metrics: { reach: 100, views: 150, likes: 7, comments: 2 },
      ...over,
    });
  const read = (over: Partial<Parameters<typeof readSocialAccount>[0]> = {}) =>
    readSocialAccount({
      connectionId: held.connection_id,
      client: service.client,
      now: NOW,
      sleep: noSleep,
      ...over,
    });
  return { b, held, post, read };
}
/** The first reading is behind it. */
const settled = (connectionId: string) =>
  db
    .update(socialAccounts)
    .set({ history_state: "done", history_from: "2026-01-21" })
    .where(eq(socialAccounts.connection_id, connectionId));
const own = (b: ServiceBusiness) =>
  db.select().from(ownPosts).where(eq(ownPosts.profile_id, b.profile_id));
const observed = (connectionId: string, keys: readonly string[]) =>
  db
    .select()
    .from(metricObservations)
    .where(
      and(
        eq(metricObservations.connection_id, connectionId),
        inArray(metricObservations.metric_key, [...keys]),
      ),
    );

/** Nobody has the account now. */
const free = async (connectionId: string) => {
  const until = (await socialAccountOf(connectionId))?.read_claimed_until;
  expect(Date.parse(until ?? "")).toBeLessThanOrEqual(NOW.getTime());
};

describe("pure", () => {
  it("a post is ScaleX's by either of its two ids", () => {
    const ours = { platform_ids: new Set(["p1"]), service_ids: new Set(["s2"]) };
    const rows = [
      { platform_post_id: "p1", post_id: null },
      { platform_post_id: null, post_id: "s2" },
      { platform_post_id: "p3", post_id: null },
      { platform_post_id: null, post_id: null },
    ];
    expect(splitPosts(rows, ours)).toEqual({ own: rows.slice(2), scalex: rows.slice(0, 2) });
  });

  it("an Instagram post is the same one by its address, and keeps the id it went out with", () => {
    const ours = {
      platform_ids: new Set(["m1"]),
      service_ids: new Set<string>(),
      codes: new Map([["AbC_1-x", "m1"]]),
    };
    const listed = (url: string | null) => ({ platform_post_id: "9", post_id: null, url });
    const same = listed("https://www.instagram.com/fernhill/reel/AbC_1-x/?a=b");
    const hand = listed("https://www.instagram.com/p/other/");
    expect(splitPosts([same, hand, listed(null)], ours)).toEqual({
      own: [hand, listed(null)],
      scalex: [{ ...same, platform_post_id: "m1" }],
    });
  });

  it("days go in windows with no day left out and none twice", () => {
    expect(windowsOf(NOW, 7, 7)).toEqual([{ from: "2027-01-14", to: "2027-01-20" }]);
    const days = new Set<string>();
    let n = 0;
    for (const w of windowsOf(NOW, 89, 30)) {
      for (let d = Date.parse(w.from); d <= Date.parse(w.to); d += DAY) {
        days.add(new Date(d).toISOString());
        n += 1;
      }
    }
    expect([days.size, n]).toEqual([89, 89]);
  });

  it("a group's share: a count over the followers, a percent as it is, an unknown unit left out", () => {
    const g = (unit: "count" | "percent" | "share" | null, value: number) =>
      followerShares([{ breakdown: "age", bucket: "25-34", value, unit } as never], 400);
    expect(g("count", 100)[0]?.percent).toBe(25);
    expect(g("percent", 31.5)[0]?.percent).toBe(31.5);
    expect(g("share", 0.2)[0]?.percent).toBe(20);
    expect(g(null, 12)).toEqual([]);
    expect(g("percent", 140)).toEqual([]);
  });
});

describe("the first reading", () => {
  it("keeps posts made by hand, followers and figures; an ad's figures and a missing one stay out", async () => {
    const { b, held, post, read } = await shop();
    post("hand-1", 40, { post: { content: "The stall on Saturday", mediaType: "image" } });
    post("hand-2", 3, { metrics: { reach: null, likes: 4 } });
    post("ad-1", 5, { isAd: true });
    service.followers.set(held.account.id, [
      { date: "2027-01-19", followers: 812 },
      { date: "2027-01-20", followers: null },
    ]);
    service.insights.set(held.account.id, [
      { date: "2027-01-18", metrics: { reach: 60 } },
      { date: "2027-01-19", metrics: { reach: null } },
    ]);
    const report = await read({ asked: "signed_in" });
    expect(report).toMatchObject({ read: true, stopped: null, history: "done", own_posts_new: 3 });
    expect(report.calls).toBeLessThanOrEqual(SOCIAL_READ.first_calls);
    const rows = await own(b);
    expect(rows.find((r) => r.platform_post_id === "hand-1")).toMatchObject({
      words: "The stall on Saturday",
      media_kind: "image",
      is_ad: false,
    });
    const followers = await observed(held.connection_id, ["account.followers.daily"]);
    expect(followers.map((r) => [r.period_date, Number(r.value_num)])).toEqual([
      ["2027-01-19", 812],
    ]);
    const reach = await observed(held.connection_id, ["account.reach.daily"]);
    expect(reach.map((r) => [r.period_date, Number(r.value_num)])).toEqual([["2027-01-18", 60]]);
    const posts = await observed(held.connection_id, [
      "content.reach.daily",
      "content.interactions.daily",
    ]);
    const of = (id: string) => posts.filter((r) => r.dimensions?.["platform_post_id"] === id);
    expect(of("ad-1")).toHaveLength(0);
    expect(of("hand-2").map((r) => r.metric_key)).not.toContain("content.reach.daily");
    expect(of("hand-1").length).toBeGreaterThan(0);
    expect(await socialAccountOf(held.connection_id)).toMatchObject({
      history_state: "done",
      last_read_at: expect.any(String),
    });
    await free(held.connection_id);
  });

  it("a post on the account that is somebody else's isn't the business's own, also when that is said later", async () => {
    const { b, held, post, read } = await shop("facebook");
    post("mine", 2, { isOwner: true });
    post("theirs", 3, { isOwner: false });
    post("not-said", 4, { isOwner: null });
    await read();
    const kept = async () => (await own(b)).map((r) => r.platform_post_id).sort();
    expect(await kept()).toEqual(["mine", "not-said"]);
    const figures = await observed(held.connection_id, ["content.interactions.daily"]);
    expect(figures.map((r) => r.dimensions?.["platform_post_id"])).not.toContain("theirs");
    service.accountPosts.find((p) => p.platformPostId === "not-said")!.isOwner = false;
    await read();
    expect(await kept()).toEqual(["mine"]);
  });

  it("no list of posts, no reading: refused, or never asked for", async () => {
    const { held, post, read } = await shop();
    post("p-1", 3);
    service.state.downAt = { at: /\/metrics\/posts$/, status: 400, code: "invalid_request" };
    expect(await read()).toMatchObject({ read: false, stopped: null });
    expect((await socialAccountOf(held.connection_id))?.last_read_at).toBeNull();
    service.state.downAt = null;
    held.account.granted = { posting: "granted", analytics: "missing" };
    expect(await read()).toMatchObject({ read: false, stopped: null });
    expect((await socialAccountOf(held.connection_id))?.last_read_at).toBeNull();
    held.account.granted = { posting: "granted", analytics: "granted" };
    expect(await read()).toMatchObject({ read: true });
    expect(await socialAccountOf(held.connection_id)).toMatchObject({
      last_read_at: expect.any(String),
    });
  });

  it("under the platform's hundred followers is no failure", async () => {
    const { held, read } = await shop();
    expect(await read()).toMatchObject({ stopped: null, history: "done" });
    expect(await observed(held.connection_id, ["account.follower_share.daily"])).toHaveLength(0);
    service.groups.set(held.account.id, [{ breakdown: "country", dimension: "HU", value: 90 }]);
    await settled(held.connection_id);
    // Mondays only, once the first reading is done.
    await read();
    expect(await observed(held.connection_id, ["account.follower_share.daily"])).toHaveLength(0);
    await read({ now: new Date("2027-01-25T05:00:00.000Z") });
    expect(await observed(held.connection_id, ["account.follower_share.daily"])).toHaveLength(1);
  });

  it("the service saying nothing of what was given never reads as given", async () => {
    const { held, read } = await shop();
    held.account.granted = null;
    await db
      .update(socialAccounts)
      .set({ areas: {} })
      .where(eq(socialAccounts.connection_id, held.connection_id));
    const report = await read();
    expect(report.areas).toMatchObject({ posting: "unknown", analytics: "unknown" });
    // Given at the platform, with no line of the consent for it: not ScaleX's to use.
    held.account.granted = {
      posting: "granted",
      analytics: "granted",
      comments: "granted",
      messaging: "granted",
    };
    expect((await read()).areas).toEqual({
      posting: "granted",
      analytics: "granted",
      comments: "not_requested",
      messaging: "not_requested",
    });
  });

  it("counts as read only once the service named every part that stands as given", async () => {
    const { held, read } = await shop();
    const at = async () => (await socialAccountOf(held.connection_id))!.areas_read_at;
    await db
      .update(socialAccounts)
      .set({ areas_read_at: null })
      .where(eq(socialAccounts.connection_id, held.connection_id));
    for (const granted of [null, { posting: "granted" }] as const) {
      held.account.granted = granted;
      // What the sign-in asked for stands, and is still only that.
      expect((await read()).areas).toMatchObject({ posting: "granted", analytics: "granted" });
      expect(await at()).toBeNull();
    }
    held.account.granted = { posting: "granted", analytics: "granted" };
    await read();
    expect(Date.parse((await at())!)).toBe(NOW.getTime());
  });

  it("figures not allowed: nothing of the account is asked for", async () => {
    const { held, read } = await shop();
    held.account.granted = { posting: "granted", analytics: "missing" };
    expect(await read()).toMatchObject({ stopped: null, posts_seen: 0, calls: 1 });
    expect(service.calls.filter((c) => c.path.startsWith("/v2/metrics"))).toHaveLength(0);
  });
});

describe("whose post it is", () => {
  it("one ScaleX made is never filed as the business's, by the platform's id", async () => {
    const { b, post, read } = await shop();
    const { item_id } = await b.approved("instagram");
    await b.run();
    const live = (await itemRow(item_id)).platform_post_id!;
    expect(live).toBeTruthy();
    post(live, 0);
    post("by-hand", 1);
    await read();
    expect((await own(b)).map((r) => r.platform_post_id)).toEqual(["by-hand"]);
  });

  it("one that went out through the ended own sign-in keeps its figures (TASKS-TEDI 191)", async () => {
    const { b, held, post, read } = await shop();
    const item = await b.draft("instagram");
    await db
      .update(contentItems)
      .set({
        status: "published",
        platform: "instagram",
        published_at: NOW.toISOString(),
        platform_post_id: "older",
        platform_url: "https://www.instagram.com/p/Older1/",
      })
      .where(eq(contentItems.id, item.id));
    post("older", 1);
    await read();
    expect(await own(b)).toHaveLength(0);
    const kept = await db
      .select()
      .from(metricObservations)
      .where(eq(metricObservations.connection_id, held.connection_id));
    expect(
      kept.some((r) => (r.dimensions as Record<string, string>)["platform_post_id"] === "older"),
    ).toBe(true);
    // Its link is where it was.
    expect((await itemRow(item.id)).platform_url).toBe("https://www.instagram.com/p/Older1/");
  });

  it("nor by the service's id, while the platform's isn't known; one filed too early is taken out", async () => {
    const { b, held, post, read } = await shop();
    const item = await b.draft("instagram");
    const { contentItems } = await import("../../db/schema");
    await db
      .update(contentItems)
      .set({ publish_attempt: { service_post_id: "svc-7" } as never })
      .where(eq(contentItems.id, item.id));
    post("just-out", 0, { postId: "svc-7" });
    await read();
    expect(await own(b)).toHaveLength(0);

    // Listed before ScaleX knew it: once its id is known it goes.
    post("later-ours", 2);
    await settled(held.connection_id);
    await read();
    expect((await own(b)).map((r) => r.platform_post_id)).toEqual(["later-ours"]);
    await db
      .update(contentItems)
      .set({ platform: "instagram", platform_post_id: "later-ours" })
      .where(eq(contentItems.id, item.id));
    await read();
    expect(await own(b)).toHaveLength(0);
  });

  it("one business never sees another's", async () => {
    const mine = await shop();
    const other = await shop();
    mine.post("mine", 2);
    other.post("theirs", 2);
    await mine.read();
    expect((await own(mine.b)).map((r) => r.platform_post_id)).toEqual(["mine"]);
    expect(await own(other.b)).toHaveLength(0);
  });
});

describe("over several runs", () => {
  it("many pages over two runs: no post left out, none twice, and the calls stay under the number", async () => {
    const { b, held, post, read } = await shop();
    service.state.page = 4;
    for (let i = 0; i < 12; i += 1) post(`p-${i}`, 10 + i * 7);
    // Health, sync, followers, three windows of figures, who follows, one look at the sync, two pages.
    const first = await read({ budget: 10 });
    expect(first).toMatchObject({ stopped: "budget", history: "reading", calls: 10 });
    const seen = (await own(b)).length;
    expect(seen).toBe(8);
    expect((await socialAccountOf(held.connection_id))?.history_from).toBe(
      ago(10 + 7 * 7).slice(0, 10),
    );
    const second = await read();
    expect(second).toMatchObject({ stopped: null, history: "done" });
    expect(second.calls).toBeLessThanOrEqual(SOCIAL_READ.daily_calls);
    const ids = (await own(b)).map((r) => r.platform_post_id);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
  });

  it("no calls left at all: nothing is asked, and where it was stays", async () => {
    const { held, post, read } = await shop();
    post("p-1", 3);
    await db
      .update(socialAccounts)
      .set({ history_state: "reading", history_from: "2026-09-01" })
      .where(eq(socialAccounts.connection_id, held.connection_id));
    expect(await read({ budget: 0 })).toMatchObject({ stopped: "budget", calls: 0 });
    expect(service.calls).toHaveLength(0);
    expect(await socialAccountOf(held.connection_id)).toMatchObject({
      history_state: "reading",
      history_from: "2026-09-01",
    });
    await free(held.connection_id);
  });

  it("two at once read once", async () => {
    const { post, read } = await shop();
    post("p-1", 3);
    const both = await Promise.all([read(), read()]);
    expect(both.map((r) => r.stopped).sort()).toEqual(["reading", null].sort());
    expect(service.sent("POST", /\/health-checks$/)).toHaveLength(1);
  });

  it("a post that is gone is marked, and comes back when it is listed again", async () => {
    const { b, held, post, read } = await shop();
    post("stays", 5);
    post("goes", 8);
    await read();
    await settled(held.connection_id);
    const [gone] = service.accountPosts.splice(1, 1);
    await read();
    const marked = async () =>
      (await own(b)).filter((r) => r.gone_at !== null).map((r) => r.platform_post_id);
    expect(await marked()).toEqual(["goes"]);
    service.accountPosts.push(gone!);
    await read();
    expect(await marked()).toEqual([]);
  });
});

describe("signed in again while it reads (TASKS-TEDI 189)", () => {
  const ALL = ["posting", "analytics", "comments", "messaging"] as const;
  /** "Give more access" as the sign-in leaves it: the same connection, all four parts. */
  const widen = (b: ServiceBusiness, held: Awaited<ReturnType<typeof shop>>["held"]) =>
    widenForExecution({
      accountId: b.account_id,
      provider: "instagram_service",
      connectionId: held.connection_id,
      secret: JSON.stringify({ ...credential(held), areas: [...ALL] }),
      granted_scopes: scopesForAreas("instagram", ALL),
      sameAccount: () => true,
      stored: async (tx) => {
        await saveSocialAccount(tx, {
          connectionId: held.connection_id,
          accountId: b.account_id,
          profileId: b.profile_id,
          cred: { ...credential(held), areas: [...ALL] },
          asked: ALL,
          refused: [],
          now: NOW,
        });
      },
    });
  const credential = (
    held: Awaited<ReturnType<typeof shop>>["held"],
  ): PostingServiceCredential => ({
    v: 1,
    service: "zernio",
    platform: "instagram",
    profile_id: held.account.profileId,
    account_id: held.account.id,
    platform_user_id: held.account.platformUserId,
    username: held.account.username,
    display_name: null,
    profile_url: null,
    areas: [],
  });
  const areasNow = async (id: string) => (await socialAccountOf(id))?.areas;

  it("what the new sign-in gave stays, and is asked of the platform once more before the end", async () => {
    const { b, held, post, read } = await shop();
    post("p-1", 3);
    let during: unknown = null;
    const report = await read({
      asked: "signed_in",
      // The wait for the service's own fetch: the owner gives more access now.
      sleep: async () => {
        if (during !== null) return;
        expect(await areasNow(held.connection_id)).toMatchObject({ comments: "not_requested" });
        await widen(b, held);
        held.account.areas = [...ALL];
        during = await read({ asked: "signed_in" });
      },
    });
    expect(during).toMatchObject({ stopped: "reading", calls: 0 });
    expect(report).toMatchObject({ read: true, areas: { comments: "granted" } });
    expect(await areasNow(held.connection_id)).toEqual({
      posting: "granted",
      analytics: "granted",
      comments: "granted",
      messaging: "granted",
    });
    expect(service.sent("POST", /\/health-checks$/)).toHaveLength(2);
    await free(held.connection_id);
  });

  it("refused at the platform after all: the second look says so", async () => {
    const { b, held, read } = await shop();
    let done = false;
    await read({
      sleep: async () => {
        if (done) return;
        done = true;
        await widen(b, held);
        held.account.granted = {
          posting: "granted",
          analytics: "granted",
          comments: "granted",
          messaging: "missing",
        };
      },
    });
    expect(await areasNow(held.connection_id)).toMatchObject({
      comments: "granted",
      messaging: "missing",
    });
  });

  it("the first answer, kept at once, when nobody did; and one look is enough", async () => {
    const { held, read } = await shop();
    held.account.granted = { posting: "granted", analytics: "granted", comments: "granted" };
    let seen: unknown = null;
    await read({ sleep: async () => void (seen ??= await areasNow(held.connection_id)) });
    expect(seen).toMatchObject({ posting: "granted", comments: "not_requested" });
    expect(service.sent("POST", /\/health-checks$/)).toHaveLength(1);
  });
});

describe("pressed for", () => {
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

  it("again within minutes asks nothing and gives the last answer; later, or after a sign-in, it reads", async () => {
    const { b, post } = await shop();
    post("p-1", 3);
    const pressed = (minutes: number, signedIn = false) =>
      readSignIn(b.account_id, "instagram_service", {
        client: service.client,
        sleep: noSleep,
        now: at(minutes),
        signedIn,
      });
    expect(await pressed(0)).toBe("read");
    const calls = service.calls.length;
    expect(await pressed(1)).toBe("read");
    expect(service.calls).toHaveLength(calls);
    expect(await pressed(1, true)).toBe("read");
    expect(service.calls.length).toBeGreaterThan(calls);
    const after = service.calls.length;
    expect(await pressed(5)).toBe("read");
    expect(service.calls.length).toBeGreaterThan(after);
  });

  it("a reading that got no posts is a failed one, and so is pressing right after it", async () => {
    const { b } = await shop();
    service.state.downAt = { at: /\/metrics\/posts$/, status: 400, code: "invalid_request" };
    const pressed = (minutes: number) =>
      readSignIn(b.account_id, "instagram_service", {
        client: service.client,
        sleep: noSleep,
        now: at(minutes),
      });
    expect(await pressed(0)).toBe("failed");
    const calls = service.calls.length;
    expect(await pressed(1)).toBe("failed");
    expect(service.calls).toHaveLength(calls);
  });
});

describe("another account than before", () => {
  const followersRead = (id: string, date: string, followers: number) =>
    service.followers.set(id, [{ date, followers }]);
  const on = (b: ServiceBusiness) => followersOn(b.account_id, "instagram", "2027-01-20");
  const listed = async (b: ServiceBusiness) =>
    (await ownPostsOf(b.profile_id, "instagram")).map((p) => p.platform_post_id);
  const next = async (b: ServiceBusiness) => {
    await disconnectExecution(b.account_id, b.connected.instagram!.connection_id);
    await dropSocialAccount(b.connected.instagram!.connection_id);
    return b.connect("instagram", undefined, { platformUserId: "17841400000000777" });
  };
  const readOf = (connectionId: string) =>
    readSocialAccount({ connectionId, client: service.client, now: NOW, sleep: noSleep });

  it("its followers and posts stay out of the new one's, which may have none yet", async () => {
    const { b, held, post, read } = await shop();
    post("old-1", 5);
    followersRead(held.account.id, "2027-01-19", 12_000);
    await read();
    expect(await on(b)).toMatchObject({ followers: 12_000 });
    expect(await listed(b)).toEqual(["old-1"]);

    const now_held = await next(b);
    // Connected, nothing read yet, and then read with no posts on it.
    expect(await on(b)).toBeNull();
    expect(await listed(b)).toEqual([]);
    followersRead(now_held.account.id, "2027-01-20", 300);
    expect(await readOf(now_held.connection_id)).toMatchObject({ read: true, posts_seen: 0 });
    expect(await on(b)).toEqual({ followers: 300, on: "2027-01-20" });
    expect(await followersOn(b.account_id, "instagram", "2027-01-19")).toBeNull();
    expect(await listed(b)).toEqual([]);

    // Its first post doesn't make the old account's look deleted.
    service.accountPosts.push({
      accountId: now_held.account.id,
      platformPostId: "new-1",
      publishedAt: ago(2),
      metrics: { likes: 1 },
    });
    await readOf(now_held.connection_id);
    expect(await listed(b)).toEqual(["new-1"]);
    const old = (await own(b)).find((r) => r.platform_post_id === "old-1");
    expect(old?.gone_at).toBeNull();
  });

  it("the same account signed in again keeps its count and its posts", async () => {
    const { b, held, post, read } = await shop();
    post("old-1", 5);
    followersRead(held.account.id, "2027-01-19", 812);
    await read();
    await disconnectExecution(b.account_id, held.connection_id);
    await dropSocialAccount(held.connection_id);
    // Nothing connected: its posts stay as the business's own, and nobody is counted.
    expect(await listed(b)).toEqual(["old-1"]);
    expect(await on(b)).toBeNull();
    // Another id at the service, the same account at the platform.
    await b.connect("instagram", undefined, { platformUserId: held.account.platformUserId });
    expect(await on(b)).toEqual({ followers: 812, on: "2027-01-19" });
    expect(await listed(b)).toEqual(["old-1"]);
  });
});

describe("when it can't go on", () => {
  it("signed out at the platform: the connection asks for a new sign-in", async () => {
    const { held, read } = await shop();
    held.account.needsReconnection = true;
    expect(await read()).toMatchObject({ stopped: "sign_in_ended" });
    const [row] = await db.select().from(connections).where(eq(connections.id, held.connection_id));
    expect(row!.status).toBe("paused");
    expect(await read()).toMatchObject({ stopped: "not_connected", calls: 0 });
  });

  it("the service being down: nothing is paused, and the next run starts where this one was", async () => {
    const { held, read } = await shop();
    service.state.down = { status: 503, code: null };
    expect(await read()).toMatchObject({ stopped: "service_busy", history: "waiting" });
    expect(await socialAccountOf(held.connection_id)).toMatchObject({
      last_read_at: null,
    });
    await free(held.connection_id);
    service.state.down = null;
    expect(await read()).toMatchObject({ stopped: null, history: "done" });
  });

  it("one figure the platform refuses leaves the rest read", async () => {
    const { b, post, read } = await shop("facebook");
    post("page-post", 4);
    service.state.downAt = { at: /\/metrics\/insights$/, status: 400, code: "invalid_request" };
    expect(await read()).toMatchObject({ stopped: null, history: "done" });
    expect(await own(b)).toHaveLength(1);
  });
});

describe("every account, once a day", () => {
  it("the one read longest ago comes first, and none is begun after four minutes", async () => {
    const a = await shop();
    const c = await shop();
    await db
      .update(socialAccounts)
      .set({ last_read_at: "2027-01-19T05:00:00.000Z" })
      .where(eq(socialAccounts.connection_id, a.held.connection_id));
    const accountIds = [a.b.account_id, c.b.account_id];
    let clock = 0;
    const run = await runSocialReads({
      client: service.client,
      accountIds,
      now: NOW,
      sleep: noSleep,
      clock: () => {
        const at = clock;
        clock += LAST_START_MS / 2 + 1;
        return at;
      },
    });
    expect(run).toEqual({ accounts: 2, read: 1, failed: 0, left: 1 });
    expect((await socialAccountOf(c.held.connection_id))?.last_read_at).not.toBeNull();
    expect(service.calls.some((x) => x.path.includes(a.held.account.id))).toBe(false);
  });

  it("one that fails doesn't stop the others", async () => {
    const a = await shop();
    const c = await shop();
    a.held.account.needsReconnection = true;
    expect(
      await runSocialReads({
        client: service.client,
        accountIds: [a.b.account_id, c.b.account_id],
        now: NOW,
        sleep: noSleep,
      }),
    ).toEqual({ accounts: 2, read: 1, failed: 1, left: 0 });
  });

  it("without the key nothing is read", async () => {
    put("ZERNIO_API_KEY", undefined);
    expect(await runSocialReads({ accountIds: [] })).toEqual({
      accounts: 0,
      read: 0,
      failed: 0,
      left: 0,
    });
  });

  it("a connection made before this was kept gets its row from its own ids", async () => {
    const { held, read } = await shop();
    await db.delete(socialAccounts).where(eq(socialAccounts.connection_id, held.connection_id));
    expect(await read()).toMatchObject({ stopped: null });
    expect(await socialAccountOf(held.connection_id)).toMatchObject({
      service_account_id: held.account.id,
      areas: { posting: "granted", analytics: "granted", comments: "not_requested" },
    });
  });
});
