// Shared contract between QuestionCard and the per-type controls.

import type { IntakeQuestion } from "@/lib/intake/types";
import type { Filled } from "../understand";

/** What a control currently holds. `wire: null` means nothing recordable yet. */
export interface ControlChange {
  wire: unknown;
  estimate?: boolean;
  /** What was typed, when plain code couldn't read it: Next has it read (TASKS-TEDI 45). */
  raw?: string;
}

export interface ControlProps {
  question: IntakeQuestion;
  /** Draft update — enables/disables "Record answer", clears inline errors. */
  onChange: (change: ControlChange) => void;
  /** Immediate submit — Enter in a field, or the single-select confirm beat. */
  onCommit: (change: ControlChange) => void;
  /** A draft waiting in this browser (lib/intake/browser-prefill.ts) — shown, never recorded until Record. */
  initial?: string | null;
  /** What was read from the person's own words, put back in the box to check. */
  filled?: Filled | null;
}
