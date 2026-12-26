// /api/intake/files/<id> — one file given on question 14.1 (TASKS-TEDI 49).
//
//   GET     the file, for the business's own people: streamed through here
//           after the check, always as a download, kept by no cache
//   DELETE  take it back: the bytes, the row and its place in the answer
//
// Another business's file answers exactly like one that doesn't exist.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../../lib/auth/same-origin";
import { openFile, removeFile } from "../../../../../lib/uploads/files";
import { configuredFileStore } from "../../../../../lib/uploads/store";

// A 200 MB video over a slow line.
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

const missing = () => NextResponse.json({ error: "no such file" }, { status: 404 });

export async function GET(_request: NextRequest, { params }: Params): Promise<Response> {
  const access = await resolveAccess();
  const store = configuredFileStore();
  if (!access?.session || !store) return missing();
  const file = await openFile(access.profile_id, (await params).id, store);
  if (!file) return missing();
  return new Response(file.body, {
    headers: {
      "content-type": file.content_type,
      "content-length": String(file.bytes),
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function DELETE(request: NextRequest, { params }: Params): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "that has to come from ScaleX itself" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access?.session) return missing();
  const denied = requireRole(access, "profile.edit");
  if (denied) return denied;
  const removed = await removeFile(access.profile_id, (await params).id, configuredFileStore());
  return removed ? NextResponse.json({ removed: true }) : missing();
}
