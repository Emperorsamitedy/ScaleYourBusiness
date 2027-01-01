// Filling one empty field on a saved row (fact sheet): which fields count
// as missing. Pure, so no database is needed.

import { describe, expect, it } from "vitest";
import {
  FILLABLE_INPUTS,
  fillRowName,
  missingEntityFields,
  namingFirst,
  recordedForFill,
} from "./fill-fields";
import type { InputSpec } from "../interviewer/harness/answers";

const f = (key: string, type: string): { key: string; input: InputSpec } => ({
  key,
  input: { type } as InputSpec,
});

const OFFER = [
  f("name", "text"),
  f("kind", "single_select"),
  f("description", "long_text"),
  f("price", "money"),
  f("lifecycle", "single_select"),
  f("problems", "multi_select"),
];

describe("missingEntityFields", () => {
  it("offers a field the row never recorded", () => {
    const missing = missingEntityFields("offer", OFFER, new Set(["name", "price"]));
    expect(missing.map((m) => m.key)).toEqual(["description", "lifecycle"]);
  });

  it("leaves a recorded field alone, whatever its value (rule 5: unknown is an answer)", () => {
    // The caller passes every key that was answered, "I don't know" included; a skip is not one.
    const missing = missingEntityFields(
      "offer",
      OFFER,
      new Set(["name", "price", "description", "lifecycle"]),
    );
    expect(missing).toEqual([]);
  });

  it("never offers an offer's kind, which lives on its spine row", () => {
    const missing = missingEntityFields("offer", OFFER, new Set());
    expect(missing.map((m) => m.key)).not.toContain("kind");
    // Unless that row was filed without knowing it.
    const open = missingEntityFields("offer", OFFER, new Set(["name"]), false, true);
    expect(open.map((m) => m.key)).toContain("kind");
    // The same key on another schema is an ordinary field.
    expect(missingEntityFields("channel", [f("kind", "single_select")], new Set())).toHaveLength(1);
  });

  it("a cost needs an amount and how often, or a share of each sale, never both", () => {
    const COST = [
      f("category", "single_select"),
      f("amount", "money"),
      f("cadence", "single_select"),
      f("share_of_sale", "number"),
    ];
    const missing = (...held: string[]) =>
      missingEntityFields("cost_item", COST, new Set(["category", ...held])).map((m) => m.key);
    expect(missing()).toEqual(["amount", "cadence", "share_of_sale"]);
    expect(missing("cadence")).toEqual(["amount", "share_of_sale"]); // the Shopify plan row
    expect(missing("amount")).toEqual(["cadence"]);
    expect(missing("share_of_sale")).toEqual([]);
    expect(missing("amount", "share_of_sale")).toEqual(["cadence"]);
    // A share of 0 is no cost: the amount and how often are still wanted.
    const held = new Set(["category", "share_of_sale"]);
    expect(missingEntityFields("cost_item", COST, held, true).map((m) => m.key)).toEqual([
      "amount",
      "cadence",
    ]);
  });

  it("skips input types a single field cannot be filled with", () => {
    expect(FILLABLE_INPUTS.has("multi_select")).toBe(false);
    const missing = missingEntityFields("offer", OFFER, new Set());
    expect(missing.map((m) => m.key)).not.toContain("problems");
  });
});

describe("a row with no name is asked for one first (TASKS-TEDI 127)", () => {
  const CHANNEL = [
    f("revenue_monthly", "money"),
    f("type", "single_select"),
    f("platform", "text"),
  ];

  it("puts the fields that name it ahead of the rest, in the bank's order", () => {
    expect(namingFirst("channels", CHANNEL).map((x) => x.key)).toEqual([
      "type",
      "platform",
      "revenue_monthly",
    ]);
  });
  it("leaves a list with no naming field as it was", () => {
    expect(namingFirst("locations", CHANNEL)).toEqual(CHANNEL);
  });
  it("offers a 'not sure' type again while nothing names the row", () => {
    const recorded = new Set(["type", "revenue_monthly"]);
    expect([...recordedForFill("channels", recorded, null)]).toEqual(["revenue_monthly"]);
  });
  it("never asks again once the row has a name", () => {
    const recorded = new Set(["type", "revenue_monthly"]);
    expect(recordedForFill("channels", recorded, "Etsy")).toBe(recorded);
  });
  it("names a role by its title and a goal by its own words, never by another field", () => {
    const role = [
      { key: "role_title", options: [] },
      { key: "main_tasks", options: [] },
    ];
    expect(fillRowName(role, (k) => (k === "role_title" ? "Barista" : "Coffee"))).toBe("Barista");
    expect(fillRowName(role, (k) => (k === "main_tasks" ? "Coffee" : null))).toBeNull();
    const goal = [{ key: "statement", options: [] }];
    expect(fillRowName(goal, () => "Open a second shop")).toBe("Open a second shop");
  });
});

describe("fillRowName", () => {
  const channel = [
    { key: "type", options: [{ code: "marketplace", label: "Marketplace" }] },
    { key: "platform", options: [{ code: "etsy", label: "Etsy" }] },
  ];
  const from = (values: Record<string, unknown>) => (key: string) => values[key];

  it("uses the row's own name", () => {
    expect(fillRowName([{ key: "name", options: [] }], from({ name: "Ribbon" }))).toBe("Ribbon");
  });
  it("calls a channel by its type, and its platform when recorded", () => {
    expect(fillRowName(channel, from({ type: "marketplace" }))).toBe("Marketplace");
    expect(fillRowName(channel, from({ type: "marketplace", platform: "etsy" }))).toBe(
      "Marketplace: Etsy",
    );
  });
  it("calls it what the owner did, in place of an option (TASKS-TEDI 100)", () => {
    const type = { code: "other", label_raw: "church fairs" };
    expect(fillRowName(channel, from({ type }))).toBe("church fairs");
  });
  it("leaves a named kind of row with no name unnamed", () => {
    expect(fillRowName([{ key: "name", options: [] }], from({ type: "x" }))).toBeNull();
    expect(fillRowName(channel, from({}))).toBeNull();
  });
});
