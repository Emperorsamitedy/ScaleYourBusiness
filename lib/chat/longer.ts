// "Longer version" (TASKS-TEDI 109): Lex answers in a sentence or two, and
// the button under an answer sends these words as the owner's own message.
// The next answer is then the same question's, in full. Read by comparing
// with the button's own label in every language: no model is asked. Pure.

import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";

/** Ends what the model is asked when the owner wants the whole answer (lib/chat/service ANSWER_SYSTEM). */
export const LONGER_LINE = "(Longer version.)";

const plain = (s: string): string =>
  s
    .trim()
    .replace(/[.!?。！？…]+$/u, "")
    .trim()
    .toLowerCase();

/** Pure: whether a message asks for the longer version of the last answer, and nothing else. */
export function saysLonger(text: string): boolean {
  const said = plain(text);
  return LOCALES.some((l) => plain(trFor(l, "chat")("longer")) === said);
}

interface Said {
  role: "owner" | "system";
  text: string;
  intent: string | null;
}

/**
 * Pure: the question the longer version is of: the last thing the owner
 * asked, when it was a question. A request or a change has no longer
 * version, and a second press is still about the same question.
 */
export function questionBefore(turns: readonly Said[]): string | null {
  const last = [...turns].reverse().find((t) => t.role === "owner" && !saysLonger(t.text));
  return last && (last.intent === "ask" || last.intent === "social") ? last.text : null;
}
