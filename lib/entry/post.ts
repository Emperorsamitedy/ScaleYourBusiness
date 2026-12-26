// What the free check's three public POSTs share: same origin only, a cap
// per visitor per hour (their address, hashed, for the cap alone) and a
// small JSON body.

import { createHash } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { appOriginOf, isSameOriginPost } from "../auth/same-origin";
import { logSafeError } from "../core/log-safe";
import { withinRateLimit } from "../core/rate-limit";

const MAX_BODY_BYTES = 4 * 1024;

export const hashed = (what: string): string =>
  createHash("sha256").update(what).digest("hex").slice(0, 32);

export async function entryPost<T extends object>(
  request: NextRequest,
  name: string,
  perHour: number,
): Promise<{ ok: true; body: T } | { ok: false; response: NextResponse }> {
  const no = (error: string, status: number) =>
    ({ ok: false, response: NextResponse.json({ error }, { status }) }) as const;
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return no("use the form on our page", 403);
  }
  const ip =
    request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0] ?? "";
  if (!(await withinRateLimit(`${name}:${hashed(`${name}:${ip.trim()}`)}`, perHour, 3_600_000))) {
    return no("too_many", 429);
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return no("too large", 413);
  try {
    const body = JSON.parse(raw) as unknown;
    if (body !== null && typeof body === "object") return { ok: true, body: body as T };
  } catch {
    // Not JSON: the same answer as JSON that is no object.
  }
  return no("bad request", 400);
}

export function failedEntry(event: string, error: unknown): NextResponse {
  console.error(JSON.stringify({ event, account_id: null, ...logSafeError(error) }));
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}
