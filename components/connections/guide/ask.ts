// The question some walks begin with (TASKS-TEDI 147): the answer says which
// steps there are. Which ones is in the guide's own data (GuideAsk); here is
// the walk an answer leaves, the answer a step belongs to, and how the answer
// is written down (useAnswer.ts keeps it). Pure, and safe on the server.

import type { Answer, ConnectGuide } from "./types";

export const ANSWERS: readonly Answer[] = ["yes", "no"];

const skipsStep = (guide: ConnectGuide<unknown>, answer: Answer, step: string): boolean =>
  guide.ask?.answers[answer].skips.includes(step) === true;

/** Pure: the walk with the steps an answer leaves; whole until there is one. */
export function pathOf<W>(guide: ConnectGuide<W>, answer: Answer | null): ConnectGuide<W> {
  if (guide.ask === undefined || answer === null) return guide;
  return { ...guide, steps: guide.steps.filter((s) => !skipsStep(guide, answer, s.id)) };
}

/**
 * Pure: the answer that goes with being sent to a step. One that only the other
 * answer has turns it: whoever is sent to the switch isn't professional yet.
 */
export function answerWith(
  guide: ConnectGuide<unknown>,
  answer: Answer | null,
  step: string,
): Answer | null {
  const has = ANSWERS.filter((a) => !skipsStep(guide, a, step));
  if (has.length === ANSWERS.length || (answer !== null && has.includes(answer))) return answer;
  return has[0] ?? answer;
}

/* ── kept for the visit ── */

export const ANSWER_KEY = "scalex.connect_guide.answer";

/** Pure: the answer kept to a question; null for none, or anything else. */
export function answerIn(raw: string | null, ask: string): Answer | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? "{}");
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || !Object.hasOwn(parsed, ask)) return null;
  const kept = (parsed as Record<string, unknown>)[ask];
  return ANSWERS.find((a) => a === kept) ?? null;
}

/** Pure: what to keep once a question is answered, or asked again (null). The others stay. */
export function withAnswer(raw: string | null, ask: string, answer: Answer | null): string {
  let all: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "{}");
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      all = { ...parsed };
    }
  } catch {
    // Not ours: started over.
  }
  delete all[ask];
  return JSON.stringify(answer === null ? all : { ...all, [ask]: answer });
}
