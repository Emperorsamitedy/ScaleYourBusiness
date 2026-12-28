// Renewal of one-button access — TASKS-TEDI 120. A real stored connection, the
// real provider modules and the real sync; only the platforms are fake.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import {
  accounts,
  businessProfiles,
  connectorSyncs,
  connections,
  fieldRecords,
  metricObservations,
} from "../../../db/schema";
import { bootstrapIntake } from "../../intake/service";
import { decryptSecret, encryptSecret } from "../secrets";
import { MAX_CONSECUTIVE_FAILURES, syncConnection } from "../sync";
import { AccessEndedError } from "./errors";
import type { HeldAccess } from "./held";
import { heldAccess } from "./held";
import type { FakePlatformOptions, FakePlatforms } from "./platforms-fake";
import { FAKE_ENV, FAKE_SHOP, fakePlatforms } from "./platforms-fake";
import { renewalDue, usableSecret } from "./renew";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const made: { account_id: string; profile_id: string }[] = [];
const saved = { ...process.env };
let fake: FakePlatforms | null = null;

const platforms = (options: FakePlatformOptions = {}) => (fake = fakePlatforms(options));

beforeAll(() => {
  Object.assign(process.env, FAKE_ENV);
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in tests")));
  for (const to of ["log", "warn", "error"] as const) {
    vi.spyOn(console, to).mockImplementation(() => undefined);
  }
});
afterEach(() => {
  fake?.restore();
  fake = null;
});
afterAll(async () => {
  for (const k of Object.keys(FAKE_ENV)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.unstubAllGlobals();
  for (const s of made) {
    const rows = await db
      .select()
      .from(connections)
      .where(eq(connections.account_id, s.account_id));
    for (const { id } of rows) {
      await db.delete(metricObservations).where(eq(metricObservations.connection_id, id));
      await db.delete(connectorSyncs).where(eq(connectorSyncs.connection_id, id));
    }
    await db.delete(connections).where(eq(connections.account_id, s.account_id));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

type Renewed = "square" | "stripe" | "shopify";

const EXTRA: Record<Renewed, Record<string, string>> = {
  square: {
    environment: "production",
    access_token: "square-access-token-first",
    refresh_token: "square-renewal",
  },
  stripe: {
    scope: "stripe_apps",
    access_token: "stripe-access-1",
    refresh_token: "stripe-renewal-1",
  },
  shopify: {
    shop: FAKE_SHOP,
    scope: "read_orders,read_products",
    access_token: "shpat_fakeAccessToken",
    refresh_token: "shprt_first",
  },
};

/** A connection made with the button `age` ago, whose access ends in `left`. */
async function stored(platform: Renewed, left: number, age = 29 * DAY) {
  const boot = await bootstrapIntake();
  made.push(boot);
  const now = Date.now();
  const held = {
    via: "one_button",
    obtained_at: new Date(now - age).toISOString(),
    expires_at: new Date(now + left).toISOString(),
    ...EXTRA[platform],
  } as HeldAccess;
  const [row] = await db
    .insert(connections)
    .values({
      account_id: boot.account_id,
      provider: platform,
      status: "connected",
      encrypted_secret: encryptSecret(JSON.stringify(held)),
      granted_scopes: ["read_orders"],
    })
    .returning();
  return row!;
}

const rowNow = async (id: string) =>
  (await db.select().from(connections).where(eq(connections.id, id)))[0]!;
const heldNow = async (id: string) =>
  heldAccess(decryptSecret((await rowNow(id)).encrypted_secret as string))!;

describe("when access is renewed", () => {
  const held = (over: Partial<HeldAccess>): HeldAccess =>
    ({ via: "one_button", access_token: "a", refresh_token: "r", ...over }) as HeldAccess;
  const now = new Date("2026-12-28T12:00:00Z");
  const inMs = (ms: number) => new Date(now.getTime() + ms).toISOString();

  it("a quarter of an hour before it ends, not sooner", () => {
    const at = (left: number) =>
      renewalDue("stripe", held({ obtained_at: inMs(-HOUR), expires_at: inMs(left) }), now);
    expect(at(14 * 60_000)).toBe(true);
    expect(at(-HOUR)).toBe(true);
    expect(at(30 * 60_000)).toBe(false);
  });

  it("Square's after six days, though it lasts thirty", () => {
    const at = (days: number) =>
      renewalDue(
        "square",
        held({ obtained_at: inMs(-days * DAY), expires_at: inMs(20 * DAY) }),
        now,
      );
    expect(at(6)).toBe(true);
    expect(at(5)).toBe(false);
  });
});

describe.each(["square", "stripe", "shopify"] as const)("%s", (platform) => {
  it("ended access is renewed before the read, stored anew and encrypted", async () => {
    const f = platforms();
    const row = await stored(platform, -HOUR);
    const outcome = await syncConnection(row.id);
    expect(outcome.ok).toBe(true);
    const renewals = f.tokenCalls.filter((c) => c.sent["grant_type"] === "refresh_token");
    expect(renewals).toHaveLength(1);
    const held = await heldNow(row.id);
    expect(Date.parse(held.expires_at)).toBeGreaterThan(Date.now());
    expect(held.refresh_token).toBe(
      { square: "square-renewal", stripe: "stripe-renewal-2", shopify: "shprt_second" }[platform],
    );
    expect((await rowNow(row.id)).encrypted_secret).not.toContain(held.access_token);
  });

  it("access that still holds is used as it is", async () => {
    const f = platforms();
    const row = await stored(platform, 20 * HOUR, HOUR);
    const before = (await rowNow(row.id)).encrypted_secret;
    expect(heldAccess(await usableSecret(row))?.access_token).toBe(EXTRA[platform]["access_token"]);
    expect(f.tokenCalls).toEqual([]);
    expect((await rowNow(row.id)).encrypted_secret).toBe(before);
  });

  it("two reads at once renew once", async () => {
    const f = platforms();
    const row = await stored(platform, -HOUR);
    const [a, b] = await Promise.all([usableSecret(row), usableSecret(row)]);
    expect(a).toBe(b);
    expect(f.tokenCalls).toHaveLength(1);
  });

  it("the renewal is refused for good: the connection stops at once and says to connect again", async () => {
    platforms({
      token: () => ({
        status: platform === "square" ? 401 : 400,
        body: { error: "invalid_grant" },
      }),
    });
    const row = await stored(platform, -HOUR);
    expect((await syncConnection(row.id)).ok).toBe(false);
    const after = await rowNow(row.id);
    expect(after).toMatchObject({ status: "failed", failure_count: 1 });
    expect(after.last_error).toContain(
      `${platform}: the permission you gave ScaleX has ended. Connect it again and sign in`,
    );
  });

  it("no answer: tried three times, counted as one failure, still connected", async () => {
    const f = platforms({ token: () => "silence" });
    const row = await stored(platform, -HOUR);
    await syncConnection(row.id);
    expect(f.tokenCalls).toHaveLength(3);
    const after = await rowNow(row.id);
    expect(after).toMatchObject({ status: "connected", failure_count: 1 });
    expect(MAX_CONSECUTIVE_FAILURES).toBeGreaterThan(1);
    // What was held is not lost to a bad minute.
    expect((await heldNow(row.id)).refresh_token).toBe(EXTRA[platform]["refresh_token"]);
  });

  it("no answer while the old access still holds: read with that", async () => {
    platforms({ token: () => "silence" });
    const row = await stored(platform, 10 * 60_000);
    expect(heldAccess(await usableSecret(row))?.access_token).toBe(EXTRA[platform]["access_token"]);
  });

  it("disconnected while renewing: what was wiped stays wiped", async () => {
    platforms();
    const row = await stored(platform, -HOUR);
    await db
      .update(connections)
      .set({ status: "disconnected", encrypted_secret: null })
      .where(eq(connections.id, row.id));
    await expect(usableSecret(row)).rejects.toThrow();
    expect((await rowNow(row.id)).encrypted_secret).toBeNull();
  });
});

describe("what isn't an owner's doing", () => {
  it("ScaleX's own keys refused, or switched off: the connection isn't stopped", async () => {
    platforms({ token: () => ({ status: 401, body: { error: "invalid_client" } }) });
    const row = await stored("stripe", -HOUR);
    await syncConnection(row.id);
    expect(await rowNow(row.id)).toMatchObject({ status: "connected", failure_count: 1 });

    delete process.env.STRIPE_APP_KEY;
    await expect(usableSecret(row)).rejects.not.toBeInstanceOf(AccessEndedError);
    process.env.STRIPE_APP_KEY = FAKE_ENV["STRIPE_APP_KEY"];
  });

  it("a renewal that comes back able to write is not used", async () => {
    platforms({ shopifyTokenScopes: ["read_orders", "write_orders"] });
    const row = await stored("shopify", -HOUR);
    await expect(usableSecret(row)).rejects.toBeInstanceOf(AccessEndedError);
    expect((await heldNow(row.id)).refresh_token).toBe("shprt_first");
  });

  it("a pasted key passes through untouched", async () => {
    const f = platforms();
    const row = await stored("stripe", HOUR);
    const pasted = { ...row, encrypted_secret: encryptSecret("rk_test_pastedKeyOfTheOwners") };
    expect(await usableSecret(pasted)).toBe("rk_test_pastedKeyOfTheOwners");
    expect(f.tokenCalls).toEqual([]);
  });
});
