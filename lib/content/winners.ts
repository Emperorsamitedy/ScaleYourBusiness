// The winner rule — which videos to build on, rework or drop (the owner,
// 2026-11-30: "now build the hook patterns and winner rule into the briefs";
// D101).
//
// Every published video is judged against the business's OWN earlier videos
// on the same platform, at the same age, never against anybody's benchmark:
//
//   · At 48 hours (day 2) and again at day 7, two figures are ranked:
//       how far it travelled — reach on Instagram, views on Facebook
//         (POST_READBACK's audience figure);
//       how much people reacted — interactions per person reached.
//   · WINNER: both in the top quarter of the earlier videos.
//   · REWORK THE BODY: it travelled (top quarter) but people didn't react:
//     keep the opening, change what follows.
//   · REWORK THE HOOK: people who saw it reacted (top quarter) but it didn't
//     travel: keep the body, change the opening.
//   · DROP THE ANGLE: at day 7, both below the median.
//   · Anything else is ordinary, and fewer than WINNER_RULE.min_baseline
//     earlier videos measured at that age is "too early" (rule 5: a gap is
//     an answer, never a guess).
//
// HW-4 (2026-12-01): where Instagram's shares are read for this video and
// for at least WINNER_RULE.min_baseline earlier ones, "how much people
// reacted" is SHARES per person reached, the strongest signal the research
// found; otherwise interactions per person reached, and the arithmetic says
// which. The three-second view rate is still not read: Meta's media
// insights don't offer it for organic Reels.
//
// The calls feed the briefs (./brief.ts): which hook patterns (./hooks.ts)
// won, and which were dropped. All arithmetic, no model.

import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, contentItems, creativeBriefs } from "../../db/schema";
import type { PostFigures } from "../execution/providers/meta";
import {
  POST_READBACK,
  audienceMetricFor,
  loadPostSnapshots,
  median,
} from "../trust/post-readback";
import { shiftDay } from "../trust/series";
import { VIDEO_PATTERN_NAMES, type VideoPattern, briefRefOf, isVideoPattern } from "./hooks";

export const WINNER_RULE = {
  /** The 48-hour read. */
  early_age_days: 2,
  /** The final read, the same age the post readback judges at. */
  final_age_days: POST_READBACK.judge_age_days,
  /** Earlier videos measured at the same age before any call is made. */
  min_baseline: 6,
  /** The most recent earlier videos a call is made against. */
  baseline_videos: 20,
  /** "Top quarter": at or above this quantile of the earlier videos. */
  strong_quantile: 0.75,
  /** A pattern is dropped from briefs after this many dropped videos and no winner. */
  drop_pattern_after: 2,
} as const;

export type VideoCall =
  "winner" | "rework_body" | "rework_hook" | "drop" | "ordinary" | "too_early";

export interface VideoFigures {
  /** Reach (Instagram) or views (Facebook). */
  audience: number | null;
  interactions: number | null;
  /** HW-4: Instagram shares to date; null when not read. */
  shares?: number | null;
}

/** Pure: linear-interpolated quantile; null for no values. */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

const perReach = (f: VideoFigures, by: "shares" | "interactions"): number | null => {
  const n = by === "shares" ? (f.shares ?? null) : f.interactions;
  return f.audience !== null && f.audience > 0 && n !== null ? n / f.audience : null;
};

const fig = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const rate = (v: number) => `${(Math.round(v * 1000) / 10).toFixed(1)}%`;

/**
 * Pure: the call on one video at one age, against earlier videos at that age.
 * `final` is the day-7 read, the only one that may drop an angle.
 */
export function judgeVideo(args: {
  figures: VideoFigures;
  baseline: readonly VideoFigures[];
  age_days: number;
  final: boolean;
  audience_word: string;
}): { call: VideoCall; arithmetic: string } {
  const { figures, baseline } = args;
  const audiences = baseline.map((b) => b.audience).filter((v): v is number => v !== null);
  if (figures.audience === null || audiences.length < WINNER_RULE.min_baseline) {
    return {
      call: "too_early",
      arithmetic: `${audiences.length} earlier video(s) measured on day ${args.age_days}: a call needs ${WINNER_RULE.min_baseline}`,
    };
  }
  const audTop = quantile(audiences, WINNER_RULE.strong_quantile)!;
  const audMid = median(audiences)!;
  // HW-4: shares per person reached when enough videos have them, else interactions.
  const shareRates = baseline
    .map((b) => perReach(b, "shares"))
    .filter((v): v is number => v !== null);
  const by =
    perReach(figures, "shares") !== null && shareRates.length >= WINNER_RULE.min_baseline
      ? "shares"
      : "interactions";
  const rates =
    by === "shares"
      ? shareRates
      : baseline.map((b) => perReach(b, "interactions")).filter((v): v is number => v !== null);
  const mine = perReach(figures, by);
  const rateKnown = mine !== null && rates.length >= WINNER_RULE.min_baseline;
  const rateTop = rateKnown ? quantile(rates, WINNER_RULE.strong_quantile)! : null;
  const rateMid = rateKnown ? median(rates)! : null;

  const travelled = figures.audience > 0 && figures.audience >= audTop;
  const reacted = rateKnown && mine! > 0 && mine! >= rateTop!;
  const parts = [
    `${args.audience_word} ${fig(figures.audience)} against a top quarter from ${fig(audTop)} and a median of ${fig(audMid)}`,
    rateKnown
      ? `${by} per person reached ${rate(mine!)} against a top quarter from ${rate(rateTop!)} and a median of ${rate(rateMid!)}`
      : "interactions per person reached not measured for enough videos",
  ];
  const arithmetic = `day ${args.age_days}, ${audiences.length} earlier videos: ${parts.join("; ")}`;

  if (travelled && reacted) return { call: "winner", arithmetic };
  if (travelled) return { call: "rework_body", arithmetic };
  if (reacted) return { call: "rework_hook", arithmetic };
  if (args.final && rateKnown && figures.audience < audMid && mine! < rateMid!) {
    return { call: "drop", arithmetic };
  }
  return { call: "ordinary", arithmetic };
}

export const CALL_WORDS: Readonly<Record<VideoCall, string>> = {
  winner: "a winner: make variants of it",
  rework_body: "it travelled but people didn't react: keep the opening, change what follows",
  rework_hook: "people who saw it reacted but it didn't travel: keep the body, change the opening",
  drop: "below your usual on both counts after a week: drop this angle",
  ordinary: "about your usual",
  too_early: "too early to call",
};

export interface VideoVerdict {
  item_id: string;
  platform: "facebook" | "instagram";
  published_at: string;
  age_days: number | null;
  call: VideoCall;
  arithmetic: string;
  pattern: VideoPattern | null;
  /** The brief's hook it was made from; null when it was made without one. */
  made_from?: { brief_id: string; hook_index: number; hook: string } | null;
}

interface PublishedVideo {
  id: string;
  platform: "facebook" | "instagram";
  post_id: string;
  published_at: string;
  provenance: unknown;
}

function figuresAt(
  snapshots: ReadonlyMap<string, PostFigures> | undefined,
  publishedAt: string,
  age: number,
  platform: "facebook" | "instagram",
): VideoFigures | null {
  const f = snapshots?.get(shiftDay(publishedAt.slice(0, 10), age));
  if (!f) return null;
  const metric = audienceMetricFor(platform);
  return { audience: f[metric], interactions: f.interactions, shares: f.shares };
}

/** Every published video's call, oldest first, with the hook pattern it opened with. */
export async function videoVerdicts(profileId: string): Promise<VideoVerdict[]> {
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return [];
  const rows = await db
    .select({
      id: contentItems.id,
      platform: contentItems.platform,
      post_id: contentItems.platform_post_id,
      published_at: contentItems.published_at,
      provenance: contentItems.provenance,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.profile_id, profileId),
        eq(contentItems.kind, "video"),
        inArray(contentItems.status, ["published", "withdrawn"]),
        inArray(contentItems.platform, ["facebook", "instagram"]),
        isNotNull(contentItems.platform_post_id),
        isNotNull(contentItems.published_at),
      ),
    );
  const videos: PublishedVideo[] = rows
    .map((r) => ({
      id: r.id,
      platform: r.platform as "facebook" | "instagram",
      post_id: r.post_id as string,
      published_at: r.published_at as string,
      provenance: r.provenance,
    }))
    .sort((a, b) => a.published_at.localeCompare(b.published_at));
  const madeFrom = await hooksOf(profileId, videos);

  const out: VideoVerdict[] = [];
  for (const platform of ["instagram", "facebook"] as const) {
    const mine = videos.filter((v) => v.platform === platform);
    if (mine.length === 0) continue;
    const snaps = await loadPostSnapshots(
      profile.account_id,
      platform,
      mine.map((v) => v.post_id),
    );
    const word = audienceMetricFor(platform) === "reach" ? "reach" : "views";
    mine.forEach((v, i) => {
      const earlier = mine.slice(0, i);
      let verdict: { call: VideoCall; arithmetic: string } | null = null;
      let age: number | null = null;
      for (const [a, final] of [
        [WINNER_RULE.final_age_days, true],
        [WINNER_RULE.early_age_days, false],
      ] as const) {
        const figures = figuresAt(snaps.get(v.post_id), v.published_at, a, platform);
        if (!figures) continue;
        const baseline = earlier
          .map((e) => figuresAt(snaps.get(e.post_id), e.published_at, a, platform))
          .filter((f): f is VideoFigures => f !== null)
          .slice(-WINNER_RULE.baseline_videos);
        verdict = judgeVideo({ figures, baseline, age_days: a, final, audience_word: word });
        age = a;
        break;
      }
      out.push({
        item_id: v.id,
        platform,
        published_at: v.published_at,
        age_days: age,
        call: verdict?.call ?? "too_early",
        arithmetic: verdict?.arithmetic ?? "not measured on day 2 or day 7 yet",
        pattern: madeFrom.get(v.id)?.pattern ?? null,
        made_from: madeFrom.get(v.id)?.made_from ?? null,
      });
    });
  }
  return out.sort((a, b) => a.published_at.localeCompare(b.published_at));
}

/** The hook each video was made from, and its pattern, from the brief its provenance names. */
async function hooksOf(
  profileId: string,
  videos: readonly PublishedVideo[],
): Promise<Map<string, Pick<VideoVerdict, "pattern" | "made_from">>> {
  const refs = new Map(
    videos
      .map((v) => [v.id, briefRefOf(v.provenance)] as const)
      .filter(
        (e): e is readonly [string, { brief_id: string; hook_index: number }] =>
          e[1] !== null && e[1].hook_index !== null,
      ),
  );
  const out = new Map<string, Pick<VideoVerdict, "pattern" | "made_from">>();
  if (refs.size === 0) return out;
  const briefs = await db
    .select({ id: creativeBriefs.id, brief: creativeBriefs.brief })
    .from(creativeBriefs)
    .where(
      and(
        eq(creativeBriefs.profile_id, profileId),
        inArray(
          creativeBriefs.id,
          [...refs.values()].map((r) => r.brief_id),
        ),
      ),
    );
  const byId = new Map(
    briefs.map((b) => [b.id, b.brief as { hooks?: { pattern?: unknown; hook?: unknown }[] }]),
  );
  for (const [item, ref] of refs) {
    const h = byId.get(ref.brief_id)?.hooks?.[ref.hook_index];
    if (!h) continue;
    out.set(item, {
      pattern: isVideoPattern(h.pattern) ? h.pattern : null,
      made_from: { ...ref, hook: typeof h.hook === "string" ? h.hook : "" },
    });
  }
  return out;
}

export interface HookLessons {
  /** Patterns with at least one winner: a brief builds on at least one of them. */
  prefer: VideoPattern[];
  /** Patterns dropped WINNER_RULE.drop_pattern_after times with no winner: briefs leave them out. */
  avoid: VideoPattern[];
  /**
   * One line per judged pattern, for the brief's sources, and (D102) one
   * comparing the trend-bridge videos with all the others: the 50/50 split.
   */
  lines: { pattern: VideoPattern | null; text: string }[];
}

/** Pure: what the calls say about each hook pattern. */
export function lessonsFrom(verdicts: readonly VideoVerdict[]): HookLessons {
  const by = new Map<VideoPattern, VideoVerdict[]>();
  for (const v of verdicts) {
    if (v.pattern === null || v.call === "too_early") continue;
    by.set(v.pattern, [...(by.get(v.pattern) ?? []), v]);
  }
  const prefer: VideoPattern[] = [];
  const avoid: VideoPattern[] = [];
  const lines: HookLessons["lines"] = [];
  for (const [pattern, list] of by) {
    const count = (c: VideoCall) => list.filter((v) => v.call === c).length;
    const winners = count("winner");
    const dropped = count("drop");
    if (winners > 0) prefer.push(pattern);
    else if (dropped >= WINNER_RULE.drop_pattern_after) avoid.push(pattern);
    const tally = [
      `${winners} winner${winners === 1 ? "" : "s"}`,
      count("rework_body") + count("rework_hook") > 0 &&
        `${count("rework_body") + count("rework_hook")} to rework`,
      dropped > 0 && `${dropped} dropped`,
    ].filter((p): p is string => typeof p === "string");
    lines.push({
      pattern,
      text: `Your videos that opened with a "${VIDEO_PATTERN_NAMES[pattern]}" hook: ${list.length} judged, ${tally.join(", ")} (each against your own earlier videos at the same age, on reach and on interactions per person reached)`,
    });
  }
  // D102: the 50/50 split, trend-bridge videos against every other judged video.
  const judged = verdicts.filter((v) => v.call !== "too_early");
  const trend = judged.filter((v) => v.pattern === "trend_bridge");
  const other = judged.filter((v) => v.pattern !== "trend_bridge");
  if (trend.length > 0 && other.length > 0) {
    const wins = (list: readonly VideoVerdict[]) => list.filter((v) => v.call === "winner").length;
    lines.push({
      pattern: null,
      text: `The split so far: ${wins(trend)} winner(s) from ${trend.length} judged trend-bridge video(s), against ${wins(other)} from ${other.length} judged other video(s)`,
    });
  }
  return { prefer, avoid, lines };
}

/** The lessons for a business's next brief. */
export async function hookLessons(profileId: string): Promise<HookLessons> {
  return lessonsFrom(await videoVerdicts(profileId));
}
