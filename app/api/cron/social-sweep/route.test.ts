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
/** The marks a run left for /ops. */
const marks = vi.hoisted(() => ({ set: [] as string[], down: false }));
vi.mock("../../../../lib/core/marks", async (actual) => ({
  ...(await actual<object>()),
  setMark: async (name: string) => {
    if (marks.down) throw new Error("no database");
    marks.set.push(name);
  },
}));
const { GET } = await import("./route");
const { SOCIAL_SWEEP_MARK } = await import("../../../../lib/core/marks");

const saved = process.env.CRON_SECRET;
afterEach(() => {
  runs.fail = false;
  marks.set = [];
  marks.down = false;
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
    expect(marks.set).toEqual([]);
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

  it("a run that came to its end leaves its mark for /ops; a failed one doesn't", async () => {
    process.env.CRON_SECRET = "cron-test";
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await ask("Bearer cron-test");
    expect(marks.set).toEqual([SOCIAL_SWEEP_MARK]);
    runs.fail = true;
    await ask("Bearer cron-test");
    expect(marks.set).toEqual([SOCIAL_SWEEP_MARK]);
    // The run itself was done: a mark that can't be written changes nothing of it.
    runs.fail = false;
    marks.down = true;
    expect((await ask("Bearer cron-test")).status).toBe(200);
  });
});
