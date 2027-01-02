// What the clip editor's routes share: reading a small body, and turning a
// refusal (lib/clips/error) into the reader's language. The door itself
// (resolveAccess, requireRole) stays in each route, where the tests look for it.

import { after, NextResponse } from "next/server";
import { ClipError } from "../../../lib/clips/error";
import type { FileView } from "../../../lib/clips/files";
import { anythingDue, readDueClips, tidyClips } from "../../../lib/clips/reader";
import { CLIP_LIMITS } from "../../../lib/clips/rules";
import { appOriginOf, isSameOriginPost } from "../../../lib/auth/same-origin";
import { logSafeError } from "../../../lib/core/log-safe";
import { requestTr } from "../../../lib/i18n/request-tr";

const CLIP_WORDS = "clipWords";
type Tr = Awaited<ReturnType<typeof requestTr>>["tr"];

export const clipTr = async (): Promise<Tr> => (await requestTr(CLIP_WORDS)).tr;

/** A refusal before anything is read, or null: this has to come from our own page. */
export function fromElsewhere(request: Request, tr: Tr): NextResponse | null {
  return isSameOriginPost(request.headers, appOriginOf(request.url))
    ? null
    : NextResponse.json({ error: tr("error.sameOrigin") }, { status: 403 });
}

export const signIn = (tr: Tr): NextResponse =>
  NextResponse.json({ error: tr("error.signIn") }, { status: 401 });

/** An answer about somebody's own clips: kept by no cache. */
export const answer = (body: unknown, status = 200): NextResponse =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export function refused(error: unknown, tr: Tr, accountId?: string): NextResponse {
  if (error instanceof ClipError) {
    return answer({ error: tr(`error.${error.code}`, error.params), ...error.more }, error.status);
  }
  console.error(
    JSON.stringify({ event: "clips_error", account_id: accountId ?? null, ...logSafeError(error) }),
  );
  return answer({ error: tr("error.ours") }, 500);
}

/** A JSON body of at most `most` bytes: its stated size is looked at before it is read. */
export async function bodyOf(request: Request, most = 64 * 1024): Promise<Record<string, unknown>> {
  if (Number(request.headers.get("content-length") ?? "0") > most) {
    throw new ClipError(most > 1024 * 1024 ? "documentSize" : "request", 413);
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > most) {
    throw new ClipError(most > 1024 * 1024 ? "documentSize" : "request", 413);
  }
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === "object" && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // said below
  }
  throw new ClipError("request", 422);
}

/** One file out of a form, only where there is no store a browser can send to. */
export async function formOf(
  request: Request,
  most: number,
): Promise<{ form: FormData; file: File }> {
  const limit = { mb: Math.floor(most / 1024 / 1024) };
  if (Number(request.headers.get("content-length") ?? "0") > most + 1024 * 1024) {
    throw new ClipError("fileSize", 413, limit);
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) throw new ClipError("request", 422);
  if (file.size > most) throw new ClipError("fileSize", 413, limit);
  return { form, file };
}

export const isForm = (request: Request): boolean =>
  (request.headers.get("content-type") ?? "").startsWith("multipart/form-data");

/** A file for the page: the reason it failed, in words. */
export const shown = (file: FileView, tr: Tr) => ({
  ...file,
  note:
    file.note &&
    tr(`file.${file.note}`, {
      minutes: CLIP_LIMITS[file.kind === "audio" ? "audio" : "video"].seconds / 60,
    }),
});

/** Reads what this business has waiting, after the answer is out. The cron's sweep is the backstop. */
export function readAfter(profileId: string): void {
  after(async () => {
    try {
      await readDueClips({ profileId });
    } catch (error) {
      console.error(JSON.stringify({ event: "clips_read_error", ...logSafeError(error) }));
    }
  });
}

/** The same, if there is anything: asking for the files is what moves a stopped reading on. */
export async function readOnIfDue(profileId: string, projectId: string): Promise<void> {
  if (await anythingDue(projectId)) readAfter(profileId);
}

/** Deletes the bytes that were just let go, and grants that ran out, after the answer is out. */
export function tidyAfter(): void {
  after(async () => {
    try {
      await tidyClips();
    } catch (error) {
      console.error(JSON.stringify({ event: "clips_purge_error", ...logSafeError(error) }));
    }
  });
}
