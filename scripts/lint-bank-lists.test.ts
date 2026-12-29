// Bank 1.14.0: "None" on a list, and what one question offers of a shared
// vocabulary or table; and "Suggest one" on a box (TASKS-TEDI 75). Each rule of scripts/lint_bank.py, passing and failing,
// on a small bank run through the real linter.

import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { pythonCommand } from "../lib/bank/loader";

const dir = mkdtempSync(join(tmpdir(), "bank-lists-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** One list of costs, asked with this input; `extra`: more fields of its rows. */
function lint(input: Record<string, unknown>, extra: unknown[] = []): string {
  const path = join(dir, "bank.json");
  const kind = { type: "single_select", vocabulary_id: "kind" };
  const bank = {
    bank_version: "0.1.0",
    vocabularies: { kind: ["rent", "box", "other"] },
    entity_schemas: {
      cost: {
        label: { en: "Cost" },
        fields: [
          { key: "kind", prompt: { en: "Kind" }, input: kind, priority: "core" },
          ...extra,
          { key: "share", prompt: { en: "Share" }, input: { type: "number" }, priority: "deep" },
        ],
      },
    },
    questions: [
      {
        id: "5.2",
        version: 1,
        section: "costs",
        writes_to: "costs.variable",
        prompt: { en: "What do you pay for each sale?" },
        help_text: { en: "Only what comes with a sale. Leave the rest out." },
        input,
        condition: null,
        priority: "core",
        cost: 1,
      },
    ],
  };
  writeFileSync(path, JSON.stringify(bank), "utf8");
  try {
    return execFileSync(pythonCommand(), ["scripts/lint_bank.py", path], { encoding: "utf8" });
  } catch (error) {
    return (error as { stdout: string }).stdout;
  }
}

const list = { type: "entity_list", entity_schema: "cost" };
const select = { type: "multi_select", vocabulary_id: "kind" };

describe("the lists of the bank", () => {
  it("passes with None, a row's own choices and a question's own choices", () => {
    const row_fields = { kind: { options: ["box", "other"] }, share: { asked: false } };
    expect(lint({ ...list, allow_none: true, row_fields })).toMatch(/^OK/);
    expect(lint({ ...select, options: ["other", "rent"] })).toMatch(/^OK/);
    expect(lint({ type: "long_text", allow_unknown: true, suggest: true })).toMatch(/^OK/);
  });

  it("takes an answer in words only on a list whose rows are not added up", () => {
    const money = (priority: string) => [
      { key: "amount", prompt: { en: "Amount" }, input: { type: "money" }, priority },
    ];
    const in_words = { en: "For example: mostly one shop." };
    expect(lint({ ...list, in_words })).toMatch(/^OK/);
    expect(lint({ ...list, in_words }, money("important"))).toMatch(/^OK/);
    expect(lint({ ...list, in_words }, money("core"))).toContain(
      "in_words_on_a_list_that_is_added_up",
    );
  });

  it.each([
    ["in_words_on_non_list", { type: "text", in_words: { en: "For example: one shop." } }],
    ["in_words_without_an_example", { ...list, in_words: { en: " " } }],
    ["in_words_without_an_example", { ...list, in_words: true }],
    ["allow_none_on_non_list", { ...select, allow_none: true }],
    ["allow_none_on_non_list", { ...list, allow_none: false }],
    ["options_not_in_vocabulary", { ...select, options: ["rent", "car"] }],
    ["options_not_in_vocabulary", { ...select, options: ["rent", "rent"] }],
    ["options_without_static_vocabulary", { type: "text", options: ["rent"] }],
    ["options_not_in_vocabulary", { ...list, row_fields: { kind: { options: ["car"] } } }],
    ["suggest_needs_a_box_to_leave", { type: "long_text", suggest: true }],
    ["suggest_needs_a_box_to_leave", { type: "number", allow_unknown: true, suggest: true }],
    ["row_field_not_in_schema", { ...list, row_fields: { price: { asked: false } } }],
    ["row_field_hides_the_first", { ...list, row_fields: { kind: { asked: false } } }],
    ["row_field_says_nothing_known", { ...list, row_fields: { share: { hidden: true } } }],
  ])("fails with %s", (issue, input) => {
    expect(lint(input)).toContain(issue);
  });
});
