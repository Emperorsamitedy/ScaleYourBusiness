// A choice changed in chat (data-model §3.4): the words are an option when
// they are its name, and otherwise the answer themselves, as they are in the
// interview. "Barista training school" holds the word "bar" and is no bar, so
// no option is ever found inside what was written.
//
//   · Where the list keeps what own words are nearest to, they are read once,
//     by the interview's own reader, and that goes with the change.
//   · Where an option decides what is asked next and the words read as one,
//     they are asked which it is, as the interview asks.
//   · Where the list can't hold words, its options are named.

import { ENGLISH_WORDS, loadBankWords } from "../bank/words";
import { MAX_OWN_WORDS, tidyWords } from "../core/enum-value";
import type { AppLocale } from "../i18n/locales";
import { decidesNext, takesNearest, takesOwnWords } from "../intake/closed-lists";
import { namedOptions, nearestIn, saysAnything } from "../intake/own-answer";
import { saysUnknown } from "../intake/said-words";
import { optionsFor } from "../intake/service";
import { understandReply } from "../intake/understand";
import type { InputSpec } from "../interviewer/harness/answers";
import type { NearestRead, ReadTypedLlm } from "../parser/read-typed";
import type { ApplicableQuestion } from "../resolver/applicability";

export type ChoiceSaid =
  | { kind: "option"; code: string }
  /** `near`: what the nearest options are called, when the list has one. */
  | { kind: "words"; words: string; nearest: NearestRead | null; near: string | null }
  /** What to ask back, after "Your business type". */
  | { kind: "ask"; why: string };

/**
 * Pure: what a follow-up answers with. Chat reads a short reply together with
 * the message it answers ("change my kind of business to hair studio" and then
 * "yes"), so the value it finds can hold both: the words before, and the reply.
 */
export function saidNow(value: string, message: string): { words: string; before: string | null } {
  const bare = (s: string) => s.trim().replace(/[.!]+$/, "");
  const all = bare(value);
  const last = bare(message);
  if (
    last === "" ||
    all.length <= last.length ||
    !all.toLowerCase().endsWith(` ${last.toLowerCase()}`)
  ) {
    return { words: all, before: null };
  }
  return { words: last, before: bare(all.slice(0, -last.length)) };
}

const unquoted = (s: string): string => s.replace(/^["“„«']+|["”»']+$/g, "");

/** What these words are, for a question with one answer. */
export async function choiceSaid(args: {
  accountId: string;
  profileId: string;
  question: ApplicableQuestion;
  value: string;
  /** The message itself, which a reply to a question of ours is the whole of. */
  message: string;
  locale: AppLocale;
  llm?: ReadTypedLlm;
}): Promise<ChoiceSaid> {
  const { profileId, question, locale } = args;
  const spec = question.input as InputSpec;
  const options = await optionsFor(profileId, spec, await loadBankWords(locale), question.id);
  const english =
    locale === "en" ? options : await optionsFor(profileId, spec, ENGLISH_WORDS, question.id);
  const label = (code: string) => `“${options.find((o) => o.code === code)?.label ?? code}”`;
  const named = (words: string) =>
    namedOptions(spec.type, words, options)?.[0] ??
    namedOptions(spec.type, words, english)?.[0] ??
    null;
  const listed = (): ChoiceSaid => ({
    kind: "ask",
    why: `is one of these: ${options.map((o) => o.label).join(", ")}. Which one is it?`,
  });

  const said = saidNow(args.value, args.message);
  const answer = said.before === null ? undefined : namedOptions("boolean", said.words, [])?.[0];
  const words = tidyWords(unquoted(answer ? said.before! : said.words));
  const code = named(words) ?? named(words.replace(/^(a|an|the)\s+/i, ""));
  if (code !== null) return { kind: "option", code };
  if (!takesOwnWords(spec)) return listed();
  const again: ChoiceSaid = {
    kind: "ask",
    why: "can be a name from its list, or your own words. What should it be?",
  };
  if (!saysAnything(words) || saysUnknown(words)) return again;
  if (words.length > MAX_OWN_WORDS) {
    return {
      kind: "ask",
      why: `can be at most ${MAX_OWN_WORDS} characters. How would you say it shorter?`,
    };
  }

  const decides = decidesNext(question.writes_to);
  if (!decides && !takesNearest(spec)) return { kind: "words", words, nearest: null, near: null };
  const reading = await understandReply({
    ...{ accountId: args.accountId, profileId, questionId: question.id, field: null },
    ...{ text: words, today: null, locale },
    ...(args.llm ? { llm: args.llm } : {}),
  });
  if (reading.kind === "unknown") return again;
  // Read as an option that decides what comes next: theirs to say, never taken for them.
  const read =
    decides && reading.kind === "options" && reading.whole ? reading.codes[0] : undefined;
  if (read !== undefined && answer === "yes") return { kind: "option", code: read };
  if (read !== undefined && answer === undefined) {
    return {
      kind: "ask",
      why: `can be ${label(read)}, which is how I read “${words}”. Is that it? Say yes, or no to keep your own words.`,
    };
  }
  const nearest = takesNearest(spec) ? nearestIn(reading) : null;
  const codes = nearest?.codes.filter((c) => options.some((o) => o.code === c)) ?? [];
  return {
    ...{ kind: "words", words, nearest },
    near: codes.length > 0 ? label(codes[0]!) : null,
  };
}
