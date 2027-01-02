// A photo in: its size and how it was turned, read from its own first bytes
// before anything opens it, then a clean copy made upright by FFmpeg.

import { promises as fs } from "node:fs";
import path from "node:path";
import { readJpegLabels } from "../content/generate/label";
import { UnreadableFile } from "./error";
import { CLIP_LIMITS, COPY } from "./rules";
import { NO_TAGS, ffmpeg, openedAs } from "./tools";

export interface PictureFacts {
  w: number;
  h: number;
  /** EXIF's 1 to 8: how to turn it upright. */
  turn: number;
  /** It may let what is under it through, so its copy stays a PNG. */
  alpha: boolean;
}

/** The turn written in an EXIF block ("II*" or "MM*" first), else 1. */
export function exifTurn(b: Buffer): number {
  if (b.length < 14) return 1;
  const little = b.toString("latin1", 0, 2) === "II";
  const u16 = (at: number) => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (at: number) => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));
  const list = u32(4);
  if (list + 2 > b.length) return 1;
  for (let i = 0, n = u16(list); i < n; i += 1) {
    const at = list + 2 + i * 12;
    if (at + 12 > b.length) return 1;
    if (u16(at) === 0x0112) {
      const v = u16(at + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

const EXIF = Buffer.from("Exif\0\0", "latin1");

function jpeg(b: Buffer): PictureFacts | null {
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) return null;
  let turn = 1;
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 0xff) return null;
    const mark = b[at + 1]!;
    if (mark === 0xff) {
      at += 1;
      continue;
    }
    const size = b.readUInt16BE(at + 2);
    if (mark === 0xe1 && b.subarray(at + 4, at + 10).equals(EXIF)) {
      turn = exifTurn(b.subarray(at + 10, at + 2 + size));
    }
    // A frame header: every C0 to CF but the tables (C4, C8, CC).
    if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) {
      return { h: b.readUInt16BE(at + 5), w: b.readUInt16BE(at + 7), turn, alpha: false };
    }
    at += 2 + size;
  }
  return null;
}

function png(b: Buffer): PictureFacts | null {
  if (b.length < 33 || b.toString("latin1", 1, 4) !== "PNG") return null;
  const facts = { w: b.readUInt32BE(16), h: b.readUInt32BE(20), turn: 1, alpha: false };
  facts.alpha = b[25] === 4 || b[25] === 6;
  for (let at = 8; at + 12 <= b.length;) {
    const size = b.readUInt32BE(at);
    const name = b.toString("latin1", at + 4, at + 8);
    if (name === "tRNS") facts.alpha = true;
    if (name === "eXIf") facts.turn = exifTurn(b.subarray(at + 8, at + 8 + size));
    at += 12 + size;
  }
  return facts;
}

function webp(b: Buffer): PictureFacts | null {
  if (b.length < 30 || b.toString("latin1", 0, 4) !== "RIFF") return null;
  if (b.toString("latin1", 8, 12) !== "WEBP") return null;
  const facts = { w: 0, h: 0, turn: 1, alpha: false };
  for (let at = 12; at + 8 <= b.length;) {
    const name = b.toString("latin1", at, at + 4);
    const size = b.readUInt32LE(at + 4);
    const d = b.subarray(at + 8, at + 8 + size);
    if (name === "VP8X" && d.length >= 10) {
      facts.alpha = (d[0]! & 0x10) !== 0;
      facts.w = d.readUIntLE(4, 3) + 1;
      facts.h = d.readUIntLE(7, 3) + 1;
    } else if (name === "VP8 " && facts.w === 0 && d.length >= 10) {
      facts.w = d.readUInt16LE(6) & 0x3fff;
      facts.h = d.readUInt16LE(8) & 0x3fff;
    } else if (name === "VP8L" && facts.w === 0 && d.length >= 5) {
      const bits = d.readUInt32LE(1);
      facts.w = (bits & 0x3fff) + 1;
      facts.h = ((bits >> 14) & 0x3fff) + 1;
      facts.alpha = ((bits >> 28) & 1) === 1;
    } else if (name === "EXIF") {
      facts.turn = exifTurn(d.subarray(0, 6).equals(EXIF) ? d.subarray(6) : d);
    }
    at += 8 + size + (size % 2);
  }
  return facts;
}

/** Pure: null when the bytes aren't the type they were sent as. */
export function pictureFacts(bytes: Buffer, contentType: string): PictureFacts | null {
  const read = { "image/jpeg": jpeg, "image/png": png, "image/webp": webp }[contentType];
  const facts = read?.(bytes) ?? null;
  return facts && facts.w > 0 && facts.h > 0 ? facts : null;
}

/** FFmpeg's words for each EXIF turn. */
const TURNS: Readonly<Record<number, string>> = {
  2: "hflip,",
  3: "hflip,vflip,",
  4: "vflip,",
  5: "transpose=0,",
  6: "transpose=1,",
  7: "transpose=3,",
  8: "transpose=2,",
};

/**
 * Pure: a picture with every note in it taken out. What stays is what it needs
 * to be drawn: for a JPEG its colour profile, for a PNG its standard chunks.
 */
export function withoutNotes(b: Buffer): Buffer {
  const out: Buffer[] = [];
  if (b.readUInt16BE(0) === 0xffd8) {
    out.push(b.subarray(0, 2));
    let at = 2;
    while (at + 4 <= b.length && b[at] === 0xff && b[at + 1] !== 0xda) {
      const mark = b[at + 1]!;
      const end = at + 2 + b.readUInt16BE(at + 2);
      const note =
        mark === 0xfe || (mark >= 0xe1 && mark <= 0xef && mark !== 0xe2 && mark !== 0xee);
      if (!note) out.push(b.subarray(at, end));
      at = end;
    }
    out.push(b.subarray(at));
  } else {
    const keep = new Set([
      "IHDR",
      "PLTE",
      "IDAT",
      "IEND",
      "tRNS",
      "gAMA",
      "cHRM",
      "sRGB",
      "iCCP",
      "sBIT",
      "cICP",
    ]);
    out.push(b.subarray(0, 8));
    for (let at = 8; at + 12 <= b.length;) {
      const end = at + 12 + b.readUInt32BE(at);
      if (keep.has(b.toString("latin1", at + 4, at + 8))) out.push(b.subarray(at, end));
      at = end;
    }
  }
  return Buffer.concat(out);
}

/** The mark every maker puts on a picture or clip a machine made (IPTC), however it is packed. */
export function saysMachineMade(bytes: Buffer): boolean {
  return bytes.includes("rainedAlgorithmicMedia", 0, "latin1");
}

export interface PictureCopies {
  w: number;
  h: number;
  ext: "jpg" | "png";
  type: "image/jpeg" | "image/png";
  full: string;
  small: string;
  poster: string;
  ai: boolean;
}

/** Reads the picture at `file` into three clean, upright copies in `dir`. */
export async function readPicture(
  file: string,
  contentType: string,
  dir: string,
): Promise<PictureCopies> {
  const bytes = await fs.readFile(file);
  const facts = pictureFacts(bytes, contentType);
  if (!facts) throw new UnreadableFile("unreadable");
  if (facts.w * facts.h > CLIP_LIMITS.image.pixels) throw new UnreadableFile("tooWide");
  const ext = facts.alpha ? "png" : "jpg";
  const turned = facts.turn >= 5;
  const [w, h] = turned ? [facts.h, facts.w] : [facts.w, facts.h];
  const sized = (side: number) => {
    const k = Math.min(1, side / Math.max(w, h));
    return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))] as const;
  };
  const full = path.join(dir, `full.${ext}`);
  const small = path.join(dir, `small.${ext}`);
  const poster = path.join(dir, "poster.jpg");
  const [fw, fh] = sized(COPY.image_side);
  const [sw, sh] = sized(COPY.image_small_side);
  const [pw, ph] = sized(COPY.poster_side);
  const as = (e: string) =>
    e === "png" ? ["-c:v", "png"] : ["-c:v", "mjpeg", "-q:v", "2", "-pix_fmt", "yuvj420p"];
  await ffmpeg(
    [
      // Turned by the numbers read above, once: some builds turn it too.
      "-noautorotate",
      ...openedAs(contentType),
      "-i",
      file,
      "-filter_complex",
      `[0:v]${TURNS[facts.turn] ?? ""}scale=${fw}:${fh}:flags=lanczos,split=3[f][a][b];` +
        `[a]scale=${sw}:${sh}:flags=lanczos[s];[b]scale=${pw}:${ph}:flags=lanczos[p]`,
      ...["-map", "[f]", "-frames:v", "1", ...NO_TAGS, ...as(ext), full],
      ...["-map", "[s]", "-frames:v", "1", ...NO_TAGS, ...as(ext), small],
      ...["-map", "[p]", "-frames:v", "1", ...NO_TAGS, ...as("jpg"), poster],
    ],
    90_000,
  );
  for (const made of [full, small, poster]) {
    // Without the mark the build can't tell which file this is and puts the whole project into the server part.
    await fs.writeFile(made, withoutNotes(await fs.readFile(/* turbopackIgnore: true */ made)));
  }
  const made = pictureFacts(await fs.readFile(full), ext === "png" ? "image/png" : "image/jpeg");
  if (made?.w !== fw || made.h !== fh) throw new Error("the picture's copy has the wrong size");
  return {
    w: fw,
    h: fh,
    ext,
    type: ext === "png" ? "image/png" : "image/jpeg",
    full,
    small,
    poster,
    ai: saysMachineMade(bytes) || (contentType === "image/jpeg" && readJpegLabels(bytes).generated),
  };
}
