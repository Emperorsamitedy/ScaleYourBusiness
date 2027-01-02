// /api/presence — does the business have a website and its own pages, what
// ScaleX would build where it has none, and the page it hosts once approved
// (TASKS-PRESENCE.md P-1 to P-4a).
//
//   GET   { states, site, proposals, live }
//         states: website, Facebook, Instagram and TikTok, each present,
//         missing or unknown, with the fact it was read from and how;
//         site: the one-page draft from the fact sheet, with its gaps;
//         proposals: the latest presence proposal per target and its status;
//         live: the page ScaleX hosts for the business ({ slug, published_at }), or null.
//   POST  { target?: "website" | "meta" | "tiktok" }
//         proposes building what is missing (one target, or every missing
//         one). Approving happens in Decisions.
//   POST  { action: "publish" }    the approved page goes up now, through the engine
//   POST  { action: "take_down" }  the engine's undo: the page stops being served
//
// Behind the one door (lib/auth/access). Proposing needs the role that may
// ask for proposals; publishing and taking down need a signed-in person who
// may decide proposals, whose name the engine records. Nothing here calls a
// platform, creates an account or takes a password.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { logSafeError } from "../../../lib/core/log-safe";
import { ExecutionRefused } from "../../../lib/execution/engine";
import { requestLocale } from "../../../lib/i18n/server";
import { ruleHeldIn } from "../../../lib/watch/line";
import { PRESENCE_TARGETS } from "../../../lib/presence/detect";
import type { PresenceTarget } from "../../../lib/presence/detect";
import { PresenceLiveError, liveSite, publishNow, takeDown } from "../../../lib/presence/live";
import { loadPresence } from "../../../lib/presence/load";
import { presenceProposals, proposePresence } from "../../../lib/presence/propose";

async function failed(event: string, accountId: string, error: unknown): Promise<NextResponse> {
  if (error instanceof ExecutionRefused || error instanceof PresenceLiveError) {
    const words = ruleHeldIn(error.message, await requestLocale());
    return NextResponse.json({ error: words }, { status: error.status });
  }
  console.error(JSON.stringify({ event, account_id: accountId, ...logSafeError(error) }));
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    const [view, proposals, live] = await Promise.all([
      loadPresence(access.account_id, access.profile_id, await requestLocale()),
      presenceProposals(access.profile_id),
      liveSite(access.profile_id),
    ]);
    return NextResponse.json({
      ...view,
      proposals,
      live: live ? { slug: live.slug, published_at: live.published_at } : null,
    });
  } catch (error) {
    return failed("presence_failed", access.account_id, error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { target?: unknown; action?: unknown };

  if (body.action === "publish" || body.action === "take_down") {
    const session = access.session;
    if (!session) {
      return NextResponse.json(
        { error: "this needs you signed in: it carries your name" },
        { status: 401 },
      );
    }
    const denied = requireRole(session, "proposals.decide");
    if (denied) return denied;
    try {
      if (body.action === "publish") {
        return NextResponse.json(await publishNow(access.profile_id));
      }
      await takeDown(access.profile_id, session.user_id);
      return NextResponse.json({ taken_down: true });
    } catch (error) {
      return failed("presence_live_failed", access.account_id, error);
    }
  }
  if (body.action !== undefined) {
    return NextResponse.json({ error: "action must be publish or take_down" }, { status: 422 });
  }

  const denied = requireRole(access, "proposals.generate");
  if (denied) return denied;
  let only: PresenceTarget | undefined;
  if (body.target !== undefined) {
    if (!(PRESENCE_TARGETS as readonly unknown[]).includes(body.target)) {
      return NextResponse.json(
        { error: "target must be website, meta or tiktok" },
        { status: 422 },
      );
    }
    only = body.target as PresenceTarget;
  }
  try {
    const locale = await requestLocale();
    const outcome = await proposePresence(access.profile_id, only ? { only, locale } : { locale });
    if (outcome.held) return NextResponse.json({ error: outcome.held }, { status: 409 });
    return NextResponse.json({
      created: outcome.created.map((p) => p.id),
      blocked: outcome.blocked.map((p) => p.id),
      skipped: outcome.skipped,
    });
  } catch (error) {
    return failed("presence_propose_failed", access.account_id, error);
  }
}
