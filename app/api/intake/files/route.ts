// /api/intake/files — the files given on question 14.1 (TASKS-TEDI 49).
//
//   GET   the business's files, and how a file may come (lib/uploads/kinds UploadMode)
//   POST  {action:"grant", name, bytes}   production: leave to send ONE file straight
//                                         to private storage, on a path ScaleX chose
//         {action:"confirm", id}          it was sent: checked by what arrived
//         multipart {file}                development only: through here to the disk
//
// Files are kept for a business someone owns, so sending one needs a signed-in
// session; the interview's cookie alone does not do. The question itself is
// answered through PUT /api/intake like every other.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { logSafeError } from "../../../../lib/core/log-safe";
import {
  UploadError,
  confirmUpload,
  grantUpload,
  saveDirect,
  savedFiles,
  uploadMode,
} from "../../../../lib/uploads/files";
import type { FilesView } from "../../../../lib/uploads/kinds";
import { UPLOAD_LIMITS } from "../../../../lib/uploads/kinds";
import { configuredFileStore } from "../../../../lib/uploads/store";

const refused = (code: string, status: number) => NextResponse.json({ code }, { status });

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const body: FilesView = {
    mode: uploadMode(access.session !== null),
    files: await savedFiles(access.profile_id),
  };
  return NextResponse.json(body, { headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "that has to come from ScaleX itself" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  if (!access.session) return NextResponse.json({ error: "sign in first" }, { status: 401 });
  const denied = requireRole(access, "profile.edit");
  if (denied) return denied;
  const profileId = access.profile_id;
  const store = configuredFileStore();
  if (!store) return refused("off", 503);
  try {
    if ((request.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      if (!store.put) return refused("failed", 409);
      // Refused before the body is read when it says it is over the largest file taken.
      const declared = Number(request.headers.get("content-length") ?? "0");
      if (declared > UPLOAD_LIMITS.video_bytes + 1024 * 1024) return refused("too_big", 413);
      const file = (await request.formData().catch(() => null))?.get("file");
      if (!(file instanceof File)) return refused("failed", 422);
      const body = new Uint8Array(await file.arrayBuffer());
      return NextResponse.json(await saveDirect({ profileId, name: file.name, body, store }));
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action === "confirm") {
      return NextResponse.json(await confirmUpload({ profileId, id: body.id, store }));
    }
    if (body.action !== "grant" || store.put) return refused("failed", 422);
    return NextResponse.json(await grantUpload({ profileId, name: body.name, bytes: body.bytes }));
  } catch (error) {
    if (error instanceof UploadError) return refused(error.code, error.status);
    console.error(
      JSON.stringify({
        event: "file_upload_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return refused("failed", 500);
  }
}
