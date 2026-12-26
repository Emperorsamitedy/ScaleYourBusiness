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

interface BankQuestion {
  id: string;
  writes_to: string;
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
  const view = (key: string): FieldView | undefined => {
    if (!(key in facts)) return undefined;
    const v = facts[key];
    if (v === SKIPPED) return { status: "skipped", value: null };
    if (v === UNKNOWN) return { status: "unknown", value: null };
    return { status: "answered", value: v };
  };
  return new Set(
    bank.questions
      .filter((q) => q.condition === null || evaluate(q.condition, { get: view }))
      .map((q) => q.id),
  );
}

const STAGE = "identity.stage";
const REVENUE = "revenue.generates_revenue";
const SELLS = "identity.sells";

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

  it("asks when it started only once it has", () => {
    expect(asked(SHOP).has("1.5b")).toBe(true);
    expect(asked(BEFORE_LAUNCH).has("1.5b")).toBe(false);
    expect(asked(without(SHOP, STAGE)).has("1.5b")).toBe(true);
  });

  it.each(["4.3b", "5.3d", "9.1b", "9.4a", "9.4b", "10.2", "10.3", "10.4a"])(
    "%s — nothing runs yet while it is only an idea",
    (id) => {
      expect(asked(SHOP).has(id)).toBe(true);
      expect(asked(BEFORE_LAUNCH).has(id)).toBe(true);
      expect(asked({ ...BEFORE_LAUNCH, [STAGE]: { code: "idea" } }).has(id)).toBe(false);
      expect(asked({ ...SHOP, [STAGE]: SKIPPED }).has(id)).toBe(true);
    },
  );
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
    ["11.1b", "legal.entity_type", { code: "not_registered" }, { code: "sole_trader" }],
    ["12.2b", "positioning.differentiator", UNKNOWN, "We answer within the hour"],
    ["12.2c", "competitors", UNKNOWN, [{}]],
    ["13.3c", "goals.previous_attempts", UNKNOWN, "Flyers"],
    [
      "1.4.1.4",
      "offers.physical.no_inventory_model",
      { code: "dropshipping" },
      { code: "preorder" },
    ],
    [
      "1.4.1.6",
      "offers.physical.no_inventory_model",
      { code: "supplier_shipped" },
      { code: "hybrid" },
    ],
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
      expect(asked({ ...SHOP, "presence.website_url": "none" }).has(id)).toBe(false);
    }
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
    ["1.4.1.5", "1.4.1.5y", { "offers.physical.no_inventory_model": { code: "dropshipping" } }],
  ])("%s becomes %s", (question, confirmation, implied) => {
    const open = asked({ ...SHOP, ...implied });
    expect([open.has(question), open.has(confirmation)]).toEqual([false, true]);
    const plain = asked(SHOP);
    expect([plain.has(question), plain.has(confirmation)]).toEqual([true, false]);
    const skipped = asked({ ...SHOP, [Object.keys(implied)[0] as string]: SKIPPED });
    expect([skipped.has(question), skipped.has(confirmation)]).toEqual([true, false]);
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
