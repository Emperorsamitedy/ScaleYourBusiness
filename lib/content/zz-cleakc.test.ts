import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const run = promisify(execFile);
const ROOT = process.cwd();
const say = (...a: unknown[]) => console.log("CLEAKC", ...a);
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !/^(VITEST|TINYPOOL|NODE_ENV|FFMPEG_INSTALL)/.test(k)),
) as NodeJS.ProcessEnv;
async function vt(args: string[]): Promise<string> {
  const r = await run("npx", ["vitest", "run", "--reporter=verbose", ...args], { env, maxBuffer: 1e8 }).catch(
    (e: { stdout: string; stderr: string }) => e,
  );
  return (r.stdout + r.stderr)
    .split("\n")
    .filter((l) => /^[\x20-\x7e–—✓×↓·é×→…⎯]+$/.test(l.replace(/\x1b\[[0-9;]*m/g, "")) && /[✓×↓]|Tests |Test Files|FAIL|Error:/.test(l))
    .map((l) => l.slice(0, 200))
    .join("\n");
}

it("measures", async () => {
  await run("node", ["node_modules/ffmpeg-static/install.js"], { env });
  const ff = (await import("ffmpeg-static")).default as unknown as string;
  const probeBin = (await import("ffprobe-static")).path;
  say("versions", (await run(ff, ["-version"])).stdout.split("\n")[0], (await run(probeBin, ["-version"])).stdout.split("\n")[0]);

  const edit = path.join(ROOT, "lib/content/edit.ts");
  const foot = path.join(ROOT, "lib/content/footage.ts");
  const e0 = await fs.readFile(edit, "utf8");
  const f0 = await fs.readFile(foot, "utf8");
  const stripped = e0
    .replace("      ...NOTHING_CARRIED_OVER,\n", "")
    .replace("    ...FROM_OUTSIDE,\n    file,", "    file,")
    .replace('[...FROM_OUTSIDE, "-i", cut.input]', '["-i", cut.input]')
    .replace('      "-v",\n      "error",\n      "-y",', '      "-y",');
  const muts: [string, string, string][] = [
    ["no map flags", edit, e0.replace("      ...NOTHING_CARRIED_OVER,\n", "")],
  ];
  for (const [name, file, text] of muts) {
    const was = file === edit ? e0 : f0;
    expect(text, name).not.toBe(was);
    await fs.writeFile(file, text);
    say("MUTATION", name, "\n" + (await vt([file === edit ? "lib/content/edit.test.ts" : "lib/content/footage.test.ts", "-t", file === edit ? "Files from outside" : "looked at before"])));
    await fs.writeFile(file, was);
  }

  say("REAL\n" + (await vt(["lib/content/edit.test.ts", "lib/content/footage.test.ts", "lib/content/media.test.ts"])));

}, 800_000);
