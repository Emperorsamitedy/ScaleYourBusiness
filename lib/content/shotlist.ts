// Shot lists — Phase 3 Session C (P3-17).
//
// The system tells the owner exactly what to film, and every shot says
// WHY it earns its place — anchored to the profile's own facts (the
// offer the calendar and the videos put forward too, the channel it will run on, the goal it
// serves). Deterministic: a shot list is a checklist derived from
// evidence, not a mood board. The evidence is the offer's own figures and
// stated goals, each shot naming its source — and, once per-post
// readback has measured enough (P3-23c, lib/content/performance.ts),
// what performed before: "your three Reels out-performed your four
// photo posts 4:1", counted and divided here, never worded by a model.
// Too little measured data and the line is simply absent.

import { and, asc, eq, gt } from "drizzle-orm";
import { db } from "../../db";
import { proposals } from "../../db/schema";
import type { LimitLlm } from "../proposals/hard-limits";
import { checkHardLimits, ensureHardLimits, limitCaption } from "../proposals/hard-limits";
import type { ProposalRow } from "../proposals/service";
import { createProposal } from "../proposals/service";
import { listGoals } from "./goals";
import { ownEvidence } from "./own-posts";
import { evidenceAssumption, performanceEvidence } from "./performance";
import { videoPlace } from "./plan";
import { ContentError } from "./plan";
import { marketingGoals } from "./jobs";
import { offerEvidence as keysOf, offerWhy } from "./offer-choice";
import { approvedPlan } from "../marketing/running";
import { loadOfferChoice } from "./offer-choice-load";
import { assertNotWatching } from "./watch";

export interface Shot {
  order: number;
  shot: string;
  why: string;
  /** D110: how long it lasts in the finished video; absent on lists written before. */
  seconds?: number;
  /** Field keys this shot's reasoning rests on. */
  evidence: string[];
}

/**
 * The same shot list, still waiting for the owner's answer: asked for again,
 * that one is shown, not a copy beside it. `same` names what makes two lists
 * one (the offer; the brief's hook and its slot).
 */
export async function waitingShotList(
  profileId: string,
  summary: string,
  same: Readonly<Record<string, unknown>>,
  now: Date,
): Promise<ProposalRow | null> {
  const waiting = await db
    .select()
    .from(proposals)
    .where(
      and(
        eq(proposals.profile_id, profileId),
        eq(proposals.module, "content"),
        eq(proposals.status, "pending"),
        gt(proposals.expires_at, now.toISOString()),
      ),
    )
    .orderBy(asc(proposals.created_at));
  return (
    waiting.find((p) => {
      const action = p.action as { summary?: string; detail?: Record<string, unknown> };
      return (
        action.summary === summary &&
        Object.entries(same).every(([k, v]) => (action.detail?.[k] ?? null) === v)
      );
    }) ?? null
  );
}

/**
 * Build the shot list for the strongest offer, as a proposal. The
 * owner films; the cutting room (P3-18) does the rest.
 */
export async function proposeShotList(
  profileId: string,
  args: { now?: Date; limitLlm?: LimitLlm } = {},
): Promise<ProposalRow> {
  const now = args.now ?? new Date();
  await assertNotWatching(profileId, now);

  // M-4: the same offer the calendar and the video brief put forward (./offer-choice).
  const choice = await loadOfferChoice(profileId, now);
  if (!choice) {
    throw new ContentError("no offers on the profile: nothing to film yet", 422);
  }
  const offerId = choice.offer.offer_id;
  const offerName = choice.offer.name ?? "the flagship";
  const offerEvidence = keysOf(choice);

  const { limits } = await ensureHardLimits(profileId, args.limitLlm);
  const videoChannel = await videoPlace(profileId, limits);
  const channelLabel = videoChannel?.label ?? "your strongest video channel";
  const channelEvidence = !videoChannel
    ? []
    : videoChannel.account
      ? videoChannel.evidence
      : [`channels.${videoChannel.channel_id}.platform`];
  const summary = `A shot list for ${offerName}: 7 shots, filmed by you, cut for ${channelLabel}`;
  const waiting = await waitingShotList(
    profileId,
    summary,
    { offer_id: offerId, brief_id: null },
    now,
  );
  if (waiting) return waiting;

  const goals = marketingGoals(await listGoals(profileId)).filter((g) => g.statement !== null);
  // M-2: the approved plan's goal before the first one stated.
  const planGoal = (await approvedPlan(profileId, now))?.body.goal?.value.field_key;
  const goal = goals.find((g) => `goals.${g.goal_id}.statement` === planGoal) ?? goals[0] ?? null;
  const goalEvidence = goal ? [`goals.${goal.goal_id}.statement`] : [];

  const shots: Shot[] = [
    {
      order: 1,
      shot: `Open on ${offerName} in someone's hands, mid-use. No logo card, no intro.`,
      why: "The first second decides the scroll; the product working is the strongest opener you own.",
      evidence: offerEvidence,
    },
    {
      order: 2,
      shot: "You, to camera, one sentence: the problem this solves, in the words you used in your intake.",
      why: "It says who this is for in your own words, not a script's.",
      evidence: [...offerEvidence, ...goalEvidence],
    },
    {
      order: 3,
      shot: `Close-up detail of ${offerName}: texture, mechanism, the part a customer touches first.`,
      why: "Detail shots read as honesty; stock-looking footage reads as an ad.",
      evidence: offerEvidence,
    },
    {
      order: 4,
      shot: "Fifteen seconds of the making/doing: workshop, prep, screen, whatever the real work looks like.",
      why: "Process footage is the cheapest trust you can film, and it cannot be faked by competitors.",
      evidence: offerEvidence,
    },
    {
      order: 5,
      shot: "The before/after or the result: the state a customer is in once it worked.",
      why: goal
        ? `It shows the outcome your stated goal points at: "${goal.statement}".`
        : "Outcomes sell; features explain.",
      evidence: goalEvidence.length > 0 ? goalEvidence : offerEvidence,
    },
    {
      order: 6,
      shot: "A real customer moment if you have one: unboxing, first use, a message you were sent (with permission).",
      why: "One real reaction outperforms any script; skip it rather than stage it.",
      evidence: offerEvidence,
    },
    {
      order: 7,
      shot: "You again, one closing line: what to do next, said once, plainly.",
      why: "A single clear ask; stacked asks cancel each other.",
      evidence: channelEvidence.length > 0 ? channelEvidence : offerEvidence,
    },
  ];

  const verdict = checkHardLimits(
    limits,
    "content_publishing",
    videoChannel?.platform ? { platforms: [videoChannel.platform] } : {},
  );
  const performed = await performanceEvidence(profileId);
  const byHand = await ownEvidence(profileId);

  return createProposal({
    profile_id: profileId,
    module: "content",
    action: {
      kind: "content_publishing",
      summary,
      detail: {
        shots,
        offer_id: offerId,
        channel_label: channelLabel,
        // The video cut from this list is offered for publishing on this channel.
        channel_id: videoChannel?.channel_id ?? null,
        ...(videoChannel?.platform ? { platform: videoChannel.platform } : {}),
        manual_limits: verdict.manual.map((l) => l.quote),
        rationale:
          "Real footage first. You film these on a phone; the cutting room trims, captions and crops per platform.",
        ...(performed ? { performance: performed } : {}),
      },
    },
    scenario: {
      assumptions: [
        ...(performed ? [evidenceAssumption(performed)] : []),
        ...(byHand ? [evidenceAssumption(byHand)] : []),
        {
          statement: offerWhy(choice, offerName),
          value: null,
          source_field: offerEvidence[offerEvidence.length - 1] ?? null,
          sensitivity: "medium",
        },
      ],
      base_case: {
        case: "base",
        statement: "An afternoon of filming yields a week of honest, cuttable material.",
        profit_delta_monthly: null,
        formula: null,
      },
      downside_case: {
        case: "downside",
        statement: "The footage is unusable and the cost was the afternoon.",
        profit_delta_monthly: null,
        formula: null,
      },
      upside_case: {
        case: "upside",
        statement: "The strongest clip becomes the template the readback keeps refilling.",
        profit_delta_monthly: null,
        formula: null,
      },
      breakeven_condition: "no spend: a phone and an afternoon",
    } as never,
    reversibility: {
      level: "easy",
      if_you_change_your_mind: "It's a checklist. Film none of it and nothing has happened.",
    },
    expires_at: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
    blocked_by_limit: verdict.verdict === "blocked" ? limitCaption(verdict.limit) : null,
  });
}

/** The shot list rendered as the owner sees it in a content item. */
export function renderShotList(shots: readonly Shot[], offerName: string): string {
  const lines = [`Shot list: ${offerName}`, ""];
  for (const s of shots) {
    lines.push(`${s.order}. ${s.shot}`);
    lines.push(`   Why: ${s.why}`);
  }
  return lines.join("\n");
}
