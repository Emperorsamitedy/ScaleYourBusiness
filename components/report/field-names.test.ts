// specs/field-names-en.json, held to the bank: every name is for a field a
// question writes, and keyWords says it.

import { describe, expect, it } from "vitest";
import bank from "../../specs/question-bank-v1.json";
import fieldNames from "../../specs/field-names-en.json";
import { englishTr } from "../../lib/i18n/tr";
import { MARGIN_AMOUNT_FIELD } from "../../lib/profile/margin";
import { keyWords } from "./figures";

const WRITES = new Set(
  (bank as unknown as { questions: { writes_to: string }[] }).questions.map((q) => q.writes_to),
);
const NAMES = (fieldNames as { names: Record<string, string> }).names;

describe("English field names", () => {
  it("name only fields a question writes, lowercase-first unless an acronym", () => {
    for (const [key, name] of Object.entries(NAMES)) {
      expect(WRITES.has(key), key).toBe(true);
      expect(name.trim(), key).not.toBe("");
      expect(/^[a-z]|^[A-Z]{2}/.test(name), `${key}: ${name}`).toBe(true);
    }
  });

  it("name every field a question writes", () => {
    expect([...WRITES].filter((k) => NAMES[k] === undefined)).toEqual([]);
  });

  it("say it as an owner would, with no trade words (TASKS-TEDI 130)", () => {
    const jargon =
      /started trading|churn|seasonality|carriers|sensitivity|underperforming|\bleads\b|dead stock|cash flow|automations|procedures/;
    for (const [key, name] of Object.entries(NAMES)) expect(name, key).not.toMatch(jargon);
    expect("started trading").toMatch(jargon);
    // Still true before the doors open, and never the same as the day they did.
    expect(keyWords("identity.founded")).toBe("when the business started");
    expect(keyWords("identity.founded")).not.toBe(keyWords("identity.opened_on"));
    // No two fields share a name, so a line says which one it is.
    expect(new Set(Object.values(NAMES)).size).toBe(Object.keys(NAMES).length);
  });

  it("a row's own fields are plain words too", () => {
    const id = "f8872a88-1607-4a5f-a35d-75fbdea4192b";
    expect(keyWords(`suppliers.${id}.moq`)).toBe("smallest order");
    expect(keyWords(`suppliers.${id}.country`)).toBe("country");
  });

  it("name measured facts no question writes, and keyWords says them", () => {
    const measured = (fieldNames as { measured: Record<string, string> }).measured;
    for (const [key, name] of Object.entries(measured)) {
      expect(WRITES.has(key), key).toBe(false);
      expect(/^[a-z]/.test(name), `${key}: ${name}`).toBe(true);
    }
    expect(keyWords("service.no_show_rate_28d")).toBe("no-show rate, last 28 days (%)");
  });

  it("keyWords says a named field by its name, and an entity's field as before", () => {
    expect(keyWords("offers.best_seller_id")).toBe("best seller");
    expect(keyWords("presence.website_url", false)).toBe("website address");
    expect(keyWords("offers.f8872a88-1607-4a5f-a35d-75fbdea4192b.cost_to_deliver")).toBe(
      "cost to deliver",
    );
  });

  it("keyWords says the margin given in money as messages/ does, which name it elsewhere", () => {
    const said = englishTr("factsheet.plain")("marginAmount");
    expect(keyWords(MARGIN_AMOUNT_FIELD, false)).toBe(said.charAt(0).toLowerCase() + said.slice(1));
  });
});
