// A platform's name however a person types it in a rule (TASKS-TEDI 187):
// "Tik-Tok", "facebok", "Fészbukra", "инстик", "上ins". Instead of listing every
// form, the words are folded (case, accents, doubled letters, c and k) and
// compared closely with the few names there are. Only a rule is read this way:
// taking a near name for the platform there holds a post back, never sends one.

const fold = (word: string): string =>
  word
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ck|c/g, "k")
    .replace(/(\p{L})\1+/gu, "$1");

/** Names long enough that one letter off (two in "instagram") is still no other word. */
const NEAR: readonly (readonly [string, string])[] = (
  [
    ["facebook", "facebook feszbuk feszbook feisbuk feisbook фейсбук фэйсбук"],
    ["instagram", "instagram инстаграм"],
    ["youtube", "youtube"],
    ["linkedin", "linkedin линкедин"],
    ["pinterest", "pinterest пинтерест"],
    ["whatsapp", "whatsapp"],
  ] as const
).flatMap(([code, names]) => names.split(" ").map((n) => [code, fold(n)] as const));

/** Short names and nicknames: one letter off is often an ordinary word ("titok", "tiltok"), so these are the whole list. */
const EXACT: readonly (readonly [string, string])[] = (
  [
    ["tiktok", "tiktok tiktak tiktik toktok tikto tiktk tktok tiktol тикток тиктак"],
    ["facebook", "fesbuk feis fácsé fessebouc fratzenbuch фб фейс фейсик фэйс"],
    ["instagram", "insta инстик инстаг"],
    ["youtube", "jutub jutyub jutjub yutub yutjub utube yt ютуб ютюб ютьюб юутуб ютуп"],
    ["whatsapp", "guasap wasap watsap uatsap вотсап ватсап вацап воцап вотцап ватцап"],
    ["linkedin", "линкдин"],
  ] as const
).flatMap(([code, names]) => names.split(" ").map((n) => [code, fold(n)] as const));

/** What may be written onto a name and say nothing more: a case, a plural, "ours". Folded, as the names are. */
const ENDINGS = new Set(
  [
    "",
    "n on en t ot et at ra re rol rel ba be ban ben bol hoz hez nal nel nak nek val vel kal al ert ig",
    "nk unk unkra nkra nkon unkon nkat unkat m ok okat okra s es os",
    "а е у ы и ом ой ою ов ам ах ами ик ика ике ику иком",
  ]
    .join(" ")
    .split(" "),
);

/** How many letters apart two words are; two swapped letters count as one. */
function apart(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row.push(
        Math.min(
          rows[i - 1]![j]! + 1,
          row[j - 1]! + 1,
          rows[i - 1]![j - 1]! + same,
          swapped ? rows[i - 2]![j - 2]! + 1 : Infinity,
        ),
      );
    }
    rows.push(row);
  }
  return rows[a.length]![b.length]!;
}

/**
 * The platform a word names, and what is written onto it. The name has to reach
 * past the first `past` letters, so "Facebook-Werbung" is no name of two words;
 * `close` also takes a letter or two off.
 */
function nameIn(
  word: string,
  past: number,
  close: boolean,
): { code: string; ending: string } | null {
  for (const [code, name] of [...NEAR, ...EXACT]) {
    if (name.length <= past || (past > 0 && !close && name.length < 6)) continue;
    const ending = word.slice(name.length);
    // A long name begins longer words that are about it: "facebookoldal".
    // Two letters are a name only by themselves: "igen" is Hungarian for yes.
    const ends = name.length <= 2 ? ending === "" : name.length >= 7 || ENDINGS.has(ending);
    if (word.startsWith(name) && ends) return { code, ending };
  }
  if (!close) return null;
  for (const [code, name] of NEAR) {
    if (name.length <= past) continue;
    // "pintores" is Spanish for painters: only the longest name here bears two,
    // and keeps its "g": "instalamos" is "we install".
    const off = code === "instagram" && word.includes("g") ? 2 : 1;
    for (let length = name.length + off; length >= name.length - off; length--) {
      const [said, ending] = [word.slice(0, length), word.slice(length)];
      if (said.length === length && said[0] === name[0] && ENDINGS.has(ending))
        if (apart(said, name) <= off) return { code, ending };
    }
  }
  return null;
}

/** Names that are read by what stands beside them, or that are written without spaces. */
const BESIDE: readonly (readonly [RegExp, string])[] = [
  [
    /(?<=(?<!\p{L})(?:el|al|del)\s)face(?!\p{L})|(?<!\p{L})fac[eé](?:-(?:en|re|n|t|r[őo]l|be|ben|b[őo]l)|n|re|r[őo]l|ben|b[őo]l)(?!\p{L})/giu,
    "facebook",
  ],
  [/脸谱|面书|非死不可/gu, "facebook"],
  // "инструмент" and "instant" are no nickname; German "ins" is "into the".
  [
    /(?<!\p{L})инст(?:а|е|у|ы|ой|ою)(?!\p{L})|(?<=(?<!\p{L})(?:the|da)\s)gram(?!\p{L})/giu,
    "instagram",
  ],
  [/照片墙|(?<=\p{Script=Han}\s*)ins(?!\p{Script=Latin})/giu, "instagram"],
  [/领英/gu, "linkedin"],
  [/(?<!\p{L})(?:tt|тт)(?!\p{L})/giu, "tiktok"],
];

/** Pure: the same words with each near name of a platform written as the platform's own. */
export function namesSpelledOut(words: string): string {
  const text = BESIDE.reduce((t, [re, code]) => t.replace(re, code), words.normalize("NFKC"));
  const found = [...text.matchAll(/[\p{Script=Latin}\p{Script=Cyrillic}\p{M}]+/gu)];
  let out = "";
  let from = 0;
  for (let i = 0; i < found.length; i++) {
    // "Tik Tok", "face-book" and "what's app" are one name written as several words.
    for (let n = Math.min(3, found.length - i); n > 0; n--) {
      const part = found.slice(i, i + n);
      const gaps = part
        .slice(1)
        .map((m, k) => text.slice(part[k]!.index + part[k]![0].length, m.index));
      if (!gaps.every((g) => /^[\s'’‐-―-]{1,2}$/u.test(g))) continue;
      const hyphens = gaps.every((g) => /^[‐-―-]$/u.test(g));
      const joined = (ms: typeof part) => fold(ms.map((m) => m[0]).join(""));
      const named = nameIn(joined(part), joined(part.slice(0, -1)).length, hyphens);
      if (named === null) continue;
      const last = part.at(-1)!;
      // What is written onto the name stays where it says something of its own:
      // "Facebookhirdetés", and the "-ból" of "elég a Fészbukból", enough OF it.
      const kept = named.ending !== "bol" && ENDINGS.has(named.ending) ? "" : ` ${named.ending}`;
      out += text.slice(from, part[0]!.index) + named.code + kept;
      from = last.index + last[0].length;
      i += n - 1;
      break;
    }
  }
  return out + text.slice(from);
}
