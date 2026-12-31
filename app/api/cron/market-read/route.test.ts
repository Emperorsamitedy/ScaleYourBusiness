// The weekly look at what is moving: only the cron's secret opens it.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.fn();
vi.mock("../../../../lib/research/market", () => ({
  readMarketForAll: (args: { finishBy: number }) => read(args),
}));

const call = async (headers: Record<string, string> = {}) => {
  const { GET } = await import("./route");
  return GET(new NextRequest("http://localhost/api/cron/market-read", { headers }));
};

describe("GET /api/cron/market-read", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "test-secret";
    read.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  it("refuses without the secret, and with a wrong one", async () => {
    expect((await call()).status).toBe(404);
    expect((await call({ authorization: "Bearer no" })).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });
  it("runs once, to be done inside the function's own time, and reports counts", async () => {
    const counts = { businesses: 2, read: 1, reused: 1, waiting: 0, failed: 0 };
    read.mockResolvedValue(counts);
    const before = Date.now();
    const res = await call({ authorization: "Bearer test-secret" });
    expect(await res.json()).toEqual(counts);
    expect(read).toHaveBeenCalledOnce();
    const { maxDuration } = await import("./route");
    const { finishBy } = read.mock.calls[0]![0] as { finishBy: number };
    expect(finishBy - before).toBeLessThan(maxDuration * 1000);
  });
  it("says it failed, with no detail", async () => {
    read.mockRejectedValue(new Error("away"));
    const res = await call({ authorization: "Bearer test-secret" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "job failed" });
  });
});
