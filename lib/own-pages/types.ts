// What the card about the business's own pages is drawn from (task 121 of
// TASKS-TEDI, specs/own-pages-v1.md). Types only: the screen reads these too.

import type { OwnPlatform, Why } from "./rules";

/** A page that waits for the person's word. */
export interface WaitingPage {
  id: string;
  platform: OwnPlatform;
  /** The platform's own name, the same in every language. */
  label: string;
  /** The name in the search result or on the map; the @name when there is none. */
  name: string;
  /** The address as it is read aloud, and as it is opened. */
  address: string;
  url: string;
  why: Why;
  /** The town, when that is part of why. */
  town: string | null;
}

export interface KeptPage {
  platform: OwnPlatform;
  label: string;
  address: string;
  url: string;
}

/**
 * "soon": the name or the country isn't known yet. "town": it needs the town.
 * "looking": a look is under way. "found": pages wait for a yes or a no.
 * "nothing": none was found, or none is left. "closed": the pages are on record.
 */
export type PagesState = "soon" | "town" | "looking" | "found" | "nothing" | "closed";

export interface PagesView {
  state: PagesState;
  /** The first look may begin: the card asks for it once. */
  due: boolean;
  waiting: WaitingPage[];
  /** What the person said yes to, or typed in, here. */
  kept: KeptPage[];
  /** The answer in the person's own words, when they gave one. */
  said: string | null;
  /** A week has passed since the last look, and the question is still open. */
  again: boolean;
}

export const PAGE_CHOICES = ["yes", "no", "none"] as const;
export type PageChoice = (typeof PAGE_CHOICES)[number];

export type PagesProblem = "moved" | "not_a_page" | "not_a_town";
