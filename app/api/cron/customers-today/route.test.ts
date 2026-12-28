// The customers' morning round: only the cron's secret opens it.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const round = vi.fn();
vi.mock("../../../../lib/crm/today-run", () => ({ runCustomersToday: () => round() }));

const call = async (headers: Record<string, string> = {}) => {
  const { GET } = await import("./route");
  return GET(new NextRequest("http://localhost/api/cron/customers-today", { headers }));
};

describe("GET /api/cron/customers-today", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "test-secret";
    round.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  it("refuses without the secret, and with a wrong one", async () => {
    expect((await call()).status).toBe(404);
    expect((await call({ authorization: "Bearer no" })).status).toBe(404);
    expect(round).not.toHaveBeenCalled();
  });
  it("runs once and reports counts", async () => {
    round.mockResolvedValue({ businesses: 1, people: 3, ready: 2, failed: 0 });
    const res = await call({ authorization: "Bearer test-secret" });
    expect(await res.json()).toEqual({ businesses: 1, people: 3, ready: 2, failed: 0 });
    expect(round).toHaveBeenCalledOnce();
  });
  it("says it failed, with no detail", async () => {
    round.mockRejectedValue(new Error("away"));
    const res = await call({ authorization: "Bearer test-secret" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "job failed" });
  });
});
