// POST /api/entry/save — keep a free-check result (TASKS-TEDI 7; ux-spec
// §7.0). Runs only when the visitor presses "Start with this filled in" or
// "Share this result". The result is worked out again here from the
// answers; what the browser shows is never what is stored. Pressed twice,
// one result keeps its one token.
//
// The website's address is not stored with it: for "start" it goes into a
// cookie of its own for an hour, and /intake/recon opens with it filled in
// for the owner to confirm.

import { type NextRequest, NextResponse } from "next/server";
import { CheckError } from "../../../../lib/entry/check";
import { saveEntry } from "../../../../lib/entry/one-number";
import { entryPost, failedEntry } from "../../../../lib/entry/post";
import { siteAddress } from "../../../../lib/entry/read-site";
import {
  ENTRY_COOKIE_SECONDS,
  ENTRY_SITE_COOKIE,
  isEntryToken,
} from "../../../../lib/journey/entry-wires";

const PER_HOUR = 20;

interface Body {
  answers?: unknown;
  locale?: unknown;
  ref?: unknown;
  token?: unknown;
  why?: unknown;
  site?: unknown;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const post = await entryPost<Body>(request, "entry_save", PER_HOUR);
  if (!post.ok) return post.response;
  const { answers, locale, ref, token, why, site } = post.body;
  try {
    const saved = await saveEntry({
      answers,
      locale: typeof locale === "string" ? locale : "en",
      ref: typeof ref === "string" ? ref : null,
      token: typeof token === "string" && isEntryToken(token) ? token : null,
    });
    const start = why === "start";
    console.log(
      JSON.stringify({
        event: "entry_saved",
        account_id: null,
        version: 2,
        why: start ? "start" : "share",
      }),
    );
    const response = NextResponse.json({ token: saved.token });
    if (start) {
      const address = typeof site === "string" ? siteAddress(site) : null;
      if (address) {
        // As typed: the box on /intake/recon shows the owner their own words.
        response.cookies.set(ENTRY_SITE_COOKIE, (site as string).trim(), {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: ENTRY_COOKIE_SECONDS,
        });
      } else {
        response.cookies.delete(ENTRY_SITE_COOKIE);
      }
    }
    return response;
  } catch (error) {
    if (error instanceof CheckError) {
      return NextResponse.json({ error: "answers", fields: error.fields }, { status: 422 });
    }
    return failedEntry("entry_save_failed", error);
  }
}
