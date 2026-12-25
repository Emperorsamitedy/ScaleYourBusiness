// Instagram's own sign-in (owner, 2026-12-15: "we gotta login thru password
// tho not thru facebook", then "Yes, build it"). The facts are in
// specs/instagram-login-api-v1.md, each marked verified or not.
//
// This file holds the SIGN-IN calls only: the code exchanged for a token,
// the token swapped for a 60-day one, refreshed, and the account read.
// Publishing reuses the Instagram path in ./meta (createInstagramLoginPublish),
// pointed at graph.instagram.com and fenced to its six publishing requests.
//
// The person types their password on instagram.com, never on ScaleX. ScaleX
// holds the token, encrypted like every execute secret. No line logs a
// token, a code or the app secret.

import { ExecutionConnectionError, verifyExecutionScopes } from "../verify";
import { INSTAGRAM_GRAPH_ORIGIN, META_EXEC_API_VERSION } from "./meta";

export const INSTAGRAM_PROVIDER = "instagram_publish" as const;
export const INSTAGRAM_AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
export const INSTAGRAM_TOKEN_URL = "https://api.instagram.com/oauth/access_token";
export const INSTAGRAM_TIMEOUT_MS = 20_000;
/** A long-lived token lasts 60 days; refresh once it has under this long left. */
export const INSTAGRAM_REFRESH_WHEN_LEFT_MS = 45 * 86_400_000;
/** Instagram refuses to refresh a token less than 24 hours old. */
export const INSTAGRAM_REFRESH_MIN_AGE_MS = 24 * 3_600_000;

/**
 * Every sign-in request this file may send. Publishing requests live in
 * ./meta's INSTAGRAM_LOGIN_REQUESTS. The test scans this source for any
 * other host or path.
 */
export const INSTAGRAM_LOGIN_CALLS = {
  code_exchange: { method: "POST", url: INSTAGRAM_TOKEN_URL },
  long_lived: { method: "GET", url: `${INSTAGRAM_GRAPH_ORIGIN}/access_token` },
  refresh: { method: "GET", url: `${INSTAGRAM_GRAPH_ORIGIN}/refresh_access_token` },
  me: { method: "GET", url: `${INSTAGRAM_GRAPH_ORIGIN}/${META_EXEC_API_VERSION}/me` },
} as const;

export interface InstagramApp {
  app_id: string;
  app_secret: string;
}

export interface InstagramRequestInit {
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
}

export interface InstagramResponse {
  status: number;
  json(): Promise<unknown>;
}

export type InstagramFetch = (
  url: string,
  init: InstagramRequestInit,
) => Promise<InstagramResponse>;

const defaultFetch: InstagramFetch = async (url, init) => {
  const response = await fetch(url, {
    method: init.method,
    headers: init.headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(INSTAGRAM_TIMEOUT_MS),
  });
  return { status: response.status, json: () => response.json() as Promise<unknown> };
};

/** Instagram refused or didn't answer a sign-in call. The message is safe to show. */
export class InstagramRequestError extends ExecutionConnectionError {
  /** True when the token itself is no good (expired, revoked): the connection pauses. */
  readonly auth: boolean;
  constructor(message: string, status: number, auth = false) {
    super(message, status);
    this.name = "InstagramRequestError";
    this.auth = auth;
  }
}

/** What the encrypted secret of an instagram_publish connection holds. */
export interface InstagramCredential {
  v: 1;
  access_token: string;
  /** The professional account id publishing uses (/me's user_id). */
  ig_user_id: string;
  username: string | null;
  scopes: string[];
  /** When this token was issued or last refreshed, ms. */
  issued_at: number;
  expires_at: number;
}

export function parseInstagramCredential(plain: string): InstagramCredential {
  let s: Record<string, unknown>;
  try {
    s = JSON.parse(plain) as Record<string, unknown>;
  } catch {
    throw new ExecutionConnectionError("instagram: the stored sign-in can't be read", 500);
  }
  const str = (k: string) => typeof s[k] === "string" && s[k] !== "";
  const num = (k: string) => typeof s[k] === "number" && Number.isFinite(s[k]);
  if (
    s["v"] !== 1 ||
    !str("access_token") ||
    !str("ig_user_id") ||
    !Array.isArray(s["scopes"]) ||
    !num("issued_at") ||
    !num("expires_at")
  ) {
    throw new ExecutionConnectionError("instagram: the stored sign-in can't be read", 500);
  }
  return {
    v: 1,
    access_token: s["access_token"] as string,
    ig_user_id: s["ig_user_id"] as string,
    username: typeof s["username"] === "string" ? s["username"] : null,
    scopes: (s["scopes"] as unknown[]).filter((x): x is string => typeof x === "string"),
    issued_at: s["issued_at"] as number,
    expires_at: s["expires_at"] as number,
  };
}

/** Pure: Instagram's comma-separated permissions (or an array) as a clean list. */
export function permissionList(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string")
    : typeof raw === "string"
      ? raw.split(/[,\s]+/)
      : [];
  return [...new Set(parts.map((p) => p.trim()).filter((p) => p !== ""))].sort();
}

/** Pure: a code from the redirect, without the "#_" Instagram may append. */
export function cleanCode(code: string): string {
  return code.replace(/#_?$/, "");
}

/** Pure: the code exchange's answer, wrapped in data[] (as documented) or not. */
export function parseCodeExchange(body: unknown): {
  access_token: string;
  user_id: string | null;
  permissions: string[];
} {
  const top = (body ?? {}) as Record<string, unknown>;
  const row = (
    Array.isArray(top["data"]) && top["data"].length > 0 ? top["data"][0] : top
  ) as Record<string, unknown>;
  const token = row["access_token"];
  if (typeof token !== "string" || token === "" || /\s/.test(token)) {
    throw new InstagramRequestError("Instagram's sign-in returned no usable token.", 502);
  }
  const uid = row["user_id"];
  return {
    access_token: token,
    user_id: typeof uid === "string" ? uid : typeof uid === "number" ? String(uid) : null,
    permissions: permissionList(row["permissions"]),
  };
}

function tokenAnswer(body: unknown, now: Date): { access_token: string; expires_at: number } {
  const b = (body ?? {}) as Record<string, unknown>;
  const token = b["access_token"];
  const expires = b["expires_in"];
  if (typeof token !== "string" || token === "" || /\s/.test(token)) {
    throw new InstagramRequestError("Instagram returned no usable token.", 502);
  }
  const seconds = typeof expires === "number" && expires > 0 ? expires : 60 * 86_400;
  return { access_token: token, expires_at: now.getTime() + seconds * 1000 };
}

/** The error text Instagram gave, reduced to a closed sentence; never echoes a token. */
function refusal(status: number, body: unknown): InstagramRequestError {
  const b = (body ?? {}) as Record<string, unknown>;
  const err = (b["error"] ?? {}) as Record<string, unknown>;
  const code =
    typeof err["code"] === "number"
      ? err["code"]
      : typeof b["code"] === "number"
        ? b["code"]
        : null;
  const type = String(err["type"] ?? b["error_type"] ?? "");
  // 190: the token is invalid or expired. OAuthException on a 400: the code or token is no good.
  const auth = code === 190 || (status === 400 && type === "OAuthException");
  if (status >= 500 || status === 0) {
    return new InstagramRequestError("Instagram didn't answer. Try again in a minute.", 503);
  }
  return new InstagramRequestError(
    auth
      ? "Instagram refused the sign-in: it expired or was withdrawn. Sign in with Instagram again on Connected platforms."
      : "Instagram refused the request.",
    auth ? 422 : 502,
    auth,
  );
}

export interface InstagramCalls {
  /** The code from the redirect → a short-lived token, the user id and the granted scopes. */
  exchangeCode(
    code: string,
    redirectUri: string,
  ): Promise<{ access_token: string; user_id: string | null; permissions: string[] }>;
  /** A short-lived token → a 60-day one. */
  longLived(shortToken: string, now: Date): Promise<{ access_token: string; expires_at: number }>;
  /** A long-lived token → a fresh 60-day one. */
  refresh(token: string, now: Date): Promise<{ access_token: string; expires_at: number }>;
  /** Who the token belongs to: the professional account's id and username. */
  me(
    token: string,
  ): Promise<{ ig_user_id: string; username: string | null; account_type: string | null }>;
}

export function createInstagramCalls(opts: {
  app: () => InstagramApp | null;
  fetch?: InstagramFetch;
}): InstagramCalls {
  const doFetch = opts.fetch ?? defaultFetch;
  const app = (): InstagramApp => {
    const a = opts.app();
    if (a === null) throw new InstagramRequestError("Instagram sign-in isn't set up yet.", 503);
    return a;
  };
  async function call(url: string, init: InstagramRequestInit): Promise<unknown> {
    let response: InstagramResponse;
    try {
      response = await doFetch(url, init);
    } catch {
      throw new InstagramRequestError("Instagram didn't answer. Try again in a minute.", 503);
    }
    const body = await response.json().catch(() => null);
    if (response.status !== 200 || body === null || (body as { error?: unknown }).error) {
      throw refusal(response.status, body);
    }
    return body;
  }
  const get = (url: string, params: Record<string, string>) =>
    call(`${url}?${new URLSearchParams(params).toString()}`, {
      method: "GET",
      headers: { accept: "application/json" },
    });

  return {
    async exchangeCode(code, redirectUri) {
      const a = app();
      const body = await call(INSTAGRAM_LOGIN_CALLS.code_exchange.url, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          client_id: a.app_id,
          client_secret: a.app_secret,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
          code: cleanCode(code),
        }).toString(),
      });
      return parseCodeExchange(body);
    },
    async longLived(shortToken, now) {
      const a = app();
      return tokenAnswer(
        await get(INSTAGRAM_LOGIN_CALLS.long_lived.url, {
          grant_type: "ig_exchange_token",
          client_secret: a.app_secret,
          access_token: shortToken,
        }),
        now,
      );
    },
    async refresh(token, now) {
      return tokenAnswer(
        await get(INSTAGRAM_LOGIN_CALLS.refresh.url, {
          grant_type: "ig_refresh_token",
          access_token: token,
        }),
        now,
      );
    },
    async me(token) {
      const body = (await get(INSTAGRAM_LOGIN_CALLS.me.url, {
        fields: "id,user_id,username,account_type",
        access_token: token,
      })) as Record<string, unknown>;
      const asId = (v: unknown) =>
        typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : null;
      // The spec marks which field names the publishing id as unverified: user_id first.
      const id = asId(body["user_id"]) ?? asId(body["id"]);
      if (id === null) {
        throw new InstagramRequestError("Instagram didn't say which account signed in.", 502);
      }
      return {
        ig_user_id: id,
        username: typeof body["username"] === "string" ? body["username"] : null,
        account_type: typeof body["account_type"] === "string" ? body["account_type"] : null,
      };
    },
  };
}

/** Pure: refresh now? Under 45 days left, and Instagram's 24-hour minimum age passed. */
export function refreshDue(
  cred: Pick<InstagramCredential, "issued_at" | "expires_at">,
  now: Date,
): boolean {
  const t = now.getTime();
  return (
    t - cred.issued_at >= INSTAGRAM_REFRESH_MIN_AGE_MS &&
    cred.expires_at - t < INSTAGRAM_REFRESH_WHEN_LEFT_MS
  );
}

/** Pure: the stored credential for a new grant, its scopes matched EXACTLY to the registry first. */
export function credentialFromGrant(args: {
  access_token: string;
  expires_at: number;
  ig_user_id: string;
  username: string | null;
  permissions: readonly string[];
  now: Date;
}): InstagramCredential {
  verifyExecutionScopes(INSTAGRAM_PROVIDER, args.permissions);
  return {
    v: 1,
    access_token: args.access_token,
    ig_user_id: args.ig_user_id,
    username: args.username,
    scopes: [...args.permissions].sort(),
    issued_at: args.now.getTime(),
    expires_at: args.expires_at,
  };
}

export const instagramCalls: InstagramCalls = createInstagramCalls({
  app: () => {
    // Read at call time, so a key added on Vercel works without a code change.
    const id = process.env.INSTAGRAM_APP_ID?.trim() ?? "";
    const secret = process.env.INSTAGRAM_APP_SECRET?.trim() ?? "";
    return id === "" || secret === "" ? null : { app_id: id, app_secret: secret };
  },
});
