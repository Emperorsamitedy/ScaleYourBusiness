// A cut with an AI-made clip in it, all the way to the yes: the database lets
// nobody approve AI-made media without its labelling record. FFmpeg is a
// stand-in, so that this runs everywhere; the real cuts are in footage.test.ts.

import "dotenv/config";
import { promises as fs } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import { contentItems, labellingRecords } from "../../db/schema";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import { approveProposal } from "../proposals/service";
import { mediaDisclosureLabel } from "./disclosure";
import type * as Edit from "./edit";
import { requestRender, runRender, storeClipDirect } from "./footage";
import { mediaTargetRefusal } from "./media-item";
import {
  cleanUpServiceBusinesses,
  itemRow,
  limitsLlm,
  serviceBusiness,
} from "./posting-service-fixture";

const MP4 = Buffer.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

vi.mock("./edit", async (original) => ({
  ...(await original<typeof Edit>()),
  ffmpegAvailable: () => true,
  probe: async () => ({ duration_s: 4, width: 1080, height: 1920, has_audio: true }),
  editClips: async ({ output }: { output: string }) => {
    await fs.writeFile(output, MP4);
    return { output, duration_ms: 1, bytes: MP4.length };
  },
}));

const key = process.env.ZERNIO_API_KEY;
beforeAll(() => {
  process.env.ZERNIO_API_KEY = FAKE_KEY;
});
afterAll(async () => {
  if (key === undefined) delete process.env.ZERNIO_API_KEY;
  else process.env.ZERNIO_API_KEY = key;
  await cleanUpServiceBusinesses();
});

/** One clip cut for a filming list; the video as it stands afterwards. */
async function cut(clip: Buffer, hasAi: boolean) {
  const b = await serviceBusiness(fakePostingService(), { connect: ["instagram"] });
  const list = await b.draft("instagram", { media: null, generated: false });
  await db
    .update(contentItems)
    .set({ kind: "shot_list", title: "Film for instagram: Autumn menu" })
    .where(eq(contentItems.id, list.id));
  await storeClipDirect({
    profileId: b.profile_id,
    itemId: list.id,
    name: "IMG_1.mp4",
    contentType: "video/mp4",
    body: new Uint8Array(clip),
    store: b.store,
  });
  const r = await requestRender({
    profileId: b.profile_id,
    itemId: list.id,
    userId: b.user_id,
    caption: "Soup.",
    hasAi,
  });
  const out = await runRender(r.id, { store: b.store, limitLlm: limitsLlm });
  expect(out.status, out.note).toBe("rendered");
  return { b, video: await itemRow(out.item_id!) };
}

describe("a cut with a clip that AI made", () => {
  const marked = Buffer.concat([MP4, Buffer.from("digitalsourcetype/trainedAlgorithmicMedia")]);
  it.each([
    ["because the person said so", MP4, true],
    ["by the clip's own mark", marked, false],
  ])("%s, can be approved", async (_, clip, hasAi) => {
    const { b, video } = await cut(clip, hasAi);
    const label = mediaDisclosureLabel("video", "edited_ai");
    expect(video.disclosure).toBe(label);
    await approveProposal({
      proposalId: video.publish_proposal_id!,
      userId: b.user_id,
      profileId: b.profile_id,
    });
    const approved = await itemRow(video.id);
    expect(approved.status).toBe("queued");
    expect(
      await db
        .select()
        .from(labellingRecords)
        .where(eq(labellingRecords.content_item_id, video.id)),
    ).toMatchObject([{ label, media_url: video.media_path }]);
    // It is the business's own: once approved, it goes out as it is.
    expect(mediaTargetRefusal({ ...approved, kind: "post" })).toMatch(/already approved/);
  });

  it("one without needs no record", async () => {
    const { b, video } = await cut(MP4, false);
    await approveProposal({
      proposalId: video.publish_proposal_id!,
      userId: b.user_id,
      profileId: b.profile_id,
    });
    expect((await itemRow(video.id)).status).toBe("queued");
    expect(
      await db
        .select()
        .from(labellingRecords)
        .where(eq(labellingRecords.content_item_id, video.id)),
    ).toEqual([]);
  });
});
