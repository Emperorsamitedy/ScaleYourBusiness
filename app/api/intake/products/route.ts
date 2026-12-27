// /api/intake/products — "Check on my website" on the product list
// (TASKS-TEDI 50). Reading only: what the person ticks is recorded through
// PATCH /api/intake, with the rows they typed themselves.
//
//   GET   where products can be read from: the website in the answers, and a
//         connected shop when there is one
//   POST  {website}  read that site
//         {shop: true}  read the connected shop's own products
//         {more: read_id}  the product pages the last reading had no room for
//
// A site that can't be read is an answer, not a failure: { why } says which.

import { NextResponse, type NextRequest } from "next/server";
import { resolveAccess } from "../../../../lib/auth/access";
import { requireRole } from "../../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../../lib/auth/same-origin";
import { logSafeError } from "../../../../lib/core/log-safe";
import { reportingCurrency } from "../../../../lib/intake/service";
import {
  ProductReadError,
  productSources,
  readMoreProducts,
  readProducts,
} from "../../../../lib/site-products/products";

// A reading may take fifty seconds (READ_LIMITS.total_ms) and one model call after it.
export const maxDuration = 120;

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  return NextResponse.json(await productSources(access.account_id, access.profile_id), {
    headers: { "cache-control": "private, no-store" },
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "that has to come from ScaleX itself" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(access, "profile.edit");
  if (denied) return denied;
  const profileId = access.profile_id;
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    if (body.more !== undefined) {
      return NextResponse.json(await readMoreProducts({ profileId, readId: body.more }));
    }
    const website = typeof body.website === "string" ? body.website.trim() : "";
    if (body.shop !== true && website === "") return NextResponse.json({ why: "no_address" });
    return NextResponse.json(
      await readProducts({
        accountId: access.account_id,
        profileId,
        currency: await reportingCurrency(profileId),
        from: body.shop === true ? { shop: true } : { website },
      }),
    );
  } catch (error) {
    if (error instanceof ProductReadError) return NextResponse.json({ why: error.why });
    console.error(
      JSON.stringify({
        event: "product_read_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ why: "failed" }, { status: 500 });
  }
}
