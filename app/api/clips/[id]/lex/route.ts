// /api/clips/<id>/lex — Lex in the clip editor (TASKS-TEDI 196).
//
//   GET    {cards, talks}: what the clips show, and what was asked here before
//   POST   one turn (lib/clips/lex/turn says which): a stream of JSON lines,
//          or plain JSON for the two that ask no edit (stop, cards)
//
// 404 until CLIP_LEX is on. The server keeps the key, the rules, the talk and
// the money; every edit is made by the page, and saved by the same PUT as a
// person's own.

import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { ClipError } from "../../../../../lib/clips/error";
import { liveLexLlm } from "../../../../../lib/clips/lex/model";
import type { Line } from "../../../../../lib/clips/lex/turn";
import { lexOpen, lexTurn } from "../../../../../lib/clips/lex/turn";
import { LEX_LIMITS } from "../../../../../lib/clips/rules";
import { clipLexOn } from "../../../../../lib/env";
import { answer, bodyOf, clipTr, fromElsewhere, refused, signIn } from "../../door";

/** One answer of the model can take minutes. */
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params): Promise<Response> {
  const tr = await clipTr();
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  try {
    if (!clipLexOn()) throw new ClipError("lexOff", 404);
    return answer(await lexOpen(access.profile_id, (await params).id));
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}

export async function POST(request: NextRequest, { params }: Params): Promise<Response> {
  const tr = await clipTr();
  const elsewhere = fromElsewhere(request, tr);
  if (elsewhere) return elsewhere;
  const access = await resolveAccess();
  if (!access?.session) return signIn(tr);
  const denied = requireRole(access.session, "content.draft");
  if (denied) return denied;
  // The page going away stops the call, by either of the two ways a server hears of it.
  const gone = new AbortController();
  request.signal.addEventListener("abort", () => gone.abort());
  try {
    if (!clipLexOn()) throw new ClipError("lexOff", 404);
    const turn = await lexTurn({
      profileId: access.profile_id,
      accountId: access.account_id,
      userId: access.session.user_id,
      projectId: (await params).id,
      body: await bodyOf(request, LEX_LIMITS.body_bytes),
      llm: liveLexLlm,
      signal: gone.signal,
    });
    if (turn.kind === "json") return answer(turn.body);
    const text = new TextEncoder();
    return new Response(
      new ReadableStream<Uint8Array>({
        async start(out) {
          const emit = (line: Line) => {
            if (gone.signal.aborted) return;
            const said =
              line.t === "fail" ? { ...line, error: tr(`error.${line.code}`, line.params) } : line;
            out.enqueue(text.encode(JSON.stringify(said) + "\n"));
          };
          try {
            await turn.run(emit);
          } catch (error) {
            // Not even the failure could be written down (the database is away).
            await refused(error, tr, access.account_id).text();
            emit({ t: "fail", code: "lexBroke", again: true });
          }
          if (!gone.signal.aborted) out.close();
        },
        cancel: () => gone.abort(),
      }),
      {
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "private, no-store, no-transform",
          "X-Accel-Buffering": "no",
        },
      },
    );
  } catch (error) {
    return refused(error, tr, access.account_id);
  }
}
