// Words typed under a choice among the person's own things: their products,
// their channels (TASKS-TEDI 154). What plain code can say about them, before
// a model is asked. Pure.
//
//   · "All of them", in any of the seven languages, is an answer: ALL_CODE, "no
//     single one is named" (data-model §3.4).
//   · A typo, a part of a name, or the name inside a longer reply is that
//     thing, when only one thing fits.
//     It is shown for the person to take, never recorded from here.
//   · Anything else goes to the reader, and is kept as said when nothing fits.

import { ALL_CODE } from "../core/enum-value";
import type { Offered } from "./own-answer";
import { plainWords } from "./said-words";

const list = (...words: string[]): ReadonlySet<string> => new Set(words.map(plainWords));

/** Said by itself, each of these is "all of them" and nothing else. */
const ALL = list(
  ...["all", "all of them", "all of these", "all of it", "them all", "everything", "every one"],
  ...["every one of them", "each one", "each of them", "all equally", "all of them equally"],
  ...["all the same", "all about the same", "no single one", "all products", "all my products"],
  ...["all our products", "all services", "all channels", "i want all of them to grow"],
  ...["alle", "alles", "alle davon", "alle gleich", "alle gleichermaßen", "alle zusammen"],
  ...["alle produkte", "alle meine produkte", "jedes davon"],
  ...["todos", "todas", "todo", "todos ellos", "todas ellas", "todos por igual"],
  ...["todas por igual", "todos los productos", "todos mis productos", "cada uno de ellos"],
  ...["tous", "toutes", "tout", "tous autant", "toutes autant", "tous à égalité"],
  ...["tous les produits", "tous mes produits", "chacun d'eux", "chacune d'elles"],
  ...["mind", "mindet", "mindegyik", "mindegyiket", "mindegyik egyformán", "mindent"],
  ...["az összes", "az összeset", "összes", "minden termék", "minden terméket", "valamennyi"],
  ...["все", "всё", "все одинаково", "все товары", "все сразу", "все поровну", "каждый из них"],
  ...["全部", "所有", "所有的", "都", "全都", "都要", "都一样", "全部都要", "每个", "每一个"],
);

/**
 * "All of them" inside a longer reply: "I want all of them to grow". Not "mind",
 * "todo" and "tout": in a sentence those are as often "never mind" and "todo el año".
 */
const things = ["products", "services", "items", "channels", "ones"];
const ALL_IN: readonly string[] = [
  ...["all of them", "all of these", "all of those", "all of it", "them all", "everything"],
  ...["every one", "each one", "each of them", "all equally", "all of the above"],
  ...["all three", "all four", "all five", "all six"],
  ...["every product", "every service", "every item", "every channel"],
  ...things.flatMap((t) =>
    ["all", "all my", "all our", "all the", "all of my", "all of our", "all of the"].map(
      (all) => `${all} ${t}`,
    ),
  ),
  ...["alle", "alles", "allen", "sämtliche", "jedes davon", "jeder davon", "jede davon"],
  ...["jedes produkt", "todos", "todas", "cada uno", "cada una"],
  ...["tous", "toutes", "chacun", "chacune"],
  ...["mindet", "mindegyik", "mindegyiket", "mindegyiknek", "mindent", "összes"],
  ...["összeset", "valamennyi", "valamennyit", "minden termék", "minden terméket"],
  ...["minden terméknek", "все", "всё", "всех", "каждый", "каждого", "каждую"],
].map(plainWords);
const ALL_IN_ZH = ["全部", "所有", "全都", "都要", "都想", "都一样", "每一个", "每个", "每种"];
/** The same of two things. */
const BOTH = [
  ...["both", "beide", "beides", "ambos", "ambas", "los dos", "las dos", "les deux"],
  ...["mindkettő", "mindkettőt", "mindkettőnek", "оба", "обе"],
].map(plainWords);
const BOTH_ZH = ["两个都", "两种都", "两个"];

/** One of these beside it, and it may be "not all" or "all but one": that is for the reader. */
const NARROWS = list(
  ...["not", "no", "don", "dont", "except", "but", "besides", "without", "than", "apart", "only"],
  ...["mostly", "especially", "nicht", "außer", "ausser", "ohne", "aber", "nur", "besonders"],
  ...["sondern", "kein", "keine", "excepto", "menos", "salvo", "pero", "solo", "sino", "sobre"],
  ...["sin", "ante", "pas", "sauf", "excepté", "mais", "hors", "seulement", "surtout", "avant"],
  ...["sans", "nem", "kivéve", "de", "csak", "főleg", "nélkül", "ne", "не", "нет", "кроме", "но"],
  ...["только", "особенно", "без"],
  // "Almost all", "mainly", "instead of", and "every day" or "all the same to me".
  ...["almost", "nearly", "mainly", "primarily", "instead", "vor", "hauptsächlich"],
  ...["tage", "casi", "principalmente", "días", "presque", "principalement", "jours"],
  ...["majdnem", "szinte", "leginkább", "elsősorban", "helyett", "почти", "вместо"],
  ...["равно", "время", "день"],
);
const NARROWS_ZH = /[不除但没只]|尤其|几乎|主要/u;

/** Small words around a name that are no part of it. */
const SMALL = list(
  ...["the", "a", "an", "my", "our", "der", "die", "das", "den", "dem", "ein", "eine", "einen"],
  ...["mein", "meine", "unser", "unsere", "el", "la", "los", "las", "un", "una", "mi", "mis"],
  ...["nuestro", "nuestra", "le", "les", "l", "une", "mon", "ma", "mes", "notre", "nos", "az"],
  ...["egy", "мой", "моя", "мои", "наш", "наша", "наши"],
);

const HAN = /\p{Script=Han}/u;
const wordsOf = (raw: string): string[] => plainWords(raw).match(/[\p{L}\p{N}]+/gu) ?? [];
const within = (said: readonly string[], phrase: string): boolean =>
  ` ${said.join(" ")} `.includes(` ${phrase} `);

/** Pure: "all of them" and nothing more. */
export const saysAll = (words: string): boolean => ALL.has(plainWords(words));

/** Pure: whether a longer reply has "all of them" in it, or "both" of two. */
function hasAll(said: readonly string[], two: boolean): boolean {
  const plain = said.join("");
  return (
    [...ALL_IN, ...(two ? BOTH : [])].some((phrase) => within(said, phrase)) ||
    [...ALL_IN_ZH, ...(two ? BOTH_ZH : [])].some((phrase) => plain.includes(phrase)) ||
    (said.at(-1) === "all" && said.at(-2) !== "at")
  );
}

const narrowed = (said: readonly string[]): boolean =>
  said.some((w) => NARROWS.has(w)) || within(said, "fast alle") || NARROWS_ZH.test(said.join(""));

/** What a name is told by: its words, or each two characters of a Chinese one. */
const marksOf = (name: string): string[] =>
  wordsOf(name)
    .filter((w) => !SMALL.has(w))
    .flatMap((w) =>
      HAN.test(w) && w.length > 2
        ? Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2))
        : [w],
    )
    .filter((w) => w.length >= 3 || HAN.test(w) || /\p{N}/u.test(w));

/**
 * Pure: the things a reply speaks of, by any word of their name that isn't in
 * every name ("Product 1" and "Product 2" are told apart by the figure).
 */
function spokenOf(said: readonly string[], options: readonly Offered[]): string[] {
  const plain = said.join("");
  const marks = options.map((o) => marksOf(o.label));
  const heard = (mark: string): boolean =>
    HAN.test(mark)
      ? plain.includes(mark)
      : said.some(
          (w) =>
            w === mark ||
            (!/\p{N}/u.test(mark) && w.startsWith(mark) && w.length <= mark.length * 2),
        );
  return options
    .filter((_, i) => marks[i]!.some((m) => !marks.every((of) => of.includes(m)) && heard(m)))
    .map((o) => o.code);
}

/** Pure: a longer reply that means all of them, and speaks of none by itself. */
function meansAll(words: string, own: readonly Offered[]): boolean {
  if (saysAll(words)) return true;
  const said = wordsOf(words);
  return !narrowed(said) && hasAll(said, own.length === 2) && spokenOf(said, own).length === 0;
}

/** Pure: the one thing named whole inside a longer reply ("the oak lamp, it's our best"), or null. */
function namedInside(words: string, own: readonly Offered[]): string | null {
  const said = wordsOf(words);
  if (narrowed(said) || hasAll(said, own.length === 2)) return null;
  const whole = own.filter((o) => {
    const name = wordsOf(o.label);
    return name.length > 0 && within(said, name.join(" "));
  });
  if (whole.length !== 1) return null;
  // Nothing else they said speaks of another: "the ceramic mug and the travel one" names two.
  const name = wordsOf(whole[0]!.label);
  const rest = said.filter((w) => !name.includes(w));
  return spokenOf(rest, own).length === 0 ? whole[0]!.code : null;
}

/** How many letters are wrong, missing, extra or swapped with the next one. */
function lettersApart(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(rows[i - 1]![j]! + 1, row[j - 1]! + 1, rows[i - 1]![j - 1]! + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j]!, rows[i - 2]![j - 2]! + 1);
      }
    }
    rows.push(row);
  }
  return rows[a.length]![b.length]!;
}

/** How far a typed word is from a word of a name; null when it is another word. */
function apart(said: string, word: string): number | null {
  if (said === word) return 0;
  // "Size 10" is not "Size 12".
  if (/\p{N}/u.test(said + word)) return null;
  const [short, long] = said.length < word.length ? [said, word] : [word, said];
  if (HAN.test(said)) {
    // Chinese has no spaces, so a whole reply is one word: "not the mug" holds the mug.
    if (short.length < 2 || !long.includes(short)) return null;
    return long === said && NARROWS_ZH.test(said.replace(word, "")) ? null : 1;
  }
  if (short.length >= 3 && short.length * 2 >= long.length && long.startsWith(short)) return 1;
  const most = long.length >= 7 ? 2 : long.length >= 4 ? 1 : 0;
  const n = lettersApart(said, word);
  return n <= most ? n : null;
}

/** The one thing these words name, by a typo or a part of its name; null when none or several fit. */
function nearest(words: string, options: readonly Offered[]): string | null {
  const bare = (raw: string): string[] => {
    const all = wordsOf(raw);
    const kept = all.filter((w) => !SMALL.has(w));
    return kept.length > 0 ? kept : all;
  };
  const said = bare(words);
  if (!said.some((w) => w.length >= 3 || HAN.test(w) || /\p{N}/u.test(w))) return null;
  const whole: { code: string; off: number }[] = [];
  const part: string[] = [];
  for (const o of options) {
    const left = bare(o.label);
    let off = 0;
    const fits = said.every((w) => {
      const found = left
        .map((word, i) => ({ i, n: apart(w, word) }))
        .filter((x): x is { i: number; n: number } => x.n !== null)
        .sort((a, b) => a.n - b.n)[0];
      if (!found) return false;
      off += found.n;
      left.splice(found.i, 1);
      return true;
    });
    if (!fits) continue;
    if (left.length === 0) whole.push({ code: o.code, off });
    else part.push(o.code);
  }
  if (whole.length === 0) return part.length === 1 ? part[0]! : null;
  whole.sort((a, b) => a.off - b.off);
  return whole[1]?.off === whole[0]!.off ? null : whole[0]!.code;
}

/**
 * Pure: the options that words under a list of the person's own things mean, or
 * null when plain code can't tell. Several things can be named with commas
 * between them, where several can be picked.
 */
export function thingsMeant(
  type: string,
  words: string,
  options: readonly Offered[],
): string[] | null {
  const own = options.filter((o) => o.code !== ALL_CODE);
  if (own.length < options.length && meansAll(words, own)) return [ALL_CODE];
  const parts =
    type === "multi_select" ? words.split(/[,;\n，；、]/).filter((p) => p.trim() !== "") : [words];
  const codes = parts.map((p) => nearest(p, own) ?? namedInside(p, own));
  return codes.length > 0 && codes.every((c): c is string => c !== null)
    ? [...new Set(codes)]
    : null;
}
