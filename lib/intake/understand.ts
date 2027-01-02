// A typed answer plain code couldn't read, taken to the parser
// (TASKS-TEDI 45): finds the question it was typed for and reads it with
// lib/parser/read-typed. Reads only: the value goes back to the person's
// box and is recorded by their own press, through the usual route.
//
// Each reading costs a model call and the interview needs no account, so
// they are capped per business per hour and for everyone per day. Past a
// cap the reply is "unread", and the box asks for figures as it would
// have without a model.
//
// Words typed under a list of choices come the same way (TASKS-TEDI 100):
// matched here against the options in the person's language and in English,
// then, for one of their own products or channels, by a typo or a part of its
// name (./own-things); then read by lib/parser/read-option. There "not clear" is no dead end: the
// words are kept as the answer, wherever a choice can hold them. "Unread" says
// nothing about them, so the person is asked first.

import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { ENGLISH_WORDS, loadBankWords } from "../bank/words";
import { withinRateLimit } from "../core/rate-limit";
import { isoDate } from "../core/iso";
import type { InputSpec } from "../interviewer/harness/answers";
import type { ReadTypedLlm, TypedQuestion, TypedReading } from "../parser/read-typed";
import { readNamesReply } from "../parser/read-names";
import { readOptionReply } from "../parser/read-option";
import { readTypedReply } from "../parser/read-typed";
import { MAX_IN_WORDS } from "../profile/named-rows";
import { applicableQuestions } from "../resolver/applicability";
import { loadEntityFields, optionsOffered } from "./entities";
import { ofOwnThings } from "./closed-lists";
import { isChoice, namedOptions } from "./own-answer";
import { thingsMeant } from "./own-things";
import { saysNotApplicable, saysUnknown } from "./said-words";
import { optionsFor, reportingCurrency } from "./service";
import type { IntakeOption } from "./types";

export const READS_PER_HOUR = 30;
export const READS_ALL_PER_DAY = 500;

const NOT_CLEAR: TypedReading = { kind: "not_clear" };
const UNREAD: TypedReading = { kind: "unread" };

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

/** What a reply was typed for: a choice brings its options, in the person's language and in English. */
type Asked = TypedQuestion & {
  help: string | null;
  options: IntakeOption[];
  english: IntakeOption[];
};

/** A yes or no as the two options it is. */
const YES_NO = (locale: AppLocale): IntakeOption[] => {
  const tr = trFor(locale, "intake.question");
  return [
    { code: "yes", label: tr("yes") },
    { code: "no", label: tr("no") },
  ];
};

/** The question, or one field of its rows, that the reply was typed for. */
export async function questionOf(
  profileId: string,
  questionId: string,
  field: string | null,
  locale: AppLocale,
): Promise<Asked | null> {
  const question = (await applicableQuestions(profileId)).find((q) => q.id === questionId);
  if (!question) return null;
  const words = await loadBankWords(locale);
  const currency = await reportingCurrency(profileId);
  const spec = question.input as InputSpec;
  const choices = async (s: InputSpec, id?: string) =>
    s.type === "boolean"
      ? { options: YES_NO(locale), english: YES_NO("en") }
      : {
          options: await optionsFor(profileId, s, words, id),
          english: locale === "en" ? [] : await optionsFor(profileId, s, ENGLISH_WORDS, id),
        };
  if (field === null) {
    const english = (question.prompt as { en?: string } | null)?.en ?? question.id;
    return {
      spec,
      prompt: words.prompt(question.id, english),
      help: words.help(question.id, (question.help_text as { en?: string } | null)?.en ?? null),
      currency,
      ...(await choices(spec, question.id)),
    };
  }
  if (spec.type !== "entity_list" || !spec.entity_schema) return null;
  // Only this field's own options are read, not every list of the row.
  const fields = await loadEntityFields(spec.entity_schema, async () => [], currency, words);
  const found = fields.find((f) => f.key === field);
  if (!found) return null;
  const offered = spec.row_fields?.[field]?.options;
  const { options, english } = await choices(found.input);
  return {
    spec: found.input,
    prompt: found.prompt,
    help: found.help ?? null,
    currency,
    options: optionsOffered(options, offered),
    english: optionsOffered(english, offered),
  };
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
  const question = await questionOf(args.profileId, args.questionId, args.field, args.locale);
  if (!question) return NOT_CLEAR;
  const { type } = question.spec;
  const choice = isChoice(type);
  // A list told in their own words (TASKS-TEDI 153): only the names in it are read.
  const list = type === "entity_list" && question.spec.in_words !== undefined;
  if (list) {
    if (args.text.length > MAX_IN_WORDS) return NOT_CLEAR;
  } else if (choice) {
    const named =
      namedOptions(type, args.text, question.options) ??
      namedOptions(type, args.text, question.english) ??
      (ofOwnThings(question.spec) ? thingsMeant(type, args.text, question.options) : null);
    if (named) return { kind: "options", codes: named, whole: true };
  } else if (!["number", "money", "date"].includes(type) || saysNotApplicable(args.text)) {
    return NOT_CLEAR;
  }
  if (
    !(await withinRateLimit(`read-typed:${args.profileId}`, READS_PER_HOUR, 3_600_000)) ||
    !(await withinRateLimit("read-typed:all", READS_ALL_PER_DAY, 86_400_000))
  ) {
    return UNREAD;
  }
  if (list) {
    return readNamesReply({
      accountId: args.accountId,
      prompt: question.prompt,
      words: args.text,
      locale: args.locale,
      ...(args.llm ? { llm: args.llm } : {}),
    });
  }
  if (choice) {
    return readOptionReply({
      accountId: args.accountId,
      question,
      reply: args.text,
      locale: args.locale,
      ...(args.llm ? { llm: args.llm } : {}),
    });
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
