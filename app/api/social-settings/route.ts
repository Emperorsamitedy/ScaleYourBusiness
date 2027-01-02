// /api/social-settings — the settings of the business's own accounts that
// decide who can find it (task 123 of TASKS-TEDI,
// specs/account-settings-v1.md).
//
//   GET                                  the card; asks no platform anything
//   POST { action: "look" }              read what the connections show now
//   POST { action: "answer", id, answer: "yes" | "no" | "none" }
//   POST { action: "again", id }         the owner's word taken back
//   POST { action: "done", id }          changed: read again where ScaleX can see it
//   POST { action: "same", platform }    nothing changed since the owner last said
//
// Behind the one door (lib/auth/access). A change needs a signed-in person
// whose role allows it and must come from ScaleX's own page. No setting is
// changed on any platform from here.

import { type NextRequest, NextResponse } from "next/server";
import type { Access } from "../../../lib/auth/access";
import { resolveAccess } from "../../../lib/auth/access";
import { requireRole, roleOf } from "../../../lib/auth/roles";
import { roleAllows } from "../../../lib/auth/role-actions";
import { appOriginOf, isSameOriginPost } from "../../../lib/auth/same-origin";
import { logSafeError } from "../../../lib/core/log-safe";
import { requestTr } from "../../../lib/i18n/request-tr";
import {
  SettingsError,
  answerSetting,
  askAgain,
  checkNow,
  doneSetting,
  sameAsBefore,
  settingsAccounts,
} from "../../../lib/social-settings/store";
import type { SettingAnswer, SettingsView } from "../../../lib/social-settings/types";
import { SETTING_ANSWERS } from "../../../lib/social-settings/types";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

const ACTIONS = ["look", "answer", "again", "done", "same"] as const;
const STATUS = { running: 409, often: 429, nothing: 422, unknown_setting: 422 } as const;

const whoOf = (a: Access) => ({ accountId: a.account_id, profileId: a.profile_id });

async function view(access: Access): Promise<SettingsView> {
  const role = roleOf(access);
  return {
    accounts: await settingsAccounts(whoOf(access)),
    can: { change: access.session !== null && role !== null && roleAllows(role, "content.draft") },
  };
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  return NextResponse.json(await view(access));
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ error: "this has to come from ScaleX's own page" }, { status: 403 });
  }
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const { tr } = await requestTr("accountSettings");
  if (!access.session) return NextResponse.json({ error: tr("error.signIn") }, { status: 401 });
  const denied = requireRole(access, "content.draft");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = ACTIONS.find((a) => a === body?.["action"]);
  if (!action) return NextResponse.json({ error: "unknown action" }, { status: 422 });
  const who = whoOf(access);
  try {
    let outcome;
    if (action === "look") await checkNow(who);
    else if (action === "done") outcome = await doneSetting(who, body!["id"]);
    else if (action === "again") await askAgain(who, body!["id"]);
    else if (action === "same") await sameAsBefore(who, body!["platform"]);
    else {
      const answer = SETTING_ANSWERS.find((a): a is SettingAnswer => a === body!["answer"]);
      if (!answer) return NextResponse.json({ error: "unknown answer" }, { status: 422 });
      await answerSetting(who, body!["id"], answer);
    }
    return NextResponse.json({ ...(await view(access)), ...(outcome ? { outcome } : {}) });
  } catch (error) {
    if (error instanceof SettingsError) {
      const key = error.code === "unknown_setting" ? "failed" : error.code;
      return NextResponse.json({ error: tr(`error.${key}`) }, { status: STATUS[error.code] });
    }
    console.error(
      JSON.stringify({
        event: "account_settings_failed",
        action,
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: tr("error.failed") }, { status: 500 });
  }
}
