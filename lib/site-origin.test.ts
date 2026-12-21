import { afterEach, describe, expect, it, vi } from "vitest";
import { siteOrigin } from "./site-origin";

describe("siteOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("takes the origin of APP_URL", () => {
    vi.stubEnv("APP_URL", "https://scalex.hu/some/path");
    expect(siteOrigin()).toBe("https://scalex.hu");
  });

  it("falls back to the production domain when APP_URL is empty or not a URL", () => {
    vi.stubEnv("APP_URL", "");
    expect(siteOrigin()).toBe("https://scalex.hu");
    vi.stubEnv("APP_URL", "not a url");
    expect(siteOrigin()).toBe("https://scalex.hu");
  });
});
