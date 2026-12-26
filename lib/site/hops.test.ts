// The guarded fetcher's two answers about what it did not read: a hop the
// caller won't have opened is never asked, redirects included, and a page
// longer than the cap says that it was cut off. No network: undici and the
// name lookup are stood in.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { SiteFetchError, createGuardedFetcher } from "./fetch";

const web = vi.hoisted(() => ({
  asked: [] as string[],
  pages: {} as Record<string, { to?: string; body?: string }>,
}));
vi.mock("node:dns/promises", () => ({
  lookup: async () => [{ address: "93.184.215.14", family: 4 }],
}));
vi.mock("undici", () => ({
  Agent: class {
    close = async () => undefined;
  },
  fetch: async (url: URL) => {
    web.asked.push(url.href);
    const p = web.pages[url.href] ?? {};
    return p.to
      ? new Response(null, { status: 302, headers: { location: p.to } })
      : new Response(p.body ?? "", { status: 200 });
  },
}));

beforeEach(() => {
  web.asked.length = 0;
  web.pages = {};
});

describe("what the guarded fetcher leaves unread", () => {
  const fetcher = createGuardedFetcher({
    maxBytes: 10,
    refuse: (u) => (u.hostname === "closed.example" ? "not opened" : null),
  });

  it("never asks an address the caller refuses, also when a redirect leads there", async () => {
    web.pages["https://a.example/"] = { to: "https://closed.example/me" };
    await expect(fetcher("https://a.example/")).rejects.toThrow(new SiteFetchError("not opened"));
    await expect(fetcher("https://closed.example/")).rejects.toThrow("not opened");
    expect(web.asked).toEqual(["https://a.example/"]);
    web.pages["https://b.example/"] = { to: "https://c.example/" };
    expect((await fetcher("https://b.example/")).url).toBe("https://c.example/");
  });

  it("says when a page was longer than what it read, and not otherwise", async () => {
    web.pages["https://long.example/"] = { body: "x".repeat(11) };
    web.pages["https://short.example/"] = { body: "x".repeat(10) };
    expect((await fetcher("https://long.example/")).cut).toBe(true);
    expect(await fetcher("https://short.example/")).not.toHaveProperty("cut");
  });
});
