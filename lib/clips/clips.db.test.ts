// Projects, versions and files against the database: one business's alone, never
// written over, held to the limits, and gone from storage when they are let go.
// Reading real clips is real.test.ts.

import "dotenv/config";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  businessProfiles,
  clipFiles,
  clipFinishes,
  clipProjects,
  clipRemovals,
  clipStoreMonths,
  clipVersions,
  contentItems,
} from "../../db/schema";
import { usageThisMonth } from "../billing/usage";
import { emptyDocument } from "./document";
import type { Facts } from "./files";
import {
  checkExtra,
  confirmFile,
  countFetched,
  grantFile,
  heldBytes,
  listFiles,
  removeFile,
  saveFile,
  setFile,
} from "./files";
import { grantFinish } from "./finish";
import { countedStore, monthUse } from "./month";
import {
  listProjects,
  listVersions,
  openProject,
  readProject,
  removeProject,
  restoreVersion,
  saveProject,
} from "./projects";
import { dropUnused, purgeClips, releaseOldClips, sweepClips, tidyClips } from "./reader";
import { CLIP_LIMITS, FINISH_LIMITS, GRANT_MS } from "./rules";
import type { TestBusiness } from "./test-business";
import { readyFile, removeBusiness, testBusiness, testStore } from "./test-business";
import { smallClipStore } from "./storage";

let mine: TestBusiness;
let theirs: TestBusiness;
let store: ReturnType<typeof testStore>;
const bodyOf = (n: number) => new Uint8Array(n).fill(7);

/** The refusal's code, or "taken". */
const refusal = (run: Promise<unknown>): Promise<string> =>
  run.then(
    () => "taken",
    (e: { code?: string; message?: string }) => e.code ?? String(e.message),
  );

const project = async (b = mine, more: object = {}) => {
  const { id } = await openProject({ profileId: b.profile_id, userId: b.owner.id, ...more });
  return { id, profile_id: b.profile_id };
};
const at = (p: { id: string; profile_id: string }) => ({
  profileId: p.profile_id,
  projectId: p.id,
});
const clip = (src: string, more: object = {}) => ({
  ...{ id: "c1", kind: "clip", tr: "v1", at: 0, dur: 2, src, in: 0, fx: [] },
  ...more,
});
const withItems = (...items: object[]) => ({ ...emptyDocument(), items });
const send = { name: "IMG_1.MOV", contentType: "video/quicktime", bytes: 1000 };

beforeAll(async () => {
  mine = await testBusiness();
  theirs = await testBusiness();
});
beforeEach(() => {
  store = testStore();
});
afterEach(async () => {
  delete process.env.CLIPS_STORE_GB;
  delete process.env.CLIPS_STORE_UPLOADS;
  delete process.env.CLIPS_STORE_OUT_GB;
  await db.delete(clipStoreMonths);
  const ids = [mine.profile_id, theirs.profile_id];
  await db.delete(clipProjects).where(inArray(clipProjects.profile_id, ids));
  await db.delete(contentItems).where(inArray(contentItems.profile_id, ids));
  await db.delete(clipRemovals);
});
afterAll(async () => {
  await removeBusiness(mine);
  await removeBusiness(theirs);
});

describe("a project", () => {
  it("starts empty, and is listed with its length and its face", async () => {
    const p = await project(mine, { title: "  Autumn\nmenu ", ratio: "1:1" });
    const open = await readProject(mine.profile_id, p.id);
    expect(open.project).toMatchObject({ title: "Autumn menu", version: 1, item_id: null });
    expect(open.project.doc).toMatchObject({ ratio: "1:1", w: 1080, h: 1080, items: [] });
    const f = await readyFile(store, p, {
      poster_url: "https://blob.test.invalid/p.jpg",
      poster_pathname: "renders/p.jpg",
      store: "vercel_blob",
    });
    await saveProject({ ...at(p), version: 1, doc: withItems(clip(f.id)) });
    const [line] = await listProjects(mine.profile_id);
    expect(line).toMatchObject({
      id: p.id,
      seconds: 2,
      poster: "https://blob.test.invalid/p.jpg",
      clips_gone: false,
    });
    expect(Date.parse(line!.clips_until!)).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(await listProjects(theirs.profile_id)).toEqual([]);
  });

  it("is one for an item, asked twice or at once", async () => {
    const list = await mine.item("shot_list");
    const open = () =>
      openProject({ profileId: mine.profile_id, userId: mine.owner.id, itemId: list.id });
    const [a, b] = await Promise.all([open(), open()]);
    expect(a.id).toBe(b.id);
    expect((await open()).id).toBe(a.id);
    expect(a.href).toBe(`/studio/editor/${a.id}`);
    // The video made for that list leads back to the same project.
    const video = await mine.item("video", {
      status: "drafted",
      provenance: { media: { origin: "footage", source_item_id: list.id } },
    });
    const from = await openProject({
      profileId: mine.profile_id,
      userId: mine.owner.id,
      itemId: video.id,
    });
    expect(from.id).toBe(a.id);
  });

  it("isn't opened for an item of somebody else, one that is out, or none", async () => {
    const open = (itemId: unknown) =>
      refusal(openProject({ profileId: mine.profile_id, userId: mine.owner.id, itemId }));
    expect(await open((await theirs.item("shot_list")).id)).toBe("itemGone");
    expect(await open("nonsense")).toBe("itemGone");
    expect(await open((await mine.item("post", { status: "published" })).id)).toBe("itemTaken");
    expect(await open((await mine.item("video", { status: "published" })).id)).toBe("itemTaken");
    expect(await open((await mine.item("post", { status: "drafted" })).id)).toBe("taken");
  });

  it("is called what its item is about, without the words around it", async () => {
    const named = async (title: string, more: object = {}) => {
      const p = await project(mine, {
        itemId: (await mine.item("shot_list", { title })).id,
        ...more,
      });
      return (await readProject(mine.profile_id, p.id)).project.title;
    };
    expect(await named("Film for instagram: Autumn menu")).toBe("Autumn menu");
    expect(await named("the business itself", { tr: (k: string) => `said:${k}` })).toBe(
      "said:wholeBusiness",
    );
    // A name cut at its limit isn't cut through an emoji.
    const long = `${"a".repeat(CLIP_LIMITS.title - 1)}\u{1f600}`;
    const p = await project(mine, { title: long });
    expect((await readProject(mine.profile_id, p.id)).project.title).toBe(
      "a".repeat(CLIP_LIMITS.title - 1),
    );
  });

  it("outlives its item", async () => {
    const list = await mine.item("shot_list");
    const p = await project(mine, { itemId: list.id });
    await db.delete(contentItems).where(eq(contentItems.id, list.id));
    expect((await readProject(mine.profile_id, p.id)).project.item_id).toBeNull();
  });

  it("is a project that isn't there, for another business", async () => {
    const p = await project(theirs);
    const mineOnTheirs = { profileId: mine.profile_id, projectId: p.id };
    const f = await readyFile(store, p);
    const all = (): Promise<unknown>[] => [
      readProject(mine.profile_id, p.id),
      saveProject({ ...mineOnTheirs, version: 1, doc: emptyDocument() }),
      listVersions(mine.profile_id, p.id),
      restoreVersion({ ...mineOnTheirs, version: 1 }),
      removeProject(mine.profile_id, p.id),
      grantFile({ ...mineOnTheirs, ...send, store }),
      confirmFile({ ...mineOnTheirs, fileId: f.id, store }),
      setFile({ ...mineOnTheirs, fileId: f.id, set: { rating: 1 } }),
      removeFile({ ...mineOnTheirs, fileId: f.id }),
      grantFinish({
        ...mineOnTheirs,
        bytes: 10,
        contentType: "video/mp4",
        version: 1,
        store,
      }),
    ];
    for (const said of await Promise.all(all().map(refusal))) expect(said).toBe("projectGone");
    // And a file of theirs isn't a file of a project of mine.
    const own = await project();
    expect(await refusal(removeFile({ ...at(own), fileId: f.id }))).toBe("fileGone");
    expect(await refusal(readProject(mine.profile_id, "1 or 1=1"))).toBe("projectGone");
  });

  it("stops at the number a business may have", async () => {
    await db.insert(clipProjects).values(
      Array.from({ length: CLIP_LIMITS.projects }, () => ({
        profile_id: mine.profile_id,
        title: "x",
        doc: emptyDocument(),
      })),
    );
    expect(await refusal(project())).toBe("projectLimit");
    expect(await refusal(project(theirs))).toBe("taken");
  });
});

describe("saving", () => {
  it("makes a new version, and never writes over somebody else's", async () => {
    const p = await project();
    const first = await saveProject({
      ...at(p),
      version: 1,
      doc: { ...emptyDocument(), back: "#111111" },
      name: "Background",
      by: "lex",
    });
    expect(first).toEqual({ version: 2 });
    const late = saveProject({
      ...at(p),
      version: 1,
      doc: { ...emptyDocument(), back: "#222222" },
    });
    await expect(late).rejects.toMatchObject({
      code: "changedMeanwhile",
      status: 409,
      more: { version: 2, updated_at: expect.any(String) },
    });
    const open = await readProject(mine.profile_id, p.id);
    expect(open.project.doc.back).toBe("#111111");
    expect((await listVersions(mine.profile_id, p.id))[0]).toMatchObject({
      version: 2,
      by: "lex",
      name: "Background",
    });
  });

  it("lets one of two through, when both are sent at once", async () => {
    const p = await project();
    const save = () => refusal(saveProject({ ...at(p), version: 1, doc: emptyDocument() }));
    expect((await Promise.all([save(), save()])).sort()).toEqual(["changedMeanwhile", "taken"]);
  });

  it("refuses a file of another project, even of the same business", async () => {
    const p = await project();
    const other = await project();
    const f = await readyFile(store, other);
    expect(await refusal(saveProject({ ...at(p), version: 1, doc: withItems(clip(f.id)) }))).toBe(
      "fileUnknown",
    );
    const own = await readyFile(store, p);
    expect(await refusal(saveProject({ ...at(p), version: 1, doc: withItems(clip(own.id)) }))).toBe(
      "taken",
    );
  });

  it("refuses what isn't a document, a version or a name for who did it", async () => {
    const p = await project();
    const doc = emptyDocument();
    expect(await refusal(saveProject({ ...at(p), version: 1, doc: null }))).toBe("document");
    expect(await refusal(saveProject({ ...at(p), version: "1", doc }))).toBe("request");
    expect(await refusal(saveProject({ ...at(p), version: 1, doc, by: "root" }))).toBe("request");
    expect(await refusal(saveProject({ ...at(p), version: 7, doc }))).toBe("changedMeanwhile");
  });

  it("keeps the last forty, and goes back to one by making a new one", async () => {
    const p = await project();
    for (let v = 1; v <= CLIP_LIMITS.versions + 2; v += 1) {
      const back = `#${String(v).padStart(6, "0")}`;
      await saveProject({ ...at(p), version: v, doc: { ...emptyDocument(), back } });
    }
    const kept = await listVersions(mine.profile_id, p.id);
    expect(kept).toHaveLength(CLIP_LIMITS.versions);
    expect(kept[0]!.version).toBe(CLIP_LIMITS.versions + 3);
    expect(await refusal(restoreVersion({ ...at(p), version: 1 }))).toBe("versionGone");
    const back = await restoreVersion({ ...at(p), version: 10 });
    expect(back.version).toBe(CLIP_LIMITS.versions + 4);
    expect((await readProject(mine.profile_id, p.id)).project.doc.back).toBe("#000009");
  });

  it("keeps the ones a person asked for, however much is saved after them", async () => {
    const p = await project();
    const doc = (n: number) => ({ ...emptyDocument(), back: `#${String(n).padStart(6, "0")}` });
    let version = 1;
    const save = async (more: object = {}) => {
      ({ version } = await saveProject({ ...at(p), version, doc: doc(version), ...more }));
      return version;
    };
    const named = await save({ name: "For the baker", keep: true });
    // A name alone is only what the last step was called.
    const step = await save({ name: "Split" });
    for (let i = 0; i < CLIP_LIMITS.versions + 1; i += 1) await save();
    const list = await listVersions(mine.profile_id, p.id);
    expect(list).toHaveLength(CLIP_LIMITS.versions + 1);
    expect(list.at(-1)).toMatchObject({ version: named, name: "For the baker", kept: true });
    expect(list.slice(0, -1).every((v) => !v.kept)).toBe(true);
    expect(await refusal(restoreVersion({ ...at(p), version: step }))).toBe("versionGone");
    const back = await restoreVersion({ ...at(p), version: named });
    expect(back.doc.back).toBe("#000001");
    version = back.version;
    // Gone back to, it is still kept, and the new one on top is a save like any other.
    const after = await listVersions(mine.profile_id, p.id);
    expect(after[0]).toMatchObject({ version, kept: false });
    expect(after.some((v) => v.version === named)).toBe(true);
    expect(await refusal(save({ keep: "yes" }))).toBe("request");
  });

  it("holds the kept ones to their number too, the oldest making room", async () => {
    const p = await project();
    for (let v = 1; v <= CLIP_LIMITS.kept_versions + 1; v += 1) {
      await saveProject({ ...at(p), version: v, doc: emptyDocument(), name: `n${v}`, keep: true });
    }
    const kept = (await listVersions(mine.profile_id, p.id)).filter((v) => v.kept);
    expect(kept).toHaveLength(CLIP_LIMITS.kept_versions);
    expect(kept.at(-1)!.name).toBe("n2");
  });

  it("keeps the version a finished video on its way was made of", async () => {
    const p = await project();
    await grantFinish({ ...at(p), bytes: 10, contentType: "video/mp4", version: 1, store });
    for (let v = 1; v <= CLIP_LIMITS.versions + 2; v += 1) {
      await saveProject({ ...at(p), version: v, doc: emptyDocument() });
    }
    const last = (await listVersions(mine.profile_id, p.id)).at(-1)!;
    expect(last.version).toBe(1);
  });

  it("saves a text with half an emoji in it, and refuses a key nobody could store", async () => {
    const p = await project();
    const torn = { ...emptyDocument(), markers: [{ at: 1, name: "soup \ud83d" }] };
    await saveProject({ ...at(p), version: 1, doc: torn });
    const { doc } = (await readProject(mine.profile_id, p.id)).project;
    expect(doc.markers).toEqual([{ at: 1, name: "soup \ufffd" }]);
    for (const key of ["a\u0000b", "\ud83d"]) {
      const bad = { ...emptyDocument(), markers: [{ at: 1, [key]: 1 }] };
      expect(await refusal(saveProject({ ...at(p), version: 2, doc: bad }))).toBe("document");
    }
    const f = await readyFile(store, p);
    await setFile({ ...at(p), fileId: f.id, set: { note: "good \udc00", tags: ["\ud83d\ude00"] } });
    expect((await listFiles(p.id))[0]).toMatchObject({
      remark: "good \ufffd",
      tags: ["\u{1f600}"],
    });
  });

  it("goes back to a version whose clip was taken out since, and says the clip is gone", async () => {
    const p = await project();
    const f = await readyFile(store, p);
    await saveProject({ ...at(p), version: 1, doc: withItems(clip(f.id)) });
    await saveProject({ ...at(p), version: 2, doc: emptyDocument() });
    await removeFile({ ...at(p), fileId: f.id });
    expect(await listFiles(p.id)).toEqual([]);
    await restoreVersion({ ...at(p), version: 2 });
    expect(await listFiles(p.id)).toMatchObject([{ id: f.id, status: "released", full: null }]);
  });
});

describe("sending a file", () => {
  it("grants one path of ours, for one type and one size", async () => {
    const p = await project();
    let asked: unknown;
    const g = await grantFile({
      ...at(p),
      ...send,
      name: "../../IMG_1.MOV",
      bin: "Kitchen",
      store: {
        ...store,
        mint: async (a) => {
          asked = a;
          return "client-token";
        },
      },
    });
    expect(g.pathname).toMatch(
      new RegExp(`^renders/${mine.profile_id}/${p.id}/sent-[0-9a-f]{32}\\.mov$`),
    );
    expect(asked).toMatchObject({ contentType: "video/quicktime", maxBytes: 1000 });
    const [f] = await listFiles(p.id);
    expect(f).toMatchObject({ status: "issued", name: "IMG_1.MOV", bin: "Kitchen", full: null });
  });

  it("is believed only when the store says it landed, as it was granted", async () => {
    const p = await project();
    const g = await grantFile({ ...at(p), ...send, store });
    const confirm = (s = store as Parameters<typeof confirmFile>[0]["store"], now?: Date) =>
      confirmFile({ ...at(p), fileId: g.file_id, store: s, ...(now ? { now } : {}) });
    expect(await refusal(confirm())).toBe("notArrived");
    const landed = { url: `https://blob.test.invalid/${g.pathname}`, size: 1000, contentType: "" };
    const saying = (more: object) => ({ ...store, head: async () => ({ ...landed, ...more }) });
    expect(await refusal(confirm(saying({ size: 1001 })))).toBe("notGranted");
    // A file that stopped half way is not the file.
    expect(await refusal(confirm(saying({ size: 999 })))).toBe("notGranted");
    expect(await refusal(confirm(saying({ contentType: "text/html" })))).toBe("notGranted");
    expect(await refusal(confirm(saying({ url: "https://blob.test.invalid/else.mov" })))).toBe(
      "notGranted",
    );
    expect(await refusal(confirm(store, new Date(Date.now() + 3 * GRANT_MS)))).toBe("expired");
    await store.put(g.pathname, bodyOf(1000), "video/quicktime");
    expect(await confirm()).toMatchObject({ status: "uploaded", bytes: 1000 });
    expect((await listFiles(p.id))[0]).toMatchObject({
      bytes: 1000,
      created_at: expect.any(String),
    });
    // Said twice: the same file.
    expect(await confirm()).toMatchObject({ id: g.file_id, status: "uploaded" });
  });

  it("refuses a type we don't open and a size over the limit, before any grant", async () => {
    const p = await project();
    const ask = (more: object) => refusal(grantFile({ ...at(p), ...send, ...more, store }));
    expect(await ask({ contentType: "text/html", name: "a.mp4" })).toBe("type");
    expect(await ask({ bytes: CLIP_LIMITS.video.bytes + 1 })).toBe("fileSize");
    expect(await ask({ contentType: "audio/mpeg", bytes: CLIP_LIMITS.audio.bytes + 1 })).toBe(
      "fileSize",
    );
    expect(await ask({ bytes: -1 })).toBe("request");
    expect(await ask({ bytes: "1000" })).toBe("request");
    expect(await ask({ bytes: CLIP_LIMITS.video.bytes })).toBe("taken");
  });

  it("holds a project to its number of files and a day to its number of grants", async () => {
    const p = await project();
    const rows = (n: number, project_id: string, status: string) =>
      Array.from({ length: n }, (_, i) => ({
        project_id,
        profile_id: mine.profile_id,
        kind: "video",
        status,
        note: "stopped",
        store: "memory",
        pathname: `renders/x/${project_id}/${status}-${i}`,
        content_type: "video/mp4",
        declared_bytes: 1,
        label: "x",
      }));
    await db.insert(clipFiles).values(rows(CLIP_LIMITS.files_per_project, p.id, "uploaded"));
    expect(await refusal(grantFile({ ...at(p), ...send, store }))).toBe("fileLimit");
    const other = await project();
    expect(await refusal(grantFile({ ...at(other), ...send, store }))).toBe("taken");
    await db.insert(clipFiles).values(rows(CLIP_LIMITS.files_per_day, other.id, "failed"));
    expect(await refusal(grantFile({ ...at(other), ...send, store }))).toBe("daily");
  });

  it("counts the month's uploads and downloads, and stops new clips at 70% of either", async () => {
    const p = await project();
    const jan = new Date("2027-01-20T10:00:00Z");
    const grant = (bytes = 1_000, now = jan) =>
      refusal(grantFile({ ...at(p), ...send, bytes, store, now }));
    process.env.CLIPS_STORE_GB = "10";
    process.env.CLIPS_STORE_UPLOADS = "20";
    process.env.CLIPS_STORE_OUT_GB = "1";
    // 300 MB goes up in ten parts of 32 MB, with a beginning and an end; a small file is one.
    expect(await grant(CLIP_LIMITS.video.bytes)).toBe("taken");
    expect(await monthUse(jan)).toEqual({ uploads: 12, bytes_out: 0 });
    expect(await grant()).toBe("taken");
    expect(await grant()).toBe("taken");
    expect(await monthUse(jan)).toMatchObject({ uploads: 14 });
    expect(await grant()).toBe("storeFull");
    // A finished video still goes, and is counted.
    const made = { bytes: 1_000, contentType: "video/mp4", version: 1 };
    expect(await refusal(grantFinish({ ...at(p), ...made, store, now: jan }))).toBe("taken");
    expect(await monthUse(jan)).toMatchObject({ uploads: 15 });
    // The next month starts at nothing.
    const feb = new Date("2027-02-01T00:00:00Z");
    expect(await grant(1_000, feb)).toBe("taken");

    // What the browser says it fetched counts at our own sizes, and only this project's files do.
    const f = await readyFile(store, p, { full_bytes: 700 * 1024 ** 2, small_bytes: 1_000 });
    const other = await readyFile(store, await project(theirs), {});
    const got = (file: unknown, copy: string) => ({ file, copy });
    const tell = (list: unknown) => countFetched({ ...at(p), got: list, now: feb });
    await tell([got(f.id, "small"), got(other.id, "full"), got("x", "full"), null]);
    const small = (await monthUse(feb)).bytes_out;
    expect(small).toBeGreaterThanOrEqual(1_000);
    expect(small).toBeLessThan(1_000_000);
    expect(await grant(1_000, feb)).toBe("taken");
    await tell([got(f.id, "full"), got(f.id, "small")]);
    await tell([got(f.id, "full")]);
    expect(await grant(1_000, feb)).toBe("storeFull");
    expect(await refusal(tell("all of them"))).toBe("request");
  });

  it("counts what ScaleX itself sends to the store and takes from it", async () => {
    const counted = countedStore(store);
    const before = await monthUse();
    const { url } = await counted.put("renders/x/a.mp4", bodyOf(1000), "video/mp4");
    await counted.fetchTo(url, path.join(tmpdir(), `clips-${Date.now()}.mp4`), 5_000);
    const now = await monthUse();
    expect(now.uploads - before.uploads).toBe(1);
    expect(now.bytes_out - before.bytes_out).toBe(1000);
  });

  it("holds a business to its room, and all of ScaleX to the store's", async () => {
    const p = await project();
    await readyFile(store, p, {
      full_bytes: CLIP_LIMITS.business_bytes - 2_000,
      small_bytes: 1_000,
    });
    expect(await heldBytes(mine.profile_id)).toBe(CLIP_LIMITS.business_bytes - 1_000);
    process.env.CLIPS_STORE_GB = "10";
    expect(await refusal(grantFile({ ...at(p), ...send, bytes: 1_001, store }))).toBe("business");
    expect(await refusal(grantFile({ ...at(p), ...send, bytes: 1_000, store }))).toBe("taken");
    // The grant itself takes up the room it was given.
    expect(await refusal(grantFile({ ...at(p), ...send, bytes: 1, store }))).toBe("business");
    const q = await project(theirs);
    expect(await refusal(grantFile({ ...at(q), ...send, store }))).toBe("taken");
    process.env.CLIPS_STORE_GB = "1";
    expect(await refusal(grantFile({ ...at(q), ...send, store }))).toBe("storeFull");
    expect(
      await refusal(
        grantFinish({ ...at(q), bytes: 10, contentType: "video/mp4", version: 1, store }),
      ),
    ).toBe("storeFull");
  });

  it("goes through ScaleX only where there is no store to send to", async () => {
    const p = await project();
    const disk = smallClipStore(store.memory, "https://blob.test.invalid");
    const body = { ...at(p), name: "a.png", contentType: "image/png", body: bodyOf(50) };
    expect(await refusal(saveFile({ ...body, store }))).toBe("throughScaleX");
    expect(await saveFile({ ...body, store: disk })).toMatchObject({ status: "uploaded" });
    await expect(grantFile({ ...at(p), ...send, store: disk })).rejects.toMatchObject({
      code: "throughScaleX",
      more: { direct: true },
    });
  });
});

describe("a file in the library", () => {
  it("keeps what a person says about it, and nothing else", async () => {
    const p = await project();
    const f = await readyFile(store, p);
    await setFile({
      ...at(p),
      fileId: f.id,
      set: { name: "Soup.mp4", tags: ["soup", " "], rating: 4, note: "the good one", ai: true },
    });
    await setFile({ ...at(p), fileId: f.id, set: { bin: "Best" } });
    const [v] = await listFiles(p.id);
    expect(v).toMatchObject({
      name: "Soup.mp4",
      tags: ["soup"],
      rating: 4,
      remark: "the good one",
      note: null,
      bin: "Best",
      ai: true,
    });
    for (const set of [
      { rating: 9 },
      { tags: "soup" },
      { removed: true },
      { status: "ready" },
      { ai: "no" },
      { bin: "x".repeat(61) },
      null,
      [],
    ]) {
      expect(() => checkExtra(set), JSON.stringify(set)).toThrow();
    }
  });

  it("stays made by AI when the file itself says so", async () => {
    const p = await project();
    const f = await readyFile(store, p, { facts: { ai: true } });
    await setFile({ ...at(p), fileId: f.id, set: { ai: false } });
    expect((await listFiles(p.id))[0]).toMatchObject({ ai: true, ai_marked: true });
    // Said by the person, it can be taken back.
    const own = await readyFile(store, p);
    const said = async (ai: boolean) => {
      await setFile({ ...at(p), fileId: own.id, set: { ai } });
      return (await listFiles(p.id, [own.id]))[0];
    };
    expect(await said(true)).toMatchObject({ ai: true, ai_marked: false });
    expect(await said(false)).toMatchObject({ ai: false, ai_marked: false });
  });

  it("counts as used inside letters too: for whose it is, for taking it out and for what is kept", async () => {
    const p = await project();
    const f = await readyFile(store, p, { kind: "image" });
    const other = await readyFile(store, await project());
    const letters = (src: string) =>
      withItems({
        ...{ id: "w1", kind: "text", tr: "t1", at: 0, dur: 2, text: "Soup" },
        style: { fill: "picture", src },
      });
    expect(await refusal(saveProject({ ...at(p), version: 1, doc: letters(other.id) }))).toBe(
      "fileUnknown",
    );
    await saveProject({ ...at(p), version: 1, doc: letters(f.id) });
    expect(await refusal(removeFile({ ...at(p), fileId: f.id }))).toBe("fileInUse");
    await sweepClips({ store, budgetMs: 0 });
    expect(store.memory.urls()).toContain(f.full_url);
    expect((await listFiles(p.id))[0]).toMatchObject({ id: f.id, status: "ready" });
  });

  it("is taken out with its bytes, unless it is on the timeline", async () => {
    const p = await project();
    const f = await readyFile(store, p);
    await saveProject({ ...at(p), version: 1, doc: withItems(clip(f.id)) });
    expect(await refusal(removeFile({ ...at(p), fileId: f.id }))).toBe("fileInUse");
    await saveProject({ ...at(p), version: 2, doc: emptyDocument() });
    expect(store.memory.urls()).toHaveLength(2);
    await removeFile({ ...at(p), fileId: f.id });
    expect(await refusal(removeFile({ ...at(p), fileId: f.id }))).toBe("fileGone");
    expect(await purgeClips({ store })).toEqual({ deleted: 2, left: 0 });
    expect(store.memory.urls()).toEqual([]);
    expect(await heldBytes(mine.profile_id)).toBe(0);
  });
});

describe("what leaves storage", () => {
  it("everything of a project, and everything of a business, pieces included", async () => {
    const part = `renders/${mine.profile_id}/x/part-full-1.mp4`;
    const { url } = await store.put(part, bodyOf(1), "video/mp4");
    const facts: Facts = { parts: [{ size: "full", part: 0, pathname: part, url }] };
    const p = await project();
    await readyFile(store, p, { facts: facts as Record<string, unknown> });
    await removeProject(mine.profile_id, p.id);
    await purgeClips({ store });
    expect(store.memory.urls()).toEqual([]);
    expect(await db.select().from(clipVersions).where(eq(clipVersions.project_id, p.id))).toEqual(
      [],
    );

    const going = await testBusiness();
    const q = await project(going);
    await readyFile(store, q);
    const g = await grantFile({ ...at(q), ...send, store });
    const f = await grantFinish({
      ...at(q),
      bytes: 10,
      contentType: "video/mp4",
      version: 1,
      store,
    });
    await removeBusiness(going);
    expect(
      await db.select().from(businessProfiles).where(eq(businessProfiles.id, going.profile_id)),
    ).toEqual([]);
    // Two copies, and the two paths somebody may still be sending to.
    expect((await db.select().from(clipRemovals)).map((r) => r.pathname)).toEqual(
      expect.arrayContaining([g.pathname, f.pathname]),
    );
    expect((await purgeClips({ store })).deleted).toBe(2);
    await store.put(g.pathname, bodyOf(5), "video/quicktime");
    await purgeClips({ store, now: new Date(Date.now() + 2 * GRANT_MS + 60_000) });
    expect(store.memory.urls()).toEqual([]);
    expect(await db.select().from(clipRemovals)).toEqual([]);
  });

  it("the clips of a project nobody opened for thirty days, and not its edit", async () => {
    const old = await project();
    const fresh = await project();
    const f = await readyFile(store, old);
    await readyFile(store, fresh);
    await saveProject({ ...at(old), version: 1, doc: withItems(clip(f.id)) });
    const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    await db
      .update(clipProjects)
      .set({ opened_at: days(29) })
      .where(eq(clipProjects.id, old.id));
    expect(await releaseOldClips()).toBe(0);
    await db
      .update(clipProjects)
      .set({ opened_at: days(31) })
      .where(eq(clipProjects.id, old.id));
    expect(await sweepClips({ store, budgetMs: 0 })).toMatchObject({ released: 1, deleted: 2 });
    const lines = await listProjects(mine.profile_id);
    expect(lines.find((l) => l.id === old.id)).toMatchObject({
      clips_gone: true,
      clips_until: null,
      seconds: 2,
    });
    expect(lines.find((l) => l.id === fresh.id)).toMatchObject({ clips_gone: false });
    const open = await readProject(mine.profile_id, old.id);
    expect(open.project.clips_gone).toBe(true);
    // Still saved as it is, with its clip missing.
    expect(await refusal(saveProject({ ...at(old), version: 2, doc: open.project.doc }))).toBe(
      "taken",
    );
  });

  it("what was sent and never confirmed, an hour after its grant; the edit that names it is saved on", async () => {
    const p = await project();
    const g = await grantFile({ ...at(p), ...send, store });
    const f = await grantFinish({
      ...at(p),
      bytes: 10,
      contentType: "video/mp4",
      version: 1,
      store,
    });
    await store.put(g.pathname, bodyOf(1000), "video/quicktime");
    await store.put(f.pathname, bodyOf(10), "video/mp4");
    await saveProject({ ...at(p), version: 1, doc: withItems(clip(g.file_id)) });
    const ago = async (ms: number) => {
      const created_at = new Date(Date.now() - ms).toISOString();
      await db.update(clipFiles).set({ created_at }).where(eq(clipFiles.id, g.file_id));
      await db.update(clipFinishes).set({ created_at }).where(eq(clipFinishes.id, f.finish_id));
    };
    // It may have landed: its room is held until nobody can confirm it any more.
    await ago(GRANT_MS + 60_000);
    expect(await heldBytes(mine.profile_id)).toBe(1010);
    await dropUnused();
    expect(await heldBytes(mine.profile_id)).toBe(1010);

    await ago(2 * GRANT_MS + 60_000);
    // A finished video somebody is checking this minute is left alone.
    const started_at = new Date().toISOString();
    await db.update(clipFinishes).set({ started_at }).where(eq(clipFinishes.id, f.finish_id));
    await tidyClips({ store });
    expect(await heldBytes(mine.profile_id)).toBe(0);
    expect(store.memory.urls()).toEqual([`https://blob.test.invalid/${f.pathname}`]);
    await db.update(clipFinishes).set({ started_at: null }).where(eq(clipFinishes.id, f.finish_id));
    await tidyClips({ store });
    expect(store.memory.urls()).toEqual([]);
    expect(await refusal(confirmFile({ ...at(p), fileId: g.file_id, store }))).toBe("fileGone");

    // The edit that names it can still be saved, and a day's count isn't forgotten.
    const doc = withItems(clip(g.file_id));
    expect(await refusal(saveProject({ ...at(p), version: 2, doc }))).toBe("taken");
    expect(await listFiles(p.id)).toMatchObject([{ id: g.file_id, status: "released" }]);
    await saveProject({ ...at(p), version: 3, doc: emptyDocument() });
    expect(await listFiles(p.id)).toEqual([]);
    expect(await db.select().from(clipFiles).where(eq(clipFiles.project_id, p.id))).toHaveLength(1);
  });

  it("stays on the list while the store is away", async () => {
    const p = await project();
    await readyFile(store, p);
    await removeProject(mine.profile_id, p.id);
    const away = {
      ...store,
      del: async () => {
        throw new Error("away");
      },
    };
    expect(await purgeClips({ store: away })).toEqual({ deleted: 0, left: 2 });
    expect(await purgeClips({ store })).toEqual({ deleted: 2, left: 0 });
  });
});

describe("a finished video's grant", () => {
  it("is for an MP4 within the limits, of a version that was saved", async () => {
    const p = await project();
    const ask = (more: object) =>
      refusal(
        grantFinish({
          ...at(p),
          bytes: 1_000,
          contentType: "video/mp4",
          version: 1,
          store,
          ...more,
        }),
      );
    expect(await ask({})).toBe("taken");
    expect(await ask({ contentType: "video/webm" })).toBe("finishNotVideo");
    expect(await ask({ bytes: FINISH_LIMITS.bytes + 1 })).toBe("finishSize");
    expect(await ask({ bytes: 0 })).toBe("request");
    expect(await ask({ version: 2 })).toBe("versionGone");
    expect(await ask({ version: 0 })).toBe("request");
    // A grant isn't a video made.
    expect((await usageThisMonth(mine.account_id, mine.profile_id)).video_renders).toBe(0);
  });
});
