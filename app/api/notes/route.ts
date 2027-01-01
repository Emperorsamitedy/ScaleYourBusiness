// What a person tells ScaleX on their own (TASKS-TEDI 173, 174, 175):
//
//   GET  /api/notes                                       what they told it, the newest first
//   POST /api/notes {action:"add", words, kind?, about?}  keep a fact or an idea ("note"), or how
//                                                         they do things ("way")
//   POST /api/notes {action:"change", key, words}         say it differently
//   POST /api/notes {action:"remove", key}                take it back
//
// Every refusal carries a code, never a sentence: the screen has the words.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../lib/auth/same-origin";
import { logSafeError } from "../../../lib/core/log-safe";
import { NoteError, addNote, changeNote, notesOf, removeNote } from "../../../lib/notes/store";

const fail = (accountId: string, error: unknown) => {
  if (error instanceof NoteError) {
    return NextResponse.json({ code: error.code }, { status: error.status });
  }
  console.error(
    JSON.stringify({ event: "note_error", account_id: accountId, ...logSafeError(error) }),
  );
  return NextResponse.json({ code: "failed" }, { status: 500 });
};

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ code: "sign_in" }, { status: 401 });
  try {
    return NextResponse.json({ notes: await notesOf(access.profile_id) });
  } catch (error) {
    return fail(access.account_id, error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ code: "failed" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ code: "sign_in" }, { status: 401 });
  const denied = requireRole(access, "profile.edit");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const profileId = access.profile_id;
  const key = typeof body?.key === "string" ? body.key : "";
  const about = typeof body?.about === "string" ? body.about.trim().slice(0, 300) : "";
  try {
    if (body?.action === "add") {
      await addNote({
        profileId,
        words: body.words,
        kind: body.kind === "way" ? "way" : "note",
        about: about === "" ? null : about,
      });
    } else if (body?.action === "change") {
      await changeNote(profileId, key, body.words);
    } else if (body?.action === "remove") {
      await removeNote(profileId, key);
    } else {
      return NextResponse.json({ code: "failed" }, { status: 400 });
    }
    console.log(
      JSON.stringify({ event: "note_kept", account_id: access.account_id, action: body.action }),
    );
    return NextResponse.json({ notes: await notesOf(profileId) });
  } catch (error) {
    return fail(access.account_id, error);
  }
}
