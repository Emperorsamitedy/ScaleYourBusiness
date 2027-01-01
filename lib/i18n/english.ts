// The English catalogue, for what is said without a translator and for
// reading a stored English sentence back (./stored, ./tr).
//
// On the server it is messages/en.json whole. The browser's code never
// holds that file (about 220 KB compressed, on every page until 2027-01-01):
// "#english" is empty there (package.json "imports"), and the few modules
// that match stored English bring their own part of it with `knowEnglish`.
// The parts are written by `npm run words:pages`.

import whole from "#english";
import type { Words } from "./page-words";
import { fillIn } from "./page-words";

const english: Words = whole as unknown as Words;

/** What is known of the English catalogue here. */
export const englishWords = (): Words => english;

/** A module's own part of it, for the browser; on the server it is there already. */
export function knowEnglish(...parts: unknown[]): void {
  for (const part of parts) fillIn(english, part as Words);
}

/** The branch or sentence at a dotted path, where it is known. */
export function englishAt(path: string): string | Words | undefined {
  let at: string | Words | undefined = english;
  for (const part of path.split(".")) at = typeof at === "object" ? at[part] : undefined;
  return at;
}
