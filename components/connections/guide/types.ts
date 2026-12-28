// What a guide is made of (TASKS-MARKETING G-1, G-4, G-5): plain data, so a
// platform's steps are written once as words and drawn by code. Never a filmed
// account, a logo or a real key.
//
// W is what the words are. A platform's file may hold catalogue keys
// (ConnectGuide<string>), and sayGuide (steps.ts) turns them into the reader's
// own words where the guide is shown: <Guide {...sayGuide(guide, say)} />.
// A picture's words are the platform's own names as they are; one that starts
// with "say:" is a catalogue key too (saidName, steps.ts).

import type { ReactNode } from "react";

/* ── a picture ── */

/** "file" is a file in a folder or in the window that opens to choose one. */
export type SceneRowKind = "menu" | "button" | "field" | "toggle" | "key" | "text" | "file";

export interface SceneRow {
  kind: SceneRowKind;
  /** The name as the platform's own page shows it; for a key, what the key is called. */
  text: string;
  /** The one row the pointer goes to. */
  target?: true;
  /** What stands in the box, or the chosen file's name. A key is drawn as dots whatever is given. */
  typed?: string;
  /** The keys pressed together there, drawn beside a box: ["Ctrl", "V"]. */
  keys?: readonly string[];
}

export type SceneAction = "press" | "type" | "copy" | "choose" | "open_file";

export interface Scene {
  /** The page's address, without https; the folder's name for frame "files", the app's for "app". */
  address: string;
  title: string;
  /** Up to six, one of them the target. */
  rows: readonly SceneRow[];
  action: SceneAction;
  /** Whose window it is: a web page unless said, a folder of files, or an app on a phone. */
  frame?: "page" | "files" | "app";
}

/* ── the steps ── */

/** A step as words with a picture: what the numbered list shows. */
export interface PlainStep<W = ReactNode> {
  words: W;
  scene?: Scene | null;
  /** What the picture shows, for a screen reader. Without one, the page and the named row. */
  label?: string;
}

export type Device = "windows" | "mac" | "linux" | "phone";

/** Another way the step's screen can look, and what to do then. */
export interface StepVariant<W = ReactNode> {
  /** How to tell: "The page asks for a password first." */
  when: W;
  do: W;
  scene?: Scene | null;
  label?: string;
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
  /** Null takes the picture away; left out keeps the step's. */
  scene?: Scene | null;
  label?: string;
  variants?: readonly StepVariant<W>[];
  stuck?: readonly StepStuck<W>[];
}

/** The platform's page a step starts from, opened in a new tab while the step waits. */
export interface OpenPage {
  /** As its button names it: "Stripe". */
  name: string;
  /** Without https, like a picture's address. */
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
  scene?: Scene | null;
  label?: string;
  variants?: readonly StepVariant<W>[];
  stuck?: readonly StepStuck<W>[];
  /** Only the devices where something differs. */
  devices?: Partial<Record<Device, StepVersion<W>>>;
}

export type GuideStep<W = ReactNode> = PlainStep<W> | WalkStep<W>;

/** A box of ScaleX's own form. Drawn as dots unless what is typed there may be shown. */
export interface DoneBox {
  /** The box's name as ScaleX shows it. */
  name: string;
  /** For what is no key: a shop's address, an account's number. */
  typed?: string;
}

/** The end: the key in ScaleX's own box, then the connection standing as connected. */
export interface DoneStep<W = ReactNode> {
  /** The platform's name as ScaleX lists it: "Stripe". */
  platform: string;
  /** None where the owner signs in on the platform's own page. */
  boxes?: readonly DoneBox[];
  /** ScaleX's own button, as it is named on the card. "Connect" and the platform unless said. */
  button?: string;
  /** For what is no connection, like a file read once: the step's name, how it stands, the picture's name. */
  name?: string;
  stands?: string;
  label?: string;
  /** Said by the guide itself unless given. */
  expect?: W;
  do?: W;
  variants?: readonly StepVariant<W>[];
  stuck?: readonly StepStuck<W>[];
}

/** A whole connection, first screen to last. */
export interface ConnectGuide<W = ReactNode> {
  /** The platform's id, as in setup-steps.ts: the reader's place is kept under it. */
  id: string;
  steps: readonly WalkStep<W>[];
  done: DoneStep<W>;
}
