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
// Only places the business ALREADY posts are planned onto: its sales
// channels, and the accounts it connected or named as where it markets
// (./places, TASKS-TEDI 198). Expansion to a new platform is a different
// proposal kind (channel_expansion) with its own 13.5 exposure — a
// calendar never smuggles a new platform in.

import { and, eq, gt } from "drizzle-orm";
import { db } from "../../db";
import { proposals } from "../../db/schema";
import { readCurrentField } from "../profile/field-store";
import type { HardLimit, LimitLlm } from "../proposals/hard-limits";
import { ensureHardLimits, limitCaption } from "../proposals/hard-limits";
import type { ProposalRow } from "../proposals/service";
import { createProposal } from "../proposals/service";
import { listGoals } from "./goals";
import type { ChannelView } from "./channel-kind";
import { jobInTurn, marketingGoals, videoJob } from "./jobs";
import { pieceLink, siteLink } from "./links";
import { PROOF_KEY } from "./marketing-answers";
import { offerEvidence, offerWhy } from "./offer-choice";
import { loadOfferChoice } from "./offer-choice-load";
import { ownEvidence } from "./own-posts";
import { evidenceAssumption, performanceEvidence } from "./performance";
import type { Place } from "./places";
import {
  followsLines,
  listChannels,
  listPlaces,
  nearLine,
  placesFor,
  restsOn,
  withinLimits,
} from "./places";
import { aboutWord } from "./plan-lines";
import { UNNAMED_OFFER, WHOLE_BUSINESS } from "./shown-words";
import { isOwnersAnswer } from "../core/source-ref";
import type { Tr } from "../i18n/tr";
import { englishTr } from "../i18n/tr";
import { approvedPlan } from "../marketing/running";
import type { PieceJob } from "../marketing/types";
import type { Following } from "./follow-plan";
import { followPlan, takeJob } from "./follow-plan";
import type { Assumption, ScenarioBlock } from "../diagnosis/recommendations";
import type { SimulationAttachment } from "../simulate/scenario";
import { attachSimulation } from "../simulate/scenario";
// watch.ts imports ContentError back from here; both are used only at call time, so the cycle is safe.
import { assertNotWatching } from "./watch";

export class ContentError extends Error {
  readonly status: number;
  /** The suggestion already waiting, when that is the reason: where the person can go. */
  readonly waiting: string | null;
  constructor(message: string, status = 400, waiting: string | null = null) {
    super(message);
    this.name = "ContentError";
    this.status = status;
    this.waiting = waiting;
  }
}

export type { ChannelView };
export { listChannels };

const VIDEO_PLATFORMS = new Set(["tiktok", "instagram", "youtube", "facebook"]);
/** The video platforms a publish proposal can be made for (PUBLISH_PLATFORMS, lib/content/publish.ts). */
const PUBLISHABLE_VIDEO_PLATFORMS = new Set(["tiktok", "instagram", "facebook"]);

/**
 * Pure: the channel a shot list's video is made for. One ScaleX can publish
 * to comes first, so the finished video can be offered for publishing; else
 * any video platform; else one whose own words name several of them, which is
 * filmed for and not published to until it is told apart; else null. Within
 * each, the profile's own order.
 */
export function videoChannelOf<V extends ChannelView>(views: readonly V[]): V | null {
  const video = views.filter((c) => c.platform !== null && VIDEO_PLATFORMS.has(c.platform));
  return (
    video.find((c) => PUBLISHABLE_VIDEO_PLATFORMS.has(c.platform as string)) ??
    video[0] ??
    views.find((c) => c.several?.some((p) => VIDEO_PLATFORMS.has(p))) ??
    null
  );
}

/**
 * The place a shot list's video is made for (TASKS-TEDI 198): a connected one
 * before one that isn't, and one a hard limit rules out only where there is no
 * other, so the limit is what is shown.
 */
export async function videoPlace(
  profileId: string,
  limits: readonly HardLimit[],
): Promise<Place | null> {
  const video = (await listPlaces(profileId)).filter((p) => videoChannelOf([p]) !== null);
  return videoChannelOf(withinLimits(video, limits).places);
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
  /** What a new Page's first posts are about, where no fact or job says it: who they are, how to find them. */
  about?: "intro" | "find";
  /**
   * D102: a video slot's angle. The calendar alternates them on each channel,
   * a straight demo first, so the winner rule can compare the two (the 50/50
   * split the research of 2026-12-01 advised for a new account).
   */
  angle?: VideoAngle;
  /** M-4: what the piece is for, one of three; absent on calendars made before it. */
  job?: PieceJob;
  /** M-7: the exact tagged link the piece ends on (./links); absent where none belongs. */
  link?: string;
  /** Field keys and entity ids this slot rests on. */
  evidence: string[];
}

export type VideoAngle = "demo" | "trend_bridge";

/** Pure: the angle of a channel's nth video slot in a plan (0-based): demo, trend, demo, … */
export function videoAngle(n: number): VideoAngle {
  return n % 2 === 0 ? "demo" : "trend_bridge";
}

/** Why nothing is planned, when the business's channel is in its own words and nothing on the list is near. */
export const notPlannedOn = (label: string): string =>
  `you wrote ${JSON.stringify(label)} as a channel, and I can't tell yet how to plan posts for it: say what it is closest to on the list, under that channel on your fact sheet`;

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

/** M-4: the offer the plan is about, by the rule the videos share (./offer-choice). */
async function topOffer(
  profileId: string,
  now: Date,
): Promise<{ offer_id: string; name: string; evidence: string[]; why: string } | null> {
  const choice = await loadOfferChoice(profileId, now);
  if (!choice) return null;
  const name = choice.offer.name ?? UNNAMED_OFFER;
  return {
    offer_id: choice.offer.offer_id,
    name,
    evidence: offerEvidence(choice),
    why: offerWhy(choice, name),
  };
}

/** One thing a post or an email can be about, resting on a fact the owner stated. */
interface SlotTheme {
  /** What the slot's brief says, after "A post" or "One useful email". */
  about: string;
  /** The fact it rests on; null for the offer itself, whose evidence every slot carries. */
  key: string | null;
  /** What a piece about it is for; null for the offer when it is all there is to write about. */
  job: PieceJob | null;
}

/** D110: the facts a calendar's posts and emails take turns on, in order. */
const THEME_FACTS: readonly {
  key: string;
  job: PieceJob;
  about: (words: string, what: string) => string;
}[] = [
  {
    key: PROOF_KEY,
    job: "build_trust",
    about: (w) =>
      `that shows the proof the business has: "${w}". Say it exactly as it stands. If it says there is none yet, show one real detail of the work instead`,
  },
  {
    key: "customers.main_problem_solved",
    job: "get_noticed",
    about: (w, what) =>
      `on the problem people come with: "${w}". Show it, and how ${what} solves it`,
  },
  {
    key: "customers.objections",
    job: "build_trust",
    about: (w) =>
      `that answers what makes people hesitate: "${w}". Answer it plainly, and only with what you know`,
  },
  {
    key: "operations.common_questions",
    job: "build_trust",
    about: (w) =>
      `on what customers ask most: "${w}". Answer it only with what you know, else invite them to ask`,
  },
  {
    key: "positioning.differentiator",
    job: "build_trust",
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
    if (words !== "") themes.push({ key: t.key, job: t.job, about: t.about(words, what) });
  }
  const job = themes.length > 0 ? ("ask_for_the_sale" as const) : null;
  return [...themes, { key: null, job, about: `about ${what}` }];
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
/** Who you are, what you sell, how to buy: one job each, in that order. */
const FIRST_POST_JOBS: readonly PieceJob[] = ["get_noticed", "build_trust", "ask_for_the_sale"];
const FIRST_POST_ABOUT: readonly PlannedItem["about"][] = ["intro", undefined, "find"];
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

/** The calendar waiting for an answer, or null. One past its last day no longer waits. */
export async function waitingPlan(
  profileId: string,
  now: Date = new Date(),
): Promise<string | null> {
  const waiting = await db
    .select({ id: proposals.id, action: proposals.action })
    .from(proposals)
    .where(
      and(
        eq(proposals.profile_id, profileId),
        eq(proposals.module, "content"),
        eq(proposals.status, "pending"),
        gt(proposals.expires_at, now.toISOString()),
      ),
    );
  return waiting.find((p) => isPlanAction(p.action))?.id ?? null;
}

const plannedOn = (p: Place): boolean => p.type !== null && p.type in CADENCE;

/**
 * Pure: a new Page's first posts go to its Facebook or Instagram: Facebook first, since a Page post
 * needs no picture and an Instagram one does. An account counts once it is connected.
 */
export const firstPostPlaces = (places: readonly Place[]): Place[] =>
  FIRST_POST_PLATFORMS.flatMap((platform) =>
    places.filter(
      (p) => p.platform === platform && p.type !== "direct_message" && (!p.account || p.connected),
    ),
  );

/** Pure: one place per platform. A second sales channel on a platform is the same page to post on. */
function oncePerPlatform(places: readonly Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter((p) => {
    if (p.platform === null || p.type !== "social_organic" || p.platform === "other") return true;
    if (seen.has(p.platform)) return false;
    seen.add(p.platform);
    return true;
  });
}

/** One piece of a calendar before it has a subject: where it goes, and its day from the plan's first Monday. */
export interface Spot {
  place: Place;
  offset: number;
}

/** Pure: every stop's days, week by week; a stop of several places takes them in turn. */
function spotsOf(
  stops: readonly { at: readonly Place[]; per_week?: number }[],
  weeks: number,
): Spot[] {
  const taken = stops.map(() => 0);
  const spots: Spot[] = [];
  for (let week = 0; week < weeks; week++) {
    stops.forEach(({ at, per_week }, s) => {
      const usual = CADENCE[at[0]?.type as string];
      if (!usual) return;
      for (const offset of weekOffsets(per_week === undefined ? usual : { per_week }, week))
        spots.push({ place: at[taken[s]!++ % at.length]!, offset });
    });
  }
  return spots;
}

/**
 * Pure: a calendar with no marketing plan. Each sales channel and each connected
 * account gets its usual pace. The platforms they only named share one account's
 * pace between them, however many they named, so the filming stays what one person can do.
 * `channelsOnly` is the simulator's count: one pace for each sales channel, by
 * the accounts that stand in for it where it has been told apart.
 */
export function spotsFor(
  places: readonly Place[],
  weeks: number,
  opts: { channelsOnly?: boolean } = {},
): Spot[] {
  if (opts.channelsOnly) {
    const sold = new Set(places.flatMap((p) => p.stands_in ?? (p.account ? [] : [p.channel_id])));
    return spotsOf(
      [...sold].map((id) => ({ at: placesFor(id, places) })),
      weeks,
    );
  }
  const named = places.filter((p) => p.account && !p.connected);
  const own = places.filter((p) => !named.includes(p)).map((p) => ({ at: [p] }));
  return spotsOf([...own, ...(named.length > 0 ? [{ at: named }] : [])], weeks);
}

/**
 * Pure: a calendar under the marketing plan they approved. It holds as many
 * pieces as that plan says and never more, because its pace is what they have
 * hours for. A connected account the plan had no chance to choose gets a piece a
 * week out of those, and never more than half of them go to such accounts. A
 * platform they only named gets none: no post can go out there yet.
 */
export function followedSpots(
  follow: Pick<Following, "channels">,
  places: readonly Place[],
  weeks: number,
): Spot[] {
  const stops = follow.channels.map((f) => ({
    at: placesFor(f.channel_id, places),
    per_week: f.per_week,
  }));
  const spots = spotsOf(stops, weeks);
  const beside = places.filter(
    (p) => p.account && p.connected && !stops.some((s) => s.at.includes(p)),
  );
  const shared = Math.min(Math.floor(spots.length / 2), beside.length * weeks);
  const inOrder = spots.map((_, i) => i).sort((a, b) => spots[a]!.offset - spots[b]!.offset);
  for (let k = 0; k < shared; k++) {
    const i = inOrder[Math.floor(((k + 0.5) * spots.length) / shared)]!;
    spots[i] = { ...spots[i]!, place: beside[k % beside.length]! };
  }
  return spots;
}

/**
 * Propose a content calendar. One proposal, all slots in its detail;
 * the queue renders it; approval hands it to produce (P3-16/produce.ts).
 */
export async function proposeContentPlan(
  profileId: string,
  args: PlanArgs = {},
): Promise<ProposalRow> {
  const now = args.now ?? new Date();

  // The watch blocks proposing, as for every other generator (rule 15;
  // review 2026-10-23, #21): a watched business gets no calendar yet.
  await assertNotWatching(profileId, now);
  // One calendar waiting at a time: a second "plan" (or "Propose this" on
  // the simulator, twice) is the same proposal, not a duplicate in the queue.
  const waiting = await waitingPlan(profileId, now);
  if (waiting !== null) {
    throw new ContentError(
      "a content calendar is already waiting in your queue: approve or decline that one first",
      409,
      waiting,
    );
  }

  // The simulator counted sales channels, so a calendar proposed from it holds those and no more: an
  // account only where it stands in for one of them.
  const allPlaces = (await listPlaces(profileId)).filter(
    (p) => !args.simulation || !p.account || p.stands_in !== undefined,
  );
  const placesKnown = args.firstPosts ? firstPostPlaces(allPlaces) : allPlaces.filter(plannedOn);
  if (placesKnown.length === 0 && args.firstPosts) {
    throw new ContentError(
      "no Facebook or Instagram channel on your fact sheet yet: add it where you're asked where your sales come from, then plan your first posts",
      422,
    );
  }
  const unplaced = allPlaces.find((c) => c.words !== undefined);
  if (placesKnown.length === 0 && unplaced) {
    throw new ContentError(notPlannedOn(unplaced.label), 422);
  }
  if (placesKnown.length === 0) {
    throw new ContentError(
      "no plannable channels on the profile: the calendar only plans onto channels you already run",
      422,
    );
  }
  // Rule 14: a platform a hard limit rules out is left out, and the rest is planned.
  const { limits } = await ensureHardLimits(profileId, args.limitLlm);
  const { places: channelsKnown } = withinLimits(placesKnown, limits);

  // M-4: only goals a post, a video or an email can move; with none, a piece names none.
  const stated = marketingGoals(await listGoals(profileId)).filter((g) => g.statement !== null);
  const website = await readCurrentField<unknown>(profileId, "presence.website_url");
  const site = isOwnersAnswer(website) ? siteLink(website.value) : null;
  const focus = await topOffer(profileId, now);

  // Start next Monday — a plan that starts mid-week starts ragged.
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() + ((8 - start.getUTCDay()) % 7 || 7));

  // M-2: while an approved marketing plan runs, the calendar keeps to its channels, pace, goal and
  // jobs. A new Page's first posts and a simulated calendar hold what the owner was shown instead.
  const running = args.firstPosts || args.simulation ? null : await approvedPlan(profileId, now);
  const follow =
    running &&
    followPlan(running.body, start.toISOString().slice(0, 10), args.weeks ?? 2, [
      ...new Set(channelsKnown.flatMap((c) => c.stands_in ?? (c.account ? [] : [c.channel_id]))),
    ]);
  const weeks = follow?.weeks ?? args.weeks ?? 2;
  const spots = args.firstPosts
    ? []
    : follow
      ? followedSpots(follow, channelsKnown, weeks)
      : spotsFor(args.simulation ? channelsKnown : oncePerPlatform(channelsKnown), weeks, {
          channelsOnly: args.simulation !== undefined,
        });
  const planGoal = stated.filter((g) => `goals.${g.goal_id}.statement` === follow?.goal_key);
  const goals = planGoal.length > 0 ? planGoal : stated;

  // M-7: what the shop's own figures will call this plan.
  const campaign = args.firstPosts ? "first-posts" : `calendar-${start.toISOString().slice(0, 10)}`;
  const linkFor = (job: PieceJob, channel: ChannelView) =>
    job === "ask_for_the_sale" ? pieceLink(site, channel, campaign) : null;

  const items: PlannedItem[] = [];
  for (let n = 0; args.firstPosts && n < FIRST_POSTS; n++) {
    const channel = channelsKnown[n % channelsKnown.length]!;
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + (WEEK_SLOTS[n] ?? 0));
    const goal = goals[n % Math.max(goals.length, 1)] ?? null;
    const job = FIRST_POST_JOBS[n]!;
    const about = FIRST_POST_ABOUT[n];
    const link = linkFor(job, channel);
    items.push({
      date: day.toISOString().slice(0, 10),
      channel_id: channel.channel_id,
      channel_label: channel.label,
      format: "post",
      goal_id: goal?.goal_id ?? null,
      focus: focus?.name ?? WHOLE_BUSINESS,
      brief: FIRST_POST_BRIEFS[n]!(focus?.name ?? "what you sell"),
      job,
      ...(about ? { about } : {}),
      ...(link ? { link } : {}),
      evidence: [
        ...(channel.account ? channel.evidence : [`channels.${channel.channel_id}.platform`]),
        ...(goal ? [`goals.${goal.goal_id}.statement`] : []),
        ...(focus?.evidence ?? []),
      ],
    });
  }
  const videoSlots = new Map<string, number>();
  // D110: posts and emails each take their themes in turn, so a plan doesn't repeat itself.
  const themes = args.firstPosts ? [] : await slotThemes(profileId, focus?.name ?? "the business");
  const themed = { post: 0, email: 0 };
  const themedFor = new Map<PieceJob, number>();
  /** M-8: the stages this calendar's pieces take, in the plan's order. */
  const jobsLeft = (follow ? spots : [])
    .map((_, n) => follow?.jobAt(n) ?? null)
    .filter((j): j is PieceJob => j !== null);
  /** M-2: the plan says what a piece is for, so its theme is the next one with that job. */
  const themeFor = (job: PieceJob, what: string): SlotTheme => {
    const fits = themes.filter((t) => t.key !== null && t.job === job);
    const n = themedFor.get(job) ?? 0;
    themedFor.set(job, n + 1);
    return fits[n % Math.max(fits.length, 1)] ?? { key: null, job, about: `about ${what}` };
  };
  for (const { place: channel, offset } of spots) {
    const format = CADENCE[channel.type as string]!.format;
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + offset);
    const goal = goals[items.length % Math.max(goals.length, 1)] ?? null;
    const what = focus?.name ?? "the business";
    let angle: VideoAngle | undefined;
    const planned = follow ? takeJob(jobsLeft, format === "email") : null;
    let job: PieceJob | null = planned;
    if (format === "short_video") {
      const n = videoSlots.get(channel.channel_id) ?? 0;
      videoSlots.set(channel.channel_id, n + 1);
      // A trend is there to be seen; trust and the sale are filmed as a straight demo.
      angle = planned ? (planned === "get_noticed" ? "trend_bridge" : "demo") : videoAngle(n);
      job = planned ?? videoJob(n);
    }
    const theme =
      format === "short_video"
        ? null
        : planned
          ? themeFor(planned, what)
          : (themes[themed[format] % themes.length] ?? null);
    if (format !== "short_video") {
      job = theme?.job ?? jobInTurn(themed[format]);
      themed[format]++;
    }
    const link = job && format !== "short_video" ? linkFor(job, channel) : null;
    items.push({
      date: day.toISOString().slice(0, 10),
      channel_id: channel.channel_id,
      channel_label: channel.label,
      format,
      goal_id: goal?.goal_id ?? null,
      focus: focus?.name ?? WHOLE_BUSINESS,
      brief:
        format === "email"
          ? `One useful email ${theme?.about ?? `about ${what}`}${goal ? `, serving: ${goal.statement}` : ""}.`
          : angle === "trend_bridge"
            ? `A trend-bridge video about ${what}: pick a format people already know that is rising now, and write a trend-bridge brief for it in the studio. It opens on the trend and turns into ${what}, which answers what the trend sets up. Recreate the trend with your own or AI footage, never someone else's clip.`
            : angle === "demo"
              ? planned === "build_trust"
                ? `A proof video about ${what}: one real before and after, or one question customers ask, answered on camera. Filmed for real, in the owner's voice, and only what is true.`
                : `A problem-and-demo video about ${what}: the problem in the first 2 seconds, then ${what} solving it, filmed for real, in the owner's voice.`
              : `A post ${theme?.about ?? `about ${what}`}, in the owner's voice.`,
      ...(angle ? { angle } : {}),
      ...(job ? { job } : {}),
      ...(link ? { link } : {}),
      evidence: [
        ...channel.evidence,
        ...(goal ? [`goals.${goal.goal_id}.statement`] : []),
        ...(theme?.key ? [theme.key] : []),
        ...(focus?.evidence ?? []),
      ],
    });
  }

  // Only the places a piece goes to are named, and checked against the limits for the last time.
  const used = channelsKnown.filter((c) => items.some((i) => i.channel_id === c.channel_id));
  const { verdict } = withinLimits(used, limits);

  // P3-23c: what performed before, when enough has been measured per post.
  const performed = await performanceEvidence(profileId);
  const byHand = await ownEvidence(profileId);

  // Stored in English, and said in the reader's language on every screen (lib/proposals/title-words).
  const queue = englishTr("queueWords");
  const say: Tr = (key, values) => queue(`plan.${key}`, values);
  const planScenario: ScenarioBlock = {
    assumptions: [
      ...(follow ? followsLines(follow, used) : []),
      ...used.flatMap(nearLine),
      ...(args.occasion ? [args.occasion.assumption] : []),
      ...(performed ? [evidenceAssumption(performed)] : []),
      ...(byHand ? [evidenceAssumption(byHand)] : []),
      ...restsOn(used),
      ...(focus
        ? [
            {
              statement: focus.why,
              value: null,
              source_field: focus.evidence[focus.evidence.length - 1] ?? null,
              sensitivity: "medium" as const,
            },
          ]
        : []),
    ],
    base_case: {
      case: "base",
      statement: say("case.base"),
      profit_delta_monthly: null,
      formula: null,
    },
    downside_case: {
      case: "downside",
      statement: say("case.downside"),
      profit_delta_monthly: null,
      formula: null,
    },
    upside_case: {
      case: "upside",
      statement: say("case.upside"),
      profit_delta_monthly: null,
      formula: null,
    },
    breakeven_condition: say("case.breakeven"),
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
        ...(follow && running ? { marketing_plan_id: running.id } : {}),
        ...(args.occasion ? { season: args.occasion.detail } : {}),
        manual_limits: verdict.manual.map((l) => l.quote),
        rationale: say(goals.length > 0 ? "case.why" : "case.whyNoGoal", {
          what: aboutWord(focus?.name ?? WHOLE_BUSINESS, queue),
        }),
        ...(performed ? { performance: performed } : {}),
      },
    },
    scenario: attachSimulation(planScenario, args.simulation) as never,
    reversibility: {
      level: "easy",
      if_you_change_your_mind: say("case.undo"),
    },
    expires_at: new Date(now.getTime() + 14 * 86_400_000).toISOString(),
    blocked_by_limit: verdict.verdict === "blocked" ? limitCaption(verdict.limit) : null,
  });
}
