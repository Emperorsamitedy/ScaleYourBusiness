// POST /api/intake/recon — read the owner's own links into proposed answers
// (specs/recon-v1.md). Nothing is written (R1): the proposals go back to the
// screen, where the owner ticks the right ones and confirms them.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import { runRecon } from "../../../../lib/intake/recon";
import { RECON_CAPS } from "../../../../lib/intake/recon-core";
import { IntakeError } from "../../../../lib/intake/service";
import { ResearchError } from "../../../../lib/research/competitor";

export const maxDuration = 120;

export async function POST(request: NextRequest): Promise<NextResponse> {
  // The one door (lib/auth/access): a signed cookie, and an owned business only for its own account.
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(access, "profile.edit");
  if (denied) return denied;
  try {
    const body = (await request.json()) as { links?: unknown };
    const links = Array.isArray(body.links)
      ? body.links.filter((l): l is string => typeof l === "string").slice(0, RECON_CAPS.max_links)
      : [];
    const result = await runRecon({
      accountId: access.account_id,
      profileId: access.profile_id,
      links,
      locale: await requestLocale(),
    });
    console.log(
      JSON.stringify({
        event: "intake_recon_read",
        account_id: access.account_id,
        pages_read: result.pages.filter((p) => p.outcome === "read").length,
        proposals: result.proposals.length,
        offers: result.offers.length,
      }),
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof IntakeError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    if (error instanceof ResearchError) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    console.error(
      JSON.stringify({
        event: "intake_recon_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
