// /api/auth/oauth/:provider/callback — the provider comes back.
//
// GET for Google and Microsoft, POST for Apple's form_post. Both
// paths: check the state against its cookie, exchange the code for a
// proven email, and hand that email to the same `signInWithEmail`
// the emailed link uses — then set the same two cookies the redeem
// route sets. One account model, three ways to prove an address.

import { logSafeError } from "../../../../../../lib/core/log-safe";
import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import {
  exchangeCodeForEmail,
  oauthProvider,
  STATE_COOKIE,
} from "../../../../../../lib/auth/oauth";
import {
  AUTH_COOKIE,
  INTAKE_COOKIE,
  authCookieOptions,
  claimableProfile,
  intakeCookieOptions,
  signProfileCookie,
} from "../../../../../../lib/auth/access";
import { landingPath } from "../../../../../../lib/auth/landing";
import { RETURN_COOKIE, isIdeaReturn } from "../../../../../../lib/auth/return-to";
import { appOriginOf } from "../../../../../../lib/auth/same-origin";
import { AuthError } from "../../../../../../lib/auth/service";
import { signInWithEmail } from "../../../../../../lib/auth/sign-in";
import { secretMatches } from "../../../../../../lib/core/secret-compare";
import { CURRENCY_COOKIE, LANGUAGE_COOKIE } from "../../../../../../lib/i18n/locales";
import { languageCookieOptions } from "../../../../../../lib/i18n/server";

async function finish(
  request: NextRequest,
  providerId: string,
  code: string | null,
  state: string | null,
  providerError: string | null,
): Promise<NextResponse> {
  const origin = appOriginOf(request.url);
  const store = await cookies();
  const stateCookie = store.get(STATE_COOKIE)?.value ?? "";
  const [expectedState, from = "/signup"] = stateCookie.split(":");

  const fail = (message: string) =>
    NextResponse.redirect(new URL(`${from}?error=${encodeURIComponent(message)}`, origin));

  try {
    const provider = oauthProvider(providerId);
    if (!provider) return fail("that sign-in isn't connected yet. Your email works today.");
    if (providerError === "access_denied" || providerError === "user_cancelled_authorize") {
      return NextResponse.redirect(new URL(from, origin));
    }
    if (providerError) {
      return fail(`${provider.label} sign-in failed: try again or use the email link`);
    }
    // Timing-safe (security review 2026-11-09, matching every other secret
    // compare in the codebase — lib/core/secret-compare): state is only a
    // 192-bit random nonce, so this closes a theoretical gap rather than a
    // demonstrated one, for the same reason the rest of the codebase pays it.
    if (!code || !state || !expectedState || !secretMatches(state, expectedState)) {
      return fail("that sign-in attempt expired: try again");
    }

    const redirectUri = `${origin}/api/auth/oauth/${provider.id}/callback`;
    const email = await exchangeCodeForEmail(provider, code, redirectUri);
    // Only a profile nobody owns yet can be claimed by a sign-in.
    const profileId = await claimableProfile(store.get(INTAKE_COOKIE)?.value);
    // L-1: the first step's choices, from this same browser.
    // L8: a sign-in on its way to an idea makes no business of its own.
    const back = store.get(RETURN_COOKIE)?.value;
    const session = await signInWithEmail(
      email,
      profileId,
      {
        language: store.get(LANGUAGE_COOKIE)?.value,
        currency: store.get(CURRENCY_COOKIE)?.value,
      },
      { business: !isIdeaReturn(back), back },
    );
    console.log(
      JSON.stringify({
        event: "oauth_signin",
        provider: provider.id,
        account_id: session.account_id,
      }),
    );

    // Where it lands is the one rule every sign-in shares (lib/auth/landing).
    const response = NextResponse.redirect(new URL(landingPath(session, back), origin));
    response.cookies.delete(STATE_COOKIE);
    response.cookies.delete(RETURN_COOKIE);
    response.cookies.set(AUTH_COOKIE, session.session_token, authCookieOptions());
    if (session.language) {
      response.cookies.set(LANGUAGE_COOKIE, session.language, languageCookieOptions());
    }
    if (session.profile_id) {
      response.cookies.set(
        INTAKE_COOKIE,
        signProfileCookie(session.profile_id),
        intakeCookieOptions(),
      );
    }
    return response;
  } catch (error) {
    if (error instanceof AuthError) return fail(error.message);
    console.error(
      JSON.stringify({
        event: "oauth_callback_failed",
        provider: providerId,
        ...logSafeError(error),
      }),
    );
    return fail("something went wrong on our side: the email link still works");
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  const { provider } = await params;
  const q = request.nextUrl.searchParams;
  return finish(request, provider, q.get("code"), q.get("state"), q.get("error"));
}

/** Apple's form_post lands here. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  const { provider } = await params;
  const form = await request.formData();
  const field = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v : null;
  };
  return finish(request, provider, field("code"), field("state"), field("error"));
}
