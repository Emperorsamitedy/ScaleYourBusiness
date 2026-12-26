// How many words a line takes to say, in every language a brief is written in.
// Pure: ./brief.ts and ./hooks.ts both count with it.

/** A Reel's speaking pace. */
export const WORDS_PER_SECOND = 2.5;

/**
 * L-5: Chinese is written without spaces between words, so a script in
 * the business's Chinese would count as one "word" and be refused. Each
 * Han, kana or Hangul character counts as the share of a word it takes to
 * say: Mandarin is spoken at about CJK_CHARS_PER_SECOND characters a
 * second against WORDS_PER_SECOND words. Text with none of them is counted
 * by its spaces.
 */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const CJK_CHARS_PER_SECOND = 4;

export const wordCount = (t: string): number => {
  const cjk = t.match(CJK)?.length ?? 0;
  if (cjk === 0) return t.split(/\s+/).filter((w) => w !== "").length;
  const others = t
    .replace(CJK, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return Math.round((cjk * WORDS_PER_SECOND) / CJK_CHARS_PER_SECOND) + others;
};
