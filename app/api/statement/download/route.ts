// GET /api/statement/download?month=YYYY-MM&format=xlsx|pdf — the monthly
// statement as an Excel file or a PDF (TASKS-TEDI 129), behind the same door
// as /statement. Without a month it is this one, as the page is. Read-only.

import { type NextRequest, NextResponse } from "next/server";
import { requestAssistantName } from "../../../../lib/assistant/name-store";
import { resolveAccess } from "../../../../lib/auth/access";
import { logSafeError } from "../../../../lib/core/log-safe";
import { leaksOf } from "../../../../lib/diagnosis/leaks";
import { monthlyStatement } from "../../../../lib/diagnosis/statement";
import { statementDoc } from "../../../../lib/diagnosis/statement-download";
import { businessOn, wantedFormat } from "../../../../lib/download/request";
import { respond } from "../../../../lib/download/respond";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";

export async function GET(request: NextRequest): Promise<Response> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const format = wantedFormat(params);
  if (!format) {
    return NextResponse.json({ error: "format must be xlsx or pdf" }, { status: 400 });
  }
  const now = new Date();
  const month = params.get("month") ?? now.toISOString().slice(0, 7);
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ error: "a month is YYYY-MM" }, { status: 400 });
  }
  try {
    const [locale, assistant, s, leaks] = await Promise.all([
      requestLocale(),
      requestAssistantName(),
      monthlyStatement(access.profile_id, month),
      leaksOf(access.profile_id),
    ]);
    const doc = statementDoc({
      s,
      leaks,
      business: await businessOn(access.profile_id, locale),
      now,
      locale,
      words: { statement: trFor(locale, "statement", assistant), tr: trFor(locale, "exports") },
    });
    return await respond(doc, format);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "statement_download_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
