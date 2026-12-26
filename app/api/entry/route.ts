// POST /api/entry — the free check's result (TASKS-TEDI 7; ux-spec §7.0).
//
// Public: no account, no session. The answers in, the result out, in
// milliseconds; no model is called and NOTHING IS STORED: a row is made
// only by /api/entry/save, when the visitor presses a button for it.
// Same-origin only, and capped per address per hour; the address is used
// for the cap only, hashed. Eurostat's side comes back already worded in
// the reader's language, so the snapshot never reaches the browser.

import { type NextRequest, NextResponse } from "next/server";
import { CheckError, checkAnswers, groupOf, workOut } from "../../../lib/entry/check";
import { benchWords } from "../../../lib/entry/options";
import { entryPost, failedEntry } from "../../../lib/entry/post";
import { requestLocale } from "../../../lib/i18n/server";
import { carriesSales } from "../../../lib/journey/entry-wires";

const PER_HOUR = 30;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const post = await entryPost<{ answers?: unknown }>(request, "entry", PER_HOUR);
  if (!post.ok) return post.response;
  try {
    const answers = checkAnswers(post.body.answers);
    const result = workOut(answers);
    console.log(
      JSON.stringify({
        event: "entry_result",
        account_id: null,
        version: 2,
        group: groupOf(answers.sector).id,
      }),
    );
    return NextResponse.json({
      result,
      bench: benchWords(answers.sector, result, await requestLocale()),
      carries_sales: carriesSales({ v: 2, answers }),
    });
  } catch (error) {
    if (error instanceof CheckError) {
      return NextResponse.json({ error: "answers", fields: error.fields }, { status: 422 });
    }
    return failedEntry("entry_failed", error);
  }
}
