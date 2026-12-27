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
  fieldRecords,
  goals as goalsTable,
  intakeEvents,
  modeDecisions,
  offers,
  proposals,
  users,
  utterances,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import { readFieldHistory } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import { approveProposal } from "../proposals/service";
import type { DraftLlm } from "./draft";
import { draftItem } from "./draft";
import { disclosureLabel, withDisclosure } from "./disclosure";
import { addGoal, listGoals, suggestGoalsFromReport, updateGoal } from "./goals";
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
    await db.delete(contentItems).where(inArray(contentItems.profile_id, ids));
    await db.delete(proposals).where(inArray(proposals.profile_id, ids));
    await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
    await db.delete(utterances).where(inArray(utterances.profile_id, ids));
    await db.delete(goalsTable).where(inArray(goalsTable.profile_id, ids));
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

describe("P3-14 — goals, end to end", () => {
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
