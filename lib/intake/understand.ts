// A typed answer plain code couldn't read, taken to the parser
// (TASKS-TEDI 45): finds the question it was typed for and reads it with
// lib/parser/read-typed. Reads only: the value goes back to the person's
// box and is recorded by their own press, through the usual route.
//
// Each reading costs a model call and the interview needs no account, so
// they are capped per business per hour and for everyone per day. Past a
// cap the reply is "not clear", and the box asks for figures as it would
// have without a model.

import type { AppLocale } from "../i18n/locales";
import { loadBankWords } from "../bank/words";
import { withinRateLimit } from "../core/rate-limit";
import { isoDate } from "../core/iso";
import type { InputSpec } from "../interviewer/harness/answers";
import type { ReadTypedLlm, TypedQuestion, TypedReading } from "../parser/read-typed";
import { readTypedReply } from "../parser/read-typed";
import { applicableQuestions } from "../resolver/applicability";
import { loadEntityFields } from "./entities";
import { saysNotApplicable, saysUnknown } from "./said-words";
import { reportingCurrency } from "./service";

export const READS_PER_HOUR = 30;
export const READS_ALL_PER_DAY = 500;

const NOT_CLEAR: TypedReading = { kind: "not_clear" };

/**
 * Pure: the person's own day as their browser says it, when it can be true:
 * no clock on earth is more than a day from UTC. The UTC day otherwise.
 */
export function believableToday(said: unknown, now: Date = new Date()): string {
  const utc = now.toISOString().slice(0, 10);
  if (typeof said !== "string") return utc;
  try {
    const apart = Math.abs(Date.parse(isoDate(said)) - Date.parse(utc));
    return apart <= 86_400_000 ? said : utc;
  } catch {
    return utc;
  }
}

/** The question, or one field of its rows, that the reply was typed for; null when it takes no figure or date. */
async function questionOf(
  profileId: string,
  questionId: string,
  field: string | null,
  locale: AppLocale,
): Promise<TypedQuestion | null> {
  const question = (await applicableQuestions(profileId)).find((q) => q.id === questionId);
  if (!question) return null;
  const words = await loadBankWords(locale);
  const currency = await reportingCurrency(profileId);
  const spec = question.input as InputSpec;
  if (field === null) {
    const english = (question.prompt as { en?: string } | null)?.en ?? question.id;
    return { spec, prompt: words.prompt(question.id, english), currency };
  }
  if (spec.type !== "entity_list" || !spec.entity_schema) return null;
  // Only a figure's or a date's own words are needed: no option list is read.
  const fields = await loadEntityFields(spec.entity_schema, async () => [], currency, words);
  const found = fields.find((f) => f.key === field);
  return found ? { spec: found.input, prompt: found.prompt, currency } : null;
}

/** Read one typed reply for a question of this business. */
export async function understandReply(args: {
  accountId: string;
  profileId: string;
  questionId: string;
  field: string | null;
  text: string;
  today: unknown;
  locale: AppLocale;
  llm?: ReadTypedLlm;
}): Promise<TypedReading> {
  if (saysUnknown(args.text)) return { kind: "unknown" };
  if (saysNotApplicable(args.text)) return NOT_CLEAR;
  const question = await questionOf(args.profileId, args.questionId, args.field, args.locale);
  if (!question || !["number", "money", "date"].includes(question.spec.type)) return NOT_CLEAR;
  if (
    !(await withinRateLimit(`read-typed:${args.profileId}`, READS_PER_HOUR, 3_600_000)) ||
    !(await withinRateLimit("read-typed:all", READS_ALL_PER_DAY, 86_400_000))
  ) {
    return NOT_CLEAR;
  }
  return readTypedReply({
    accountId: args.accountId,
    question,
    reply: args.text,
    today: believableToday(args.today),
    locale: args.locale,
    ...(args.llm ? { llm: args.llm } : {}),
  });
}
