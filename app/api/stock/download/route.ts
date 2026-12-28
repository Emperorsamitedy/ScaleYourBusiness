// GET /api/stock/download?format=xlsx|pdf — the stock list of /stock as an
// Excel file or a PDF (TASKS-TEDI 129), behind the same door as /api/stock.
// Read-only: nothing is ordered or proposed from here.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { logSafeError } from "../../../../lib/core/log-safe";
import { businessOn, wantedFormat } from "../../../../lib/download/request";
import { respond } from "../../../../lib/download/respond";
import { requestWords } from "../../../../lib/i18n/request-words";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";
import { loadCover } from "../../../../lib/stock/cover-load";
import { stockApplies } from "../../../../lib/stock/load";
import { stockDoc, stockLines } from "../../../../lib/stock/stock-download";
import { STOCK_WORDS } from "../../../../lib/stock/words";

export async function GET(request: NextRequest): Promise<Response> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const format = wantedFormat(request.nextUrl.searchParams);
  if (!format) {
    return NextResponse.json({ error: "format must be xlsx or pdf" }, { status: 400 });
  }
  try {
    if (!(await stockApplies(access.profile_id))) {
      return NextResponse.json({ error: "no stock to list" }, { status: 404 });
    }
    const locale = await requestLocale();
    const now = new Date();
    const [view, business] = await Promise.all([
      requestWords(STOCK_WORDS, locale).then((words) =>
        loadCover(access.account_id, access.profile_id, now, undefined, words),
      ),
      businessOn(access.profile_id, locale),
    ]);
    const doc = stockDoc({
      ...stockLines(view),
      today: view.today,
      business,
      now,
      locale,
      words: { stock: trFor(locale, "stock"), tr: trFor(locale, "exports") },
    });
    return await respond(doc, format);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "stock_download_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
