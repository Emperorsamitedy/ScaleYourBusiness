// Session C — P3-14..17, P3-19. What must hold: goals read/write/refine
// through supersession with suggestions never auto-written; the voice
// card's every trait names its source and carries the 13.5 boundaries;
// the calendar and shot list arrive as proposals with evidence and
// draft NOTHING before approval; production puts disclosed, provenance-
// carrying items in the queue and marks the plan executed; and the
// disclosure module has no off switch — asserted against its exports.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import * as disclosureModule from "./disclosure";
import {
  accounts,
  businessProfiles,
  channels,
  contentItems,
  customerSegments,
  fieldRecords,
  goals as goalsTable,
  intakeEvents,
  marketingPlans,
  modeDecisions,
  offers,
  profileSnapshots,
  proposals,
  snapshotRecords,
  users,
  utterances,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { OWN_WORDS_RULE } from "../llm/own-words";
import { chose } from "../profile/choices.fixtures";
import { writeField } from "../profile/field-store";
import { readFieldHistory } from "../profile/field-store";
import { planInputs } from "../marketing/plan-inputs";
import type { MarketingPlanBody } from "../marketing/types";
import type { LimitLlm } from "../proposals/hard-limits";
import { approveProposal } from "../proposals/service";
import type { DraftLlm } from "./draft";
import { draftItem } from "./draft";
import { disclosureLabel, withDisclosure } from "./disclosure";
import { addGoal, listGoals, removeGoal, suggestGoalsFromReport, updateGoal } from "./goals";
import { linksIn } from "./links";
import { type MarketingAnswer, numberedAnswers } from "./marketing-answers";
import { loadOfferChoice } from "./offer-choice-load";
import type { PlannedItem } from "./plan";
import { listChannels, proposeContentPlan } from "./plan";
import { contentQueue, produceFromProposal } from "./produce";
import { proposeShotList } from "./shotlist";
import { contentWatchUntil } from "./watch";
import { buildVoiceCard, renderVoiceCard } from "./voice";
import { watchingUntil } from "../care/watch-words";

const created: { account_id: string; profile_id: string }[] = [];

async function owner(profileId: string, key: string, value: unknown) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

/** A profile with a channel, an offer, an utterance and 13.5 boundaries. */
async function business() {
  const s = await bootstrapIntake();
  created.push(s);
  const [ch] = await db
    .insert(channels)
    .values({ profile_id: s.profile_id })
    .returning({ id: channels.id });
  await owner(s.profile_id, `channels.${ch!.id}.type`, "social_organic");
  await owner(s.profile_id, `channels.${ch!.id}.platform`, "instagram");
  const [offer] = await db
    .insert(offers)
    .values({ profile_id: s.profile_id, kind: "physical" })
    .returning({ id: offers.id });
  await owner(s.profile_id, `offers.${offer!.id}.name`, "Ember Candle");
  await owner(s.profile_id, `offers.${offer!.id}.volume_period`, 120);
  await owner(s.profile_id, "identity.legal_name", "Emberworks");
  await owner(s.profile_id, "goals.owner_boundaries", "We never discount. Never sound corporate.");
  await db.insert(utterances).values({
    profile_id: s.profile_id,
    thread_id: crypto.randomUUID(),
    role: "owner",
    text: "Honestly we just make candles that smell like a real fireplace, none of that perfume-counter stuff, and people keep coming back for the same two scents.",
    at: new Date().toISOString(),
  });
  const [u] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `p3-c-${crypto.randomUUID()}@test.local`,
      display_name: "Session C owner",
      role: "owner",
    })
    .returning({ id: users.id });
  return { ...s, user_id: u!.id, channel_id: ch!.id, offer_id: offer!.id };
}

const limitsLlm: LimitLlm = async () => ({
  text: JSON.stringify({
    limits: [
      { code: "no_discounts", quote: "we never discount" },
      { code: "tone", quote: "never sound corporate" },
    ],
  }),
  calls: [],
});

const fakeDraft: DraftLlm = async ({ system }) => ({
  text: `Real fireplace, not perfume counter. The Ember Candle is back on the bench this week. [voice:${system.includes("Emberworks") ? "card" : "missing"}]`,
});

// The goals read the bank's vocabularies. CI starts with an empty database, so
// the file loads its own rather than relying on another file having run first.
beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
}, 60_000);

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length > 0) {
    const taken = (
      await db
        .select({ id: profileSnapshots.id })
        .from(profileSnapshots)
        .where(inArray(profileSnapshots.profile_id, ids))
    ).map((t) => t.id);
    await db.delete(snapshotRecords).where(inArray(snapshotRecords.snapshot_id, taken));
    await db.delete(profileSnapshots).where(inArray(profileSnapshots.id, taken));
    await db.delete(contentItems).where(inArray(contentItems.profile_id, ids));
    await db.delete(proposals).where(inArray(proposals.profile_id, ids));
    await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
    await db.delete(utterances).where(inArray(utterances.profile_id, ids));
    await db.delete(goalsTable).where(inArray(goalsTable.profile_id, ids));
    await db.delete(customerSegments).where(inArray(customerSegments.profile_id, ids));
    await db.delete(channels).where(inArray(channels.profile_id, ids));
    await db.delete(offers).where(inArray(offers.profile_id, ids));
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  }
  for (const s of created) {
    await db.delete(users).where(eq(users.account_id, s.account_id));
  }
  if (ids.length > 0) await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) {
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

// TASKS-MARKETING M-2: one approved plan steers the calendar and the offer put forward.
describe("a calendar while a marketing plan runs", () => {
  it("keeps to the plan's channels, pace, offer, goal and jobs, and only once it is approved", async () => {
    const s = await business();
    const [quiet] = await db
      .insert(channels)
      .values({ profile_id: s.profile_id })
      .returning({ id: channels.id });
    await owner(s.profile_id, `channels.${quiet!.id}.type`, "social_organic");
    await owner(s.profile_id, `channels.${quiet!.id}.platform`, "facebook");
    const [second] = await db
      .insert(offers)
      .values({ profile_id: s.profile_id, kind: "physical" })
      .returning({ id: offers.id });
    await owner(s.profile_id, `offers.${second!.id}.name`, "Cedar Candle");
    const now = new Date("2027-01-01T09:00:00Z");
    const body = {
      version: 1,
      from: "2027-01-04",
      to: "2027-01-31",
      goal: null,
      audience: null,
      offer: {
        value: { offer_id: second!.id, name: "Cedar Candle", way: "single" },
        because: [],
      },
      channels: {
        value: {
          main: { channel: s.channel_id, name: "Instagram", per_week: 3 },
          second: null,
          leave: [],
        },
        because: [],
      },
      money: null,
      jobs: { get_noticed: 6, build_trust: 4, ask_for_the_sale: 2 },
      test: null,
      missing: [],
    } as unknown as MarketingPlanBody;
    const [plan] = await db
      .insert(marketingPlans)
      .values({ account_id: s.account_id, profile_id: s.profile_id, body, basis: {} })
      .returning({ id: marketingPlans.id });
    expect((await loadOfferChoice(s.profile_id, now))?.by).not.toBe("plan");

    await db
      .update(marketingPlans)
      .set({ status: "approved", approved_at: now.toISOString(), approved_by: s.user_id })
      .where(eq(marketingPlans.id, plan!.id));
    expect(await loadOfferChoice(s.profile_id, now)).toMatchObject({
      offer: { offer_id: second!.id },
      by: "plan",
    });
    const calendar = await proposeContentPlan(s.profile_id, {
      weeks: 4,
      now,
      limitLlm: limitsLlm,
    });
    const items = (calendar.action as { detail: { items: PlannedItem[] } }).detail.items;
    expect(items).toHaveLength(12);
    expect(new Set(items.map((i) => i.channel_id))).toEqual(new Set([s.channel_id]));
    const jobs = items.map((i) => i.job);
    expect(jobs.filter((j) => j === "get_noticed")).toHaveLength(6);
    expect(jobs.filter((j) => j === "ask_for_the_sale")).toHaveLength(2);
    expect(JSON.stringify(calendar)).toContain("It follows the marketing plan you approved");
  });
});

describe("P3-14 — goals, end to end", () => {
  it("takes a goal off the list: no reader has it, and its history stays", async () => {
    const s = await business();
    const keep = await addGoal(s.profile_id, { statement: "Reach 200 candles a month" });
    const goal = await addGoal(s.profile_id, {
      statement: "Open a second shop",
      horizon: "12_months",
    });
    await removeGoal(s.profile_id, goal.goal_id);
    expect((await listGoals(s.profile_id)).map((g) => g.goal_id)).toEqual([keep.goal_id]);
    const history = await readFieldHistory<string>(s.profile_id, `goals.${goal.goal_id}.statement`);
    expect(history.map((h) => h.field.status).sort()).toEqual(["answered", "not_applicable"]);
    // Fails: taken off already, and another business's.
    await expect(removeGoal(s.profile_id, goal.goal_id)).rejects.toMatchObject({ status: 404 });
    const other = await business();
    await expect(removeGoal(other.profile_id, keep.goal_id)).rejects.toMatchObject({ status: 404 });
    // The same goal may be stated again.
    const again = await addGoal(s.profile_id, { statement: "Open a second shop" });
    expect((await listGoals(s.profile_id)).map((g) => g.goal_id)).toContain(again.goal_id);
  });

  it("adds, lists and refines a goal through supersession — history keeps the original", async () => {
    const s = await business();
    const goal = await addGoal(s.profile_id, {
      statement: "Reach 200 candles a month",
      horizon: "6_months",
      target_value: "200/month",
    });
    expect(goal.statement).toBe("Reach 200 candles a month");

    await updateGoal(s.profile_id, goal.goal_id, { statement: "Reach 250 candles a month" });
    const [listed] = (await listGoals(s.profile_id)).filter((g) => g.goal_id === goal.goal_id);
    expect(listed?.statement).toBe("Reach 250 candles a month");

    const history = await readFieldHistory<string>(s.profile_id, `goals.${goal.goal_id}.statement`);
    expect(history).toHaveLength(2);
    expect(history[0]?.field.value).toBe("Reach 200 candles a month");
    expect(history[0]?.superseded_at).not.toBeNull();
  });

  it("refuses an empty statement and an off-vocabulary horizon", async () => {
    const s = await business();
    await expect(addGoal(s.profile_id, { statement: "  " })).rejects.toThrow(/statement/);
    await expect(addGoal(s.profile_id, { statement: "Grow", horizon: "someday" })).rejects.toThrow(
      /horizon must be one of/,
    );
  });

  it("suggestions come from the report and are never auto-written", async () => {
    const s = await business();
    expect(await suggestGoalsFromReport(s.profile_id)).toEqual([]); // no report, no invention
    expect(await listGoals(s.profile_id)).toHaveLength(0);
  });
});

// TASKS-TEDI 187: answers in the owner's own words, all the way to the calendar.
describe("own words, end to end", () => {
  const put = async (profileId: string, facts: ReturnType<typeof chose>) => {
    for (const [key, fact] of Object.entries(facts)) {
      const at = isoDateTime(new Date().toISOString());
      const made = {
        ...fact,
        id: fieldId(key),
        confidence: confidence(0.5),
        observed_at: at,
        recorded_at: at,
      } as Parameters<typeof createField<unknown>>[0];
      await writeField(profileId, createField<unknown>(made));
    }
  };

  it("plans a channel like its nearest under its own name, and says what it took it for", async () => {
    const s = await business();
    const type = `channels.${s.channel_id}.type`;
    await owner(s.profile_id, `channels.${s.channel_id}.platform`, {
      code: "other",
      label_raw: "Telegram",
    });
    await put(s.profile_id, chose(type, "my Telegram group", "social_organic"));
    const plan = await proposeContentPlan(s.profile_id, { weeks: 2, limitLlm: limitsLlm });
    const text = JSON.stringify(plan);
    expect(text).toContain("my Telegram group");
    const items = (plan.action as { detail: { items: PlannedItem[] } }).detail.items;
    expect(items.length).toBeGreaterThan(0);

    // A picked one is planned with no such line, and one near nothing isn't planned at all.
    const picked = await business();
    const plain = await proposeContentPlan(picked.profile_id, { weeks: 2, limitLlm: limitsLlm });
    expect(JSON.stringify(plain)).not.toContain("nearest");
    const none = await business();
    await put(none.profile_id, chose(`channels.${none.channel_id}.type`, "church fairs"));
    await owner(none.profile_id, `channels.${none.channel_id}.platform`, { code: "other" });
    await expect(
      proposeContentPlan(none.profile_id, { weeks: 2, limitLlm: limitsLlm }),
    ).rejects.toThrow("church fairs");
  });

  it("shows a goal's own words, and files it only under an area of the same kind", async () => {
    const s = await business();
    const same = await addGoal(s.profile_id, { statement: "Be known in town" });
    const loose = await addGoal(s.profile_id, { statement: "Win the village prize" });
    await put(
      s.profile_id,
      chose(`goals.${same.goal_id}.area`, "being known", "improve_marketing"),
    );
    await put(
      s.profile_id,
      chose(`goals.${loose.goal_id}.area`, "the prize", "increase_revenue", { says: "loosely" }),
    );
    await put(s.profile_id, chose(`goals.${same.goal_id}.horizon`, "by Easter", "3_months"));
    const [a, b] = await listGoals(s.profile_id);
    expect(a).toMatchObject({
      area: "improve_marketing",
      area_words: "being known",
      horizon: "by Easter",
    });
    expect(b).toMatchObject({ area: null, area_words: "the prize" });
  });

  it("reaches the marketing plan: the group, its rhythm, the channel, the offer and the pace", async () => {
    const s = await business();
    const [g] = await db
      .insert(customerSegments)
      .values({ profile_id: s.profile_id })
      .returning({ id: customerSegments.id });
    await owner(s.profile_id, `customers.${g!.id}.name`, "Regulars");
    const before = await planInputs(s.profile_id);
    expect(before.segments[0]?.frequency).toBeNull();
    expect(before.offers[0]).not.toHaveProperty("sale_words");
    expect(before).toMatchObject({ holds_back: null, markets_on_words: null, posts_now: null });

    await put(s.profile_id, {
      ...chose(`customers.${g!.id}.purchase_frequency`, "every 6 weeks", "monthly"),
      ...chose(`offers.${s.offer_id}.lifecycle`, "stopped, last ones", "discontinued"),
      ...chose(`channels.${s.channel_id}.platform`, "Insta reels", "tiktok"),
      ...chose("marketing.content_frequency", "twice a week", "weekly"),
      ...chose("goals.growth_blocker", "I'm fully booked", "no_time"),
      ...chose("customers.type", "mostly schools"),
    });
    await owner(s.profile_id, "marketing.platforms", [{ code: "other", label_raw: "Nextdoor" }]);
    const now = await planInputs(s.profile_id);
    expect(now.segments[0]).toMatchObject({
      text: "Regulars",
      frequency: { value: "every 6 weeks" },
    });
    expect(now.offers[0]).toMatchObject({
      lifecycle: "discontinued",
      sale_words: "stopped, last ones",
    });
    expect(now.channels[0]).toMatchObject({ name: "Insta reels", platform: "instagram" });
    expect(now.channels[0]?.near).toBeNull();
    expect(now.typical_customer?.value).toBe("mostly schools");
    expect(now).toMatchObject({
      posts_now: "twice a week",
      markets_on_words: "Nextdoor",
      holds_back: { value: "I'm fully booked" },
    });
  });

  it("tells every writer who buys and how it should feel, in the owner's words", async () => {
    const s = await business();
    await owner(s.profile_id, "customers.demographics", "busy people with old dogs");
    await owner(s.profile_id, "marketing.brand.desired_feeling", "calm and a bit funny");
    const told = renderVoiceCard(await buildVoiceCard(s.profile_id, limitsLlm));
    expect(told).toContain('"busy people with old dogs"');
    expect(told).toContain('"calm and a bit funny"');
    expect(told).toContain(OWN_WORDS_RULE);
    const plain = await business();
    const card = renderVoiceCard(await buildVoiceCard(plain.profile_id, limitsLlm));
    expect(card).not.toContain(OWN_WORDS_RULE);
  });
});

describe("P3-16 — the voice card", () => {
  it("every trait names its source, exemplars are the owner's words, boundaries ride along", async () => {
    const s = await business();
    const card = await buildVoiceCard(s.profile_id, limitsLlm);
    expect(card.traits.some((t) => t.source === "identity.legal_name")).toBe(true);
    for (const t of card.traits) expect(t.source).not.toBe("");
    expect(card.exemplars[0]?.text).toContain("real fireplace");
    expect(card.exemplars[0]?.source).toMatch(/^utterance:/);
    expect(card.boundaries).toContain("never sound corporate");
    const rendered = renderVoiceCard(card);
    expect(rendered).toContain("never cross these");
  });
});

describe("P3-19 — disclosure with no off switch", () => {
  it("labels every kind, applies idempotently, and the module exports no disable", () => {
    expect(disclosureLabel("video")).toContain("No AI-generated imagery");
    const once = withDisclosure("post", "A fine post.");
    expect(once).toContain("Written with AI assistance.");
    expect(withDisclosure("post", once)).toBe(once); // no stacking
    // The absence of an off switch, asserted: nothing exported looks like one.
    for (const name of Object.keys(disclosureModule)) {
      expect(name).not.toMatch(/disable|skip|opt|without|raw/i);
    }
  });
});

describe("P3-15 — the calendar proposal", () => {
  it("plans only onto existing channels, carries evidence, drafts nothing before approval", async () => {
    const s = await business();
    await addGoal(s.profile_id, { statement: "Reach 200 candles a month" });
    const proposal = await proposeContentPlan(s.profile_id, {
      weeks: 2,
      now: new Date("2026-09-22T10:00:00Z"),
      limitLlm: limitsLlm,
    });
    expect(proposal.status).toBe("pending");
    const detail = (
      proposal.action as {
        detail: { items: { date: string; evidence: string[] }[]; manual_limits: string[] };
      }
    ).detail;
    expect(detail.items).toHaveLength(7); // one social channel, every 2 days over 2 wks
    expect(detail.items.map((i: { date: string }) => i.date).slice(0, 5)).toEqual([
      "2026-09-28",
      "2026-09-30",
      "2026-10-02",
      "2026-10-04",
      "2026-10-06",
    ]);
    expect(detail.items[0]?.date).toBe("2026-09-28"); // the next Monday itself — first slot IS Monday
    for (const item of detail.items) expect(item.evidence.length).toBeGreaterThan(0);
    expect(detail.manual_limits).toContain("never sound corporate");
    expect(await contentQueue(s.profile_id)).toHaveLength(0); // nothing drafted yet
  });

  it("D110: takes turns on what the owner's answers support, so no two posts or emails are the same", async () => {
    const s = await business();
    for (const type of ["website", "email"]) {
      const [ch] = await db
        .insert(channels)
        .values({ profile_id: s.profile_id })
        .returning({ id: channels.id });
      await owner(s.profile_id, `channels.${ch!.id}.type`, type);
    }
    type Item = { format: string; brief: string; evidence: string[] };
    const written = async () => {
      const p = await proposeContentPlan(s.profile_id, { weeks: 2, limitLlm: limitsLlm });
      await db.delete(proposals).where(eq(proposals.id, p.id));
      return (p.action as { detail: { items: Item[] } }).detail.items.filter(
        (i) => i.format !== "short_video",
      );
    };
    // With no such fact, today's sentence stays, on every slot.
    const plain = await written();
    expect(plain).toHaveLength(4);
    expect(new Set(plain.filter((i) => i.format === "post").map((i) => i.brief))).toEqual(
      new Set(["A post about Ember Candle, in the owner's voice."]),
    );

    await owner(s.profile_id, "customers.main_problem_solved", "The flat smells of the dog.");
    await owner(s.profile_id, "customers.objections", "They think candles give headaches.");
    await owner(s.profile_id, "positioning.differentiator", "We smoke the wax over real logs.");
    const items = await written();
    expect(new Set(items.map((i) => i.brief)).size).toBe(4);
    const problem = items.find((i) => i.brief.includes("The flat smells of the dog."))!;
    expect(problem.evidence).toContain("customers.main_problem_solved");
    expect(items.find((i) => i.brief.includes("headaches"))!.evidence).toContain(
      "customers.objections",
    );
  });

  type Slot = {
    format: string;
    goal_id: string | null;
    focus: string;
    brief: string;
    job?: string;
    link?: string;
    channel_label: string;
    evidence: string[];
  };
  const slotsOf = (p: { action: unknown }) =>
    (p.action as { detail: { items: Slot[] } }).detail.items;
  const channel = async (profileId: string, type: string, platform?: string) => {
    const [ch] = await db
      .insert(channels)
      .values({ profile_id: profileId })
      .returning({ id: channels.id });
    await owner(profileId, `channels.${ch!.id}.type`, type);
    if (platform) await owner(profileId, `channels.${ch!.id}.platform`, platform);
    return ch!.id;
  };

  it("M-4: is about the offer that earns the most, as the shot list is", async () => {
    const s = await business(); // the candle: 120 a month, its cost unknown
    const [lamp] = await db
      .insert(offers)
      .values({ profile_id: s.profile_id, kind: "physical" })
      .returning({ id: offers.id });
    await owner(s.profile_id, `offers.${lamp!.id}.name`, "Ash Lamp");
    await owner(s.profile_id, `offers.${lamp!.id}.price`, { amount_minor: 9000, currency: "EUR" });
    await owner(s.profile_id, `offers.${lamp!.id}.cost_to_deliver`, {
      amount_minor: 4000,
      currency: "EUR",
    });
    await owner(s.profile_id, `offers.${lamp!.id}.volume_period`, 20);
    const plan = await proposeContentPlan(s.profile_id, { weeks: 1, limitLlm: limitsLlm });
    expect(new Set(slotsOf(plan).map((i) => i.focus))).toEqual(new Set(["Ash Lamp"]));
    expect(slotsOf(plan)[0]!.evidence).toContain(`offers.${lamp!.id}.cost_to_deliver`);
    // The named best seller can't be compared (no cost), so it isn't passed over.
    await owner(s.profile_id, "offers.best_seller_id", { code: s.offer_id });
    const shots = await proposeShotList(s.profile_id, { limitLlm: limitsLlm });
    expect((shots.action as { summary: string }).summary).toContain("Ember Candle");
  });

  it("M-4: a goal marketing can't move is attached to nothing; one it can is", async () => {
    const s = await business();
    await addGoal(s.profile_id, { statement: "Cut supplier costs", area: "reduce_costs" });
    const none = await proposeContentPlan(s.profile_id, { weeks: 1, limitLlm: limitsLlm });
    expect(slotsOf(none).every((i) => i.goal_id === null)).toBe(true);
    await db.delete(proposals).where(eq(proposals.id, none.id));
    const sell = await addGoal(s.profile_id, {
      statement: "Reach 200 candles a month",
      area: "increase_revenue",
    });
    const plan = await proposeContentPlan(s.profile_id, { weeks: 1, limitLlm: limitsLlm });
    expect(slotsOf(plan).every((i) => i.goal_id === sell.goal_id)).toBe(true);
  });

  it("M-4, M-7: gives every piece a job, uses the proof first, and links only where the sale is asked for", async () => {
    const s = await business();
    await channel(s.profile_id, "email");
    await channel(s.profile_id, "direct_message", "whatsapp");
    await owner(s.profile_id, "positioning.proof", "400 five-star reviews on Google");
    await owner(s.profile_id, "presence.website_url", "emberworks.example");
    const plan = await proposeContentPlan(s.profile_id, {
      weeks: 2,
      now: new Date("2026-09-22T10:00:00Z"),
      limitLlm: limitsLlm,
    });
    const items = slotsOf(plan);
    for (const i of items)
      expect(["get_noticed", "build_trust", "ask_for_the_sale"]).toContain(i.job);
    const emails = items.filter((i) => i.format === "email");
    expect(emails[0]).toMatchObject({ job: "build_trust" });
    expect(emails[0]!.brief).toContain("400 five-star reviews on Google");
    expect(emails[0]!.evidence).toContain("positioning.proof");
    expect(emails[0]!.link).toBeUndefined();
    expect(emails[1]).toMatchObject({
      job: "ask_for_the_sale",
      link: "https://emberworks.example?utm_source=email&utm_medium=email&utm_campaign=calendar-2026-09-28",
    });
    expect(items.filter((i) => i.format === "short_video" && i.link)).toEqual([]);
  });

  it("a profile with no plannable channels is a 422, not an invented calendar", async () => {
    const bare = await bootstrapIntake();
    created.push(bare);
    await expect(proposeContentPlan(bare.profile_id, { limitLlm: limitsLlm })).rejects.toThrow(
      /no plannable channels/,
    );
  });
});

describe("G-5 — a new Page's first three posts", () => {
  it("is one proposal of three posts next week on the Facebook or Instagram channel, drafting nothing", async () => {
    const s = await business();
    const proposal = await proposeContentPlan(s.profile_id, {
      firstPosts: true,
      now: new Date("2026-09-22T10:00:00Z"),
      limitLlm: limitsLlm,
    });
    expect(proposal.status).toBe("pending");
    expect(proposal.originating_finding).toBe("first_posts");
    const action = proposal.action as {
      summary: string;
      detail: {
        items: {
          date: string;
          format: string;
          channel_id: string;
          brief: string;
          evidence: string[];
        }[];
      };
    };
    expect(action.summary).toBe("Your first 3 posts on your new Page, next week");
    expect(action.detail.items.map((i) => i.date)).toEqual([
      "2026-09-28",
      "2026-09-30",
      "2026-10-02",
    ]);
    for (const item of action.detail.items) {
      expect(item.format).toBe("post");
      expect(item.channel_id).toBe(s.channel_id);
      expect(item.evidence).toContain(`channels.${s.channel_id}.platform`);
    }
    expect(action.detail.items[1]!.brief).toContain("Ember Candle");
    expect(await contentQueue(s.profile_id)).toHaveLength(0);
  });

  it("puts Facebook first and never plans onto a channel that isn't Facebook or Instagram", async () => {
    const s = await business();
    const [web] = await db
      .insert(channels)
      .values({ profile_id: s.profile_id })
      .returning({ id: channels.id });
    await owner(s.profile_id, `channels.${web!.id}.type`, "website");
    const [fb] = await db
      .insert(channels)
      .values({ profile_id: s.profile_id })
      .returning({ id: channels.id });
    await owner(s.profile_id, `channels.${fb!.id}.type`, "social_organic");
    await owner(s.profile_id, `channels.${fb!.id}.platform`, "facebook");
    const proposal = await proposeContentPlan(s.profile_id, {
      firstPosts: true,
      limitLlm: limitsLlm,
    });
    const items = (proposal.action as { detail: { items: { channel_id: string }[] } }).detail.items;
    expect(items.map((i) => i.channel_id)).toEqual([fb!.id, s.channel_id, fb!.id]);
  });

  it("refuses with a 422 when the fact sheet has no Facebook or Instagram channel", async () => {
    const bare = await bootstrapIntake();
    created.push(bare);
    const [web] = await db
      .insert(channels)
      .values({ profile_id: bare.profile_id })
      .returning({ id: channels.id });
    await owner(bare.profile_id, `channels.${web!.id}.type`, "website");
    await expect(
      proposeContentPlan(bare.profile_id, { firstPosts: true, limitLlm: limitsLlm }),
    ).rejects.toMatchObject({
      status: 422,
      message: expect.stringMatching(/no Facebook or Instagram/),
    });
  });

  it("is one waiting plan at a time, like any calendar", async () => {
    const s = await business();
    await proposeContentPlan(s.profile_id, { firstPosts: true, limitLlm: limitsLlm });
    await expect(
      proposeContentPlan(s.profile_id, { firstPosts: true, limitLlm: limitsLlm }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("P3-17 — the shot list proposal", () => {
  it("targets the strongest offer with evidence, and every shot says why", async () => {
    const s = await business();
    const proposal = await proposeShotList(s.profile_id, { limitLlm: limitsLlm });
    const detail = (
      proposal.action as { detail: { shots: { shot: string; why: string; evidence: string[] }[] } }
    ).detail;
    expect(detail.shots).toHaveLength(7);
    for (const shot of detail.shots) {
      expect(shot.why.length).toBeGreaterThan(10);
      expect(shot.evidence.length).toBeGreaterThan(0);
    }
    expect((proposal.action as { summary: string }).summary).toContain("Ember Candle");
  });

  it("asked for again, the one still waiting is shown, not a copy beside it", async () => {
    const s = await business();
    const first = await proposeShotList(s.profile_id, { limitLlm: limitsLlm });
    const again = await proposeShotList(s.profile_id, { limitLlm: limitsLlm });
    expect(again.id).toBe(first.id);
    // Run out of time: a new one may be asked for.
    const later = new Date(Date.now() + 15 * 86_400_000);
    const next = await proposeShotList(s.profile_id, { limitLlm: limitsLlm, now: later });
    expect(next.id).not.toBe(first.id);
  });
});

describe("Session C — production from an approved plan", () => {
  it("approved plan → disclosed items with goals and provenance; proposal flips to executed", async () => {
    const s = await business();
    const goal = await addGoal(s.profile_id, { statement: "Reach 200 candles a month" });
    // A live clock here, not the pinned one above: this plan gets APPROVED,
    // and approval checks expiry against real time — a pinned date put this
    // proposal past its 14-day expiry on 2026-10-06 and the test fell over
    // by itself. Nothing below asserts a calendar date.
    const proposal = await proposeContentPlan(s.profile_id, {
      weeks: 1,
      limitLlm: limitsLlm,
    });

    // Before approval: refuses.
    await expect(
      produceFromProposal(proposal.id, { draftLlm: fakeDraft, limitLlm: limitsLlm }),
    ).rejects.toThrow(/only an approved proposal/);

    await approveProposal({ proposalId: proposal.id, userId: s.user_id });
    const { items } = await produceFromProposal(proposal.id, {
      draftLlm: fakeDraft,
      limitLlm: limitsLlm,
    });
    expect(items).toHaveLength(4); // 1 wk, every 2 days → shot lists (short_video)
    for (const item of items) {
      expect(item.disclosure).not.toBe("");
      expect(item.goal_id).toBe(goal.goal_id);
      expect(item.provenance).toBeTruthy();
      expect(item.body).toMatch(/AI assistance/);
    }
    const [prop] = await db.select().from(proposals).where(eq(proposals.id, proposal.id));
    expect(prop?.status).toBe("executed");
    expect(await contentQueue(s.profile_id)).toHaveLength(4);
  });

  it("drafted posts speak from the voice card and end disclosed", async () => {
    const s = await business();
    const card = await buildVoiceCard(s.profile_id, limitsLlm);
    const result = await draftItem({
      card,
      item: {
        date: "2026-09-28",
        channel_id: s.channel_id,
        channel_label: "instagram",
        format: "post",
        goal_id: null,
        focus: "Ember Candle",
        brief: "A post about the Ember Candle.",
        evidence: [],
      },
      kind: "post",
      accountId: s.account_id,
      language: "en",
      llm: fakeDraft,
    });
    expect(result.body).toContain("[voice:card]"); // the card reached the prompt
    expect(result.body.trimEnd()).toMatch(/Written with AI assistance\.$/);
    expect(result.provenance.voice_card.boundaries).toContain("never sound corporate");
  });
});

describe("M-4, M-7 — what a draft is given, and the link it ends on", () => {
  const draftWith = async (over: Partial<PlannedItem>, answers: MarketingAnswer[] = []) => {
    let prompt = "";
    let brief = "";
    const result = await draftItem({
      card: { traits: [], exemplars: [], boundaries: [] },
      item: {
        date: "2026-09-28",
        channel_id: "c",
        channel_label: "facebook",
        format: "post",
        goal_id: null,
        focus: "Ember Candle",
        brief: "A post about the Ember Candle.",
        evidence: [],
        ...over,
      },
      kind: "post",
      accountId: "a",
      language: "en",
      answers,
      llm: async ({ system, user }) => {
        prompt = system;
        brief = user;
        return { text: "The kiln is lit." };
      },
    });
    return { result, prompt, brief };
  };
  const LINK =
    "https://ember.example?utm_source=facebook&utm_medium=social&utm_campaign=first-posts";

  it("the owner's answers reach the prompt numbered, and the record names them", async () => {
    const answers = numberedAnswers([
      { key: "marketing.past_ad_result", text: "No orders came" },
      { key: "positioning.proof", text: "400 reviews" },
    ]);
    const { result, prompt } = await draftWith({}, answers);
    expect(prompt).toContain("[F1] What the business can show as proof: 400 reviews");
    expect(result.provenance.answers).toEqual([
      { id: "F1", key: "positioning.proof" },
      { id: "F2", key: "marketing.past_ad_result" },
    ]);
  });

  it("the body carries exactly the planned link, before the disclosure", async () => {
    const { result, brief } = await draftWith({ job: "ask_for_the_sale", link: LINK });
    expect(result.body).toMatch(/^The kiln is lit\.\n\nhttps:/);
    expect(linksIn(result.body)).toEqual([LINK]);
    expect(result.body.trimEnd()).toMatch(/Written with AI assistance\.$/);
    expect(brief).toContain("ask for the sale");
  });

  it("with no answers, no job and no link, nothing is added", async () => {
    const { result, prompt, brief } = await draftWith({});
    expect(prompt).not.toMatch(/FACTS the owner gave|BACKGROUND/);
    expect(brief).not.toContain("Its job is");
    expect(linksIn(result.body)).toEqual([]);
    expect(result.provenance.answers).toBeUndefined();
  });
});

describe("vocabulary fields read the intake's answer shape", () => {
  it("lists a channel and a goal whose single-selects the intake stored as {code}", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    const [ch] = await db
      .insert(channels)
      .values({ profile_id: s.profile_id })
      .returning({ id: channels.id });
    await owner(s.profile_id, `channels.${ch!.id}.type`, { code: "email" });
    await owner(s.profile_id, `channels.${ch!.id}.platform`, { code: "mailchimp" });
    const [channel] = await listChannels(s.profile_id);
    expect(channel).toMatchObject({ type: "email", platform: "mailchimp", label: "mailchimp" });

    const [g] = await db
      .insert(goalsTable)
      .values({ profile_id: s.profile_id })
      .returning({ id: goalsTable.id });
    await owner(s.profile_id, `goals.${g!.id}.statement`, "Grow repeat orders");
    await owner(s.profile_id, `goals.${g!.id}.horizon`, { code: "6_months" });
    const [goal] = await listGoals(s.profile_id);
    expect(goal).toMatchObject({ statement: "Grow repeat orders", horizon: "6_months" });
  });
});

// Rule 15 (P3-36): nothing is proposed during the watch, whoever asks — the
// calendar and the shot list alike, and the screen is told the end date.
describe("the watch holds every content proposal", () => {
  async function watched(weeks: number) {
    const s = await business();
    await db.insert(modeDecisions).values({
      profile_id: s.profile_id,
      mode: "watching",
      watch_weeks: weeks,
      inputs: {},
      reasoning: "fixture",
      confidence: "0.800",
      review_at: new Date(Date.now() + 60 * 86_400_000).toISOString(),
    });
    return s;
  }

  it("refuses a calendar and a shot list while watching, and names the end day", async () => {
    const s = await watched(6);
    const until = await contentWatchUntil(s.profile_id);
    expect(until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(proposeContentPlan(s.profile_id, { limitLlm: limitsLlm })).rejects.toThrow(
      watchingUntil(until!),
    );
    await expect(proposeShotList(s.profile_id, { limitLlm: limitsLlm })).rejects.toThrow(
      /I'm watching until/,
    );
    const made = await db.select().from(proposals).where(eq(proposals.profile_id, s.profile_id));
    expect(made).toHaveLength(0);
  });

  it("proposes once the watch is over, and reports no end day", async () => {
    const s = await watched(6);
    // Well past any watch start plus six weeks.
    const later = new Date(Date.now() + 26 * 7 * 86_400_000);
    expect(await contentWatchUntil(s.profile_id, later)).toBeNull();
    const shot = await proposeShotList(s.profile_id, { limitLlm: limitsLlm, now: later });
    expect(shot.status).toBe("pending");
  });

  it("a marked test store proposes during the watch, and still waits for a yes (TS-4)", async () => {
    const s = await watched(6);
    await db
      .update(businessProfiles)
      .set({ test_store_since: new Date().toISOString() })
      .where(eq(businessProfiles.id, s.profile_id));
    expect(await contentWatchUntil(s.profile_id)).toBeNull();
    const shot = await proposeShotList(s.profile_id, { limitLlm: limitsLlm });
    expect(shot.status).toBe("pending");
  });
});
