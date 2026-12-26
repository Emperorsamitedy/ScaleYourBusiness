// POST /api/entry/site — the free check's third block: read the visitor's
// website once (lib/entry/read-site; TASKS-TEDI 7). Public, same-origin
// only, and capped three ways so it can't be used to drain anything or
// pointed at someone: per visitor, per website and in all. Over a cap, or
// when it fails, only this block is missing from the result. Nothing is
// stored; the log says how it ended and never which address.

import { type NextRequest, NextResponse } from "next/server";
import { withinRateLimit } from "../../../../lib/core/rate-limit";
import { entryPost, failedEntry, hashed } from "../../../../lib/entry/post";
import { SITE_SPEC, readSite, siteAddress } from "../../../../lib/entry/read-site";

export const maxDuration = 30;

const HOUR_MS = 3_600_000;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const { per_visitor_hour, per_site_hour, per_day } = SITE_SPEC.limits;
  const post = await entryPost<{ address?: unknown; sector?: unknown }>(
    request,
    "entry_site",
    per_visitor_hour,
  );
  if (!post.ok) return post.response;
  const { address, sector } = post.body;
  const at = typeof address === "string" ? siteAddress(address) : null;
  if (!at) return NextResponse.json({ error: "no_address" }, { status: 422 });
  try {
    if (
      !(await withinRateLimit(`entry_site_at:${hashed(at.host)}`, per_site_hour, HOUR_MS)) ||
      !(await withinRateLimit("entry_site_all", per_day, 24 * HOUR_MS))
    ) {
      return NextResponse.json({ error: "too_many" }, { status: 429 });
    }
    const reading = await readSite({
      address: at.url,
      sector: typeof sector === "string" ? sector : "",
    });
    console.log(
      JSON.stringify({
        event: "entry_site",
        account_id: null,
        status: reading?.status === "failed" ? reading.why : reading?.status,
      }),
    );
    return NextResponse.json(reading);
  } catch (error) {
    return failedEntry("entry_site_failed", error);
  }
}
