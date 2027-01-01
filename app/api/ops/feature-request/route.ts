// POST /api/ops/feature-request — the team answers what a business asked for
// (TASKS-TEDI 137), with a price or without one. The form on /ops posts here
// with the OPS_KEY; a wrong key answers like a missing route. Back to /ops after.

import { type NextRequest, NextResponse } from "next/server";
import { secretMatches } from "../../../../lib/core/secret-compare";
import { logSafeError } from "../../../../lib/core/log-safe";
import { RequestError, answerRequest } from "../../../../lib/requests/service";

const field = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};

export async function POST(request: NextRequest): Promise<NextResponse> {
  const form = await request.formData().catch(() => null);
  const key = form ? field(form, "key") : "";
  if (!form || !secretMatches(key, process.env.OPS_KEY)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const back = (outcome: string) => {
    const url = new URL("/ops", request.nextUrl.origin);
    url.searchParams.set("key", key);
    url.searchParams.set("feature_request", outcome);
    url.hash = "ops-requests-title";
    return NextResponse.redirect(url, 303);
  };
  try {
    await answerRequest({
      id: field(form, "id"),
      answer: field(form, "answer"),
      price: field(form, "price"),
      currency: field(form, "currency"),
      every: field(form, "every"),
      actor: field(form, "actor"),
    });
    return back("answered");
  } catch (error) {
    if (error instanceof RequestError) return back(error.message);
    console.error(
      JSON.stringify({
        event: "feature_request_answer_failed",
        account_id: null,
        ...logSafeError(error),
      }),
    );
    return back("something went wrong on our side");
  }
}
