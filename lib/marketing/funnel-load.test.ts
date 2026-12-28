// What the funnel is counted from (TASKS-MARKETING M-8), against a real
// database: one source per stage, whole weeks only, a slot out when its video
// is, and nothing at all for a business that connected nothing.

import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  connections,
  contactSuppressions,
  contentItems,
  metricObservations,
  reviews,
} from "../../db/schema";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { addContact, emailHash } from "../crm/contacts";
import { bootstrapIntake } from "../intake/service";
import { createProposal } from "../proposals/service";
import { canonicalDimensions } from "../connectors/service";
import { writeField } from "../profile/field-store";
import { shiftDay } from "../trust/series";
import { FUNNEL } from "./funnel";
import { lastDay, loadFunnel, oneSource, totalOver } from "./funnel-load";
import type { MarketingPlanBody, PieceJob } from "./types";

const now = new Date("2027-01-20T09:00:00Z");
const yesterday = "2027-01-19";
const body = {
  from: "2027-01-04",
  to: "2027-01-31",
  jobs: { get_noticed: 3, build_trust: 2, ask_for_the_sale: 1 },
  channels: { value: { main: { per_week: 2 }, second: null, leave: [] }, because: [] },
  offer: null,
  funnel: { account: "running", ad: "none", because: [] },
} as unknown as MarketingPlanBody;

async function say(profileId: string, key: string, value: unknown) {
  const at = isoDateTime(now.toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: 0.8,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: null,
    }),
  );
}
const read = (b: { account_id: string; profile_id: string }) =>
  loadFunnel({ accountId: b.account_id, profileId: b.profile_id, body, running: true, now });

async function connect(
  accountId: string,
  provider: string,
  purpose: "measure" | "execute" = "measure",
) {
  const [c] = await db
    .insert(connections)
    .values({ account_id: accountId, provider, purpose })
    .returning({ id: connections.id });
  const add = (metric: string, dims: Record<string, string>, days: readonly [string, number][]) =>
    db.insert(metricObservations).values(
      days.map(([day, value]) => ({
        connection_id: c!.id,
        provider,
        metric_key: metric,
        dimensions: dims,
        dimension_key: canonicalDimensions(dims),
        period_date: day,
        value_num: String(value),
        observed_at: now.toISOString(),
      })),
    );
  return add;
}
const everyDay = (value: number): [string, number][] =>
  Array.from({ length: FUNNEL.days + 3 }, (_, i) => [shiftDay(yesterday, -i), value]);

describe("one count", () => {
  const values = new Map([
    ["2027-01-17", 2],
    ["2027-01-18", 0],
    ["2027-01-19", 3],
  ]);
  it("adds up a window whose every day was read, a day with none included", () => {
    expect(totalOver(values, { from: "2027-01-17", to: "2027-01-19" })).toBe(5);
    expect(lastDay(values, "2027-01-21")).toBe("2027-01-19");
  });
  it("is unknown when a day was never read, and stale when its last day is old", () => {
    expect(totalOver(values, { from: "2027-01-16", to: "2027-01-19" })).toBeNull();
    expect(lastDay(values, "2027-01-30")).toBeNull();
  });
  it("comes from one source, the shop on the site before the card processor", () => {
    const s = (provider: string, days: number) => ({
      connection_id: provider,
      provider,
      metric: "orders.daily",
      values: new Map(everyDay(1).slice(0, days)),
      social: new Map<string, number>(),
    });
    expect(oneSource([s("stripe", 28), s("shopify", 20)], "orders.daily")?.provider).toBe(
      "shopify",
    );
    expect(oneSource([s("stripe", 28)], "sessions.daily")).toBeNull();
  });
});

describe("the funnel of a business", () => {
  it("counts nothing for one that connected nothing, and says so", async () => {
    const b = await bootstrapIntake();
    const v = await read(b);
    expect(v.stages.map((s) => [s.count, s.why, s.out])).toEqual([
      [null, "connect", 0],
      [null, "no_site", 0],
      [null, "connect", 0],
    ]);
    expect(v).toMatchObject({ look: null, buy: null, stop: null, sources: [] });
    expect(v.next?.say).toBe("calendar");
  });

  it("reads posts, visits, orders, reviews and customers who agreed, each once", async () => {
    const b = await bootstrapIntake();
    await say(b.profile_id, "presence.website_url", "https://www.oakmug.example/shop");
    await say(b.profile_id, "positioning.proof", "Not yet");
    const p = await createProposal({
      profile_id: b.profile_id,
      module: "content",
      action: { kind: "content_plan", summary: "test", detail: { items: [] } },
      scenario: {} as never,
      reversibility: { level: "easy", if_you_change_your_mind: "test" },
      expires_at: "2027-02-20T00:00:00Z",
    });
    const item = async (
      job: PieceJob | null,
      day: string,
      over: Partial<typeof contentItems.$inferInsert> = {},
      madeFrom?: string,
    ) => {
      const [row] = await db
        .insert(contentItems)
        .values({
          profile_id: b.profile_id,
          proposal_id: p.id,
          kind: "post",
          channel_label: "Instagram",
          scheduled_for: day,
          title: "t",
          body: "b",
          disclosure: "d",
          provenance: madeFrom ? { made_from: madeFrom } : { item: { job } },
          ...over,
        })
        .returning({ id: contentItems.id });
      return row!.id;
    };
    const out = {
      status: "published",
      platform: "instagram",
      published_at: "2027-01-10T10:00:00Z",
    } as const;
    await item("get_noticed", "2027-01-10", { ...out, platform_post_id: "ig-1" });
    const slot = await item("build_trust", "2027-01-12", { kind: "shot_list" });
    await item(null, "2027-01-12", { ...out, kind: "video", platform_post_id: "ig-2" }, slot);
    await item("ask_for_the_sale", "2027-01-25");
    await item("get_noticed", "2027-03-01"); // after the plan

    const posts = await connect(b.account_id, "meta_publish", "execute");
    const dims = { platform: "instagram", platform_post_id: "ig-1" };
    // A post's readings are its total so far: the newest one counts, not the sum.
    await posts("content.views.daily", dims, [
      ["2027-01-12", 700],
      ["2027-01-18", 1_200],
    ]);
    const ga = await connect(b.account_id, "ga4");
    await ga("sessions.daily", {}, everyDay(10));
    await ga("sessions.daily", { channel_ref: "Organic Social" }, [["2027-01-15", 6]]);
    await ga("sessions.daily", { channel_ref: "Direct" }, everyDay(9));
    const shop = await connect(b.account_id, "shopify");
    await shop("orders.daily", {}, everyDay(1));
    const cards = await connect(b.account_id, "stripe");
    await cards("orders.daily", {}, everyDay(1));

    await db.insert(reviews).values({
      profile_id: b.profile_id,
      account_id: b.account_id,
      platform: "google",
      source: "google",
      read_by: "api",
      stars: 5,
      reviewed_at: "2027-01-02T00:00:00Z",
      dedupe_key: `funnel-${b.profile_id}`,
      worth_knowing: false,
      expires_at: "2028-01-01T00:00:00Z",
    });
    const yes = { status: "explicit_consent", source: "checkout checkbox" } as const;
    await addContact(b.account_id, { email: "a@example.com", consent: yes });
    await addContact(b.account_id, { email: "b@example.com", consent: yes });
    await addContact(b.account_id, {
      email: "c@example.com",
      consent: { status: "unsure", source: "import" },
    });
    await db.insert(contactSuppressions).values({
      account_id: b.account_id,
      email_hash: emailHash("b@example.com"),
      reason: "unsubscribed",
    });

    // The second post was never read: its views are unknown, so the step is not worked out.
    const some = await read(b);
    expect(some.stages[0]).toMatchObject({ count: 1_200, seen: { read: 1, posts: 2 } });
    expect(some).toMatchObject({ look: null, stop: null });
    await posts("content.views.daily", { platform: "instagram", platform_post_id: "ig-2" }, [
      ["2027-01-18", 300],
    ]);
    // Taken down again: neither out nor late.
    await item("get_noticed", "2027-01-11", {
      ...out,
      status: "withdrawn",
      platform_post_id: "ig-3",
    });

    const v = await read(b);
    expect(v.window).toEqual({ from: shiftDay(yesterday, -27), to: yesterday });
    expect(v.stages[0]!.seen).toBeNull();
    expect(v.stages[0]!.means.map((m) => m.say)).not.toContain("late");
    expect(v.stages.map((s) => [s.count, s.out, s.next])).toEqual([
      [1_500, 1, null],
      [280, 1, null],
      [28, 0, "2027-01-25"],
    ]);
    expect(v).toMatchObject({
      from_posts: 6,
      look: { through: 6, of: 1_500 },
      buy: { through: 28, of: 280 },
      stop: "look",
      sources: ["Instagram", "Google Analytics", "Shopify"],
    });
    const means = v.stages.flatMap((s) => s.means);
    expect(means.find((m) => m.say === "link")?.values).toEqual({ site: "oakmug.example" });
    expect(means.find((m) => m.say === "reviews")?.values).toEqual({ count: 1 });
    expect(means.find((m) => m.say === "email")?.values).toEqual({ count: 1 });
    expect(means.some((m) => m.say === "proofNone")).toBe(true);
  });

  it("takes a day answered without a figure for a gap, never for a zero", async () => {
    const b = await bootstrapIntake();
    await say(b.profile_id, "presence.website_url", "https://www.oakmug.example/shop");
    const ga = await connect(b.account_id, "ga4");
    await ga("sessions.daily", {}, everyDay(10));
    await db
      .update(metricObservations)
      .set({ value_num: null })
      .where(
        and(
          eq(metricObservations.period_date, "2027-01-10"),
          inArray(
            metricObservations.connection_id,
            db
              .select({ id: connections.id })
              .from(connections)
              .where(eq(connections.account_id, b.account_id)),
          ),
        ),
      );
    expect((await read(b)).stages[1]).toMatchObject({ count: null, why: "soon" });
  });

  it("reads TikTok views, and never promises a reading that can't come", async () => {
    const b = await bootstrapIntake();
    const p = await createProposal({
      profile_id: b.profile_id,
      module: "content",
      action: { kind: "content_plan", summary: "test", detail: { items: [] } },
      scenario: {} as never,
      reversibility: { level: "easy", if_you_change_your_mind: "test" },
      expires_at: "2027-02-20T00:00:00Z",
    });
    const post = (platform: "tiktok" | "instagram", id: string) =>
      db.insert(contentItems).values({
        profile_id: b.profile_id,
        proposal_id: p.id,
        kind: "post",
        channel_label: platform,
        title: "t",
        body: "b",
        disclosure: "d",
        provenance: {},
        status: "published",
        platform,
        platform_post_id: id,
        published_at: "2027-01-10T10:00:00Z",
      });
    // Published by the Instagram sign-in, whose posts nothing reads.
    await connect(b.account_id, "instagram_publish", "execute");
    await post("instagram", "ig-9");
    expect((await read(b)).stages[0]).toMatchObject({ count: null, why: "not_read" });

    const tt = await connect(b.account_id, "tiktok_publish", "execute");
    await post("tiktok", "tt-1");
    await tt("content.views.daily", { platform: "tiktok", platform_post_id: "tt-1" }, [
      ["2027-01-18", 900],
    ]);
    const v = await read(b);
    expect(v.stages[0]).toMatchObject({ count: 900, seen: { read: 1, posts: 2 } });
    expect(v.sources).toEqual(["TikTok"]);
  });

  it("never reads another business's counts", async () => {
    const other = await bootstrapIntake();
    const add = await connect(other.account_id, "ga4");
    await add("sessions.daily", {}, everyDay(50));
    const b = await bootstrapIntake();
    expect((await read(b)).stages[1]!.count).toBeNull();
    expect((await read(other)).stages[1]!.count).toBe(50 * FUNNEL.days);
  });
});
