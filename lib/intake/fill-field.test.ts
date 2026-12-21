// Filling one empty field on a saved row (fact sheet): which fields count
// as missing. Pure, so no database is needed.

import { describe, expect, it } from "vitest";
import { FILLABLE_INPUTS, fillRowName, missingEntityFields } from "./fill-fields";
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
    // The caller passes every key with a current record: answered, unknown or skipped.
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
    // The same key on another schema is an ordinary field.
    expect(missingEntityFields("channel", [f("kind", "single_select")], new Set())).toHaveLength(1);
  });

  it("skips input types a single field cannot be filled with", () => {
    expect(FILLABLE_INPUTS.has("multi_select")).toBe(false);
    const missing = missingEntityFields("offer", OFFER, new Set());
    expect(missing.map((m) => m.key)).not.toContain("problems");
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
  it("leaves a named kind of row with no name unnamed", () => {
    expect(fillRowName([{ key: "name", options: [] }], from({ type: "x" }))).toBeNull();
    expect(fillRowName(channel, from({}))).toBeNull();
  });
});
