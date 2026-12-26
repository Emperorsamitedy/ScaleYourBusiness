// The guarded fetcher tells its caller where a redirect leads before it
// goes there: the free check stops at a social page (TASKS-TEDI 7). The
// name lookup and the connection are faked; nothing leaves the machine.

import { beforeEach, describe, expect, it, vi } from "vitest";

const asked: string[] = [];
vi.mock("node:dns/promises", () => ({
  lookup: () => Promise.resolve([{ address: "93.184.216.34", family: 4 }]),
}));
vi.mock("undici", () => ({
  Agent: class {
    close = () => Promise.resolve();
  },
  fetch: (url: URL) => {
    asked.push(url.href);
    return Promise.resolve(
      url.hostname === "minta.hu"
        ? new Response(null, { status: 301, headers: { location: "https://masik.hu/" } })
        : new Response("<p>itt</p>"),
    );
  },
}));

import { createGuardedFetcher } from "./fetch";

describe("onRedirect", () => {
  beforeEach(() => {
    asked.length = 0;
  });

  it("stops before the next address is opened when it throws", async () => {
    const fetcher = createGuardedFetcher({
      onRedirect: (next) => {
        throw new Error(`not ${next.hostname}`);
      },
    });
    await expect(fetcher("https://minta.hu/")).rejects.toThrow("not masik.hu");
    expect(asked).toEqual(["https://minta.hu/"]);
  });

  it("goes on when it has nothing against it, and without it", async () => {
    for (const opts of [{}, { onRedirect: () => undefined }]) {
      expect((await createGuardedFetcher(opts)("https://minta.hu/")).url).toBe("https://masik.hu/");
    }
  });
});
