// What a guide is made of (TASKS-MARKETING G-1, G-4, G-5): plain data, so a
// platform's steps are written once as words. A step's picture is a real
// screenshot, kept apart (shots.ts); nothing is drawn (TASKS-TEDI 141).
//
// W is what the words are. A platform's file may hold catalogue keys
// (ConnectGuide<string>), and sayGuide (steps.ts) turns them into the reader's
// own words where the guide is shown: <Guide {...sayGuide(guide, say)} />.
// An address or a title is the platform's own as it is; one that starts with
// "say:" is a catalogue key too (saidName, steps.ts).

import type { ReactNode } from "react";

/** How the reader knows the page, and where on it to look: said where there is no picture. */
export interface Place<W = ReactNode> {
  /** How the address begins, without https. None where nothing has one: a file, an app, ScaleX. */
  address?: string;
  /** What stands at the top of the page, as the page writes it. Only where somebody saw it. */
  top?: string;
  /** Where on the page to look. Where nobody saw it, what the button says and no more. */
  where: W;
  /** What comes after it is pressed. */
  then?: W;
}

/* ── the steps ── */

/** A step of the numbered list. */
export interface PlainStep<W = ReactNode> {
  words: W;
}

export type Device = "windows" | "mac" | "linux" | "phone";

/** Another way the step's screen can look, and what to do then. */
export interface StepVariant<W = ReactNode> {
  /** How to tell: "The page asks for a password first." */
  when: W;
  do: W;
}

/** What the page says when it goes wrong, and what to do. */
export interface StepStuck<W = ReactNode> {
  says: W;
  do: W;
}

/** What differs on one device. Anything left out stays as the step has it. */
export interface StepVersion<W = ReactNode> {
  /** Null where the page isn't opened from here on this device. */
  open?: OpenPage | null;
  expect?: W;
  do?: W;
  /** Its own where the screen is another one there: the computer's picture isn't shown then. */
  place?: Place<W>;
  variants?: readonly StepVariant<W>[];
  stuck?: readonly StepStuck<W>[];
}

/** The platform's page a step starts from, opened in a new tab while the step waits. */
export interface OpenPage {
  /** As its button names it: "Stripe". */
  name: string;
  /** Without https. */
  address: string;
}

/** One screen of the walk. As written it is the computer version. */
export interface WalkStep<W = ReactNode> {
  /** Stays the same when steps are added: the reader's place is kept by it. */
  id: string;
  /** A few words for the list of all steps. */
  name: string;
  /** Only where the page can be opened fresh: opened again halfway, a form would be empty. */
  open?: OpenPage | null;
  /** This screen is ScaleX's own box, which stands beside the walk: it is shown itself. */
  here?: true;
  /** One line: what you should see. */
  expect: W;
  /** One line: what to press. */
  do: W;
  place: Place<W>;
  variants?: readonly StepVariant<W>[];
  stuck?: readonly StepStuck<W>[];
  /** Only the devices where something differs. */
  devices?: Partial<Record<Device, StepVersion<W>>>;
}

export type GuideStep<W = ReactNode> = PlainStep<W> | WalkStep<W>;

/** The end: the key in ScaleX's own box, then the connection standing as connected. */
export interface DoneStep<W = ReactNode> {
  /** The platform's name as ScaleX lists it: "Stripe". */
  platform: string;
  /** ScaleX's own form is filled in at the end. Left out where the owner signs in on the platform's page. */
  form?: true;
  /** ScaleX's own button, as it is named on the card. "Connect" and the platform unless said. */
  button?: string;
  /** The step's name, for what is no connection, like a file read once. */
  name?: string;
  /** Said by the guide itself unless given. */
  expect?: W;
  do?: W;
  variants?: readonly StepVariant<W>[];
  stuck?: readonly StepStuck<W>[];
}

export type Answer = "yes" | "no";

/** A question asked before the first step: what is answered says which steps there are (ask.ts). */
export interface GuideAsk<W = ReactNode> {
  /** The answer is kept under it: guides that ask the same thing ask it once. */
  id: string;
  question: string;
  /** What the question means, in one line. */
  means: W;
  /** How somebody who isn't sure finds out: what this step of the guide says to press, and what it tells. */
  find: { step: string; tells: W };
  /** One line over the steps, and the ids of the steps this answer has no need of. */
  answers: Readonly<Record<Answer, { note: W; skips: readonly string[] }>>;
}

/** A whole connection, first screen to last. */
export interface ConnectGuide<W = ReactNode> {
  /** The platform's id, as in setup-steps.ts: the reader's place is kept under it. */
  id: string;
  ask?: GuideAsk<W>;
  /** All of them: an answer may leave some out. */
  steps: readonly WalkStep<W>[];
  done: DoneStep<W>;
}
