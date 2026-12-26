// POST /api/intake/recon/confirm — record the proposals the owner ticked
// (specs/recon-v1.md R1, R3), through the interview's own answer path.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { logSafeError } from "../../../../../lib/core/log-safe";
import { requestLocale } from "../../../../../lib/i18n/server";
import type { ConfirmedAnswer, ConfirmedOffer } from "../../../../../lib/intake/recon";
import { confirmRecon } from "../../../../../lib/intake/recon";
import { ENTRY_SITE_COOKIE } from "../../../../../lib/journey/entry-wires";

const str = (v: unknown) => (typeof v === "string" ? v : null);

export async function POST(request: NextRequest): Promise<NextResponse> {
  // The one door (lib/auth/access): a signed cookie, and an owned business only for its own account.
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(access, "profile.edit");
  if (denied) return denied;
  try {
    const body = (await request.json()) as { answers?: unknown; offers?: unknown };
    const answers: ConfirmedAnswer[] = (Array.isArray(body.answers) ? body.answers : [])
      .slice(0, 40)
      .flatMap((a: Record<string, unknown>) =>
        typeof a?.question_id === "string"
          ? [{ question_id: a.question_id, wire: a.wire, source_url: str(a.source_url) ?? "" }]
          : [],
      );
    const offers: ConfirmedOffer[] = (Array.isArray(body.offers) ? body.offers : [])
      .slice(0, 20)
      .flatMap((o: Record<string, unknown>) =>
        typeof o?.name === "string"
          ? [
              {
                name: o.name,
                price: str(o.price),
                description: str(o.description),
                kind: str(o.kind),
                source_url: str(o.source_url) ?? "",
              },
            ]
          : [],
      );
    const result = await confirmRecon({
      accountId: access.account_id,
      profileId: access.profile_id,
      answers,
      offers,
      locale: await requestLocale(),
    });
    console.log(
      JSON.stringify({
        event: "intake_recon_confirmed",
        account_id: access.account_id,
        recorded: result.recorded.length,
        offers_recorded: result.offers_recorded,
        not_recorded: Object.keys(result.not_recorded).length,
      }),
    );
    const response = NextResponse.json(result);
    // The free check's website has done its work: the next business starts without it.
    response.cookies.delete(ENTRY_SITE_COOKIE);
    return response;
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "intake_recon_confirm_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
