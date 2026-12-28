// The business's own pages elsewhere (task 121 of TASKS-TEDI,
// lib/own-pages, specs/own-pages-v1.md): what the card shows, and the
// person's word on it.
//
//   GET                                    the card
//   POST { do: "look", town? }             begin a look, when one may begin
//   POST { do: "say", id, choice }         "yes", "no" or "none" to a page shown
//   POST { do: "give", text }              the pages, typed in by the person
//   POST { do: "none" }                    the business has no pages
//
// Every answer is the card as it stands. The same role as answering a
// question of the interview: someone who may only view decides nothing.

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { logSafeError } from "../../../lib/core/log-safe";
import { scheduleLook } from "../../../lib/own-pages/after";
import {
  OwnPagesError,
  claimLook,
  decidePage,
  givePages,
  giveTown,
  haveNone,
  loadPagesView,
} from "../../../lib/own-pages/store";
import type { PageChoice } from "../../../lib/own-pages/types";
import { PAGE_CHOICES } from "../../../lib/own-pages/types";

/** A look runs after the response: two pages of a site and three short searches at most. */
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

function failed(accountId: string, error: unknown): NextResponse {
  if (error instanceof OwnPagesError) {
    return NextResponse.json(
      { error: error.code, code: error.code },
      { status: error.code === "moved" ? 409 : 422 },
    );
  }
  console.error(
    JSON.stringify({
      event: "own_pages_route_failed",
      account_id: accountId,
      ...logSafeError(error),
    }),
  );
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

export async function GET(): Promise<NextResponse> {
  const session = await resolveAccess();
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  try {
    return NextResponse.json(await loadPagesView(session.account_id, session.profile_id));
  } catch (error) {
    return failed(session.account_id, error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await resolveAccess();
  if (!session) return NextResponse.json({ error: "no intake session" }, { status: 404 });
  const denied = requireRole(session, "profile.edit");
  if (denied) return denied;
  const { account_id, profile_id } = session;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    switch (body?.do) {
      case "look": {
        if (body.town !== undefined) {
          if (typeof body.town !== "string") return bad("town must be words");
          await giveTown(profile_id, body.town);
        }
        const look = await claimLook(account_id, profile_id, "person");
        if (look) scheduleLook(account_id, profile_id, look);
        break;
      }
      case "say": {
        const { id, choice } = body;
        if (
          typeof id !== "string" ||
          !UUID.test(id) ||
          !(PAGE_CHOICES as readonly unknown[]).includes(choice)
        ) {
          return bad("id and a choice required");
        }
        await decidePage(profile_id, id, choice as PageChoice);
        break;
      }
      case "give":
        if (typeof body.text !== "string") return bad("text required");
        await givePages(profile_id, body.text);
        break;
      case "none":
        await haveNone(profile_id);
        break;
      default:
        return bad("unknown request");
    }
    return NextResponse.json(await loadPagesView(account_id, profile_id));
  } catch (error) {
    return failed(account_id, error);
  }
}
