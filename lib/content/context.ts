// What the Posts screen can say before a single post exists (2026-11-30,
// the owner: screens that open empty "look fake"). Read-only, and only from
// what the app already holds: the busy and quiet weeks Seasons found in a
// year of the business's own sales, the offers Shopify measured selling
// most, and the longest-running ads in the trade from the last Ad Library
// read. Each part is read on its own and left out if it can't be, so the
// screen never waits on, or fails for, its context.

import { and, eq, isNull, like, or } from "drizzle-orm";
import { db } from "../../db";
import { fieldRecords } from "../../db/schema";
import { nicheView } from "../research/niche";
import { loadSeasons } from "../seasons/load";
import { pickRuns, topSellers } from "./context-rules";

export interface PostsContext {
  /** Last year's busy run whose weeks this year are under way or ahead (dates are last year's). */
  busy: {
    start: string;
    weeks: number;
    end: string;
    total_minor: number;
    currency: string | null;
    index: number;
    now: boolean;
  } | null;
  /** Last year's quiet run after the busy one, or the next one ahead. */
  quiet: { start: string; end: string; index: number } | null;
  /** The two offers measured selling most, most first. */
  sellers: { name: string; sold: number }[];
  /** The two longest-running ads with an opening line, from the last read. */
  ads: { page_name: string; running_days: number; hook: string }[];
  ads_read_at: string | null;
}

async function quietly<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch {
    return fallback;
  }
}

export async function postsContext(
  accountId: string,
  profileId: string,
  now = new Date(),
): Promise<PostsContext> {
  const today = now.toISOString().slice(0, 10);
  const [seasons, offerRows, niche] = await Promise.all([
    quietly(() => loadSeasons(accountId, profileId, now), null),
    quietly(
      () =>
        db
          .select({ field_key: fieldRecords.field_key, value: fieldRecords.value })
          .from(fieldRecords)
          .where(
            and(
              eq(fieldRecords.profile_id, profileId),
              isNull(fieldRecords.superseded_at),
              or(
                like(fieldRecords.field_key, "offers.%.name"),
                like(fieldRecords.field_key, "offers.%.volume_period"),
              ),
            ),
          ),
      [] as { field_key: string; value: unknown }[],
    ),
    quietly(() => nicheView(profileId, now), null),
  ]);
  const r = seasons?.result;
  const picked = r && r.status === "ready" ? pickRuns(r.runs, today) : null;
  return {
    busy: picked?.busy
      ? {
          start: picked.busy.start,
          end: picked.busy.end,
          weeks: picked.busy.weeks,
          total_minor: picked.busy.total,
          currency: r && r.status === "ready" ? r.series.currency : null,
          index: picked.busy.index,
          now: picked.now,
        }
      : null,
    quiet: picked?.quiet
      ? { start: picked.quiet.start, end: picked.quiet.end, index: picked.quiet.index }
      : null,
    sellers: topSellers(offerRows),
    ads: (niche?.groups ?? [])
      .filter((g): g is typeof g & { hook: string } => typeof g.hook === "string" && g.hook !== "")
      .sort((a, b) => b.running_days - a.running_days)
      .slice(0, 2)
      .map((g) => ({ page_name: g.page_name, running_days: g.running_days, hook: g.hook })),
    ads_read_at: niche?.last_read?.read_at ?? null,
  };
}
