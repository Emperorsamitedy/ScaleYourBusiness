// /api/intake/fill — a saved row's never-recorded fields, and filling one.
//
// Re-answering a list question writes a whole new set of rows, and every
// module that reads a spine table directly would then see both sets. A
// field a row never had is filled here instead, one field at a time,
// through the same field store as the interview (rules 2, 3 and 7).
// A competitor's site facts are never asked here: they are looked up
// (D109, lib/research/pending).

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { scheduleCompetitorLookUp } from "../../../../lib/research/lookup-after";
import { fillEntityField, IntakeError } from "../../../../lib/intake/service";
import { fillMarginInMoney, MarginError, sheetFillRows } from "../../../../lib/profile/fill-rows";
import { MARGIN_FIELD } from "../../../../lib/profile/margin";
import { requestLocale } from "../../../../lib/i18n/server";
import { logSafeError } from "../../../../lib/core/log-safe";

function errorResponse(error: unknown, accountId: string | null): NextResponse {
  if (error instanceof IntakeError || error instanceof MarginError) {
    return NextResponse.json(
      { error: error.message, code: error.code, values: error.values },
      { status: error.status },
    );
  }
  console.error(
    JSON.stringify({ event: "intake_fill_error", account_id: accountId, ...logSafeError(error) }),
  );
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const session = await resolveAccess();
  // The one door (lib/auth/access): a signed cookie, and an owned business only for its own account.
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  try {
    const rows = await sheetFillRows(session.profile_id, await requestLocale());
    // D109: a competitor still to look up is looked up now, after the response.
    if (rows.some((r) => r.looking_up) && requireRole(session, "competitors.manage") === null) {
      scheduleCompetitorLookUp(session.account_id, session.profile_id);
    }
    return NextResponse.json({ rows });
  } catch (error) {
    return errorResponse(error, session.account_id);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await resolveAccess();
  // The one door (lib/auth/access): a signed cookie, and an owned business only for its own account.
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(session, "profile.edit");
  if (denied) return denied;
  try {
    const body = (await request.json()) as { entity?: unknown; field?: unknown; value?: unknown };
    if (typeof body.entity !== "string" || typeof body.field !== "string") {
      return NextResponse.json({ error: "entity and field required" }, { status: 400 });
    }
    // A margin given in money goes in as an amount and is worked out as % of the price.
    const inMoney =
      body.field === MARGIN_FIELD && typeof body.value === "object" && body.value !== null;
    const result = inMoney
      ? await fillMarginInMoney(session.profile_id, body.entity, body.value)
      : await fillEntityField(
          session.profile_id,
          body.entity,
          body.field,
          body.value,
          await requestLocale(),
        );
    console.log(
      JSON.stringify({
        event: "intake_field_filled",
        account_id: session.account_id,
        field_key: result.field_key,
      }),
    );
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error, session.account_id);
  }
}
