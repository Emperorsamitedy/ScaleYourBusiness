// POST /api/ops/test-store — an operator marks or unmarks one of the team's
// own test stores (lib/ladder/test-store.ts; the owner, 2026-11-30).
//
// The form on /ops posts here: the OPS_KEY, the operator's name, and either
// a sign-in email with a reason (mark every operating business under it) or
// one business's id (unmark it). A wrong key answers like a missing route.
// A marked store skips the 30-day shadow, the sole-trader ceiling, the watch
// and the report's payment, and nothing else; every action still waits for
// its yes. Back to /ops after.

import { type NextRequest, NextResponse } from "next/server";
import { secretMatches } from "../../../../lib/core/secret-compare";
import { TestStoreError, markTestStores, unmarkTestStore } from "../../../../lib/ladder/test-store";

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
    url.searchParams.set("test_store", outcome);
    url.hash = "ops-test-store-title";
    return NextResponse.redirect(url, 303);
  };
  try {
    const profileId = field(form, "unmark_profile_id");
    if (profileId !== "") {
      await unmarkTestStore({ profileId, actor: field(form, "actor") });
      return back("removed");
    }
    const marked = await markTestStores({
      email: field(form, "email"),
      actor: field(form, "actor"),
      reason: field(form, "reason"),
    });
    return back(
      marked.length === 0
        ? "already marked: nothing changed"
        : `marked ${marked.length} ${marked.length === 1 ? "business" : "businesses"}`,
    );
  } catch (error) {
    if (error instanceof TestStoreError) return back(error.message);
    console.error(
      JSON.stringify({
        event: "test_store_change_failed",
        account_id: null,
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    return back("something went wrong on our side");
  }
}
