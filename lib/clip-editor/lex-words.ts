// The business's own name for Lex (TASKS-TEDI 97), in the editor's words too.
// The editor's words are keyed by the English, so the sentences that name Lex
// are listed here; a test holds the list to the editor's word file.

import { named } from "../assistant/name";
import { ASSISTANT } from "../core/assistant";
import type { AppLocale } from "../i18n/locales";
import type { EditorWords } from "./page";

export const LEX_NAMED = ["Lex", "Lex: {1}", "Tell Lex what to change", "What you and Lex said"];

/** Pure: the words of a language with the business's own name in Lex's place. */
export function lexWords(words: EditorWords, name: string, locale: AppLocale): EditorWords {
  if (name === ASSISTANT) return words;
  return {
    ...words,
    ...Object.fromEntries(LEX_NAMED.map((k) => [k, named(words[k] ?? k, name, locale)])),
  };
}
