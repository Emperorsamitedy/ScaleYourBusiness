// The one way one-button connecting talks to a platform: a POST to that
// platform's token address, and nothing else. No redirect is followed, a stall
// ends, and what came back is handed over as data.

export interface TokenRequest {
  headers: Record<string, string>;
  body: string;
}
export interface TokenResponse {
  status: number;
  json(): Promise<unknown>;
}
export type TokenFetch = (url: string, init: TokenRequest) => Promise<TokenResponse>;

export const TOKEN_TIMEOUT_MS = 15_000;
/** A renewal may be asked again; a code works once, so it is traded once. */
export const RENEW_ATTEMPTS = 3;

const live: TokenFetch = async (url, init) => {
  const response = await fetch(url, {
    method: "POST",
    headers: init.headers,
    body: init.body,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
  });
  return { status: response.status, json: () => response.json() as Promise<unknown> };
};

let current: TokenFetch = live;

/** Test seam, like overrideProviderForTests: a fake token server. Returns the restore function. */
export function overrideTokenFetchForTests(fake: TokenFetch): () => void {
  current = fake;
  return () => {
    current = live;
  };
}

export type TokenAnswer =
  { kind: "answer"; status: number; body: Record<string, unknown> } | { kind: "no_answer" };

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Ask, at most `attempts` times: only silence, a rate limit and a server's own fault are asked again. */
export async function askToken(
  url: string,
  init: TokenRequest,
  attempts = 1,
  wait: (ms: number) => Promise<void> = pause,
): Promise<TokenAnswer> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await current(url, init).catch(() => null);
    const busy = response === null || response.status === 429 || response.status >= 500;
    if (busy && attempt < attempts) {
      await wait(300 * attempt);
      continue;
    }
    if (response === null || busy) return { kind: "no_answer" };
    const body = await response.json().catch(() => null);
    return {
      kind: "answer",
      status: response.status,
      body: body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {},
    };
  }
}

export const form = (values: Record<string, string>): string =>
  new URLSearchParams(values).toString();

/** A value of the answer that must be a plain token: no spaces, not empty. */
export function tokenIn(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  return typeof value === "string" && value !== "" && !/\s/.test(value) ? value : null;
}
