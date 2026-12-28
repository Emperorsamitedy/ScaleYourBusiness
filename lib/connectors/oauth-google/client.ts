// Google's side of "Continue with Google" for Analytics and Search Console
// (task 120, specs/google-one-button-v1.md). Reads only.
//
// Every request goes through send(), which lets out nothing that isn't one of
// the five below: the token endpoint, the revoke endpoint, and three lists of
// what the signed-in account can see. The daily figures themselves are read by
// the connectors (lib/connectors/providers), each behind its own fence.
//
// No line logs a token, a code, the client secret or a page of Google's
// answer: only which request it was and the status.

import type { GoogleDataEnv } from "../../env";

export const GOOGLE_DATA_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";

interface Endpoint {
  method: "GET" | "POST";
  origin: string;
  path: RegExp;
}

/** THE FENCE. */
export const GOOGLE_DATA_ENDPOINTS = {
  token: { method: "POST", origin: "https://oauth2.googleapis.com", path: /^\/token$/ },
  revoke: { method: "POST", origin: "https://oauth2.googleapis.com", path: /^\/revoke$/ },
  properties: {
    method: "GET",
    origin: "https://analyticsadmin.googleapis.com",
    path: /^\/v1beta\/accountSummaries$/,
  },
  streams: {
    method: "GET",
    origin: "https://analyticsadmin.googleapis.com",
    path: /^\/v1beta\/properties\/\d+\/dataStreams$/,
  },
  sites: {
    method: "GET",
    origin: "https://www.googleapis.com",
    path: /^\/webmasters\/v3\/sites$/,
  },
} as const satisfies Record<string, Endpoint>;

export type GoogleDataEndpoint = keyof typeof GOOGLE_DATA_ENDPOINTS;

/** Pure: which of the five a request is, or null when it is none and must not leave. */
export function endpointOf(method: string, url: string): GoogleDataEndpoint | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.username !== "" || u.password !== "" || u.hash !== "") return null;
  for (const [id, e] of Object.entries(GOOGLE_DATA_ENDPOINTS) as [GoogleDataEndpoint, Endpoint][]) {
    if (method === e.method && u.origin === e.origin && e.path.test(u.pathname)) return id;
  }
  return null;
}

export type GoogleDataFailure = "fence" | "auth" | "permission" | "busy" | "refused";

export class GoogleDataError extends Error {
  readonly kind: GoogleDataFailure;
  readonly status: number | null;
  constructor(kind: GoogleDataFailure, message: string, status: number | null = null) {
    super(message);
    this.name = "GoogleDataError";
    this.kind = kind;
    this.status = status;
  }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export const GOOGLE_DATA_TIMEOUT_MS = 12_000;
/** A list Google was too busy for is asked for once more; a code or a renewal never is. */
export const GOOGLE_DATA_READ_ATTEMPTS = 2;

function failure(id: GoogleDataEndpoint, status: number, body: unknown): GoogleDataError {
  const error = (body as { error?: unknown } | null)?.error;
  if (status === 401 || (id === "token" && status === 400 && error === "invalid_grant")) {
    return new GoogleDataError("auth", "Google didn't accept the sign-in.", status);
  }
  if (status === 403) return new GoogleDataError("permission", "Google didn't allow it.", status);
  if (status === 429 || status >= 500) {
    return new GoogleDataError("busy", "Google was busy or didn't answer.", status);
  }
  return new GoogleDataError("refused", "Google refused the request.", status);
}

async function send(
  id: GoogleDataEndpoint,
  url: string,
  init: { token?: string; form?: URLSearchParams },
  fetchImpl: FetchLike = fetch,
): Promise<unknown> {
  const { method } = GOOGLE_DATA_ENDPOINTS[id];
  if (endpointOf(method, url) !== id) {
    throw new GoogleDataError("fence", "refusing a request that isn't on ScaleX's list");
  }
  const attempts = method === "GET" ? GOOGLE_DATA_READ_ATTEMPTS : 1;
  let last = new GoogleDataError("busy", "Google was busy or didn't answer.");
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method,
        headers: {
          accept: "application/json",
          ...(init.token !== undefined ? { authorization: `Bearer ${init.token}` } : {}),
          ...(init.form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
        },
        ...(init.form ? { body: init.form.toString() } : {}),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(GOOGLE_DATA_TIMEOUT_MS),
      });
    } catch {
      continue;
    }
    const body = (await res.json().catch(() => null)) as unknown;
    if (res.ok) return body;
    last = failure(id, res.status, body);
    console.log(
      JSON.stringify({ event: "google_data_request_failed", endpoint: id, status: res.status }),
    );
    if (last.kind !== "busy") throw last;
  }
  throw last;
}

/* ── the sign-in ── */

export interface GoogleDataTokens {
  access_token: string;
  /** Only from a code, and only when Google gives lasting access. */
  refresh_token: string | null;
  /** What Google says the person allowed. */
  scopes: string[];
}

type Client = Pick<GoogleDataEnv, "client_id" | "client_secret">;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

function readTokens(body: unknown): GoogleDataTokens {
  const t = (body ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof t[key] === "string" ? t[key] : "");
  if (text("access_token") === "") {
    throw new GoogleDataError("refused", "Google's answer had no access in it.");
  }
  return {
    access_token: text("access_token"),
    refresh_token: text("refresh_token") || null,
    scopes: [...new Set(text("scope").split(/\s+/).filter(Boolean))],
  };
}

export async function exchangeCode(
  client: Client,
  args: { code: string; redirectUri: string; codeVerifier: string },
  fetchImpl?: FetchLike,
): Promise<GoogleDataTokens> {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: args.code,
    redirect_uri: args.redirectUri,
    client_id: client.client_id,
    client_secret: client.client_secret,
    code_verifier: args.codeVerifier,
  });
  return readTokens(await send("token", TOKEN_URL, { form }, fetchImpl));
}

export async function renewAccess(
  client: Client,
  refreshToken: string,
  fetchImpl?: FetchLike,
): Promise<GoogleDataTokens> {
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: client.client_id,
    client_secret: client.client_secret,
  });
  return readTokens(await send("token", TOKEN_URL, { form }, fetchImpl));
}

/** Google is told the access is given back. The token travels in the body, never in the address. */
export async function revokeAtGoogle(token: string, fetchImpl?: FetchLike): Promise<void> {
  await send("revoke", REVOKE_URL, { form: new URLSearchParams({ token }) }, fetchImpl);
}

/* ── what the account can see ── */

/** Pages of 200 properties; more than this is no small business's list. */
const PROPERTY_PAGES = 3;

export interface GaProperty {
  id: string;
  name: string;
}

export async function listProperties(token: string, fetchImpl?: FetchLike): Promise<GaProperty[]> {
  const found = new Map<string, GaProperty>();
  let pageToken = "";
  for (let page = 0; page < PROPERTY_PAGES; page++) {
    const url = new URL("https://analyticsadmin.googleapis.com/v1beta/accountSummaries");
    url.searchParams.set("pageSize", "200");
    if (pageToken !== "") url.searchParams.set("pageToken", pageToken);
    const body = (await send("properties", url.toString(), { token }, fetchImpl)) as {
      accountSummaries?: { propertySummaries?: { property?: unknown; displayName?: unknown }[] }[];
      nextPageToken?: unknown;
    } | null;
    for (const account of body?.accountSummaries ?? []) {
      for (const p of account.propertySummaries ?? []) {
        const id = /^properties\/(\d{4,})$/.exec(String(p.property ?? ""))?.[1];
        if (id === undefined) continue;
        found.set(id, { id, name: typeof p.displayName === "string" ? p.displayName : "" });
      }
    }
    pageToken = typeof body?.nextPageToken === "string" ? body.nextPageToken : "";
    if (pageToken === "") break;
  }
  return [...found.values()];
}

/** The websites a property measures; empty for one that only measures an app. */
export async function listWebAddresses(
  token: string,
  propertyId: string,
  fetchImpl?: FetchLike,
): Promise<string[]> {
  const url = `https://analyticsadmin.googleapis.com/v1beta/properties/${propertyId}/dataStreams?pageSize=200`;
  const body = (await send("streams", url, { token }, fetchImpl)) as {
    dataStreams?: { type?: unknown; webStreamData?: { defaultUri?: unknown } }[];
  } | null;
  return (body?.dataStreams ?? [])
    .filter((s) => s.type === "WEB_DATA_STREAM")
    .map((s) =>
      typeof s.webStreamData?.defaultUri === "string" ? s.webStreamData.defaultUri : "",
    );
}

/** The Search Console sites this account may read: addresses and whole domains, never a social profile. */
export async function listSites(token: string, fetchImpl?: FetchLike): Promise<string[]> {
  const body = (await send(
    "sites",
    "https://www.googleapis.com/webmasters/v3/sites",
    { token },
    fetchImpl,
  )) as { siteEntry?: { siteUrl?: unknown; permissionLevel?: unknown }[] } | null;
  return (body?.siteEntry ?? []).flatMap((s) =>
    typeof s.siteUrl === "string" &&
    /^(https?:\/\/|sc-domain:)/.test(s.siteUrl) &&
    s.permissionLevel !== "siteUnverifiedUser"
      ? [s.siteUrl]
      : [],
  );
}
