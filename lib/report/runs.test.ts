// A report being written, as every screen sees it (Levi's list of 30
// December, point 1): the line from 0 to 100, one run at a time, and a run
// that was cut off lets the next one start.

import "dotenv/config";
import { beforeAll, describe, expect, it } from "vitest";
import { bootstrapIntake } from "../intake/service";
import { loadBank } from "../bank/loader";
import type { ReportStep } from "./run-progress";
import { REPORT_STEPS, STOPPED_AFTER_MS, percentOf } from "./run-progress";
import { finishRun, lastRunDone, moveRun, reportLines, runningReport, startRun } from "./runs";

const T0 = new Date("2026-12-31T10:00:00.000Z");
const later = (ms: number) => new Date(T0.getTime() + ms);

describe("percentOf", () => {
  const at = (step: ReportStep, seconds: number) =>
    percentOf(step, T0.toISOString(), later(seconds * 1000));

  it("starts at 0, only ever goes up, and never reaches the next step's part or 100", () => {
    expect(at("reading", 0)).toBe(0);
    let last = 0;
    for (const step of REPORT_STEPS) {
      for (const seconds of [0, 5, 30, 90, 300, 3600]) {
        const now = at(step, seconds);
        expect(now).toBeGreaterThanOrEqual(last);
        last = now;
      }
    }
    expect(last).toBe(99);
    expect(at("findings", 3600)).toBeLessThan(at("recommendations", 0));
  });

  it("is the start of the step for a time that can't be read, or one still to come", () => {
    expect(percentOf("findings", "not a time", T0)).toBe(5);
    expect(percentOf("findings", later(60_000).toISOString(), T0)).toBe(5);
  });
});

describe("a run", () => {
  let profileId: string;
  beforeAll(async () => {
    await loadBank("specs/question-bank-v1.json");
    profileId = (await bootstrapIntake()).profile_id;
  });

  it("is one at a time, says its step, and ends once", async () => {
    expect(await runningReport(profileId, T0)).toBeNull();
    expect(await lastRunDone(profileId)).toBe(false);
    const id = await startRun(profileId, T0);
    expect(await startRun(profileId, later(1000))).toBeNull();
    await moveRun(id!, "recommendations", later(60_000));
    expect(await runningReport(profileId, later(60_000))).toMatchObject({
      id,
      step: "recommendations",
      percent: 52,
    });
    expect((await reportLines(profileId, later(60_000)))[0]).toMatchObject({
      id,
      version: 1,
      percent: 52,
    });

    await finishRun(id!, "failed", null, later(90_000));
    await finishRun(id!, "stopped", null, later(95_000)); // over is over
    expect(await runningReport(profileId, later(90_000))).toBeNull();
    expect(await reportLines(profileId, later(90_000))).toEqual([]);
  });

  it("cut off in the middle is not running, and the next one may start", async () => {
    const cut = await startRun(profileId, later(200_000));
    const now = later(200_000 + STOPPED_AFTER_MS + 1000);
    expect(await runningReport(profileId, now)).toBeNull();
    const next = await startRun(profileId, now);
    expect(next).not.toBeNull();
    expect(next).not.toBe(cut);
    await finishRun(next!, "failed", null, now);
  });

  it("two presses at once start one", async () => {
    const both = await Promise.all([startRun(profileId), startRun(profileId)]);
    const started = both.filter((id) => id !== null);
    expect(started).toHaveLength(1);
    await finishRun(started[0]!, "failed");
  });
});
