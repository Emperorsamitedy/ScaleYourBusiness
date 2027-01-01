// A finding being solved, as the bell and History list it (TASKS-TEDI 173, 178).

import { everySolution, solutionsOf } from "./read";
import type { Solution } from "./types";
import { waitsForPerson } from "./types";

/** One that waits for the person: a question to answer, or a plan to start. */
export interface SolvingLine {
  id: string;
  /** The plan in one sentence once there is one, the finding until then. */
  title: string;
  status: "asking" | "ready";
}

/** What History needs of one: its steps with their moments (components/trust/ledger solutionRows). */
export type SolutionLine = Pick<
  Solution,
  "id" | "title" | "status" | "created_at" | "started_at" | "updated_at"
> & {
  plan: string | null;
};

export async function solvingLines(profileId: string): Promise<SolvingLine[]> {
  return (await solutionsOf(profileId)).filter(waitsForPerson).map((s) => ({
    id: s.id,
    title: s.plan?.title ?? s.title,
    status: s.status === "ready" ? "ready" : "asking",
  }));
}

export async function solutionLines(profileId: string): Promise<SolutionLine[]> {
  return (await everySolution(profileId)).map((s) => ({
    id: s.id,
    title: s.title,
    status: s.status,
    created_at: s.created_at,
    started_at: s.started_at,
    updated_at: s.updated_at,
    plan: s.plan?.title ?? null,
  }));
}
