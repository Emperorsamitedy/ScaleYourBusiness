// P3-18 — the cutting room, against real FFmpeg (the static binary the
// repo depends on). A synthetic clip goes in; what must come out: the
// right frame per platform, the requested cut length, the caption
// burned when a font exists, the disclosure in the container metadata
// with no way to omit it, and a music request refused by name while
// the licensed manifest is empty (the licensing quotes are an owner
// decision still open).

import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { path as ffprobePath } from "ffprobe-static";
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

describe("P3-18 — environment honesty", () => {
  it("states whether ffmpeg is available rather than assuming", () => {
    // The static binary is a dependency; if this fails, `npm install` did
    // not complete — a real finding, not a flake. CI's install falls back
    // to no scripts when the binary's download host is down, and says so.
    expect(available).toBe(process.env.FFMPEG_INSTALL_SKIPPED !== "1");
  });
});
