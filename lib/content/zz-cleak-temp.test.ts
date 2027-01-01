// Temporary, never committed: quick.yml installs without scripts, so the machine fetches FFmpeg itself and the real tests run inside.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";

it("runs the cutting-room tests with FFmpeg", () => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env))
    if (k.startsWith("VITEST") || k === "FFMPEG_INSTALL_SKIPPED") delete env[k];
  const go = (cmd: string, args: string[]) => {
    const r = spawnSync(cmd, args, { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    console.log(r.stdout + r.stderr);
    return r.status;
  };
  expect(go("node", ["node_modules/ffmpeg-static/install.js"])).toBe(0);
  const real = readFileSync("lib/content/edit.ts", "utf8");
  const without: [string, string][] = [
    ["...NOTHING_CARRIED_OVER,", ""],
    ["...FROM_OUTSIDE, \"-i\"", "\"-i\""],
    ["    ...FROM_OUTSIDE,\n    file", "    file"],
    ["      \"-v\",\n      \"error\",\n      \"-y\",", "      \"-y\","],
  ];
  for (const [a, b] of without) {
    expect(real.split(a).length).toBe(2);
    writeFileSync("lib/content/edit.ts", real.replace(a, b));
    console.log(`=== WITHOUT ${a}`);
    expect.soft(go("npx", ["vitest", "run", "lib/content/edit.test.ts"]), a).not.toBe(0);
  }
  writeFileSync("lib/content/edit.ts", real);
}, 540_000);
