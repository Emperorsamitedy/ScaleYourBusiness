// The TikTok Ads consent API — TikTok Ads (specs/tiktok-ads-api-v1.md), rule 13.
//
//   GET     /api/connections/tiktok   the card: what the one consent covers (read AND act —
//                                     TikTok can't separate them), whether SYB's TikTok app is
//                                     set up (what's missing is /ops' to say), the connection,
//                                     its ad accounts and how the last read went, and — while a
//                                     sign-in waits for its pick — the ad accounts to pick, or a
//                                     reason code where TikTok's list didn't come
//   DELETE  /api/connections/tiktok   { id }: revoke (the access is deleted here at once)
//                                     { pending: true }: forget a sign-in waiting for its pick
//
// Granting goes through ./start (the typed phrase, then TikTok's own page),
// ./callback and ./finish. Signed-in sessions of this business only; granting and
// revoking are the owner's own (write_access.manage).

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { logSafeError } from "../../../../lib/core/log-safe";
import { tiktokAdsEnv } from "../../../../lib/env";
import {
  ExecutionConnectionError,
  activeExecutionConnection,
  canSignInAgain,
  toPublicExecutionConnection,
} from "../../../../lib/execution/connections";
import { EXECUTION_SCOPE_REGISTRY } from "../../../../lib/execution/scopes";
import { parseTikTokCredential } from "../../../../lib/tiktok/api";
import { decryptSecret } from "../../../../lib/connectors/secrets";
import {
  TIKTOK_PENDING_COOKIE,
  TIKTOK_PHRASE,
  TIKTOK_PROVIDER,
  listPendingAdvertisers,
  reasonForTikTokFailure,
  revokeTikTokAds,
  tiktokConsentLines,
  tiktokCookieOptions,
  tiktokFlowOrigin,
  tiktokLoginConfig,
} from "../../../../lib/tiktok/login";
import { TIKTOK_MAX_ADVERTISERS } from "../../../../lib/tiktok/read";
import type { TikTokReason } from "../../../../lib/tiktok/reasons";

function onError(error: unknown, accountId: string): NextResponse {
  if (error instanceof ExecutionConnectionError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(
    JSON.stringify({ event: "tiktok_route_error", account_id: accountId, ...logSafeError(error) }),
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
    const row = await activeExecutionConnection(session.account_id, TIKTOK_PROVIDER);
    let advertisers: { count: number; names: string[] } | null = null;
    if (row?.encrypted_secret) {
      try {
        const held = parseTikTokCredential(decryptSecret(row.encrypted_secret));
        advertisers = {
          count: held.advertiser_ids.length,
          names: Object.values(held.names ?? {}),
        };
      } catch {
        advertisers = null;
      }
    }
    // A sign-in waiting for its pick: the ad accounts, read from TikTok.
    let pick: { id: string; name: string; currency: string }[] | null = null;
    let pick_error: TikTokReason | null = null;
    const pending = (await cookies()).get(TIKTOK_PENDING_COOKIE)?.value ?? null;
    if (canSignInAgain(row) && pending) {
      try {
        pick = await listPendingAdvertisers({
          accountId: session.account_id,
          profileId: access.profile_id,
          pendingCookie: pending,
        });
        // Nothing to pick from is a list that didn't come, not an empty choice.
        if (pick.length === 0) {
          pick = null;
          pick_error = "tiktok_busy";
        }
      } catch (error) {
        pick_error = reasonForTikTokFailure(error);
      }
    }
    const spec = EXECUTION_SCOPE_REGISTRY[TIKTOK_PROVIDER];
    return NextResponse.json({
      label: spec.label,
      configured: tiktokAdsEnv() !== null,
      // Verbatim from the registry: the screen can't promise what it doesn't declare.
      consent: tiktokConsentLines(),
      scopes: [...spec.readback_scopes, ...spec.write_scopes],
      confirm_phrase: TIKTOK_PHRASE,
      connection: row ? toPublicExecutionConnection(row) : null,
      advertisers,
      last_read: row?.last_sync_at ?? null,
      pick,
      pick_max: TIKTOK_MAX_ADVERTISERS,
      pick_error,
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
  // Write access is the owner's own consent (rule 13).
  const denied = requireRole(session, "write_access.manage");
  if (denied) return denied;
  try {
    const body = (await request.json().catch(() => null)) as {
      id?: unknown;
      pending?: unknown;
    } | null;
    if (body?.pending === true) {
      const requestOrigin = new URL(request.url).origin;
      const origin = tiktokFlowOrigin(
        tiktokLoginConfig(tiktokAdsEnv(), requestOrigin),
        requestOrigin,
      );
      const res = NextResponse.json({ forgotten: true });
      res.cookies.set(TIKTOK_PENDING_COOKIE, "", tiktokCookieOptions(origin, 0));
      return res;
    }
    if (typeof body?.id !== "string") {
      return NextResponse.json({ error: "id is required" }, { status: 422 });
    }
    return NextResponse.json(await revokeTikTokAds(session.account_id, body.id));
  } catch (error) {
    return onError(error, session.account_id);
  }
}
