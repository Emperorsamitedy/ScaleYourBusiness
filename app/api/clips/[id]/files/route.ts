// /api/clips/<id>/files — the clips, pictures and sounds of a project.
//
//   GET ?ids=a,b                      {files: [...], version}; all of them without ids. `version` is
//                                     the project's, so the page sees that somebody else saved
//   POST {action:"grant", name, content_type, bytes, bin?}
//                                     leave to send ONE file straight to the store: our path,
//                                     its type, its size, 30 minutes
//   POST {action:"confirm", file_id}  it landed: the store is asked, and the reading starts
//   POST {action:"set", file_id, set} name, bin, tags, rating, colour, note, ai
//   POST {action:"remove", file_id}   refused while it is on the timeline
//   POST {action:"fetched", got: [{file, copy}]}
//                                     copies this browser has just downloaded, for the month's count
//   multipart {file, bin?}            only where the store is this computer's disk
//
// A clip is read into its copies after the answer (lib/clips/reader), inside
// this function's lifetime. Asking for the files moves a stopped reading on.

import type { NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { ClipError } from "../../../../../lib/clips/error";
import {
  confirmFile,
  countFetched,
  fileView,
  grantFile,
  listFiles,
  projectOf,
  removeFile,
  saveFile,
  setFile,
} from "../../../../../lib/clips/files";
import { CLIP_LIMITS } from "../../../../../lib/clips/rules";
import { configuredClipStore } from "../../../../../lib/clips/storage";
import {
  answer,
  bodyOf,
  clipTr,
  formOf,
  fromElsewhere,
  isForm,
  tidyAfter,
  readAfter,
  readOnIfDue,
  refused,
  shown,
  signIn,
} from "../../door";

// Read by Next at build time. readDueClips stops well before it.
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params): Promise<NextResponse> {
  const tr = await clipTr();
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  try {
    const project = await projectOf(access.profile_id, (await params).id);
    await readOnIfDue(access.profile_id, project.id);
    const ids = request.nextUrl.searchParams.get("ids");
    const files = await listFiles(project.id, ids ? ids.split(",").slice(0, 100) : undefined);
    return answer({ files: files.map((f) => shown(f, tr)), version: project.version });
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
  const at = { profileId: access.profile_id, projectId: (await params).id };
  try {
    const store = configuredClipStore();
    if (isForm(request)) {
      if (!store) throw new ClipError("noUploads", 503);
      if (store.mint) throw new ClipError("throughScaleX", 409);
      const { form, file } = await formOf(request, CLIP_LIMITS.video.bytes);
      const bin = form.get("bin");
      const row = await saveFile({
        ...at,
        name: file.name,
        contentType: file.type,
        body: new Uint8Array(await file.arrayBuffer()),
        ...(typeof bin === "string" ? { bin } : {}),
        store,
      });
      readAfter(access.profile_id);
      return answer(shown(fileView(row), tr), 201);
    }
    const body = await bodyOf(request);
    if (body.action === "set") {
      const row = await setFile({ ...at, fileId: body.file_id, set: body.set });
      return answer(shown(fileView(row), tr));
    }
    if (body.action === "fetched") {
      await countFetched({ ...at, got: body.got });
      return answer({ counted: true });
    }
    if (body.action === "remove") {
      await removeFile({ ...at, fileId: body.file_id });
      tidyAfter();
      return answer({ removed: true });
    }
    if (!store) throw new ClipError("noUploads", 503);
    if (body.action === "grant") {
      tidyAfter();
      return answer(
        await grantFile({
          ...at,
          name: body.name,
          contentType: body.content_type,
          bytes: body.bytes,
          ...(body.bin === undefined ? {} : { bin: body.bin }),
          store,
        }),
        201,
      );
    }
    if (body.action === "confirm") {
      const row = await confirmFile({ ...at, fileId: body.file_id, store });
      readAfter(access.profile_id);
      return answer(shown(fileView(row), tr));
    }
    throw new ClipError("request", 422);
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}
