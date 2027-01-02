// /api/clips/<id> — one project of the clip editor.
//
//   GET      {project, files, limits, can}; opening it starts its clips' 30 days again
//   PUT      {version, doc, title?, name, keep?, by} -> {version}; keep: true is a version the
//            person asked to keep. An older version: 409 {version, updated_at}
//   DELETE   the project, its versions, its files and their bytes
//
// The document is checked by lib/clips/document before it is kept.

import type { NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { readProject, removeProject, saveProject } from "../../../../lib/clips/projects";
import { monthUse } from "../../../../lib/clips/month";
import { CLIP_LIMITS, limitsView, monthFull } from "../../../../lib/clips/rules";
import { configuredClipStore, uploadWay } from "../../../../lib/clips/storage";
import { answer, bodyOf, clipTr, fromElsewhere, tidyAfter, refused, shown, signIn } from "../door";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params): Promise<NextResponse> {
  const tr = await clipTr();
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  try {
    const { project, files, held } = await readProject(access.profile_id, (await params).id);
    // A viewer looks; who may draft content may edit and use it.
    const may = requireRole(access.session, "content.draft") === null;
    return answer({
      project,
      files: files.map((f) => shown(f, tr)),
      limits: limitsView(held, uploadWay(configuredClipStore()), monthFull(await monthUse())),
      can: { edit: may, use: may },
    });
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}

export async function PUT(request: NextRequest, { params }: Params): Promise<NextResponse> {
  const tr = await clipTr();
  const elsewhere = fromElsewhere(request, tr);
  if (elsewhere) return elsewhere;
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  const denied = requireRole(access.session, "content.draft");
  if (denied) return denied;
  try {
    const body = await bodyOf(request, CLIP_LIMITS.doc_bytes + 16 * 1024);
    return answer(
      await saveProject({
        profileId: access.profile_id,
        projectId: (await params).id,
        version: body.version,
        doc: body.doc,
        title: body.title,
        name: body.name,
        keep: body.keep,
        by: body.by,
      }),
    );
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}

export async function DELETE(request: NextRequest, { params }: Params): Promise<NextResponse> {
  const tr = await clipTr();
  const elsewhere = fromElsewhere(request, tr);
  if (elsewhere) return elsewhere;
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  const denied = requireRole(access.session, "content.draft");
  if (denied) return denied;
  try {
    await removeProject(access.profile_id, (await params).id);
    tidyAfter();
    return answer({ removed: true });
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}
