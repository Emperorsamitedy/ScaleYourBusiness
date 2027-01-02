// Which permissions were given under earlier wording (TASKS-TEDI 103). The
// checks themselves are held by their own tests (lib/review-desk/post.test.ts).

import { afterEach, describe, expect, it, vi } from "vitest";
import { earlierConsents } from "./earlier-consent";

afterEach(() => vi.restoreAllMocks());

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
