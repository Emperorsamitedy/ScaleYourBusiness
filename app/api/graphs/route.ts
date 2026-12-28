// The figures (lib/graphs): GET /api/graphs?keys=cash,map&subject=…
//
// Read-only, behind the same door as every owner screen (lib/auth/access).
// Answers with figures and codes, never sentences: the words are worked out in
// the browser, in the reader's language.

import { NextResponse } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { logSafeError } from "../../../lib/core/log-safe";
import { keysOf } from "../../../lib/graphs/kinds";
import { loadFigures } from "../../../lib/graphs/load";

export async function GET(request: Request): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    const q = new URL(request.url).searchParams;
    const now = new Date();
    const figures = await loadFigures(keysOf(q.get("keys")), {
      account_id: access.account_id,
      profile_id: access.profile_id,
      now,
      today: now.toISOString().slice(0, 10),
      subject: q.get("subject")?.slice(0, 200) ?? null,
    });
    return NextResponse.json({ figures });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "figures_load_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
