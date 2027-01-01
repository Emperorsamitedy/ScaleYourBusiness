// The Instagram sign-in consent API — 2026-12-15, rule 13.
//
//   GET     /api/connections/instagram   the card: what ScaleX may post, what it can't undo,
//                                        what has to be in place, whether it's set up, and
//                                        the connection (never its token)
//   DELETE  /api/connections/instagram   { id }: disconnect (the token deleted here at once)
//
// Granting goes through ./start (the typed phrase, then Instagram's own
// sign-in) and ./callback. Signed-in sessions of this business only;
// granting and disconnecting are the owner's own (write_access.manage).

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { instagramLoginEnv } from "../../../../lib/env";
import {
  ExecutionConnectionError,
  activeExecutionConnection,
  executionSecret,
  toPublicExecutionConnection,
} from "../../../../lib/execution/connections";
import {
  INSTAGRAM_NEEDS,
  INSTAGRAM_NOT_SET_UP,
  INSTAGRAM_PHRASE,
  INSTAGRAM_REVOKE_NOTE,
  INSTAGRAM_VS_FACEBOOK,
  disconnectInstagramLogin,
  instagramConsentLines,
} from "../../../../lib/execution/instagram-login";
import {
  INSTAGRAM_PROVIDER,
  parseInstagramCredential,
} from "../../../../lib/execution/providers/instagram";
import { postsHeld } from "../../../../lib/execution/outlook";
import { EXECUTION_SCOPE_REGISTRY } from "../../../../lib/execution/scopes";
import { requestLocale } from "../../../../lib/i18n/server";

function onError(error: unknown, accountId: string): NextResponse {
  if (error instanceof ExecutionConnectionError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(
    JSON.stringify({
      event: "instagram_login_route_error",
      account_id: accountId,
      ...logSafeError(error),
    }),
  );
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  try {
    const configured = instagramLoginEnv() !== null;
    const row = await activeExecutionConnection(session.account_id, INSTAGRAM_PROVIDER);
    let account: { username: string | null; expires_at: string | null } | null = null;
    if (row && row.encrypted_secret !== null) {
      try {
        const cred = parseInstagramCredential(executionSecret(row));
        account = {
          username: cred.username,
          expires_at: new Date(cred.expires_at).toISOString(),
        };
      } catch {
        account = null;
      }
    }
    const spec = EXECUTION_SCOPE_REGISTRY[INSTAGRAM_PROVIDER];
    return NextResponse.json({
      label: spec.label,
      configured,
      // TASKS-TEDI 182: why approved posts aren't sent there today, or null when they go out.
      held: await postsHeld(
        {
          profileId: access.profile_id,
          accountId: session.account_id,
          capability: INSTAGRAM_PROVIDER,
        },
        await requestLocale(),
      ),
      not_set_up: configured ? null : INSTAGRAM_NOT_SET_UP,
      trade: INSTAGRAM_VS_FACEBOOK,
      // Verbatim from the registry: the card can't promise what it doesn't declare.
      consent: instagramConsentLines(),
      scope: spec.write_scopes[0],
      readback_scopes: [...spec.readback_scopes],
      operations: spec.operations.map((o) => ({
        op: o.op,
        description: o.description,
        reversible: o.reversible,
      })),
      needs: INSTAGRAM_NEEDS,
      confirm_phrase: INSTAGRAM_PHRASE,
      revoke_note: INSTAGRAM_REVOKE_NOTE,
      connection: row ? toPublicExecutionConnection(row) : null,
      account,
    });
  } catch (error) {
    return onError(error, session.account_id);
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) {
    return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
  }
  // Write access is the owner's own consent (rule 13, idea 52).
  const denied = requireRole(session, "write_access.manage");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string") {
      return NextResponse.json({ error: "id is required" }, { status: 422 });
    }
    return NextResponse.json(await disconnectInstagramLogin(session.account_id, body.id));
  } catch (error) {
    return onError(error, session.account_id);
  }
}
