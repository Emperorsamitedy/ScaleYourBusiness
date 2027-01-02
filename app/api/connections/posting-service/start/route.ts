// POST /api/connections/posting-service/start — the sign-in, step 1 (TASKS-TEDI 144).
//
// The card's form posts { platform: "instagram" | "facebook" | "tiktok", confirmation,
// portfolio?, more?, instead? }; `more` is "Give more access" on a connection that
// works, `instead` the same in place of the business's own sign-in, which posts on
// until the new one has succeeded.
// The signed-in owner must have typed the word on ScaleX's
// screen. Then a single-use cookie, and the browser goes to the sign-in the
// posting service opened. Every refusal goes back to /connections with a
// closed code. A GET only leads back to the button.

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { requireRole } from "../../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../../lib/auth/same-origin";
import { leaveFor } from "../../../../../lib/connectors/oauth/handlers";
import { logSafeError } from "../../../../../lib/core/log-safe";
import { postingServiceEnv } from "../../../../../lib/env";
import type { PostingServiceReason } from "../../../../../lib/execution/posting-service-login";
import {
  POSTING_SERVICE_NONCE_COOKIE,
  isServicePlatform,
  postingServiceCookieOptions,
  postingServiceOpenFor,
  postingServiceOrigin,
  postingServiceReturnUrl,
  reasonFor,
  startPostingServiceLogin,
} from "../../../../../lib/execution/posting-service-login";
import type { ServicePlatform } from "../../../../../lib/posting-service/client";

const absent = (): NextResponse => NextResponse.json({ error: "not found" }, { status: 404 });

function back(
  request: NextRequest,
  platform: ServicePlatform | null,
  reason: PostingServiceReason,
  /** Asked for more, and nobody has left for the platform yet: what there was is untouched. */
  more = false,
): NextResponse {
  const origin = postingServiceOrigin(postingServiceEnv(), new URL(request.url).origin);
  return NextResponse.redirect(
    postingServiceReturnUrl(origin, {
      kind: "failed",
      platform,
      reason,
      ...(more ? { kept: true } : {}),
    }),
    303,
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return postingServiceEnv() === null ? absent() : back(request, null, "start_here");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const env = postingServiceEnv();
  if (env === null) return absent();
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return back(request, null, "start_here");
  }
  const form = await request.formData().catch(() => null);
  const asked = form?.get("platform") ?? null;
  const platform = isServicePlatform(asked) ? asked : null;
  const more = (form?.get("more") ?? null) !== null;
  const instead = (form?.get("instead") ?? null) !== null;
  const access = await resolveAccess();
  const session = access?.session ?? null;
  if (!access || !session) return back(request, platform, "signed_out");
  // Write access is the owner's own consent (rule 13).
  if (requireRole(session, "write_access.manage")) return back(request, platform, "owner_only");
  if (platform === null) return back(request, null, "start_here");
  if (!(await postingServiceOpenFor(session.account_id))) {
    return back(request, platform, "not_open");
  }
  const origin = postingServiceOrigin(env, new URL(request.url).origin);
  try {
    const { url, nonce } = await startPostingServiceLogin({
      accountId: session.account_id,
      profileId: access.profile_id,
      userId: session.user_id,
      platform,
      confirmation: form?.get("confirmation") ?? null,
      portfolio: form?.get("portfolio") !== null,
      more,
      instead,
      origin,
    });
    const response = leaveFor(url);
    response.cookies.set(POSTING_SERVICE_NONCE_COOKIE, nonce, postingServiceCookieOptions(origin));
    return response;
  } catch (error) {
    const reason = reasonFor(error);
    if (reason === "internal" || reason === "later") {
      console.error(
        JSON.stringify({
          event: "posting_service_start_failed",
          account_id: session.account_id,
          ...logSafeError(error),
        }),
      );
    }
    // "start_here" also says that the sign-in it was to take the place of is gone.
    return back(request, platform, reason, more || (instead && reason !== "start_here"));
  }
}
