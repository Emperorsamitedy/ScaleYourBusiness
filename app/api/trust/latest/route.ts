// GET /api/trust/latest: the last few lines of the history, for the bell
// (TASKS-TEDI 178). Read when the bell is opened, never with every page's
// counts; behind the same door as /api/trust.

import { NextResponse } from "next/server";
import { requestAssistantName } from "../../../../lib/assistant/name-store";
import { resolveAccess } from "../../../../lib/auth/access";
import { logSafeError } from "../../../../lib/core/log-safe";
import { requestWords } from "../../../../lib/i18n/request-words";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";
import { historyRows } from "../../../../lib/trust/history-download";
import { latestLines } from "../../../../lib/trust/latest";

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    const [locale, assistant] = await Promise.all([requestLocale(), requestAssistantName()]);
    const now = new Date();
    const ledger = await requestWords("ledgerWords", locale);
    const rows = await historyRows(access.profile_id, now, ledger);
    const plain = trFor(locale, "history.plain", assistant);
    return NextResponse.json({
      latest: latestLines(rows, { ledger: ledger.tr, plain }, now.getTime()),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "history_latest_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
