// The run that sends approved work has an entry in every hour of the day:
// Vercel Hobby takes each entry once a day, and a hundred at most.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  crons: { path: string; schedule: string }[];
};

describe("the run that sends approved work", () => {
  it("has one entry for each hour of the day, each once a day", () => {
    const runs = crons.filter((c) => c.path === "/api/cron/execute-due").map((c) => c.schedule);
    expect(runs).toEqual(Array.from({ length: 24 }, (_, hour) => `0 ${hour} * * *`));
  });

  it("leaves every entry at once a day or less, and the project under a hundred", () => {
    expect(crons.length).toBeLessThanOrEqual(100);
    for (const { schedule } of crons) expect(schedule).toMatch(/^\d+ \d+ (\*|\d+) \* [\d*,-]+$/);
  });
});
