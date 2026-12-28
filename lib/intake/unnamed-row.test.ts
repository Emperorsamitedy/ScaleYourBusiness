// What a row with no name says (TASKS-TEDI 127): what it is, which one, and
// where it gets its name. Every list, in all seven languages.

import { describe, expect, it } from "vitest";
import bank from "../../specs/question-bank-v1.json";
import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { englishTr } from "../i18n/tr";
import {
  nameHash,
  nameHref,
  namingFieldsOf,
  numbered,
  rowInHash,
  unnamedKind,
  unnamedLine,
  unnamedRow,
} from "./unnamed-row";

const tr = englishTr("factsheet.noName");
const LISTS = [
  ["offers", "offers"],
  ["suppliers", "suppliers"],
  ["competitors", "competitors"],
  ["channels", "channels"],
  ["costs", "costs.fixed_monthly"],
  ["costs", "costs.variable"],
  ["operations", "operations.staff"],
  ["customers", "customers.segments"],
  ["goals", "goals.list"],
] as const;
const ID = "11111111-1111-4111-8111-111111111111";

const row = (over: Partial<Parameters<typeof unnamedRow>[0]> = {}) =>
  unnamedRow({
    prefix: "channels",
    writesTo: "channels",
    fields: [{ key: "revenue_monthly", prompt: "Revenue per month" }],
    valueOf: () => undefined,
    n: 2,
    of: 3,
    blank: false,
    removable: false,
    tr,
    locale: "en",
    ...over,
  });

describe("what an unnamed row is called", () => {
  it("says what kind of thing it is, and which one", () => {
    expect(unnamedLine(row())).toBe(
      "A sales channel you haven't named · number 2 of 3 in your list",
    );
  });
  it("tells it by a recorded fact when there is one", () => {
    const u = row({
      valueOf: (k) => (k === "revenue_monthly" ? { amount_minor: 90_000, currency: "EUR" } : null),
    });
    expect(u.detail).toBe("Revenue per month: €900.00 · number 2 of 3 in your list");
  });
  it("says no more than its kind when it is the only one and holds nothing telling", () => {
    expect(row({ n: 1, of: 1 }).detail).toBeNull();
  });
  it("never reads an unknown as a zero (rule 5)", () => {
    expect(row({ valueOf: () => null }).detail).not.toMatch(/0/);
  });
  it("tells the two cost lists apart", () => {
    expect(unnamedKind("costs", tr, "costs.fixed_monthly")).not.toBe(
      unnamedKind("costs", tr, "costs.variable"),
    );
  });
  it("has no words for a list it does not know", () => {
    expect(unnamedKind("locations", tr)).toBeNull();
  });
  it("numbers several, and leaves a single one alone", () => {
    expect(numbered("A cost", 2, 3)).toBe("A cost (2)");
    expect(numbered("A cost", 1, 1)).toBe("A cost");
  });

  it("no two rows on the sheet read the same, in any language", () => {
    for (const locale of LOCALES) {
      const words = trFor(locale, "factsheet.noName");
      const lines = LISTS.flatMap(([prefix, writesTo]) =>
        [1, 2, 3].map((n) => unnamedLine(row({ prefix, writesTo, n, tr: words, locale }))),
      );
      expect(new Set(lines).size, locale).toBe(lines.length);
      expect(lines.join(), locale).not.toContain("noName");
    }
  });
});

describe("taking a blank row off its list", () => {
  it("is offered for a row with nothing on it, where the list allows it", () => {
    const u = row({ prefix: "suppliers", writesTo: "suppliers", blank: true, removable: true });
    expect(u.remove).toBe("/intake?change=suppliers");
    expect(u.detail).toContain("Nothing recorded yet");
  });
  it("is not offered when the row holds something, or its list can't take one off", () => {
    expect(row({ blank: false, removable: true }).remove).toBeNull();
    expect(row({ blank: true, removable: false }).remove).toBeNull();
  });
});

describe("where a row gets its name", () => {
  it("round-trips through the address", () => {
    expect(nameHref(`channels.${ID}`)).toBe(`/profile#name-channels.${ID}`);
    expect(rowInHash(nameHash(`channels.${ID}`))).toBe(`channels.${ID}`);
  });
  it("reads nothing else in the address as a row", () => {
    for (const hash of ["", "#style", "#name-", "#name-channels.x", `#name-${ID}`]) {
      expect(rowInHash(hash), hash).toBeNull();
    }
  });
  it("every naming field is one the bank asks", () => {
    const schemas = bank.entity_schemas as Record<string, { fields: { key: string }[] }>;
    for (const [prefix, schema] of [
      ["offers", "offer"],
      ["suppliers", "supplier"],
      ["competitors", "competitor"],
      ["channels", "channel"],
      ["costs", "cost_item"],
      ["operations", "staff_role"],
      ["customers", "customer_segment"],
      ["goals", "goal"],
    ] as const) {
      const keys = schemas[schema]!.fields.map((f) => f.key);
      expect(namingFieldsOf(prefix).length, prefix).toBeGreaterThan(0);
      for (const key of namingFieldsOf(prefix)) expect(keys, prefix).toContain(key);
    }
  });
});
