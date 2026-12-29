// Signing in to Instagram and a Facebook Page through the posting service
// (TASKS-TEDI 144), against a fake of the service and the real database.
//
// What these hold, each with a passing and a failing case:
//   · the state is one press's: another business's, another person's, another
//     browser's, an old one and one already used connect nothing
//   · what was connected is asked of the service, never read from the address
//   · opened for posting and figures and nothing else, or refused and removed
//   · a consent on record per platform; ids stored, encrypted, never a key
//   · disconnect ends posting at once and says whether the account is gone there

import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as callback from "../../app/api/connections/posting-service/callback/route";
import * as base from "../../app/api/connections/posting-service/route";
import * as start from "../../app/api/connections/posting-service/start/route";
import { db } from "../../db";
import {
  businessProfiles,
  connectAttempts,
  connections,
  contentItems,
  decisionLog,
} from "../../db/schema";
import {
  cleanUpServiceBusinesses,
  itemRow,
  noSleep,
  serviceBusiness,
} from "../content/posting-service-fixture";
import type { ServiceBusiness } from "../content/posting-service-fixture";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { FakePostingService } from "../posting-service/fake";
import type { ServicePlatform } from "../posting-service/client";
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
  completePostingServiceLogin,
  disconnectPostingService,
  finishServiceRemovals,
  postingServiceCookieOptions,
  postingServiceReturnUrl,
  postingServiceView,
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
  over: { state?: string | null; error?: string; missing?: string; now?: Date } = {},
) =>
  completePostingServiceLogin({
    accountId: b.account_id,
    userId: b.user_id,
    query: {
      state: over.state === undefined ? stateSent() : over.state,
      error: over.error ?? null,
      missing_permissions: over.missing ?? null,
    },
    nonceCookie: nonce,
    client: service.client,
    ...(over.now ? { now: over.now } : {}),
  });

const live = async (accountId: string) =>
  (await db.select().from(connections).where(eq(connections.account_id, accountId))).filter(
    (c) => c.status !== "disconnected",
  );

describe("the press", () => {
  it("opens one platform in the business's own profile, for posting and figures only", async () => {
    const b = await serviceBusiness(service);
    const { url } = await press(b, "facebook");
    expect(new URL(url).host).toBe("zernio.com");
    expect(service.profiles).toEqual([{ id: expect.any(String), externalId: b.account_id }]);
    const sent = service.sent("POST", "/connections")[0]!.body as Record<string, unknown>;
    expect(sent).toMatchObject({
      platform: "facebook",
      profileId: service.profiles[0]!.id,
      scopes: ["posting", "analytics"],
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
        "posting_service.publish_instagram",
        "posting_service.read_instagram_figures",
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
      [["posting", "analytics", "messages"], undefined],
      [["posting"], undefined],
      [null, undefined],
      [["posting", "analytics"], "instagram_manage_insights"],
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
    expect(areasMatch(["posting", "analytics", "portfolio"], false)).toBe(false);
    expect(areasMatch(["posting", "analytics", "portfolio"], true)).toBe(true);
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
  it("both platforms: what is connected, as whom, by which route, what next", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    const view = await postingServiceView(b.account_id);
    expect(view).toMatchObject({
      confirm_word: "allow",
      real_posting_on: true,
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
      ],
    });
    expect(JSON.stringify(view)).not.toMatch(new RegExp(`${FAKE_KEY}|prof-|acc_`));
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
    for (const card of (await postingServiceView(b.account_id))!.cards) {
      expect(card).toMatchObject({ state: "connected", route: "own", next: "none" });
    }
  });

  it("closed to everyone but a marked test store, and one already connected keeps its card", async () => {
    put("POSTING_SERVICE_OPEN_TO", undefined);
    const b = await serviceBusiness(service);
    expect(await postingServiceView(b.account_id)).toBeNull();
    await expect(press(b, "instagram")).rejects.toMatchObject({ reason: "refused", status: 403 });
    expect(service.sent("POST", "/connections")).toHaveLength(0);

    await db
      .update(businessProfiles)
      .set({
        test_store_since: new Date().toISOString(),
        test_store_by: "t",
        test_store_reason: "t",
      })
      .where(eq(businessProfiles.id, b.profile_id));
    expect((await postingServiceView(b.account_id))!.cards).toHaveLength(2);
    expect((await press(b, "instagram")).url).toBeTruthy();

    const held = await serviceBusiness(service, { connect: ["instagram"] });
    expect((await postingServiceView(held.account_id))!.cards[0]).toMatchObject({
      state: "connected",
      route: "service",
    });
  });

  it("without the key there is nothing: no read model, and every route is absent", async () => {
    const b = await serviceBusiness(service, { connect: ["instagram"] });
    put("ZERNIO_API_KEY", undefined);
    expect(await postingServiceView(b.account_id)).toBeNull();
    const at = (path: string, method = "GET") =>
      new NextRequest(`${ORIGIN}/api/connections/posting-service${path}`, { method });
    expect((await base.GET()).status).toBe(404);
    expect((await base.DELETE(at("", "DELETE"))).status).toBe(404);
    expect((await start.GET(at("/start"))).status).toBe(404);
    expect((await start.POST(at("/start", "POST"))).status).toBe(404);
    expect((await callback.GET(at("/callback"))).status).toBe(404);
  });

  it("the way back carries closed codes only, and the cookie stays on these routes", () => {
    expect(
      postingServiceReturnUrl(ORIGIN, { kind: "failed", platform: "facebook", reason: "no_pages" }),
    ).toBe("https://app.test/connections?posting=error&platform=facebook&reason=no_pages");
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
