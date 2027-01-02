// A clip in: probed, made upright, brought to normal colours and a steady 30
// frames a second, and written as two clean copies. The full one is what the
// finished video is made from; the small one, with a whole picture every ten
// frames, is what the editor jumps around in. No model is anywhere near this.
//
// The picture is read in pieces of ten seconds. A function lives 300 seconds,
// so a long clip may need two: what is done by then is handed back
// (`CutShort`), kept in storage, and the next reading goes on from there.

import { promises as fs } from "node:fs";
import path from "node:path";
import { isGeneratedLabel } from "../content/disclosure";
import { UnreadableFile } from "./error";
import { saysMachineMade } from "./picture";
import { CLIP_LIMITS, COPY } from "./rules";
import type { Probed, ProbedStream } from "./tools";
import { NO_TAGS, ToolError, ffmpeg, openedAs, pictureStream, probeFile, turnOf } from "./tools";

/** What FFmpeg may be asked to decode. Anything else is refused before it is opened for real. */
const PICTURE_CODECS = new Set(["h264", "hevc", "vp8", "vp9", "av1", "mpeg4", "prores", "mjpeg"]);
const SOUND_CODECS = new Set([
  "aac",
  "mp3",
  "opus",
  "vorbis",
  "flac",
  "alac",
  "ac3",
  "eac3",
  "amr_nb",
  "amr_wb",
]);
const HDR = { "arib-std-b67": "arib-std-b67", smpte2084: "smpte2084" } as const;

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

/** Pure: the size a copy gets, upright, square-pixelled and never bigger than what came in. */
export function copySize(w: number, h: number, side: number): { w: number; h: number } {
  const k = Math.min(1, side / Math.min(w, h));
  return { w: even(w * k), h: even(h * k) };
}

export interface VideoPlan {
  frames: number;
  parts: number;
  full: { w: number; h: number };
  small: { w: number; h: number };
  stream: number;
  sound: number | null;
  hdr: string | null;
  /** How the picture's numbers stand for colours, when the file doesn't say: HD film without a word is BT.709. */
  matrix: "bt709" | "auto";
}

/** Sound FFmpeg knows: the newest phones add a second track it doesn't. */
const soundStream = (p: Probed): ProbedStream | undefined =>
  p.streams.find(
    (s) =>
      s.codec_type === "audio" &&
      (SOUND_CODECS.has(s.codec_name ?? "") || (s.codec_name ?? "").startsWith("pcm_")),
  );

/** Pure: what will be made of a probed clip, or the reason it can't be. */
export function planVideo(p: Probed): VideoPlan {
  const v = pictureStream(p);
  if (!v?.width || !v.height) throw new UnreadableFile("noPicture");
  if (!PICTURE_CODECS.has(v.codec_name ?? "")) throw new UnreadableFile("codec");
  if (Math.max(v.width, v.height) > CLIP_LIMITS.video_side) throw new UnreadableFile("tooWide");
  const seconds = Number.parseFloat(v.duration ?? "") || p.duration;
  if (seconds > CLIP_LIMITS.video.seconds + 0.5) throw new UnreadableFile("tooLong");
  const frames = Math.round(seconds * COPY.fps);
  if (frames < 3) throw new UnreadableFile("tooShort");
  const [a, b] = (v.sample_aspect_ratio ?? "1:1").split(":").map(Number);
  const wide = a && b ? (v.width * a) / b : v.width;
  const [w, h] = turnOf(v) % 180 === 90 ? [v.height, wide] : [wide, v.height];
  return {
    frames,
    parts: Math.ceil(frames / COPY.part_frames),
    full: copySize(w, h, COPY.full_side),
    small: copySize(w, h, COPY.small_side),
    stream: v.index,
    sound: soundStream(p)?.index ?? null,
    hdr: HDR[v.color_transfer as keyof typeof HDR] ?? null,
    // FFmpeg takes a silent file for old television, and every red in it would shift.
    matrix:
      (v.color_space ?? "unknown") === "unknown" && Math.min(v.width, v.height) >= 720
        ? "bt709"
        : "auto",
  };
}

/** Bright phone film to the colours every screen shows: linear light, a soft shoulder, then BT.709. */
const toNormal = (hdr: string) =>
  `zscale=tin=${hdr}:pin=bt2020:min=bt2020nc:rin=tv:t=linear:npl=203,format=gbrpf32le,` +
  "zscale=p=bt709,tonemap=tonemap=mobius:param=0.75:desat=0:peak=4.926," +
  "zscale=t=bt709:m=bt709:p=bt709:r=tv:d=ordered,format=yuv420p";

const BT709 = [
  ...["-color_primaries", "bt709", "-color_trc", "bt709"],
  ...["-colorspace", "bt709", "-color_range", "tv"],
];

/** The most a second of picture may weigh, so that a whole clip's copy fits its share of the disk. */
function rate(most: number, kbps: number, frames: number): string[] {
  const fits = Math.floor((most * 8) / 1000 / (frames / COPY.fps) - 200);
  const k = Math.max(600, Math.min(kbps, fits));
  return ["-maxrate", `${k}k`, "-bufsize", `${k}k`];
}

/** One piece of the picture, both sizes in one reading of the file. */
async function readPart(
  file: string,
  type: string,
  plan: VideoPlan,
  part: number,
  out: { full: string; small: string },
  timeoutMs: number,
): Promise<void> {
  const from = part * COPY.part_frames;
  const count = Math.min(COPY.part_frames, plan.frames - from);
  // A later piece begins on a whole second, so the 30-a-second grid is the same for every piece.
  // What comes before it, back to the last whole picture, is read too: where a screen stood still
  // for a minute, the picture to show is one from long before.
  const seek = part === 0 ? [] : ["-noaccurate_seek", "-ss", String(from / COPY.fps)];
  const start = part === 0 ? ":start_time=0" : "";
  // The last picture is held when the film ends early: every piece has its exact number.
  const hold = Math.ceil(plan.frames / COPY.fps) + 1;
  const { full, small } = plan;
  const colour = plan.hdr
    ? `scale=${full.w}:${full.h}:flags=bicubic,${toNormal(plan.hdr)}`
    : `scale=${full.w}:${full.h}:flags=bicubic:in_color_matrix=${plan.matrix}:out_color_matrix=bt709:out_range=tv,format=yuv420p`;
  const h264 = ["-c:v", "libx264", "-preset", "veryfast", "-profile:v", "high", "-bf", "0"];
  // The rate is said again here: FFmpeg 7 forgets it after setpts, and would write 25 a second.
  const shared = [
    "-an",
    "-r",
    String(COPY.fps),
    "-video_track_timescale",
    "15360",
    ...NO_TAGS,
    ...BT709,
  ];
  await ffmpeg(
    [
      ...seek,
      ...openedAs(type),
      "-i",
      file,
      "-filter_complex",
      `[0:${plan.stream}]fps=${COPY.fps}${start},tpad=stop_mode=clone:stop_duration=${hold},` +
        `trim=start_pts=0:end_pts=${count},setpts=PTS-STARTPTS,` +
        `${colour},setsar=1,split[f][a];[a]scale=${small.w}:${small.h}:flags=bicubic[s]`,
      ...["-map", "[f]", ...h264, "-crf", String(COPY.full_crf), "-g", "60"],
      ...rate(COPY.full_bytes, COPY.full_kbps, plan.frames),
      ...[...shared, out.full],
      ...["-map", "[s]", ...h264, "-crf", String(COPY.small_crf)],
      ...["-g", String(COPY.small_gop), "-sc_threshold", "0"],
      ...rate(COPY.small_bytes, COPY.small_kbps, plan.frames),
      ...[...shared, out.small],
    ],
    timeoutMs,
  );
  // Nothing could be decoded there, and FFmpeg didn't mind: no second try would find it.
  const made = await probeFile(out.small, "video/mp4").catch(() => null);
  const got = Number((made && pictureStream(made)?.nb_frames) ?? 0);
  if (got !== count) throw new UnreadableFile("unreadable");
}

export interface Sound {
  /** The loudest point of each fiftieth of a second, 0 to 1. Null: silent from end to end. */
  wave: number[] | null;
  seconds: number;
}

/** Under this, a sound track is silence. */
const SILENT = 0.002;
const RATE = 48_000;

/** The sound once: to AAC on the disk, and its peaks counted on the way past. */
export async function readSound(
  file: string,
  type: string,
  stream: number,
  most: number,
  out: string,
  timeoutMs: number,
): Promise<Sound> {
  const window = (RATE / COPY.peaks_a_second) * 2; // both ears
  const wave: number[] = [];
  let peak = 0;
  let seen = 0;
  let odd: Buffer = Buffer.alloc(0);
  const filter = ["-af", "aresample=48000:async=1:first_pts=0", "-ac", "2", "-t", String(most)];
  await ffmpeg(
    [
      ...openedAs(type),
      "-i",
      file,
      ...["-map", `0:${stream}`, ...filter, "-c:a", "aac", "-b:a", "192k"],
      ...[...NO_TAGS, "-movflags", "+faststart", "-f", "mp4", out],
      ...["-map", `0:${stream}`, ...filter, "-f", "s16le", "-c:a", "pcm_s16le", "pipe:1"],
    ],
    timeoutMs,
    (chunk) => {
      const b = odd.length > 0 ? Buffer.concat([odd, chunk]) : chunk;
      const whole = b.length - (b.length % 2);
      for (let i = 0; i < whole; i += 2) {
        const v = Math.abs(b.readInt16LE(i));
        if (v > peak) peak = v;
        seen += 1;
        if (seen % window === 0) {
          wave.push(Math.round((peak / 32768) * 100) / 100);
          peak = 0;
        }
      }
      odd = b.subarray(whole);
    },
  );
  if (seen % window !== 0) wave.push(Math.round((peak / 32768) * 100) / 100);
  const loudest = wave.reduce((m, v) => Math.max(m, v), 0);
  return { wave: loudest < SILENT ? null : wave, seconds: seen / 2 / RATE };
}

export interface Strip {
  n: number;
  /** Seconds between two pictures. */
  step: number;
  tw: number;
  th: number;
}

/** Pictures along the clip, in one row; how much each differs from the one before; and one still for the list. */
async function readStrip(
  small: string,
  plan: VideoPlan,
  dir: string,
): Promise<{ strip: Strip; move: number[]; file: string; poster: string }> {
  const seconds = plan.frames / COPY.fps;
  const n = Math.min(plan.frames, COPY.strip_max, Math.max(2, Math.round(seconds * 2)));
  const at = Array.from({ length: n }, (_, i) => Math.floor((i * plan.frames) / n));
  const th = COPY.strip_height;
  const tw = even((plan.small.w / plan.small.h) * th);
  const file = path.join(dir, "strip.jpg");
  const poster = path.join(dir, "poster.jpg");
  const still = copySize(plan.small.w, plan.small.h, COPY.poster_side);
  const grey: Buffer[] = [];
  await ffmpeg(
    [
      ...openedAs("video/mp4"),
      "-i",
      small,
      "-filter_complex",
      `[0:v]split[v][w];[v]select='${at.map((f) => `eq(n,${f})`).join("+")}',split[a][b];` +
        `[a]scale=${tw}:${th}:flags=area,tile=${n}x1[strip];` +
        `[b]scale=24:24:flags=area,format=gray[grey];` +
        `[w]select='eq(n,${at[Math.min(1, n - 1)]})',scale=${still.w}:${still.h}[still]`,
      ...["-map", "[strip]", "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "4", ...NO_TAGS, file],
      ...["-map", "[still]", "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "3", ...NO_TAGS, poster],
      ...["-map", "[grey]", "-fps_mode", "passthrough", "-c:v", "rawvideo", "-f", "rawvideo"],
      "pipe:1",
    ],
    120_000,
    (chunk) => grey.push(chunk),
  );
  const all = Buffer.concat(grey);
  const size = 24 * 24;
  if (all.length !== n * size) throw new Error("the strip has a picture too many or too few");
  const move = Array.from({ length: n }, (_, i) => {
    let d = 0;
    for (let k = 0; i > 0 && k < size; k += 1) {
      d += Math.abs(all[i * size + k]! - all[(i - 1) * size + k]!);
    }
    return Math.round(Math.min(1, d / size / 60) * 1000) / 1000;
  });
  move[0] = move[1] ?? 0;
  return { strip: { n, step: seconds / n, tw, th }, move, file, poster };
}

/** Tags our own copies may carry: what an MP4 says about itself. Anything else came from the person's file. */
const OWN_TAGS = new Set([
  "major_brand",
  "minor_version",
  "compatible_brands",
  "encoder",
  "language",
  "handler_name",
  "vendor_id",
]);

/** A copy is only believed after it is opened again: its picture, its size, its length, and nothing private. */
export async function checkCopy(
  file: string,
  want: { w: number; h: number; seconds: number; sound: boolean },
): Promise<void> {
  const p = await probeFile(file, "video/mp4");
  const v = pictureStream(p);
  const tags = [p.tags, ...p.streams.map((s) => s.tags ?? {})].flatMap((t) => Object.keys(t));
  const ok =
    v?.codec_name === "h264" &&
    v.pix_fmt === "yuv420p" &&
    v.width === want.w &&
    v.height === want.h &&
    turnOf(v) === 0 &&
    Math.abs((Number.parseFloat(v.duration ?? "") || p.duration) - want.seconds) < 0.15 &&
    p.streams.some((s) => s.codec_type === "audio") === want.sound &&
    tags.every((t) => OWN_TAGS.has(t));
  if (!ok) throw new Error("a copy came out wrong");
}

/** Time ran out between two pieces. `done` pieces are on the disk. */
export class CutShort extends Error {
  constructor(readonly done: number) {
    super("cut short");
    this.name = "CutShort";
  }
}

export interface VideoCopies {
  w: number;
  h: number;
  seconds: number;
  sound: Sound | null;
  strip: Strip;
  move: number[];
  files: { full: string; small: string; strip: string; poster: string };
  ai: boolean;
}

export const partFile = (dir: string, size: "full" | "small", part: number) =>
  path.join(dir, `${size}-${part}.mp4`);

/** Whether the clip says a machine made it: our own label, or the mark the makers agreed on. */
async function machineMade(file: string, p: Probed): Promise<boolean> {
  if (Object.values(p.tags).some((t) => isGeneratedLabel(t) || saysMachineMade(Buffer.from(t)))) {
    return true;
  }
  // The mark sits in a box at either end of the file.
  const handle = await fs.open(file, "r");
  try {
    const { size } = await handle.stat();
    const look = Math.min(size, 4 * 1024 * 1024);
    const b = Buffer.alloc(look);
    for (const at of [0, size - look]) {
      await handle.read(b, 0, look, at);
      if (saysMachineMade(b)) return true;
    }
    return false;
  } finally {
    await handle.close();
  }
}

/**
 * The clip at `file` into `dir`. Pieces already in `dir` (partFile) are used
 * as they are. Deletes `file` once nothing more is read from it: the disk of
 * a function can't hold the upload, the pieces and the joined copies at once.
 */
export async function readVideo(args: {
  file: string;
  type: string;
  dir: string;
  /** Pieces done by an earlier reading. */
  done?: number;
  /** When to stop starting new pieces (ms since 1970). */
  until?: number;
}): Promise<VideoCopies> {
  const { dir } = args;
  let { file, type } = args;
  let probed = await probeFile(file, type);
  if (probed.duration === 0) {
    // What a browser records says nothing about its length: written out again, it does.
    const whole = path.join(dir, "whole.mkv");
    await ffmpeg(
      [...openedAs(type), "-i", file, "-map", "0:v:0", "-map", "0:a?", "-c", "copy", whole],
      60_000,
    );
    await fs.rm(file, { force: true });
    file = whole;
    type = "video/webm";
    probed = await probeFile(file, type);
  }
  const plan = planVideo(probed);
  const seconds = plan.frames / COPY.fps;
  const ai = await machineMade(file, probed);

  const until = args.until ?? Number.POSITIVE_INFINITY;
  const first = args.done ?? 0;
  let slowest = 0;
  for (let part = first; part < plan.parts; part += 1) {
    const now = Date.now();
    // The first piece always runs, so every reading gets further.
    if (part > first && now + slowest * 1.2 > until) throw new CutShort(part);
    try {
      await readPart(
        file,
        type,
        plan,
        part,
        { full: partFile(dir, "full", part), small: partFile(dir, "small", part) },
        Math.min(200_000, Math.max(30_000, until + 40_000 - now)),
      );
    } catch (error) {
      if (error instanceof ToolError && error.timedOut && part > first) {
        throw new CutShort(part);
      }
      throw error;
    }
    slowest = Math.max(slowest, Date.now() - now);
  }

  let sound: Sound | null = null;
  const soundFile = path.join(dir, "sound.m4a");
  if (plan.sound !== null) {
    sound = await readSound(file, type, plan.sound, seconds, soundFile, 120_000);
  }
  await fs.rm(file, { force: true });
  const heard = sound?.wave ? sound : null;

  const files = { full: path.join(dir, "full.mp4"), small: path.join(dir, "small.mp4") };
  for (const size of ["full", "small"] as const) {
    const list = path.join(dir, `${size}.txt`);
    const parts = Array.from({ length: plan.parts }, (_, i) => `file '${size}-${i}.mp4'\n`);
    await fs.writeFile(list, parts.join(""));
    await ffmpeg(
      [
        ...["-f", "concat", "-safe", "0", "-protocol_whitelist", "file", "-i", list],
        ...(heard ? ["-i", soundFile, "-map", "0:v:0", "-map", "1:a:0"] : ["-map", "0:v:0"]),
        ...["-c", "copy", "-video_track_timescale", "15360", ...NO_TAGS],
        ...["-movflags", "+faststart", files[size]],
      ],
      120_000,
    );
    for (let i = 0; i < plan.parts; i += 1) await fs.rm(partFile(dir, size, i), { force: true });
    await checkCopy(files[size], { ...plan[size], seconds, sound: heard !== null });
  }
  const s = await readStrip(files.small, plan, dir);
  return {
    ...plan.full,
    seconds,
    sound: heard,
    strip: s.strip,
    move: s.move,
    files: { ...files, strip: s.file, poster: s.poster },
    ai,
  };
}

/** Music or a voice: one AAC copy, its peaks and its true length. */
export async function readAudio(args: {
  file: string;
  type: string;
  dir: string;
}): Promise<{ file: string; sound: Sound }> {
  const probed = await probeFile(args.file, args.type);
  const stream = soundStream(probed);
  if (!stream) {
    throw new UnreadableFile(
      probed.streams.some((s) => s.codec_type === "audio") ? "codec" : "noSound",
    );
  }
  const most = CLIP_LIMITS.audio.seconds;
  if (probed.duration > most + 1) throw new UnreadableFile("tooLong");
  const file = path.join(args.dir, "sound.m4a");
  // A second more than allowed is read, so a file that lied about its length is caught.
  const sound = await readSound(args.file, args.type, stream.index, most + 2, file, 200_000);
  if (sound.seconds > most + 1) throw new UnreadableFile("tooLong");
  if (sound.seconds < 0.1) throw new UnreadableFile("tooShort");
  return { file, sound };
}
