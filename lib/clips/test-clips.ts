// Small clips for the tests, made with FFmpeg's own test pictures and tones:
// nobody's film. Only test files import this.

import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { afterAll } from "vitest";
import { ffmpegAvailable } from "../content/edit";

/**
 * Whether FFmpeg can be used. On GitHub's machines, where the packages are
 * sometimes installed without their own set-up step, that step is run here, so
 * that these tests don't quietly skip the very thing they are about. What it
 * put there is taken away again when the tests that asked are done: other test
 * files say what they expect of a machine without it.
 */
export function readyForClips(): boolean {
  if (!ffmpegAvailable() && process.env.GITHUB_ACTIONS === "true") {
    try {
      execFileSync(process.execPath, [path.join("node_modules", "ffmpeg-static", "install.js")], {
        timeout: 120_000,
        stdio: "ignore",
      });
      afterAll(() => rmSync(ffmpegPath as unknown as string, { force: true }));
    } catch {
      // The tests skip, and say so.
    }
  }
  return ffmpegAvailable();
}

export function make(args: string[]): void {
  execFileSync(ffmpegPath as unknown as string, ["-v", "error", "-y", ...args], {
    timeout: 120_000,
  });
}

/** A moving test picture, with a tone unless `silent`. */
export function makeClip(
  out: string,
  o: { w: number; h: number; seconds: number; fps?: number; silent?: boolean; more?: string[] },
): void {
  const { w, h, seconds, fps = 30 } = o;
  make([
    ...["-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=${fps}:duration=${seconds}`],
    ...(o.silent ? [] : ["-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`]),
    ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
    ...(o.silent ? [] : ["-c:a", "aac"]),
    ...(o.more ?? []),
    out,
  ]);
}
