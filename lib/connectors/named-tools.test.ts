// The "you said you use this" reminders (TASKS-TEDI item 26): only for what
// the list on Getting started says is left to connect, and never again once
// put away. The table is held to that list and to the rows /connections draws.

import "dotenv/config";
import { readFileSync, readdirSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accountModules,
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
} from "../../db/schema";
import { sectionOfFieldKey } from "../profile/sections";
import {
  NAMED_PLATFORMS,
  PLATFORMS,
  connectReminders,
  isNamedPlatform,
  placeOf,
  putReminderAway,
  remindersFor,
} from "./named-tools";
import type { WantedPlatform } from "./wanted";
import { isWantedId } from "./wanted";
import { readWanted, setNeeded } from "./wanted-read";

describe("the table", () => {
  // The list on Getting started and /connections (wanted.ts) and these reminders say one thing.
  it("is known by the same id to the list of platforms to connect", () => {
    for (const p of NAMED_PLATFORMS) {
      expect(isWantedId(p), p).toBe(true);
      expect(isNamedPlatform(p), p).toBe(true);
    }
    expect(isNamedPlatform("etsy")).toBe(false);
  });

  it("has each platform's own place on Connections", () => {
    for (const p of NAMED_PLATFORMS) {
      expect(PLATFORMS[p].href()).toMatch(/^\/connections\?tab=(read|write)&focus=cn-/);
    }
  });

  it("leads to a place Connections really draws", () => {
    const dir = "components/connections";
    const drawn = readdirSync(dir)
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => readFileSync(`${dir}/${f}`, "utf8"))
      .join("\n");
    // The rows of what is read are drawn from a list, one id per provider.
    expect(drawn).toContain("id={`cn-src-${row.id}`}");
    for (const p of NAMED_PLATFORMS) {
      const place = new URLSearchParams(PLATFORMS[p].href().split("?")[1]).get("focus") ?? "";
      if (place.startsWith("cn-src-")) {
        expect(place.slice(7)).toBe(p);
      } else {
        // Once: the page goes to the first one it finds. A card drawn per group names its id in code.
        const ids = drawn.match(new RegExp(`(?<!labelledby=)"${place}"`, "g")) ?? [];
        expect(ids, `${p}: ${place}`).toHaveLength(1);
      }
    }
  });
});

describe("who is reminded about what", () => {
  const list = (...of: [string, WantedPlatform["state"]][]) =>
    of.map(([id, state]) => ({ id, state }));
  const platforms = (...i: Parameters<typeof remindersFor>) =>
    remindersFor(...i).map((r) => r.platform);

  it("reminds about what is left to connect, Google reviews too", () => {
    const wanted = list(["shopify", "to_connect"], ["google_business_reviews", "to_connect"]);
    expect(platforms(wanted, new Set())).toEqual(["shopify", "google_business_reviews"]);
    expect(platforms(wanted, new Set(["google_business_reviews"]))).toEqual(["shopify"]);
  });

  it("never about what is connected, needs fixing, can't be connected or isn't needed", () => {
    expect(
      platforms(
        list(
          ["shopify", "connected"],
          ["stripe", "needs_fixing"],
          ["etsy", "not_yet"],
          ["square", "not_needed"],
        ),
        new Set(),
      ),
    ).toEqual([]);
  });
});

describe("where one is connected or put right", () => {
  it("is its own sign-in to connect it, and its row to put it right", () => {
    expect(placeOf({ id: "google_ads", state: "to_connect" })).toBe(PLATFORMS.google_ads.href());
    expect(placeOf({ id: "google_ads", state: "needs_fixing" })).toBe(
      "/connections?tab=read&focus=cn-src-google_ads",
    );
  });

  it("is nowhere while there is nothing to press", () => {
    expect(placeOf({ id: "shopify", state: "connected" })).toBeNull();
    expect(placeOf({ id: "shopify", state: "not_needed" })).toBeNull();
    expect(placeOf({ id: "etsy", state: "not_yet" })).toBeNull();
  });
});

describe("one business, from the database", () => {
  let accountId: string;
  let profileId: string;
  const at = "2026-12-03T10:00:00.000Z";
  const now = async () => (await connectReminders(accountId, profileId)).map((r) => r.platform);

  beforeAll(async () => {
    const [account] = await db
      .insert(accounts)
      .values({ reporting_currency: "EUR", locale: "en" })
      .returning();
    accountId = account!.id;
    const [profile] = await db
      .insert(businessProfiles)
      .values({ account_id: accountId, schema_version: "1.0.0" })
      .returning();
    profileId = profile!.id;
    const row = (field_key: string, value: unknown, kind: string) => ({
      profile_id: profileId,
      section: sectionOfFieldKey(field_key),
      field_key,
      value,
      status: "answered" as const,
      confidence: "0.750",
      source: { kind } as never,
      observed_at: at,
      recorded_at: at,
    });
    await db.insert(fieldRecords).values([
      row("presence.platforms", [{ code: "shopify" }], "owner_input"),
      row("tooling.tools", "Stripe for payments", "conversation"),
      // Ads that stopped: nothing to connect, in the bell or on the list.
      row("marketing.ad_platforms", [{ code: "facebook_ads" }], "owner_input"),
      row("marketing.advertising_status", { code: "previously" }, "owner_input"),
      // Read on their page, not said by them.
      row("marketing.social_accounts", "facebook.com/fernhill", "web_research"),
      // A channel since taken off the list.
      row(`channels.${crypto.randomUUID()}.platform`, { code: "instagram" }, "owner_input"),
    ]);
  });

  afterAll(async () => {
    await db.delete(connections).where(eq(connections.account_id, accountId));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
    await db.delete(accounts).where(eq(accounts.id, accountId));
  });

  it("reminds, stops once connected, starts again if disconnected, and stays away once put away", async () => {
    expect(await now()).toEqual(["shopify", "stripe"]);

    const [held] = await db
      .insert(connections)
      .values({ account_id: accountId, provider: "shopify", status: "paused" })
      .returning();
    expect(await now()).toEqual(["stripe"]); // paused has its own line in the bell
    await db
      .update(connections)
      .set({ status: "disconnected" })
      .where(eq(connections.id, held!.id));
    expect(await now()).toEqual(["shopify", "stripe"]);

    await putReminderAway(accountId, "stripe");
    await putReminderAway(accountId, "stripe"); // twice is the same as once
    expect(await now()).toEqual(["shopify"]);
    // "I don't need this one" ends the reminder and the wait for it, and can be taken back.
    const standing = async () =>
      (await readWanted(accountId, profileId)).map((p) => [p.id, p.state]);
    expect(await standing()).toEqual([
      ["shopify", "to_connect"],
      ["stripe", "to_connect"],
    ]);
    await setNeeded(accountId, "shopify", false);
    expect(await now()).toEqual([]);
    expect((await standing())[0]).toEqual(["shopify", "not_needed"]);
    await setNeeded(accountId, "shopify", true);
    expect(await now()).toEqual(["shopify"]);
    expect((await standing())[0]).toEqual(["shopify", "to_connect"]);
    const switches = await db
      .select()
      .from(accountModules)
      .where(and(eq(accountModules.account_id, accountId), eq(accountModules.enabled, false)));
    expect(switches).toHaveLength(1);
  });
});
