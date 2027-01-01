// The daily reading answers to the cron's secret only (TASKS-TEDI 189).

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const runs = vi.hoisted(() => ({ n: 0 }));
vi.mock("../../../../lib/social/account-read", () => ({
  runSocialReads: async () => {
    runs.n += 1;
    return { accounts: 0, read: 0, failed: 0, left: 0 };
  },
}));
const { GET } = await import("./route");

const saved = process.env.CRON_SECRET;
afterEach(() => {
  if (saved === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = saved;
});
const ask = (authorization?: string) =>
  GET(
    new NextRequest("https://app.test/api/cron/social-read", {
      headers: authorization ? { authorization } : {},
    }),
  );

describe("the daily reading's address", () => {
  it("without the secret, or with another, it isn't there and nothing runs", async () => {
    process.env.CRON_SECRET = "cron-test";
    expect((await ask()).status).toBe(404);
    expect((await ask("Bearer something-else")).status).toBe(404);
    delete process.env.CRON_SECRET;
    expect((await ask("Bearer undefined")).status).toBe(404);
    expect(runs.n).toBe(0);
  });

  it("with it, the run answers what it did", async () => {
    process.env.CRON_SECRET = "cron-test";
    const answer = await ask("Bearer cron-test");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ accounts: 0, read: 0, failed: 0, left: 0 });
    expect(runs.n).toBe(1);
  });
});
