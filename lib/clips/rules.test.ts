// The limits, the types, and the pure half of reading: sizes, turns, notes.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { fileSaysMachineMade, saysMachineMade } from "./machine-made";
import { exifTurn, pictureFacts, withoutNotes } from "./picture";
import { copySize, planVideo } from "./read";
import {
  CLIP_LIMITS,
  SENT_TYPES,
  STORE_BYTES,
  browserUploads,
  limitsView,
  monthFull,
  monthLimits,
  sentTypeOf,
  serverUploads,
  storeBytes,
} from "./rules";
import { openedAs, turnOf } from "./tools";
import type { Probed } from "./tools";
import { UnreadableFile } from "./error";

describe("what may be sent", () => {
  it("knows a file by its type, and by its name only when the browser says nothing", () => {
    expect(sentTypeOf("video/quicktime", "a.mov")).toBe("video/quicktime");
    expect(sentTypeOf("audio/x-m4a", "a.m4a")).toBe("audio/mp4");
    expect(sentTypeOf("video/webm;codecs=vp9,opus", "")).toBe("video/webm");
    expect(sentTypeOf("", "IMG_1.MOV")).toBe("video/quicktime");
    expect(sentTypeOf("application/octet-stream", "song.mp3")).toBe("audio/mpeg");
  });

  it("refuses everything else, whatever it is called", () => {
    for (const [type, name] of [
      ["text/html", "a.mp4"],
      ["image/svg+xml", "a.png"],
      ["application/vnd.apple.mpegurl", "a.mp4"],
      ["image/heic", "a.heic"],
      ["", "a.exe"],
      ["", "mp4"],
      ["constructor", "a"],
      [null, null],
    ]) {
      expect(sentTypeOf(type, name), `${type} ${name}`).toBeNull();
    }
  });

  it("opens each type with its own reader, and only from the disk", () => {
    for (const type of Object.keys(SENT_TYPES)) {
      const args = openedAs(type);
      expect(args[0]).toBe("-f");
      expect(args.slice(2)).toEqual(["-protocol_whitelist", "file"]);
    }
    expect(openedAs("video/mp4")[1]).toBe("mov");
    expect(() => openedAs("application/vnd.apple.mpegurl")).toThrow(UnreadableFile);
  });

  it("keeps the whole store under the plan's gigabyte unless it is raised", () => {
    expect(storeBytes(undefined)).toBe(STORE_BYTES);
    expect(STORE_BYTES).toBeLessThan(1_000_000_000);
    expect(storeBytes("50")).toBe(50 * 1024 ** 3);
    for (const wrong of ["", "-1", "much"]) expect(storeBytes(wrong)).toBe(STORE_BYTES);
  });

  it("stops at 70% of the store's month, by its uploads or by what it sent out", () => {
    const GB = 1024 ** 3;
    expect(monthLimits({})).toEqual({ uploads: 2_000, bytes_out: 10 * GB });
    const more = { CLIPS_STORE_UPLOADS: "10000", CLIPS_STORE_OUT_GB: "100" };
    expect(monthLimits(more)).toEqual({ uploads: 10_000, bytes_out: 100 * GB });
    const wrong = { CLIPS_STORE_UPLOADS: "0", CLIPS_STORE_OUT_GB: "lots" };
    expect(monthLimits(wrong)).toEqual(monthLimits({}));
    const most = monthLimits({});
    expect(monthFull({ uploads: 1_399, bytes_out: 6.9 * GB }, most)).toBe(false);
    expect(monthFull({ uploads: 1_400, bytes_out: 0 }, most)).toBe(true);
    expect(monthFull({ uploads: 0, bytes_out: 7 * GB }, most)).toBe(true);
    expect(limitsView(0, "client").month_full).toBe(false);
    expect(limitsView(0, "client", true).month_full).toBe(true);
  });

  it("counts a file as its parts, sized as the editor and the store make them", () => {
    const MB = 1024 ** 2;
    expect(browserUploads(64 * MB)).toBe(1);
    expect(browserUploads(64 * MB + 1)).toBe(5);
    expect(serverUploads(100 * MB)).toBe(1);
    expect(serverUploads(160 * MB)).toBe(22);
    const editor = readFileSync("public/clip-editor/store.js", "utf8");
    expect(editor, "the parts in store.js have another size: change browserUploads").toMatch(
      /\bPART = 32 \* 1024 \* 1024\b/,
    );
  });
});

describe("what the editor's page says", () => {
  it("names the same number of saves and kept versions as are kept", () => {
    const page = readFileSync("public/clip-editor/settings.js", "utf8");
    const said =
      /The last \{1\} saves are here, and the last \{2\} you kept",\s*(\d+),\s*(\d+)/.exec(page);
    expect(
      said,
      "the sentence in versionList has changed: change this test with it",
    ).not.toBeNull();
    expect(said!.slice(1).map(Number)).toEqual([CLIP_LIMITS.versions, CLIP_LIMITS.kept_versions]);
  });
});

const probed = (v: object, more: object = {}): Probed => ({
  streams: [
    { index: 0, codec_type: "video", codec_name: "hevc", width: 3840, height: 2160, ...v },
    { index: 1, codec_type: "audio", codec_name: "apac" },
    { index: 2, codec_type: "audio", codec_name: "aac" },
  ],
  duration: 12.5,
  tags: {},
  ...more,
});
const why = (p: Probed): string => {
  try {
    planVideo(p);
    return "read";
  } catch (error) {
    if (error instanceof UnreadableFile) return error.note;
    throw error;
  }
};

describe("what becomes of a clip", () => {
  it("is upright, never bigger than it came, and even", () => {
    const plan = planVideo(probed({ side_data_list: [{ rotation: -90 }] }));
    expect(plan.full).toEqual({ w: 1080, h: 1920 });
    expect(plan.small).toEqual({ w: 540, h: 960 });
    expect(plan.frames).toBe(375);
    expect(plan.parts).toBe(2);
    expect(copySize(640, 361, 1080)).toEqual({ w: 640, h: 362 });
    expect(turnOf({ index: 0, side_data_list: [{ rotation: -90 }] })).toBe(270);
    expect(turnOf({ index: 0, tags: { rotate: "180" } })).toBe(180);
    expect(turnOf({ index: 0 })).toBe(0);
  });

  it("takes the sound it knows, past the one it doesn't", () => {
    expect(planVideo(probed({})).sound).toBe(2);
    expect(planVideo({ ...probed({}), streams: probed({}).streams.slice(0, 2) }).sound).toBeNull();
  });

  it("squares pixels that aren't, and sees bright film", () => {
    const wide = probed({ width: 1440, height: 1080, sample_aspect_ratio: "4:3" });
    expect(planVideo(wide).full).toEqual({ w: 1920, h: 1080 });
    expect(planVideo(probed({ color_transfer: "arib-std-b67" })).hdr).toBe("arib-std-b67");
    expect(planVideo(probed({ color_transfer: "bt709" })).hdr).toBeNull();
  });

  it("takes HD film that doesn't name its colours for BT.709, and leaves the rest to the file", () => {
    expect(planVideo(probed({})).matrix).toBe("bt709");
    expect(planVideo(probed({ color_space: "unknown" })).matrix).toBe("bt709");
    expect(planVideo(probed({ color_space: "smpte170m" })).matrix).toBe("auto");
    expect(planVideo(probed({ width: 640, height: 480 })).matrix).toBe("auto");
  });

  it("says why it can't", () => {
    expect(why(probed({}))).toBe("read");
    expect(why(probed({}, { duration: CLIP_LIMITS.video.seconds + 1 }))).toBe("tooLong");
    expect(why(probed({}, { duration: 0.05 }))).toBe("tooShort");
    expect(why(probed({ width: 7680, height: 4320 }))).toBe("tooWide");
    expect(why(probed({ codec_name: "gif" }))).toBe("codec");
    expect(why(probed({ codec_type: "audio" }))).toBe("noPicture");
    // A cover picture in a song isn't film.
    expect(why(probed({ disposition: { attached_pic: 1 } }))).toBe("noPicture");
  });
});

const jpeg = (...segments: [number, Buffer][]): Buffer =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...segments.flatMap(([mark, body]) => {
      const head = Buffer.from([0xff, mark, 0, 0]);
      head.writeUInt16BE(body.length + 2, 2);
      return [head, body];
    }),
    Buffer.from([0xff, 0xda, 0x00, 0x02, 1, 2, 3, 0xff, 0xd9]),
  ]);
const exif = (turn: number): Buffer => {
  const b = Buffer.alloc(26);
  b.write("MM", 0, "latin1");
  b.writeUInt16BE(42, 2);
  b.writeUInt32BE(8, 4);
  b.writeUInt16BE(1, 8);
  b.writeUInt16BE(0x0112, 10);
  b.writeUInt16BE(3, 12);
  b.writeUInt32BE(1, 14);
  b.writeUInt16BE(turn, 18);
  return b;
};
const frame = Buffer.from([8, 0x01, 0x00, 0x02, 0x00, 3]);

describe("what a photo says about itself", () => {
  const photo = jpeg(
    [0xe0, Buffer.from("JFIF\0")],
    [0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), exif(6)])],
    [0xfe, Buffer.from("my kitchen")],
    [0xc0, frame],
  );

  it("its size and its turn", () => {
    expect(pictureFacts(photo, "image/jpeg")).toEqual({ w: 512, h: 256, turn: 6, alpha: false });
    expect(exifTurn(exif(3))).toBe(3);
    expect(exifTurn(exif(77))).toBe(1);
    expect(exifTurn(Buffer.from("short"))).toBe(1);
  });

  it("nothing, when it isn't the type it was sent as, or is cut off", () => {
    expect(pictureFacts(photo, "image/png")).toBeNull();
    expect(pictureFacts(Buffer.from("#EXTM3U\nhttp://x"), "image/jpeg")).toBeNull();
    expect(pictureFacts(photo.subarray(0, 12), "image/jpeg")).toBeNull();
  });

  it("loses its notes and keeps its picture", () => {
    const clean = withoutNotes(photo);
    expect(clean.includes("Exif")).toBe(false);
    expect(clean.includes("my kitchen")).toBe(false);
    expect(clean.includes("JFIF")).toBe(true);
    expect(pictureFacts(clean, "image/jpeg")).toMatchObject({ w: 512, h: 256, turn: 1 });
  });

  it("whether a machine made it", () => {
    const mark = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";
    expect(saysMachineMade(jpeg([0xe1, Buffer.from(mark)], [0xc0, frame]))).toBe(true);
    expect(saysMachineMade(photo)).toBe(false);
    // Our own label in a clip ScaleX made or finished; "edited" alone says nothing of who made the clips.
    expect(saysMachineMade(Buffer.from("x AI-generated video. Not real footage. y"))).toBe(true);
    expect(saysMachineMade(Buffer.from("x Edited with AI assistance. y"))).toBe(false);
  });

  it("whether a machine made it, wherever in a large file it says so", async () => {
    const MB = 1024 * 1024;
    const dir = mkdtempSync(path.join(os.tmpdir(), "mark-test-"));
    const file = path.join(dir, "large.mp4");
    const mark = Buffer.from("trainedAlgorithmicMedia");
    try {
      const says = async (at: number | null) => {
        const bytes = Buffer.alloc(13 * MB, 7);
        if (at !== null) mark.copy(bytes, at);
        writeFileSync(file, bytes);
        return fileSaysMachineMade(file);
      };
      expect(await says(null)).toBe(false);
      // At both ends, in the middle, and across the border of two pieces.
      for (const at of [0, 4 * MB - 9, 6 * MB, 8 * MB - 9, 13 * MB - mark.length]) {
        expect(await says(at), String(at)).toBe(true);
      }
      writeFileSync(file, "");
      expect(await fileSaysMachineMade(file)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the editor page's own headers", () => {
  const headersOf = async (source: string) =>
    ((await nextConfig.headers?.()) ?? []).find((r) => r.source === source)?.headers ?? [];
  const value = async (source: string, key: string) =>
    (await headersOf(source)).find((h) => h.key === key)?.value ?? "";

  it("runs no script but ours, and talks to us and the file store alone", async () => {
    const policy = Object.fromEntries(
      (await value("/studio/editor/:id", "Content-Security-Policy")).split("; ").map((d) => {
        const [name, ...rest] = d.split(" ");
        return [name, rest];
      }),
    );
    expect(policy["default-src"]).toEqual(["'none'"]);
    expect(policy["script-src"]).toEqual(["'self'"]);
    expect(policy["style-src"]).toEqual(["'self'"]);
    expect(policy["frame-ancestors"]).toEqual(["'none'"]);
    expect(policy["connect-src"]).toEqual([
      "'self'",
      "data:",
      "blob:",
      "https://*.public.blob.vercel-storage.com",
      "https://vercel.com/api/blob/",
    ]);
  });

  it("may ask for the camera and the screen there, and nowhere else", async () => {
    const here = await value("/studio/editor/:id", "Permissions-Policy");
    expect(here).toContain("camera=(self)");
    expect(here).toContain("display-capture=(self)");
    expect(here).not.toContain("*");
    expect(await value("/(.*)", "Permissions-Policy")).toContain("camera=()");
  });

  it("comes after the rule for every page, so that it wins", async () => {
    const all = ((await nextConfig.headers?.()) ?? []).map((r) => r.source);
    expect(all.indexOf("/studio/editor/:id")).toBeGreaterThan(all.indexOf("/(.*)"));
  });
});
