// GET /api/clips/<id>/files/<file>?copy=small|full|strip|poster — one copy of a
// clip, where the store is a developer's disk and the copy has no address of its
// own. In production a copy is read at its own unguessable address in the file
// store, and nothing asks here. The address is looked up from the row, for the
// caller's business alone; the store refuses a path that isn't ours.

import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../../../../lib/auth/access";
import { CLIP_LIMITS } from "../../../../../../lib/clips/rules";
import { storedCopy } from "../../../../../../lib/clips/files";
import { configuredClipStore } from "../../../../../../lib/clips/storage";
import { ClipError } from "../../../../../../lib/clips/error";
import { rangeOf } from "../../../../content/media/serve";
import { clipTr, refused, signIn } from "../../../door";

const TYPES: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  m4a: "audio/mp4",
  jpg: "image/jpeg",
  png: "image/png",
};

type Params = { params: Promise<{ id: string; file: string }> };

export async function GET(request: NextRequest, { params }: Params): Promise<Response> {
  const tr = await clipTr();
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  try {
    const { id, file } = await params;
    const copy = request.nextUrl.searchParams.get("copy");
    const url = await storedCopy(access.profile_id, id, file, copy);
    const store = configuredClipStore();
    if (!store?.media.get || store.mint) throw new ClipError("fileGone", 404);
    const body = await store.media.get(url, CLIP_LIMITS.video.bytes);
    const size = body.byteLength;
    const range = rangeOf(request.headers.get("range"), size);
    if (range === "bad") {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    return new Response(Buffer.from(body.subarray(start, end + 1)), {
      status: range ? 206 : 200,
      headers: {
        "Content-Type": TYPES[url.split(".").pop() ?? ""] ?? "application/octet-stream",
        "Content-Length": String(end - start + 1),
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}
