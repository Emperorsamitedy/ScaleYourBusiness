// TASKS-TEDI 36-38: a question an earlier answer already settles is not
// asked, and one it only makes likely becomes a confirmation. All of it is
// condition data in the bank (rule 4), so this reads the real bank: no
// database, no code that knows a question. For each question: a business it
// applies to is asked, one it cannot apply to is not, and with the earlier
// answer missing or skipped it is still asked.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ConditionExpr, FieldView } from "../conditions/evaluate";
import { evaluate } from "../conditions/evaluate";
import { naturalIdCompare } from "../intake/areas";
import { selectCandidates } from "../interviewer/select";
import type { ApplicableQuestion } from "./applicability";

interface BankQuestion {
  id: string;
  writes_to: string;
  priority: ApplicableQuestion["priority"];
  input: { type: string; vocabulary_id?: string };
  condition: ConditionExpr | null;
}
const bank = JSON.parse(readFileSync("specs/question-bank-v1.json", "utf8")) as {
  vocabularies: Record<string, string[]>;
  questions: BankQuestion[];
};

type Facts = Record<string, unknown>;
const SKIPPED = Symbol("skipped");
const UNKNOWN = Symbol("unknown");

/** Which questions apply to a business with these answers. */
function asked(facts: Facts): Set<string> {
  return new Set(applicable(facts).map((q) => q.id));
}

function applicable(facts: Facts): BankQuestion[] {
  const view = (key: string): FieldView | undefined => {
    if (!(key in facts)) return undefined;
    const v = facts[key];
    if (v === SKIPPED) return { status: "skipped", value: null };
    if (v === UNKNOWN) return { status: "unknown", value: null };
    return { status: "answered", value: v };
  };
  return bank.questions.filter((q) => q.condition === null || evaluate(q.condition, { get: view }));
}

/**
 * The interview itself: core before important before deep, and in each the
 * lowest question number first (getIntakeState). An answer `facts` doesn't
 * have is skipped. Returns the ids in the order they were put to the owner.
 */
function interview(facts: Facts): string[] {
  const known: Facts = {};
  const order: string[] = [];
  for (;;) {
    const open = applicable(known) as unknown as ApplicableQuestion[];
    const skipped = open.filter((q) => known[q.writes_to] === SKIPPED).map((q) => q.id);
    const responded = new Set(Object.keys(known).filter((k) => known[k] !== SKIPPED));
    const [next] = [...selectCandidates(open, responded, new Set(skipped)).candidates].sort(
      (a, b) => naturalIdCompare(a.id, b.id),
    );
    if (!next) return order;
    order.push(next.id);
    known[next.writes_to] = next.writes_to in facts ? facts[next.writes_to] : SKIPPED;
  }
}

const STAGE = "identity.stage";
const REVENUE = "revenue.generates_revenue";
const SELLS = "identity.sells";
const STATUS = "operations.status";
const HOLDS = "offers.physical.holds_inventory";

/** A running shop: every branch the questions below sit in is open. */
const SHOP: Facts = {
  [STAGE]: { code: "operating" },
  [REVENUE]: { code: "yes" },
  [SELLS]: [{ code: "physical_products" }, { code: "services" }, { code: "software" }],
  "identity.team_size": 4,
  "presence.type": { code: "both" },
  "presence.customers_visit": true,
  "presence.website_url": "shop.example",
  "presence.market_scope": { code: "international" },
  offers: [{}, {}],
  channels: [{}, {}],
  "offers.physical.holds_inventory": { code: "yes" },
  "offers.physical.manufactures_in_house": true,
  "fulfilment.ships_products": true,
  "fulfilment.local_delivery": true,
  "service.uses_booking": true,
  "digital.product_type": { code: "saas" },
  "digital.stage": { code: "launched" },
  "digital.paying_users": 10,
  "marketing.advertising_status": { code: "yes" },
  "marketing.creates_content": true,
  "customers.type": { code: "both" },
  "legal.entity_type": { code: "llc_ltd" },
};
const without = (facts: Facts, ...keys: string[]): Facts =>
  Object.fromEntries(Object.entries(facts).filter(([k]) => !keys.includes(k)));

/** The same shop before it opens. */
const BEFORE_LAUNCH: Facts = {
  ...SHOP,
  [STAGE]: { code: "preparing_to_launch" },
  [REVENUE]: { code: "not_launched" },
};

describe("36 — a business that sells nothing yet is not asked about its sales", () => {
  // Every question about sales, customers served or past trading.
  const ABOUT_SALES = [
    "1.4.4",
    "2.1.1.7a",
    "3.2",
    "1.4.1.2.1b",
    "1.4.1.2.1c",
    "1.4.1.2.1d",
    "1.4.1.2.1f",
    "1.4.1.4b",
    "1.4.1.5c",
    "1.4.1.6a",
    "1.4.2.3c",
    "1.4.2.5",
    "1.4.3.4b",
    "4.2a",
    "6.1f",
    "6.3a",
    "7.1",
    "7.4",
    "8.1c",
    "8.3b",
    "9.1c",
    "9.3a",
    "9.3b",
    "9.3c",
    "13.3a",
    "13.3c",
  ];

  it.each(ABOUT_SALES)("%s", (id) => {
    expect(asked(SHOP).has(id)).toBe(true);
    expect(asked(BEFORE_LAUNCH).has(id)).toBe(false);
    // The stage alone settles it, before anyone asks about money.
    expect(asked(without(BEFORE_LAUNCH, REVENUE)).has(id)).toBe(false);
    // Money that does come in, or did, outweighs the stage.
    expect(asked({ ...BEFORE_LAUNCH, [REVENUE]: { code: "yes" } }).has(id)).toBe(true);
    expect(asked({ ...BEFORE_LAUNCH, [REVENUE]: { code: "previously" } }).has(id)).toBe(true);
    // Nothing earlier to go by, or both skipped: it is asked.
    expect(asked(without(SHOP, STAGE, REVENUE)).has(id)).toBe(true);
    expect(asked({ ...SHOP, [STAGE]: SKIPPED, [REVENUE]: SKIPPED }).has(id)).toBe(true);
  });

  // The questions about being open, not about sales as such.
  const ABOUT_BEING_OPEN = [
    "1.5b",
    "2.1.1.7a",
    "1.4.1.2.1b",
    "1.4.1.2.1f",
    "1.4.1.4b",
    "1.4.2.5",
    "4.2a",
    "6.3a",
    "7.1",
    "7.4",
    "8.3b",
    "9.1c",
    "9.3a",
    "9.3b",
    "9.3c",
    "13.3a",
    "13.3c",
  ];

  it.each(ABOUT_BEING_OPEN)("%s comes back once the business has launched", (id) => {
    // 4.1y was answered "No sales yet" before the launch, and that answer stands.
    const launched = { ...BEFORE_LAUNCH, [STAGE]: { code: "recently_launched" } };
    expect(asked(launched).has(id)).toBe(true);
    // Open already, by the owner's own word, though the stage still says preparing.
    expect(asked({ ...BEFORE_LAUNCH, [STATUS]: { code: "operating" } }).has(id)).toBe(true);
    expect(asked({ ...BEFORE_LAUNCH, [STATUS]: { code: "being_set_up" } }).has(id)).toBe(false);
    // With no stage to go by, "not launched yet" still settles it.
    expect(asked(without(BEFORE_LAUNCH, STAGE)).has(id)).toBe(false);
  });

  it("asks when it started only once it has", () => {
    expect(asked(SHOP).has("1.5b")).toBe(true);
    expect(asked(BEFORE_LAUNCH).has("1.5b")).toBe(false);
    expect(asked(without(SHOP, STAGE)).has("1.5b")).toBe(true);
    expect(asked({ ...BEFORE_LAUNCH, [REVENUE]: { code: "yes" } }).has("1.5b")).toBe(true);
  });

  it.each(["4.3b", "5.3d", "9.1b", "9.4a", "9.4b", "10.2", "10.3", "10.4a"])(
    "%s — nothing runs yet while it is only an idea",
    (id) => {
      expect(asked(SHOP).has(id)).toBe(true);
      expect(asked(BEFORE_LAUNCH).has(id)).toBe(true);
      const idea = { ...BEFORE_LAUNCH, [STAGE]: { code: "idea" } };
      expect(asked(idea).has(id)).toBe(false);
      expect(asked({ ...SHOP, [STAGE]: SKIPPED }).has(id)).toBe(true);
      // Money that comes in, or did, and being open outweigh the word "idea".
      expect(asked({ ...idea, [REVENUE]: { code: "yes" } }).has(id)).toBe(true);
      expect(asked({ ...idea, [REVENUE]: { code: "previously" } }).has(id)).toBe(true);
      expect(asked({ ...idea, [STATUS]: { code: "operating" } }).has(id)).toBe(true);
    },
  );

  // A condition can only read what has been said by then, so the order counts:
  // nothing is asked that the stage or the money question settles later on.
  it.each(["idea", "preparing_to_launch"])("asks nothing it settles later, at %s", (stage) => {
    const facts = {
      ...BEFORE_LAUNCH,
      [STAGE]: { code: stage },
      [STATUS]: { code: "being_set_up" },
    };
    const order = interview(facts);
    expect(order.length).toBeGreaterThan(50);
    const settled = asked(facts);
    expect(order.filter((id) => !settled.has(id))).toEqual([]);
    expect(order).not.toContain("1.4.4");
  });

  it("still asks a running business what brings in the most money, once", () => {
    const order = interview(SHOP);
    expect(order.filter((id) => id === "1.4.4")).toHaveLength(1);
    expect(order.indexOf("1.4.4")).toBeGreaterThan(order.indexOf("4.1"));
  });
});

describe("36 — other answers that settle a later question", () => {
  /** id, the earlier field, a value that settles it, one that doesn't. */
  const SETTLED: [string, string, unknown, unknown][] = [
    ["1.6a", "identity.team_size", 1, 4],
    ["9.2b", "identity.team_size", 1, 4],
    ["1.1c", "presence.market_scope", { code: "local" }, { code: "international" }],
    ["1.1c", "presence.market_scope", { code: "national" }, { code: "mixed" }],
    ["2.1.1.2", "presence.location_count", 0, 1],
    ["11.1d", "presence.website_url", "none", "shop.example"],
    ["11.1d", "presence.website_url", "Nincs. Csak Facebook oldalunk van.", "kávézó.hu"],
    ["11.1b", "legal.entity_type", { code: "not_registered" }, { code: "sole_trader" }],
    ["12.2b", "positioning.differentiator", UNKNOWN, "We answer within the hour"],
    ["12.2c", "competitors", UNKNOWN, [{}]],
    ["12.2c", "competitors", [], [{}]],
    ["13.3c", "goals.previous_attempts", UNKNOWN, "Flyers"],
    ["1.4.3.4a", "digital.stage", { code: "prototype" }, { code: "beta" }],
    ["1.4.3.5a", "digital.stage", { code: "idea" }, { code: "prototype" }],
    ["1.4.3.4c", "digital.product_type", { code: "template" }, { code: "saas" }],
    ["8.1g", "marketing.content_frequency", { code: "never" }, { code: "weekly" }],
  ];

  it.each(SETTLED)("%s after %s", (id, field, settles, open) => {
    expect(asked({ ...SHOP, [field]: settles }).has(id)).toBe(false);
    expect(asked({ ...SHOP, [field]: open }).has(id)).toBe(true);
  });

  it.each(SETTLED.filter(([, field]) => !field.startsWith("digital.product")))(
    "%s is still asked while %s is missing or skipped",
    (id, field) => {
      expect(asked(without(SHOP, field)).has(id)).toBe(true);
      expect(asked({ ...SHOP, [field]: SKIPPED }).has(id)).toBe(true);
    },
  );

  it("asks about the website only when there is one", () => {
    for (const id of ["2.1.2.2", "2.2.3"]) {
      expect(asked(SHOP).has(id)).toBe(true);
      for (const none of ["none", "None.", "nincs.", "Nincs. Csak Facebook oldalunk van."]) {
        expect(asked({ ...SHOP, "presence.website_url": none }).has(id)).toBe(false);
      }
    }
  });

  it.each(["1.4.1.4", "1.4.1.6"])("%s only while the supplier sends the products", (id) => {
    const model = "offers.physical.no_inventory_model";
    for (const code of ["dropshipping", "supplier_shipped"]) {
      expect(asked({ ...SHOP, [HOLDS]: { code: "no" }, [model]: { code } }).has(id)).toBe(false);
      // Stock of their own since: the old answer about the supplier no longer counts.
      expect(asked({ ...SHOP, [HOLDS]: { code: "yes" }, [model]: { code } }).has(id)).toBe(true);
      expect(asked({ ...SHOP, [HOLDS]: SKIPPED, [model]: { code } }).has(id)).toBe(true);
    }
    const noStock = { ...SHOP, [HOLDS]: { code: "no" } };
    expect(asked({ ...noStock, [model]: { code: "preorder" } }).has(id)).toBe(true);
    expect(asked(noStock).has(id)).toBe(true);
    expect(asked({ ...noStock, [model]: SKIPPED }).has(id)).toBe(true);
  });

  it("stops at a subscription that isn't to anything digital", () => {
    const beans = (type: string) => ({
      ...SHOP,
      [SELLS]: [{ code: "subscriptions" }],
      "digital.product_type": { code: type },
    });
    for (const id of ["1.4.3.2", "1.4.3.4a", "1.4.3.4b", "1.4.3.5a", "1.4.3.5b"]) {
      expect(asked(beans("not_digital")).has(id)).toBe(false);
      expect(asked(beans("community")).has(id)).toBe(true);
    }
    // What kind it is can't be told from "subscriptions" alone, so that is asked.
    expect(asked(without(beans("other"), "digital.product_type")).has("1.4.3.1")).toBe(true);
  });
});

describe("37 — an implied answer is confirmed, not asked", () => {
  it.each([
    ["4.1", "4.1y", { [STAGE]: { code: "preparing_to_launch" } }],
    ["4.1", "4.1y", { [STAGE]: { code: "idea" } }],
    ["9.1", "9.1y", { [STAGE]: { code: "preparing_to_launch" } }],
    ["9.1", "9.1z", { [STAGE]: { code: "paused" } }],
    [
      "1.4.1.5",
      "1.4.1.5y",
      { "offers.physical.no_inventory_model": { code: "dropshipping" }, [HOLDS]: { code: "no" } },
    ],
  ])("%s becomes %s", (question, confirmation, implied) => {
    const open = asked({ ...SHOP, ...implied });
    expect([open.has(question), open.has(confirmation)]).toEqual([false, true]);
    const plain = asked(SHOP);
    expect([plain.has(question), plain.has(confirmation)]).toEqual([true, false]);
    const skipped = asked({ ...SHOP, [Object.keys(implied)[0] as string]: SKIPPED });
    expect([skipped.has(question), skipped.has(confirmation)]).toEqual([true, false]);
  });

  it("stops confirming the supplier's delivery once the business keeps its own stock", () => {
    const stocked = asked({
      ...SHOP,
      "offers.physical.no_inventory_model": { code: "dropshipping" },
    });
    expect([stocked.has("1.4.1.5"), stocked.has("1.4.1.5y")]).toEqual([true, false]);
  });

  it("a confirmation stores the question's own codes, the likely one first", () => {
    const codes = (id: string) => {
      const q = bank.questions.find((x) => x.id === id);
      return bank.vocabularies[q?.input.vocabulary_id ?? ""] ?? [];
    };
    for (const [id, confirmation, first] of [
      ["4.1", "4.1y", "not_launched"],
      ["9.1", "9.1y", "being_set_up"],
      ["9.1", "9.1z", "paused"],
    ] as const) {
      expect(codes(confirmation)[0]).toBe(first);
      expect(codes(id)).toEqual(expect.arrayContaining(codes(confirmation)));
    }
  });
});

// TASKS-TEDI 139: one question to the owner, in the words that fit the business.
describe("139 — where the business markets", () => {
  const WANT = "8.1e1";
  const POST = "8.1e2";
  const ADS = "marketing.advertising_status";
  const POSTS = "marketing.creates_content";
  const which = (facts: Facts) => [WANT, POST].filter((id) => asked(facts).has(id));

  it("asks where they want to before the opening, and where they post after it", () => {
    for (const stage of ["idea", "preparing_to_launch"]) {
      expect(which({ ...BEFORE_LAUNCH, [STAGE]: { code: stage } })).toEqual([WANT]);
      expect(which({ ...BEFORE_LAUNCH, [STAGE]: { code: stage }, [POSTS]: false })).toEqual([WANT]);
    }
    expect(which(SHOP)).toEqual([POST]);
    expect(which({ ...SHOP, [ADS]: { code: "no" } })).toEqual([POST]);
  });

  it("asks an open business with no posts and no ads where it wants to", () => {
    for (const code of ["no", "previously"]) {
      expect(which({ ...SHOP, [POSTS]: false, [ADS]: { code } })).toEqual([WANT]);
    }
    expect(which({ ...SHOP, [POSTS]: false, [ADS]: SKIPPED })).toEqual([WANT]);
  });

  it("asks neither when paid ads are all there is: 8.1b has just asked where", () => {
    const facts = { ...SHOP, [POSTS]: false };
    expect(which(facts)).toEqual([]);
    expect(asked(facts).has("8.1b")).toBe(true);
  });

  it("is still asked with the earlier answers missing or skipped", () => {
    expect(which(without(SHOP, STAGE, POSTS))).toEqual([POST]);
    expect(which({ ...SHOP, [STAGE]: SKIPPED, [POSTS]: SKIPPED })).toEqual([POST]);
  });

  it("comes once, after what it depends on and before the accounts' names", () => {
    for (const [facts, id] of [
      [SHOP, POST],
      [BEFORE_LAUNCH, WANT],
    ] as const) {
      const order = interview({ ...facts, "marketing.platforms": [{ code: "instagram" }] });
      expect(order.filter((x) => x === WANT || x === POST)).toEqual([id]);
      expect(order.indexOf(id)).toBeGreaterThan(order.indexOf("8.1e"));
      expect(order.indexOf(id)).toBeLessThan(order.indexOf("8.1h"));
    }
  });
});

describe("38 — VAT", () => {
  it("offers Not registered, beside the codes already stored", () => {
    expect(bank.vocabularies.vat_status).toEqual([
      "registered",
      "not_registered",
      "exempt",
      "below_threshold",
      "not_applicable",
      "unsure",
    ]);
  });
});
