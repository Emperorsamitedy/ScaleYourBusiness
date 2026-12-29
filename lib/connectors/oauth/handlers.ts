// The routes of one-button connecting, shared by the platforms' own folders
// under app/api/connections. Each answer takes the owner's browser somewhere:
// out to the platform, or back to /connections with a closed code.

import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../auth/access";
import { requireRole } from "../../auth/roles";
import { appOriginOf, isSameOriginPost } from "../../auth/same-origin";
import { escapeHtml } from "../../email/layout";
import { ATTEMPT_TTL_MS } from "./attempts";
import type { OneButtonConfig } from "./config";
import { isLocal, oneButtonConfig } from "./config";
import {
  beginOneButton,
  dropOneButton,
  finishOneButton,
  openFromShopify,
  reasonFor,
  takeWooKeys,
} from "./flow";
import type { OneButtonPlatform, OneButtonReason, OneButtonResult } from "./platforms";
import { oneButtonReturn } from "./platforms";

const cookieName = (platform: OneButtonPlatform): string => `scalex_connect_${platform}`;

/** The browser's half of a press: read by our server only, and only under this platform's address. */
function keepNonce(
  response: NextResponse,
  config: OneButtonConfig,
  nonce: string,
  maxAge = ATTEMPT_TTL_MS / 1000,
): NextResponse {
  response.cookies.set(cookieName(config.platform), nonce, {
    httpOnly: true,
    // The platform sends the owner back with a plain visit, which "lax" lets carry it.
    sameSite: "lax",
    secure: !isLocal(config.origin),
    path: `/api/connections/${config.platform}`,
    maxAge,
  });
  return response;
}

function back(request: NextRequest, result: OneButtonResult): NextResponse {
  const origin = oneButtonConfig(result.platform)?.origin ?? appOriginOf(request.url);
  return NextResponse.redirect(oneButtonReturn(origin, result), 303);
}

const failed = (
  request: NextRequest,
  platform: OneButtonPlatform,
  reason: OneButtonReason,
): NextResponse => back(request, { platform, kind: "failed", reason });

/**
 * Out to the platform, by a page that leaves at once rather than a redirect.
 * The app's own policy (next.config.ts, form-action) lets a submitted form be
 * redirected only to the sign-in pages it names, and Chrome stops any other
 * without a word. A shop's own website can't be named there beforehand, and
 * the platforms move a person on between addresses of theirs. The link is for
 * a browser that doesn't leave by itself.
 */
export function leaveFor(url: string): NextResponse {
  const to = escapeHtml(url);
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="0;url=${to}"><title>ScaleX</title></head><body><a href="${to}">${escapeHtml(new URL(url).host)}</a></body></html>`;
  return new NextResponse(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

/** POST …/start: the button. A form on our own page, by someone who may connect. */
export function startHandler(platform: OneButtonPlatform) {
  return async (request: NextRequest): Promise<NextResponse> => {
    if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
      console.warn(
        JSON.stringify({ event: "one_button_start_refused", account_id: null, provider: platform }),
      );
      return failed(request, platform, "start_here");
    }
    const access = await resolveAccess();
    const session = access?.session ?? null;
    if (session === null) return failed(request, platform, "signed_out");
    if (requireRole(session, "connections.manage")) return failed(request, platform, "owner_only");
    const config = oneButtonConfig(platform);
    if (config === null) return failed(request, platform, "unavailable");
    const form = await request.formData().catch(() => null);
    try {
      const { url, nonce } = await beginOneButton({
        accountId: session.account_id,
        config,
        address: form?.get("address") ?? null,
      });
      const response = leaveFor(url);
      return nonce === null ? response : keepNonce(response, config, nonce);
    } catch (error) {
      return failed(request, platform, reasonFor(error, session.account_id));
    }
  };
}

/** GET …/start: a link can't press the button; it leads to it. */
export function startLinkHandler(platform: OneButtonPlatform) {
  return async (request: NextRequest): Promise<NextResponse> =>
    failed(request, platform, "start_here");
}

/** GET …/callback: the owner is back from the platform. */
export function callbackHandler(platform: OneButtonPlatform) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const config = oneButtonConfig(platform);
    if (config === null) return failed(request, platform, "unavailable");
    const session = (await resolveAccess())?.session ?? null;
    if (session !== null && requireRole(session, "connections.manage")) {
      await dropOneButton(platform, request.nextUrl.searchParams);
      return keepNonce(failed(request, platform, "owner_only"), config, "", 0);
    }
    const nonce = (await cookies()).get(cookieName(platform))?.value ?? null;
    const outcome = await finishOneButton({
      accountId: session?.account_id ?? null,
      config,
      query: request.nextUrl.searchParams,
      nonce,
    });
    const result: OneButtonResult =
      outcome.kind === "failed"
        ? { platform, kind: "failed", reason: outcome.reason }
        : { platform, kind: outcome.kind };
    // Used, whatever came of it.
    return keepNonce(back(request, result), config, "", 0);
  };
}

/** GET /api/connections/shopify/open: Shopify opened ScaleX, its address signed. */
export async function shopifyOpenHandler(request: NextRequest): Promise<NextResponse> {
  const config = oneButtonConfig("shopify");
  if (config === null) return failed(request, "shopify", "unavailable");
  const session = (await resolveAccess())?.session ?? null;
  if (session !== null && requireRole(session, "connections.manage")) {
    return failed(request, "shopify", "owner_only");
  }
  try {
    const opened = await openFromShopify({
      accountId: session?.account_id ?? null,
      config,
      query: request.nextUrl.searchParams,
    });
    if (opened.kind === "home") {
      return NextResponse.redirect(new URL("/connections", config.origin), 303);
    }
    const response = NextResponse.redirect(opened.url, 303);
    return opened.nonce === null ? response : keepNonce(response, config, opened.nonce);
  } catch (error) {
    return failed(request, "shopify", reasonFor(error, session?.account_id ?? null));
  }
}

/** What a shop's server may send: a key is a few hundred characters. */
const MAX_KEYS_BYTES = 4_000;

/**
 * POST /api/connections/woocommerce/keys: the owner's own shop hands over the
 * key it just made. No browser and no session: the signed state in it says
 * whose press it answers. Anything but a 200 makes the shop delete the key.
 */
export async function wooKeysHandler(request: NextRequest): Promise<NextResponse> {
  const refuse = (status: number) => NextResponse.json({ ok: false }, { status });
  if (oneButtonConfig("woocommerce") === null) return refuse(404);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_KEYS_BYTES) return refuse(413);
  const text = await request.text().catch(() => "");
  if (text.length > MAX_KEYS_BYTES) return refuse(413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse(422);
  }
  return (await takeWooKeys(body)) ? NextResponse.json({ ok: true }) : refuse(422);
}
