// POST /api/connections/sync  { id } — "Read now" on the connections screen.
//
// The same runner the daily cron uses (P2-06), for one connection the
// signed-in account owns. Its advisory lock means a click during the cron
// run stands down instead of interleaving, and its page cap bounds how
// long one request can take: a year of Stripe history is 13 pulls.
//
// "Try again" is the same request on a source that stopped: it starts again
// with the key it has. A read asked for here never counts toward the failures
// that stop a source. NAV is read by its own reader (lib/connectors/nav), so
// a press for it goes there.
//
// A read's progress, live (2026-11-20): a caller that asks for
// `Accept: application/x-ndjson` gets one JSON line per page as it lands
// ({ type: "progress", step, pages, observations }) and a last line with
// what a plain call returns ({ type: "done", ok, skipped, kind, pages,
// observations, error }). Counts only. Who may ask is decided before the
// first line, exactly as for the plain answer; a browser that goes away
// mid-read does not stop the read (a page and its cursor land together).

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { currentSession } from "../../../../lib/auth/service";
import { NAV_CONNECTOR } from "../../../../lib/connectors/nav/id";
import type { ConnectionRow } from "../../../../lib/connectors/service";
import { ConnectorError, ownedConnection, resumeForRead } from "../../../../lib/connectors/service";
import type { SyncOutcome, SyncProgress } from "../../../../lib/connectors/sync";
import { syncConnection } from "../../../../lib/connectors/sync";
import type { SyncLine } from "../../../../lib/connectors/sync-stream";
import { SYNC_STREAM_TYPE } from "../../../../lib/connectors/sync-stream";
import { requireRole } from "../../../../lib/auth/roles";
import { requestLocaleOrEnglish } from "../../../../lib/i18n/request-tr";

/** A large shop's first read takes minutes, not seconds. */
export const maxDuration = 300;

const AUTH_COOKIE = "syb_session";

/** What a finished read says, to the plain caller and as the stream's last line. */
type Summary = Pick<SyncOutcome, "ok" | "skipped" | "kind" | "pages" | "observations" | "error">;

function summary(outcome: Summary): Summary {
  return {
    ok: outcome.ok,
    skipped: outcome.skipped,
    kind: outcome.kind,
    pages: outcome.pages,
    observations: outcome.observations,
    error: outcome.error,
  };
}

/** One read of this source, started again first if it had stopped. */
async function read(
  row: ConnectionRow,
  locale: string,
  onProgress?: (progress: SyncProgress) => void,
): Promise<Summary> {
  await resumeForRead(row);
  if (row.provider !== NAV_CONNECTOR) {
    return summary(
      await syncConnection(row.id, new Date(), { asked: true, ...(onProgress && { onProgress }) }),
    );
  }
  const { NavServiceError, syncNav } = await import("../../../../lib/connectors/nav/service");
  try {
    const got = await syncNav(row.id, {}, { asked: true });
    const failed = "failed" in got;
    return {
      ok: !failed,
      skipped: null,
      kind: row.last_sync_at === null ? "backfill" : "incremental",
      pages: failed ? 0 : 1,
      observations: failed ? 0 : got.observations,
      error: failed ? (locale === "hu-HU" ? got.message_hu : got.message_en) : null,
    };
  } catch (error) {
    if (error instanceof NavServiceError) throw new ConnectorError(error.message, error.status);
    throw error;
  }
}

/** The read as lines: each page as it lands, then the summary. */
function streamSync(row: ConnectionRow, accountId: string, locale: string): NextResponse {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // A line that cannot be sent (the browser left) is dropped; the read goes on.
      const line = (value: SyncLine) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
        } catch {
          /* nobody is listening */
        }
      };
      try {
        line({
          type: "done",
          ...(await read(row, locale, (progress) => line({ type: "progress", ...progress }))),
        });
      } catch (error) {
        const ours = error instanceof ConnectorError;
        if (!ours) {
          console.error(
            JSON.stringify({
              event: "connection_sync_error",
              account_id: accountId,
              name: error instanceof Error ? error.name : "unknown",
            }),
          );
        }
        line({ type: "failed", error: ours ? error.message : "something went wrong on our side" });
      }
      try {
        controller.close();
      } catch {
        /* already closed by the browser */
      }
    },
  });
  return new NextResponse(stream, {
    headers: {
      "content-type": `${SYNC_STREAM_TYPE}; charset=utf-8`,
      "cache-control": "no-store, no-transform",
      // A proxy that holds lines back would make the progress arrive all at once.
      "x-accel-buffering": "no",
    },
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const store = await cookies();
  const session = await currentSession(store.get(AUTH_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  // I-52b: reading again is a manager's; connecting and disconnecting stay an owner's.
  const denied = requireRole(session, "connections.sync");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string") {
      return NextResponse.json({ error: "id is required" }, { status: 422 });
    }
    const row = await ownedConnection(session.account_id, body.id);
    const locale = await requestLocaleOrEnglish();
    if ((request.headers.get("accept") ?? "").includes(SYNC_STREAM_TYPE)) {
      return streamSync(row, session.account_id, locale);
    }
    return NextResponse.json(await read(row, locale));
  } catch (error) {
    if (error instanceof ConnectorError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error(
      JSON.stringify({
        event: "connection_sync_error",
        account_id: session.account_id,
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
