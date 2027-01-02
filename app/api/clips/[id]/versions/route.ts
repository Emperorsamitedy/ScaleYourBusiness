// /api/clips/<id>/versions — the last 40 saves of a project, and the ones a
// person asked to keep.
//
//   GET               {versions: [{version, by, name, kept, created_at}]}, newest first
//   POST {version}    that one again, as a NEW version on top: {version, doc}

import type { NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { listVersions, restoreVersion } from "../../../../../lib/clips/projects";
import { answer, bodyOf, clipTr, fromElsewhere, refused, signIn } from "../../door";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params): Promise<NextResponse> {
  const tr = await clipTr();
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  try {
    return answer({ versions: await listVersions(access.profile_id, (await params).id) });
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}

export async function POST(request: NextRequest, { params }: Params): Promise<NextResponse> {
  const tr = await clipTr();
  const elsewhere = fromElsewhere(request, tr);
  if (elsewhere) return elsewhere;
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  const denied = requireRole(access.session, "content.draft");
  if (denied) return denied;
  try {
    const { version } = await bodyOf(request);
    return answer(
      await restoreVersion({
        profileId: access.profile_id,
        projectId: (await params).id,
        version,
      }),
    );
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}
