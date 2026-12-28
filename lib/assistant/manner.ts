// How Lex talks to this business (TASKS-TEDI 110): asked while setting up,
// changed in Settings. It changes the wording of an answer and nothing else:
// the facts, the rules and what Lex may do stay as they are.
//
// Pure and safe in the browser.

export const MANNERS = ["short", "friendly", "reasons"] as const;
export type Manner = (typeof MANNERS)[number];

/** Short is how Lex talks unless the owner says otherwise; stored as null. */
export const USUAL_MANNER: Manner = "short";

/** Pure: what was sent, or null when it is no way of talking we have. */
export function parseManner(raw: unknown): Manner | null {
  return MANNERS.find((m) => m === raw) ?? null;
}

const LINE: Record<Exclude<Manner, "short">, string> = {
  friendly:
    "This owner asked you to talk like a friendly colleague: warm, everyday words, straight to them. The length rule, the facts and every other rule stay the same. No jokes about money, no praise nothing supports.",
  reasons:
    "This owner asked for the reason with every answer. After the answer and what to do next, say why in one or two short sentences, from the same context. Every other rule stays the same.",
};

/** Said to the model only when the owner chose something other than short. */
export function mannerLine(manner: Manner): string {
  return manner === "short" ? "" : `\n\n${LINE[manner]}`;
}
