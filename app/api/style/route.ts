// "Your style" (TASKS-TEDI 124): the owner's own taste for posts, videos, ads
// and emails.
//
//   GET  /api/style                                     what is in use, what waits for a yes, and
//                                                       what the interview already says about tone
//   POST /api/style {action:"read", style}              keep what they wrote and read it into five
//                                                       short lines (Haiku, capped); used by nothing yet
//   POST /api/style {action:"confirm", draft_id, lines} their yes, with the lines as they changed them
//   POST /api/style {action:"stop"}                     back to our own defaults
//
// Every answer carries a code, never a sentence: the screen has the words.

import { type NextRequest, NextResponse } from "next/server";
import { matchingSession, resolveAccess } from "../../../lib/auth/access";
import { requireRole } from "../../../lib/auth/roles";
import { appOriginOf, isSameOriginPost } from "../../../lib/auth/same-origin";
import { logSafeError } from "../../../lib/core/log-safe";
import { requestLocale } from "../../../lib/i18n/server";
import { readCurrentField } from "../../../lib/profile/field-store";
import { readStyle } from "../../../lib/style/read";
import { readLines, readStyleInput, refusedLine } from "../../../lib/style/rules";
import type { StyleRow } from "../../../lib/style/store";
import {
  StyleError,
  confirmStyle,
  saveStyleDraft,
  stopStyle,
  styleOnFile,
} from "../../../lib/style/store";
import { savedFiles, uploadMode } from "../../../lib/uploads/files";
import { uploadType } from "../../../lib/uploads/kinds";

export const maxDuration = 120;

/** Asked in the interview already (8.2c and the brand's tone): shown here, not asked again. */
const ALREADY_SAID = ["marketing.brand.desired_feeling", "presence.brand_tone"] as const;

const shown = (r: StyleRow | null) =>
  r && {
    id: r.id,
    own_words: r.own_words,
    lines: r.lines,
    say: r.say,
    never_say: r.never_say,
    never_show: r.never_show,
    links: r.links,
    picture_ids: r.picture_ids,
    since: r.confirmed_at,
  };

async function view(profileId: string, signedIn: boolean) {
  const [{ draft, confirmed }, files, ...said] = await Promise.all([
    styleOnFile(profileId),
    signedIn ? savedFiles(profileId) : [],
    ...ALREADY_SAID.map((k) => readCurrentField<unknown>(profileId, k)),
  ]);
  return {
    draft: shown(draft),
    confirmed: shown(confirmed),
    already_said: said
      .map((f) => (f && typeof f.value === "string" ? f.value.trim() : ""))
      .filter((v, i, all) => v !== "" && all.indexOf(v) === i),
    pictures: files
      .filter((f) => uploadType(f.name)?.startsWith("image/"))
      .map((f) => ({ id: f.id, name: f.name })),
    upload_mode: uploadMode(signedIn),
  };
}

const fail = (accountId: string, error: unknown) => {
  if (error instanceof StyleError) {
    return NextResponse.json({ code: error.code }, { status: error.status });
  }
  console.error(
    JSON.stringify({ event: "style_error", account_id: accountId, ...logSafeError(error) }),
  );
  return NextResponse.json({ code: "failed" }, { status: 500 });
};

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ code: "sign_in" }, { status: 401 });
  try {
    return NextResponse.json(await view(access.profile_id, access.session !== null));
  } catch (error) {
    return fail(access.account_id, error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginPost(request.headers, appOriginOf(request.url))) {
    return NextResponse.json({ code: "failed" }, { status: 403 });
  }
  const access = await resolveAccess();
  const session = await matchingSession();
  if (!access || !session) return NextResponse.json({ code: "sign_in" }, { status: 401 });
  const denied = requireRole(access, "content.draft");
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const { profile_id: profileId, account_id: accountId } = access;
  try {
    if (body?.action === "read") {
      const given = readStyleInput(body.style);
      if (!given.ok) return NextResponse.json({ code: given.why }, { status: 422 });
      const read = await readStyle({
        profileId,
        accountId,
        input: given.input,
        locale: await requestLocale(),
      });
      await saveStyleDraft({ profileId, input: given.input, lines: read.lines });
      return NextResponse.json({
        ...(await view(profileId, true)),
        how: read.how,
        unread: read.unread,
      });
    }
    if (body?.action === "confirm") {
      const refused = refusedLine(body.lines);
      if (refused) return NextResponse.json({ code: "line", line: refused }, { status: 422 });
      await confirmStyle({
        profileId,
        draftId: String(body.draft_id),
        lines: readLines(body.lines),
        userId: session.user_id,
      });
      return NextResponse.json(await view(profileId, true));
    }
    if (body?.action === "stop") {
      await stopStyle(profileId);
      return NextResponse.json(await view(profileId, true));
    }
    return NextResponse.json({ code: "failed" }, { status: 422 });
  } catch (error) {
    return fail(accountId, error);
  }
}
