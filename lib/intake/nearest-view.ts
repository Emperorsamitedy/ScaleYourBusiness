// What an answer in the owner's own words is closest to on its question's list,
// as a screen says it: under the words, never in their place (data-model §3.4).
// Pure: facts in, words out.

import type { Facts } from "../core/own-words";
import { kindsFor } from "../core/own-words";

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
