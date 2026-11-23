// /api/presence — does the business have a website and its own pages, and
// what ScaleX would build where it has none (TASKS-PRESENCE.md P-1 to P-3).
//
//   GET   { states, site, proposals }
//         states: website, Facebook, Instagram and TikTok, each present,
//         missing or unknown, with the fact it was read from and how;
//         site: the one-page draft from the fact sheet, with its gaps;
//         proposals: the latest presence proposal per target and its status.
//   POST  { target?: "website" | "meta" | "tiktok" }
//         proposes building what is missing (one target, or every missing
//         one). It records proposals only: approving happens in the queue.
//
// Behind the one door (lib/auth/access); proposing needs the role that may
// ask for proposals. Nothing here calls a platform, creates an account, takes
// a password or publishes the page.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { logSafeError } from "../../../lib/core/log-safe";
import { requestLocale } from "../../../lib/i18n/server";
import { PRESENCE_TARGETS } from "../../../lib/presence/detect";
import type { PresenceTarget } from "../../../lib/presence/detect";
import { loadPresence } from "../../../lib/presence/load";
import { presenceProposals, proposePresence } from "../../../lib/presence/propose";

function failed(event: string, accountId: string, error: unknown): NextResponse {
  console.error(JSON.stringify({ event, account_id: accountId, ...logSafeError(error) }));
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    const [view, proposals] = await Promise.all([
      loadPresence(access.account_id, access.profile_id, await requestLocale()),
      presenceProposals(access.profile_id),
    ]);
    return NextResponse.json({ ...view, proposals });
  } catch (error) {
    return failed("presence_failed", access.account_id, error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const denied = requireRole(access, "proposals.generate");
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { target?: unknown };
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
    const outcome = await proposePresence(access.profile_id, only ? { only } : {});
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
