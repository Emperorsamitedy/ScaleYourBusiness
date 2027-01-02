// GET /studio/editor/<id> — the clip editor (TASKS-TEDI 194): a document of its
// own, not a React page, so next.config.ts can give it the strictest policy
// there is. Who may see it is decided here and again by every route it asks:
// signed in, and the project is this business's. The project itself is read by
// the page from /api/clips/<id>.

import { NextResponse } from "next/server";
import { requestAssistantName } from "../../../../lib/assistant/name-store";
import { resolveAccess } from "../../../../lib/auth/access";
import { signInPath } from "../../../../lib/auth/return-to";
import { appOriginOf } from "../../../../lib/auth/same-origin";
import { lexWords } from "../../../../lib/clip-editor/lex-words";
import { editorPage, editorWords, noEditorPage } from "../../../../lib/clip-editor/page";
import { ClipError } from "../../../../lib/clips/error";
import { projectOf } from "../../../../lib/clips/files";
import { clipLexOn } from "../../../../lib/env";
import { requestTr } from "../../../../lib/i18n/request-tr";

const html = (body: string, status = 200) =>
  new NextResponse(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const access = await resolveAccess();
  const { id } = await params;
  if (!access?.session) {
    return NextResponse.redirect(
      new URL(signInPath(`/studio/editor/${id}`), appOriginOf(request.url)),
      303,
    );
  }
  const { tr, locale } = await requestTr("studio");
  try {
    await projectOf(access.profile_id, id);
  } catch (error) {
    if (!(error instanceof ClipError)) throw error;
    return html(
      noEditorPage({
        locale,
        title: tr("clips.gone.title"),
        text: tr("clips.gone.text"),
        back: tr("clips.gone.back"),
      }),
      404,
    );
  }
  const lex = clipLexOn();
  const words = await editorWords(locale);
  return html(
    editorPage({
      projectId: id,
      locale,
      words: lex ? lexWords(words, await requestAssistantName(), locale) : words,
      lex,
    }),
  );
}
