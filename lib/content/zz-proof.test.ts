import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { expect, it } from "vitest";

const strip = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !/^(VITEST|FFMPEG_INSTALL_SKIPPED|TEST$|NODE_ENV$)/.test(k),
  ),
) as NodeJS.ProcessEnv;
const go = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { env, encoding: "latin1", maxBuffer: 1 << 29 });
  return { code: r.status, out: strip((r.stdout ?? "") + (r.stderr ?? "")) };
};
const tests = (name: string) => {
  const r = go("npx", [
    "vitest", "run", "--no-file-parallelism", "--silent=true",
    "lib/content/edit.test.ts", "lib/content/footage.test.ts",
  ]);
  const binary = (r.out.match(/[\x00-\x08\x0e-\x1a]/g) ?? []).length;
  console.log(`#### ${name}: exit ${r.code}, ${r.out.length} characters, ${binary} binary\n${r.out.slice(-9000)}`);
  return { ...r, binary };
};

it("proof", () => {
  const i = go("node", ["node_modules/ffmpeg-static/install.js"]);
  console.log(`#### install: ${i.code} ${i.out.slice(-500)}`);
  const good = tests("as built");
  const file = "lib/content/edit.ts";
  const src = fs.readFileSync(file, "utf8");
  const broken = src.replace(
    /const NOTHING_CARRIED_OVER = .*/,
    "const NOTHING_CARRIED_OVER: readonly string[] = [];",
  );
  expect(broken).not.toBe(src);
  fs.writeFileSync(file, broken);
  const bad = tests("rule removed");
  fs.writeFileSync(file, src);
  expect(good.code).toBe(0);
  expect(bad.code).toBe(1);
  expect(bad.binary).toBe(0);
}, 600_000);
