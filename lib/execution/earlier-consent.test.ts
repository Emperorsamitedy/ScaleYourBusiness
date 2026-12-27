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
    ...(await earlierConsents("acc", [{ provider, status }], checks)),
  ];

  it("names a working one whose consent isn't today's, and no other", async () => {
    expect(await of("meta_ads")).toEqual(["meta_ads"]);
    expect(await of("google_business_reviews")).toEqual([]);
    // Its consent never grew: nothing to compare.
    expect(await of("shopify_write")).toEqual([]);
    // Paused, it is asked for again anyway.
    expect(await of("meta_ads", "paused")).toEqual([]);
  });

  it("leaves out one that couldn't be checked, and says so in the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await of("tiktok_publish")).toEqual([]);
    expect(String(log.mock.calls[0]?.[0])).toContain("earlier_consent_check_failed");
  });
});
