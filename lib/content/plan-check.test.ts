// Someone else's look at TASKS-TEDI 198: an account that is only named, goes
// away, or belongs to another business, and a business with no channel at all.
// A real database; no platform and no model is called.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import { channels, connections, contentItems, proposals } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { addNote } from "../notes/store";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { FakePostingService } from "../posting-service/fake";
import { approveProposal } from "../proposals/service";
import { listPlaces } from "./places";
import type { PlannedItem } from "./plan";
import { proposeContentPlan } from "./plan";
import {
  cleanUpServiceBusinesses,
  limitsLlm,
  owner,
  serviceBusiness,
} from "./posting-service-fixture";
import { produceFromProposal } from "./produce";
import { proposePublishing } from "./publish";

let service: FakePostingService;
const before = process.env.ZERNIO_API_KEY;
beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
}, 60_000);
beforeEach(() => {
  service = fakePostingService();
  process.env.ZERNIO_API_KEY = FAKE_KEY;
});
afterAll(async () => {
  if (before === undefined) delete process.env.ZERNIO_API_KEY;
  else process.env.ZERNIO_API_KEY = before;
  await cleanUpServiceBusinesses();
});

async function business(opts: Parameters<typeof serviceBusiness>[1]) {
  const b = await serviceBusiness(service, opts);
  await db
    .update(proposals)
    .set({ expires_at: new Date(Date.now() - 1000).toISOString() })
    .where(eq(proposals.profile_id, b.profile_id));
  return b;
}
const itemsOf = (p: { action: unknown }) =>
  (p.action as { detail: { items: PlannedItem[] } }).detail.items;
const count = (items: readonly PlannedItem[]) => {
  const n: Record<string, number> = {};
  for (const i of items) n[i.channel_label] = (n[i.channel_label] ?? 0) + 1;
  return n;
};

describe("an account that comes and goes", () => {
  it("named and never connected: a yes leaves things to film, and nothing to publish", async () => {
    const b = await business({ webShopOnly: true });
    await owner(b.profile_id, "marketing.platforms", ["tiktok"]);
    const plan = await proposeContentPlan(b.profile_id, { limitLlm: limitsLlm });
    await approveProposal({ proposalId: plan.id, userId: b.user_id, profileId: b.profile_id });
    const made = await produceFromProposal(plan.id, {
      limitLlm: limitsLlm,
      draftLlm: async () => ({ text: "Hello." }),
    });
    expect(made.publishing.created).toEqual([]);
    const slot = made.items.find((i) => i.channel_label === "tiktok")!;
    await db
      .update(contentItems)
      .set({ kind: "video", media_path: "https://x.example/v.mp4" })
      .where(eq(contentItems.id, slot.id));
    const run = await proposePublishing(b.profile_id, [slot.id], { limitLlm: limitsLlm });
    expect(run.created).toEqual([]);
    expect(run.blocks?.[slot.id]?.code).toBe("connectTikTok");
  });

  it("disconnected after the yes: the piece knows its platform and nothing is proposed for it", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    const plan = await proposeContentPlan(b.profile_id, { limitLlm: limitsLlm });
    await approveProposal({ proposalId: plan.id, userId: b.user_id, profileId: b.profile_id });
    const made = await produceFromProposal(plan.id, {
      limitLlm: limitsLlm,
      draftLlm: async () => ({ text: "Hello." }),
    });
    await db
      .update(connections)
      .set({ status: "disconnected" })
      .where(eq(connections.account_id, b.account_id));
    const slot = made.items.find((i) => i.channel_label === "instagram")!;
    await db
      .update(contentItems)
      .set({ kind: "video", media_path: "https://x.example/v.mp4" })
      .where(eq(contentItems.id, slot.id));
    const run = await proposePublishing(b.profile_id, [slot.id], { limitLlm: limitsLlm });
    expect(run.created).toEqual([]);
    expect(run.blocks?.[slot.id]?.code).toBe("connect");
    expect((await listPlaces(b.profile_id)).map((p) => p.channel_id)).not.toContain(
      "account:instagram",
    );
  });

  it("is the business's own: another one's connection is never its place", async () => {
    await business({ webShopOnly: true, connect: ["instagram"] });
    const other = await business({ webShopOnly: true });
    expect((await listPlaces(other.profile_id)).every((p) => !p.account)).toBe(true);
  });

  it("with no channels at all, a connected account is enough, and nothing at all is refused", async () => {
    const b = await business({ webShopOnly: true, connect: ["instagram"] });
    await db.delete(channels).where(eq(channels.profile_id, b.profile_id));
    expect(count(itemsOf(await proposeContentPlan(b.profile_id, { limitLlm: limitsLlm })))).toEqual(
      { instagram: 7 },
    );
    const none = await business({ webShopOnly: true });
    await db.delete(channels).where(eq(channels.profile_id, none.profile_id));
    await expect(proposeContentPlan(none.profile_id, { limitLlm: limitsLlm })).rejects.toThrow(
      /no plannable/,
    );
  });
});

describe("a note that plainly rules a platform out", () => {
  it("keeps it out of the plan, and one that says nothing of it doesn't", async () => {
    const b = await business({ webShopOnly: true });
    await owner(b.profile_id, "marketing.platforms", ["tiktok"]);
    await addNote({ profileId: b.profile_id, words: "We pack on Mondays", kind: "way" });
    const ids = async () => (await listPlaces(b.profile_id)).map((p) => p.channel_id);
    expect(await ids()).toContain("account:tiktok");
    await addNote({ profileId: b.profile_id, words: "Never on TikTok", kind: "way" });
    expect(await ids()).not.toContain("account:tiktok");
  });
});
