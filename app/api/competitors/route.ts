// /api/competitors — feature 35. GET: the Competitors screen's view.
// POST { name, url?, listing_url?, price_pages? }: add one to the list,
// through the fact write path. Nothing here fetches anything.

import { NextResponse } from "next/server";
import { requestWords } from "../../../lib/i18n/request-words";
import { addCompetitor } from "../../../lib/competitors/service";
import { buildCompetitorsView } from "../../../lib/competitors/view";
import type { CompetitorAds } from "../../../lib/competitors/view";
import { nicheView } from "../../../lib/research/niche";
import { logSafeError } from "../../../lib/core/log-safe";
import { body, failure, session, signedOut } from "./shared";
import { requireRole } from "../../../lib/auth/roles";

export async function GET(): Promise<NextResponse> {
  const s = await session();
  if (!s) return signedOut();
  try {
    // L-4b: SYB's own sentences in the reader's language; names as given.
    const words = await requestWords("competitorsWords");
    const [view, ads] = await Promise.all([
      buildCompetitorsView(s.profile_id, words),
      competitorAds(s.profile_id, s.account_id),
    ]);
    return NextResponse.json({ ...view, ads });
  } catch (error) {
    return failure(error, s.account_id, "competitors_view_failed");
  }
}

/**
 * What the last Ad Library read (Ads and videos) found for each listed
 * competitor, so the screen has something to say before their prices are
 * read (2026-11-30, the owner: screens that open empty "look fake"). A
 * database read only, and never in the way: if it fails the screen shows
 * the rest without it.
 */
async function competitorAds(profileId: string, accountId: string): Promise<CompetitorAds> {
  try {
    const niche = await nicheView(profileId);
    return {
      read_at: niche.last_read?.read_at ?? null,
      searched: niche.competitors.map((c) => c.id),
      groups: niche.groups.flatMap((g) =>
        g.competitor_id === null
          ? []
          : [
              {
                competitor_id: g.competitor_id,
                running_days: g.running_days,
                versions: g.versions,
                active: g.active,
                started: g.started,
                platforms: g.platforms,
                hook: g.hook,
                offer: g.offer,
              },
            ],
      ),
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "competitors_ads_failed",
        account_id: accountId,
        ...logSafeError(error),
      }),
    );
    return { read_at: null, searched: [], groups: [] };
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const s = await session();
  if (!s) return signedOut();
  const denied = requireRole(s, "competitors.manage");
  if (denied) return denied;
  const input = await body(request);
  if (!input) return NextResponse.json({ error: "body must be a JSON object" }, { status: 400 });
  try {
    const id = await addCompetitor(s.profile_id, input);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return failure(error, s.account_id, "competitor_add_failed");
  }
}
