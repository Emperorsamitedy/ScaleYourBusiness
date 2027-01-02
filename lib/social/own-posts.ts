// The posts a business made by hand, for everything that compares with them —
// TASKS-TEDI 189. Never one of ScaleX's (account-read takes those out), never
// an ad (its figures were paid for), never one that is gone, and never one of
// an account the business had connected before this one.

import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { db } from "../../db";
import { ownPosts, socialAccounts } from "../../db/schema";

export type OwnPost = Pick<
  typeof ownPosts.$inferSelect,
  | "id"
  | "platform"
  | "platform_post_id"
  | "words"
  | "media_kind"
  | "url"
  | "published_at"
  | "first_seen_at"
>;

/** Seen this soon after it went out, its first days were read as they passed. */
const FROM_THE_START_MS = 86_400_000;
const MOST = 1000;

/** Each platform's account whose posts count: the one connected now, else the last one read. */
const ofCurrentAccounts = (
  profileId: string,
) => sql`(${ownPosts.platform}, ${ownPosts.account_key}) in (
  select distinct on (known.platform) known.platform, known.account_key from (
    select platform, account_key, 1 as held, null::timestamptz as seen
      from ${socialAccounts} where profile_id = ${profileId}
    union all
    select platform, account_key, 0 as held, max(first_seen_at) as seen
      from ${ownPosts} where profile_id = ${profileId} group by platform, account_key
  ) known order by known.platform, known.held desc, known.seen desc)`;

/** Newest first. */
export async function ownPostsOf(
  profileId: string,
  platform: string | null,
  opts: { before?: string; limit?: number } = {},
): Promise<OwnPost[]> {
  return db
    .select({
      id: ownPosts.id,
      platform: ownPosts.platform,
      platform_post_id: ownPosts.platform_post_id,
      words: ownPosts.words,
      media_kind: ownPosts.media_kind,
      url: ownPosts.url,
      published_at: ownPosts.published_at,
      first_seen_at: ownPosts.first_seen_at,
    })
    .from(ownPosts)
    .where(
      and(
        eq(ownPosts.profile_id, profileId),
        platform === null ? undefined : eq(ownPosts.platform, platform),
        ofCurrentAccounts(profileId),
        opts.before === undefined ? undefined : lt(ownPosts.published_at, opts.before),
        eq(ownPosts.is_ad, false),
        isNull(ownPosts.gone_at),
      ),
    )
    .orderBy(desc(ownPosts.published_at))
    .limit(opts.limit ?? MOST);
}

/**
 * Pure: read since it was new, so it has figures for its own first week and can
 * stand beside another post at the same age. An older one has only its total of
 * today, and is compared with other settled ones alone.
 */
export function readFromTheStart(p: Pick<OwnPost, "published_at" | "first_seen_at">): boolean {
  return Date.parse(p.first_seen_at) - Date.parse(p.published_at) <= FROM_THE_START_MS;
}
