// /api/clips — the clip editor's projects (TASKS-TEDI 194).
//
//   GET                               {projects: [...]}, newest first
//   POST {item_id?, title?, ratio?}   {id, href}: a new one, or the one this item already has
//
// The business is the session's, never the request's.

import type { NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { requestTr } from "../../../lib/i18n/request-tr";
import { listProjects, openProject } from "../../../lib/clips/projects";
import { answer, bodyOf, clipTr, fromElsewhere, refused, signIn } from "./door";

export async function GET(): Promise<NextResponse> {
  const tr = await clipTr();
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  try {
    return answer({ projects: await listProjects(access.profile_id) });
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const tr = await clipTr();
  const elsewhere = fromElsewhere(request, tr);
  if (elsewhere) return elsewhere;
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  const denied = requireRole(access.session, "content.draft");
  if (denied) return denied;
  try {
    const body = await bodyOf(request);
    const { id, href, created } = await openProject({
      profileId: access.profile_id,
      userId: access.session.user_id,
      itemId: body.item_id,
      title: body.title,
      ratio: body.ratio,
      tr: (await requestTr("content")).tr,
    });
    return answer({ id, href }, created ? 201 : 200);
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}
