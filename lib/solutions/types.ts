// How a finding gets solved (TASKS-TEDI 173), as the server and the screen
// both read it. Pure: safe in the browser.

/** A ready-made way to solve one finding, written for this business. */
export interface Way {
  /** "w0", "w1" …: its place under the finding. */
  id: string;
  title: string;
  /** One plain sentence: how it would go. */
  how: string;
}

/** The ways under one finding, by the finding's place in the report. */
export interface FindingWays {
  finding: number;
  ways: Way[];
}

/** What was liked: a way ("w1"), or a recommendation by its place in the report ("r0"). */
export interface PickedWay {
  id: string;
  title: string;
}

/** A question ScaleX asks back. "Not sure" is an answer of its own (rule 5). */
export interface FollowUp {
  ask: string;
  options: string[];
  answer: string | null;
  unsure: boolean;
}

/**
 * What ScaleX can begin by itself on the press. Closed: a plan can't say
 * ScaleX does anything else, whatever the model wrote.
 */
export const STARTS = ["posts", "filming", "marketing_plan"] as const;
export type Start = (typeof STARTS)[number];

/** The screens a person's own step can open. Every route exists (tested). */
export const PLACES = {
  content: "/content",
  website: "/site",
  prices: "/simulate",
  competitors: "/competitors",
  connections: "/connections",
  customers: "/customers",
  reviews: "/reviews",
  support: "/support",
  money: "/cash",
  facts: "/profile",
} as const;
export type Place = keyof typeof PLACES;

export interface PlanStep {
  text: string;
  who: "scalex" | "you";
  /** What ScaleX begins; only on its own steps. */
  start: Start | null;
  /** The screen where a person's step is done. */
  place: Place | null;
  done: boolean;
  /** Where what ScaleX began is waiting, once it has begun. */
  href: string | null;
  /** It could not begin: said in the words of the part that refused. */
  problem: string | null;
}

export interface SolutionPlan {
  /** The whole solution in one short sentence. */
  title: string;
  steps: PlanStep[];
}

export type SolutionStatus = "asking" | "ready" | "started" | "done" | "dropped";

export interface Solution {
  id: string;
  finding_key: string;
  title: string;
  status: SolutionStatus;
  picked: PickedWay[];
  own_words: string | null;
  questions: FollowUp[];
  plan: SolutionPlan | null;
  started_at: string | null;
  created_at: string;
  updated_at: string;
}

export const SOLVE_LIMITS = {
  /** What a person may type in the field. */
  words: 1000,
  /** One answer typed instead of picked. */
  answer: 400,
  ways: 4,
  questions: 2,
  options: 4,
  steps: 5,
  /** Presses that ask the model, for one business in a day. */
  per_day: 40,
} as const;

/** A finding's own name across reports: its area and its title. */
export const solutionKey = (f: { area?: string; title: string }): string =>
  `${f.area ?? ""}:${f.title.trim().toLowerCase().replace(/\s+/g, " ")}`;

/** It waits for the person: a question to answer, or a plan to start. */
export const waitsForPerson = (s: Pick<Solution, "status">): boolean =>
  s.status === "asking" || s.status === "ready";

/** Every step is done, those ScaleX began among them. */
export const allDone = (plan: SolutionPlan): boolean => plan.steps.every((s) => s.done);
