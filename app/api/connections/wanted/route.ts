// The platforms the owner named in the answers and where each stands
// (TASKS-TEDI 140), for the lists that say so.
//   GET                      { platforms, connected, total, done, whatsapp }: the last one is
//                            whether the weekly summary can go out on WhatsApp here
//   POST { id, needed }      "I don't need this one" (needed: false), or it taken
//                            back; answers with the list as it now is
// Nothing is connected or disconnected here.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { isWantedId, wantedDone } from "../../../../lib/connectors/wanted";
import { readWanted, setNeeded } from "../../../../lib/connectors/wanted-read";
import { appUrl, whatsappEnv } from "../../../../lib/env";

async function listed(accountId: string, profileId: string): Promise<NextResponse> {
  const platforms = await readWanted(accountId, profileId);
  return NextResponse.json({
    platforms,
    ...wantedDone(platforms),
    whatsapp: whatsappEnv() !== null && appUrl() !== null,
  });
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  return listed(access.account_id, access.profile_id);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "this must come from ScaleX itself" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const denied = requireRole(access, "connections.manage");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
    needed?: unknown;
  } | null;
  if (!isWantedId(body?.id) || typeof body.needed !== "boolean") {
    return NextResponse.json(
      { error: "say which platform, and whether you need it" },
      { status: 422 },
    );
  }
  await setNeeded(access.account_id, body.id, body.needed);
  console.log(
    JSON.stringify({
      event: body.needed ? "connect_needed_again" : "connect_not_needed",
      account_id: access.account_id,
      platform: body.id,
    }),
  );
  return listed(access.account_id, access.profile_id);
}
