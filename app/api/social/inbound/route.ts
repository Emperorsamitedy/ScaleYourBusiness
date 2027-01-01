// What the posting service sends about comments and messages — TASKS-TEDI 190.
//
//   POST /api/social/inbound    signed: webhook-id, webhook-timestamp, webhook-signature
//
// Stranger-facing: anyone can comment under a business's post or write to it,
// and this is where their words land. So it reads no cookie, knows no session
// and imports lib/support only (the rule-21 structural test holds it to that).
//
//   · An unsigned, badly signed or old delivery is a 401, and nothing is read.
//   · With no signing secret set, every delivery is refused (503): the hourly
//     check alone reads comments and messages then.
//   · A test, a type ScaleX doesn't use and an account nobody connected are
//     acknowledged (200) and file nothing.
//   · The same delivery again files nothing twice.
//   · When the database is down the answer is 503, and the service sends again.
//
// Nothing here answers, hides, drafts or calls anybody but, at most once an
// hour, the business's own owner with a notice that carries nobody's words.

import { type NextRequest, NextResponse } from "next/server";
import { postingServiceWebhookSecret } from "../../../../lib/env";
import { verifyWebhook } from "../../../../lib/support/inbound";
import { notifyOwnerOfEmailTicket } from "../../../../lib/support/notify-owner";
import { receiveSocialEvent } from "../../../../lib/support/social-event";

/** The largest delivery accepted. The service shortens its own long before this. */
const MAX_WEBHOOK_BYTES = 256 * 1024;

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const secret = postingServiceWebhookSecret();
  if (!secret) return json({ error: "events aren't set up" }, 503);
  const said = Number(request.headers.get("content-length") ?? "0");
  if (said > MAX_WEBHOOK_BYTES) return json({ error: "too large" }, 413);
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) {
    return json({ error: "too large" }, 413);
  }
  const id = request.headers.get("webhook-id");
  const verified = verifyWebhook({
    rawBody,
    secret,
    headers: {
      id,
      timestamp: request.headers.get("webhook-timestamp"),
      signature: request.headers.get("webhook-signature"),
    },
  });
  if (!verified.ok || id === null) {
    console.warn(
      JSON.stringify({
        event: "social_inbound_bad_signature",
        account_id: null,
        why: verified.ok ? "no id" : verified.reason,
      }),
    );
    return json({ error: "bad signature" }, 401);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return json({ error: "not JSON" }, 400);
  }
  try {
    const done = await receiveSocialEvent(id, parsed);
    if (done.waiting !== null) {
      // Best effort: a failed notice never fails the filing.
      await notifyOwnerOfEmailTicket({
        profileId: done.waiting.profile_id,
        ticketId: done.waiting.ticket_id,
      }).catch(() => "failed");
    }
    return json({ outcome: done.outcome });
  } catch (error) {
    // The name only: somebody's words could be in a message.
    console.error(
      JSON.stringify({
        event: "social_inbound_error",
        account_id: null,
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    return json({ error: "try again" }, 503);
  }
}
