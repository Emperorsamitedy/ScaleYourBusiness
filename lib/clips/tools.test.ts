// The folder a reading works in, and what an earlier one left behind.

import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { STALE_READ_MS } from "./rules";
import { workFolder } from "./tools";

const root = mkdtempSync(path.join(os.tmpdir(), "clips-tools-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const left = (name: string, ago: number) => {
  const dir = path.join(root, name);
  mkdirSync(dir);
  writeFileSync(path.join(dir, "source"), "x");
  const then = new Date(Date.now() - ago);
  utimesSync(dir, then, then);
  return dir;
};

describe("the folder a clip is read in", () => {
  it("is a new one, and clears what a dead server left, and nothing else", async () => {
    const dead = [left("clip-aB3dEf", STALE_READ_MS + 1_000), left("finish-123456", 86_400_000)];
    const alive = left("clip-alive1", 60_000);
    const others = [left("clips-test-abc", 86_400_000), left("clip-much-longer", 86_400_000)];
    const dir = await workFolder("clip", root);
    expect(path.basename(dir)).toMatch(/^clip-.{6}$/);
    expect(dead.map((d) => existsSync(d))).toEqual([false, false]);
    expect([alive, ...others, dir].every((d) => existsSync(d))).toBe(true);
  });
});
