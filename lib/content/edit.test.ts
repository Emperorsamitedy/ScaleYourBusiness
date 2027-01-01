// P3-18 — the cutting room, against real FFmpeg (the static binary the
// repo depends on). A synthetic clip goes in; what must come out: the
// right frame per platform, the requested cut length, the caption
// burned when a font exists, the disclosure in the container metadata
// with no way to omit it, and a music request refused by name while
// the licensed manifest is empty (the licensing quotes are an owner
// decision still open).

import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import ffmpegPath from "ffmpeg-static";
import { path as ffprobePath } from "ffprobe-static";
import { disclosureLabel } from "./disclosure";
import {
  EditError,
  canDraw,
  editClip,
  ffmpegAvailable,
  makeTestClip,
  musicManifest,
  probe,
} from "./edit";

const run = promisify(execFile);
const TMP = path.join(process.cwd(), ".data", "test-renders");

const available = ffmpegAvailable();

describe.skipIf(!available)("P3-18 — the cutting room", () => {
  it("cuts, crops to vertical, captions, and burns the disclosure into metadata", async () => {
    const input = path.join(TMP, "input.mp4");
    const output = path.join(TMP, "vertical.mp4");
    await makeTestClip(input, 4);

    const result = await editClip({
      input,
      output,
      segments: [
        [0, 1],
        [2, 1],
      ],
      caption: "Real fireplace, not perfume counter",
      aspect: "vertical",
      account_id: "test-account",
    });

    expect(result.bytes).toBeGreaterThan(1000);
    expect(result.duration_ms).toBeGreaterThan(0);
    expect(result.scored).toBe(false);

    const meta = await probe(output);
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1920);
    expect(meta.duration_s).toBeGreaterThan(1.7);
    expect(meta.duration_s).toBeLessThan(2.6);

    // Rule 17: the disclosure is IN the file, not beside it.
    const { stdout } = await run(ffprobePath, [
      "-v",
      "error",
      "-show_entries",
      "format_tags=comment",
      "-print_format",
      "json",
      output,
    ]);
    const tags = JSON.parse(stdout) as { format?: { tags?: { comment?: string } } };
    expect(tags.format?.tags?.comment).toContain("AI-assisted edit of real footage");
    expect(tags.format?.tags?.comment).toContain("No AI-generated imagery");
  }, 120_000);

  /** The first frame of a flat blue clip with this line burned in, at a tenth of its size. */
  async function lined(name: string, caption: string): Promise<Buffer> {
    const input = path.join(TMP, `plain-${name}.mp4`);
    const output = path.join(TMP, `lined-${name}.mp4`);
    await makeTestClip(input, 2, "0x336699");
    await editClip({
      input,
      output,
      segments: [[0, 1]],
      caption,
      aspect: "vertical",
      account_id: "test-account",
    });
    const { path: ffmpeg } = { path: (await import("ffmpeg-static")).default as unknown as string };
    const { stdout } = await run(
      ffmpeg,
      [
        "-v",
        "error",
        "-i",
        output,
        "-frames:v",
        "1",
        "-vf",
        "scale=108:192",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-",
      ],
      { encoding: "buffer", maxBuffer: 1024 * 1024 },
    );
    const frame = stdout as unknown as Buffer;
    expect(frame.length).toBe(108 * 192);
    return frame;
  }
  /** Rows and columns with white letters in them. */
  function letters(frame: Buffer): { rows: number[]; columns: number[] } {
    const at = [...frame].flatMap((v, i) => (v > 190 ? [i] : []));
    const sorted = (of: number[]) => [...new Set(of)].sort((a, b) => a - b);
    return {
      rows: sorted(at.map((i) => Math.floor(i / 108))),
      columns: sorted(at.map((i) => i % 108)),
    };
  }

  it("D110: burns the line into the top third, clear of the platform's buttons", async () => {
    const frame = await lined("en", "Somebody was here before you");
    // The clip is one flat colour, so a row that isn't flat has the line in it.
    const rows = Array.from({ length: 192 }, (_, y) => {
      const row = [...frame.subarray(y * 108, (y + 1) * 108)];
      return Math.max(...row) - Math.min(...row);
    });
    const written = rows.flatMap((spread, y) => (spread > 40 ? [y] : []));
    expect(written.length).toBeGreaterThan(5);
    expect(written[0]!).toBeGreaterThan(192 * 0.08); // below the platform's top bar
    expect(written.at(-1)!).toBeLessThan(192 / 3);
    expect(rows.slice(64).every((spread) => spread < 12)).toBe(true);
  }, 120_000);

  it("D110: keeps eight long Hungarian words in the top third", async () => {
    const frame = await lined(
      "hu",
      "Megint elfelejtettem megkérdezni, melyik kenyérre gondolt tegnap este",
    );
    const { rows } = letters(frame);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.at(-1)!).toBeLessThan(192 / 3);
  }, 120_000);

  it("D110: a Chinese line needs a Chinese font on the server; other languages never do", () => {
    const latin = ["truetype/dejavu/DejaVuSans-Bold.ttf"];
    expect(canDraw("有人比你先来过这里", latin)).toBe(false);
    expect(canDraw("有人比你先来过这里", [])).toBe(false);
    expect(canDraw("有人比你先来过这里", ["opentype/noto/NotoSansCJK-Bold.ttc"])).toBe(true);
    expect(canDraw("有人比你先来过这里", null)).toBe(true);
    expect(canDraw("Valaki járt itt Ön előtt", latin)).toBe(true);
  });

  const zh = "有人比你先来过这里，猜猜是谁？";
  it.skipIf(canDraw(zh))("D110: says so instead of a blank strip where there is none", async () => {
    await expect(lined("no-font", zh)).rejects.toThrow(/Chinese words can't be written/);
  });

  it.skipIf(!canDraw(zh))(
    "D110: breaks a Chinese line instead of cutting its ends off",
    async () => {
      const { rows, columns } = letters(await lined("zh", zh));
      expect(columns.length).toBeGreaterThan(20);
      expect(columns[0]!).toBeGreaterThan(4);
      expect(columns.at(-1)!).toBeLessThan(108 - 5);
      expect(rows.at(-1)!).toBeLessThan(192 / 3);
    },
    120_000,
  );

  it("square crop frames 1080×1080", async () => {
    const input = path.join(TMP, "input2.mp4");
    const output = path.join(TMP, "square.mp4");
    await makeTestClip(input, 2);
    await editClip({
      input,
      output,
      segments: [[0, 1.5]],
      aspect: "square",
      account_id: "test-account",
    });
    const meta = await probe(output);
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1080);
  }, 120_000);

  it("refuses to score with any track not in the licensed manifest — which is empty, on record", async () => {
    expect(await musicManifest()).toEqual([]);
    const input = path.join(TMP, "input3.mp4");
    await makeTestClip(input, 2);
    await expect(
      editClip({
        input,
        output: path.join(TMP, "scored.mp4"),
        segments: [[0, 1]],
        aspect: "wide",
        music_track_id: "warm-open-01",
        account_id: "test-account",
      }),
    ).rejects.toThrow(EditError);
    await expect(
      editClip({
        input,
        output: path.join(TMP, "scored.mp4"),
        segments: [[0, 1]],
        aspect: "wide",
        music_track_id: "warm-open-01",
        account_id: "test-account",
      }),
    ).rejects.toThrow(/no licensed track "warm-open-01" on file/);
  }, 120_000);

  it("refuses an edit with no segments", async () => {
    await expect(
      editClip({
        input: "nowhere.mp4",
        output: path.join(TMP, "none.mp4"),
        segments: [],
        aspect: "wide",
        account_id: "test-account",
      }),
    ).rejects.toThrow(/at least one segment/);
  });
});

/* ── files from outside: what they carry, and what they really are ── */

const ffmpeg = (args: readonly string[]) =>
  run(ffmpegPath as unknown as string, ["-v", "error", "-y", ...args]);

/** What a phone may write into a clip; none of it may be in a finished video. */
const PLACE = "47.4979";
const PRIVATE = [PLACE, "Example Phone 9", "2026-12-24", "Example Owner", "Example kitchen"];

/**
 * Which of the values a text holds. Compared as a list, so a failure names
 * the value and never prints the video's bytes.
 */
const found = (text: string, values: readonly string[] = PRIVATE) =>
  values.filter((value) => text.includes(value));

/** Tags as an Android phone writes them, and as an iPhone does (its own key names). */
const PHONES = {
  android: [
    ["location", `+${PLACE}+019.0402/`],
    ["model", "Example Phone 9"],
    ["date", "2026-12-24"],
    ["artist", "Example Owner"],
  ],
  iphone: [
    ["com.apple.quicktime.location.ISO6709", `+${PLACE}+019.0402+105.000/`],
    ["com.apple.quicktime.model", "Example Phone 9"],
    ["com.apple.quicktime.creationdate", "2026-12-24T11:12:13+0100"],
    ["com.apple.quicktime.author", "Example Owner"],
  ],
} as const;

/** A made clip carrying all of it: tags, a filming time, a clock track and a named chapter. */
async function phoneClip(phone: keyof typeof PHONES): Promise<string> {
  const plain = path.join(TMP, `${phone}-plain.mp4`);
  const chapters = path.join(TMP, `${phone}-chapters.txt`);
  const clip = path.join(TMP, `${phone}.mov`);
  await makeTestClip(plain, 1);
  await fs.writeFile(
    chapters,
    ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=900\ntitle=Example kitchen\n",
  );
  await ffmpeg([
    ...["-i", plain, "-f", "ffmetadata", "-i", chapters],
    ...["-map", "0", "-map_chapters", "1", "-c", "copy"],
    ...PHONES[phone].flatMap(([key, value]) => ["-metadata", `${key}=${value}`]),
    ...["-metadata", "creation_time=2026-12-24T10:11:12Z", "-timecode", "10:11:12:00"],
    ...(phone === "iphone" ? ["-movflags", "use_metadata_tags"] : []),
    clip,
  ]);
  return clip;
}

interface Told {
  format: { tags?: Record<string, string> };
  streams: { codec_type: string; tags?: Record<string, string> }[];
  chapters: unknown[];
}

/** Everything a file says about itself: ffprobe's full answer, and the raw bytes beside it. */
async function told(file: string): Promise<{ text: string; read: Told }> {
  const { stdout } = await run(ffprobePath, [
    ...["-v", "error", "-print_format", "json"],
    ...["-show_format", "-show_streams", "-show_chapters", file],
  ]);
  const bytes = (await fs.readFile(file)).toString("latin1");
  return { text: stdout + bytes, read: JSON.parse(stdout) as Told };
}

describe.skipIf(!available)("Files from outside: nothing private leaves with the video", () => {
  it.each(["android", "iphone"] as const)(
    "%s: no place, device, date, owner or chapter in the cut, only our label",
    async (phone) => {
      const input = await phoneClip(phone);
      // The made clip really carries all of it, or the rest proves nothing.
      const before = await told(input);
      expect(found(before.text)).toEqual(PRIVATE);
      expect(before.read.chapters).toHaveLength(1);
      expect(found(before.text, ["10:11:12:00"])).toEqual(["10:11:12:00"]);

      const output = path.join(TMP, `${phone}-cut.mp4`);
      await editClip({
        input,
        output,
        segments: [[0, 0.5]],
        caption: "Fresh today",
        aspect: "square",
        account_id: "test-account",
      });
      const after = await told(output);
      expect(found(after.text)).toEqual([]);
      expect(found(after.text, ["creation_time", "timecode", "10:11:12"])).toEqual([]);
      expect(after.read.chapters).toEqual([]);
      expect(after.read.streams.map((s) => s.codec_type).sort()).toEqual(["audio", "video"]);
      // Named one by one, so a tag nobody thought of fails here too.
      const { comment, ...container } = after.read.format.tags ?? {};
      expect(comment).toBe(disclosureLabel("video"));
      expect(Object.keys(container).sort()).toEqual([
        "compatible_brands",
        "encoder",
        "major_brand",
        "minor_version",
      ]);
      const ours = ["encoder", "handler_name", "language", "vendor_id"];
      const tags = after.read.streams.flatMap((s) => Object.keys(s.tags ?? {}));
      expect(tags.filter((tag) => !ours.includes(tag))).toEqual([]);
    },
    60_000,
  );

  it("without that rule the same cut carries the place and the chapter out", async () => {
    const input = await phoneClip("android");
    const output = path.join(TMP, "careless.mp4");
    await ffmpeg([
      ...["-i", input, "-filter_complex", "[0:v]trim=duration=0.5[v]", "-map", "[v]"],
      ...["-c:v", "libx264", "-preset", "ultrafast", output],
    ]);
    const { text } = await told(output);
    const carried = [PLACE, "Example kitchen"];
    expect(found(text, carried)).toEqual(carried);
  }, 60_000);

  it("a cut that fails doesn't say the place in its error", async () => {
    const input = await phoneClip("android");
    const output = path.join(TMP, "taken.mp4");
    await fs.mkdir(output, { recursive: true }); // a folder is there, so nothing can be written
    const error = await editClip({
      input,
      output,
      segments: [[0, 0.5]],
      aspect: "square",
      account_id: "test-account",
    }).then(
      () => null,
      (e: unknown) => e as Error & { stderr?: string },
    );
    expect(error).toBeInstanceOf(Error);
    expect(`${error?.message}${error?.stderr}`).not.toContain(PLACE);
  }, 60_000);

  it("a playlist named .mov is never followed, neither when measured nor when cut", async () => {
    await makeTestClip(path.join(TMP, "target.mp4"), 1);
    const list = path.join(TMP, "list.mov");
    const stream = path.join(TMP, "stream.mov");
    await fs.writeFile(list, "ffconcat version 1.0\nfile target.mp4\n");
    await fs.writeFile(
      stream,
      "#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\ntarget.mp4\n#EXT-X-ENDLIST\n",
    );
    // Left to itself, ffprobe opens the other file through it.
    expect((await told(list)).read.streams.length).toBeGreaterThan(0);

    for (const input of [list, stream]) {
      await expect(probe(input)).rejects.toThrow(/Invalid data/);
      await expect(
        editClip({
          input,
          output: path.join(TMP, "followed.mp4"),
          segments: [[0, 0.5]],
          aspect: "square",
          account_id: "test-account",
        }),
      ).rejects.toThrow(/Invalid data/);
    }
    // The file it pointed at is a real video and opens as one.
    expect((await probe(path.join(TMP, "target.mp4"))).width).toBe(640);
  }, 60_000);
});

describe("P3-18 — environment honesty", () => {
  it("states whether ffmpeg is available rather than assuming", () => {
    // The static binary is a dependency; if this fails, `npm install` did
    // not complete — a real finding, not a flake. CI's install falls back
    // to no scripts when the binary's download host is down, and says so.
    expect(available).toBe(process.env.FFMPEG_INSTALL_SKIPPED !== "1");
  });
});
