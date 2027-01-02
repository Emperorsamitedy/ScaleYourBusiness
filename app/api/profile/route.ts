// GET /api/profile — the fact sheet (P1-59/60): every captured fact
// with its source, from the snapshot, plus the gaps and what answering
// each would buy. Session-scoped like the intake; read-only.

import { logSafeError } from "../../../lib/core/log-safe";
import { resolveAccess } from "../../../lib/auth/access";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "../../../db";
import { businessProfiles } from "../../../db/schema";
import type { FactRow } from "../../../lib/profile/factsheet";
import { buildFactSheet } from "../../../lib/profile/factsheet";
import type { FactWords } from "../../../lib/bank/fact-words";
import {
  entityTextValue,
  factWords,
  labelHistory,
  valueWordsOf,
} from "../../../lib/bank/fact-words";
import { loadBankWords } from "../../../lib/bank/words";
import { requestLocale } from "../../../lib/i18n/server";
import { foundChecks } from "../../../lib/intake/look-up/view";

type Sheet = Awaited<ReturnType<typeof buildFactSheet>>;

/** What own words are closest to, as the options read in the person's language. */
function nearestWorded(sheet: Sheet, fw: FactWords): Sheet {
  const worded = (f: FactRow): FactRow => {
    const near = f.nearest;
    if (!near || near.basis === "open") return f;
    const text = near.codes.map((code) => fw.value(near.key, { code })).filter((x) => x !== null);
    return text.length < near.codes.length
      ? f
      : { ...f, nearest: { ...near, text: text.join(", ") } };
  };
  return {
    ...sheet,
    sections: sheet.sections.map((s) => ({ ...s, facts: s.facts.map(worded) })),
    entities: sheet.entities.map((g) => ({ ...g, facts: g.facts.map(worded) })),
  };
}

/**
 * L-3a: the sheet's labels, coded values and open questions in the
 * reader's language, from the bank's overlay (lib/bank/fact-words). The
 * values stay as recorded (rule 4); English adds only a coded answer's words.
 */
async function inLanguage(built: Sheet): Promise<Sheet> {
  const locale = await requestLocale();
  const words = await loadBankWords(locale);
  const fw = factWords(words);
  const sheet = nearestWorded(built, fw);
  // An earlier value reads as the current one does ("Was 2019", never "Was 2,019").
  const history = labelHistory(sheet.history, fw);
  if (locale === "en") {
    // English keeps its own field names; a coded answer reads as the option
    // the owner chose ("Services", not "services").
    return {
      ...sheet,
      history,
      sections: sheet.sections.map((s) => ({
        ...s,
        facts: s.facts.map((f) => ({ ...f, value_words: valueWordsOf(fw, f.key, f) })),
      })),
      entities: sheet.entities.map((g) => ({
        ...g,
        facts: g.facts.map((f) => ({
          ...f,
          value_words: entityTextValue(fw, g.spine, f.key, f),
        })),
      })),
    };
  }
  return {
    ...sheet,
    history,
    sections: sheet.sections.map((s) => ({
      ...s,
      facts: s.facts.map((f) => ({
        ...f,
        label: fw.label(f.key),
        value_words: valueWordsOf(fw, f.key, f),
      })),
    })),
    entities: sheet.entities.map((g) => ({
      ...g,
      facts: g.facts.map((f) => ({
        ...f,
        label: fw.field(g.spine, f.key),
        value_words: entityTextValue(fw, g.spine, f.key, f),
      })),
    })),
    gaps: sheet.gaps.map((g) => ({ ...g, prompt: words.prompt(g.question_id, g.prompt) })),
    not_sure: sheet.not_sure.map((g) => ({ ...g, prompt: words.prompt(g.question_id, g.prompt) })),
    with_lex: sheet.with_lex.map((g) => ({ ...g, prompt: words.prompt(g.question_id, g.prompt) })),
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
    const checks = await foundChecks(row.id, await requestLocale());
    const sheet = await inLanguage(await buildFactSheet(row.id));
    return NextResponse.json({ ...sheet, checks });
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
