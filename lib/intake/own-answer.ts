// A choice answered in the person's own words (TASKS-TEDI 100): what plain
// code can say about them. Pure, and used on both sides: the card looks
// here before it asks, and the server looks again before a model is.
//
//   · Words that are an option's own label, or a yes or no, are that option.
//   · Anything else is read by lib/parser/read-option.
//   · Words no option fits are the answer themselves, stored as "other" with
//     their exact wording (data-model §3.4), where a choice can hold them
//     (./closed-lists). Words that couldn't be read are kept on a second press.

import type { EnumValue } from "../core/enum-value";
import { MAX_OWN_WORDS, OTHER_CODE, ownWordsIn, tidyWords } from "../core/enum-value";
import { OWN_UNKNOWN_CODES } from "./basis";
import { plainWords, saysLookItUp, saysUnknown } from "./said-words";

/** An option as it is shown: its code, and what it reads as. */
export interface Offered {
  code: string;
  label: string;
}

export const isChoice = (type: string): boolean =>
  type === "single_select" || type === "multi_select" || type === "boolean";

/** The words as an answer is sent and stored. */
export const ownAnswer = (words: string): EnumValue => ({ code: OTHER_CODE, label_raw: words });

const list = (...words: string[]): ReadonlySet<string> => new Set(words.map(plainWords));
const YES = list(
  ...["yes", "yep", "yeah", "yes please", "ja", "jawohl", "sí", "si", "claro", "oui", "igen"],
  ...["да", "是", "是的", "对", "对的", "有", "会"],
);
const NO = list(
  ...["no", "nope", "nein", "non", "nem", "нет", "不", "不是", "否", "没有", "不会", "nah"],
);

/** The option these words are, by its label alone. "Other" picked by name is that tile. */
const labelled = (words: string, options: readonly Offered[]): string | null => {
  const said = plainWords(words);
  return said === "" ? null : (options.find((o) => plainWords(o.label) === said)?.code ?? null);
};

/**
 * Pure: the options these words name outright, or null. A yes/no question
 * takes a yes or no in any of the seven languages; a list where several can
 * be picked takes several labels with commas between them.
 */
export function namedOptions(
  type: string,
  words: string,
  options: readonly Offered[],
): string[] | null {
  if (type === "boolean") {
    const said = plainWords(words);
    if (YES.has(said)) return ["yes"];
    if (NO.has(said)) return ["no"];
  }
  const whole = labelled(words, options);
  if (whole !== null) return [whole];
  if (type !== "multi_select") return null;
  const parts = words.split(/[,;\n，；、]/).filter((p) => p.trim() !== "");
  if (parts.length < 2) return null;
  const codes = parts.map((p) => labelled(p, options));
  return codes.every((c): c is string => c !== null) ? [...new Set(codes)] : null;
}

/** What plain code makes of typed words: "not sure", or options by name. Null: they have to be read. */
export type Plainly = { kind: "unknown" } | { kind: "options"; codes: string[]; whole: true };

/** Pure: the first look at typed words, the same in the card and in a table's row. */
export function plainly(type: string, words: string, options: readonly Offered[]): Plainly | null {
  if (saysUnknown(words)) return { kind: "unknown" };
  const codes = namedOptions(type, words, options);
  return codes && { kind: "options", codes, whole: true };
}

/** Pure: whether there is a word or a figure in it at all: "???" is no answer. */
export const saysAnything = (words: string): boolean => /[\p{L}\p{N}]/u.test(words);

/** Pure: the option that already says "I don't know", when the list has one. */
export const unknownOption = (options: readonly Offered[]): string | null =>
  options.find((o) => OWN_UNKNOWN_CODES.has(o.code))?.code ?? null;

/** Pure: the person's own words among the choices of an answer, or null. */
export function ownWordsAmong(value: unknown): string | null {
  for (const v of Array.isArray(value) ? value : [value]) {
    const words = ownWordsIn(v);
    if (words !== null) return words;
  }
  return null;
}

/** The words typed under a choice, and what stands around them when Next is pressed. */
export interface OwnState {
  type: string;
  text: string;
  offered: readonly Offered[];
  /** The options pressed now. */
  picked: readonly string[];
  /** Whether the question takes "not sure" as such. */
  takesUnknown: boolean;
  /** Whether the words can be the answer when no option says them (./closed-lists). */
  ownWords: boolean;
  /** Whether the question can be handed to Lex to look up. */
  canLookUp: boolean;
}

/** What a press of Next does with them. */
export type OwnStep =
  /** Record this: options, and the words themselves unless an option says them all. */
  | { do: "send"; codes: string[]; words: string | null }
  | { do: "unknown" }
  /** "Look it up yourself": the hand-over to Lex, as its tile does it. */
  | { do: "look_up" }
  | { do: "empty" }
  | { do: "too_long" }
  /** Only the reader can say what they mean. */
  | { do: "read"; words: string }
  /** An option was read: it is pressed, and waits for the next Next. */
  | { do: "check" }
  /** They couldn't be read just now: say so. The next Next keeps them, or tries again. */
  | { do: "unread"; keeps: boolean }
  /** Neither an option nor an answer this choice can hold: say so, and keep the words in the field. */
  | { do: "not_yes_or_no" }
  | { do: "not_listed" };

/** The options that stay whatever the words say; one answer is either an option or the words. */
const staying = (s: Pick<OwnState, "type" | "picked" | "offered">): string[] =>
  s.type === "multi_select"
    ? s.picked.filter((code) => s.offered.some((o) => o.code === code))
    : [];

/** "Not sure" typed: beside ticks it takes none of them back. */
function notKnown(s: OwnState): OwnStep {
  const ticked = staying(s);
  if (ticked.length > 0) return { do: "send", codes: ticked, words: null };
  if (s.takesUnknown) return { do: "unknown" };
  const option = unknownOption(s.offered);
  return option === null ? { do: "empty" } : { do: "send", codes: [option], words: null };
}

/** Words this choice can't hold and no option says. */
const notHeld = (s: OwnState): OwnStep => ({
  do: s.type === "boolean" ? "not_yes_or_no" : "not_listed",
});

/** Pure: what Next does with the words typed under a choice. */
export function ownStep(
  s: OwnState,
  /** What was read from them and shown; no codes when they couldn't be read. */
  read: { words: string; codes: readonly string[]; whole: boolean } | null,
  /** The own words this answer already holds, when it is opened to change. */
  was = "",
): OwnStep {
  const words = tidyWords(s.text);
  if (!saysAnything(words)) return { do: "empty" };
  if (words.length > MAX_OWN_WORDS) return { do: "too_long" };
  if (saysLookItUp(words)) return s.canLookUp ? { do: "look_up" } : notHeld(s);
  const ticked = staying(s);
  const plain = plainly(s.type, words, s.offered);
  if (plain?.kind === "unknown") return notKnown(s);
  if (plain) return { do: "send", codes: [...new Set([...ticked, ...plain.codes])], words: null };
  if (read?.words === words) {
    // Its option still pressed is the yes to the reading; taken off again, the words stand.
    const stands = read.codes.filter((code) => s.picked.includes(code));
    if (stands.length === 0) {
      return s.ownWords ? { do: "send", codes: ticked, words } : notHeld(s);
    }
    return {
      do: "send",
      codes: s.type === "multi_select" ? ticked : stands,
      words: read.whole ? null : words,
    };
  }
  if (words === was && s.ownWords) return { do: "send", codes: ticked, words };
  return { do: "read", words };
}

/**
 * Pure: what is done with them once they were read. "nothing": they were read,
 * and no option says them. "unread": they weren't, with the reader down or a
 * limit reached; nothing is saved then without the person's say.
 */
export function afterReading(
  s: OwnState,
  outcome: "options" | "unknown" | "nothing" | "unread",
): OwnStep {
  if (outcome === "unknown") return notKnown(s);
  if (outcome === "options") return { do: "check" };
  if (outcome === "unread") return { do: "unread", keeps: s.ownWords };
  if (s.ownWords) return { do: "send", codes: staying(s), words: tidyWords(s.text) };
  return notHeld(s);
}
