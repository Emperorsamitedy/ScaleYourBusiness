// POST /api/clips/<id>/finish — the finished video, from the editor into ScaleX.
//
//   {action:"grant", bytes, content_type, version}   leave to send it straight to the store
//   {action:"confirm", finish_id}                    it landed: checked, its tags wiped, and put
//                                                    on the project's item, or on a new draft:
//                                                    {item_id, href}. While another answer is
//                                                    checking it: 409 {wait: true}
//   multipart {file, version}                        only where the store is this computer's disk
//
// It lands as a draft. Approving and posting are where they always were.

import type { NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { ClipError } from "../../../../../lib/clips/error";
import { confirmFinish, grantFinish, saveFinish } from "../../../../../lib/clips/finish";
import { FINISH_LIMITS } from "../../../../../lib/clips/rules";
import { configuredClipStore } from "../../../../../lib/clips/storage";
import {
  answer,
  bodyOf,
  clipTr,
  formOf,
  fromElsewhere,
  isForm,
  refused,
  signIn,
  tidyAfter,
} from "../../door";

export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params): Promise<NextResponse> {
  const tr = await clipTr();
  const elsewhere = fromElsewhere(request, tr);
  if (elsewhere) return elsewhere;
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  const denied = requireRole(access.session, "content.draft");
  if (denied) return denied;
  const at = {
    profileId: access.profile_id,
    projectId: (await params).id,
    userId: access.session.user_id,
  };
  try {
    const store = configuredClipStore();
    if (!store) throw new ClipError("noUploads", 503);
    if (isForm(request)) {
      if (store.mint) throw new ClipError("throughScaleX", 409);
      const { form, file } = await formOf(request, FINISH_LIMITS.bytes);
      return answer(
        await saveFinish({
          ...at,
          body: new Uint8Array(await file.arrayBuffer()),
          contentType: file.type,
          version: Number(form.get("version")),
          store,
        }),
      );
    }
    const body = await bodyOf(request);
    if (body.action === "grant") {
      tidyAfter();
      return answer(
        await grantFinish({
          ...at,
          bytes: body.bytes,
          contentType: body.content_type,
          version: body.version,
          store,
        }),
        201,
      );
    }
    if (body.action === "confirm") {
      return answer(await confirmFinish({ ...at, finishId: body.finish_id, store }));
    }
    throw new ClipError("request", 422);
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}
