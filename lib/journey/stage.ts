// Where an owner stands in getting started (ux-spec §7.0, "The journey",
// owner, 2026-11-28: "the flow and everything kind of looks like broken
// to me… plan that"). Pure: every caller reads the same facts and
// gets the same answer, so sign-in, Getting started, Home and the menu can
// never disagree about what comes next.
//
// The five steps, in order:
//   language  – the business's language and currency (the first step)
//   interview – the core questions, then on until fewer than
//               QUESTIONS_LEFT are open, with Lex or on the form
//   diagnosis – the first report
//   connect   – the platforms the answers name (optional): done when every
//               one that can be connected is (lib/connectors/wanted)
//   mode      – how Lex works for this business
//
// An owner is SET UP once the first diagnosis exists. Before that, Home
// is Getting started; after it, the two remaining steps are a card on
// Home until they are done.
//
// A new business keeps answering until fewer than QUESTIONS_LEFT questions
// are open (TASKS-TEDI item 63); the steps after the interview wait for
// that. "I don't know" closes a question like any answer, so nobody has to
// know everything to get through, and the diagnosis can always be opened
// with what has been answered so far.

import type { WantedPlatform } from "../connectors/wanted";
import { connectStepDone } from "../connectors/wanted";

export const JOURNEY_STEPS = ["language", "interview", "diagnosis", "connect", "mode"] as const;
export type JourneyStep = (typeof JOURNEY_STEPS)[number];

/** The interview is enough once fewer questions than this are open. */
export const QUESTIONS_LEFT = 10;

/** What the database says about one business, read by lib/journey/read.ts. */
export interface JourneyFacts {
  /** The business's currency has been chosen (the language step's answer). */
  currency_chosen: boolean;
  /** Current facts on the profile, from any source. */
  facts: number;
  /** The interview's core questions were all answered at least once. */
  core_done: boolean;
  /**
   * Questions still open (lib/profile/open-questions, the one definition);
   * null when no question bank is loaded, which holds nobody back.
   */
  open_questions: number | null;
  /** A diagnosis report exists. */
  has_report: boolean;
  /** Platforms connected and working now, one that only posts too; never a file brought in. */
  connections: number;
  /** The platforms the answers name, each with where it stands; empty when they name none. */
  wanted: readonly WantedPlatform[];
  /** A "how Lex works" decision exists. */
  mode_decided: boolean;
}

export interface Journey {
  /** Each step, done or not, in order. */
  steps: { step: JourneyStep; done: boolean }[];
  /** The first step not done; null when all five are. */
  next: JourneyStep | null;
  /** The first diagnosis exists: Home opens, and the rest is optional. */
  set_up: boolean;
  /** The interview has begun but is not done. */
  interview_started: boolean;
  /** The core questions have all been answered at least once. */
  core_done: boolean;
  /**
   * How many questions are open while that is still too many: the questions
   * come before the set-up steps. Null when few enough are left, or unknown.
   */
  keep_answering: number | null;
  /** Steps done, of five. */
  done: number;
  /** The platforms the answers name, for the connect step to list. */
  wanted: readonly WantedPlatform[];
}

/** Pure: where this business stands. */
export function journeyOf(f: JourneyFacts): Journey {
  const keepAnswering =
    f.open_questions !== null && f.open_questions >= QUESTIONS_LEFT ? f.open_questions : null;
  const doneBy: Record<JourneyStep, boolean> = {
    // A business that already has a report was set up before this screen
    // existed: its language step is not asked again.
    language: f.currency_chosen || f.has_report,
    interview: (f.core_done && keepAnswering === null) || f.has_report,
    diagnosis: f.has_report,
    connect: connectStepDone(f.wanted, f.connections),
    mode: f.mode_decided,
  };
  const steps = JOURNEY_STEPS.map((step) => ({ step, done: doneBy[step] }));
  const next = steps.find((s) => !s.done)?.step ?? null;
  return {
    steps,
    next,
    set_up: f.has_report,
    interview_started: !doneBy.interview && f.facts > 0,
    core_done: f.core_done,
    keep_answering: keepAnswering,
    done: steps.filter((s) => s.done).length,
    wanted: f.wanted,
  };
}

export type StepStatus = "done" | "next" | "later" | "afterInterview" | "afterDiagnosis";

/**
 * Pure: the word beside a step on Getting started. The first step not done
 * is "next"; a step that needs an earlier one says which; any other open
 * step can be done whenever the owner likes.
 */
export function statusOf(journey: Journey, step: JourneyStep): StepStatus {
  const doneOf = (s: JourneyStep) => journey.steps.find((r) => r.step === s)?.done === true;
  if (doneOf(step)) return "done";
  if (journey.next === step) return "next";
  if (step === "diagnosis" && !doneOf("interview")) return "afterInterview";
  if (step === "mode" && !doneOf("diagnosis")) return "afterDiagnosis";
  return "later";
}

/** Where each step is done. The interview's two ways are both offered on its card. */
export const STEP_HREF: Record<JourneyStep, string> = {
  language: "/start#language",
  interview: "/intake",
  diagnosis: "/report",
  connect: "/connections",
  mode: "/mode",
};

/**
 * Where a finished step is opened again to be seen or changed (TASKS-TEDI
 * item 64). The answers are changed on the fact sheet, where every one of
 * them stands; the language and currency on their own settings page.
 */
export const CHANGE_HREF: Record<JourneyStep, string> = {
  ...STEP_HREF,
  language: "/settings/language",
  interview: "/profile",
};

/** The form, going through every question still open, each once. */
export const INTERVIEW_WHAT_IS_OPEN = "/intake?again=start";

/** The interview with Lex, in the conversation (components/chat/LexInterview). */
export const INTERVIEW_WITH_LEX = "/chat?interview=1";

/** Lex, going through every question still open, each once. */
export const INTERVIEW_WHAT_IS_OPEN_WITH_LEX = `${INTERVIEW_WITH_LEX}&again=start`;

/**
 * Pure: the interview's two ways in from Getting started. The first interview
 * stops asking when its eight minutes are spent (lib/interviewer/first-interview),
 * with many questions still open and sometimes the core unfinished; the plain
 * address then only says it is complete. So once the interview has begun, both
 * ways go on through what is open: the usual questions first, then the rest.
 */
export function interviewWays(j: Pick<Journey, "interview_started">): {
  withLex: string;
  withForm: string;
} {
  return j.interview_started
    ? { withLex: INTERVIEW_WHAT_IS_OPEN_WITH_LEX, withForm: INTERVIEW_WHAT_IS_OPEN }
    : { withLex: INTERVIEW_WITH_LEX, withForm: STEP_HREF.interview };
}
