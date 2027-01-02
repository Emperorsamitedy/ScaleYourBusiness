// Drafts that still carry the label of before 2027-01-02, put right by the very
// SQL of migration 0152, and approved afterwards. What was approved stays.

import "dotenv/config";
import { readFileSync } from "node:fs";
import { desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { contentItems, decisionLog, proposals } from "../../db/schema";
import { approvedPublishHash, publishCaption } from "../execution/providers/meta";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import { approveProposal, createProposal, hashProposalPayload } from "../proposals/service";
import { mediaDisclosureLabel } from "./disclosure";
import type { ServiceBusiness } from "./posting-service-fixture";
import { cleanUpServiceBusinesses, itemRow, serviceBusiness } from "./posting-service-fixture";

const OLD = "AI-assisted edit of real footage. No AI-generated imagery.";
const NEW = mediaDisclosureLabel("video", "footage");
const WRITTEN = "Written with AI assistance.";

/** Everything in the migration after the new column, which is there already. */
const relabelDrafts = async () => {
  const [column, ...data] = readFileSync("db/migrations/0152_footage_has_ai.sql", "utf8").split(
    "--> statement-breakpoint",
  );
  expect(column).toContain("ADD COLUMN");
  expect(data).toHaveLength(1);
  await db.execute(sql.raw(data[0]!));
};

const key = process.env.ZERNIO_API_KEY;
let b: ServiceBusiness;
beforeAll(async () => {
  process.env.ZERNIO_API_KEY = FAKE_KEY;
  b = await serviceBusiness(fakePostingService(), { connect: ["instagram"] });
});
afterAll(async () => {
  if (key === undefined) delete process.env.ZERNIO_API_KEY;
  else process.env.ZERNIO_API_KEY = key;
  await cleanUpServiceBusinesses();
});

const proposalRow = async (id: string) =>
  (await db.select().from(proposals).where(eq(proposals.id, id)))[0]!;
const logOf = (id: string) =>
  db.select().from(decisionLog).where(eq(decisionLog.ref_id, id)).orderBy(desc(decisionLog.at));

/** A draft as it was stored before: the sentence in the text, the label and the media's record. */
async function oldDraft(label = OLD) {
  const made = await b.draft("instagram", { generated: false });
  await db
    .update(contentItems)
    .set({
      title: 'The  "Ősz"  soup',
      body: `Soup \\ "today",\n  only.\n\n${label}`,
      disclosure: label,
      provenance: {
        ...(made.provenance as object),
        media: { origin: "footage", source_item_id: "x", is_ai_generated: false, label },
      },
    })
    .where(eq(contentItems.id, made.id));
  return itemRow(made.id);
}
const offer = async (id: string) => (await b.propose(id)).created[0]!;
const yes = (proposalId: string) =>
  approveProposal({ proposalId, userId: b.user_id, profileId: b.profile_id });

/** An ad made from the item, tied to its text as lib/ads/adcreate does. */
const adOf = (item: Awaited<ReturnType<typeof itemRow>>) =>
  createProposal({
    profile_id: b.profile_id,
    module: "ads",
    originating_finding: `ads:run:${item.id}`,
    action: {
      kind: "paid_ads_start_or_increase",
      summary: "Run it as an ad",
      detail: {
        item_id: item.id,
        ad: {
          approved_hash: approvedPublishHash(item),
          caption: publishCaption(item),
          media: { kind: "video", url: item.media_path },
        },
      },
    },
    scenario: {} as never,
    reversibility: { level: "hard", if_you_change_your_mind: "x" },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });

describe("migration 0152 on drafts with the old label", () => {
  it("gives the draft and its open proposal today's label, and the yes still works", async () => {
    const before = await oldDraft();
    const asked = await offer(before.id);
    expect(JSON.stringify(asked.action)).toContain(OLD);

    await relabelDrafts();

    const item = await itemRow(before.id);
    expect(item).toEqual({
      ...before,
      publish_proposal_id: asked.id,
      body: before.body.replace(OLD, NEW),
      disclosure: NEW,
      provenance: {
        ...(before.provenance as object),
        media: { ...(before.provenance as { media: object }).media, label: NEW },
      },
    });
    const open = await proposalRow(asked.id);
    expect(open).toEqual({
      ...asked,
      action: JSON.parse(JSON.stringify(asked.action).replaceAll(OLD, NEW)),
    });
    expect(open.action).toMatchObject({ detail: { disclosure: NEW } });
    // The log says what the proposal says now, by the same hash the app writes.
    const log = await logOf(asked.id);
    expect(log.map((l) => l.kind)).toEqual(["proposal", "proposal"]);
    expect(log[0]!.payload_hash).toBe(
      hashProposalPayload("proposal", {
        proposal_id: open.id,
        profile_id: open.profile_id,
        status: "pending",
        detail: { action: open.action, blocked_by_limit: null },
      }),
    );

    await yes(asked.id);
    const approved = await itemRow(before.id);
    expect(approved.status).toBe("queued");
    expect(publishCaption(approved).endsWith(NEW)).toBe(true);
    expect(approved.publish_approved_sha256).toBe(approvedPublishHash(approved));

    // Run again, it finds nothing to do.
    await relabelDrafts();
    expect(await itemRow(before.id)).toEqual(approved);
    expect(await logOf(asked.id)).toHaveLength(3);
  });

  it("a post keeps what its label says of the words; an open ad stays tied to the text", async () => {
    const before = await oldDraft(`${WRITTEN} ${OLD}`);
    const ad = await adOf(before);
    await relabelDrafts();
    const item = await itemRow(before.id);
    expect(item.disclosure).toBe(mediaDisclosureLabel("post", "footage"));
    expect((await proposalRow(ad.id)).action).toMatchObject({
      detail: {
        ad: { approved_hash: approvedPublishHash(item), caption: publishCaption(item) },
      },
    });
  });

  it("leaves alone what was approved, is out, or is an approved ad", async () => {
    const waiting = await oldDraft();
    const asked = await offer(waiting.id);
    await yes(asked.id);
    const out = await oldDraft();
    await db
      .update(contentItems)
      .set({
        status: "published",
        published_at: new Date().toISOString(),
        platform: "instagram",
        platform_post_id: crypto.randomUUID(),
      })
      .where(eq(contentItems.id, out.id));
    const advertised = await oldDraft();
    const ad = await adOf(advertised);
    await yes(ad.id);

    const read = async () => [
      await itemRow(waiting.id),
      await itemRow(out.id),
      await itemRow(advertised.id),
      await proposalRow(asked.id),
      await proposalRow(ad.id),
    ];
    const before = await read();
    expect(JSON.stringify(before[0])).toContain(OLD);
    await relabelDrafts();
    expect(await read()).toEqual(before);
  });
});
