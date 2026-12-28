// GET /api/trust/download?show=<tab>&format=xlsx|pdf — the history as an
// Excel file or a PDF (TASKS-TEDI 129): every line of the chosen tab, behind
// the same door as /api/trust and /history, whose rows these are.

import { type NextRequest, NextResponse } from "next/server";
import { LEDGER_FILTERS } from "../../../../components/trust/ledger";
import { requestAssistantName } from "../../../../lib/assistant/name-store";
import { resolveAccess } from "../../../../lib/auth/access";
import { logSafeError } from "../../../../lib/core/log-safe";
import { businessOn, wantedFormat } from "../../../../lib/download/request";
import { respond } from "../../../../lib/download/respond";
import { requestWords } from "../../../../lib/i18n/request-words";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";
import { historyDoc, historyRows } from "../../../../lib/trust/history-download";

export async function GET(request: NextRequest): Promise<Response> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const show = params.get("show") ?? "everything";
  const filter = LEDGER_FILTERS.find((f) => f === show);
  if (!filter) return NextResponse.json({ error: "no such part of the history" }, { status: 400 });
  const format = wantedFormat(params);
  if (!format) {
    return NextResponse.json({ error: "format must be xlsx or pdf" }, { status: 400 });
  }
  try {
    const [locale, assistant] = await Promise.all([requestLocale(), requestAssistantName()]);
    const now = new Date();
    const ledger = await requestWords("ledgerWords", locale);
    const [rows, business] = await Promise.all([
      historyRows(access.profile_id, now, ledger),
      businessOn(access.profile_id, locale),
    ]);
    const doc = historyDoc({
      rows,
      filter,
      business,
      now,
      locale,
      words: {
        tr: trFor(locale, "exports"),
        history: trFor(locale, "history", assistant),
        plain: trFor(locale, "history.plain", assistant),
        ledger: ledger.tr,
      },
    });
    return await respond(doc, format);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "history_download_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
