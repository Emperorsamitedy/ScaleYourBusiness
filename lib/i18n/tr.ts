// A plain translator over one catalogue namespace — L-3a of
// TASKS-LANGUAGES.md, the intake's pattern (components/intake/words.ts)
// made general. Pure view helpers take a `Tr` so they stay testable
// without React, and default to English from messages/en.json — so
// English has one source, and what a screen said before is what it still
// says. Components pass next-intl's translator for the request's locale
// (components/sheet/useTr.ts), and must: the browser holds no English
// catalogue (./english), so there a helper left without its translator says
// nothing and the lack is reported (browser-english.test.ts finds them).

import { createTranslator } from "next-intl";
import type en from "../../messages/en.json";
import { englishAt, englishWords } from "./english";
import { missingWord } from "./missing";

/** key → text, over one namespace. */
export type Tr = (key: string, values?: Record<string, string | number>) => string;

const cache = new Map<string, Tr>();

/** English for one namespace ("report", "watch" …), from messages/en.json. */
export function englishTr(namespace: string): Tr {
  const had = cache.get(namespace);
  if (had) return had;
  // Made when it first says something: a module may bring its part after asking for this.
  let t: Tr | null = null;
  const tr: Tr = (key, values) => {
    if (t === null) {
      if (englishAt(namespace) === undefined) {
        missingWord(new Error(`No English here for ${namespace}.${key}`));
        return "";
      }
      t = createTranslator({
        locale: "en",
        messages: englishWords() as unknown as typeof en,
        namespace: namespace as "common",
      }) as unknown as Tr;
    }
    return t(key, values);
  };
  cache.set(namespace, tr);
  return tr;
}
