// Signing in to Instagram, a Facebook Page and TikTok through the posting service
// (TASKS-TEDI 144), against a fake of the service and the real database.
//
// What these hold, each with a passing and a failing case:
//   · the state is one press's: another business's, another person's, another
//     browser's, an old one and one already used connect nothing
//   · what was connected is asked of the service, never read from the address
//   · opened for what was asked and nothing else, or refused and removed;
//     comments and messages may be missing, posting and figures may not
//   · "Give more access" adds to the connection that works, or changes nothing
//   · a consent on record per platform; ids stored, encrypted, never a key
//   · disconnect ends posting at once and says whether the account is gone there

import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as callback from "../../app/api/connections/posting-service/callback/route";
import * as start from "../../app/api/connections/posting-service/start/route";
import { db } from "../../db";
import {
  businessProfiles,
  connectAttempts,
  connections,
  connectorSyncs,
  contentItems,
  decisionLog,
  proposals,
  socialAccounts,
  watchActivity,
} from "../../db/schema";
import { openPlatforms, openToService } from "../connectors/wanted-read";
import { askedAgainLine } from "../content/posting-service-publish";
import {
  cleanUpServiceBusinesses,
  itemRow,
  noSleep,
  serviceBusiness,
} from "../content/posting-service-fixture";
import type { ServiceBusiness } from "../content/posting-service-fixture";
import { tiktokPostingEnv } from "../env";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import { teamTroubleOver, teamTroubles } from "../posting-service/team";
import type { FakePostingService } from "../posting-service/fake";
import type { ServicePlatform } from "../posting-service/client";
import { socialAccountOf } from "../social/accounts";
import {
  connectForExecution,
  executionSecret,
  expectedExecutionScopes,
  listExecutionConnections,
} from "./connections";
import {
  POSTING_SERVICE_TTL_MS,
  STATE_PARAM,
  areasMatch,
  neededRefused,
  completePostingServiceLogin,
  disconnectPostingService,
  SIGN_IN_OPEN_MS,
  finishServiceRemovals,
  postingServiceCookieOptions,
  postingServiceReturnUrl,
  postingServiceView,
  removeLeftovers,
  startPostingServiceLogin,
} from "./posting-service-login";

const ORIGIN = "https://app.test";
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
  await cleanUpServiceBusinesses();
});

const press = (b: ServiceBusiness, platform: ServicePlatform, over: Record<string, unknown> = {}) =>
  startPostingServiceLogin({
    accountId: b.account_id,
    profileId: b.profile_id,
    userId: b.user_id,
    platform,
    confirmation: "allow",
    origin: ORIGIN,
    client: service.client,
    ...over,
  });

/** The state as the service brings it back: from the return address it was given. */
const stateSent = (): string => {
  const sent = service.sent("POST", "/connections").at(-1)!.body as { redirectUrl: string };
  return new URL(sent.redirectUrl).searchParams.get(STATE_PARAM)!;
};

const comeBack = (
  b: Pick<ServiceBusiness, "account_id" | "user_id">,
  nonce: string | null,
  over: {
    state?: string | null;
    error?: string;
    missing?: string;
    platformError?: string;
    now?: Date;
    mayGrant?: boolean;
  } = {},
) =>
  completePostingServiceLogin({
    accountId: b.account_id,
    userId: b.user_id,
    query: {
      state: over.state === undefined ? stateSent() : over.state,
      error: over.error ?? null,
      missing_permissions: over.missing ?? null,
      ...(over.platformError === undefined ? {} : { platform_error: over.platformError }),
    },
    nonceCookie: nonce,
    client: service.client,
    ...(over.now ? { now: over.now } : {}),
    ...(over.mayGrant === undefined ? {} : { mayGrant: over.mayGrant }),
  });

const live = async (accountId: string) =>
  (await db.select().from(connections).where(eq(connections.account_id, accountId))).filter(
    (c) => c.status !== "disconnected",
  );

describe("the press", () => {
  it("opens one platform in the business's own profile, for posting, figures, comments and messages", async () => {
    const b = await serviceBusiness(service);
    const { url } = await press(b, "facebook");
    expect(new URL(url).host).toBe("zernio.com");
    expect(service.profiles).toEqual([{ id: expect.any(String), externalId: b.account_id }]);
    const sent = service.sent("POST", "/connections")[0]!.body as Record<string, unknown>;
    expect(sent).toMatchObject({
      platform: "facebook",
      profileId: service.profiles[0]!.id,
      scopes: ["posting", "analytics", "comments", "messaging"],
      hostedSelection: true,
      singleSelection: true,
    });
    expect(String(sent["redirectUrl"])).toMatch(
      /^https:\/\/app\.test\/api\/connections\/posting-service\/callback\?sx_state=/,
    );
    // The second platform reuses the profile.
    await press(b, "instagram");
    expect(service.profiles).toHaveLength(1);
  });

  it("needs the word, and nothing is asked of the service without it", async () => {
    const b = await serviceBusiness(service);
    for (const confirmation of ["", "yes", null]) {
      await expect(press(b, "instagram", { confirmation })).rejects.toMatchObject({
        reason: "word",
      });
    }
    expect(service.calls).toHaveLength(0);
    // The word in any of the app's languages is the word.
    await expect(press(b, "instagram", { confirmation: "engedélyezem" })).resolves.toBeDefined();
  });

  it("isn't offered beside the business's own Meta sign-in, or twice", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    await expect(press(b, "instagram")).rejects.toMatchObject({ reason: "already_connected" });
    const own = await serviceBusiness(service);
    await connectForExecution({
      accountId: own.account_id,
      provider: "meta_publish",
      secret: JSON.stringify({ access_token: "t", page_id: "100000000000009" }),
      verify: async () => ({ granted_scopes: expectedExecutionScopes("meta_publish") }),
    });
    await expect(press(own, "facebook")).rejects.toMatchObject({ reason: "own_sign_in" });
    // That Page has no Instagram behind it, so Instagram can go this way.
    await expect(press(own, "instagram")).resolves.toBeDefined();
  });
});

describe("the return", () => {
  it("connects: ids only, encrypted; a consent on record; waiting drafts proposed", async () => {
    const b = await serviceBusiness(service);
    const waiting = await b.draft("instagram");
    const { nonce } = await press(b, "instagram");
    const account = service.finishSignIn();
    const out = await comeBack(b, nonce);
    expect(out).toMatchObject({ kind: "connected", platform: "instagram", proposed: 1 });
    const [row] = await live(b.account_id);
    expect(row).toMatchObject({
      provider: "instagram_service",
      purpose: "execute",
      status: "connected",
      granted_scopes: [
        "posting_service.answer_instagram_comments",
        "posting_service.answer_instagram_messages",
        "posting_service.publish_instagram",
        "posting_service.read_instagram_comments",
        "posting_service.read_instagram_figures",
        "posting_service.read_instagram_messages",
      ],
    });
    expect(row!.encrypted_secret).not.toContain(account.id);
    const secret = executionSecret(row as never);
    expect(JSON.parse(secret)).toMatchObject({
      account_id: account.id,
      platform_user_id: account.platformUserId,
    });
    expect(secret).not.toContain(FAKE_KEY);
    const consents = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.profile_id, b.profile_id), eq(decisionLog.kind, "consent")));
    expect(consents).toHaveLength(1);
    expect(consents[0]).toMatchObject({ ref_id: row!.id, user_id: b.user_id });
    expect(consents[0]!.payload_hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await itemRow(waiting.id)).publish_proposal_id).not.toBeNull();
    // Facebook is its own consent: not given with Instagram's.
    expect((await live(b.account_id)).map((c) => c.provider)).toEqual(["instagram_service"]);
  });

  it("a state is spent the first time it comes back", async () => {
    const b = await serviceBusiness(service);
    const { nonce } = await press(b, "instagram");
    const state = stateSent();
    service.finishSignIn();
    expect((await comeBack(b, nonce, { state })).kind).toBe("connected");
    expect(await comeBack(b, nonce, { state })).toMatchObject({
      kind: "failed",
      reason: "start_again",
    });
    expect(await live(b.account_id)).toHaveLength(1);
  });

  it("another business's state connects nothing, for either, and is burnt", async () => {
    const mine = await serviceBusiness(service);
    const other = await serviceBusiness(service);
    const { nonce } = await press(mine, "instagram");
    service.finishSignIn();
    const state = stateSent();
    expect(await comeBack(other, nonce, { state })).toMatchObject({
      kind: "failed",
      reason: "foreign",
    });
    expect(await comeBack(mine, nonce, { state })).toMatchObject({ reason: "start_again" });
    expect(await live(mine.account_id)).toHaveLength(0);
    expect(await live(other.account_id)).toHaveLength(0);
  });

  it("another person, another browser, an old press and a changed state are refused", async () => {
    const b = await serviceBusiness(service);
    const again = async () => {
      const { nonce } = await press(b, "instagram");
      service.finishSignIn();
      return nonce;
    };
    let nonce = await again();
    expect(
      await comeBack({ account_id: b.account_id, user_id: crypto.randomUUID() }, nonce),
    ).toMatchObject({ reason: "foreign" });
    await again();
    expect(await comeBack(b, "another-browser")).toMatchObject({ reason: "start_again" });
    await again();
    expect(await comeBack(b, null)).toMatchObject({ reason: "start_again" });
    nonce = await again();
    const late = new Date(Date.now() + POSTING_SERVICE_TTL_MS + 1000);
    expect(await comeBack(b, nonce, { now: late })).toMatchObject({ reason: "start_again" });
    nonce = await again();
    const [id, body, mac] = stateSent().split(".");
    const forged = Buffer.from(
      JSON.stringify({
        ...(JSON.parse(Buffer.from(body!, "base64url").toString()) as object),
        profile_id: crypto.randomUUID(),
      }),
    ).toString("base64url");
    for (const state of [`${id}.${forged}.${mac}`, "nonsense", "", null]) {
      expect(await comeBack(b, nonce, { state })).toMatchObject({ reason: "start_again" });
    }
    expect(await live(b.account_id)).toHaveLength(0);
  });

  it("an address that says connected, when the service says otherwise, connects nothing", async () => {
    const b = await serviceBusiness(service);
    const { nonce } = await press(b, "instagram");
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "failed", reason: "not_finished" });
    const second = await press(b, "instagram");
    service.endSignIn("failed", "oauth_denied");
    expect(await comeBack(b, second.nonce)).toEqual({ kind: "cancelled", platform: "instagram" });
    const third = await press(b, "facebook");
    service.endSignIn("failed", "no_facebook_pages");
    expect(await comeBack(b, third.nonce)).toMatchObject({ reason: "no_pages" });
    expect(await live(b.account_id)).toHaveLength(0);
  });

  it("an account in another profile is never this business's", async () => {
    const b = await serviceBusiness(service);
    const { nonce } = await press(b, "instagram");
    service.finishSignIn({ profileId: "someone-elses-profile" });
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "failed", reason: "refused" });
    expect(await live(b.account_id)).toHaveLength(0);
  });

  it("opened for more, or for less: refused, and signed out at the service again", async () => {
    for (const [areas, missing] of [
      [["posting", "analytics", "ads"], undefined],
      [["posting"], undefined],
      [null, undefined],
      [["posting", "analytics"], "comments,analytics"],
    ] as const) {
      const b = await serviceBusiness(service);
      const { nonce } = await press(b, "instagram");
      service.finishSignIn({ areas: areas as string[] | null });
      expect(await comeBack(b, nonce, missing ? { missing } : {})).toMatchObject({
        kind: "failed",
        reason: "permissions",
      });
      expect(service.accounts).toHaveLength(0);
      expect(await live(b.account_id)).toHaveLength(0);
    }
    const needed = ["posting", "analytics"] as const;
    expect(areasMatch([...needed, "portfolio"], needed, false)).toBe(false);
    expect(areasMatch([...needed, "portfolio"], needed, true)).toBe(true);
    // Comments count as more where this sign-in didn't ask for them.
    expect(areasMatch([...needed, "comments"], needed, false)).toBe(false);
    expect(areasMatch([...needed, "comments"], [...needed, "comments"], false)).toBe(true);
    expect(areasMatch([...needed], [...needed, "comments", "messaging"], false)).toBe(true);
  });

  it("refusing comments, messages or ads is no refusal: posting needs none of them", async () => {
    const b = await serviceBusiness(service);
    const { nonce } = await press(b, "instagram");
    service.finishSignIn({});
    expect(await comeBack(b, nonce, { missing: "comments,messaging,ads" })).toMatchObject({
      kind: "connected",
    });
    // Kept as refused, so the screen can offer to ask again.
    const [row] = await live(b.account_id);
    expect((await socialAccountOf(row!.id))?.areas).toEqual({
      posting: "granted",
      analytics: "granted",
      comments: "missing",
      messaging: "missing",
    });
    const [card] = (await postingServiceView(b.account_id))!.cards;
    expect(card!.more).toMatchObject({ areas: ["comments", "messaging"] });
    // Refused, so no line of the consent stands for it: on the connection, or on the card.
    const given = ["posting_service.publish_instagram", "posting_service.read_instagram_figures"];
    expect(row!.granted_scopes).toEqual(given);
    // Posting has two lines there.
    expect([...new Set(card!.consent.map((c) => c.scope))].sort()).toEqual(given);
    for (const none of [null, "", "comments", "messaging, ads"]) {
      expect(neededRefused(none), String(none)).toBe(false);
    }
    for (const some of ["posting", "comments,analytics", "ads posting"]) {
      expect(neededRefused(some), some).toBe(true);
    }
  });

  it("the service not answering is 'later', and its key is in no line", async () => {
    const lines: string[] = [];
    for (const m of ["log", "warn", "error"] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    }
    const b = await serviceBusiness(service);
    const { nonce } = await press(b, "instagram");
    service.state.down = { status: 503, code: null };
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "failed", reason: "later" });
    vi.restoreAllMocks();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain(FAKE_KEY);
    expect(lines.join("\n")).not.toContain(nonce);
  });
});

/** TikTok's own sign-in, as its callback leaves it. */
const ownTikTok = (b: ServiceBusiness) =>
  connectForExecution({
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

/** Give more access: pressed on a connection that works, and the window finished. */
const giveMore = async (
  b: ServiceBusiness,
  platform: ServicePlatform,
  over: Parameters<FakePostingService["finishSignIn"]>[0] = {},
) => {
  const { nonce } = await press(b, platform, { more: true });
  service.finishSignIn(over);
  return comeBack(b, nonce);
};
const consentsOf = (b: ServiceBusiness) =>
  db
    .select()
    .from(decisionLog)
    .where(and(eq(decisionLog.profile_id, b.profile_id), eq(decisionLog.kind, "consent")));
const markTestStore = (b: ServiceBusiness) =>
  db
    .update(businessProfiles)
    .set({ test_store_since: new Date().toISOString(), test_store_by: "t", test_store_reason: "t" })
    .where(eq(businessProfiles.id, b.profile_id));

describe("give more access (TASKS-TEDI 189)", () => {
  it("adds comments and messages to the connection that works: same id, a consent of its own", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { connection_id, account } = b.connected.instagram!;
    const before = (await consentsOf(b)).length;
    expect(await giveMore(b, "instagram")).toMatchObject({ kind: "connected" });
    expect(service.sent("POST", "/connections").at(-1)!.body).toMatchObject({
      reconnectAccountId: account.id,
      scopes: ["posting", "analytics", "comments", "messaging"],
    });
    const rows = await live(b.account_id);
    expect(rows.map((r) => r.id)).toEqual([connection_id]);
    expect(rows[0]!.granted_scopes).toContain("posting_service.answer_instagram_messages");
    expect(await consentsOf(b)).toHaveLength(before + 1);
    expect((await socialAccountOf(connection_id))?.areas).toMatchObject({ comments: "granted" });
    const [card] = (await postingServiceView(b.account_id))!.cards;
    expect(card!.more).toBeNull();
    expect([...new Set(card!.consent.map((c) => c.scope))].sort()).toEqual(
      [...rows[0]!.granted_scopes].sort(),
    );
  });

  it("taken back at the platform later: the card's consent no longer says ScaleX reads them", async () => {
    const b = await serviceBusiness(service, {
      connect: ["instagram"],
      areas: ["posting", "analytics", "comments", "messaging"],
    });
    const { connection_id } = b.connected.instagram!;
    await db
      .update(socialAccounts)
      .set({
        areas: {
          posting: "granted",
          analytics: "granted",
          comments: "granted",
          messaging: "missing",
        },
      })
      .where(eq(socialAccounts.connection_id, connection_id));
    const lines = (await postingServiceView(b.account_id))!.cards[0]!.consent.map((c) => c.scope);
    expect(lines).toContain("posting_service.read_instagram_comments");
    expect(lines.filter((l) => l.endsWith("_messages"))).toEqual([]);
  });

  it("with everything given already, or nothing connected, there is nothing to ask", async () => {
    const full = await serviceBusiness(service, {
      connect: ["instagram"],
      areas: ["posting", "analytics", "comments", "messaging"],
    });
    await expect(press(full, "instagram", { more: true })).rejects.toMatchObject({
      reason: "already_connected",
    });
    await expect(press(full, "facebook", { more: true })).rejects.toMatchObject({
      reason: "start_here",
    });
    expect(service.sent("POST", "/connections")).toHaveLength(0);
  });

  it("posting switched off on the way: refused, and not said to still work", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { connection_id, account } = b.connected.instagram!;
    const before = (await live(b.account_id))[0]!;
    const { nonce } = await press(b, "instagram", { more: true });
    service.finishSignIn();
    const out = await comeBack(b, nonce, { missing: "posting" });
    expect(out).toMatchObject({
      kind: "failed",
      reason: "permissions",
      kept: false,
      look_again: { account_id: b.account_id, platform: "instagram" },
    });
    // Here nothing changed; what is left at the platform is asked there.
    expect((await live(b.account_id))[0]).toMatchObject({
      id: connection_id,
      status: "connected",
      granted_scopes: before.granted_scopes,
    });
    expect(service.accounts.map((a) => a.id)).toEqual([account.id]);
  });

  it("what there was surely works on: cancelled, turned down whole, another account, all given", async () => {
    const ended = async (platform: ServicePlatform, error: string) => {
      const b = await serviceBusiness(service, { connect: [platform] });
      await markTestStore(b);
      const { nonce } = await press(b, platform, { more: true });
      service.endSignIn("failed", error);
      return comeBack(b, nonce, { error });
    };
    expect(await ended("instagram", "oauth_denied")).toEqual({
      kind: "cancelled",
      platform: "instagram",
    });
    // TikTok refuses the whole sign-in, so the one before stands (F5).
    const tiktok = await ended("tiktok", "missing_tiktok_permissions");
    expect(tiktok).toMatchObject({ reason: "permissions", kept: true });
    expect(tiktok).not.toHaveProperty("look_again");
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const other = await giveMore(b, "instagram", { platformUserId: "17841400000000334" });
    expect(other).toMatchObject({ reason: "other_account", kept: true });
    expect(other).not.toHaveProperty("look_again");
  });

  it("nothing is said of it at a first sign-in, or while the service doesn't answer", async () => {
    const first = await serviceBusiness(service);
    const pressed = await press(first, "instagram");
    service.finishSignIn();
    const refused = await comeBack(first, pressed.nonce, { missing: "posting" });
    expect(refused).toMatchObject({ reason: "permissions" });
    expect(refused).not.toHaveProperty("kept");
    expect(refused).not.toHaveProperty("look_again");
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { nonce } = await press(b, "instagram", { more: true });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    service.state.down = { status: 503, code: null };
    const unknown = await comeBack(b, nonce);
    service.state.down = null;
    vi.restoreAllMocks();
    expect(unknown).toMatchObject({ kind: "failed", reason: "later" });
    expect(unknown).not.toHaveProperty("kept");
  });

  it("signed in to another account: nothing changes, and the first one stays", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { connection_id, account } = b.connected.instagram!;
    expect(await giveMore(b, "instagram", { platformUserId: "17841400000000333" })).toMatchObject({
      kind: "failed",
      reason: "other_account",
    });
    const [row] = await live(b.account_id);
    expect(row).toMatchObject({ id: connection_id, status: "connected" });
    expect(row!.granted_scopes).not.toContain("posting_service.read_instagram_comments");
    expect(service.accounts.map((a) => a.id)).toEqual([account.id]);
  });

  it("a consent that can't be written leaves the old access working, and removes nothing", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { connection_id, account } = b.connected.instagram!;
    const before = (await live(b.account_id))[0]!;
    // No such person can be written beside a consent.
    const nobody = { ...b, user_id: "not-an-id" };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { nonce } = await press(nobody, "instagram", { more: true });
    service.finishSignIn();
    // All of it had been given, so there is nothing to look at again either.
    const out = await comeBack(nobody, nonce);
    expect(out).toMatchObject({ kind: "failed", reason: "internal", kept: true });
    expect(out).not.toHaveProperty("look_again");
    vi.restoreAllMocks();
    const [row] = await live(b.account_id);
    expect(row).toMatchObject({
      id: connection_id,
      status: "connected",
      granted_scopes: before.granted_scopes,
      encrypted_secret: before.encrypted_secret,
    });
    expect((await socialAccountOf(connection_id))?.areas).toMatchObject({
      comments: "not_requested",
    });
    expect(service.accounts.map((a) => a.id)).toEqual([account.id]);
  });

  it("a paused connection comes back with what it had, and its readings go on where they were", async () => {
    const b = await serviceBusiness(service, {
      connect: ["tiktok"],
      areas: ["posting", "analytics", "comments"],
    });
    await markTestStore(b);
    const { connection_id, account } = b.connected.tiktok!;
    await db
      .update(socialAccounts)
      .set({ history_state: "reading", history_from: "2026-09-01" })
      .where(eq(socialAccounts.connection_id, connection_id));
    await db
      .update(connections)
      .set({ status: "paused", last_error: "asks for a new sign-in" })
      .where(eq(connections.id, connection_id));
    const { nonce } = await press(b, "tiktok");
    expect(service.sent("POST", "/connections").at(-1)!.body).toMatchObject({
      scopes: ["posting", "analytics", "comments"],
      reconnectAccountId: account.id,
    });
    service.finishSignIn();
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "connected" });
    const [row] = await live(b.account_id);
    expect(await socialAccountOf(row!.id)).toMatchObject({
      history_state: "reading",
      history_from: "2026-09-01",
      areas: { comments: "granted" },
    });
  });

  it("an account another business holds is refused, and stays with that business", async () => {
    const first = await serviceBusiness(service, { connect: ["instagram"] });
    const held = first.connected.instagram!;
    const second = await serviceBusiness(service);
    const { nonce } = await press(second, "instagram");
    service.finishSignIn({ id: held.account.id });
    expect(await comeBack(second, nonce)).toMatchObject({ kind: "failed", reason: "refused" });
    expect(await live(second.account_id)).toHaveLength(0);
    expect((await socialAccountOf(held.connection_id))?.account_id).toBe(first.account_id);
    expect(service.accounts.map((a) => a.id)).toContain(held.account.id);
    expect(service.calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
  });
});

describe("TikTok", () => {
  it("comments are asked for on a team test store only, and never at the first sign-in", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    await expect(press(b, "tiktok", { more: true })).rejects.toMatchObject({
      reason: "already_connected",
    });
    await markTestStore(b);
    await press(b, "tiktok", { more: true });
    // No messages either: the business is in Hungary.
    expect(service.sent("POST", "/connections").at(-1)!.body).toMatchObject({
      scopes: ["posting", "analytics", "comments"],
    });
  });

  it("there and back: opened for posting and figures, ids only, a consent, drafts proposed", async () => {
    const b = await serviceBusiness(service);
    const waiting = await b.draft("tiktok");
    const { nonce } = await press(b, "tiktok");
    expect(service.sent("POST", "/connections")[0]!.body).toMatchObject({
      platform: "tiktok",
      scopes: ["posting", "analytics"],
    });
    const account = service.finishSignIn();
    expect(await comeBack(b, nonce)).toMatchObject({ kind: "connected", platform: "tiktok" });
    const [held] = await live(b.account_id);
    expect(held!.provider).toBe("tiktok_service");
    expect(JSON.parse(executionSecret(held!))).toMatchObject({
      platform: "tiktok",
      account_id: account.id,
    });
    expect((await itemRow(waiting.id)).publish_proposal_id).not.toBeNull();
  });

  it("can be connected where the service is open, and only there without ScaleX's own TikTok app", async () => {
    const b = await serviceBusiness(service);
    expect(await openToService(b.account_id)).toBe(true);
    expect(openPlatforms(true).has("tiktok")).toBe(true);
    expect(openPlatforms(false).has("tiktok")).toBe(tiktokPostingEnv() !== null);
    put("POSTING_SERVICE_OPEN_TO", undefined);
    expect(await openToService(b.account_id)).toBe(false);
  });

  it("isn't offered beside the business's own TikTok sign-in", async () => {
    const b = await serviceBusiness(service);
    await ownTikTok(b);
    await expect(press(b, "tiktok")).rejects.toMatchObject({ reason: "own_sign_in" });
    expect(service.calls).toHaveLength(0);
  });

  it("each way it ends badly has its own next step", async () => {
    const ended = async (error: string, platformError?: string) => {
      const b = await serviceBusiness(service);
      const { nonce } = await press(b, "tiktok");
      service.endSignIn("failed", error);
      const out = await comeBack(b, nonce, {
        error,
        ...(platformError === undefined ? {} : { platformError }),
      });
      expect(await live(b.account_id)).toHaveLength(0);
      return out;
    };
    expect(await ended("missing_tiktok_permissions")).toMatchObject({ reason: "permissions" });
    expect(await ended("oauth_denied")).toMatchObject({ kind: "cancelled", platform: "tiktok" });
    // TikTok refused without a reason: nobody cancelled.
    expect(await ended("oauth_denied", "server_error")).toMatchObject({ reason: "later" });
    expect(await ended("oauth_denied", "access_denied")).toMatchObject({ kind: "cancelled" });
    expect(await ended("reconnect_account_mismatch")).toMatchObject({ reason: "other_account" });
    expect(await ended("payment_required")).toMatchObject({ reason: "team" });
  });

  it("disconnect: posting ends here and the account is removed there", async () => {
    const b = await serviceBusiness(service, { connect: ["tiktok"] });
    await disconnectPostingService({
      accountId: b.account_id,
      connectionId: b.connected.tiktok!.connection_id,
      client: service.client,
      sleep: noSleep,
    });
    expect(await live(b.account_id)).toHaveLength(0);
    expect(service.accounts).toHaveLength(0);
  });
});

describe("a sign-in that connected nothing here", () => {
  it("too late, or by someone who may not: the account is off the service again", async () => {
    const b = await serviceBusiness(service);
    const late = await press(b, "instagram");
    service.finishSignIn();
    const now = new Date(Date.now() + POSTING_SERVICE_TTL_MS + 1000);
    expect(await comeBack(b, late.nonce, { now })).toMatchObject({ reason: "start_again" });
    expect(service.accounts).toHaveLength(0);

    const { nonce } = await press(b, "instagram");
    service.finishSignIn();
    const state = stateSent();
    expect(await comeBack(b, nonce, { state, mayGrant: false })).toMatchObject({
      reason: "owner_only",
    });
    expect(service.accounts).toHaveLength(0);
    // The press is spent: the owner starts their own.
    expect(await comeBack(b, nonce, { state })).toMatchObject({ reason: "start_again" });
    expect(await live(b.account_id)).toHaveLength(0);
  });

  it("the account that was connected already stays, whatever the new sign-in did", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { connection_id, account } = b.connected.instagram!;
    await db
      .update(connections)
      .set({ status: "paused", last_error: "asks for a new sign-in" })
      .where(eq(connections.id, connection_id));
    await press(b, "instagram");
    service.finishSignIn();
    expect(await comeBack(b, "another-browser")).toMatchObject({ reason: "start_again" });
    expect(service.accounts.map((a) => a.id)).toContain(account.id);
  });

  it("a sign-in with another account says so, on Instagram and by either code", async () => {
    const b = await serviceBusiness(service);
    for (const code of ["reconnect_account_mismatch", "account_mismatch"]) {
      const { nonce } = await press(b, "instagram");
      service.endSignIn("failed", code);
      expect(await comeBack(b, nonce)).toMatchObject({ reason: "other_account" });
    }
    const { nonce } = await press(b, "instagram");
    service.endSignIn("failed", "something_else");
    expect(await comeBack(b, nonce)).toMatchObject({ reason: "refused" });
  });
});

describe("refused for ScaleX's own side", () => {
  it("before or after the sign-in it says so, the team is told, and a sign-in that works clears it", async () => {
    await teamTroubleOver();
    const b = await serviceBusiness(service);
    service.state.down = { status: 402, code: "payment_required" };
    await expect(press(b, "instagram")).rejects.toMatchObject({ kind: "team" });
    expect((await teamTroubles()).map((t) => t.trouble)).toEqual(["billing"]);
    service.state.down = null;
    await teamTroubleOver();

    const second = await press(b, "instagram");
    service.endSignIn("failed", "payment_required");
    expect(await comeBack(b, second.nonce)).toMatchObject({ reason: "team" });
    expect((await teamTroubles()).map((t) => t.trouble)).toEqual(["billing"]);

    const third = await press(b, "instagram");
    service.finishSignIn();
    expect((await comeBack(b, third.nonce)).kind).toBe("connected");
    expect(await teamTroubles()).toEqual([]);
  });

  it("a service that is only down is nobody's to fix: no mark", async () => {
    await teamTroubleOver();
    const b = await serviceBusiness(service);
    const { nonce } = await press(b, "instagram");
    service.state.down = { status: 503, code: null };
    expect(await comeBack(b, nonce)).toMatchObject({ reason: "later" });
    expect(await teamTroubles()).toEqual([]);
  });
});

describe("the daily look for accounts left behind", () => {
  const look = (b: ServiceBusiness, hours: number) =>
    removeLeftovers({
      client: service.client,
      sleep: noSleep,
      accountIds: [b.account_id],
      now: new Date(Date.now() + hours * 3_600_000),
    });

  it("removes one nobody came back for, once the sign-in can't end any more", async () => {
    const b = await serviceBusiness(service);
    await press(b, "instagram");
    const left = service.finishSignIn();
    // Still inside the window: it may yet come back.
    expect(await look(b, 1)).toEqual({ looked: 0, removed: 0 });
    expect(service.accounts.map((a) => a.id)).toEqual([left.id]);
    expect(await look(b, 4)).toEqual({ looked: 1, removed: 1 });
    expect(service.accounts).toHaveLength(0);
    // Clean, so it isn't looked at again until the next sign-in.
    expect(await look(b, 5)).toEqual({ looked: 0, removed: 0 });
    expect(SIGN_IN_OPEN_MS).toBe(3 * 3_600_000);
  });

  it("keeps the one in use, and one that waits for a new sign-in", async () => {
    const b = await serviceBusiness(service);
    const { nonce } = await press(b, "instagram");
    const kept = service.finishSignIn();
    expect((await comeBack(b, nonce)).kind).toBe("connected");
    expect(await look(b, 4)).toEqual({ looked: 1, removed: 0 });
    await db
      .update(connections)
      .set({ status: "paused", last_error: "asks for a new sign-in" })
      .where(eq(connections.account_id, b.account_id));
    await press(b, "instagram");
    expect(await look(b, 4)).toEqual({ looked: 1, removed: 0 });
    expect(service.accounts.map((a) => a.id)).toEqual([kept.id]);
  });

  it("never looks at a business that opened no sign-in", async () => {
    const b = await serviceBusiness(service);
    const theirs = service.account({ platform: "instagram", profileId: `prof-${b.account_id}` });
    expect(await look(b, 24)).toEqual({ looked: 0, removed: 0 });
    expect(service.accounts.map((a) => a.id)).toEqual([theirs.id]);
  });
});

describe("signing in again", () => {
  it("a paused connection comes back with its posts, and they go out once", async () => {
    const b = await serviceBusiness(service);
    const first = await press(b, "instagram");
    const account = service.finishSignIn();
    await comeBack(b, first.nonce);
    const { item_id } = await b.approved("instagram");
    account.needsReconnection = true;
    await b.run();
    expect((await postingServiceView(b.account_id))!.cards[0]).toMatchObject({
      state: "sign_in_again",
      next: "sign_in_again",
      route: null,
    });
    // The same account, asked for by its id there.
    const second = await press(b, "instagram");
    expect(service.sent("POST", "/connections").at(-1)!.body).toMatchObject({
      reconnectAccountId: account.id,
    });
    account.needsReconnection = false;
    const c = [...service.connections.values()].at(-1)!;
    c.status = "connected";
    c.accountIds = [account.id];
    expect((await comeBack(b, second.nonce)).kind).toBe("connected");
    expect(await itemRow(item_id)).toMatchObject({ status: "queued", paused_connection_id: null });
    await b.run();
    expect((await itemRow(item_id)).status).toBe("published");
    expect(service.posts).toHaveLength(1);
  });
});

describe("signing in to another account", () => {
  it("the old one is removed at the service, and asked for again until it is", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const old = b.connected.instagram!;
    await db
      .update(connections)
      .set({ status: "paused" })
      .where(eq(connections.id, old.connection_id));
    const { nonce } = await press(b, "instagram");
    const account = service.finishSignIn({ platformUserId: "17841400000000222" });
    service.state.removal = "running";
    expect((await comeBack(b, nonce)).kind).toBe("connected");
    service.state.removal = "succeeded";
    const asked = await finishServiceRemovals({
      client: service.client,
      sleep: noSleep,
      accountIds: [b.account_id],
    });
    expect(asked).toEqual({ asked: 1, removed: 1 });
    expect(service.accounts.map((a) => a.id)).toEqual([account.id]);
  });
});

describe("disconnect", () => {
  it("posting ends here at once and the account is removed there", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram", "facebook"] });
    const { connection_id, account } = b.connected.instagram!;
    const out = await disconnectPostingService({
      accountId: b.account_id,
      connectionId: connection_id,
      client: service.client,
      sleep: noSleep,
    });
    expect(out).toMatchObject({ platform: "instagram", removed: true });
    expect(service.sent("DELETE", `/accounts/${account.id}`)[0]!.query.get("purge")).toBe("true");
    const row = (await listExecutionConnections(b.account_id)).find((c) => c.id === connection_id);
    expect(row?.status).toBe("disconnected");
    // The Page is its own permission and stays.
    expect((await live(b.account_id)).map((c) => c.provider)).toEqual(["facebook_service"]);
  });

  it("beside the business's own sign-in: what waited for this one is asked again on the new way", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const waiting = await b.approved("instagram");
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
    const card = (await postingServiceView(b.account_id))!.cards[0]!;
    expect(card).toMatchObject({ route: "own", leftover: { waiting: 1, can_come_down: 0 } });
    const out = await disconnectPostingService({
      accountId: b.account_id,
      connectionId: b.connected.instagram!.connection_id,
      client: service.client,
      sleep: noSleep,
    });
    expect(out.asked_again).toBe(1);
    const row = await itemRow(waiting.item_id);
    // A draft again, with a new proposal that goes the business's own way, not yet approved.
    expect(row.status).toBe("drafted");
    expect(row.publish_proposal_id).not.toBe(waiting.proposal_id);
    const [asked] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, row.publish_proposal_id!));
    expect(asked).toMatchObject({ status: "pending" });
    expect((asked!.action as { detail: object }).detail).not.toHaveProperty("route");
    const [old] = await db.select().from(proposals).where(eq(proposals.id, waiting.proposal_id));
    expect(old!.status).toBe("expired");
    const lines = await db
      .select({ detail: watchActivity.detail })
      .from(watchActivity)
      .where(eq(watchActivity.profile_id, b.profile_id));
    expect(lines.map((l) => l.detail)).toContain(askedAgainLine("instagram", 1));
  });

  it("with no other sign-in, what waited stays approved and is not asked again", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const waiting = await b.approved("instagram");
    const out = await disconnectPostingService({
      accountId: b.account_id,
      connectionId: b.connected.instagram!.connection_id,
      client: service.client,
      sleep: noSleep,
    });
    expect(out.asked_again).toBe(0);
    expect((await itemRow(waiting.item_id)).status).toBe("queued");
  });

  it("the service not answering doesn't keep the permission: the daily job asks again", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    service.state.down = { status: 503, code: null };
    const out = await disconnectPostingService({
      accountId: b.account_id,
      connectionId: b.connected.instagram!.connection_id,
      client: service.client,
      sleep: noSleep,
    });
    expect(out.removed).toBe(false);
    expect(await live(b.account_id)).toHaveLength(0);
    service.state.down = null;
    const again = () =>
      finishServiceRemovals({
        client: service.client,
        sleep: noSleep,
        accountIds: [b.account_id],
      });
    expect(await again()).toEqual({ asked: 1, removed: 1 });
    expect(service.accounts).toHaveLength(0);
    expect(await again()).toEqual({ asked: 0, removed: 0 });
  });

  it("what is to be removed is written down before the service is asked anything", async () => {
    service.state.legs = [{ status: "pending" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { connection_id, account } = b.connected.instagram!;
    const { item_id } = await b.approved("instagram");
    await b.run();
    await db.execute(
      `update executions set started_at = now() - interval '1 hour' where profile_id = '${b.profile_id}'`,
    );
    await db.update(contentItems).set({ media_path: null }).where(eq(contentItems.id, item_id));
    const rowNow = async () =>
      (await db.select().from(connections).where(eq(connections.id, connection_id)))[0];
    // Taking the waiting post back is the first call: a run cut off there must not lose the id.
    const seen: unknown[] = [];
    const watched = {
      ...service.client,
      postRead: async (id: string) => {
        const row = await rowNow();
        seen.push({ status: row?.status, cursor: row?.cursor });
        return service.client.postRead(id);
      },
    };
    await disconnectPostingService({
      accountId: b.account_id,
      connectionId: connection_id,
      client: watched,
      sleep: noSleep,
    });
    expect(seen[0]).toEqual({ status: "disconnected", cursor: `remove:${account.id}` });
    // Confirmed gone, so the daily job has nothing left to ask.
    expect((await rowNow())?.cursor).toBeNull();
  });

  it("a post still waiting there is taken back first", async () => {
    service.state.legs = [{ status: "pending" }];
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { item_id } = await b.approved("instagram");
    await b.run();
    expect((await itemRow(item_id)).status).toBe("publishing");
    await db.execute(
      `update executions set started_at = now() - interval '1 hour' where profile_id = '${b.profile_id}'`,
    );
    // The render's store is Vercel Blob on this path; the row alone says the post was taken back.
    await db.update(contentItems).set({ media_path: null }).where(eq(contentItems.id, item_id));
    await disconnectPostingService({
      accountId: b.account_id,
      connectionId: b.connected.instagram!.connection_id,
      client: service.client,
      sleep: noSleep,
    });
    expect(service.posts[0]!.gone).toBe(true);
    expect((await itemRow(item_id)).status).toBe("failed");
  });

  it("another business's connection isn't found", async () => {
    const mine = await serviceBusiness(service, { connect: ["instagram"] });
    const other = await serviceBusiness(service);
    await expect(
      disconnectPostingService({
        accountId: other.account_id,
        connectionId: mine.connected.instagram!.connection_id,
        client: service.client,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await live(mine.account_id)).toHaveLength(1);
    expect(service.calls).toHaveLength(0);
  });
});

describe("what the screens read", () => {
  it("every platform: what is connected, as whom, by which route, what next", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const view = await postingServiceView(b.account_id);
    expect(view).toMatchObject({
      confirm_word: "allow",
      cards: [
        {
          platform: "instagram",
          state: "connected",
          route: "service",
          as: { handle: "corner_shop" },
          connection_id: b.connected.instagram!.connection_id,
          next: "none",
          can_take_down: false,
        },
        {
          platform: "facebook",
          state: "not_connected",
          route: null,
          as: null,
          connection_id: null,
          next: "sign_in",
          can_take_down: true,
        },
        {
          platform: "tiktok",
          name: "TikTok",
          state: "not_connected",
          route: null,
          as: null,
          connection_id: null,
          next: "sign_in",
          can_take_down: false,
        },
      ],
    });
    expect(JSON.stringify(view)).not.toMatch(new RegExp(`${FAKE_KEY}|prof-|acc_`));
  });

  it("when its figures were last read, and whether the last read failed, never why", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const { connection_id } = b.connected.instagram!;
    const said = async () => {
      const view = await postingServiceView(b.account_id);
      const ig = view?.cards.find((c) => c.platform === "instagram");
      expect(JSON.stringify(view)).not.toContain("secret reason");
      return [ig?.last_read == null ? null : Date.parse(ig.last_read), ig?.last_read_failed];
    };
    const ran = (started_at: string, ok: boolean, kind = "readback") =>
      db.insert(connectorSyncs).values({
        connection_id,
        account_id: b.account_id,
        started_at,
        kind,
        duration_ms: 1,
        pages: 0,
        observations_upserted: 0,
        ok,
        error: ok ? null : "secret reason",
      });
    expect(await said()).toEqual([null, false]);
    await ran("2026-12-27T06:00:00Z", true);
    const good = Date.parse("2026-12-27T06:00:00Z");
    expect(await said()).toEqual([good, false]);
    // A newer one that failed keeps the time of the one that worked.
    await ran("2026-12-28T06:00:00Z", false);
    expect(await said()).toEqual([good, true]);
    await ran("2026-12-29T06:00:00Z", true);
    expect(await said()).toEqual([Date.parse("2026-12-29T06:00:00Z"), false]);
  });

  it("the business's own sign-in is named as the route, and nothing is asked", async () => {
    const b = await serviceBusiness(service);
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
    const card = async (p: ServicePlatform) =>
      (await postingServiceView(b.account_id))!.cards.find((c) => c.platform === p);
    for (const p of ["instagram", "facebook"] as const) {
      expect(await card(p)).toMatchObject({ state: "connected", route: "own", next: "none" });
    }
    // Meta's says nothing about TikTok; TikTok's own does.
    expect(await card("tiktok")).toMatchObject({ state: "not_connected", route: null });
    await ownTikTok(b);
    expect(await card("tiktok")).toMatchObject({
      state: "connected",
      route: "own",
      as: { name: "Corner shop", handle: "corner_shop" },
    });
  });

  it("beside the business's own sign-in: what is still read through the service, and only while it is", async () => {
    const b = await serviceBusiness(service, {
      connect: ["tiktok"],
      areas: ["posting", "analytics", "comments", "messaging"],
    });
    await ownTikTok(b);
    const { connection_id } = b.connected.tiktok!;
    const reads = async (areas?: object) => {
      if (areas !== undefined) {
        await db
          .update(socialAccounts)
          .set({ areas: { posting: "granted", analytics: "granted", ...areas } })
          .where(eq(socialAccounts.connection_id, connection_id));
      }
      const card = (await postingServiceView(b.account_id))!.cards.find(
        (c) => c.platform === "tiktok",
      );
      expect(card).toMatchObject({ route: "own", connection_id });
      return card!.leftover?.reads;
    };
    expect(await reads()).toBe("both");
    expect(await reads({ comments: "granted", messaging: "missing" })).toBe("comments");
    expect(await reads({ comments: "missing", messaging: "granted" })).toBe("messages");
    expect(await reads({ comments: "missing", messaging: "not_requested" })).toBeNull();
    // The hourly check reads only what is connected.
    await db.update(connections).set({ status: "paused" }).where(eq(connections.id, connection_id));
    expect(await reads({ comments: "granted", messaging: "granted" })).toBeNull();
  });

  it("when what was given was last read is on the card, and right after a sign-in it is not yet", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const read = async () =>
      (await postingServiceView(b.account_id))!.cards.find((c) => c.platform === "instagram")!
        .areas_read_at;
    await giveMore(b, "instagram");
    expect(await read()).toBeNull();
    await db
      .update(socialAccounts)
      .set({ areas_read_at: "2027-01-10T04:50:00Z" })
      .where(eq(socialAccounts.connection_id, b.connected.instagram!.connection_id));
    expect(Date.parse((await read())!)).toBe(Date.parse("2027-01-10T04:50:00Z"));
  });

  it("closed to everyone but a marked test store, and one already connected keeps its card", async () => {
    put("POSTING_SERVICE_OPEN_TO", undefined);
    const b = await serviceBusiness(service);
    expect(await postingServiceView(b.account_id)).toBeNull();
    await expect(press(b, "instagram")).rejects.toMatchObject({ reason: "not_open", status: 403 });
    expect(service.sent("POST", "/connections")).toHaveLength(0);

    await db
      .update(businessProfiles)
      .set({
        test_store_since: new Date().toISOString(),
        test_store_by: "t",
        test_store_reason: "t",
      })
      .where(eq(businessProfiles.id, b.profile_id));
    expect((await postingServiceView(b.account_id))!.cards).toHaveLength(3);
    expect((await press(b, "instagram")).url).toBeTruthy();

    const held = await serviceBusiness(service, { connect: ["instagram"] });
    // Only what is held: the other two are left to the business's own sign-in.
    const cards = (await postingServiceView(held.account_id))!.cards;
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ platform: "instagram", state: "connected", route: "service" });
    // Signed out meanwhile: no new sign-in is offered where none can be made.
    const pause = { status: "paused" as const };
    await db.update(connections).set(pause).where(eq(connections.account_id, held.account_id));
    const paused = (await postingServiceView(held.account_id))!.cards;
    expect(paused).toHaveLength(1);
    expect(paused[0]).toMatchObject({ state: "not_working", next: "none", trouble: null });
    put("POSTING_SERVICE_OPEN_TO", "everyone");
    const open = (await postingServiceView(held.account_id))!.cards;
    expect(open).toHaveLength(3);
    expect(open[0]).toMatchObject({ state: "sign_in_again", next: "sign_in_again" });
  });

  it("without the key only what is held has a card, to disconnect it, and nobody can sign in", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const none = await serviceBusiness(service);
    put("ZERNIO_API_KEY", undefined);
    expect(await postingServiceView(none.account_id)).toBeNull();
    const view = await postingServiceView(b.account_id);
    expect(view!.cards).toHaveLength(1);
    expect(view!.cards[0]).toMatchObject({
      platform: "instagram",
      state: "not_working",
      route: null,
      trouble: null,
      next: "none",
      connection_id: b.connected.instagram!.connection_id,
    });
    const at = (path: string, method = "GET") =>
      new NextRequest(`${ORIGIN}/api/connections/posting-service${path}`, { method });
    expect((await start.GET(at("/start"))).status).toBe(404);
    expect((await start.POST(at("/start", "POST"))).status).toBe(404);
    expect((await callback.GET(at("/callback"))).status).toBe(404);
  });

  it("the way back carries closed codes only, and the cookie stays on these routes", () => {
    expect(
      postingServiceReturnUrl(ORIGIN, { kind: "failed", platform: "facebook", reason: "no_pages" }),
    ).toBe("https://app.test/connections?posting=error&platform=facebook&reason=no_pages");
    for (const [kept, said] of [
      [true, "yes"],
      [false, "no"],
    ] as const) {
      const failed = {
        kind: "failed",
        platform: "instagram",
        reason: "permissions",
        kept,
      } as const;
      expect(postingServiceReturnUrl(ORIGIN, failed)).toBe(
        `https://app.test/connections?posting=error&platform=instagram&reason=permissions&kept=${said}`,
      );
    }
    expect(postingServiceReturnUrl(ORIGIN, { kind: "connected", platform: "instagram" })).toBe(
      "https://app.test/connections?posting=connected&platform=instagram",
    );
    expect(postingServiceCookieOptions(ORIGIN)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api/connections/posting-service",
    });
    for (const f of ["start", "callback"]) {
      const source = readFileSync(
        join(process.cwd(), `app/api/connections/posting-service/${f}/route.ts`),
        "utf8",
      );
      expect(source).toContain('requireRole(session, "write_access.manage")');
    }
  });
});

it("a press nobody came back from is cleared like every other", async () => {
  const b = await serviceBusiness(service);
  await press(b, "instagram");
  await press(b, "instagram");
  const rows = await db
    .select()
    .from(connectAttempts)
    .where(eq(connectAttempts.account_id, b.account_id));
  expect(rows).toHaveLength(1);
  expect(rows[0]!.encrypted_handoff).toBeNull();
});
