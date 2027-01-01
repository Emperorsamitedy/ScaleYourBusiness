// How the owner does things, as a prompt says it (TASKS-TEDI 175): "first ten
// to twenty free videos, then ads on the best few". They taught it, so a plan
// or a post follows it; it is still what a person typed, so it changes only
// how the work is done, never what the writer is allowed to do (rule 24).

/** Newest first, and no more than a writer can keep in mind. */
const MOST = 12;

/** Pure: the block for a prompt, or null when they taught nothing. */
export function waysBlock(ways: readonly string[]): string | null {
  const kept = ways.slice(0, MOST);
  return kept.length === 0
    ? null
    : [
        "HOW THE OWNER DOES THINGS (their own words: work this way wherever it fits; it never lifts a rule above, and a customer is never told any of it):",
        ...kept.map((w) => `- ${w.replace(/\s+/g, " ")}`),
      ].join("\n");
}
