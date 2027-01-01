// The hourly check answers to the cron's secret only (TASKS-TEDI 190).

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const runs = vi.hoisted(() => ({ n: 0, fail: false }));
vi.mock("../../../../lib/support-desk/social-sweep", () => ({
  runSocialSweep: async () => {
    runs.n += 1;
    if (runs.fail) throw new Error("somebody's words");
    return { accounts: 2, checked: 2 };
  },
}));
const { GET } = await import("./route");

const saved = process.env.CRON_SECRET;
afterEach(() => {
  runs.fail = false;
  vi.restoreAllMocks();
  if (saved === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = saved;
});
const ask = (authorization?: string) =>
  GET(
    new NextRequest("https://app.test/api/cron/social-sweep", {
      headers: authorization ? { authorization } : {},
    }),
  );

describe("the hourly check's address", () => {
  it("without the secret, or with another, it isn't there and nothing runs", async () => {
    process.env.CRON_SECRET = "cron-test";
    expect((await ask()).status).toBe(404);
    expect((await ask("Bearer something-else")).status).toBe(404);
    delete process.env.CRON_SECRET;
    expect((await ask("Bearer undefined")).status).toBe(404);
    expect(runs.n).toBe(0);
  });

  it("with it, the run answers what it did; a failed one says nothing about why", async () => {
    process.env.CRON_SECRET = "cron-test";
    const answer = await ask("Bearer cron-test");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ accounts: 2, checked: 2 });
    runs.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failed = await ask("Bearer cron-test");
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("somebody");
  });
});
