// PUT /api/assistant — what this business calls Lex (TASKS-TEDI 97).
//
//   PUT { name }  → 200 { name }         the name now, null when it is Lex
//                 | 422 { why }          "long" | "letters" | "reserved"
//
// An owner's, through the one door. Nothing but the words on the business's
// own screens and the assistant's own answers changes with it.

import { type NextRequest, NextResponse } from "next/server";
import { parseAssistantName } from "../../../lib/assistant/name";
import { saveAssistantName } from "../../../lib/assistant/name-store";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { logSafeError } from "../../../lib/core/log-safe";

export async function PUT(request: NextRequest): Promise<NextResponse> {
  try {
    const access = await resolveAccess();
    if (!access) return NextResponse.json({ error: "sign in first" }, { status: 401 });
    const denied = requireRole(access, "assistant.name");
    if (denied) return denied;
    const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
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
