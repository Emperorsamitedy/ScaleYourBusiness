// Sends one folder of app/ its own words (lib/i18n/page-words.json). Each
// folder's layout.tsx is this and nothing more; the front page, which has
// none of its own, sends its words itself.

import type { ReactNode } from "react";
import { getMessages } from "next-intl/server";
import { pickWords } from "../../lib/i18n/page-words";
import type { Words } from "../../lib/i18n/page-words";
import list from "../../lib/i18n/page-words.json";
import { MoreWords } from "./Words";

export type WordsRoute = keyof typeof list.pages;

export async function PageWords({ of, children }: { of: WordsRoute; children: ReactNode }) {
  const all = (await getMessages()) as Words;
  return <MoreWords words={pickWords(all, list.pages[of])}>{children}</MoreWords>;
}
