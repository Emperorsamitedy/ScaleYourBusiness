// Bank 1.17.0: an answer in the person's own words (data-model §3.4). The rules
// of scripts/lint_bank.py for "Other" without words and for what words are
// nearest to, passing and failing, on a small bank run through the real linter.

import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { pythonCommand } from "../lib/bank/loader";

const dir = mkdtempSync(join(tmpdir(), "bank-nearest-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const SOLD = { type: "multi_select", vocabulary_id: "sold", nearest: true };

/** What is sold, whether it is open, and a question asked on this condition. */
function lint(condition: unknown, sold: unknown = SOLD, open: object = {}): string {
  const path = join(dir, "bank.json");
  const question = (id: string, writes_to: string, input: unknown, when: unknown = null) => ({
    ...{ id, version: 1, section: "identity", writes_to, input, condition: when },
    prompt: { en: "What is it?" },
    help_text: { en: "Only what it is. Leave the rest out." },
    ...{ priority: "core", cost: 1 },
  });
  const bank = {
    bank_version: "0.1.0",
    vocabularies: { sold: ["goods", "help", "other"], open: ["yes", "no"] },
    entity_schemas: {},
    questions: [
      question("1", "a.sold", sold),
      question("2", "a.open", { type: "single_select", vocabulary_id: "open", ...open }),
      question("3", "a.more", { type: "text" }, condition),
      question("4", "a.shut", { type: "text" }, { op: "eq", field: "a.open", value: "no" }),
    ],
  };
  writeFileSync(path, JSON.stringify(bank), "utf8");
  try {
    return execFileSync(pythonCommand(), ["scripts/lint_bank.py", path], { encoding: "utf8" });
  } catch (error) {
    return (error as { stdout: string }).stdout;
  }
}

const goods = { op: "includes", field: "a.sold", value: "goods" };
const near = { ...goods, field: "a.sold_nearest" };

describe("own words in the bank", () => {
  it("asks for the words of an Other only where the list has one", () => {
    expect(lint({ op: "other_without_words", field: "a.sold" })).toMatch(/^OK/);
    expect(lint({ op: "other_without_words", field: "a.open" })).toContain(
      "other_without_words_of_no_other",
    );
  });

  it("offers the words of another choice only to a choice from the same list", () => {
    const offers = (input: object) => lint(null, SOLD, input);
    const same = { type: "single_select", vocabulary_id: "sold", words_from: "a.sold" };
    expect(offers(same)).toMatch(/^OK/);
    for (const bad of [
      { ...same, vocabulary_id: "open" },
      { ...same, words_from: "a.more" },
      { ...same, words_from: "a.open" },
      { ...same, words_from: "a.nowhere" },
    ])
      expect(offers(bad), JSON.stringify(bad)).toContain("words_from_another_list");
  });

  it("lets a nearest add a question, beside the same test on the answer", () => {
    expect(lint({ op: "or", terms: [goods, near] })).toMatch(/^OK/);
    const wrong = [
      near,
      { op: "or", terms: [{ ...goods, value: "help" }, near] },
      { op: "and", terms: [goods, near] },
      { op: "not", term: { op: "or", terms: [goods, near] } },
    ];
    for (const condition of wrong) expect(lint(condition)).toContain("nearest_does_more_than_add");
  });

  it("reads a nearest only of a list that keeps one", () => {
    expect(lint({ op: "or", terms: [goods, near] }, { ...SOLD, nearest: undefined })).toContain(
      "nearest_of_no_such_list",
    );
  });

  it("keeps a nearest only on a list that can hold words", () => {
    // The codes of this one decide what is asked next, and it has no Other.
    expect(lint(null, SOLD, { nearest: true })).toContain("nearest_on_a_list_without_words");
    expect(lint(null, { type: "text", nearest: true })).toContain(
      "nearest_on_a_list_without_words",
    );
    expect(lint(null, SOLD)).toMatch(/^OK/);
  });
});
