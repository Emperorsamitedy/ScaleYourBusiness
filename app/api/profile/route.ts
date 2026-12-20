// GET /api/profile — the fact sheet (P1-59/60): every captured fact
// with its source, from the snapshot, plus the gaps and what answering
// each would buy, and the details rows are missing (S6). Session-scoped like
// the intake; read-only (adding a detail is POST /api/profile/row-field).

import { logSafeError } from "../../../lib/core/log-safe";
import { resolveAccess } from "../../../lib/auth/access";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "../../../db";
import { businessProfiles } from "../../../db/schema";
import { buildFactSheet } from "../../../lib/profile/factsheet";
import { entityTextValue, factWords } from "../../../lib/bank/fact-words";
import { loadBankWords } from "../../../lib/bank/words";
import { requestLocale } from "../../../lib/i18n/server";
import { rowFieldGaps } from "../../../lib/intake/row-field";

type Sheet = Awaited<ReturnType<typeof buildFactSheet>>;

/**
 * L-3a: the sheet's labels, coded values and open questions in the
 * reader's language, from the bank's overlay (lib/bank/fact-words). The
 * values stay as recorded (rule 4); English adds only a coded answer's words.
 */
async function inLanguage(sheet: Sheet): Promise<Sheet> {
  const locale = await requestLocale();
  const words = await loadBankWords(locale);
  const fw = factWords(words);
  if (locale === "en") {
    // English keeps its own field names; a coded answer reads as the option
    // the owner chose ("Services", not "services").
    return {
      ...sheet,
      sections: sheet.sections.map((s) => ({
        ...s,
        facts: s.facts.map((f) => ({ ...f, value_words: fw.textValue(f.key, f.value) })),
      })),
      entities: sheet.entities.map((g) => ({
        ...g,
        facts: g.facts.map((f) => ({
          ...f,
          value_words: entityTextValue(fw, g.spine, f.key, f.value),
        })),
      })),
    };
  }
  return {
    ...sheet,
    sections: sheet.sections.map((s) => ({
      ...s,
      facts: s.facts.map((f) => ({
        ...f,
        label: fw.label(f.key),
        value_words: fw.textValue(f.key, f.value),
      })),
    })),
    entities: sheet.entities.map((g) => ({
      ...g,
      facts: g.facts.map((f) => ({
        ...f,
        label: fw.field(g.spine, f.key),
        value_words: entityTextValue(fw, g.spine, f.key, f.value),
      })),
    })),
    gaps: sheet.gaps.map((g) => ({ ...g, prompt: words.prompt(g.question_id, g.prompt) })),
  };
}

export async function GET(): Promise<NextResponse> {
  // The one door (lib/auth/access): a signed cookie, and an owned business only for its own account.
  const profileId = (await resolveAccess())?.profile_id;
  if (!profileId) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const [row] = await db
    .select({ id: businessProfiles.id, account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!row) return NextResponse.json({ error: "no intake session" }, { status: 401 });

  try {
    const [sheet, rowGaps] = await Promise.all([
      buildFactSheet(row.id),
      // S6: details a row already on the sheet is missing, to add in place.
      rowFieldGaps(row.id, await requestLocale()),
    ]);
    return NextResponse.json({ ...(await inLanguage(sheet)), row_gaps: rowGaps });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "factsheet_error",
        account_id: row.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
