// What the posts a business made by hand say — TASKS-TEDI 189.
//
// A post made before ScaleX was connected has only its total of today, so it is
// never compared at an age. Settled posts (SETTLED.min_age_days old) are
// compared with each other alone, on the same platform, on those totals:
// arithmetic (./performance, settledComparison), no model.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles } from "../../db/schema";
import type { PostFigures } from "../execution/providers/meta";
import type { OwnPost } from "../social/own-posts";
import { ownPostsOf } from "../social/own-posts";
import { loadPostSnapshots, median } from "../trust/post-readback";
import type { LessonPlatform, PostLesson } from "./lessons";
import type { OwnEvidence, PostFormat, SettledPost } from "./performance";
import { SETTLED, isSettled, settledComparison } from "./performance";

const PLATFORMS = ["instagram", "facebook", "tiktok"] as const;
type Platform = (typeof PLATFORMS)[number];

/** Examples of the owner's own writing in one draft: at most this many, and this long. */
export const OWN_EXAMPLES = { each: 5, max_chars: 400 } as const;
/** The card on /content. */
export const OWN_CARD_POSTS = 20;

/** Pure: a post's format in the words the other comparisons use. */
export function ownFormat(kind: string | null): PostFormat | null {
  if (kind === "video") return "reel";
  if (kind === "image" || kind === "carousel") return "photo";
  return kind === "text" ? "text" : null;
}

/** Pure: the newest figures read for a post; null when none were. */
export function latestFigures(
  byDay: ReadonlyMap<string, PostFigures> | undefined,
): PostFigures | null {
  const day = [...(byDay?.keys() ?? [])].sort().at(-1);
  return day === undefined ? null : (byDay?.get(day) ?? null);
}

async function accountOf(profileId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  return row?.id ?? null;
}

async function withFigures(
  accountId: string,
  posts: readonly OwnPost[],
): Promise<{ post: OwnPost; figures: PostFigures | null }[]> {
  const out: { post: OwnPost; figures: PostFigures | null }[] = [];
  for (const platform of PLATFORMS) {
    const mine = posts.filter((p) => p.platform === platform);
    const snapshots = await loadPostSnapshots(
      accountId,
      platform,
      mine.map((p) => p.platform_post_id),
    );
    for (const post of mine) {
      out.push({ post, figures: latestFigures(snapshots.get(post.platform_post_id)) });
    }
  }
  return out;
}

/** What worked among the posts the owner made, or null when too few are settled. */
export async function ownEvidence(
  profileId: string,
  now: Date = new Date(),
): Promise<OwnEvidence | null> {
  const posts = (await ownPostsOf(profileId, null)).filter((p) => isSettled(p.published_at, now));
  if (posts.length < SETTLED.min_posts) return null;
  const accountId = await accountOf(profileId);
  if (accountId === null) return null;
  return settledComparison(
    (await withFigures(accountId, posts)).flatMap(({ post, figures }): SettledPost[] => {
      const format = ownFormat(post.media_kind);
      return format === null
        ? []
        : [
            {
              platform: post.platform as Platform,
              format,
              published_at: post.published_at,
              interactions: figures?.interactions ?? null,
            },
          ];
    }),
    now,
  );
}

/**
 * Pure: the owner's best and weakest settled posts as examples of their own
 * writing. A video is left out: its figures are the video's, not its
 * caption's. What people can write into a post can't close the fence it
 * stands in.
 */
export function pickOwnExamples(
  posts: readonly {
    id: string;
    words: string | null;
    media_kind: string | null;
    published_at: string;
    interactions: number | null;
  }[],
  now: Date,
): { best: PostLesson[]; worst: PostLesson[] } | null {
  const ranked = posts
    .flatMap((p) => {
      const text = (p.words ?? "").replace(/<\/?\s*post\s*>/gi, " ").trim();
      return p.interactions === null ||
        text === "" ||
        p.media_kind === "video" ||
        !isSettled(p.published_at, now)
        ? []
        : [{ ...p, text: text.slice(0, OWN_EXAMPLES.max_chars), value: p.interactions }];
    })
    .sort((a, b) => b.value - a.value || b.published_at.localeCompare(a.published_at));
  if (ranked.length < SETTLED.min_posts) return null;
  const mid = median(ranked.map((p) => p.value)) as number;
  const lesson = (p: (typeof ranked)[number]): PostLesson => ({
    item_id: p.id,
    text: p.text,
    published_on: p.published_at.slice(0, 10),
    arithmetic: `${p.value} interactions to date against a median of ${mid}, across ${ranked.length} posts you made yourself`,
  });
  const best = ranked.filter((p) => p.value > mid).slice(0, OWN_EXAMPLES.each);
  const worst = ranked.filter((p) => p.value < mid).slice(-OWN_EXAMPLES.each);
  return best.length === 0 && worst.length === 0
    ? null
    : { best: best.map(lesson), worst: worst.reverse().map(lesson) };
}

export async function ownExamples(
  profileId: string,
  platform: LessonPlatform,
  now: Date = new Date(),
): Promise<{ best: PostLesson[]; worst: PostLesson[] } | null> {
  const posts = (await ownPostsOf(profileId, platform)).filter((p) =>
    isSettled(p.published_at, now),
  );
  if (posts.length < SETTLED.min_posts) return null;
  const accountId = await accountOf(profileId);
  if (accountId === null) return null;
  return pickOwnExamples(
    (await withFigures(accountId, posts)).map(({ post, figures }) => ({
      ...post,
      interactions: figures?.interactions ?? null,
    })),
    now,
  );
}

/** One line of the card "Your own posts". A figure nobody gave is null, never 0. */
export interface OwnPostCard {
  id: string;
  platform: Platform;
  words: string | null;
  published_at: string;
  url: string | null;
  views: number | null;
  reach: number | null;
  interactions: number | null;
}

/** The newest posts the owner made, for /content; all that are kept with a limit of null. */
export async function ownPostsCard(
  profileId: string,
  opts: { limit: number | null } = { limit: OWN_CARD_POSTS },
): Promise<OwnPostCard[]> {
  const posts = await ownPostsOf(profileId, null, opts.limit === null ? {} : { limit: opts.limit });
  const accountId = posts.length === 0 ? null : await accountOf(profileId);
  if (accountId === null) return [];
  return (await withFigures(accountId, posts))
    .map(({ post, figures }) => ({
      id: post.id,
      platform: post.platform as Platform,
      words: post.words,
      published_at: post.published_at,
      url: post.url,
      views: figures?.views ?? null,
      reach: figures?.reach ?? null,
      interactions: figures?.interactions ?? null,
    }))
    .sort((a, b) => b.published_at.localeCompare(a.published_at));
}
