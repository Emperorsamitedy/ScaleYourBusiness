// The craft rules and the list of what Lex may do, on the server: the same two
// files the editor's page loads (public/clip-editor/lex-rules.js and
// lex-tools.js), so a number or a command is written down once. They are plain
// scripts that leave one object each; nothing else of the page is needed.

import "../../public/clip-editor/lex-rules.js";
import "../../public/clip-editor/lex-tools.js";

export type RuleName = "short" | "file" | "read" | "cover" | "product" | "word" | "peak";

/** One thing on the timeline as the rules see it. What nobody knows is left out. */
export interface ViewItem {
  id: string;
  kind: string;
  main?: boolean;
  off?: boolean;
  mute?: boolean;
  at: number;
  dur: number;
  /** Seconds of the file: where it starts, how much it plays, how long the file is. */
  in?: number;
  used?: number;
  file?: number;
  src?: string;
  talks?: boolean;
  back?: boolean;
  freeze?: boolean;
  text?: string;
  cap?: boolean;
  /** One word at a time. */
  one?: boolean;
  /** Words with the times they were said at, in seconds of the item. */
  heard?: { w: string; t: number; d: number }[] | null;
  /** Edges in parts of the picture from its middle: top, bottom, left, right. */
  box?: { a: number; b: number; l: number; r: number };
  product?: boolean;
  grade?: Record<string, unknown>[];
  join?: string | null;
  fx?: boolean;
  moves?: number[];
}
export interface View {
  w: number;
  h: number;
  limit?: boolean;
  ceil?: number;
  /** Fifty values a second of each file's loudness, 0 to 1. */
  waves?: Record<string, number[]>;
  items: ViewItem[];
}
export interface Fault {
  rule: RuleName;
  id: string;
  t: number;
  n: Record<string, number | string>;
  say: string;
}

interface Rules {
  CRAFT: {
    fps: number;
    shot_frames: number;
    peak: number;
    aim: { first_change: number; cuts_a_minute: number[]; silence: number; hook_words: number };
  };
  faults: (v: View) => Fault[];
  joined: (v: View) => { id: string; t: number }[];
  numbers: (v: View) => Record<string, unknown>;
  readTime: (i: Pick<ViewItem, "text" | "cap">) => number;
}
export interface ToolShape {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required: string[] };
}
interface Lex {
  EDITS: Record<string, Record<string, string>>;
  LEFT_OUT: Record<string, string>;
  listed: (s: string) => string[];
  argsOf: (line: string) => Record<string, boolean>;
  tools: () => ToolShape[];
}

const made = globalThis as unknown as { LEX_RULES: Rules; LEX: Lex };
export const CRAFT_RULES: Rules = made.LEX_RULES;
export const LEX: Lex = made.LEX;
