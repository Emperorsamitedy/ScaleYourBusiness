// The clip editor's limits, stated once (TASKS-TEDI 194). No imports: the
// screens may read it too.
//
// What the file store allows and costs, read on 2 January 2027 at
// https://vercel.com/docs/vercel-blob/usage-and-pricing :
//   - Hobby: 1 GB stored on average over a month, 10 GB downloaded, 2,000
//     uploads ("advanced operations"). Going over closes the store for 30 days,
//     for everything ScaleX keeps there, not only clips
//   - Pro: $0.023 a GB a month stored, $0.05 a GB downloaded, $5 a million uploads
//   - one file may be up to 5 TB; over 100 MB it should be sent in parts
//   - what a browser sends straight to the store isn't charged as transfer
//   - every part of a file sent in parts is one upload, and so are starting and
//     ending it: a 300 MB clip in parts of 32 MB is 12, and its copies, read in
//     pieces, about 25 more, so Hobby's 2,000 are some 50 such clips a month
// So room is counted before every upload: for a business, and for all of ScaleX
// (STORE_BYTES, raised with CLIPS_STORE_GB once the plan is Pro), and uploads
// and downloads are counted by the month (./month, monthLimits).
//
// What the server can do: a function has 500 MB of disk and 300 seconds on
// Hobby. An upload, its two copies and the joining of them must fit that disk.

const MB = 1024 * 1024;
const GB = 1024 * MB;

export const CLIP_LIMITS = {
  /** A minute of 4K from a phone is 170 to 400 MB. */
  video: { bytes: 300 * MB, seconds: 180 },
  audio: { bytes: 60 * MB, seconds: 600 },
  image: { bytes: 30 * MB, pixels: 120_000_000 },
  /** Wider or taller than 4K is refused: one frame of 8K film fills the server's memory. */
  video_side: 4096,
  files_per_project: 60,
  projects: 100,
  /** Granted a day, so sending and taking back can't go on without end. */
  files_per_day: 200,
  /** Held for one business: copies, and uploads on their way. */
  business_bytes: 2 * GB,
  /** The editor's own document. A request body can hold 4.5 MB. */
  doc_bytes: 2 * MB,
  doc_seconds: 1800,
  /** Saves that can be gone back to, and, apart from them, the ones a person asked to keep. */
  versions: 40,
  kept_versions: 50,
  title: 120,
} as const;

/** Everything the editor may hold for all businesses: under Hobby's 1 GB, unless CLIPS_STORE_GB says more. */
export const STORE_BYTES = 900 * MB;

export function storeBytes(raw: string | undefined = process.env.CLIPS_STORE_GB): number {
  const gb = Number(raw);
  return raw !== undefined && Number.isFinite(gb) && gb > 0 ? Math.round(gb * GB) : STORE_BYTES;
}

export interface MonthUse {
  uploads: number;
  bytes_out: number;
}
/** New clips stop at this share of the month's allowance: the same store holds every other picture and video. */
export const MONTH_SHARE = 0.7;
/** The free plan's month, unless CLIPS_STORE_UPLOADS and CLIPS_STORE_OUT_GB say more. */
const STORE_MONTH = { uploads: 2_000, out_gb: 10 } as const;

const over0 = (raw: string | undefined, otherwise: number): number =>
  raw !== undefined && Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : otherwise;

/** What the store allows all of ScaleX in a month. */
export const monthLimits = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): MonthUse => ({
  uploads: Math.round(over0(env.CLIPS_STORE_UPLOADS, STORE_MONTH.uploads)),
  bytes_out: Math.round(over0(env.CLIPS_STORE_OUT_GB, STORE_MONTH.out_gb) * GB),
});

export const monthFull = (use: MonthUse, most = monthLimits()): boolean =>
  use.uploads >= most.uploads * MONTH_SHARE || use.bytes_out >= most.bytes_out * MONTH_SHARE;

/** Uploads one file counts as: its parts, and their beginning and end. */
const inParts = (bytes: number, part: number, over: number): number =>
  bytes > over ? Math.ceil(bytes / part) + 2 : 1;
/** As the editor sends it (public/clip-editor/store.js PART). */
export const browserUploads = (bytes: number): number => inParts(bytes, 32 * MB, 64 * MB);
/** Over this ScaleX itself sends a file in parts, as the store advises: @vercel/blob makes them 8 MB. */
export const PARTS_OVER = 100 * MB;
export const serverUploads = (bytes: number): number => inParts(bytes, 8 * MB, PARTS_OVER);

/**
 * The finished video ScaleX takes: what Instagram, Facebook and TikTok all post.
 * 3 to 90 seconds and at most 1920 wide or tall (Reels), and no bigger than the
 * gallery on /content can show.
 */
export const FINISH_LIMITS = {
  bytes: 80 * MB,
  min_seconds: 3,
  max_seconds: 90,
  max_side: 1920,
  min_side: 320,
} as const;

/** Clips leave storage this long after the project was last opened. The project itself stays. */
export const KEEP_DAYS = 30;

/** How long a grant to send lives. */
export const GRANT_MS = 30 * 60_000;
/** Reading is tried this often, then the file is failed with its reason. The database checks it too. */
export const READ_TRIES = 3;
/** A reading this old died with its function (which lives 300 seconds). */
export const STALE_READ_MS = 6 * 60_000;

/* ── the copies ── */

export const COPY = {
  fps: 30,
  /** Pieces the picture is read in, in frames: what is done is kept when the time runs out. */
  part_frames: 300,
  full_side: 1080,
  small_side: 540,
  full_crf: 17,
  small_crf: 24,
  /** The most the two copies of one clip may weigh; the picture's rate follows from its length. */
  full_bytes: 110 * MB,
  small_bytes: 30 * MB,
  full_kbps: 24_000,
  small_kbps: 3_000,
  /** A jump in the small copy decodes at most this many frames. */
  small_gop: 10,
  image_side: 4096,
  image_small_side: 1280,
  strip_height: 72,
  strip_max: 60,
  poster_side: 360,
  peaks_a_second: 50,
} as const;

/* ── what may be sent ── */

export type FileKind = "video" | "image" | "audio";

export interface SentType {
  kind: FileKind;
  /** Of the path in storage. */
  ext: string;
}

/** Every type a phone, a computer or the editor's own recorder makes. */
export const SENT_TYPES: Readonly<Record<string, SentType>> = {
  "video/mp4": { kind: "video", ext: "mp4" },
  "video/quicktime": { kind: "video", ext: "mov" },
  "video/webm": { kind: "video", ext: "webm" },
  "image/jpeg": { kind: "image", ext: "jpg" },
  "image/png": { kind: "image", ext: "png" },
  "image/webp": { kind: "image", ext: "webp" },
  "audio/mpeg": { kind: "audio", ext: "mp3" },
  "audio/mp4": { kind: "audio", ext: "m4a" },
  "audio/aac": { kind: "audio", ext: "aac" },
  "audio/wav": { kind: "audio", ext: "wav" },
  "audio/webm": { kind: "audio", ext: "webm" },
  "audio/ogg": { kind: "audio", ext: "ogg" },
  "audio/flac": { kind: "audio", ext: "flac" },
};

/** Other names browsers give the same types. */
const SAME_TYPE: Readonly<Record<string, string>> = {
  "video/x-m4v": "video/mp4",
  "image/jpg": "image/jpeg",
  "audio/mp3": "audio/mpeg",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/x-aac": "audio/aac",
  "audio/aacp": "audio/aac",
  "audio/wave": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/x-flac": "audio/flac",
};

const BY_NAME: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
};

/**
 * Pure: the type a file is sent as, from what the browser says it is, else from
 * its name (Windows often says nothing about a .mov). Null: not one we open.
 */
export function sentTypeOf(contentType: unknown, name: unknown): string | null {
  const said =
    typeof contentType === "string" ? (contentType.split(";")[0] ?? "").trim().toLowerCase() : "";
  const type = SAME_TYPE[said] ?? said;
  if (Object.prototype.hasOwnProperty.call(SENT_TYPES, type)) return type;
  if (type !== "" && type !== "application/octet-stream") return null;
  const ext = typeof name === "string" ? /\.([a-z0-9]{2,4})$/i.exec(name)?.[1] : undefined;
  return (ext && BY_NAME[ext.toLowerCase()]) || null;
}

/** What the editor is told, so it can say a limit before a file is sent. */
export function limitsView(
  held: number,
  upload: "client" | "server" | "none",
  /** This month's share of uploads or downloads is used: no new clip until the next one. */
  month_full = false,
) {
  return {
    upload,
    types: Object.keys(SENT_TYPES),
    video: CLIP_LIMITS.video,
    audio: CLIP_LIMITS.audio,
    image: { bytes: CLIP_LIMITS.image.bytes },
    files: CLIP_LIMITS.files_per_project,
    doc_bytes: CLIP_LIMITS.doc_bytes,
    storage: { held, max: CLIP_LIMITS.business_bytes },
    month_full,
    finish: FINISH_LIMITS,
    keep_days: KEEP_DAYS,
  };
}
