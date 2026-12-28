// GET /api/profile/export?part=current|history&format=xlsx|pdf — idea 49,
// the accountant export: the business's money facts as an Excel file or a
// PDF (lib/profile/money-download.ts, TASKS-TEDI 129). An address without a
// format is the old CSV link: it gives Excel.
//
// Owner-only: the one door (lib/auth/access) AND a signed-in session for
// this profile's account. An anonymous intake (cookie only) can read its
// own fact sheet, but a file that leaves the product is the owner's call,
// so it needs the owner signed in. A GET that writes nothing; the response
// is an attachment that no cache keeps.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requestAssistantName } from "../../../../lib/assistant/name-store";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { loadFactWords } from "../../../../lib/bank/words";
import { logSafeError } from "../../../../lib/core/log-safe";
import { businessOn, wantedFormat } from "../../../../lib/download/request";
import { respond } from "../../../../lib/download/respond";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";
import { moneyDoc } from "../../../../lib/profile/money-download";
import type { ExportPart } from "../../../../lib/profile/money-export";
import { moneyExportRows } from "../../../../lib/profile/money-export";

export async function GET(request: NextRequest): Promise<NextResponse | Response> {
  const access = await resolveAccess();
  if (!access?.session) {
    return NextResponse.json({ error: "sign in to download your figures" }, { status: 401 });
  }
  // Owner-only, same as every other money route (lib/auth/role-actions.ts
  // "payments.read"): a manager or viewer gets the role refusal, not a file.
  const denied = requireRole(access, "payments.read");
  if (denied) return denied;
  const requested = request.nextUrl.searchParams.get("part") ?? "current";
  if (requested !== "current" && requested !== "history") {
    return NextResponse.json({ error: "part must be current or history" }, { status: 400 });
  }
  const part: ExportPart = requested;
  const format = wantedFormat(request.nextUrl.searchParams);
  if (!format) {
    return NextResponse.json({ error: "format must be xlsx or pdf" }, { status: 400 });
  }
  try {
    // L-6: every word in the reader's language.
    const locale = await requestLocale();
    const [rows, business, assistant] = await Promise.all([
      loadFactWords(locale).then((words) =>
        moneyExportRows({
          accountId: access.account_id,
          profileId: access.profile_id,
          part,
          words,
          locale,
        }),
      ),
      businessOn(access.profile_id, locale),
      requestAssistantName(),
    ]);
    const doc = moneyDoc({
      part,
      rows,
      business,
      now: new Date(),
      fs: { tr: trFor(locale, "factsheet", assistant), st: trFor(locale, "sheet"), locale },
      tr: trFor(locale, "exports"),
    });
    console.log(
      JSON.stringify({
        event: "money_export",
        account_id: access.account_id,
        part,
        format,
        rows: rows.length,
      }),
    );
    return await respond(doc, format);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "money_export_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
