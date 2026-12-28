// GET /api/cash/download?format=xlsx|pdf — the cash forecast of /cash as an
// Excel file or a PDF (TASKS-TEDI 129), behind the same door as /api/cash.
// Read-only: no forecast is recorded from a download, and none is made up
// when the history is too short (rule 25): then there is no file.

import { type NextRequest, NextResponse } from "next/server";
import { requestAssistantName } from "../../../../lib/assistant/name-store";
import { resolveAccess } from "../../../../lib/auth/access";
import { cashDoc } from "../../../../lib/cash/cash-download";
import { costsNamedIn } from "../../../../lib/cash/cost-names";
import { loadCashInputs } from "../../../../lib/cash/load";
import { forecastCash } from "../../../../lib/cash/model";
import { logSafeError } from "../../../../lib/core/log-safe";
import { businessOn, wantedFormat } from "../../../../lib/download/request";
import { respond } from "../../../../lib/download/respond";
import { requestWords } from "../../../../lib/i18n/request-words";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";

export async function GET(request: NextRequest): Promise<Response> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const format = wantedFormat(request.nextUrl.searchParams);
  if (!format) {
    return NextResponse.json({ error: "format must be xlsx or pdf" }, { status: 400 });
  }
  try {
    const now = new Date();
    const [locale, assistant] = await Promise.all([requestLocale(), requestAssistantName()]);
    const inputs = await loadCashInputs(access.account_id, access.profile_id, now);
    const f = forecastCash(
      costsNamedIn(inputs, locale),
      {},
      await requestWords("cashWords", locale),
    );
    if (f.status !== "ready") {
      return NextResponse.json({ error: "no forecast to download yet" }, { status: 409 });
    }
    const doc = cashDoc({
      f,
      business: await businessOn(access.profile_id, locale),
      now,
      locale,
      words: {
        cash: trFor(locale, "cash", assistant),
        plain: trFor(locale, "cash.plain", assistant),
        tr: trFor(locale, "exports"),
      },
    });
    return await respond(doc, format);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "cash_download_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
