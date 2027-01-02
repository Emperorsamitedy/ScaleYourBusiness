import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import { channels, connections, contentItems, proposals } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { connectForExecution, expectedExecutionScopes } from "../execution/connections";
import { INSTAGRAM_PROVIDER } from "../execution/providers/instagram";
import { createInstagramLoginReadback } from "../execution/providers/meta";
import { addNote } from "../notes/store";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { FakePostingService } from "../posting-service/fake";
import { runPostReadback } from "./insights";
import { listPlaces } from "./places";
import { proposeContentPlan } from "./plan";
import { cleanUpServiceBusinesses, limitsLlm, noSleep, owner, serviceBusiness } from "./posting-service-fixture";

let service: FakePostingService = fakePostingService();
beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await service.fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
}, 60_000);
beforeEach(() => {
  service = fakePostingService();
  process.env.SESSION_D_REAL_WRITES = "on";
  process.env.ZERNIO_API_KEY = FAKE_KEY;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await cleanUpServiceBusinesses();
});
const business = async (opts: Parameters<typeof serviceBusiness>[1]) => {
  const b = await serviceBusiness(service, opts);
  await db
    .update(proposals)
    .set({ expires_at: new Date(Date.now() - 1000).toISOString() })
    .where(eq(proposals.profile_id, b.profile_id));
  return b;
};
const planned = async (profileId: string) => {
  const p = await proposeContentPlan(profileId, { limitLlm: limitsLlm });
  const items = (p.action as { detail: { items: { channel_id: string }[] } }).detail.items;
  return [...new Set(items.map((i) => i.channel_id))].filter((i) => i.startsWith("account:"));
};

describe("a ban in a note, TikTok connected: nothing planned there", () => {
  it.each([
    "Never on TikTok",
    "Never post on TikTok because my kids are there.",
    "Please don't post anything on TikTok",
    "Soha ne posztolj a TikTokra, mert nem szeretem.",
    "Ne posztolj semmit TikTokra",
    "Kedvesen írunk, és soha ne posztoljunk TikTokra.",
  ])("%s", async (words) => {
    const b = await business({ webShopOnly: true, connect: ["tiktok"] });
    await addNote({ profileId: b.profile_id, words, kind: "way" });
    expect(await planned(b.profile_id)).toEqual([]);
  });
});
describe("no ban: the connected account stays in the plan", () => {
  it.each(["Még nincs TikTok.", "Nincs TikTok fiókunk.", "We're closed in August. No posts.", "Hétvégén zárva vagyunk. Ne posztolj."])(
    "%s",
    async (words) => {
      const b = await business({ webShopOnly: true, connect: ["tiktok"] });
      await addNote({ profileId: b.profile_id, words, kind: "way" });
      expect(await planned(b.profile_id)).toEqual(["account:tiktok"]);
    },
  );
});
describe("the marketing answer in own words", () => {
  it.each(["Facebook, no TikTok", "Facebook, Instagram, nem TikTok", "Facebook but never TikTok"])(
    "%s plans nothing on TikTok",
    async (words) => {
      const b = await business({ webShopOnly: true });
      await owner(b.profile_id, "marketing.platforms", [{ code: "other", label_raw: words }]);
      const got = await planned(b.profile_id);
      expect(got).toContain("account:facebook");
      expect(got).not.toContain("account:tiktok");
    },
  );
});
describe("messages sold on a platform", () => {
  it("leave its connected page in the plan", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    const [ch] = await db.insert(channels).values({ profile_id: b.profile_id }).returning({ id: channels.id });
    await owner(b.profile_id, `channels.${ch!.id}.type`, "direct_message");
    await owner(b.profile_id, `channels.${ch!.id}.platform`, "instagram");
    expect(await planned(b.profile_id)).toEqual(["account:instagram"]);
  });
});
describe("figures by Instagram's own sign-in", () => {
  const signedIn = async () => {
    const b = await business({ webShopOnly: true });
    await connectForExecution({
      accountId: b.account_id,
      provider: INSTAGRAM_PROVIDER,
      secret: JSON.stringify({
        v: 1, access_token: "IGFake", ig_user_id: "17800000000000042", username: "x.example",
        scopes: [...expectedExecutionScopes(INSTAGRAM_PROVIDER)], issued_at: Date.now(),
        expires_at: Date.now() + 59 * 86_400_000,
      }),
      verify: async () => ({ granted_scopes: expectedExecutionScopes(INSTAGRAM_PROVIDER) }),
    });
    const p = await proposeContentPlan(b.profile_id, { limitLlm: limitsLlm });
    await db.insert(contentItems).values({
      profile_id: b.profile_id, proposal_id: p.id, kind: "post", channel_label: "instagram", title: "t", body: "b",
      disclosure: "", provenance: {}, status: "published", platform: "instagram", platform_post_id: "m9",
      published_at: new Date(Date.now() - 86_400_000).toISOString(),
    } as never);
    return b;
  };
  const answer = (status: number, body: unknown, calls: string[] = []) =>
    createInstagramLoginReadback({
      sleep: noSleep,
      fetch: async (url, init) => {
        calls.push(`${init.method} ${url}`);
        return { status, json: async () => body, header: () => null };
      },
    });
  const status = async (id: string) =>
    (await db.select().from(connections).where(eq(connections.account_id, id)))[0]!.status;
  it("only reads; a missing permission leaves posting on; a dead sign-in pauses it", async () => {
    const b = await signedIn();
    const calls: string[] = [];
    await runPostReadback(new Date(), { accountIds: [b.account_id], readback: answer(200, { like_count: 4 }, calls) });
    expect(calls.every((c) => c.startsWith("GET https://graph.instagram.com/"))).toBe(true);
    expect(calls.length).toBe(1);
    await runPostReadback(new Date(), { accountIds: [b.account_id], readback: answer(403, { error: { code: 10, message: "x" } }) });
    expect(await status(b.account_id)).toBe("connected");
    await runPostReadback(new Date(), { accountIds: [b.account_id], readback: answer(401, { error: { code: 190, message: "x" } }) });
    expect(await status(b.account_id)).not.toBe("connected");
  });
});
describe("another business of the same owner", () => {
  it("its note and its connection stay its own", async () => {
    const a = await business({ webShopOnly: true, connect: ["tiktok"] });
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await addNote({ profileId: a.profile_id, words: "No Instagram", kind: "way" });
    const ids = async (p: string) => (await listPlaces(p)).filter((x) => x.account).map((x) => x.channel_id);
    expect(await ids(a.profile_id)).toEqual(["account:tiktok"]);
    expect(await ids(b.profile_id)).toEqual(["account:instagram"]);
  });
});
