// What an answer in the owner's own words is closest to on its question's list,
// as a screen says it: under the words, never in their place (data-model §3.4).
// Pure: facts in, words out.

import type { Facts } from "../core/own-words";
import { kindsFor, wordsFor } from "../core/own-words";

export interface NearestShown {
  /** The answer's own key, which confirming or changing it names. */
  key: string;
  /** What the owner wrote. */
  words: string;
  /** The closest options, and the same in the reader's words. */
  codes: string[];
  text: string;
  /** "confirmed" once the owner said it is right, or chose it. */
  basis: "nearest" | "confirmed";
}

/** Own words with nothing beside them: nothing was near, nobody read them, or the owner said it was not quite it. */
export interface NearestOpen extends Omit<NearestShown, "basis"> {
  codes: [];
  text: "";
  basis: "open";
}

/** Null when the answer is an option, when nothing is near, and when the owner said so. */
export function nearestShown(
  key: string,
  facts: Facts,
  /** An option of this question in the reader's words. */
  label: (code: string) => string,
): NearestShown | null {
  const near = kindsFor(key, facts).filter((k) => k.words !== null);
  const [first] = near;
  if (!first) return null;
  return {
    key,
    words: first.words!,
    codes: near.map((k) => k.code),
    text: near.map((k) => label(k.code)).join(", "),
    basis: first.basis === "confirmed" ? "confirmed" : "nearest",
  };
}

/**
 * What a screen where it can be said draws under the words: what is nearest,
 * or that nothing is chosen yet, so that it always can be. A prompt is given
 * nearestShown alone.
 */
export function nearestLine(
  key: string,
  facts: Facts,
  label: (code: string) => string,
  /** Whether this answer's list takes a nearest, and it can be said here. */
  takes: boolean,
): NearestShown | NearestOpen | null {
  const shown = nearestShown(key, facts, label);
  if (shown !== null || !takes) return shown;
  const words = wordsFor(key, facts);
  return words === null ? null : { key, words, codes: [], text: "", basis: "open" };
}
