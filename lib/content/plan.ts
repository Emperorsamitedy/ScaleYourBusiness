// The content calendar — Phase 3 Session C (P3-15).
//
// A plan is a PROPOSAL like any other: it goes through the Session A
// pipeline, gets the rule-14 check, renders in the queue with its
// evidence, and drafts nothing until approved. The calendar itself is
// deterministic — which channels exist, what cadence suits each, which
// goal each slot serves — because scheduling is arithmetic over the
// profile, not taste (CLAUDE.md cost rule). The words come later
// (P3-16), per item, after the owner has said yes to the plan.
//
// Only channels the owner ALREADY runs are planned onto. Expansion to
// a new platform is a different proposal kind (channel_expansion) with
// its own 13.5 exposure — a calendar never smuggles a new platform in.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { channels, offers, proposals } from "../../db/schema";
import { readCurrentField } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import { checkHardLimits, ensureHardLimits, limitCaption } from "../proposals/hard-limits";
import type { ProposalRow } from "../proposals/service";
import { createProposal } from "../proposals/service";
import { listGoals } from "./goals";
import { evidenceAssumption, performanceEvidence } from "./performance";
import { enumCode, ownWordsIn } from "../core/enum-value";
import type { Assumption, ScenarioBlock } from "../diagnosis/recommendations";
import type { SimulationAttachment } from "../simulate/scenario";
import { attachSimulation } from "../simulate/scenario";
// watch.ts imports ContentError back from here; both are used only at call time, so the cycle is safe.
import { assertNotWatching } from "./watch";

export class ContentError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ContentError";
    this.status = status;
  }
}

export interface ChannelView {
  channel_id: string;
  type: string | null;
  platform: string | null;
  label: string;
}

export async function listChannels(profileId: string): Promise<ChannelView[]> {
  const spine = await db
    .select({ id: channels.id })
    .from(channels)
    .where(eq(channels.profile_id, profileId))
    .orderBy(channels.created_at);
  const views: ChannelView[] = [];
  const own = (f: { value: unknown } | null) => ownWordsIn(f?.value);
  for (const row of spine) {
    const type = await readCurrentField<unknown>(profileId, `channels.${row.id}.type`);
    const platform = await readCurrentField<unknown>(profileId, `channels.${row.id}.platform`);
    const t = enumCode(type?.value);
    const p = enumCode(platform?.value);
    views.push({
      channel_id: row.id,
      type: t,
      platform: p,
      label: own(platform) ?? p ?? own(type) ?? t ?? "channel",
    });
  }
  return views;
}

const VIDEO_PLATFORMS = new Set(["tiktok", "instagram", "youtube", "facebook"]);
/** The video platforms a publish proposal can be made for (PUBLISH_PLATFORMS, lib/content/publish.ts). */
const PUBLISHABLE_VIDEO_PLATFORMS = new Set(["tiktok", "instagram", "facebook"]);

/**
 * Pure: the channel a shot list's video is made for. One ScaleX can publish
 * to comes first, so the finished video can be offered for publishing; else
 * any video platform; else null. Within each, the profile's own order.
 */
export function videoChannelOf(views: readonly ChannelView[]): ChannelView | null {
  const video = views.filter((c) => c.platform !== null && VIDEO_PLATFORMS.has(c.platform));
  return (
    video.find((c) => PUBLISHABLE_VIDEO_PLATFORMS.has(c.platform as string)) ?? video[0] ?? null
  );
}

/**
 * Weekly cadence per channel type — deliberate, small, sustainable. Read by the simulator (lib/simulate).
 * `every_days` (the owner, 2026-11-30: "vids gotta get posted and tracked every 2 days") spaces a
 * channel's slots evenly from the plan's first Monday instead of on fixed weekdays; `per_week` is
 * then the average the simulator counts with (7 / every_days).
 */
export const CADENCE: Readonly<
  Record<string, { per_week: number; every_days?: number; format: PlanFormat }>
> = {
  social_organic: { per_week: 3.5, every_days: 2, format: "short_video" },
  email: { per_week: 1, format: "email" },
  website: { per_week: 1, format: "post" },
  direct_message: { per_week: 1, format: "post" },
};

export type PlanFormat = "post" | "email" | "short_video";

export interface PlannedItem {
  date: string; // YYYY-MM-DD
  channel_id: string;
  channel_label: string;
  format: PlanFormat;
  goal_id: string | null;
  focus: string;
  brief: string;
  /**
   * D102: a video slot's angle. The calendar alternates them on each channel,
   * a straight demo first, so the winner rule can compare the two (the 50/50
   * split the research of 2026-12-01 advised for a new account).
   */
  angle?: VideoAngle;
  /** Field keys and entity ids this slot rests on. */
  evidence: string[];
}

export type VideoAngle = "demo" | "trend_bridge";

/** Pure: the angle of a channel's nth video slot in a plan (0-based): demo, trend, demo, … */
export function videoAngle(n: number): VideoAngle {
  return n % 2 === 0 ? "demo" : "trend_bridge";
}

/** Offsets from the Monday start: Mon/Wed/Fri first, then Tue/Thu/Sat/Sun. */
const WEEK_SLOTS = [0, 2, 4, 1, 3, 5, 6];

/** Day offsets from the plan's first Monday that fall in this week, for one channel's cadence. */
function weekOffsets(cadence: { per_week: number; every_days?: number }, week: number): number[] {
  const first = week * 7;
  if (cadence.every_days && cadence.every_days > 0) {
    const out: number[] = [];
    for (let d = first; d < first + 7; d++) if (d % cadence.every_days === 0) out.push(d);
    return out;
  }
  return WEEK_SLOTS.slice(0, cadence.per_week).map((slot) => first + slot);
}

async function topOffer(
  profileId: string,
): Promise<{ offer_id: string; name: string; evidence: string[] } | null> {
  const spine = await db
    .select({ id: offers.id })
    .from(offers)
    .where(eq(offers.profile_id, profileId))
    .orderBy(offers.created_at);
  let best: { offer_id: string; name: string; volume: number; evidence: string[] } | null = null;
  for (const row of spine) {
    const name = await readCurrentField<string>(profileId, `offers.${row.id}.name`);
    const volume = await readCurrentField<number>(profileId, `offers.${row.id}.volume_period`);
    const label = typeof name?.value === "string" ? name.value : "the flagship";
    const v = typeof volume?.value === "number" ? volume.value : -1;
    const evidence = [
      `offers.${row.id}.name`,
      ...(v >= 0 ? [`offers.${row.id}.volume_period`] : []),
    ];
    if (!best || v > best.volume) best = { offer_id: row.id, name: label, volume: v, evidence };
  }
  return best ? { offer_id: best.offer_id, name: best.name, evidence: best.evidence } : null;
}

/** One thing a post or an email can be about, resting on a fact the owner stated. */
interface SlotTheme {
  /** What the slot's brief says, after "A post" or "One useful email". */
  about: string;
  /** The fact it rests on; null for the offer itself, whose evidence every slot carries. */
  key: string | null;
}

/** D110: the facts a calendar's posts and emails take turns on, in order. */
const THEME_FACTS: readonly { key: string; about: (words: string, what: string) => string }[] = [
  {
    key: "customers.main_problem_solved",
    about: (w, what) =>
      `on the problem people come with: "${w}". Show it, and how ${what} solves it`,
  },
  {
    key: "customers.objections",
    about: (w) =>
      `that answers what makes people hesitate: "${w}". Answer it plainly, and only with what you know`,
  },
  {
    key: "operations.common_questions",
    about: (w) =>
      `on what customers ask most: "${w}". Answer it only with what you know, else invite them to ask`,
  },
  {
    key: "positioning.differentiator",
    about: (w) => `on what makes the business different: "${w}". Show it in one real detail`,
  },
];
const THEME_WORDS_MAX = 300;

/** What the business's own answers support; a theme without one is skipped, and the offer comes last. */
async function slotThemes(profileId: string, what: string): Promise<SlotTheme[]> {
  const themes: SlotTheme[] = [];
  for (const t of THEME_FACTS) {
    const field = await readCurrentField<unknown>(profileId, t.key);
    const said = field?.status === "answered" && typeof field.value === "string" ? field.value : "";
    const words = said.replace(/\s+/g, " ").trim().slice(0, THEME_WORDS_MAX);
    if (words !== "") themes.push({ key: t.key, about: t.about(words, what) });
  }
  return [...themes, { key: null, about: `about ${what}` }];
}

export interface PlanArgs {
  weeks?: number;
  now?: Date;
  limitLlm?: LimitLlm;
  /** Feature 36: proposed from the campaign simulator — its scenario rides along. */
  simulation?: SimulationAttachment;
  /** I-46a: raised ahead of a busy stretch (./season-push) — its ref, reason and figures ride along. */
  occasion?: PlanOccasion;
  /** G-5: a new Page's first three posts, onto its Facebook or Instagram channels only. */
  firstPosts?: boolean;
}

/** G-5: how many posts the guide's first plan holds, and what each one is about. */
export const FIRST_POSTS = 3;
const FIRST_POST_PLATFORMS = ["facebook", "instagram"] as const;
const FIRST_POST_BRIEFS: readonly ((focus: string) => string)[] = [
  () =>
    "Introduce the business on its new Page: who you are, what you do, and why you started. In the owner's voice.",
  (focus) => `A post about ${focus}, in the owner's voice: what it is and who it's for.`,
  () =>
    "How to find you: where you are or how to order, and when you're open. In the owner's voice.",
];

/** Why a calendar was raised without the owner asking: one busy stretch, once (I-46a). */
export interface PlanOccasion {
  /** The proposal's originating_finding: one per stretch (a unique index holds it). */
  ref: string;
  /** Leads the summary: "Ahead of your busy weeks from 16 Nov". */
  lead: string;
  assumption: Assumption;
  detail: Record<string, unknown>;
}

/** A calendar proposal (its slots in detail.items), not a shot list or a per-item publish. */
function isPlanAction(action: unknown): boolean {
  const a = action as { kind?: unknown; detail?: { items?: unknown } } | null;
  return a?.kind === "content_publishing" && Array.isArray(a.detail?.items);
}

/**
 * Propose a content calendar. One proposal, all slots in its detail;
 * the queue renders it; approval hands it to produce (P3-16/produce.ts).
 */
export async function proposeContentPlan(
  profileId: string,
  args: PlanArgs = {},
): Promise<ProposalRow> {
  const weeks = args.weeks ?? 2;
  const now = args.now ?? new Date();

  // The watch blocks proposing, as for every other generator (rule 15;
  // review 2026-10-23, #21): a watched business gets no calendar yet.
  await assertNotWatching(profileId, now);
  // One calendar waiting at a time: a second "plan" (or "Propose this" on
  // the simulator, twice) is the same proposal, not a duplicate in the queue.
  const waiting = await db
    .select({ id: proposals.id, action: proposals.action })
    .from(proposals)
    .where(
      and(
        eq(proposals.profile_id, profileId),
        eq(proposals.module, "content"),
        eq(proposals.status, "pending"),
      ),
    );
  if (waiting.some((p) => isPlanAction(p.action))) {
    throw new ContentError(
      "a content calendar is already waiting in your queue: approve or decline that one first",
      409,
    );
  }

  const allChannels = await listChannels(profileId);
  // First posts: Facebook before Instagram, since a Page post needs no picture and an Instagram one does.
  const plannable = args.firstPosts
    ? FIRST_POST_PLATFORMS.flatMap((p) => allChannels.filter((c) => c.platform === p))
    : allChannels.filter((c) => c.type !== null && c.type in CADENCE);
  if (plannable.length === 0 && args.firstPosts) {
    throw new ContentError(
      "no Facebook or Instagram channel on your fact sheet yet: add it where you're asked where your sales come from, then plan your first posts",
      422,
    );
  }
  if (plannable.length === 0) {
    throw new ContentError(
      "no plannable channels on the profile: the calendar only plans onto channels you already run",
      422,
    );
  }

  const goals = (await listGoals(profileId)).filter((g) => g.statement !== null);
  const focus = await topOffer(profileId);

  // Start next Monday — a plan that starts mid-week starts ragged.
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() + ((8 - start.getUTCDay()) % 7 || 7));

  const items: PlannedItem[] = [];
  for (let n = 0; args.firstPosts && n < FIRST_POSTS; n++) {
    const channel = plannable[n % plannable.length]!;
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + (WEEK_SLOTS[n] ?? 0));
    const goal = goals[n % Math.max(goals.length, 1)] ?? null;
    items.push({
      date: day.toISOString().slice(0, 10),
      channel_id: channel.channel_id,
      channel_label: channel.label,
      format: "post",
      goal_id: goal?.goal_id ?? null,
      focus: focus?.name ?? "the business itself",
      brief: FIRST_POST_BRIEFS[n]!(focus?.name ?? "what you sell"),
      evidence: [
        `channels.${channel.channel_id}.platform`,
        ...(goal ? [`goals.${goal.goal_id}.statement`] : []),
        ...(focus?.evidence ?? []),
      ],
    });
  }
  const videoSlots = new Map<string, number>();
  // D110: posts and emails each take their themes in turn, so a plan doesn't repeat itself.
  const themes = args.firstPosts ? [] : await slotThemes(profileId, focus?.name ?? "the business");
  const themed = { post: 0, email: 0 };
  for (let week = 0; !args.firstPosts && week < weeks; week++) {
    for (const channel of plannable) {
      const cadence = CADENCE[channel.type as keyof typeof CADENCE];
      if (!cadence) continue;
      for (const offset of weekOffsets(cadence, week)) {
        const day = new Date(start);
        day.setUTCDate(day.getUTCDate() + offset);
        const goal = goals[items.length % Math.max(goals.length, 1)] ?? null;
        const what = focus?.name ?? "the business";
        let angle: VideoAngle | undefined;
        if (cadence.format === "short_video") {
          const n = videoSlots.get(channel.channel_id) ?? 0;
          videoSlots.set(channel.channel_id, n + 1);
          angle = videoAngle(n);
        }
        const theme =
          cadence.format === "short_video"
            ? null
            : (themes[themed[cadence.format]++ % themes.length] ?? null);
        items.push({
          date: day.toISOString().slice(0, 10),
          channel_id: channel.channel_id,
          channel_label: channel.label,
          format: cadence.format,
          goal_id: goal?.goal_id ?? null,
          focus: focus?.name ?? "the business itself",
          brief:
            cadence.format === "email"
              ? `One useful email ${theme?.about ?? `about ${what}`}, serving: ${goal?.statement ?? "the owner's stated direction"}.`
              : angle === "trend_bridge"
                ? `A trend-bridge video about ${what}: pick a format people already know that is rising now, and write a trend-bridge brief for it in the studio. It opens on the trend and turns into ${what}, which answers what the trend sets up. Recreate the trend with your own or AI footage, never someone else's clip.`
                : angle === "demo"
                  ? `A problem-and-demo video about ${what}: the problem in the first 2 seconds, then ${what} solving it, filmed for real, in the owner's voice.`
                  : `A post ${theme?.about ?? `about ${what}`}, in the owner's voice.`,
          ...(angle ? { angle } : {}),
          evidence: [
            `channels.${channel.channel_id}.type`,
            ...(goal ? [`goals.${goal.goal_id}.statement`] : []),
            ...(theme?.key ? [theme.key] : []),
            ...(focus?.evidence ?? []),
          ],
        });
      }
    }
  }

  const { limits } = await ensureHardLimits(profileId, args.limitLlm);
  const verdict = checkHardLimits(limits, "content_publishing");
  // P3-23c: what performed before, when enough has been measured per post.
  const performed = await performanceEvidence(profileId);

  const planScenario: ScenarioBlock = {
    assumptions: [
      ...(args.occasion ? [args.occasion.assumption] : []),
      ...(performed ? [evidenceAssumption(performed)] : []),
      {
        statement: `${plannable.length} plannable channel(s) on the profile`,
        value: null,
        source_field: `channels.${plannable[0]?.channel_id}.type`,
        sensitivity: "high",
      },
      ...(focus
        ? [
            {
              statement: `${focus.name} is the strongest offer on current numbers`,
              value: null,
              source_field: focus.evidence[focus.evidence.length - 1] ?? null,
              sensitivity: "medium" as const,
            },
          ]
        : []),
    ],
    base_case: {
      case: "base",
      statement: "Consistent presence on channels you already run, at a sustainable cadence.",
      profit_delta_monthly: null,
      formula: null,
    },
    downside_case: {
      case: "downside",
      statement:
        "The time spent drafting reviews is the whole cost: drafts you decline cost nothing else.",
      profit_delta_monthly: null,
      formula: null,
    },
    upside_case: {
      case: "upside",
      statement: "A working cadence the readback (Session E) can finally measure per post.",
      profit_delta_monthly: null,
      formula: null,
    },
    breakeven_condition:
      "no spend: the cost is your review time, and every draft waits for your yes",
  };

  const channelCount = new Set(items.map((i) => i.channel_id)).size;
  const what = `${weeks}-week content calendar: ${items.length} pieces across ${channelCount} channel${channelCount === 1 ? "" : "s"}`;
  const summary = args.firstPosts
    ? `Your first ${items.length} posts on your new Page, next week`
    : args.occasion
      ? `${args.occasion.lead}: a ${what}`
      : `A ${what}`;
  return createProposal({
    profile_id: profileId,
    module: "content",
    originating_finding: args.occasion?.ref ?? (args.firstPosts ? "first_posts" : null),
    action: {
      kind: "content_publishing",
      summary,
      detail: {
        items,
        ...(args.occasion ? { season: args.occasion.detail } : {}),
        manual_limits: verdict.manual.map((l) => l.quote),
        rationale: `Every slot serves a stated goal and leans on ${focus?.name ?? "the business"}; nothing publishes anywhere you don't already run.`,
        ...(performed ? { performance: performed } : {}),
      },
    },
    scenario: attachSimulation(planScenario, args.simulation) as never,
    reversibility: {
      level: "easy",
      if_you_change_your_mind: "Drafts are drafts. Delete any of them; nothing has been published.",
    },
    expires_at: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
    blocked_by_limit: verdict.verdict === "blocked" ? limitCaption(verdict.limit) : null,
  });
}
