// The execute-connections API — P3-20h/i (Session D, layer D1), rule 13.
//
//   GET     /api/connections/execute   the consent screen: what may be written, how to set it up,
//                                      Meta's access level, whether Facebook Login (P3-20j) is
//                                      armed, and the account's execute connections
//   POST    /api/connections/execute   { provider, secret, confirmation }: consent and connect
//   DELETE  /api/connections/execute   { id }: disconnect (the token is wiped here; Meta keeps its grant)
//
// A separate door from /api/connections, which only ever accepts read-only
// credentials (rule 9). Signed-in sessions only. The credential arrives in
// the body, is proven and encrypted before it touches the database, and
// never leaves again; nothing here logs a request body.

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import type { AuthedSession } from "../../../../lib/auth/service";
import { currentSession } from "../../../../lib/auth/service";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { metaAccessLevel, metaLoginEnv } from "../../../../lib/env";
import {
  ExecutionConnectionError,
  disconnectExecution,
  listExecutionConnections,
} from "../../../../lib/execution/connections";
import { consentToExecution } from "../../../../lib/execution/consent";
import { earlierConsents } from "../../../../lib/execution/earlier-consent";
import { lastReadbacks } from "../../../../lib/execution/last-readbacks";
import { disconnectPostingService } from "../../../../lib/execution/posting-service-login";
import { isPostingServiceProvider } from "../../../../lib/execution/posting-service-route";
import { holdOn, holdWords } from "../../../../lib/execution/outlook";
import { metaExecution } from "../../../../lib/execution/providers/meta";
import { shopifyWriteVerifier } from "../../../../lib/execution/providers/shopify";
import { EXECUTION_SCOPE_REGISTRY } from "../../../../lib/execution/scopes";
import {
  ADS_ACCESS_TIER_NOTE,
  DISCONNECT_NOTE,
  EXECUTION_SETUP,
  FACEBOOK_LOGIN_OFF,
  NOTHING_SENT_YET,
  OFFERED_EXECUTION,
  ONE_CONSENT_PER_FACEBOOK_ACCOUNT,
  TESTER_NOTE,
  accessLevelCopy,
  accessTierWords,
} from "../../../../lib/execution/setup";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";

const AUTH_COOKIE = "syb_session";

async function signedIn(): Promise<AuthedSession | null> {
  const store = await cookies();
  return currentSession(store.get(AUTH_COOKIE)?.value);
}

function unauthorised(): NextResponse {
  return NextResponse.json({ error: "sign in to manage connections" }, { status: 401 });
}

// Security review 2026-11-09: every other mutating route in the codebase
// re-asserts same-origin as a second line of defense beyond SameSite=Lax
// (lib/auth/same-origin — closed "Login CSRF via GET links", 2026-10-17);
// this one — which takes a pasted write-access credential and a typed
// confirmation phrase — had been the one inconsistency.
function crossOrigin(request: NextRequest): NextResponse | null {
  const origin = appOriginOf(request.url);
  if (isSameOriginPost(request.headers, origin)) return null;
  return NextResponse.json({ error: "manage connections from our own page" }, { status: 403 });
}

function onError(error: unknown, accountId: string): NextResponse {
  if (error instanceof ExecutionConnectionError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  // The error's name only: an unexpected error's message could quote input.
  console.error(
    JSON.stringify({
      event: "execute_connections_error",
      account_id: accountId,
      name: error instanceof Error ? error.name : "unknown",
    }),
  );
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const session = await signedIn();
  if (!session) return unauthorised();
  try {
    const held = await listExecutionConnections(session.account_id);
    const { earlier, unchecked } = await earlierConsents(session.account_id, held);
    // Meta's own Page connection reads how its posts did; its row says when it last could.
    const reads = await lastReadbacks(
      held.filter((c) => c.provider === "meta_publish").map((c) => c.id),
    );
    // P3-20j: Facebook Login is offered only when SYB's Meta app keys are set.
    const facebookLogin = metaLoginEnv() !== null;
    // TASKS-TEDI 182: whether what the owner approves is carried out today, for the business on screen.
    const access = await resolveAccess();
    const locale = await requestLocale();
    const holds = new Map(
      await Promise.all(
        OFFERED_EXECUTION.map(
          async (id) =>
            [
              id,
              access &&
                (await holdOn({
                  profileId: access.profile_id,
                  accountId: session.account_id,
                  capability: id,
                })),
            ] as const,
        ),
      ),
    );
    return NextResponse.json({
      access: accessLevelCopy(metaAccessLevel(), facebookLogin),
      facebook_login: {
        available: facebookLogin,
        tester_note: TESTER_NOTE,
        one_consent_note: ONE_CONSENT_PER_FACEBOOK_ACCOUNT,
        off_note: FACEBOOK_LOGIN_OFF,
      },
      nothing_sent: NOTHING_SENT_YET,
      disconnect_note: DISCONNECT_NOTE,
      // P3-22d: the ad connection's last-seen access tier, in words beside Meta's own.
      ads_access_note: ADS_ACCESS_TIER_NOTE,
      connections: held.map((c) => ({
        ...c,
        ...reads.get(c.id),
        // Working, but agreed under earlier wording: the screen offers the consent again. Null: not known.
        earlier_consent: unchecked.has(c.provider) ? null : earlier.has(c.provider),
        access_tier_words: c.provider === "meta_ads" ? accessTierWords(c.access_tier) : null,
      })),
      providers: OFFERED_EXECUTION.map((id) => {
        const spec = EXECUTION_SCOPE_REGISTRY[id];
        const setup = EXECUTION_SETUP[id];
        const hold = holds.get(id) ?? null;
        return {
          id,
          goes_ahead: access !== null && hold === null,
          // The words speak of posts, so only the card that posts has them.
          held:
            hold && id === "meta_publish"
              ? holdWords(hold, trFor(locale, "outlookWords"), locale, "posts")
              : null,
          label: spec.label,
          consent: spec.consent,
          readback_scopes: spec.readback_scopes,
          operations: spec.operations,
          confirm_phrase: setup?.confirm_phrase ?? null,
          credential_fields: setup?.credential_fields ?? [],
          own_app_steps: setup?.own_app_steps ?? [],
        };
      }),
    });
  } catch (error) {
    return onError(error, session.account_id);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const crossOriginRefusal = crossOrigin(request);
  if (crossOriginRefusal) return crossOriginRefusal;
  const session = await signedIn();
  if (!session) return unauthorised();
  const denied = requireRole(session, "write_access.manage");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as {
      provider?: unknown;
      secret?: unknown;
      confirmation?: unknown;
    } | null;
    const provider = body?.provider;
    if (provider !== "meta_publish" && provider !== "meta_ads" && provider !== "shopify_write") {
      return NextResponse.json({ error: "unknown provider" }, { status: 422 });
    }
    if (typeof body?.secret !== "string") {
      return NextResponse.json({ error: "a credential is required" }, { status: 422 });
    }
    if (typeof body.confirmation !== "string") {
      return NextResponse.json({ error: "the typed confirmation is required" }, { status: 422 });
    }
    const { connection } = await consentToExecution({
      accountId: session.account_id,
      provider,
      secret: body.secret,
      confirmation: body.confirmation,
      verify:
        provider === "shopify_write" ? shopifyWriteVerifier() : metaExecution.verifier(provider),
      userId: session.user_id,
    });
    return NextResponse.json(connection, { status: 201 });
  } catch (error) {
    return onError(error, session.account_id);
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const crossOriginRefusal = crossOrigin(request);
  if (crossOriginRefusal) return crossOriginRefusal;
  const session = await signedIn();
  if (!session) return unauthorised();
  const denied = requireRole(session, "write_access.manage");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof body?.id !== "string") {
      return NextResponse.json({ error: "id is required" }, { status: 422 });
    }
    const id = body.id;
    const held = (await listExecutionConnections(session.account_id)).find((c) => c.id === id);
    // The posting service holds the account too: it is taken off there as well (TASKS-TEDI 144).
    if (held && held.status !== "disconnected" && isPostingServiceProvider(held.provider)) {
      const { connection } = await disconnectPostingService({
        accountId: session.account_id,
        connectionId: id,
      });
      return NextResponse.json(connection);
    }
    const connection = await disconnectExecution(session.account_id, id);
    console.log(
      JSON.stringify({
        event: "execution_disconnected",
        account_id: session.account_id,
        provider: connection.provider,
        connection_id: connection.id,
      }),
    );
    return NextResponse.json(connection);
  } catch (error) {
    return onError(error, session.account_id);
  }
}
