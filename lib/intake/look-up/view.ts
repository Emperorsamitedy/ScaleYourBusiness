// What Lex found, shown to the person and recorded on their yes, and the
// question asked again in other words when nothing was (TASKS-TEDI 101, 102).
//
// A yes goes through the one write every answer takes (service.ts
// recordAnswer), with where it was found in the note (rule 2). A measurement
// or a worked-out figure is recorded as what it is, with the series or the
// facts it rests on (rule 6); words read off a page are the owner's answer,
// as recon's are.

import { isDeepStrictEqual } from "node:util";
import { and, asc, eq, isNull } from "drizzle-orm";
import { num } from "../../../components/sheet/num";
import { db } from "../../../db";
import type { LookUpFigure, LookUpFound } from "../../../db/schema";
import { fieldRecords, questionLookups } from "../../../db/schema";
import { loadBankWords } from "../../bank/words";
import { getProvider } from "../../connectors/registry";
import { isProviderId } from "../../connectors/scopes";
import { percentText } from "../../crm/words";
import { presentMoney } from "../../i18n/format";
import type { AppLocale } from "../../i18n/locales";
import { trFor } from "../../i18n/server-tr";
import type { Tr } from "../../i18n/tr";
import type { InputSpec } from "../../interviewer/harness/answers";
import { coerceParsedValue } from "../../parser/coerce";
import { entityNamesOf } from "../../profile/factsheet";
import { applicableQuestions } from "../../resolver/applicability";
import { decimalsOf } from "../amount-input";
import { inWords } from "../leftover/service";
import {
  IntakeError,
  getIntakeState,
  optionsFor,
  recordAnswer,
  reportingCurrency,
} from "../service";
import type { FoundCheck, IntakeQuestion, IntakeState } from "../types";
import { workOut } from "./run";
import type { LookUp } from "./store";
import { AGAIN, liveOf } from "./store";
import { madeWording } from "./wording";

export const providerName = (id: string): string => (isProviderId(id) ? getProvider(id).label : id);

function figureText(f: LookUpFigure, tr: Tr, locale: AppLocale): string {
  const { value } = f;
  if ("units" in value) {
    return tr("figure.units", {
      name: f.name,
      count: num(value.units, decimalsOf(String(value.units)), locale),
    });
  }
  if ("percent" in value) {
    return tr("figure.percent", {
      name: f.name,
      share: percentText(value.percent, locale, decimalsOf(String(value.percent))),
    });
  }
  return tr("figure.monthly", { name: f.name, amount: presentMoney(value.monthly, locale) });
}

/** The figures behind a worked-out answer that fit on the screen; the best come first. */
const FIGURES_SHOWN = 5;

/** Where it was found, in the reader's words. */
function whereWords(from: LookUpFound["from"], tr: Tr, locale: AppLocale): FoundCheck["from"] {
  switch (from.kind) {
    case "page":
      return { kind: "page", url: from.url, quote: from.quote };
    case "measured":
      return {
        kind: "measured",
        where: tr("from.measured", { provider: providerName(from.provider) }),
      };
    case "facts":
      return {
        kind: "facts",
        where: tr(`from.${from.rule}`),
        figures: from.figures.slice(0, FIGURES_SHOWN).map((f) => figureText(f, tr, locale)),
      };
  }
}

/** Everything found that waits for the person's yes, the oldest first. Asks no model. */
export async function foundChecks(
  profileId: string,
  locale: AppLocale,
  /** Only this field's, when the person came for its question. */
  only?: string,
): Promise<FoundCheck[]> {
  const rows = await db
    .select()
    .from(questionLookups)
    .where(
      and(
        eq(questionLookups.profile_id, profileId),
        eq(questionLookups.state, "found"),
        isNull(questionLookups.closed_at),
        ...(only === undefined ? [] : [eq(questionLookups.field_key, only)]),
      ),
    )
    .orderBy(asc(questionLookups.created_at));
  if (rows.length === 0) return [];
  const [words, applicable, currency, named] = await Promise.all([
    loadBankWords(locale),
    applicableQuestions(profileId),
    reportingCurrency(profileId),
    db
      .select({ key: fieldRecords.field_key, value: fieldRecords.value })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at))),
  ]);
  const names = entityNamesOf(named.map((r) => [r.key, { value: r.value }] as const));
  const tr = trFor(locale, "lookUp");
  const out: FoundCheck[] = [];
  for (const row of rows) {
    const q = applicable.find((x) => x.id === row.question_id);
    if (!q || row.found === null) continue;
    const spec = q.input as InputSpec;
    const options = await optionsFor(profileId, spec, words, q.id);
    const value = coerceParsedValue(
      spec,
      row.found.wire,
      options.map((o) => o.code),
      currency,
    );
    const answer = value.ok ? inWords(spec, q.writes_to, value.value, words, names, options) : null;
    // A product taken off the list since, say: nothing to say yes to, so it is looked for again.
    if (answer === null) {
      await lookAgain(row);
      continue;
    }
    out.push({
      id: row.id,
      question_id: q.id,
      prompt: words.prompt(q.id, (q.prompt as { en?: string } | null)?.en ?? q.id),
      answer,
      from: whereWords(row.found.from, tr, locale),
    });
  }
  return out;
}

/** Take a found answer for one press: of a yes and a no at once, only the first counts. */
async function claimFound(row: LookUp, state: "confirmed" | "declined"): Promise<void> {
  const taken = await db
    .update(questionLookups)
    .set({ state, closed_at: new Date().toISOString() })
    .where(
      and(
        eq(questionLookups.id, row.id),
        eq(questionLookups.state, "found"),
        isNull(questionLookups.closed_at),
      ),
    )
    .returning({ id: questionLookups.id });
  if (taken.length === 0) throw moved();
}

/** A yes that could not be recorded: it waits again, unless the person answered or asked anew meanwhile. */
async function waitAgain(row: LookUp): Promise<void> {
  const [[live], [now]] = await Promise.all([
    db
      .select({ id: questionLookups.id })
      .from(questionLookups)
      .where(liveOf(row.profile_id, row.field_key)),
    db
      .select({ status: fieldRecords.status })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, row.profile_id),
          eq(fieldRecords.field_key, row.field_key),
          isNull(fieldRecords.superseded_at),
        ),
      ),
  ]);
  if (live || now?.status !== "unknown") return;
  await db
    .update(questionLookups)
    .set({ state: "found", closed_at: null })
    .where(eq(questionLookups.id, row.id));
}

async function lookAgain(row: LookUp): Promise<void> {
  await db
    .update(questionLookups)
    .set(AGAIN)
    .where(
      and(
        eq(questionLookups.id, row.id),
        eq(questionLookups.state, "found"),
        isNull(questionLookups.closed_at),
      ),
    );
}

/**
 * How a question that came back is asked: in the words written for it, or, in
 * another language than those, in words made from the bank's.
 */
export async function otherWording(
  profileId: string,
  question: Pick<IntakeQuestion, "writes_to" | "prompt" | "help" | "options">,
  input: InputSpec,
  locale: AppLocale,
): Promise<string> {
  const [row] = await db
    .select({ wording: questionLookups.wording })
    .from(questionLookups)
    .where(liveOf(profileId, question.writes_to));
  if (row?.wording?.locale === locale) return row.wording.text;
  return madeWording(
    {
      prompt: question.prompt,
      help: question.help,
      input,
      options: question.options.map((o) => o.label),
    },
    trFor(locale, "lookUp"),
    locale,
  );
}

const moved = () =>
  new IntakeError("what was found has changed since it was shown", 409, "changed_since");

/** The note of a confirmed answer: who found it, where, and whose yes it is. */
export function foundNote(from: LookUpFound["from"]): string {
  const where =
    from.kind === "page"
      ? `on ${from.url.slice(0, 300)}`
      : from.kind === "measured"
        ? `in ${providerName(from.provider)}`
        : "in the facts on record";
  return `found by ScaleX ${where} and confirmed by the owner`;
}

/** The person's yes or no to what Lex found, and the interview as it stands after it. */
export async function decideFound(args: {
  accountId: string;
  profileId: string;
  id: string;
  choice: "yes" | "no";
  locale: AppLocale;
  /** Where the person is in the interview (getIntakeState). */
  section?: Parameters<typeof getIntakeState>[3];
  since?: string | undefined;
}): Promise<IntakeState> {
  const { accountId, profileId, locale } = args;
  const [row] = await db
    .select()
    .from(questionLookups)
    .where(
      and(
        eq(questionLookups.id, args.id),
        eq(questionLookups.profile_id, profileId),
        eq(questionLookups.state, "found"),
        isNull(questionLookups.closed_at),
      ),
    );
  if (!row?.found) throw moved();
  if (args.choice === "no") {
    await claimFound(row, "declined");
    // No opens the question itself.
    return getIntakeState(accountId, profileId, row.question_id, undefined, locale, {
      since: args.since,
    });
  }

  const { from, wire } = row.found;
  if (from.kind === "facts") {
    // The facts may say something else by now: what was shown is then not what they said yes to.
    const applicable = await applicableQuestions(profileId);
    const again = (await workOut(profileId, applicable, [row.field_key])).get(row.field_key);
    if (!isDeepStrictEqual(again?.wire, wire)) {
      await lookAgain(row);
      throw moved();
    }
  }
  await claimFound(row, "confirmed");
  try {
    await recordAnswer(accountId, profileId, row.question_id, { kind: "value", wire }, locale, {
      note: foundNote(from),
      ...(from.kind === "page"
        ? {}
        : {
            derived: {
              from: from.keys,
              method: from.method,
              confidence: from.confidence,
              ...(from.kind === "measured" ? { observed_at: from.observed_at } : {}),
            },
          }),
    });
  } catch (error) {
    await waitAgain(row);
    throw error;
  }
  return getIntakeState(accountId, profileId, undefined, args.section, locale, {
    since: args.since,
  });
}
