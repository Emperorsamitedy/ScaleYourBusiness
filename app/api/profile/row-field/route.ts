// POST /api/profile/row-field — add one missing detail to a row already on
// the fact sheet (audit 2026-12-20, S6): { row: "offers.<id>", field, value,
// estimate? }. Same door and role as answering in the intake; the write is
// a new record through the supersession store (lib/intake/row-field).

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestLocale } from "../../../../lib/i18n/server";
import { addRowField } from "../../../../lib/intake/row-field";
import { IntakeError } from "../../../../lib/intake/service";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const denied = requireRole(access, "profile.edit");
  if (denied) return denied;
  try {
    const body = (await request.json()) as {
      row?: unknown;
      field?: unknown;
      value?: unknown;
      estimate?: unknown;
    };
    if (typeof body.row !== "string" || typeof body.field !== "string") {
      return NextResponse.json({ error: "row and field required" }, { status: 400 });
    }
    if (body.value === undefined || body.value === null || body.value === "") {
      return NextResponse.json(
        { error: "a value is required", code: "needs_answer" },
        { status: 422 },
      );
    }
    return NextResponse.json(
      await addRowField({
        profileId: access.profile_id,
        row: body.row,
        field: body.field,
        value: body.value,
        estimate: body.estimate === true,
        locale: await requestLocale(),
      }),
    );
  } catch (error) {
    if (error instanceof IntakeError) {
      return NextResponse.json(
        { error: error.message, code: error.code, values: error.values },
        { status: error.status },
      );
    }
    console.error(
      JSON.stringify({
        event: "row_field_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
