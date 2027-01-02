// From the business's own sign-in to the posting service's (TASKS-TEDI 191),
// against a fake of the service and the real database.
//
// What these hold:
//   · the own sign-in ends only with a sign-in that succeeded and is the same
//     account, in one step, with both facts on the decision log
//   · turned back, failed, another account, one that can't be told: the own
//     one posts on exactly as before, and nothing of the new one is left
//   · a post approved and waiting goes out once, through the new one
//   · never while a post is going out through the old one

import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  businessProfiles,
  capabilityStations,
  connections,
  contentItems,
  decisionLog,
  executions,
  ladderEvents,
  proposals,
  watchActivity,
} from "../../db/schema";
import type { ServiceBusiness } from "../content/posting-service-fixture";
import {
  cleanUpServiceBusinesses,
  itemRow,
  serviceBusiness,
} from "../content/posting-service-fixture";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { FakePostingService } from "../posting-service/fake";
import type { ServicePlatform } from "../posting-service/client";
import type { Ask } from "../research/social-connected";
import { connectForExecution, executionSecret, expectedExecutionScopes } from "./connections";
import type { ExecutionConnectionRow } from "./connections";
import { sameAccount } from "./own-sign-in-switch";
import {
  STATE_PARAM,
  completePostingServiceLogin,
  hasOwnSignIn,
  postingServiceView,
  startPostingServiceLogin,
} from "./posting-service-login";

let service: FakePostingService = fakePostingService();
const before = {
  gate: process.env.SESSION_D_REAL_WRITES,
  key: process.env.ZERNIO_API_KEY,
  open: process.env.POSTING_SERVICE_OPEN_TO,
};
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const profilesMade: string[] = [];

beforeEach(() => {
  service = fakePostingService();
  put("ZERNIO_API_KEY", FAKE_KEY);
  put("SESSION_D_REAL_WRITES", "on");
  put("POSTING_SERVICE_OPEN_TO", "everyone");
});
afterAll(async () => {
  put("ZERNIO_API_KEY", before.key);
  put("SESSION_D_REAL_WRITES", before.gate);
  put("POSTING_SERVICE_OPEN_TO", before.open);
  for (const id of profilesMade) {
    await db.delete(capabilityStations).where(eq(capabilityStations.profile_id, id));
  }
  await cleanUpServiceBusinesses();
});

const IG_ID = "17841499999999999";
const PAGE_ID = "100099999999999";
const SHOP = "fernhill_candles";

const ownInstagram = (b: ServiceBusiness, username: string | null = SHOP) =>
  connectForExecution({
    accountId: b.account_id,
    provider: "instagram_publish",
    secret: JSON.stringify({
      v: 1,
      access_token: "IGtest",
      ig_user_id: IG_ID,
      username,
      scopes: ["instagram_business_basic", "instagram_business_content_publish"],
      issued_at: Date.now(),
      expires_at: Date.now() + 50 * 86_400_000,
    }),
    verify: async () => ({ granted_scopes: expectedExecutionScopes("instagram_publish") }),
  });
const ownMeta = (b: ServiceBusiness, ig: string | null) =>
  connectForExecution({
    accountId: b.account_id,
    provider: "meta_publish",
    secret: JSON.stringify({
      access_token: "EAAtest",
      page_id: PAGE_ID,
      ...(ig === null ? {} : { ig_user_id: ig }),
    }),
    verify: async () => ({ granted_scopes: expectedExecutionScopes("meta_publish") }),
  });
const ownTikTok = (b: ServiceBusiness) =>
  connectForExecution({
    accountId: b.account_id,
    provider: "tiktok_publish",
    secret: JSON.stringify({
      v: 1,
      access_token: "a",
      refresh_token: "r",
      open_id: "open-1",
      access_expires_at: Date.now() + 3_600_000,
      refresh_expires_at: Date.now() + 86_400_000,
      scopes: ["video.publish"],
      username: SHOP,
      nickname: "Fernhill Candles",
    }),
    verify: async () => ({ granted_scopes: expectedExecutionScopes("tiktok_publish") }),
  });

const press = (b: ServiceBusiness, platform: ServicePlatform, over: Record<string, unknown> = {}) =>
  startPostingServiceLogin({
    accountId: b.account_id,
    profileId: b.profile_id,
    userId: b.user_id,
    platform,
    confirmation: "allow",
    instead: true,
    origin: "https://app.test",
    client: service.client,
    ...over,
  });

/** The platform says nothing of its own, unless a test answers for it. */
const silent: Ask = async () => null;
const comeBack = (b: ServiceBusiness, nonce: string, ask: Ask = silent, missing?: string) => {
  const sent = service.sent("POST", "/connections").at(-1)!.body as { redirectUrl: string };
  return completePostingServiceLogin({
    accountId: b.account_id,
    userId: b.user_id,
    query: {
      state: new URL(sent.redirectUrl).searchParams.get(STATE_PARAM),
      error: null,
      missing_permissions: missing ?? null,
    },
    nonceCookie: nonce,
    client: service.client,
    ask,
  });
};

const rowsOf = (b: ServiceBusiness) =>
  db.select().from(connections).where(eq(connections.account_id, b.account_id));
const live = async (b: ServiceBusiness) =>
  (await rowsOf(b)).filter((c) => c.status !== "disconnected");
const consentsOf = (b: ServiceBusiness) =>
  db
    .select()
    .from(decisionLog)
    .where(and(eq(decisionLog.profile_id, b.profile_id), eq(decisionLog.kind, "consent")));
const proposalRow = async (id: string) =>
  (await db.select().from(proposals).where(eq(proposals.id, id)))[0]!;
const cardOf = async (b: ServiceBusiness, platform: ServicePlatform) =>
  (await postingServiceView(b.account_id))!.cards.find((c) => c.platform === platform)!;
const detailOf = (p: { action: unknown }) =>
  (p.action as { detail: Record<string, unknown> }).detail;

/** Everything a failed switch must leave as it was. */
async function pictureOf(b: ServiceBusiness, waiting: { item_id: string; proposal_id: string }) {
  return {
    connections: (await live(b)).map((c) => [c.id, c.status, c.encrypted_secret]),
    item: await itemRow(waiting.item_id),
    proposal: await proposalRow(waiting.proposal_id),
    consents: (await consentsOf(b)).length,
  };
}

describe("the switch", () => {
  it("ends the own sign-in and connects the new one, both on the decision log", async () => {
    const b = await serviceBusiness(service);
    const own = await ownInstagram(b);
    const { nonce } = await press(b, "instagram");
    // While the window is open the own one still posts.
    expect(await hasOwnSignIn(b.account_id, "instagram")).toBe(true);
    expect(service.sent("POST", "/connections")[0]!.body).toMatchObject({
      scopes: ["posting", "analytics", "comments", "messaging"],
    });
    service.finishSignIn({ username: SHOP });
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "connected", platform: "instagram" });
    const now = await live(b);
    expect(now.map((c) => [c.provider, c.status])).toEqual([["instagram_service", "connected"]]);
    const ended = (await rowsOf(b)).find((c) => c.id === own.id)!;
    expect(ended).toMatchObject({ status: "disconnected", encrypted_secret: null });
    expect(ended.disconnected_at).not.toBeNull();
    const log = await consentsOf(b);
    expect(log.map((l) => l.ref_id).sort()).toEqual([own.id, now[0]!.id].sort());
    for (const line of log) expect(line).toMatchObject({ actor: "owner", user_id: b.user_id });
    // Nothing more to offer, and the rule stands again: the service's own card.
    expect(await cardOf(b, "instagram")).toMatchObject({ route: "service", instead: null });
  });

  it("an approved post that waits goes out once, through the new one", async () => {
    const b = await serviceBusiness(service);
    await ownInstagram(b);
    const waiting = await b.approved("instagram");
    const was = await proposalRow(waiting.proposal_id);
    expect(detailOf(was)["route"]).toBe("instagram_login");
    // Held once already on the old way: the same run is taken up again.
    await db.insert(executions).values({
      proposal_id: waiting.proposal_id,
      profile_id: b.profile_id,
      account_id: b.account_id,
      provider: "instagram_publish",
      op: "publish",
      status: "failed",
      held_for: "reconnect",
      error: "held",
    });
    const { nonce } = await press(b, "instagram");
    const account = service.finishSignIn({ username: SHOP });
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "connected" });
    const now = await proposalRow(waiting.proposal_id);
    // The approval stands, for the same words at the same time.
    expect(now).toMatchObject({
      status: "approved",
      execute_not_before: was.execute_not_before,
    });
    expect(detailOf(now)).toMatchObject({
      route: "posting_service",
      target: { ig_user_id: account.platformUserId },
      irreversible: true,
    });
    // What it says now is on the log beside what it said first.
    const said = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.ref_id, was.id), eq(decisionLog.kind, "proposal")));
    expect(said).toHaveLength(2);
    await b.run();
    await b.run();
    expect(service.posts).toHaveLength(1);
    expect(await itemRow(waiting.item_id)).toMatchObject({ status: "published" });
    const runs = await db
      .select()
      .from(executions)
      .where(eq(executions.proposal_id, waiting.proposal_id));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ provider: "instagram_service", status: "succeeded" });
  });

  it("a Page's approved post goes over too; one that can't go this way as approved is asked again", async () => {
    const b = await serviceBusiness(service);
    await ownMeta(b, null);
    const fits = await b.approved("facebook", { media: null });
    const linked = await b.approved("facebook", { media: null, body: "Look at the new jars." });
    await db
      .update(contentItems)
      .set({
        provenance: {
          ...((await itemRow(linked.item_id)).provenance as object),
          link: "https://example.com/jars",
        },
      })
      .where(eq(contentItems.id, linked.item_id));
    const { nonce } = await press(b, "facebook");
    service.finishSignIn({ platformUserId: PAGE_ID });
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "connected" });
    const moved = await proposalRow(fits.proposal_id);
    expect(moved).toMatchObject({ status: "approved", reversibility: { level: "moderate" } });
    expect(detailOf(moved)).toMatchObject({
      route: "posting_service",
      target: { page_id: PAGE_ID },
    });
    expect((await proposalRow(linked.proposal_id)).status).toBe("expired");
    expect((await itemRow(linked.item_id)).publish_proposal_id).not.toBe(linked.proposal_id);
    const told = await db
      .select()
      .from(watchActivity)
      .where(
        and(
          eq(watchActivity.profile_id, b.profile_id),
          eq(watchActivity.kind, "publish_asked_again"),
        ),
      );
    expect(told.map((t) => t.meta)).toEqual([{ platform: "facebook", count: 1 }]);
  });

  it("a run planned just before the way was changed sends nothing; the next one sends it once", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { proposal_id } = await b.approved("instagram");
    const real = b.provider("instagram");
    let changed = false;
    const between: typeof real = {
      ...real,
      preflight: async (...args) => {
        const refused = (await real.preflight?.(...args)) ?? null;
        if (!changed) {
          changed = true;
          const { action } = await proposalRow(proposal_id);
          await db
            .update(proposals)
            .set({ action: { ...(action as object), rewritten: true } as never })
            .where(eq(proposals.id, proposal_id));
        }
        return refused;
      },
    };
    await b.run({ providers: { instagram_service: between } });
    expect(changed).toBe(true);
    expect(service.posts).toHaveLength(0);
    const runs = () => db.select().from(executions).where(eq(executions.proposal_id, proposal_id));
    expect(await runs()).toMatchObject([{ status: "failed", held_for: "remaining" }]);
    await b.run({ providers: { instagram_service: between } });
    await b.run({ providers: { instagram_service: between } });
    expect(service.posts).toHaveLength(1);
    expect(await runs()).toMatchObject([{ status: "succeeded" }]);
  });

  it("a draft nobody decided on is offered again for the new one, and isn't approved by it", async () => {
    const b = await serviceBusiness(service);
    await ownInstagram(b);
    const item = await b.draft("instagram");
    const old = (await b.propose(item.id)).created[0]!;
    const { nonce } = await press(b, "instagram");
    service.finishSignIn({ username: SHOP });
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "connected", proposed: 1 });
    expect((await proposalRow(old.id)).status).toBe("expired");
    const again = (await itemRow(item.id)).publish_proposal_id!;
    expect(again).not.toBe(old.id);
    expect(await proposalRow(again)).toMatchObject({ status: "pending" });
  });

  it("what was lowered on the trust ladder stays lowered", async () => {
    const b = await serviceBusiness(service);
    profilesMade.push(b.profile_id);
    await ownInstagram(b);
    await db
      .insert(capabilityStations)
      .values({ profile_id: b.profile_id, capability: "instagram_publish", station: 1 });
    const { nonce } = await press(b, "instagram");
    service.finishSignIn({ username: SHOP });
    await comeBack(b, nonce);
    const of = (capability: string) =>
      and(
        eq(capabilityStations.profile_id, b.profile_id),
        eq(capabilityStations.capability, capability),
      );
    const [set] = await db.select().from(capabilityStations).where(of("instagram_service"));
    expect(set?.station).toBe(1);
    const told = await db
      .select()
      .from(ladderEvents)
      .where(eq(ladderEvents.profile_id, b.profile_id));
    expect(told.some((e) => e.capability === "instagram_service" && e.to_station === 1)).toBe(true);
  });
});

describe("when it doesn't succeed, the own sign-in posts on as before", () => {
  const begun = async () => {
    const b = await serviceBusiness(service);
    await ownInstagram(b);
    const waiting = await b.approved("instagram");
    const was = await pictureOf(b, waiting);
    const { nonce } = await press(b, "instagram");
    return { b, waiting, was, nonce };
  };

  it("turned back on the platform's own page", async () => {
    const { b, waiting, was, nonce } = await begun();
    service.endSignIn("failed", "oauth_denied");
    expect(await comeBack(b, nonce)).toEqual({ kind: "cancelled", platform: "instagram" });
    expect(await pictureOf(b, waiting)).toEqual(was);
  });

  it("never came back at all", async () => {
    const { b, waiting, was } = await begun();
    expect(await pictureOf(b, waiting)).toEqual(was);
    expect((await cardOf(b, "instagram")).instead).not.toBeNull();
  });

  it("the sign-in failed, or something posting needs was switched off", async () => {
    const one = await begun();
    service.endSignIn("failed", "something_else");
    expect(await comeBack(one.b, one.nonce)).toMatchObject({
      kind: "failed",
      reason: "refused",
      kept: true,
    });
    expect(await pictureOf(one.b, one.waiting)).toEqual(one.was);
    const two = await begun();
    service.finishSignIn({ username: SHOP });
    expect(await comeBack(two.b, two.nonce, silent, "posting")).toMatchObject({
      reason: "permissions",
      kept: true,
    });
    expect(await pictureOf(two.b, two.waiting)).toEqual(two.was);
    expect(service.accounts).toHaveLength(0);
  });

  it("another account by mistake: said, nothing changed, and it is off the service again", async () => {
    const { b, waiting, was, nonce } = await begun();
    service.finishSignIn({ username: "another_shop" });
    expect(await comeBack(b, nonce)).toMatchObject({
      kind: "failed",
      reason: "other_account",
      kept: true,
    });
    expect(await pictureOf(b, waiting)).toEqual(was);
    expect(service.accounts).toHaveLength(0);
  });

  it("where nothing says whose account it is, nothing changes; the platform's answer settles it", async () => {
    const b = await serviceBusiness(service);
    await ownInstagram(b, null);
    const first = await press(b, "instagram");
    service.finishSignIn({ username: SHOP });
    expect(await comeBack(b, first.nonce)).toMatchObject({ reason: "cant_tell", kept: true });
    expect((await live(b)).map((c) => c.provider)).toEqual(["instagram_publish"]);
    const second = await press(b, "instagram");
    service.finishSignIn({ username: SHOP });
    const says: Ask = async () => ({ id: IG_ID, username: SHOP });
    expect(await comeBack(b, second.nonce, says)).toMatchObject({ kind: "connected" });
  });

  it("a post is going out at that moment: not begun, and not ended either", async () => {
    const running = (b: ServiceBusiness, proposal_id: string) =>
      db.insert(executions).values({
        proposal_id,
        profile_id: b.profile_id,
        account_id: b.account_id,
        provider: "instagram_publish",
        op: "publish",
      });
    const { b, waiting, was, nonce } = await begun();
    await running(b, waiting.proposal_id);
    service.finishSignIn({ username: SHOP });
    expect(await comeBack(b, nonce)).toMatchObject({ reason: "posting_now", kept: true });
    // The new connection went with the transaction: nothing of it stands.
    expect(await pictureOf(b, waiting)).toEqual(was);
    await expect(press(b, "instagram")).rejects.toMatchObject({ reason: "posting_now" });
  });

  it("the own sign-in was ended meanwhile: start again, and it isn't said to still work", async () => {
    const { b, nonce } = await begun();
    await db
      .update(connections)
      .set({ status: "disconnected", encrypted_secret: null })
      .where(eq(connections.account_id, b.account_id));
    service.finishSignIn({ username: SHOP });
    const out = await comeBack(b, nonce);
    expect(out).toMatchObject({ kind: "failed", reason: "start_again" });
    expect(out).not.toHaveProperty("kept");
    expect(await live(b)).toHaveLength(0);
  });
});

describe("who and where it is offered", () => {
  it("needs the word, and the own sign-in rule stands for any other press", async () => {
    const b = await serviceBusiness(service);
    await ownInstagram(b);
    await expect(press(b, "instagram", { confirmation: "yes" })).rejects.toMatchObject({
      reason: "word",
    });
    await expect(press(b, "instagram", { instead: false })).rejects.toMatchObject({
      reason: "own_sign_in",
    });
    const none = await serviceBusiness(service);
    await expect(press(none, "instagram")).rejects.toMatchObject({ reason: "start_here" });
    expect(service.calls).toHaveLength(0);
  });

  it("where the service is closed there is no offer, and no press", async () => {
    const b = await serviceBusiness(service);
    await ownInstagram(b);
    expect((await cardOf(b, "instagram")).instead).toMatchObject({
      areas: ["comments", "messaging"],
      now: "posts",
      first: null,
    });
    put("POSTING_SERVICE_OPEN_TO", undefined);
    const closed = await postingServiceView(b.account_id);
    expect(closed?.cards.some((c) => c.instead != null) ?? false).toBe(false);
    await expect(press(b, "instagram")).rejects.toMatchObject({ reason: "not_open" });
  });

  it("TikTok gives an ordinary business nothing more, and a team test store the comments", async () => {
    const b = await serviceBusiness(service);
    await ownTikTok(b);
    expect(await cardOf(b, "tiktok")).toMatchObject({ route: "own", instead: null });
    await db
      .update(businessProfiles)
      .set({
        test_store_since: new Date().toISOString(),
        test_store_by: "t",
        test_store_reason: "t",
      })
      .where(eq(businessProfiles.id, b.profile_id));
    expect((await cardOf(b, "tiktok")).instead).toMatchObject({
      areas: ["comments"],
      now: "results",
    });
    const { nonce } = await press(b, "tiktok");
    service.finishSignIn({ username: SHOP });
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "connected" });
    expect((await live(b)).map((c) => c.provider)).toEqual(["tiktok_service"]);
  });
});

describe("a Page and its Instagram on one Meta sign-in", () => {
  it("Instagram goes first and the Page posts on; then the Page goes", async () => {
    const b = await serviceBusiness(service);
    const own = await ownMeta(b, IG_ID);
    expect((await cardOf(b, "facebook")).instead).toMatchObject({ first: "instagram" });
    await expect(press(b, "facebook")).rejects.toMatchObject({ reason: "start_here" });
    const ig = await press(b, "instagram");
    service.finishSignIn({ platformUserId: IG_ID });
    expect(await comeBack(b, ig.nonce)).toMatchObject({ kind: "connected" });
    const meta = (await rowsOf(b)).find((c) => c.id === own.id)! as ExecutionConnectionRow;
    expect(meta.status).toBe("connected");
    expect(JSON.parse(executionSecret(meta))).toMatchObject({
      page_id: PAGE_ID,
      access_token: "EAAtest",
      ig_user_id: null,
    });
    expect(await hasOwnSignIn(b.account_id, "facebook")).toBe(true);
    expect(await hasOwnSignIn(b.account_id, "instagram")).toBe(false);

    expect((await cardOf(b, "facebook")).instead).toMatchObject({ first: null, now: "results" });
    const fb = await press(b, "facebook");
    service.finishSignIn({ platformUserId: PAGE_ID });
    expect(await comeBack(b, fb.nonce)).toMatchObject({ kind: "connected" });
    expect((await live(b)).map((c) => c.provider).sort()).toEqual([
      "facebook_service",
      "instagram_service",
    ]);
  });
});

describe("whether it is the same account (pure)", () => {
  const there = (over: Partial<Parameters<typeof sameAccount>[2]>) => ({
    platform_user_id: null,
    username: null,
    profile_url: null,
    ...over,
  });
  it("an equal id or name says yes; a different name no; neither, unknown", () => {
    const own = { id: IG_ID, handle: SHOP };
    expect(sameAccount("instagram", own, there({ platform_user_id: IG_ID }))).toBe("same");
    expect(sameAccount("instagram", own, there({ username: "@Fernhill_Candles" }))).toBe("same");
    expect(sameAccount("instagram", own, there({ username: "another" }))).toBe("other");
    expect(sameAccount("instagram", { id: IG_ID, handle: null }, there({ username: SHOP }))).toBe(
      "unknown",
    );
    // A different id alone proves nothing: Meta gives one account several.
    expect(sameAccount("instagram", own, there({ platform_user_id: "9" }))).toBe("unknown");
  });
  it("a Page by its number or its address; two numbers that differ are two Pages", () => {
    const own = { id: PAGE_ID, handle: null };
    const at = (profile_url: string) => sameAccount("facebook", own, there({ profile_url }));
    expect(at(`https://www.facebook.com/${PAGE_ID}`)).toBe("same");
    expect(at(`https://www.facebook.com/profile.php?id=${PAGE_ID}`)).toBe("same");
    expect(at("https://www.facebook.com/fernhill")).toBe("unknown");
    expect(sameAccount("facebook", own, there({ platform_user_id: "100000000000777" }))).toBe(
      "other",
    );
  });
});
