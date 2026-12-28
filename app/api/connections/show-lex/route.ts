// POST /api/connections/show-lex — task 120: a picture of the owner's screen,
// and which step of a connection it shows. Form data: id (the connection's),
// device (may be empty), picture. The answer is a step and a place in its own
// words (lib/connectors/show-lex-words.ts); the picture is read once, and never
// stored or logged. Each look is a paid call, so it is capped per business a day.

import { type NextRequest, NextResponse } from "next/server";
import { isDevice } from "../../../../components/connections/guide/device";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import {
  ShowLexError,
  isWalkId,
  liveShowLexLlm,
  showLex,
} from "../../../../lib/connectors/show-lex";
import type { ShowLexReason } from "../../../../lib/connectors/show-lex-words";
import { SHOW_LEX_MAX_BYTES, SHOW_LEX_PER_DAY } from "../../../../lib/connectors/show-lex-words";
import { withinRateLimit } from "../../../../lib/core/rate-limit";
import { requestLocaleOrEnglish } from "../../../../lib/i18n/request-tr";

/** What the form's own lines may add to the picture. */
const FORM_BYTES = 4_096;

const no = (reason: ShowLexReason, status: number) => NextResponse.json({ reason }, { status });

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) return no("not_allowed", 403);
  const session = (await resolveAccess())?.session ?? null;
  if (!session) return no("not_allowed", 401);
  if (requireRole(session, "connections.manage")) return no("not_allowed", 403);

  // Before any of it is read: a body that says it is too big is.
  if (Number(request.headers.get("content-length") ?? 0) > SHOW_LEX_MAX_BYTES + FORM_BYTES) {
    return no("too_big", 413);
  }
  const form = await request.formData().catch(() => null);
  const id = form?.get("id");
  const picture = form?.get("picture");
  const device = form?.get("device");
  if (!isWalkId(id) || !(picture instanceof Blob) || picture.size === 0) return no("picture", 400);
  if (picture.size > SHOW_LEX_MAX_BYTES) return no("too_big", 413);

  try {
    if (!(await withinRateLimit(`show-lex:${session.account_id}`, SHOW_LEX_PER_DAY, 86_400_000))) {
      return no("too_many", 429);
    }
    const answer = await showLex({
      id,
      device: isDevice(device) ? device : null,
      picture: new Uint8Array(await picture.arrayBuffer()),
      locale: await requestLocaleOrEnglish(),
      llm: liveShowLexLlm(session.account_id),
    });
    console.log(
      JSON.stringify({
        event: "show_lex",
        account_id: session.account_id,
        connection: id,
        where: typeof answer.where === "string" ? answer.where : answer.where.step,
      }),
    );
    return NextResponse.json(answer);
  } catch (error) {
    if (error instanceof ShowLexError) return no(error.reason, error.status);
    console.error(
      JSON.stringify({
        event: "show_lex_failed",
        account_id: session.account_id,
        connection: id,
        // Its name only: a platform's answer may repeat what it was sent.
        error_name: error instanceof Error ? error.name : "unknown",
      }),
    );
    return no("unavailable", 502);
  }
}
