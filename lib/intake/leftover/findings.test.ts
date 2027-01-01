// The rules of the check of the last open questions (TASKS-TEDI 42): when it
// runs and on what, what plain code settles, and what a finding must hold
// up to before anybody sees it. Each with a case that passes and one that fails.

import { describe, expect, it } from "vitest";
import type { FieldStatus } from "../../core/field-status";
import type { InputSpec } from "../../interviewer/harness/answers";
import type { LeftoverFinding, LeftoverQuestion, ToldFact } from "./findings";
import {
  answersHash,
  derivedFindings,
  findingToken,
  leftoverQuestions,
  saidIn,
  SHORT_LIST,
  stands,
} from "./findings";
import { factHash, inForce, leftOutKeys, stillSays } from "./left-out";
import { FROM_EARLIER_METHOD } from "./types";

const q = (
  id: string,
  writes_to: string,
  input: InputSpec = { type: "text" },
  priority: LeftoverQuestion["priority"] = "important",
): LeftoverQuestion => ({ id, writes_to, priority, input });

const told = (facts: Record<string, unknown>): Map<string, ToldFact> =>
  new Map(Object.entries(facts).map(([key, value]) => [key, { key, value }]));
const rests = (facts: Record<string, unknown>) =>
  Object.entries(facts).map(([key, value]) => ({ key, hash: factHash(value) }));

describe("which questions are looked at", () => {
  const status: Record<string, FieldStatus> = {
    a: "unknown",
    b: "skipped",
    c: "answered",
    d: "skipped",
  };
  const list = [q("1", "a"), q("2", "b"), q("3", "c"), q("4", "d", undefined, "core"), q("5", "e")];
  const ids = (open: number) => leftoverQuestions(list, (k) => status[k], open).map((x) => x.id);

  it("takes the skipped ones, then the not-sure ones, most useful first; never one not asked", () => {
    expect(ids(3)).toEqual(["4", "2", "1"]);
  });

  it("looks at nothing until fewer than ten are open", () => {
    expect(ids(SHORT_LIST - 1)).toHaveLength(3);
    expect(ids(SHORT_LIST)).toEqual([]);
  });

  it("keeps the list it has shown when an answer opens more questions", () => {
    expect(leftoverQuestions(list, (k) => status[k], SHORT_LIST, true)).toHaveLength(3);
  });
});

describe("what plain code already answers", () => {
  const size = q("1.6a", "identity.size_band", { type: "single_select" });
  const margin = q("5.3a", "costs.gross_margin", { type: "number" });

  it("gives the size from the headcount the person gave", () => {
    const [f] = derivedFindings([size], told({ "identity.team_size": 4 }), null);
    expect(f).toMatchObject({ kind: "answered", wire: "small" });
    expect(f && "rests_on" in f && f.rests_on.map((r) => r.key)).toEqual(["identity.team_size"]);
  });

  it("gives nothing without the fact, or when a figure in it isn't the person's own", () => {
    expect(derivedFindings([size], told({}), null)).toEqual([]);
    const keys = ["offers.x.price", "offers.x.unit_cost"];
    const worked = { value_pct: 62, formula: "f", keys, products: 1 };
    expect(derivedFindings([margin], told({ "offers.x.price": 1 }), worked)).toEqual([]);
    expect(
      derivedFindings([margin], told({ "offers.x.price": 1, "offers.x.unit_cost": 1 }), worked),
    ).toHaveLength(1);
  });
});

describe("a value has to be said in the facts it rests on", () => {
  const says = (spec: InputSpec, value: unknown, ...facts: unknown[]) =>
    saidIn(spec, value, facts, "HUF");

  it("a figure stands in one of them, however it was written", () => {
    expect(says({ type: "number" }, 1200, "about 1 200 people")).toBe(true);
    expect(says({ type: "number" }, 1200, "about 1.200 people")).toBe(true);
    expect(says({ type: "number" }, 12.5, "12,5 percent")).toBe(true);
    expect(says({ type: "number" }, 3, 3)).toBe(true);
    expect(says({ type: "number" }, 40, "about 1 200 people")).toBe(false);
    // 3 * 12: arithmetic is never the model's.
    expect(says({ type: "number" }, 36, "3 a month")).toBe(false);
  });

  it("an amount keeps its currency", () => {
    const huf = { amount_minor: 45_000_00, currency: "HUF" };
    expect(says({ type: "money" }, huf, huf)).toBe(true);
    expect(says({ type: "money" }, huf, "we pay 45 000 a month")).toBe(true);
    expect(says({ type: "money" }, { ...huf, currency: "EUR" }, huf)).toBe(false);
    expect(says({ type: "money" }, { ...huf, currency: "EUR" }, "45 000 a month")).toBe(false);
    expect(says({ type: "money" }, { ...huf, currency: "EUR" }, "45 000 EUR a month")).toBe(true);
  });

  it("an amount in another currency than the sentence names is not what was said", () => {
    const eur = { amount_minor: 500_00, currency: "EUR" };
    const inEur = (value: unknown, text: string) => saidIn({ type: "money" }, value, [text], "EUR");
    for (const text of [
      "At most $500 a month",
      "at most 500 usd",
      "500 dollár havonta",
      "Legfeljebb 500 Ft",
      "500 zł miesięcznie",
      "500 CAD a month",
      "500 美元",
      "€500, about $550",
      // A sign or a word for a currency with no list of its own still names another one.
      "500 ₴ a month",
      "500 ₺",
      "₹500",
      "500 yen",
      "500日元",
      "500 livres par mois",
      "500 livres sterling",
      "500 лей",
      "500 lira",
      "500 гривен",
      "500 korun",
    ]) {
      expect(inEur(eur, text), text).toBe(false);
    }
    for (const text of [
      "At most €500 a month",
      "500 euró",
      "500 a month",
      "500欧元",
      "gift 500",
      "500 par mois, pour des livres",
    ]) {
      expect(inEur(eur, text), text).toBe(true);
    }
    // The currency the sentence names is the one to keep, and "$" is any dollar.
    expect(inEur({ ...eur, currency: "USD" }, "At most $500 a month")).toBe(true);
    expect(
      saidIn({ type: "money" }, { ...eur, currency: "CAD" }, ["At most $500 a month"], "CAD"),
    ).toBe(true);
  });

  it("reads a year alone as the date it is, though the database gives it back as a number", () => {
    expect(says({ type: "date" }, "2018", 2018)).toBe(true);
    expect(says({ type: "date" }, "2018", 20180)).toBe(false);
    expect(says({ type: "date" }, "2018-05", 2018)).toBe(false);
  });

  it("a text is copied, a date is one that was given", () => {
    expect(says({ type: "text" }, "GLS and Foxpost", "We ship with GLS and  Foxpost.")).toBe(true);
    expect(says({ type: "text" }, "DHL", "We ship with GLS.")).toBe(false);
    expect(says({ type: "date" }, "2024-05", "2024-05-12")).toBe(true);
    expect(says({ type: "date" }, "2024", "open since 2024")).toBe(true);
    expect(says({ type: "date" }, "2023", "open since 2024")).toBe(false);
  });

  it("a choice that means I don't know is no answer, and a list is never one", () => {
    const yes = { vocabulary_id: "v", code: "yes" };
    expect(says({ type: "single_select" }, yes, "x")).toBe(true);
    expect(says({ type: "single_select" }, { ...yes, code: "unknown" }, "x")).toBe(false);
    expect(says({ type: "entity_list" }, [], "x")).toBe(false);
  });
});

describe("what a finding must hold up to", () => {
  const facts = { "customers.main_problem_solved": "They need a cake. We email 120 people." };
  const list = q("6.4", "customers.has_contact_database", { type: "boolean" });
  const at = (over: Partial<Parameters<typeof stands>[1]> = {}) => ({
    question: list,
    told: told(facts),
    codes: [],
    currency: "EUR",
    ...over,
  });
  const settled: LeftoverFinding = { question_id: "6.4", kind: "settled", rests_on: rests(facts) };
  const answered: LeftoverFinding = {
    question_id: "6.4",
    kind: "answered",
    rests_on: rests(facts),
    wire: true,
    method: FROM_EARLIER_METHOD,
  };

  it("stands while its fact is there and says the same", () => {
    expect(stands(settled, at())).toBe(true);
    expect(stands(answered, at())).toBe(true);
  });

  it("reads own words on a list as what they said, and no option's code", () => {
    const count = q("6.4a", "customers.contact_count", { type: "number", min: 0 });
    const on = (value: unknown) => {
      const said = { "customers.main_problem_solved": value };
      return stands(
        { ...answered, wire: 120, rests_on: rests(said) },
        at({ question: count, told: told(said) }),
      );
    };
    expect(on({ code: "other", label_raw: "a list of 120 people" })).toBe(true);
    expect(on({ code: "other", label_raw: "a list of people" })).toBe(false);
    expect(on({ code: "list_of_120" })).toBe(false);
  });

  it("falls with a fact that is gone, changed, or was never named", () => {
    for (const f of [settled, answered]) {
      expect(stands(f, at({ told: told({}) }))).toBe(false);
      expect(
        stands(f, at({ told: told({ "customers.main_problem_solved": "They need a cake." }) })),
      ).toBe(false);
      expect(stands({ ...f, rests_on: [] }, at())).toBe(false);
    }
  });

  it("never leaves out a core question: the diagnosis needs it", () => {
    expect(stands(settled, at({ question: { ...list, priority: "core" } }))).toBe(false);
  });

  it("refuses a value the question can't take", () => {
    expect(stands({ ...answered, wire: "perhaps" }, at())).toBe(false);
    const count = q("6.4a", "customers.contact_count", { type: "number", min: 0 });
    expect(stands({ ...answered, wire: 120 }, at({ question: count }))).toBe(true);
    expect(stands({ ...answered, wire: 500 }, at({ question: count }))).toBe(false);
  });

  it("carries a different token as soon as anything about it differs", () => {
    expect(findingToken(answered)).toBe(findingToken({ ...answered }));
    expect(findingToken(answered)).not.toBe(findingToken({ ...answered, wire: false }));
  });
});

describe("a question left out", () => {
  const row = { field_key: "a", rests_on: rests({ b: "no post" }) };
  const all = new Map([["b", null]]);
  const views = (b: unknown, a: FieldStatus = "skipped") =>
    new Map([
      ["a", { status: a, value: a === "answered" ? "x" : null }],
      ["b", { status: "answered" as const, value: b }],
    ]);

  it("stays out while the fact says the same, recorded again or not", () => {
    expect([...leftOutKeys([row], views("no post"), all)]).toEqual(["a"]);
  });

  it("is back when the fact changes or is taken away, and gone from here once answered", () => {
    expect(leftOutKeys([row], views("we post"), all).size).toBe(0);
    expect(leftOutKeys([row], new Map(), all).size).toBe(0);
    expect(leftOutKeys([row], views("no post", "answered"), all).size).toBe(0);
    expect(stillSays([], views("no post"), all)).toBe(false);
  });

  it("is back when its fact is no longer in force, though the record still says the same", () => {
    expect(leftOutKeys([row], views("no post"), new Map()).size).toBe(0);
  });

  it("counts a fact as in force while its question applies, or its row is on the list", () => {
    const bread = "11111111-1111-4111-8111-111111111111";
    const course = "22222222-2222-4222-8222-222222222222";
    const held = new Map([
      ["offers", { status: "answered" as const, value: { entity_ids: [bread] } }],
      [`offers.${bread}.price`, { status: "answered" as const, value: 1 }],
      [`offers.${course}.price`, { status: "answered" as const, value: 2 }],
      ["b", { status: "answered" as const, value: "no post" }],
      ["skipped", { status: "skipped" as const, value: null }],
    ]);
    const asks = (...keys: string[]) => keys.map((writes_to) => ({ writes_to }));
    const { facts, rows } = inForce(asks("offers", "skipped"), held);
    expect([...facts.keys()].sort()).toEqual(["offers", `offers.${bread}.price`]);
    expect([...rows.keys()]).toEqual([bread]);
    expect([...inForce(asks("b"), held).facts.keys()]).toEqual(["b"]);
  });
});

describe("the answers a check was made from", () => {
  it("are the same in any order, and different when one changes", () => {
    expect(answersHash(told({ a: 1, b: 2 }))).toBe(answersHash(told({ b: 2, a: 1 })));
    expect(answersHash(told({ a: 1, b: 2 }))).not.toBe(answersHash(told({ a: 1, b: 3 })));
  });
});
