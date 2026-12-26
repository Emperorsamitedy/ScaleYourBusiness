// What the check's panel is given (GET and POST /api/intake/leftover), and
// nothing else: every word in it is already in the reader's language.

/** The method kept with an answer the person confirmed from an earlier one (rule 6). */
export const FROM_EARLIER_METHOD = "your own earlier answer says it, and you said yes";

/** One of the person's own answers: what was asked, and what they said. */
export interface Said {
  question: string;
  answer: string;
}

export type LeftoverItemFinding =
  /** An earlier answer makes the question pointless: leave it out, or answer it anyway. */
  | { kind: "settled"; token: string; said: Said[]; more: number }
  /** An earlier answer already gives this one: yes, or change it. */
  | {
      kind: "answered";
      token: string;
      said: Said[];
      more: number;
      answer: string;
      /** Worked out from the figures of this many products together, in place of `said`. */
      products?: number;
    }
  /** Still worth answering, and why. */
  | { kind: "matters"; reason: string };

export interface LeftoverItem {
  question_id: string;
  prompt: string;
  /** What the person gave it so far; the two are never merged (rule 5). */
  status: "skipped" | "unknown";
  /** Whether it was held against the answers: a long list is not read to its end. */
  compared: boolean;
  /** Null while nothing is known about it: the question is shown as it is. */
  finding: LeftoverItemFinding | null;
}

export interface LeftoverView {
  /** The skipped and "not sure" questions, from when few are open; empty before that. */
  items: LeftoverItem[];
  /** The questions the person left out, each of which can be put back. */
  left_out: { question_id: string; prompt: string }[];
  /** The answers changed since the last check, so asking for one is worth it. */
  due: boolean;
}

export type LeftoverAction =
  | { action: "check" }
  | { action: "yes" | "leave_out"; question_id: string; token: string }
  | { action: "put_back"; question_id: string };
