// The order platforms are worth connecting in (first.ts): what the business
// said it uses, then its kind's, each platform once; and one business's own,
// from the database.

import "dotenv/config";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords } from "../../db/schema";
import { TYPE_KEY } from "../benchmarks/load";
import { sectionOfFieldKey } from "../profile/sections";
import { KIND_OF, connectFirst, connectOrder } from "./first";
import { NAMED_PLATFORMS } from "./named-tools";

const bank = JSON.parse(readFileSync("specs/question-bank-v1.json", "utf8")) as {
  vocabularies: Record<string, string[]>;
};

describe("the order", () => {
  it("knows every business type the bank has, and no other", () => {
    expect(Object.keys(KIND_OF).sort()).toEqual([...bank.vocabularies.business_type!].sort());
  });

  it("holds every platform once, whatever the business", () => {
    const all = [...NAMED_PLATFORMS, "google_business_reviews"].sort();
    for (const type of [...Object.keys(KIND_OF), null, "not_a_type"])
      expect([...connectOrder(type, [])].sort(), String(type)).toEqual(all);
  });

  it("starts with the shop for a web shop and with reviews for a café", () => {
    expect(connectOrder("ecommerce_store", [])[0]).toBe("shopify");
    expect(connectOrder("cafe", [])[0]).toBe("google_business_reviews");
    expect(connectOrder(null, [])[0]).toBe("stripe");
  });

  it("puts what they said they use before anything else, and nothing they didn't", () => {
    expect(connectOrder("cafe", ["square", "tiktok"]).slice(0, 3)).toEqual([
      "tiktok",
      "square",
      "google_business_reviews",
    ]);
    expect(connectOrder("cafe", []).indexOf("square")).toBeGreaterThan(5);
  });
});

describe("one business, from the database", () => {
  let accountId: string;
  let profileId: string;
  const at = "2026-12-03T10:00:00.000Z";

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
    const row = (field_key: string, value: unknown) => ({
      profile_id: profileId,
      section: sectionOfFieldKey(field_key),
      field_key,
      value,
      status: "answered" as const,
      confidence: "0.750",
      source: { kind: "owner_input" } as never,
      observed_at: at,
      recorded_at: at,
    });
    await db
      .insert(fieldRecords)
      .values([
        row(TYPE_KEY, { code: "salon_beauty" }),
        row("revenue.payment.provider", [{ code: "square" }]),
      ]);
  });

  afterAll(async () => {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
    await db.delete(accounts).where(eq(accounts.id, accountId));
  });

  it("reads its type and what it said it uses", async () => {
    expect((await connectFirst(accountId, profileId)).slice(0, 2)).toEqual([
      "square",
      "google_business_reviews",
    ]);
  });

  it("gives the general order with no business yet", async () => {
    expect(await connectFirst(accountId, null)).toEqual(connectOrder(null, []));
  });
});
