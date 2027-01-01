// TASKS-TEDI 160: what is known to work in marketing, as short rules
// (specs/marketing-knowledge-v1.json), and the few that fit one business now.
//
// A rule guides what ScaleX writes and advises. It is never a source for a
// claim or a figure about the business.
//
// Which rules fit is data against the business's own facts (rule 4): each rule
// names the platforms, trades, stages and goals it is for. A fact that isn't
// known fits no rule that asks for it (rule 5). Pure.

import file from "../../specs/marketing-knowledge-v1.json";

export const RULE_USES = [
  "idea",
  "hook",
  "script",
  "caption",
  "ad",
  "email",
  "plan",
  "offer",
  "page",
] as const;
export type RuleUse = (typeof RULE_USES)[number];

/** Best first: a study counted it; the platform's own page or the law; a survey or expert advice. */
export const RULE_STRENGTHS = ["measured", "platform", "practice"] as const;
export type RuleStrength = (typeof RULE_STRENGTHS)[number];

/** What a rule can ask about the business. Each is a list: any one of them is enough. */
export const RULE_FACTS = ["platforms", "goals", "trades", "stage", "sells"] as const;
export type RuleFact = (typeof RULE_FACTS)[number];
export type RuleConditions = Partial<Record<RuleFact, string[]>>;

export interface MarketingRule {
  id: string;
  /** What it is about: a pick takes one of each before a second of any. */
  topic: string;
  rule: string;
  use_for: RuleUse[];
  when: RuleConditions;
  /** Businesses it is never for. */
  never_for?: RuleConditions;
  /** Where it doesn't hold, in words: read by the model with the rule. */
  not_when?: string;
  strength: RuleStrength;
  /** What the source says about any number in the rule. */
  figures?: string;
  source: { name: string; url: string; date: string; dated: "published" | "read" };
}

export const MARKETING_RULES: readonly MarketingRule[] = file.rules as MarketingRule[];

/** What is known about the business; a missing or empty list is "not known". */
export type MarketingFacts = Partial<Record<RuleFact, readonly string[]>> & {
  /**
   * What the owner's own words are nearest to, while they haven't said so
   * themselves; an empty list when nothing is near. It can bring a rule in, and
   * clears none: words that aren't on the list may be just who it is not for.
   */
  near?: Partial<Record<RuleFact, readonly string[]>>;
};

/** A hard cap per use, however many fit: the prompts these go into are paid by the word. */
export const RULE_CAPS = { rules: 14, tokens: 700 } as const;

/** Pure: does this rule hold for this business? */
export function ruleFits(rule: MarketingRule, facts: MarketingFacts): boolean {
  const known = (f: RuleFact) => facts[f] ?? [];
  const near = (f: RuleFact) => facts.near?.[f] ?? [];
  const asked = RULE_FACTS.every(
    (f) =>
      rule.when[f] === undefined ||
      rule.when[f].some((v) => known(f).includes(v) || near(f).includes(v)),
  );
  // Not known is not cleared: a rule that is wrong for some trades waits for the trade.
  const cleared = RULE_FACTS.every((f) => {
    const never = rule.never_for?.[f];
    return (
      never === undefined ||
      (known(f).length > 0 &&
        facts.near?.[f] === undefined &&
        !never.some((v) => known(f).includes(v)))
    );
  });
  return asked && cleared;
}

/** Pure: the rule as a model reads it; with its source where the answer names one. */
export function ruleLine(rule: MarketingRule, withSource = false): string {
  const not = rule.not_when ? ` Not for: ${rule.not_when}.` : "";
  const from = withSource ? ` [${rule.source.name}, ${rule.source.date.slice(0, 4)}]` : "";
  return `- ${rule.rule}${not}${from}`;
}

/** Pure: a high guess at what a line costs, so the cap holds. */
const tokensOf = (line: string) => Math.ceil(line.length / 3.5);

export interface RuleAsk {
  uses: readonly RuleUse[];
  facts: MarketingFacts;
  /** Only these topics; every topic when left out. */
  topics?: readonly string[];
  max?: number;
  withSource?: boolean;
  /** The list to pick from; the spec's when left out. */
  rules?: readonly MarketingRule[];
}

/**
 * Pure: the few rules that fit, always the same ones for the same facts. The
 * best-founded first, then the one that says more about this business, then the
 * one written for fewer uses, then the file's own order; one of each topic before a second of any.
 */
export function pickRules(ask: RuleAsk): MarketingRule[] {
  const ranked = (ask.rules ?? MARKETING_RULES)
    .map((rule, at) => ({ rule, at, asks: Object.keys(rule.when).length }))
    .filter(
      ({ rule }) =>
        rule.use_for.some((u) => ask.uses.includes(u)) &&
        (ask.topics === undefined || ask.topics.includes(rule.topic)) &&
        ruleFits(rule, ask.facts),
    )
    .sort(
      (a, b) =>
        RULE_STRENGTHS.indexOf(a.rule.strength) - RULE_STRENGTHS.indexOf(b.rule.strength) ||
        b.asks - a.asks ||
        a.rule.use_for.length - b.rule.use_for.length ||
        a.at - b.at,
    );
  const seen = new Map<string, number>();
  const rounds = ranked
    .map(({ rule }, place) => {
      const round = seen.get(rule.topic) ?? 0;
      seen.set(rule.topic, round + 1);
      return { rule, place, round };
    })
    .sort((a, b) => a.round - b.round || a.place - b.place);

  const max = Math.min(ask.max ?? RULE_CAPS.rules, RULE_CAPS.rules);
  const picked: MarketingRule[] = [];
  let tokens = 0;
  for (const { rule } of rounds) {
    if (picked.length >= max) break;
    const cost = tokensOf(ruleLine(rule, ask.withSource));
    if (tokens + cost > RULE_CAPS.tokens) continue;
    tokens += cost;
    picked.push(rule);
  }
  return picked;
}

/** Said over every list of rules a writing model gets. */
export const RULES_HEADING =
  "WHAT IS KNOWN TO WORK (use the ones that fit; they guide your choices and are never a source: cite none, take no claim or figure from them, and every rule and boundary you were given wins over them):";

/** Pure: the block a writing prompt gets; nothing when no rule fits. */
export function rulesBlock(rules: readonly MarketingRule[]): string | null {
  return rules.length === 0 ? null : [RULES_HEADING, ...rules.map((r) => ruleLine(r))].join("\n");
}
