// FFmpeg and ffprobe for the clip editor. Every call names the one reader the
// file's type calls for and allows the disk alone, so a file can't send them
// to other files or addresses; every call has an end.

import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { path as ffprobePath } from "ffprobe-static";
import { UnreadableFile } from "./error";
import { STALE_READ_MS } from "./rules";

/** The reader for each type that may be sent (rules.ts SENT_TYPES). Nothing is guessed from a file's content. */
const READERS: Readonly<Record<string, string>> = {
  "video/mp4": "mov",
  "video/quicktime": "mov",
  "video/webm": "matroska",
  "image/jpeg": "jpeg_pipe",
  "image/png": "png_pipe",
  "image/webp": "webp_pipe",
  "audio/mpeg": "mp3",
  "audio/mp4": "mov",
  "audio/aac": "aac",
  "audio/wav": "wav",
  "audio/webm": "matroska",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
};

/**
 * A folder for one reading or one finished video. What a function killed half
 * way left behind is cleared first: the next one may get the same disk, and it
 * is small.
 */
export async function workFolder(what: "clip" | "finish", root = os.tmpdir()): Promise<string> {
  const dead = Date.now() - STALE_READ_MS;
  for (const name of await fs.readdir(root).catch(() => [] as string[])) {
    if (!/^(clip|finish)-[A-Za-z0-9]{6}$/.test(name)) continue;
    const dir = path.join(root, name);
    try {
      const was = await fs.lstat(dir);
      if (was.isDirectory() && was.mtimeMs < dead) await fs.rm(dir, { recursive: true });
    } catch {
      // Somebody else cleared it.
    }
  }
  return fs.mkdtemp(path.join(root, `${what}-`));
}

/** How a file is opened: `-f <reader> -protocol_whitelist file`. */
export function openedAs(contentType: string): string[] {
  const reader = READERS[contentType];
  if (!reader) throw new UnreadableFile("unreadable");
  return ["-f", reader, "-protocol_whitelist", "file"];
}

/** Nothing a phone wrote crosses over: no place, no make, no name, no date, no chapters. */
export const NO_TAGS = ["-map_metadata", "-1", "-map_chapters", "-1", "-fflags", "+bitexact"];

/** The tool said no: a file it can't read, or a fault of ours. `said` is for the log only. */
export class ToolError extends Error {
  constructor(
    readonly tool: string,
    readonly said: string,
    readonly timedOut: boolean,
  ) {
    super(`${tool} ${timedOut ? "ran out of time" : "failed"}`);
    this.name = "ToolError";
  }
}

const SAID = 2_000;

async function runTool(
  tool: string,
  file: string,
  args: string[],
  timeoutMs: number,
  onOut?: (chunk: Buffer) => void,
): Promise<void> {
  await new Promise<void>((ok, no) => {
    const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let said = "";
    let late = false;
    const clock = setTimeout(() => {
      late = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => onOut?.(chunk));
    child.stderr.on("data", (chunk: Buffer) => {
      said = (said + chunk.toString("utf8")).slice(-SAID);
    });
    child.on("error", (error) => {
      clearTimeout(clock);
      no(error);
    });
    child.on("close", (code) => {
      clearTimeout(clock);
      if (code === 0 && !late) ok();
      else no(new ToolError(tool, said, late));
    });
  });
}

/** FFmpeg, quietly. `onOut` gets what it writes to its output pipe. */
export function ffmpeg(
  args: string[],
  timeoutMs: number,
  onOut?: (chunk: Buffer) => void,
): Promise<void> {
  return runTool(
    "ffmpeg",
    ffmpegPath as unknown as string,
    ["-hide_banner", "-nostdin", "-v", "error", "-y", ...args],
    timeoutMs,
    onOut,
  );
}

export interface ProbedStream {
  index: number;
  codec_name?: string;
  codec_type?: string;
  width?: number;
  height?: number;
  sample_aspect_ratio?: string;
  pix_fmt?: string;
  color_space?: string;
  color_transfer?: string;
  duration?: string;
  nb_frames?: string;
  disposition?: { attached_pic?: number };
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number | string }[];
}

export interface Probed {
  streams: ProbedStream[];
  duration: number;
  tags: Record<string, string>;
}

/** What is in the file, as ffprobe says it. Throws UnreadableFile when it can't be opened as its type. */
export async function probeFile(file: string, contentType: string): Promise<Probed> {
  const out: Buffer[] = [];
  const args = ["-v", "error", "-print_format", "json", "-show_format", "-show_streams"];
  try {
    await runTool("ffprobe", ffprobePath, [...args, ...openedAs(contentType), file], 60_000, (c) =>
      out.push(c),
    );
  } catch (error) {
    if (error instanceof ToolError && !error.timedOut) throw new UnreadableFile("unreadable");
    throw error;
  }
  const said = JSON.parse(Buffer.concat(out).toString("utf8")) as {
    streams?: ProbedStream[];
    format?: { duration?: string; tags?: Record<string, string> };
  };
  return {
    streams: said.streams ?? [],
    duration: Number.parseFloat(said.format?.duration ?? "") || 0,
    tags: said.format?.tags ?? {},
  };
}

/** How many degrees the phone was turned: 0, 90, 180 or 270. */
export function turnOf(s: ProbedStream): number {
  const said =
    s.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? s.tags?.rotate ?? 0;
  return (((Math.round(Number(said) / 90) * 90) % 360) + 360) % 360 || 0;
}

/** The video stream, never a cover picture. */
export const pictureStream = (p: Probed) =>
  p.streams.find((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
