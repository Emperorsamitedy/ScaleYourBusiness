// A stand-in Google for the one-button sign-in (task 120). Tests and nothing
// else: no network. The shapes follow Google's pages as read on 2026-12-28
// (specs/google-one-button-v1.md); no real answer was captured.
//
// allow() is the person at Google's own screen: it reads the address ScaleX
// sent them to and gives back the one Google returns them to. A code works
// once, and only with the verifier its challenge was made from. Whatever isn't
// one of the addresses ScaleX may call is answered 404 and recorded.

import { createHash } from "node:crypto";

const ANALYTICS = "https://www.googleapis.com/auth/analytics.readonly";
const SEARCH = "https://www.googleapis.com/auth/webmasters.readonly";

export interface FakeGoogleDataOptions {
  properties?: { id: string; name: string; web?: string[] }[];
  sites?: { siteUrl: string; permissionLevel?: string }[];
  /** False: the answer to a code carries no refresh token. */
  lasting?: boolean;
  /** A status every request to one of these answers with instead. */
  fail?: Partial<
    Record<"accountSummaries" | "dataStreams" | "sites" | "runReport" | "query", number>
  >;
  pageSize?: number;
}

export interface FakeGoogleData {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** Every request: the address, and the form's grant_type where it had one. */
  requests: { method: string; url: string; grant: string | null }[];
  /** The person allows some permissions on Google's screen; the callback address comes back. */
  allow: (authorizeUrl: string, scopes?: string[]) => URL;
  /** The person took access away, or it ran out. */
  end: () => void;
  /** Tokens given back. */
  revoked: string[];
  options: FakeGoogleDataOptions;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function fakeGoogleData(options: FakeGoogleDataOptions = {}): FakeGoogleData {
  const requests: FakeGoogleData["requests"] = [];
  const revoked: string[] = [];
  const codes = new Map<string, { scopes: string[]; challenge: string; redirect: string }>();
  const refresh = new Map<string, string[]>();
  const access = new Map<string, string[]>();
  let n = 0;

  const grant = (scopes: string[]) => {
    const token = `ya29.data-${++n}`;
    access.set(token, scopes);
    return { access_token: token, expires_in: 3599, token_type: "Bearer", scope: scopes.join(" ") };
  };

  const answer = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init.method ?? "GET").toUpperCase();
    const isForm = url.hostname === "oauth2.googleapis.com";
    const form = new URLSearchParams(isForm ? String(init.body ?? "") : "");
    requests.push({ method, url: url.toString(), grant: form.get("grant_type") });
    const at = `${method} ${url.origin}${url.pathname}`;

    if (at === "POST https://oauth2.googleapis.com/token") {
      if (form.get("client_secret") !== "test-secret")
        return json(401, { error: "invalid_client" });
      if (form.get("grant_type") === "refresh_token") {
        const scopes = refresh.get(form.get("refresh_token") ?? "");
        return scopes ? json(200, grant(scopes)) : json(400, { error: "invalid_grant" });
      }
      const code = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      const challenge = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      if (!code || code.challenge !== challenge || code.redirect !== form.get("redirect_uri")) {
        return json(400, { error: "invalid_grant" });
      }
      const lasting = `1//fake-refresh-${++n}`;
      if (options.lasting !== false) refresh.set(lasting, code.scopes);
      return json(200, {
        ...grant(code.scopes),
        ...(options.lasting !== false ? { refresh_token: lasting } : {}),
      });
    }
    if (at === "POST https://oauth2.googleapis.com/revoke") {
      const token = form.get("token") ?? "";
      if (!refresh.has(token) && !access.has(token)) return json(400, { error: "invalid_token" });
      revoked.push(token);
      refresh.delete(token);
      return json(200, {});
    }

    const bearer = new Headers(init.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
    const scopes = access.get(bearer);
    if (at === "POST https://oauth2.googleapis.com/tokeninfo") {
      return scopes
        ? json(200, { scope: scopes.join(" ") })
        : json(400, { error: "invalid_token" });
    }
    if (!scopes) return json(401, { error: { code: 401 } });
    const need = (scope: string, name: keyof NonNullable<FakeGoogleDataOptions["fail"]>) => {
      const status = options.fail?.[name] ?? (scopes.includes(scope) ? null : 403);
      return status === null ? null : json(status, { error: { code: status, message: "no" } });
    };
    const properties = options.properties ?? [];

    if (url.origin === "https://analyticsadmin.googleapis.com" && method === "GET") {
      if (url.pathname === "/v1beta/accountSummaries") {
        const size = options.pageSize ?? 200;
        const from = Number(url.searchParams.get("pageToken") ?? "0");
        return (
          need(ANALYTICS, "accountSummaries") ??
          json(200, {
            accountSummaries: [
              {
                account: "accounts/1",
                propertySummaries: properties
                  .slice(from, from + size)
                  .map((p) => ({ property: `properties/${p.id}`, displayName: p.name })),
              },
            ],
            ...(from + size < properties.length ? { nextPageToken: String(from + size) } : {}),
          })
        );
      }
      const id = /^\/v1beta\/properties\/(\d+)\/dataStreams$/.exec(url.pathname)?.[1];
      const property = properties.find((p) => p.id === id);
      if (property) {
        return (
          need(ANALYTICS, "dataStreams") ??
          json(200, {
            dataStreams: property.web
              ? property.web.map((defaultUri) => ({
                  type: "WEB_DATA_STREAM",
                  webStreamData: { defaultUri },
                }))
              : [{ type: "ANDROID_APP_DATA_STREAM" }],
          })
        );
      }
    }
    if (at === "GET https://www.googleapis.com/webmasters/v3/sites") {
      return (
        need(SEARCH, "sites") ??
        json(200, {
          siteEntry: (options.sites ?? []).map((s) => ({ permissionLevel: "siteOwner", ...s })),
        })
      );
    }
    const report = /^\/v1beta\/properties\/(\d+):runReport$/.exec(url.pathname)?.[1];
    if (url.origin === "https://analyticsdata.googleapis.com" && report !== undefined) {
      const known = properties.some((p) => p.id === report);
      return (
        need(ANALYTICS, "runReport") ??
        (known ? json(200, { rows: [], rowCount: 0 }) : json(403, { error: { code: 403 } }))
      );
    }
    const site = /^\/webmasters\/v3\/sites\/([^/]+)\/searchAnalytics\/query$/.exec(
      url.pathname,
    )?.[1];
    if (url.origin === "https://searchconsole.googleapis.com" && site !== undefined) {
      const known = (options.sites ?? []).some((s) => s.siteUrl === decodeURIComponent(site));
      return (
        need(SEARCH, "query") ??
        (known ? json(200, { rows: [] }) : json(403, { error: { code: 403 } }))
      );
    }
    return json(404, { error: { code: 404 } });
  };

  return {
    fetch: answer,
    requests,
    revoked,
    options,
    allow: (authorizeUrl, scopes) => {
      const to = new URL(authorizeUrl);
      const code = `4/fake-${++n}`;
      codes.set(code, {
        scopes: scopes ?? (to.searchParams.get("scope") ?? "").split(" "),
        challenge: to.searchParams.get("code_challenge") ?? "",
        redirect: to.searchParams.get("redirect_uri") ?? "",
      });
      const back = new URL(to.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("code", code);
      back.searchParams.set("state", to.searchParams.get("state") ?? "");
      return back;
    },
    end: () => refresh.clear(),
  };
}
