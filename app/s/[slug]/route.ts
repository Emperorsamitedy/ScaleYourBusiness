// /s/<slug> — a business's one page, hosted by ScaleX (TASKS-PRESENCE.md P-4a).
//
// Public: a customer needs no account to read it. It serves exactly the page
// the owner approved, as stored when it went up (lib/execution/providers/
// presence-site), never re-rendered from the fact sheet; a page taken down is
// not served. The page has no script, form or outside request, and the
// policy set for /s/ in next.config.ts keeps it that way: nothing but its own
// inline style may load.

import { NextResponse } from "next/server";
import { logSafeError } from "../../../lib/core/log-safe";
import { servedPage } from "../../../lib/presence/live";
import { fillOpenNow } from "../../../lib/presence/status";

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "public, max-age=60",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  try {
    const html = await servedPage(slug);
    if (html === null) {
      return new NextResponse("This page isn't here.", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    // The "open now" line and today's hours row, from the approved week, at this moment.
    return new NextResponse(fillOpenNow(html, new Date()), { status: 200, headers: HEADERS });
  } catch (error) {
    console.error(
      JSON.stringify({ event: "presence_site_serve_failed", slug, ...logSafeError(error) }),
    );
    return new NextResponse("Something went wrong on our side.", {
      status: 500,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
}
