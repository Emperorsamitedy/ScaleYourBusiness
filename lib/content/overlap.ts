// "Nothing copies another business's wording" — P3-51, as a check, not a
// promise. Deterministic: a written text is refused when it shares
// OVERLAP_RULES.n words in a row with any of the niche's ads (their bodies
// and headlines). Learning from what works is the point; lifting another
// business's sentence is not, and a five-word run is where shared phrasing
// stops being a coincidence of the language.
//
// Words are compared lower-cased, accents and punctuation removed, so a
// changed comma or capital doesn't launder a copied line.

export const OVERLAP_RULES = {
  /** Words in a row that count as copying. */
  n: 5,
} as const;

/** Pure: a text's words, normalised for comparison. */
export function overlapWords(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
}

function grams(words: readonly string[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i + n <= words.length; i += 1) out.push(words.slice(i, i + n).join(" "));
  return out;
}

/** The n-grams of every text another business wrote — built once per brief. */
export function borrowedIndex(
  texts: readonly { ref: string; text: string }[],
  n: number = OVERLAP_RULES.n,
): Map<string, string> {
  const index = new Map<string, string>();
  for (const t of texts) {
    for (const g of grams(overlapWords(t.text), n)) if (!index.has(g)) index.set(g, t.ref);
  }
  return index;
}

export interface Borrowing {
  /** The shared run of words, as compared. */
  phrase: string;
  /** Whose text it is in: the ad's reference. */
  ref: string;
}

/** Pure: every run of n words `text` shares with the index, merged into the longest phrases. */
export function findBorrowings(
  text: string,
  index: ReadonlyMap<string, string>,
  n: number = OVERLAP_RULES.n,
): Borrowing[] {
  const words = overlapWords(text);
  const hits: Borrowing[] = [];
  let i = 0;
  while (i + n <= words.length) {
    const g = words.slice(i, i + n).join(" ");
    const ref = index.get(g);
    if (!ref) {
      i += 1;
      continue;
    }
    let end = i + n;
    while (end < words.length && index.has(words.slice(end - n + 1, end + 1).join(" "))) end += 1;
    hits.push({ phrase: words.slice(i, end).join(" "), ref });
    i = end;
  }
  return hits;
}

/* ── two of ScaleX's own ideas being the same one ── */

/** From this share of shared words up, two hooks are the same hook (D110). */
export const ALIKE_RULES = { idea: 0.6, first_frame: 0.6, script: 0.6, hook: 0.7 } as const;

/** The parts of a hook that are compared. */
export interface HookWords {
  hook: string;
  script: string;
  idea?: string | null;
  first_frame?: string | null;
}

/** Pure: a text's words of three letters or more; Chinese as pairs of characters. */
function wordSet(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of overlapWords(text)) {
    if (/\p{Script=Han}/u.test(w)) {
      const chars = [...w];
      for (let i = 0; i + 1 < chars.length; i += 1) out.add(chars[i]! + chars[i + 1]!);
    } else if (w.length >= 3) out.add(w);
  }
  return out;
}

/** Pure: the words two texts share, as a part of all their words (0 to 1). */
export function likeness(a: string, b: string): number {
  const x = wordSet(a);
  const y = wordSet(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  const all = x.size + y.size - shared;
  return all === 0 ? 0 : shared / all;
}

/** Pure: the part in which two hooks are the same, or null when they differ. */
export function alikeIn(a: HookWords, b: HookWords): string | null {
  if (likeness(a.idea ?? "", b.idea ?? "") >= ALIKE_RULES.idea) return "idea";
  if (likeness(a.first_frame ?? "", b.first_frame ?? "") >= ALIKE_RULES.first_frame)
    return "first frame";
  if (likeness(a.script, b.script) >= ALIKE_RULES.script) return "script";
  if (likeness(a.hook, b.hook) >= ALIKE_RULES.hook) return "hook line";
  return null;
}
