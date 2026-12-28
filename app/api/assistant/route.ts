// PUT /api/assistant — what this business calls Lex (TASKS-TEDI 97), and how
// Lex talks to it (110). One of the two a request.
//
//   PUT { name }    → 200 { name }       the name now, null when it is Lex
//                   | 422 { why }        "long" | "letters" | "reserved"
//   PUT { manner }  → 200 { manner }
//                   | 422 { why }        "manner"
//
// An owner's, through the one door. Nothing but the words on the business's
// own screens and the assistant's own answers changes with it.

import { type NextRequest, NextResponse } from "next/server";
import { parseManner } from "../../../lib/assistant/manner";
import { parseAssistantName } from "../../../lib/assistant/name";
import { saveAssistantManner, saveAssistantName } from "../../../lib/assistant/name-store";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { logSafeError } from "../../../lib/core/log-safe";

export async function PUT(request: NextRequest): Promise<NextResponse> {
  try {
    const access = await resolveAccess();
    if (!access) return NextResponse.json({ error: "sign in first" }, { status: 401 });
    const denied = requireRole(access, "assistant.name");
    if (denied) return denied;
    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      manner?: unknown;
    } | null;
    if (body?.manner !== undefined) {
      const manner = parseManner(body.manner);
      if (manner === null) {
        return NextResponse.json(
          { error: "that way of talking isn't one we have", why: "manner" },
          { status: 422 },
        );
      }
      await saveAssistantManner(access.profile_id, manner);
      console.log(
        JSON.stringify({ event: "assistant_manner", account_id: access.account_id, manner }),
      );
      return NextResponse.json({ manner });
    }
    const parsed = parseAssistantName(body?.name);
    if (!parsed.ok) {
      return NextResponse.json(
        { error: "that name can't be used", why: parsed.why },
        { status: 422 },
      );
    }
    await saveAssistantName(access.profile_id, parsed.name);
    console.log(
      JSON.stringify({
        event: "assistant_named",
        account_id: access.account_id,
        own_name: parsed.name !== null,
      }),
    );
    return NextResponse.json({ name: parsed.name });
  } catch (error) {
    console.error(JSON.stringify({ event: "assistant_name_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
