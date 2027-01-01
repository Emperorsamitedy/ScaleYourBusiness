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
//     named, with why it has to be one of them; the words stay beside the one
//     taken, whichever of its options that is.

import { ENGLISH_WORDS, loadBankWords } from "../bank/words";
import { MAX_OWN_WORDS, tidyWords } from "../core/enum-value";
import type { AppLocale } from "../i18n/locales";
import { decidesNext, takesNearest, takesOwnWords } from "../intake/closed-lists";
import { namedOptions, nearestIn, saidWith, saysAnything } from "../intake/own-answer";
import { saysUnknown } from "../intake/said-words";
import { optionsFor } from "../intake/service";
import { understandReply } from "../intake/understand";
import type { InputSpec } from "../interviewer/harness/answers";
import type { NearestRead, ReadTypedLlm } from "../parser/read-typed";
import { applicableQuestions } from "../resolver/applicability";
import type { ApplicableQuestion } from "../resolver/applicability";
import { thingsSaid } from "./list-change";
import { yesOrNo } from "./yes-or-no";

/** An option asked about, with what a yes and a no each stand for. Kept on the question's own row. */
export interface Choosing {
  /** The fact it is about. */
  key: string;
  /** The option a yes takes. Null when it takes none: two were named, or the one was refused. */
  code: string | null;
  /** What was named in the question, as it was written there. */
  label: string;
  /** Every option named there, where that was more than one: on a list a yes takes them all. */
  named?: string[];
  /** Options they named themselves beside the words: they go on the list whatever is said. */
  also?: string[];
  /** The owner's words, and what they are nearest to: the answer on a no. */
  words: string;
  nearest: NearestRead | null;
  near: string | null;
}

export type ChoiceSaid =
  /**
   * `said`: what they wrote, where the option can't hold it: kept with the answer.
   * `also`: on a list, the other options that go on with it.
   */
  | { kind: "option"; code: string; said?: string; also?: string[] }
  /** `near`: what the nearest options are called, when the list has one. */
  | {
      kind: "words";
      words: string;
      nearest: NearestRead | null;
      near: string | null;
      also?: string[];
    }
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

const oneOfThese = (options: readonly { label: string }[]): string =>
  `is one of these: ${options.map((o) => o.label).join(", ")}. Which one is it?`;

/** Pure: whether a yes or a no answers what was asked, so the reply is never read with the words before it. */
export const asksYesOrNo = (payload: Record<string, unknown>): boolean =>
  typeof (payload.choosing as Choosing | undefined)?.code === "string";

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
  const spec = question.input as InputSpec;
  const held = takesOwnWords(spec);
  const { named, options } = await namesOf(args.profileId, question, args.locale);
  const also = open.also ?? [];
  const take = ([first, ...rest]: readonly string[]): Chosen => ({
    key,
    said: {
      ...{ kind: "option", code: first! },
      ...(held ? {} : { said: words }),
      ...(rest.length + also.length > 0 ? { also: [...rest, ...also] } : {}),
    },
  });

  const message = args.message.trim();
  const things = spec.type === "multi_select" ? thingsSaid(message, named) : null;
  const one = named(message) ?? named(message.replace(IT_IS, ""));
  const whole = things?.words === null ? things.codes : one === null ? [] : [one];
  // Where the list has a "yes" of its own, a yes here still answers what was asked.
  const listed = code === null && !open.named;
  const offered = (c: string) => listed || (code === null && open.named?.includes(c));
  if (whole.length > 0 && whole.every((c) => (c !== "yes" && c !== "no") || offered(c))) {
    return take(whole);
  }
  const reply = yesOrNo(message);
  if (reply === null) return null;
  const asked = open.named ?? (code === null ? [] : [code]);
  if (reply.says === "yes" && code !== null) return take(asked);
  if (reply.says === "no" && held) {
    return { key, said: { kind: "words", words, nearest, near, ...(also.length ? { also } : {}) } };
  }
  // "No, it's a partnership": another option by its name. A no beside the same one says neither.
  const other = reply.says === "unclear" ? named(reply.rest.replace(IT_IS, "")) : null;
  if (
    other !== null &&
    reply.says === "unclear" &&
    (code === null || asked.includes(other) === (reply.opens === "yes"))
  ) {
    return take([other]);
  }
  // Words that can't be the answer aren't, whatever they say no to: which option is it, then?
  if (!held && (reply.says === "no" || listed)) {
    const still = { key, code: null, label: "", words, nearest, near };
    return {
      key,
      said: {
        ...{ kind: "ask", why: oneOfThese(options) },
        open: { ...still, ...(also.length > 0 ? { also } : {}) },
      },
    };
  }
  const why = held
    ? `can be ${open.label}, or stay “${words}” as you wrote it. Say yes for ${open.label}, or no to keep your own words.`
    : code === null
      ? `can be ${open.label}, or another of its options. Which one is it?`
      : `can be ${open.label}. Say yes for that, or name another of its options.`;
  return { key, said: { kind: "ask", why, open } };
}

/** What these words are: the answer to a question with one, or one thing for a list. */
export async function choiceSaid(args: {
  accountId: string;
  profileId: string;
  question: ApplicableQuestion;
  value: string;
  /** The message itself, which a reply to a question of ours is the whole of. */
  message: string;
  locale: AppLocale;
  /** For a list: the options on it now, which nobody has to be asked about. */
  there?: readonly string[];
  /** For a list: the options named beside these words. They are kept with what is asked. */
  also?: readonly string[];
  llm?: ReadTypedLlm;
}): Promise<ChoiceSaid> {
  const { profileId, question, locale } = args;
  const spec = question.input as InputSpec;
  const { options, label, named } = await namesOf(profileId, question, locale);

  const now = saidNow(args.value, args.message);
  const words = tidyWords(unquoted(now.words));
  const code = named(words);
  if (code !== null) return { kind: "option", code };
  const oneOf = { kind: "ask" as const, why: oneOfThese(options) };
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
  const { also = [], there = [] } = args;
  const asks = {
    ...{ key: question.writes_to, nearest: null, near: null },
    ...(also.length > 0 ? { also: [...also] } : {}),
  };
  if (!held) {
    // A reply to an earlier question of ours: what they wrote first is what is kept.
    const before = now.before && saidWith(spec.type, unquoted(now.before), options, false);
    const open = { ...asks, code: null, label: "", words: before || words };
    // No dead end: the nearest one or two are named, and why it has to be one of them.
    const close = (reading.kind === "options" ? reading.codes : nearestIn(reading)?.codes) ?? [];
    const near = close.filter((c) => options.some((o) => o.code === c)).slice(0, 2);
    if (near.length === 0) return { ...oneOf, open };
    const because = "has to be one of its options, because what I ask next depends on it.";
    if (near.length > 1) {
      const names = near.map(label).join(" or ");
      return {
        kind: "ask",
        why: `${because} Closest to “${words}”: ${names}. Which one is it?`,
        open: { ...open, label: names, named: near },
      };
    }
    const code = near[0]!;
    return {
      kind: "ask",
      why: `${because} Closest to “${words}”: ${label(code)}. Say yes for that, or name another.`,
      open: { ...open, code, label: label(code) },
    };
  }
  if (reading.kind === "unknown") return again;
  const nearest = takesNearest(spec) ? nearestIn(reading) : null;
  const closest = nearest?.codes.find((c) => options.some((o) => o.code === c));
  const near = closest === undefined ? null : label(closest);
  // Read as an option that decides what comes next: theirs to say, never taken for them.
  // One that is on the list already opens its questions as it is, so nothing is asked.
  const read = decides && reading.kind === "options" && reading.whole ? reading.codes : [];
  const fresh = read
    .filter((c) => !there.includes(c) && !also.includes(c))
    .slice(0, spec.type === "multi_select" ? undefined : 1);
  const [first] = fresh;
  if (first !== undefined) {
    const names = fresh.map(label).join(" and ");
    return {
      kind: "ask",
      why: `can be ${names}, which is how I read “${words}”. Is that it? Say yes, or no to keep your own words.`,
      open: {
        ...{ ...asks, code: first, label: names, words, nearest, near },
        ...(fresh.length > 1 ? { named: fresh } : {}),
      },
    };
  }
  return { kind: "words", words, nearest, near };
}
