// What is stored for a connection made with "Continue with Google" (task 120).
//
// The key-file way stores { property_id, service_account_json }. This way
// stores { property_id, google: { v: 1, refresh_token } } (or site_url), the
// refresh token encrypted with the rest of the secret. The connectors
// (providers/ga4.ts, providers/search-console.ts) read either shape and ask
// Google the same questions with either.
//
// One sign-in gives both read-only permissions, so each connection's token
// carries its sibling's too. withoutSibling takes that one name off what a
// connection reports; anything else a token carries stays on, and
// verifyGrantedScopes refuses it (lib/connectors/scopes.ts).

import { googleDataEnv } from "../../env";
import { AccessEndedError } from "../oauth/errors";
import { ProviderError } from "../provider";
import { SCOPE_REGISTRY } from "../scopes";

export const GOOGLE_DATA_PROVIDERS = ["ga4", "search_console"] as const;
export type GoogleDataProvider = (typeof GOOGLE_DATA_PROVIDERS)[number];

export function isGoogleDataProvider(id: unknown): id is GoogleDataProvider {
  return id === "ga4" || id === "search_console";
}

/** The one permission each connection reads with, from the registry itself. */
export const GOOGLE_DATA_SCOPE: Readonly<Record<GoogleDataProvider, string>> = {
  ga4: SCOPE_REGISTRY.ga4[0],
  search_console: SCOPE_REGISTRY.search_console[0],
};

export interface GoogleGrant {
  refresh_token: string;
}

/** Pure: the sign-in's part of a stored secret, or null for a key file. */
export function grantIn(secret: Readonly<Record<string, unknown>>): GoogleGrant | null {
  const google = secret["google"];
  if (typeof google !== "object" || google === null) return null;
  const { v, refresh_token } = google as Record<string, unknown>;
  return v === 1 && typeof refresh_token === "string" && refresh_token !== ""
    ? { refresh_token }
    : null;
}

/** Pure: whether a secret, as text, claims to be a sign-in's. The paste box refuses one. */
export function claimsGrant(secret: string): boolean {
  try {
    const parsed = JSON.parse(secret.trim()) as Record<string, unknown> | null;
    return typeof parsed === "object" && parsed !== null && "google" in parsed;
  } catch {
    return false;
  }
}

/** Pure: the refresh token in a stored secret, or null. */
export function refreshTokenIn(secret: string): string | null {
  try {
    const parsed = JSON.parse(secret) as Record<string, unknown> | null;
    return parsed === null ? null : (grantIn(parsed)?.refresh_token ?? null);
  } catch {
    return null;
  }
}

/** What connect() is handed for one of the two, the website already chosen. */
export function grantSecret(provider: GoogleDataProvider, ref: string, refresh: string): string {
  return JSON.stringify({
    [provider === "ga4" ? "property_id" : "site_url"]: ref,
    google: { v: 1, refresh_token: refresh },
  });
}

/** Pure: the granted permissions without the sibling's read-only one, and nothing else taken off. */
export function withoutSibling(provider: GoogleDataProvider, granted: readonly string[]): string[] {
  const sibling = GOOGLE_DATA_SCOPE[provider === "ga4" ? "search_console" : "ga4"];
  return granted.filter((s) => s !== sibling);
}

/** The form that renews access, or null while ScaleX's Google app isn't set up. */
export function renewalForm(grant: GoogleGrant): string | null {
  const env = googleDataEnv();
  if (env === null) return null;
  return new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: grant.refresh_token,
    client_id: env.client_id,
    client_secret: env.client_secret,
  }).toString();
}

/**
 * Pure: why access wasn't renewed. Access the person took away, or that ran
 * out, ends the connection at once (lib/connectors/sync.ts): only signing in
 * again helps. Anything else is tried again on the next read, `answer` null
 * when Google wasn't asked because ScaleX's app isn't set up.
 */
export function renewalError(
  prefix: string,
  answer: { status: number; body: unknown } | null,
): ProviderError {
  const error = (answer?.body as { error?: unknown } | null | undefined)?.error;
  return answer?.status === 400 && error === "invalid_grant"
    ? new AccessEndedError(prefix)
    : new ProviderError(`${prefix}: ScaleX couldn't renew its access just now`);
}
