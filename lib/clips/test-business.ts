// A business with an owner, a viewer and an item, for the clip editor's tests.
// Only test files import this.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  clipFiles,
  clipProjects,
  contentItems,
  proposals,
  users,
} from "../../db/schema";
import { memoryMediaStore } from "../content/media";
import { bootstrapIntake } from "../intake/service";
import { createProposal } from "../proposals/service";
import { smallClipStore } from "./storage";
import type { ClipStore } from "./storage";

const ORIGIN = "https://blob.test.invalid";

/** A store in memory that grants like the real one. */
export function testStore(): ClipStore & { memory: ReturnType<typeof memoryMediaStore> } {
  const memory = memoryMediaStore(ORIGIN);
  return { ...smallClipStore(memory, ORIGIN, async () => "client-token"), memory };
}

export const scenario = {
  assumptions: [],
  base_case: { case: "base", statement: "t", profit_delta_monthly: null, formula: null },
  downside_case: { case: "downside", statement: "t", profit_delta_monthly: null, formula: null },
  upside_case: { case: "upside", statement: "t", profit_delta_monthly: null, formula: null },
  breakeven_condition: "none: a fixture",
} as never;

/** What the database asks of an item that is out. */
export const OUT = () => ({
  status: "published" as const,
  published_at: new Date().toISOString(),
  platform: "instagram",
  platform_post_id: crypto.randomUUID(),
});

export async function testBusiness() {
  const s = await bootstrapIntake({ currency: "EUR" });
  const person = async (role: "owner" | "viewer") => {
    const [u] = await db
      .insert(users)
      .values({
        account_id: s.account_id,
        email: `clips-${crypto.randomUUID().slice(0, 8)}@example.com`,
        display_name: "clips",
        role,
      })
      .returning();
    return u!;
  };
  const owner = await person("owner");
  const viewer = await person("viewer");
  const plan = await createProposal({
    profile_id: s.profile_id,
    module: "content",
    action: { kind: "content_publishing", summary: "a fixture" },
    scenario,
    reversibility: { level: "easy", if_you_change_your_mind: "undo" },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  const item = async (
    kind: "shot_list" | "post" | "video",
    more: Partial<typeof contentItems.$inferInsert> = {},
  ) => {
    const [row] = await db
      .insert(contentItems)
      .values({
        profile_id: s.profile_id,
        proposal_id: plan.id,
        kind,
        channel_label: "instagram",
        title: "Film for instagram: Autumn menu",
        body: "Film the autumn menu.",
        disclosure: "Shot list prepared with AI assistance.",
        provenance: {},
        ...(more.status === "published" ? OUT() : {}),
        ...more,
      })
      .returning();
    return row!;
  };
  return { account_id: s.account_id, profile_id: s.profile_id, owner, viewer, item };
}

export type TestBusiness = Awaited<ReturnType<typeof testBusiness>>;

export async function removeBusiness(b: { account_id: string; profile_id: string }) {
  await db.delete(clipProjects).where(eq(clipProjects.profile_id, b.profile_id));
  await db.delete(contentItems).where(eq(contentItems.profile_id, b.profile_id));
  await db.delete(proposals).where(eq(proposals.profile_id, b.profile_id));
  await db.update(accounts).set({ owner_user_id: null }).where(eq(accounts.id, b.account_id));
  await db.delete(users).where(eq(users.account_id, b.account_id));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, b.profile_id));
  await db.delete(accounts).where(eq(accounts.id, b.account_id));
}

/** A file that is ready, without reading one: for everything that isn't about reading. */
export async function readyFile(
  store: ClipStore,
  p: { profile_id: string; id: string },
  more: Partial<typeof clipFiles.$inferInsert> = {},
) {
  const at = (what: string) =>
    `renders/${p.profile_id}/${p.id}/${what}-${crypto.randomUUID().replaceAll("-", "")}.mp4`;
  const paths = { full: at("full"), small: at("small") };
  const full = await store.put(paths.full, new Uint8Array([1]), "video/mp4");
  const small = await store.put(paths.small, new Uint8Array([2]), "video/mp4");
  const [row] = await db
    .insert(clipFiles)
    .values({
      project_id: p.id,
      profile_id: p.profile_id,
      kind: "video",
      status: "ready",
      store: store.media.kind,
      pathname: at("sent"),
      content_type: "video/mp4",
      declared_bytes: 10,
      bytes: 10,
      label: "a.mp4",
      full_pathname: paths.full,
      full_url: full.url,
      full_bytes: 1,
      small_pathname: paths.small,
      small_url: small.url,
      small_bytes: 1,
      facts: { w: 1080, h: 1920, seconds: 4, has_sound: false },
      ...more,
    })
    .returning();
  return row!;
}
