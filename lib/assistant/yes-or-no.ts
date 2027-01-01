// A yes or a no to a question Lex asked, in the app's seven languages, with
// what people say around it: "Yes, that's it", "No, keep my own words". Strict:
// every word has to be one of these. A reply that opens with a yes or a no and
// says more is "unclear", so the question can be asked again. Pure.

import { plainWords, saysUnknown } from "../intake/said-words";

export type YesOrNo =
  | { says: "yes" }
  | { says: "no" }
  /** More than a yes or a no: which one it opened with (null for "not sure"), and the rest. */
  | { says: "unclear"; opens: "yes" | "no" | null; rest: string };

/** Longest first, so "no es eso" is read before "no". */
const list = (...words: string[]): readonly string[] =>
  [...new Set(words.map(plainWords))].sort((a, b) => b.length - a.length);

const YES = list(
  ...["yes", "yep", "yeah", "yup", "ja", "jawohl", "sí", "claro", "oui", "igen", "да"],
  ...["是的", "是", "对的", "对"],
);
const NO = list(
  ...["no", "nope", "nah", "nein", "nee", "non", "nem", "нет", "不是", "不对", "不", "否", "没有"],
);
/** The same said in other words. */
const AGREED = list(
  ...["that's it", "thats it", "that is it", "it is", "that's right", "thats right", "it's right"],
  ...["that is right", "that's correct", "right", "correct", "exactly", "sure", "ok", "okay"],
  ...["that one", "that's the one", "go ahead", "das ist es", "das stimmt", "stimmt", "genau"],
  ...["richtig", "so ist es", "passt", "eso es", "es eso", "así es", "correcto", "exacto", "vale"],
  ...["c'est ça", "c'est bien ça", "exact", "exactement", "tout à fait", "d'accord", "ez az"],
  ...["az az", "úgy van", "pontosan", "helyes", "rendben", "верно", "всё верно", "правильно"],
  ...["точно", "именно", "так и есть", "хорошо", "就是这个", "就是", "没错", "正确", "好的", "好"],
);
const KEPT = list(
  ...["keep my own words", "keep my words", "keep mine", "keep it", "keep them", "my own words"],
  ...[
    "my words",
    "keep what i wrote",
    "what i wrote",
    "as i wrote it",
    "leave it",
    "leave it as it is",
  ],
  ...["it isn't", "it's not", "it is not", "that's not it", "that isn't it", "that is not it"],
  ...["that's not right", "that's wrong", "not that", "not that one", "wrong", "as it is"],
  ...["meine eigenen worte", "meine worte", "meine eigenen worte behalten", "meine worte behalten"],
  ...["behalte meine worte", "behalten sie meine worte", "das stimmt nicht", "das ist es nicht"],
  ...["falsch", "mis propias palabras", "mis palabras", "deja mis palabras", "deje mis palabras"],
  ...[
    "conserva mis palabras",
    "conserve mis palabras",
    "no es eso",
    "mes propres mots",
    "mes mots",
  ],
  ...["garde mes mots", "gardez mes mots", "ce n'est pas ça", "a saját szavaim", "saját szavaim"],
  ...["maradjanak a saját szavaim", "maradjon, ahogy írtam", "ahogy írtam", "maradjon", "nem az"],
  ...["nem ez az", "мои слова", "оставь мои слова", "оставьте мои слова", "как я написал"],
  ...[
    "как я написала",
    "не то",
    "это не то",
    "保留我自己的话",
    "保留我的话",
    "用我自己的话",
    "用我的话",
  ],
);
const POLITE = list(
  ...["please", "thanks", "thank you", "lex", "bitte", "danke", "por favor", "gracias", "merci"],
  ...[
    "s'il vous plaît",
    "s'il te plaît",
    "kérem",
    "köszönöm",
    "пожалуйста",
    "спасибо",
    "请",
    "谢谢",
  ],
);

const AROUND = /^[\s.,;:!¡—–，。；！、-]+/;

/** The text after one of these, or null when it begins with none of them. */
function after(text: string, words: readonly string[]): string | null {
  const word = words.find(
    (w) =>
      text.startsWith(w) &&
      (/\p{Script=Han}$/u.test(w) || !/^[\p{L}\p{N}'-]/u.test(text.slice(w.length))),
  );
  return word === undefined ? null : text.slice(word.length).replace(AROUND, "");
}

/** Whether the whole text is made of these, with at least one that isn't only polite. */
function madeOf(text: string, words: readonly string[]): boolean {
  let rest = text;
  let said = false;
  while (rest !== "") {
    const next = after(rest, words);
    if (next !== null) said = true;
    const left = next ?? after(rest, POLITE);
    if (left === null) return false;
    rest = left;
  }
  return said;
}

const SAYS_YES = [...YES, ...AGREED].sort((a, b) => b.length - a.length);
const SAYS_NO = [...NO, ...KEPT].sort((a, b) => b.length - a.length);

/** Pure: what a reply says to a yes-or-no question; null when it isn't a reply to one. */
export function yesOrNo(reply: string): YesOrNo | null {
  const text = plainWords(reply);
  if (saysUnknown(text)) return { says: "unclear", opens: null, rest: "" };
  if (madeOf(text, SAYS_YES)) return { says: "yes" };
  if (madeOf(text, SAYS_NO)) return { says: "no" };
  const yes = after(text, YES);
  if (yes !== null) return { says: "unclear", opens: "yes", rest: yes };
  const no = after(text, NO);
  return no === null ? null : { says: "unclear", opens: "no", rest: no };
}
