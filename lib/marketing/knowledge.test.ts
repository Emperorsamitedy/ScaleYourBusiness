// TASKS-TEDI 160: the marketing rules file is sound, and the few rules a
// business gets are the right ones, in the same order every time. Pure.

import { describe, expect, it } from "vitest";
import bank from "../../specs/question-bank-v1.json";
import { PIECE_JOBS } from "../content/jobs";
import {
  MARKETING_RULES,
  type MarketingFacts,
  type MarketingRule,
  RULE_CAPS,
  RULE_USES,
  pickRules,
  ruleFits,
  ruleLine,
  rulesBlock,
} from "./knowledge";
import { lintRules } from "./knowledge-lint";

const words = (name: string): string[] =>
  (bank.vocabularies as unknown as Record<string, (string | { code: string })[]>)[name]!.map((v) =>
    typeof v === "string" ? v : v.code,
  );
const known = {
  platforms: words("channel_platform"),
  goals: [...PIECE_JOBS],
  trades: words("business_type"),
  stage: words("business_stage"),
  sells: words("sells_type"),
};
const byId = (id: string) => MARKETING_RULES.find((r) => r.id === id)!;
const rule = (over: Partial<MarketingRule>): MarketingRule => ({
  id: "a-rule",
  topic: "idea",
  rule: "Name the exact thing.",
  use_for: ["idea"],
  when: {},
  strength: "practice",
  source: { name: "A study", url: "https://example.org/study", date: "2026", dated: "published" },
  ...over,
});

describe("the rules file", () => {
  it("has a hundred or more, every one of them sound", () => {
    expect(MARKETING_RULES.length).toBeGreaterThanOrEqual(100);
    expect(lintRules(MARKETING_RULES, known)).toEqual([]);
    for (const use of RULE_USES)
      expect(MARKETING_RULES.some((r) => r.use_for.includes(use))).toBe(true);
  });

  it("finds each thing a rule can get wrong", () => {
    const faults = (over: Partial<MarketingRule>) => lintRules([rule(over)], known).join("\n");
    expect(faults({})).toBe("");
    expect(lintRules([rule({}), rule({ rule: "Another." })], known)).toEqual([
      "a-rule: the id is used twice",
    ]);
    expect(faults({ when: { trades: ["gymm"] } })).toMatch(/unknown trades "gymm"/);
    expect(faults({ when: { platforms: [] } })).toMatch(/is empty/);
    expect(faults({ when: { trades: ["cafe", "cafe"] } })).toMatch(/says one twice/);
    expect(faults({ use_for: ["poster" as never] })).toMatch(/unknown use/);
    expect(faults({ source: { ...rule({}).source, url: "" } })).toMatch(/no source address/);
    expect(faults({ source: { ...rule({}).source, date: "last year" } })).toMatch(/source date/);
    expect(faults({ rule: `${"word ".repeat(30)}end.` })).toMatch(/30 words/);
    // A number the source doesn't give, and one it does.
    expect(faults({ rule: "Post 9 times a week." })).toMatch(/"9" is not in/);
    expect(faults({ rule: "Post five times.", figures: "5 posts" })).toMatch(/"five" is not in/);
    expect(faults({ rule: "Post 9 times a week.", figures: "9 posts a week" })).toBe("");
    // Pressure and begging: never advised, but a rule may forbid them.
    expect(faults({ rule: "Add a countdown to every offer." })).toMatch(/aren't real/);
    expect(faults({ rule: "Ask people to tag a friend." })).toMatch(/aren't real/);
    expect(faults({ rule: "Never use a countdown that isn't true." })).toBe("");
  });
});

describe("which rules fit", () => {
  it("matches the business's facts, and nothing it doesn't know", () => {
    const tiktokAd = byId("hook-tiktok-offer-first");
    expect(ruleFits(tiktokAd, { platforms: ["instagram", "tiktok_ads"] })).toBe(true);
    expect(ruleFits(tiktokAd, { platforms: ["instagram"] })).toBe(false);
    expect(ruleFits(tiktokAd, {})).toBe(false);
  });

  it("keeps a rule from the trades it is wrong for, and waits when the trade isn't known", () => {
    const drawback = byId("proof-small-drawback");
    const sells = ["physical_products"];
    expect(ruleFits(drawback, { sells, trades: ["ecommerce_store"] })).toBe(true);
    expect(ruleFits(drawback, { sells, trades: ["clinic_health"] })).toBe(false);
    expect(ruleFits(drawback, { sells })).toBe(false);
  });

  it("takes the best founded first, and one of each topic before a second", () => {
    const rules = [
      rule({ id: "one", rule: "One." }),
      rule({ id: "two", rule: "Two.", strength: "measured" }),
      rule({ id: "three", rule: "Three.", strength: "measured" }),
      rule({ id: "four", rule: "Four.", topic: "sound" }),
      rule({ id: "five", rule: "Five.", strength: "measured", when: { trades: ["cafe"] } }),
    ];
    const ids = (facts: MarketingFacts) =>
      pickRules({ uses: ["idea"], facts, rules }).map((r) => r.id);
    expect(ids({})).toEqual(["two", "four", "three", "one"]);
    // The one about their own trade says more than one for anybody.
    expect(ids({ trades: ["cafe"] })).toEqual(["five", "four", "two", "three", "one"]);
    expect(pickRules({ uses: ["email"], facts: {}, rules })).toEqual([]);
    expect(pickRules({ uses: ["idea"], facts: {}, rules, topics: ["sound"] })).toHaveLength(1);
  });

  it("stays under the cap for every use, whatever is known, and never changes its mind", () => {
    const everything: MarketingFacts = known;
    for (const facts of [{}, everything, { trades: ["gym_fitness"], sells: ["services"] }])
      for (const use of RULE_USES)
        for (const withSource of [false, true]) {
          const picked = pickRules({ uses: [use], facts, withSource });
          expect(picked.length).toBeLessThanOrEqual(RULE_CAPS.rules);
          const text = picked.map((r) => ruleLine(r, withSource)).join("\n");
          expect(text.length / 3.5).toBeLessThanOrEqual(RULE_CAPS.tokens + RULE_CAPS.rules);
          expect(pickRules({ uses: [use], facts, withSource })).toEqual(picked);
        }
    const many = Array.from({ length: 40 }, (_, i) =>
      rule({ id: `r-${i}`, topic: `t${i}`, rule: "word ".repeat(28).trim() + "." }),
    );
    const capped = pickRules({ uses: ["idea"], facts: {}, rules: many });
    expect(capped.length).toBeGreaterThan(5);
    expect(capped.length).toBeLessThanOrEqual(RULE_CAPS.rules);
  });

  it("gives two different trades different rules", () => {
    const ids = (facts: MarketingFacts) =>
      pickRules({ uses: ["plan"], facts, topics: ["repeat", "return"] }).map((r) => r.id);
    const gym = ids({ trades: ["gym_fitness"], sells: ["services", "subscriptions"] });
    const shop = ids({ trades: ["ecommerce_store"], sells: ["physical_products"] });
    expect(gym).toContain("repeat-remind-bookings");
    expect(shop).not.toContain("repeat-remind-bookings");
    expect(shop).toContain("email-basket-wait-a-day");
    expect(gym).not.toContain("email-basket-wait-a-day");
  });
});

describe("how a rule is written into a prompt", () => {
  it("says where it doesn't hold, and names its source only when asked", () => {
    const r = byId("offer-thirty-day-price");
    expect(ruleLine(r)).toMatch(/^- Work out any price cut .* Not for: a plain price/);
    expect(ruleLine(r)).not.toContain("Court");
    expect(ruleLine(r, true)).toMatch(/\[EU Court of Justice, C-330\/23, 2024\]$/);
  });

  it("is nothing at all when no rule fits", () => {
    expect(rulesBlock([])).toBeNull();
    expect(rulesBlock([byId("offer-thirty-day-price")])).toMatch(/never a source/);
  });
});
