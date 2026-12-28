// The "you said you use this" reminders (TASKS-TEDI item 26): only for what
// the person named, what can be connected here and is not, and never again
// once put away. The table is held to the question bank and to the
// connection registries, so a code or a connector that goes is noticed.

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
import { isExecutionProviderId } from "../execution/scopes";
import type { NamedPlatform } from "./named-tools";
import {
  ANSWER_CODES,
  CHANNEL_PLATFORM,
  NAMED_PLATFORMS,
  PLATFORMS,
  TOOLS_FIELD,
  connectReminders,
  namedIn,
  putReminderAway,
  remindersFor,
} from "./named-tools";
import { sectionOfFieldKey } from "../profile/sections";
import { SCOPE_REGISTRY } from "./scopes";
import { isWantedId } from "./wanted";
import { WANTED_CODES } from "./wanted-names";
import { readWanted, setNeeded } from "./wanted-read";

const bank = JSON.parse(readFileSync("specs/question-bank-v1.json", "utf8")) as {
  vocabularies: Record<string, string[]>;
  questions: { writes_to: string; input: { vocabulary_id?: string } }[];
  entity_schemas: Record<string, { fields: { key: string; input: { vocabulary_id?: string } }[] }>;
};

describe("the table", () => {
  it("names only codes the bank has, on the fields that hold them", () => {
    for (const [field, { vocabulary, codes }] of Object.entries(ANSWER_CODES)) {
      const held =
        field === CHANNEL_PLATFORM
          ? bank.entity_schemas.channel?.fields.find((f) => f.key === "platform")?.input
          : bank.questions.find((q) => q.writes_to === field)?.input;
      expect(held?.vocabulary_id, field).toBe(vocabulary);
      for (const code of Object.keys(codes)) {
        expect(bank.vocabularies[vocabulary], `${field}: ${code}`).toContain(code);
      }
    }
    expect(bank.questions.some((q) => q.writes_to === TOOLS_FIELD)).toBe(true);
  });

  // The list on Getting started and /connections (wanted.ts) and these reminders say one thing.
  it("is known, by the same id for the same code, to the list of platforms to connect", () => {
    for (const p of NAMED_PLATFORMS) expect(isWantedId(p), p).toBe(true);
    for (const [field, { codes }] of Object.entries(ANSWER_CODES)) {
      expect(WANTED_CODES[field]?.codes, field).toMatchObject(codes);
    }
  });

  it("names only connections that exist, each with its own place on Connections", () => {
    for (const p of NAMED_PLATFORMS) {
      expect(PLATFORMS[p].providers.length).toBeGreaterThan(0);
      for (const id of PLATFORMS[p].providers) {
        expect(Object.hasOwn(SCOPE_REGISTRY, id) || isExecutionProviderId(id), id).toBe(true);
      }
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
        expect(PLATFORMS[p].providers as readonly string[]).toContain(place.slice(7));
      } else {
        // Once: the page goes to the first one it finds. A card drawn per group names its id in code.
        const ids = drawn.match(new RegExp(`(?<!labelledby=)"${place}"`, "g")) ?? [];
        expect(ids, `${p}: ${place}`).toHaveLength(1);
      }
    }
  });
});

describe("what an answer names", () => {
  it("reads codes as the intake stores them, and the two written answers by name", () => {
    expect(
      namedIn("presence.platforms", [{ code: "shopify" }, { code: "instagram_shop" }]),
    ).toEqual(["shopify", "instagram"]);
    expect(namedIn("revenue.payment.provider", { code: "stripe" })).toEqual(["stripe"]);
    expect(namedIn("channels.3f2a.platform", "tiktok")).toEqual(["tiktok"]);
    expect(namedIn("marketing.social_accounts", "insta @fernhill, and a facebook page")).toEqual([
      "instagram",
      "facebook",
    ]);
    expect(namedIn(TOOLS_FIELD, "Stripe, Google Analytics and a spreadsheet")).toEqual([
      "stripe",
      "ga4",
    ]);
  });

  it("leaves out what the answer says is not used, no longer used or not used yet", () => {
    const social = (said: string) => namedIn("marketing.social_accounts", said);
    const tools = (said: string) => namedIn(TOOLS_FIELD, said);
    for (const [said, used] of [
      ["We don't have Instagram, only Facebook", ["facebook"]],
      ["Nincs Instagramunk, csak Facebook", ["facebook"]],
      ["nincs instagramunk csak facebook", ["facebook"]],
      ["none, no tiktok", []],
      ["We don't have Instagram, Facebook or TikTok", []],
      ["Sem Instagram, sem Facebook", []],
      ["Se Instagram, se TikTok", []],
      ["Facebook van, Instagram nincs", ["facebook"]],
      ["Instagram nincs, Facebook van", ["facebook"]],
      ["Instagram: nincs. Facebook: Fernhill Kerámia", ["facebook"]],
      ["TikTok nélkül, Facebook és Instagram: @fernhill", ["instagram", "facebook"]],
      ["Volt Instagramunk, de már csak a Facebook él", ["facebook"]],
      ["Kein Instagram, nur Facebook", ["facebook"]],
      ["Wir haben Facebook, aber kein TikTok", ["facebook"]],
      ["No tenemos página de Facebook, solo Instagram", ["instagram"]],
      ["Nous n’avons pas Instagram, seulement Facebook", ["facebook"]],
      ["Инстаграма нет, только Фейсбук", ["facebook"]],
      ["没有Instagram，只有Facebook", ["facebook"]],
      ["Not on TikTok yet, planning it for spring", []],
    ] as const) {
      expect(social(said), said).toEqual(used);
    }
    for (const [said, used] of [
      ["We left Shopify last year", []],
      ["We moved from Shopify to our own site. Stripe for payments", ["stripe"]],
      ["Shopify and Stripe, we stopped using both", []],
      ["Tavaly otthagytuk a Shopifyt, most Stripe", []],
      ["Már nem használunk Shopifyt", []],
      ["Wir nutzen Shopify nicht mehr", []],
    ] as const) {
      expect(tools(said), said).toEqual(used);
    }
  });

  it("still counts a name beside a denial of something else", () => {
    const social = (said: string) => namedIn("marketing.social_accounts", said);
    for (const [said, used] of [
      ["Csak Facebook, más nincs", ["facebook"]],
      ["Just Facebook, nothing else", ["facebook"]],
      ["Nem csak Facebook, hanem Instagram is", ["instagram", "facebook"]],
      ["Not only Facebook but Instagram too", ["instagram", "facebook"]],
      ["instagram.com/no-waste-shop, facebook @not.a.bakery", ["instagram", "facebook"]],
      ["No website, Instagram @fernhill", ["instagram"]],
      ["Nuestra página de Facebook se llama Fernhill", ["facebook"]],
      ["Van Facebook oldalunk és Instagramunk", ["instagram", "facebook"]],
      ["Есть инстаграм и фейсбук", ["instagram", "facebook"]],
      ["我们有Instagram和Facebook", ["instagram", "facebook"]],
    ] as const) {
      expect(social(said), said).toEqual(used);
    }
    expect(namedIn(TOOLS_FIELD, "Shopify-t és a Stripe-ot használjuk")).toEqual([
      "shopify",
      "stripe",
    ]);
  });

  it("names nothing for what cannot be connected, ordinary words, or another field", () => {
    expect(namedIn("presence.platforms", [{ code: "etsy" }, { code: "none" }])).toEqual([]);
    expect(namedIn("revenue.payment.provider", { code: "other", label_raw: "Stripe" })).toEqual([]);
    expect(namedIn(TOOLS_FIELD, "a square notebook and pinstripe paper")).toEqual([]);
    expect(namedIn("channels.3f2a.type", "tiktok")).toEqual([]);
    expect(namedIn("identity.legal_name", "Stripe & Sons")).toEqual([]);
    expect(namedIn("presence.platforms", null)).toEqual([]);
  });
});

describe("who is reminded about what", () => {
  const set = (...p: NamedPlatform[]) => new Set<NamedPlatform>(p);
  const offered = () => true;
  const platforms = (i: Parameters<typeof remindersFor>[0]) =>
    remindersFor({ offered, ...i }).map((r) => r.platform);

  it("reminds about what was named and is not connected", () => {
    const i = { named: set("stripe", "shopify"), held: new Set<string>(), putAway: set() };
    expect(platforms(i)).toEqual(["shopify", "stripe"]);
    expect(platforms({ ...i, held: new Set(["shopify"]) })).toEqual(["stripe"]);
  });

  it("never reminds about what is held, put away, not offered here or not named", () => {
    const none = new Set<string>();
    expect(platforms({ named: set(), held: none, putAway: set() })).toEqual([]);
    expect(platforms({ named: set("stripe"), held: none, putAway: set("stripe") })).toEqual([]);
    expect(
      platforms({ named: set("tiktok"), held: none, putAway: set(), offered: () => false }),
    ).toEqual([]);
    // Meta's one connection covers both of its socials.
    expect(
      platforms({
        named: set("facebook", "instagram"),
        held: new Set(["meta_publish"]),
        putAway: set(),
      }),
    ).toEqual([]);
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
      row(TOOLS_FIELD, "Stripe for payments", "conversation"),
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
