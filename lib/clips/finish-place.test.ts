// Where a finished video with no item lands, for a business that sells in its web
// shop and posts on Instagram. FFmpeg is a stand-in here; the real one is in
// real.test.ts.

import "dotenv/config";
import { promises as fs } from "node:fs";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "../../db";
import { clipFinishes, clipProjects, clipRemovals, contentItems } from "../../db/schema";
import type * as Edit from "../content/edit";
import type { ServiceBusiness } from "../content/posting-service-fixture";
import {
  cleanUpServiceBusinesses,
  itemRow,
  limitsLlm,
  owner,
  serviceBusiness,
} from "../content/posting-service-fixture";
import { proposePublishing } from "../content/publish";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import { confirmFinish, grantFinish } from "./finish";
import { openProject } from "./projects";
import { testStore } from "./test-business";
import type * as Tools from "./tools";

vi.mock("../content/edit", async (original) => ({
  ...(await original<typeof Edit>()),
  ffmpegAvailable: () => true,
}));
vi.mock("./tools", async (original) => ({
  ...(await original<typeof Tools>()),
  probeFile: async () => ({
    streams: [
      { index: 0, codec_type: "video", codec_name: "h264", pix_fmt: "yuv420p" },
      { index: 1, codec_type: "audio", codec_name: "aac" },
    ].map((s) => (s.index === 0 ? { ...s, width: 1080, height: 1920, duration: "4" } : s)),
    duration: 4,
    tags: {},
  }),
  ffmpeg: async (args: string[]) => {
    const out = args.at(-1)!;
    if (out !== "-") await fs.writeFile(out, new Uint8Array(64));
  },
}));

const key = process.env.ZERNIO_API_KEY;
const made: string[] = [];
beforeAll(() => {
  process.env.ZERNIO_API_KEY = FAKE_KEY;
});
afterAll(async () => {
  if (key === undefined) delete process.env.ZERNIO_API_KEY;
  else process.env.ZERNIO_API_KEY = key;
  const rows = await db.select().from(clipFinishes).where(inArray(clipFinishes.profile_id, made));
  const paths = rows.map((r) => r.pathname);
  await db.delete(clipProjects).where(inArray(clipProjects.profile_id, made));
  await db.delete(clipRemovals).where(inArray(clipRemovals.pathname, paths));
  await cleanUpServiceBusinesses();
});

async function webShop() {
  const b = await serviceBusiness(fakePostingService(), {
    webShopOnly: true,
    connect: ["instagram"],
  });
  made.push(b.profile_id);
  return b;
}

async function finished(b: ServiceBusiness, limitLlm = limitsLlm) {
  const store = testStore();
  const { id } = await openProject({
    profileId: b.profile_id,
    userId: b.user_id,
    title: "Autumn soup",
  });
  const ids = { profileId: b.profile_id, projectId: id, store };
  const g = await grantFinish({ ...ids, bytes: 64, contentType: "video/mp4", version: 1 });
  await store.put(g.pathname, new Uint8Array(64), "video/mp4");
  const placed = await confirmFinish({
    ...ids,
    userId: b.user_id,
    finishId: g.finish_id,
    limitLlm,
  });
  return itemRow(placed.item_id);
}

it("is a draft for the connected account, and can be posted there once it has a day", async () => {
  const b = await webShop();
  const item = await finished(b);
  expect(item.provenance).toMatchObject({ item: { channel_id: "account:instagram" } });
  await db
    .update(contentItems)
    .set({ scheduled_for: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) })
    .where(eq(contentItems.id, item.id));
  const run = await proposePublishing(b.profile_id, [item.id], { limitLlm: limitsLlm });
  expect(run.skipped).toEqual([]);
  expect(run.created[0]?.action).toMatchObject({ detail: { platform: "instagram" } });
});

it("is kept, also when the owner's rules can't be read at that moment", async () => {
  const b = await webShop();
  await owner(b.profile_id, "goals.owner_boundaries", "Never post about politics.");
  const item = await finished(b, async () => {
    throw new Error("the model is away");
  });
  expect(item).toMatchObject({ status: "drafted", title: "Autumn soup" });
});
