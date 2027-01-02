// Which permissions were given under earlier wording (TASKS-TEDI 103). The
// checks themselves are held by their own tests (lib/review-desk/post.test.ts).

import "dotenv/config";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { socialAccounts } from "../../db/schema";
import { cleanUpServiceBusinesses, serviceBusiness } from "../content/posting-service-fixture";
import { fakePostingService } from "../posting-service/fake";
import { earlierConsents } from "./earlier-consent";

afterEach(() => vi.restoreAllMocks());
afterAll(cleanUpServiceBusinesses);

describe("permissions given under earlier wording", () => {
  const checks = {
    meta_ads: async () => false,
    google_business_reviews: async () => true,
    tiktok_publish: async () => Promise.reject(new Error("unread")),
  };
  const of = async (provider: string, status: "connected" | "paused" = "connected") => [
    ...(await earlierConsents("acc", [{ provider, status }], checks)).earlier,
  ];

  it("names a working one whose consent isn't today's, and no other", async () => {
    expect(await of("meta_ads")).toEqual(["meta_ads"]);
    expect(await of("google_business_reviews")).toEqual([]);
    // Its consent never grew: nothing to compare.
    expect(await of("shopify_write")).toEqual([]);
    // Paused, it is asked for again anyway.
    expect(await of("meta_ads", "paused")).toEqual([]);
  });

  it("names one that couldn't be checked as that, and says so in the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const held = [{ provider: "tiktok_publish", status: "connected" as const }];
    const { earlier, unchecked } = await earlierConsents("acc", held, checks);
    expect([...earlier]).toEqual([]);
    expect([...unchecked]).toEqual(["tiktok_publish"]);
    expect(String(log.mock.calls[0]?.[0])).toContain("earlier_consent_check_failed");
  });
});

describe("connected through the posting service (TASKS-TEDI 189)", () => {
  const held = (["instagram_service", "facebook_service", "tiktok_service"] as const).map(
    (provider) => ({ provider, status: "connected" as const }),
  );

  it("Instagram and Facebook given for posts and figures alone are earlier; TikTok asks for no more", async () => {
    const b = await serviceBusiness(fakePostingService(), {
      connect: ["instagram", "facebook", "tiktok"],
    });
    const { earlier, unchecked } = await earlierConsents(b.account_id, held);
    expect([...earlier].sort()).toEqual(["facebook_service", "instagram_service"]);
    expect([...unchecked]).toEqual([]);
  });

  it("one the owner was asked for and refused isn't an earlier wording", async () => {
    const b = await serviceBusiness(fakePostingService(), {
      connect: ["instagram", "facebook"],
    });
    await db
      .update(socialAccounts)
      .set({
        areas: {
          posting: "granted",
          analytics: "granted",
          comments: "missing",
          messaging: "missing",
        },
      })
      .where(eq(socialAccounts.connection_id, b.connected.instagram!.connection_id));
    expect([...(await earlierConsents(b.account_id, held)).earlier]).toEqual(["facebook_service"]);
  });

  it("with today's lines given, none is", async () => {
    const b = await serviceBusiness(fakePostingService(), {
      connect: ["instagram", "facebook"],
      areas: ["posting", "analytics", "comments", "messaging"],
    });
    expect([...(await earlierConsents(b.account_id, held)).earlier]).toEqual([]);
  });
});
