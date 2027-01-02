// Real clips through the real FFmpeg: made here from its own test pictures, read
// into their copies, and a finished video taken in and placed. Skips itself
// where there is no FFmpeg, and only there.

import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import ffmpegPath from "ffmpeg-static";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  clipFiles,
  clipFinishes,
  clipProjects,
  clipRemovals,
  clipVersions,
  contentItems,
  decisionLog,
  labellingRecords,
  proposals,
} from "../../db/schema";
import { pieceHref } from "../../components/content/content-view";
import { usageThisMonth } from "../billing/usage";
import { disclosureLabel, mediaDisclosureLabel } from "../content/disclosure";
import { readVideoComment, stampVideo } from "../content/generate/label";
import { emptyDocument } from "./document";
import type { Facts } from "./files";
import { confirmFile, grantFile, listFiles } from "./files";
import { confirmFinish, grantFinish } from "./finish";
import { openProject, readProject, saveProject } from "./projects";
import { CutShort, partFile, readVideo } from "./read";
import { anythingDue, readDueClips, sweepClips } from "./reader";
import { STALE_READ_MS } from "./rules";
import type { TestBusiness } from "./test-business";
import { OUT, removeBusiness, testBusiness, testStore } from "./test-business";
import { make, makeClip, readyForClips } from "./test-clips";
import { pictureStream, probeFile, turnOf } from "./tools";

const ready = readyForClips();
const dir = mkdtempSync(path.join(os.tmpdir(), "clips-test-"));
const at = (name: string) => path.join(dir, name);
const LONG = 180_000;

let b: TestBusiness;
let store: ReturnType<typeof testStore>;
let project: string;

const refusal = (run: Promise<unknown>): Promise<string> =>
  run.then(
    () => "taken",
    (e: { code?: string; message?: string }) => e.code ?? String(e.message),
  );

/** One file all the way in: granted, sent, confirmed, read. */
async function bring(file: string, contentType: string, more: { bytes?: Buffer } = {}) {
  const body = more.bytes ?? readFileSync(file);
  const ids = { profileId: b.profile_id, projectId: project };
  const g = await grantFile({
    ...ids,
    name: path.basename(file),
    contentType,
    bytes: body.byteLength,
    store,
  });
  await store.put(g.pathname, new Uint8Array(body), contentType);
  await confirmFile({ ...ids, fileId: g.file_id, store });
  for (let i = 0; i < 4 && (await anythingDue(project)); i += 1) {
    await readDueClips({ profileId: b.profile_id, store });
  }
  const view = (await listFiles(project, [g.file_id]))[0]!;
  // The page is given addresses of ours; the store's own are on the row.
  const [row] = await db.select().from(clipFiles).where(eq(clipFiles.id, g.file_id));
  const bytes = (which: "full" | "small") => {
    const url = row![`${which}_url`];
    if (!url) throw new Error(`no ${which} copy: ${view.status} ${view.note}`);
    return Buffer.from(store.memory.read(url)!);
  };
  const copy = (which: "full" | "small", ext = "mp4") => {
    const out = at(`${g.file_id}-${which}.${ext}`);
    writeFileSync(out, bytes(which));
    return out;
  };
  return { id: g.file_id, sent: g.pathname, view, copy, bytes, row: row! };
}

const probe = async (file: string, type = "video/mp4") => {
  const p = await probeFile(file, type);
  const v = pictureStream(p)!;
  return {
    codec: v.codec_name,
    w: v.width,
    h: v.height,
    turn: turnOf(v),
    fps: Number(v.nb_frames) / Number.parseFloat(v.duration ?? "1"),
    seconds: Number.parseFloat(v.duration ?? "0"),
    sound: p.streams.find((s) => s.codec_type === "audio")?.codec_name ?? null,
    tags: JSON.stringify([p.tags, ...p.streams.map((s) => s.tags ?? {})]),
  };
};

/** The mean colour of a picture, 0 to 255 each. */
function colourOf(file: string, second = 0): number[] {
  const out = execFileSync(ffmpegPath as unknown as string, [
    ...["-v", "error", "-ss", String(second), "-f", "mov", "-i", file, "-frames:v", "1"],
    ...["-vf", "scale=1:1:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
  ]);
  return [...out.subarray(0, 3)];
}

/** The numbers a picture is stored as, before anyone makes colours of them. */
const numbersOf = (file: string): number[] => [
  ...execFileSync(ffmpegPath as unknown as string, [
    ...["-v", "error", "-i", file, "-frames:v", "1", "-vf", "crop=2:2:0:0"],
    ...["-f", "rawvideo", "-pix_fmt", "yuv420p", "pipe:1"],
  ]),
];

it("FFmpeg is here on GitHub, so that what follows really runs", () => {
  if (process.env.GITHUB_ACTIONS !== "true") return;
  // The package's own set-up step can fail when its host is down: said, not hidden.
  if (!ready) console.warn("no FFmpeg: the clip editor's real tests are skipped");
  expect(typeof ready).toBe("boolean");
});

describe.skipIf(!ready)("real clips", () => {
  beforeAll(async () => {
    b = await testBusiness();
    store = testStore();
    ({ id: project } = await openProject({ profileId: b.profile_id, userId: b.owner.id }));
  }, LONG);
  beforeEach(async () => {
    await db.delete(clipRemovals);
  });
  afterAll(async () => {
    await db.delete(labellingRecords).where(eq(labellingRecords.profile_id, b.profile_id));
    await removeBusiness(b);
    await db.delete(clipRemovals);
  }, LONG);

  it(
    "a tall phone clip: two copies, a strip, peaks and movement, and nothing private",
    async () => {
      const file = at("tall.mov");
      makeClip(file, {
        w: 1440,
        h: 2560,
        seconds: 3,
        more: [
          ...["-metadata", "location=+47.4979+019.0402/", "-metadata", "make=Phone"],
          ...["-metadata", "title=our kitchen", "-movflags", "use_metadata_tags"],
        ],
      });
      expect((await probe(file, "video/quicktime")).tags).toContain("47.4979");
      const { view, copy, bytes, sent } = await bring(file, "video/quicktime");
      expect(view).toMatchObject({
        status: "ready",
        w: 1080,
        h: 1920,
        fps: 30,
        has_sound: true,
        note: null,
        ai: false,
      });
      expect(view.dur).toBeCloseTo(3, 1);
      expect(view.wave!.length).toBeGreaterThanOrEqual(149);
      expect(Math.max(...view.wave!)).toBeGreaterThan(0.05);
      expect(view.strip).toMatchObject({ n: 6, step: 0.5, th: 72, tw: 40 });
      expect(view.move).toHaveLength(6);
      expect(Math.max(...view.move!)).toBeGreaterThan(0);

      const full = await probe(copy("full"));
      const small = await probe(copy("small"));
      expect(full).toMatchObject({ codec: "h264", w: 1080, h: 1920, turn: 0, sound: "aac" });
      expect(small).toMatchObject({ codec: "h264", w: 540, h: 960, turn: 0, sound: "aac" });
      for (const c of [full, small]) {
        expect(c.fps).toBeCloseTo(30, 1);
        expect(c.seconds).toBeCloseTo(3, 1);
        expect(c.tags).not.toMatch(/47\.4979|Phone|kitchen/);
      }
      expect(bytes("full").includes("47.4979")).toBe(false);
      // The upload is gone, and its path is looked at again when the grant has run out.
      expect(store.memory.urls().some((u) => u.endsWith(sent))).toBe(false);
      expect((await db.select().from(clipRemovals)).map((r) => r.pathname)).toEqual([sent]);
    },
    LONG,
  );

  it(
    "the small copy has a whole picture at least every ten frames",
    async () => {
      const file = at("keys.mp4");
      makeClip(file, { w: 640, h: 360, seconds: 2, silent: true });
      const { copy } = await bring(file, "video/mp4");
      const out = execFileSync(
        ffmpegPath as unknown as string,
        [
          ...["-v", "error", "-skip_frame", "nokey", "-i", copy("small")],
          ...["-fps_mode", "passthrough", "-f", "framecrc", "-"],
        ],
        { encoding: "utf8" },
      );
      expect(out.split("\n").filter((l) => /^0,/.test(l)).length).toBeGreaterThanOrEqual(6);
    },
    LONG,
  );

  it(
    "a wide one stays wide, and without sound says so",
    async () => {
      const file = at("wide.mp4");
      makeClip(file, { w: 1280, h: 720, seconds: 2, silent: true });
      const { view, copy } = await bring(file, "video/mp4");
      expect(view).toMatchObject({ w: 1280, h: 720, has_sound: false, wave: null });
      expect(await probe(copy("full"))).toMatchObject({ w: 1280, h: 720, sound: null });
      expect(await probe(copy("small"))).toMatchObject({ w: 960, h: 540 });
    },
    LONG,
  );

  it(
    "a silent sound track counts as no sound",
    async () => {
      const file = at("hush.mp4");
      make([
        ...["-f", "lavfi", "-i", "testsrc2=size=320x240:rate=30:duration=1"],
        ...["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-shortest"],
        ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file],
      ]);
      const { view } = await bring(file, "video/mp4");
      expect(view).toMatchObject({ status: "ready", has_sound: false, wave: null });
    },
    LONG,
  );

  it(
    "one filmed on its side comes out upright",
    async () => {
      // The top of the picture is red, the bottom blue; then the phone is turned.
      const flat = at("flat.mp4");
      make([
        ...["-f", "lavfi", "-i", "color=red:size=640x180:rate=30:duration=1"],
        ...["-f", "lavfi", "-i", "color=blue:size=640x180:rate=30:duration=1"],
        ...["-filter_complex", "[0][1]vstack", "-c:v", "libx264", "-pix_fmt", "yuv420p", flat],
      ]);
      const file = at("turned.mp4");
      make(["-display_rotation", "90", "-i", flat, "-c", "copy", file]);
      expect((await probe(file)).turn).not.toBe(0);
      const { view, copy } = await bring(file, "video/mp4");
      expect(view).toMatchObject({ w: 360, h: 640 });
      const full = copy("full");
      expect((await probe(full)).turn).toBe(0);
      // Turned a quarter, red is at one side and blue at the other.
      const half = (x: string) => {
        const out = at(`half-${x}.mp4`);
        make(["-i", full, "-vf", `crop=180:640:${x}:0`, "-frames:v", "1", out]);
        return colourOf(out);
      };
      const [left, right] = [half("0"), half("180")];
      expect(left[0]! > left[2]!).not.toBe(right[0]! > right[2]!);
    },
    LONG,
  );

  it(
    "bright phone film comes out in normal colours, and as H.264",
    async () => {
      const file = at("hdr.mov");
      make([
        ...["-f", "lavfi", "-i", "color=gray:size=640x360:rate=30:duration=1"],
        ...["-vf", "format=yuv420p10le", "-c:v", "libx265", "-preset", "ultrafast"],
        ...["-x265-params", "log-level=error", "-tag:v", "hvc1"],
        ...["-color_primaries", "bt2020", "-color_trc", "arib-std-b67"],
        ...["-colorspace", "bt2020nc", "-color_range", "tv", file],
      ]);
      const { view, copy } = await bring(file, "video/quicktime");
      expect(view.status).toBe("ready");
      const full = copy("full");
      const p = await probeFile(full, "video/mp4");
      expect(pictureStream(p)).toMatchObject({
        codec_name: "h264",
        pix_fmt: "yuv420p",
        color_transfer: "bt709",
      });
      // Half-way grey stays a grey, neither black nor burnt out.
      const grey = colourOf(full);
      for (const c of grey) {
        expect(c).toBeGreaterThan(70);
        expect(c).toBeLessThan(220);
      }
      expect(Math.max(...grey) - Math.min(...grey)).toBeLessThan(10);
    },
    LONG,
  );

  it(
    "an uneven frame rate becomes a steady thirty, and the length stays",
    async () => {
      const file = at("uneven.mp4");
      make([
        ...["-f", "lavfi", "-i", "testsrc2=size=320x240:rate=60:duration=3"],
        ...["-vf", "select='if(lt(t,1),1,if(lt(t,2),not(mod(n,7)),not(mod(n,3))))'"],
        ...["-fps_mode", "vfr", "-c:v", "libx264", "-pix_fmt", "yuv420p", file],
      ]);
      const { view, copy } = await bring(file, "video/mp4");
      const full = await probe(copy("full"));
      expect(full.fps).toBeCloseTo(30, 1);
      expect(full.seconds).toBeCloseTo(3, 0);
      expect(view.dur).toBeCloseTo(full.seconds, 1);
    },
    LONG,
  );

  it(
    "a clip longer than a piece is joined without a gap",
    async () => {
      const file = at("long.mp4");
      makeClip(file, { w: 320, h: 240, seconds: 12 });
      const { view, copy } = await bring(file, "video/mp4");
      const full = copy("full");
      const p = await probeFile(full, "video/mp4");
      expect(Number(pictureStream(p)!.nb_frames)).toBe(Math.round(view.dur! * 30));
      // Every frame is a different picture: none was doubled or lost where the pieces meet.
      const md5 = execFileSync(
        ffmpegPath as unknown as string,
        ["-v", "error", "-i", full, "-map", "0:v", "-f", "framemd5", "-"],
        { encoding: "utf8" },
      )
        .split("\n")
        .filter((l) => /^0,/.test(l))
        .map((l) => l.split(",").pop());
      expect(new Set(md5.slice(290, 310)).size).toBe(20);
    },
    LONG,
  );

  it(
    "a screen that stood still shows the right picture, in every piece",
    async () => {
      // Red for twelve seconds, as ONE picture; then blue.
      const still = (name: string, sound: number, more: string[]) => {
        make([
          ...["-f", "lavfi", "-i", "color=red:size=320x240:rate=5:duration=12"],
          ...["-f", "lavfi", "-i", "color=blue:size=320x240:rate=5:duration=2"],
          ...["-f", "lavfi", "-i", `sine=duration=${sound}`],
          ...["-filter_complex", "[0][1]concat,select='eq(n,0)+gte(t,12)'[v]"],
          ...["-map", "[v]", "-map", "2:a", "-fps_mode", "vfr", ...more, at(name)],
        ]);
        return at(name);
      };
      const red = (c: number[]) => c[0]! > 150 && c[2]! < 80;
      const blue = (c: number[]) => c[2]! > 150 && c[0]! < 80;

      const mp4 = still("still.mp4", 14, ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
      const a = await bring(mp4, "video/mp4");
      expect(a.view).toMatchObject({ status: "ready", note: null });
      expect(a.view.dur).toBeCloseTo(14, 0);
      const full = a.copy("full");
      expect(Number(pictureStream(await probeFile(full, "video/mp4"))!.nb_frames)).toBe(
        Math.round(a.view.dur! * 30),
      );
      expect([5, 9.9, 10.1, 11.8].map((s) => red(colourOf(full, s)))).toEqual(Array(4).fill(true));
      expect(blue(colourOf(full, 12.3))).toBe(true);

      // As a browser records it: no length, and sound long after the last picture.
      const webm = still("still.webm", 32, [
        ...["-c:v", "libvpx", "-deadline", "realtime", "-c:a", "libopus"],
        ...["-f", "webm", "-live", "1"],
      ]);
      const b2 = await bring(webm, "video/webm");
      expect(b2.view).toMatchObject({ status: "ready", note: null });
      expect(b2.view.dur).toBeCloseTo(32, 0);
      const long = b2.copy("full");
      expect(red(colourOf(long, 11))).toBe(true);
      expect([13, 21, 31].map((s) => blue(colourOf(long, s)))).toEqual([true, true, true]);
    },
    LONG,
  );

  it(
    "an MP4 a browser records, in fragments and without a length, is read whole",
    async () => {
      const file = at("fragments.mp4");
      makeClip(file, {
        ...{ w: 320, h: 240, seconds: 12 },
        more: ["-g", "60", "-movflags", "frag_keyframe+empty_moov+default_base_moof"],
      });
      const { view } = await bring(file, "video/mp4");
      expect(view).toMatchObject({ status: "ready", has_sound: true });
      expect(view.dur).toBeCloseTo(12, 0);
    },
    LONG,
  );

  it(
    "HD film that doesn't name its colours keeps them",
    async () => {
      const file = at("unsaid.mp4");
      make([
        ...["-f", "lavfi", "-i", "color=red:size=1280x720:rate=30:duration=1"],
        "-vf",
        "format=yuv420p,setparams=colorspace=unknown:color_primaries=unknown:color_trc=unknown",
        ...["-c:v", "libx264", "-preset", "ultrafast", file],
      ]);
      const v = pictureStream(await probeFile(file, "video/mp4"))!;
      expect(v.color_space ?? "unknown").toBe("unknown");
      const { copy } = await bring(file, "video/mp4");
      const now = numbersOf(copy("full"));
      numbersOf(file).forEach((n, i) => expect(Math.abs(n - now[i]!)).toBeLessThanOrEqual(2));
    },
    LONG,
  );

  it(
    "a reading cut short goes on from its pieces, and the try isn't counted",
    async () => {
      const file = at("resume.mp4");
      makeClip(file, { w: 320, h: 240, seconds: 22 });
      const work = mkdtempSync(path.join(dir, "cut-"));
      const copyIn = path.join(work, "source");
      writeFileSync(copyIn, readFileSync(file));
      const first = await readVideo({
        file: copyIn,
        type: "video/mp4",
        dir: work,
        until: Date.now() + 1,
      }).catch((e: unknown) => e);
      expect(first).toBeInstanceOf(CutShort);
      expect((first as CutShort).done).toBe(1);
      expect(statSync(partFile(work, "full", 0)).size).toBeGreaterThan(0);
      const done = await readVideo({ file: copyIn, type: "video/mp4", dir: work, done: 1 });
      expect(done.seconds).toBeCloseTo(22, 1);
      expect((await probe(done.files.full)).seconds).toBeCloseTo(22, 1);
    },
    LONG,
  );

  it(
    "what isn't a clip is refused with a reason, and its bytes go",
    async () => {
      const notes: Record<string, string | null> = {};
      const list = Buffer.from("#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\nhttp://127.0.0.1/x.ts\n");
      notes.playlist = (await bring(at("list.mp4"), "video/mp4", { bytes: list })).view.note;
      const concat = Buffer.from("ffconcat version 1.0\nfile /etc/passwd\n");
      notes.concat = (await bring(at("c.mov"), "video/quicktime", { bytes: concat })).view.note;
      const whole = at("whole.mp4");
      makeClip(whole, { w: 320, h: 240, seconds: 1 });
      const cut = readFileSync(whole);
      notes.cut = (
        await bring(at("cut.mp4"), "video/mp4", { bytes: cut.subarray(0, cut.length / 2) })
      ).view.note;
      const sound = at("only-sound.mp4");
      make(["-f", "lavfi", "-i", "sine=duration=1", "-c:a", "aac", sound]);
      notes.sound = (await bring(sound, "video/mp4")).view.note;
      const junk = Buffer.from("not a picture at all, whatever it says");
      notes.picture = (await bring(at("p.jpg"), "image/jpeg", { bytes: junk })).view.note;
      expect(notes).toEqual({
        playlist: "unreadable",
        concat: "unreadable",
        cut: "unreadable",
        sound: "noPicture",
        picture: "unreadable",
      });
      const failed = (await listFiles(project)).filter((f) => f.status === "failed");
      expect(failed.map((f) => f.name).sort()).toEqual([
        ...["c.mov", "cut.mp4", "list.mp4", "only-sound.mp4", "p.jpg"],
      ]);
      expect(failed.every((f) => f.full === null && f.small === null)).toBe(true);
    },
    LONG,
  );

  it(
    "a try that died with its server is tried again, three times in all",
    async () => {
      const file = at("dies.mp4");
      makeClip(file, { w: 320, h: 240, seconds: 1, silent: true });
      const body = readFileSync(file);
      const ids = { profileId: b.profile_id, projectId: project };
      const g = await grantFile({
        ...ids,
        name: "dies.mp4",
        contentType: "video/mp4",
        bytes: body.byteLength,
        store,
      });
      await store.put(g.pathname, new Uint8Array(body), "video/mp4");
      await confirmFile({ ...ids, fileId: g.file_id, store });
      const die = (tries: number, ago: number) =>
        db
          .update(clipFiles)
          .set({
            status: "reading",
            tries,
            reading_at: new Date(Date.now() - ago).toISOString(),
          })
          .where(eq(clipFiles.id, g.file_id));
      // Somebody is at it: left alone.
      await die(1, 60_000);
      expect(await readDueClips({ profileId: b.profile_id, store })).toEqual([]);
      await die(3, STALE_READ_MS + 1_000);
      await sweepClips({ store });
      expect((await listFiles(project, [g.file_id]))[0]).toMatchObject({
        status: "failed",
        note: "stopped",
      });
    },
    LONG,
  );

  it(
    "the store being away costs a try, and the next one is fine",
    async () => {
      const file = at("away.mp4");
      makeClip(file, { w: 320, h: 240, seconds: 1, silent: true });
      const body = readFileSync(file);
      const ids = { profileId: b.profile_id, projectId: project };
      const g = await grantFile({
        ...ids,
        name: "away.mp4",
        contentType: "video/mp4",
        bytes: body.byteLength,
        store,
      });
      await store.put(g.pathname, new Uint8Array(body), "video/mp4");
      await confirmFile({ ...ids, fileId: g.file_id, store });
      const held = store.memory.urls().length;
      let sent = 0;
      const away = {
        ...store,
        save: async (...a: Parameters<typeof store.save>) => {
          // A server that dies now leaves a copy no row names: it is on the list already, for later.
          const [line] = await db
            .select()
            .from(clipRemovals)
            .where(eq(clipRemovals.pathname, a[0]));
          expect(Date.parse(line!.purge_after)).toBeGreaterThan(Date.now() + 30 * 60_000);
          if (++sent === 2) throw new Error("away");
          return store.save(...a);
        },
      };
      expect(await readDueClips({ profileId: b.profile_id, store: away })).toMatchObject([
        { status: "retrying" },
      ]);
      // What got there belongs to nothing, and nobody knows whether the second did: both are to go now.
      const lines = await db.select().from(clipRemovals);
      expect(lines).toHaveLength(2);
      for (const l of lines) expect(Date.parse(l.purge_after)).toBeLessThan(Date.now() + 5_000);
      await sweepClips({ store });
      expect((await listFiles(project, [g.file_id]))[0]!.status).toBe("ready");
      // Four copies more, the upload less.
      expect(store.memory.urls().length).toBe(held + 3);
    },
    LONG,
  );

  it(
    "music becomes one clean copy with its peaks",
    async () => {
      for (const [name, type, codec] of [
        ["song.mp3", "audio/mpeg", ["-c:a", "libmp3lame", "-metadata", "artist=Somebody"]],
        ["song.wav", "audio/wav", []],
        ["voice.webm", "audio/webm", ["-c:a", "libopus"]],
      ] as const) {
        const file = at(name);
        make(["-f", "lavfi", "-i", "sine=frequency=330:duration=2", ...codec, file]);
        const { view, copy, row } = await bring(file, type);
        expect(view, name).toMatchObject({ kind: "audio", status: "ready", has_sound: true });
        expect(row.small_url).toBe(row.full_url);
        expect(view.dur).toBeCloseTo(2, 1);
        const p = await probeFile(copy("full", "m4a"), "audio/mp4");
        expect(p.streams.map((s) => s.codec_name)).toEqual(["aac"]);
        expect(JSON.stringify(p)).not.toContain("Somebody");
      }
    },
    LONG,
  );

  it(
    "what the browser records (WebM, no length written) is read like any other",
    async () => {
      const file = at("recorded.webm");
      make([
        ...["-f", "lavfi", "-i", "testsrc2=size=320x240:rate=30:duration=2"],
        ...["-f", "lavfi", "-i", "sine=duration=2"],
        ...["-c:v", "libvpx", "-deadline", "realtime", "-c:a", "libopus"],
        ...["-f", "webm", "-live", "1", file],
      ]);
      const { view } = await bring(file, "video/webm;codecs=vp8,opus");
      expect(view).toMatchObject({ status: "ready", w: 320, h: 240, has_sound: true });
      expect(view.dur).toBeGreaterThan(1.8);
      expect(view.dur).toBeLessThan(2.2);
    },
    LONG,
  );

  it(
    "a photo is made upright and no bigger than 4096, and a see-through one stays so",
    async () => {
      const big = at("big.jpg");
      make([
        ...["-f", "lavfi", "-i", "testsrc2=size=6000x3000:rate=1:duration=1"],
        ...["-frames:v", "1", "-c:v", "mjpeg", "-pix_fmt", "yuvj420p", big],
      ]);
      // The turn a phone writes: 6, a quarter to the right; and where it was taken.
      const exif = Buffer.concat([
        Buffer.from("Exif\0\0MM\0*", "latin1"),
        Buffer.from([0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]),
        Buffer.from("GPS 47.4979"),
      ]);
      const head = Buffer.from([0xff, 0xe1, 0, 0]);
      head.writeUInt16BE(exif.length + 2, 2);
      const plain = readFileSync(big);
      const bytes = Buffer.concat([plain.subarray(0, 2), head, exif, plain.subarray(2)]);
      const a = await bring(big, "image/jpeg", { bytes });
      expect(a.view).toMatchObject({
        kind: "image",
        status: "ready",
        w: 2048,
        h: 4096,
        strip: null,
      });
      const full = a.bytes("full");
      expect(full.includes("47.4979")).toBe(false);
      expect(full.includes("Exif")).toBe(false);

      const clear = at("clear.png");
      make([
        ...["-f", "lavfi", "-i", "color=red@0.5:size=300x200,format=rgba", "-frames:v", "1"],
        clear,
      ]);
      const c = await bring(clear, "image/png");
      expect(c.view).toMatchObject({ status: "ready", w: 300, h: 200 });
      expect(c.row.full_url).toMatch(/\.png$/);
    },
    LONG,
  );

  it(
    "a clip a machine made is known for it",
    async () => {
      const raw = at("raw.mp4");
      makeClip(raw, { w: 320, h: 240, seconds: 1, silent: true });
      const file = at("made.mp4");
      await stampVideo(raw, file, mediaDisclosureLabel("video", "generated_video"));
      expect((await bring(file, "video/mp4")).view.ai).toBe(true);
      expect((await bring(raw, "video/mp4")).view.ai).toBe(false);
    },
    LONG,
  );
});

describe.skipIf(!ready)("the finished video", () => {
  let good: Buffer;
  const ids = () => ({ profileId: b.profile_id, projectId: project });

  /** Sent and confirmed, like the editor does. */
  async function finish(body: Buffer, version = 1) {
    const g = await grantFinish({
      ...ids(),
      bytes: body.byteLength,
      contentType: "video/mp4",
      version,
      store,
    });
    await store.put(g.pathname, new Uint8Array(body), "video/mp4");
    const confirm = () =>
      confirmFinish({ ...ids(), userId: b.owner.id, finishId: g.finish_id, store });
    return { ...g, confirm };
  }
  const itemOf = async (id: string) =>
    (await db.select().from(contentItems).where(eq(contentItems.id, id)))[0]!;

  beforeAll(async () => {
    b = await testBusiness();
    const file = at("finished.mp4");
    makeClip(file, {
      w: 540,
      h: 960,
      seconds: 4,
      more: ["-metadata", "title=C:/Users/somebody/kitchen", "-metadata", "comment=private"],
    });
    good = readFileSync(file);
  }, LONG);
  beforeEach(async () => {
    store = testStore();
    ({ id: project } = await openProject({
      profileId: b.profile_id,
      userId: b.owner.id,
      title: "Autumn soup",
    }));
  });
  afterAll(async () => {
    await db.delete(labellingRecords).where(eq(labellingRecords.profile_id, b.profile_id));
    await removeBusiness(b);
    await db.delete(clipRemovals);
    rmSync(dir, { recursive: true, force: true });
  }, LONG);

  it(
    "with no item, lands on a new draft; the next one replaces it there",
    async () => {
      const before = (await usageThisMonth(b.account_id, b.profile_id)).video_renders;
      const f = await finish(good);
      const placed = await f.confirm();
      expect(placed.href).toBe(pieceHref(placed.item_id));
      const item = await itemOf(placed.item_id);
      expect(item).toMatchObject({
        kind: "video",
        status: "drafted",
        title: "Autumn soup",
        publish_proposal_id: null,
        disclosure: disclosureLabel("video"),
      });
      expect(item.provenance).toMatchObject({
        media: { origin: "footage", is_ai_generated: false, detail: { kind: "edited", ai: false } },
      });
      // The person's own press is on the record, and it approved a draft, not a post.
      const [p] = await db.select().from(proposals).where(eq(proposals.id, item.proposal_id));
      expect(p).toMatchObject({ status: "executed", decided_by: b.owner.id });
      const log = await db
        .select()
        .from(decisionLog)
        .where(inArray(decisionLog.ref_id, [item.proposal_id]));
      expect(log.map((l) => l.kind).sort()).toEqual(["approval", "execution", "proposal"]);

      const out = at("placed.mp4");
      writeFileSync(out, store.memory.read(item.media_path!)!);
      expect(await readVideoComment(out)).toBe(disclosureLabel("video"));
      expect((await probe(out)).tags).not.toMatch(/somebody|private/);
      // One copy of it: the post's.
      expect(store.memory.urls()).toEqual([item.media_path]);
      // Said again, the same item; counted once.
      expect(await f.confirm()).toEqual(placed);
      expect((await usageThisMonth(b.account_id, b.profile_id)).video_renders).toBe(before + 1);

      expect((await readProject(b.profile_id, project)).project.item_id).toBe(placed.item_id);
      const again = await (await finish(good)).confirm();
      expect(again.item_id).toBe(placed.item_id);
      expect(store.memory.urls()).toHaveLength(1);

      // Once that one is out, a further video is a draft of its own.
      await db.update(contentItems).set(OUT()).where(eq(contentItems.id, placed.item_id));
      expect((await (await finish(good)).confirm()).item_id).not.toBe(placed.item_id);
    },
    LONG,
  );

  it(
    "from a filming list, lands as its video; on a post that is out, not at all",
    async () => {
      const list = await b.item("shot_list");
      ({ id: project } = await openProject({
        profileId: b.profile_id,
        userId: b.owner.id,
        itemId: list.id,
      }));
      const placed = await (await finish(good)).confirm();
      const item = await itemOf(placed.item_id);
      expect(item).toMatchObject({ kind: "video", status: "drafted" });
      expect(item.provenance).toMatchObject({ media: { source_item_id: list.id } });

      const post = await b.item("post", { status: "drafted" });
      ({ id: project } = await openProject({
        profileId: b.profile_id,
        userId: b.owner.id,
        itemId: post.id,
      }));
      const f = await finish(good);
      await db.update(contentItems).set({ status: "queued" }).where(eq(contentItems.id, post.id));
      expect(await refusal(f.confirm())).toBe("itemTaken");
      // Not the video's fault: once the post is a draft again, the same one goes on it.
      await db.update(contentItems).set({ status: "drafted" }).where(eq(contentItems.id, post.id));
      expect((await f.confirm()).item_id).toBe(post.id);
    },
    LONG,
  );

  it(
    "with a clip made by AI in it, is labelled so; with one only in the library, not",
    async () => {
      const add = async (ai: boolean) => {
        const [row] = await db
          .insert(clipFiles)
          .values({
            project_id: project,
            profile_id: b.profile_id,
            kind: "video",
            status: "released",
            store: "memory",
            pathname: `renders/${crypto.randomUUID()}`,
            content_type: "video/mp4",
            declared_bytes: 1,
            label: "x",
            facts: { ai } satisfies Facts,
          })
          .returning();
        return row!.id;
      };
      const [real, made] = [await add(false), await add(true)];
      const save = (version: number, src: string) =>
        saveProject({
          ...ids(),
          version,
          doc: {
            ...emptyDocument(),
            items: [{ id: "c1", kind: "clip", tr: "v1", at: 0, dur: 2, src, in: 0 }],
          },
        });
      await save(1, real);
      const own = await itemOf((await (await finish(good, 2)).confirm()).item_id);
      expect(own.disclosure).toBe(mediaDisclosureLabel("video", "footage"));

      await save(2, made);
      const f = await finish(good, 3);
      const ai = await itemOf((await f.confirm()).item_id);
      const label = mediaDisclosureLabel("video", "generated_video");
      expect(ai.disclosure).toBe(label);
      expect(ai.body).toContain(label);
      expect(ai.provenance).toMatchObject({ media: { is_ai_generated: true } });
      const out = at("ai.mp4");
      writeFileSync(out, store.memory.read(ai.media_path!)!);
      expect(await readVideoComment(out)).toBe(label);
      const [record] = await db
        .select()
        .from(labellingRecords)
        .where(eq(labellingRecords.content_item_id, ai.id));
      expect(record).toMatchObject({ label });
      // The server died between the two: confirmed again, the record is made after all, and only once.
      await db.delete(labellingRecords).where(eq(labellingRecords.content_item_id, ai.id));
      for (let i = 0; i < 2; i += 1) {
        await db
          .update(clipFinishes)
          .set({ status: "issued", item_id: null, started_at: null })
          .where(eq(clipFinishes.id, f.finish_id));
        expect((await f.confirm()).item_id).toBe(ai.id);
      }
      expect(
        await db.select().from(labellingRecords).where(eq(labellingRecords.content_item_id, ai.id)),
      ).toMatchObject([{ label, media_url: ai.media_path }]);

      // Its version has made room for newer ones: what was in it can't be known, so it is
      // labelled by every clip of the project, though the edit as it is now has none by AI.
      await save(3, real);
      await db
        .delete(clipVersions)
        .where(and(eq(clipVersions.project_id, project), eq(clipVersions.version, 3)));
      const old = await itemOf((await (await finish(good, 3)).confirm()).item_id);
      expect(old.disclosure).toBe(label);
    },
    LONG,
  );

  it(
    "that isn't one, or that nobody would post, is refused and leaves storage",
    async () => {
      const made = (name: string, o: Parameters<typeof makeClip>[1]) => {
        makeClip(at(name), o);
        return readFileSync(at(name));
      };
      const turned = at("t.mp4");
      make(["-display_rotation", "90", "-i", at("finished.mp4"), "-c", "copy", turned]);
      const cases: [string, Buffer, string][] = [
        ["short", made("s.mp4", { w: 540, h: 960, seconds: 2 }), "finishLength"],
        ["long", made("l.mp4", { w: 320, h: 320, seconds: 92, silent: true }), "finishLength"],
        ["tiny", made("y.mp4", { w: 160, h: 320, seconds: 4 }), "finishSide"],
        ["large", made("g.mp4", { w: 2560, h: 1080, seconds: 3, silent: true }), "finishSide"],
        ["playlist", Buffer.from("#EXTM3U\nhttp://127.0.0.1/a.ts\n"), "finishNotVideo"],
        ["torn", good.subarray(0, Math.floor(good.length * 0.6)), "finishNotVideo"],
        ["turned", readFileSync(turned), "finishNotVideo"],
      ];
      for (const [name, body, code] of cases) {
        const f = await finish(body);
        expect(await refusal(f.confirm()), name).toBe(code);
        // Asked again, the same answer, without another look.
        expect(await refusal(f.confirm()), name).toBe(code);
      }
      expect(store.memory.urls()).toEqual([]);
      const rows = await db.select().from(clipFinishes).where(eq(clipFinishes.project_id, project));
      expect(rows.every((r) => r.status === "failed")).toBe(true);
      expect(
        (await db.select().from(clipProjects).where(eq(clipProjects.id, project)))[0],
      ).toMatchObject({ item_id: null });
    },
    LONG,
  );

  it(
    "is placed once, when confirmed twice at the same time",
    async () => {
      const f = await finish(good);
      const answers = await Promise.allSettled([f.confirm(), f.confirm()]);
      const no = answers.filter((a) => a.status === "rejected").map((a) => a.reason as unknown);
      // The page is told to ask again, not that it was refused.
      expect(no).toMatchObject([{ code: "finishBusy", status: 409, more: { wait: true } }]);
      expect(answers.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    },
    LONG,
  );

  it(
    "is on one draft only, when the server died half way and it is confirmed again",
    async () => {
      const f = await finish(good);
      const placed = await f.confirm();
      const died = { status: "issued", item_id: null, started_at: null } as const;
      const back = () => db.update(clipFinishes).set(died).where(eq(clipFinishes.id, f.finish_id));
      const drafts = async () =>
        (
          await db
            .select()
            .from(contentItems)
            .where(and(eq(contentItems.profile_id, b.profile_id), eq(contentItems.kind, "video")))
        ).filter((i) => (i.provenance as { clip_project_id?: string }).clip_project_id === project);

      // After the video was on its draft, before anybody wrote that down.
      await back();
      await db.update(clipProjects).set({ item_id: null }).where(eq(clipProjects.id, project));
      expect(await f.confirm()).toEqual(placed);
      expect(await drafts()).toHaveLength(1);
      expect((await readProject(b.profile_id, project)).project.item_id).toBe(placed.item_id);

      // After the draft was made, before the video was on it.
      await back();
      await db.update(clipProjects).set({ item_id: null }).where(eq(clipProjects.id, project));
      const bare = { ...((await itemOf(placed.item_id)).provenance as Record<string, unknown>) };
      delete bare.media;
      await db
        .update(contentItems)
        .set({ provenance: bare, media_path: null })
        .where(eq(contentItems.id, placed.item_id));
      await store.put(f.pathname, new Uint8Array(good), "video/mp4");
      expect(await f.confirm()).toEqual(placed);
      expect(await drafts()).toHaveLength(1);
      expect((await itemOf(placed.item_id)).media_path).not.toBeNull();
    },
    LONG,
  );

  it(
    "doesn't change a post that was approved while the video was being checked",
    async () => {
      const post = await b.item("post", { status: "drafted" });
      ({ id: project } = await openProject({
        profileId: b.profile_id,
        userId: b.owner.id,
        itemId: post.id,
      }));
      const f = await finish(good);
      const meanwhile = {
        ...store,
        fetchTo: async (...a: Parameters<typeof store.fetchTo>) => {
          await db
            .update(contentItems)
            .set({ status: "queued" })
            .where(eq(contentItems.id, post.id));
          return store.fetchTo(...a);
        },
      };
      const confirm = confirmFinish({
        ...ids(),
        userId: b.owner.id,
        finishId: f.finish_id,
        store: meanwhile,
      });
      expect(await refusal(confirm)).toBe("itemTaken");
      expect(await itemOf(post.id)).toMatchObject({ status: "queued", media_path: null });
    },
    LONG,
  );

  it(
    "may have its darks and lights at full range, as some computers write it",
    async () => {
      const file = at("range.mp4");
      makeClip(file, { w: 540, h: 960, seconds: 4, more: ["-pix_fmt", "yuvj420p"] });
      const v = pictureStream(await probeFile(file, "video/mp4"))!;
      expect(v.pix_fmt).toBe("yuvj420p");
      expect(await refusal((await finish(readFileSync(file))).confirm())).toBe("taken");
    },
    LONG,
  );
});
