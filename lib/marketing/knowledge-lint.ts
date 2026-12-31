// TASKS-TEDI 160: what a marketing rule must be before it may guide anything.
// Used by knowledge.test.ts, on the real file and on ones made to fail. Pure.

import {
  type MarketingRule,
  RULE_FACTS,
  RULE_STRENGTHS,
  RULE_USES,
  type RuleFact,
} from "./knowledge";

/** Never advised: invented pressure, invented or bought reviews, begging for reactions. */
const NEVER_ADVISED =
  /\b(countdown|hurry|last chance|only \d+ left|almost sold out|scarcity|urgency|fake|buy (reviews|followers|likes)|tag a friend|like (this|and share)|share (this|to win)|comment (yes|a word|below)|follow (us|for more)|beg|prize|in return for a review)\b/i;
/** A rule against one of those may name it. */
const FORBIDS = /^(Never|Don't) /;

const WORDS = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "twice"];
/** Pure: the numbers a sentence gives, digits or words. */
export const numbersIn = (text: string): string[] => [
  ...(text.match(/\d+(?:\.\d+)?%?/g) ?? []),
  ...WORDS.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(text)),
];

/** Pure: everything wrong with these rules, a line each; empty when they may be used. */
export function lintRules(
  rules: readonly MarketingRule[],
  known: Readonly<Record<RuleFact, readonly string[]>>,
): string[] {
  const faults: string[] = [];
  const ids = new Set<string>();
  const said = new Set<string>();
  for (const r of rules) {
    const bad = (why: string) => faults.push(`${r.id}: ${why}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.id)) bad("the id is not words joined by dashes");
    if (ids.has(r.id)) bad("the id is used twice");
    ids.add(r.id);
    if (said.has(r.rule)) bad("the rule is written twice");
    said.add(r.rule);
    if (!r.topic) bad("no topic");
    if (r.rule.split(/\s+/).length >= 30) bad("the rule is 30 words or longer");
    if (!r.rule.endsWith(".")) bad("the rule is not a whole sentence");
    if (r.use_for.length === 0) bad("used for nothing");
    for (const u of r.use_for) if (!RULE_USES.includes(u)) bad(`unknown use "${u}"`);
    if (!RULE_STRENGTHS.includes(r.strength)) bad(`unknown strength "${r.strength}"`);
    for (const part of [r.when, r.never_for ?? {}])
      for (const [fact, values] of Object.entries(part)) {
        if (!(RULE_FACTS as readonly string[]).includes(fact)) bad(`unknown condition "${fact}"`);
        else if (values.length === 0) bad(`"${fact}" is empty`);
        else if (new Set(values).size < values.length) bad(`"${fact}" says one twice`);
        else
          for (const v of values)
            if (!known[fact as RuleFact].includes(v)) bad(`unknown ${fact} "${v}"`);
      }
    if (!r.source.name) bad("no source name");
    if (!/^https:\/\/[^\s]+\.[^\s]+$/.test(r.source.url)) bad("no source address");
    if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(r.source.date)) bad("no source date");
    if (r.source.dated !== "published" && r.source.dated !== "read")
      bad("doesn't say whose date it is");
    for (const n of numbersIn(r.rule))
      if (!numbersIn(r.figures ?? "").includes(n)) bad(`"${n}" is not in what the source says`);
    if (NEVER_ADVISED.test(r.rule) && !FORBIDS.test(r.rule))
      bad("advises pressure, reviews or reactions that aren't real");
  }
  return faults;
}
