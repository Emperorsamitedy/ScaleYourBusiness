// Removing a standing rule in the chat — TASKS-LEX LX-O5 (the owner,
// 2026-11-29, lifting conversation-channel §5's "never removed in chat").
//
// Pure: which ONE of the owner's rules a message means. The rules are the
// lines of goals.owner_boundaries. A message names a rule by its words
// ("remove the discount rule"); the line sharing the most of them wins. A
// tie, or no line sharing any word, is a question back, never a guess. The
// removal itself supersedes the fact (rule 3), so the old rules stay in its
// history and every future proposal is held against what remains.

const NOISE = new Set([
  "remove",
  "drop",
  "delete",
  "lift",
  "scrap",
  "cancel",
  "undo",
  "forget",
  "the",
  "a",
  "an",
  "my",
  "our",
  "that",
  "this",
  "rule",
  "rules",
  "limit",
  "limits",
  "boundary",
  "boundaries",
  "about",
  "on",
  "of",
  "please",
  "can",
  "you",
  "standing",
  "hard",
  "one",
  "we",
  "i",
  "it",
  "to",
  "and",
  "no",
  "longer",
  "any",
  "more",
  "now",
  "is",
  "for",
]);

function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((w) => !NOISE.has(w))
    .map((w) => w.replace(/(ing|ed|s)$/u, ""))
    .filter((w) => w.length > 1);
}

export type RuleRemoval =
  | { kind: "none" }
  | { kind: "which"; rules: string[] }
  | { kind: "remove"; rule: string; remaining: string };

export function ruleToRemove(existing: string, ask: string): RuleRemoval {
  const rules = existing
    .split("\n")
    .map((r) => r.trim())
    .filter((r) => r !== "");
  if (rules.length === 0) return { kind: "none" };
  const asked = new Set(words(ask));
  const scored = rules.map((rule) => ({
    rule,
    score: words(rule).filter((w) => asked.has(w)).length,
  }));
  const best = Math.max(...scored.map((s) => s.score));
  const top = scored.filter((s) => s.score === best);
  // One rule and a message naming none of its words: still that rule only
  // when the owner said "the rule" of a business with just one.
  if (best === 0) {
    return rules.length === 1 && asked.size === 0
      ? { kind: "remove", rule: rules[0]!, remaining: "" }
      : { kind: "which", rules };
  }
  if (top.length > 1) return { kind: "which", rules: top.map((t) => t.rule) };
  const rule = top[0]!.rule;
  return { kind: "remove", rule, remaining: rules.filter((r) => r !== rule).join("\n") };
}
