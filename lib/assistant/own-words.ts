// A choice changed in chat (data-model §3.4): the words are an option when
// they are its name, and otherwise the answer themselves, as they are in the
// interview. "Barista training school" holds the word "bar" and is no bar, so
// no option is ever found inside what was written.
//
//   · Where the list keeps what own words are nearest to, they are read once,
//     by the interview's own reader, and that goes with the change.
//   · Where an option decides what is asked next and the words read as one,
//     they are asked which it is, as the interview asks. The option and the
//     words are kept with that question, so a yes or a no answers it as it was
//     asked: nothing is read a second time, and the reply is never the answer.
//   · Where the list can't hold words, the option or two closest to them are
//     named, with why it has to be one of them; the words stay beside the one taken.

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
import { applicableQuestions } from "../resolver/applicability";
import type { ApplicableQuestion } from "../resolver/applicability";
import { yesOrNo } from "./yes-or-no";

/** An option asked about, with what a yes and a no each stand for. Kept on the question's own row. */
export interface Choosing {
  /** The fact it is about. */
  key: string;
  /** The option the words were read as, and its name. */
  code: string;
  label: string;
  /** The owner's words, and what they are nearest to: the answer on a no. */
  words: string;
  nearest: NearestRead | null;
  near: string | null;
}

export type ChoiceSaid =
  /** `said`: what they wrote, where the option can't hold it: kept with the answer. */
  | { kind: "option"; code: string; said?: string }
  /** `near`: what the nearest options are called, when the list has one. */
  | { kind: "words"; words: string; nearest: NearestRead | null; near: string | null }
  /** What to ask back, after "Your business type"; `open` when a yes or a no answers it. */
  | { kind: "ask"; why: string; open?: Choosing };

/** An answer settled already, and the fact it is about. */
export interface Chosen {
  key: string;
  said: ChoiceSaid;
}

/** The line that goes with a change whose words are nearest to an option. */
export const closestLine = (near: string): string =>
  `Your words stay as they are. Closest on the list: ${near}.`;

/**
 * Pure: what a follow-up answers with. Chat reads a short reply together with
 * the message it answers ("change my team size to lots" and then "5"), so the
 * value it finds can hold both: the words before, and the reply.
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

/** The options of a question, by name: in the reader's language or in English. */
export async function namesOf(profileId: string, question: ApplicableQuestion, locale: AppLocale) {
  const spec = question.input as InputSpec;
  const options = await optionsFor(profileId, spec, await loadBankWords(locale), question.id);
  const english =
    locale === "en" ? options : await optionsFor(profileId, spec, ENGLISH_WORDS, question.id);
  const one = (words: string) =>
    namedOptions(spec.type, words, options)?.[0] ??
    namedOptions(spec.type, words, english)?.[0] ??
    null;
  return {
    options,
    label: (code: string) => `“${options.find((o) => o.code === code)?.label ?? code}”`,
    named: (words: string) => one(words) ?? one(words.replace(/^(a|an|the)\s+/i, "")),
  };
}

/** "It's a", "we are": said before an option's name, and no part of it. */
const IT_IS = /^(?:it['’]?s|it is|that['’]?s|i['’]?m|i am|we['’]?re|we are|use|take|make it)\s+/i;

/**
 * What a reply says to the question kept in `payload`: the option on a yes, the
 * words on a no, another option by its name. "Yes, but" asks again. Null when
 * nothing was asked that way, or the reply is about something else.
 */
export async function answerChosen(args: {
  profileId: string;
  payload: Record<string, unknown>;
  message: string;
  locale: AppLocale;
}): Promise<Chosen | null> {
  const open = args.payload.choosing as Choosing | undefined;
  if (!open) return null;
  const { key, code, words, nearest, near } = open;
  const question = (await applicableQuestions(args.profileId)).find((q) => q.writes_to === key);
  if (!question) return null;
  const { named, options } = await namesOf(args.profileId, question, args.locale);
  const whole = named(args.message.trim());
  // Where the list has a "yes" of its own, a yes here still answers what was asked.
  if (whole !== null && whole !== "yes" && whole !== "no")
    return { key, said: { kind: "option", code: whole } };
  const reply = yesOrNo(args.message);
  if (reply === null) return null;
  const held = takesOwnWords(question.input as InputSpec);
  if (reply.says === "yes") {
    return { key, said: { kind: "option", code, ...(held ? {} : { said: words }) } };
  }
  // Words that can't be the answer aren't, whatever they say no to: which option is it, then?
  if (reply.says === "no" && !held) {
    const names = options.map((o) => o.label).join(", ");
    return { key, said: { kind: "ask", why: `is one of these: ${names}. Which one is it?` } };
  }
  if (reply.says === "no") return { key, said: { kind: "words", words, nearest, near } };
  // "No, it's a partnership": another option by its name. A no beside the same one says neither.
  const other = named(reply.rest.replace(IT_IS, ""));
  if (other !== null && (other === code) === (reply.opens === "yes")) {
    return { key, said: { kind: "option", code: other } };
  }
  return {
    key,
    said: {
      kind: "ask",
      why: held
        ? `can be ${open.label}, or stay “${words}” as you wrote it. Say yes for ${open.label}, or no to keep your own words.`
        : `can be ${open.label}. Say yes for that, or name another of its options.`,
      open,
    },
  };
}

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
  const { options, label, named } = await namesOf(profileId, question, locale);

  const words = tidyWords(unquoted(saidNow(args.value, args.message).words));
  const code = named(words);
  if (code !== null) return { kind: "option", code };
  const names = options.map((o) => o.label).join(", ");
  const oneOf: ChoiceSaid = { kind: "ask", why: `is one of these: ${names}. Which one is it?` };
  const again: ChoiceSaid = {
    kind: "ask",
    why: "can be a name from its list, or your own words. What should it be?",
  };
  // A yes or a no alone answers a question, and is never what something is.
  const reply = yesOrNo(words);
  const held = takesOwnWords(spec);
  if (!saysAnything(words) || saysUnknown(words) || (reply && reply.says !== "unclear")) {
    return held ? again : oneOf;
  }
  if (words.length > MAX_OWN_WORDS) {
    return {
      kind: "ask",
      why: `can be at most ${MAX_OWN_WORDS} characters. How would you say it shorter?`,
    };
  }

  const decides = decidesNext(question.writes_to);
  if (held && !decides && !takesNearest(spec))
    return { kind: "words", words, nearest: null, near: null };
  const reading = await understandReply({
    ...{ accountId: args.accountId, profileId, questionId: question.id, field: null },
    ...{ text: words, today: null, locale },
    ...(args.llm ? { llm: args.llm } : {}),
  });
  if (!held) {
    // No dead end: the nearest one or two are named, and why it has to be one of them.
    const close = (reading.kind === "options" ? reading.codes : nearestIn(reading)?.codes) ?? [];
    const near = close.filter((c) => options.some((o) => o.code === c)).slice(0, 2);
    if (near.length === 0) return oneOf;
    const because = "has to be one of its options, because what I ask next depends on it.";
    if (near.length > 1) {
      return {
        kind: "ask",
        why: `${because} Closest to “${words}”: ${near.map(label).join(" or ")}. Which one is it?`,
      };
    }
    const code = near[0]!;
    return {
      kind: "ask",
      why: `${because} Closest to “${words}”: ${label(code)}. Say yes for that, or name another.`,
      open: { key: question.writes_to, code, label: label(code), words, nearest: null, near: null },
    };
  }
  if (reading.kind === "unknown") return again;
  const nearest = takesNearest(spec) ? nearestIn(reading) : null;
  const closest = nearest?.codes.find((c) => options.some((o) => o.code === c));
  const near = closest === undefined ? null : label(closest);
  // Read as an option that decides what comes next: theirs to say, never taken for them.
  const read =
    decides && reading.kind === "options" && reading.whole ? reading.codes[0] : undefined;
  if (read !== undefined) {
    return {
      kind: "ask",
      why: `can be ${label(read)}, which is how I read “${words}”. Is that it? Say yes, or no to keep your own words.`,
      open: { key: question.writes_to, code: read, label: label(read), words, nearest, near },
    };
  }
  return { kind: "words", words, nearest, near };
}
