// Bank 1.12.0: two questions may write one field only as a question and its
// confirmation. Each rule scripts/lint_bank.py holds them to, passing and
// failing, on a small bank run through the real linter.

import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { pythonCommand } from "../lib/bank/loader";

const dir = mkdtempSync(join(tmpdir(), "bank-lint-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const before = { op: "eq", field: "identity.stage", value: "before" };

function question(id: string, writes_to: string, vocabulary_id: string, condition: unknown) {
  return {
    id,
    version: 1,
    section: "identity",
    writes_to,
    prompt: { en: "Which one?" },
    help_text: { en: "The one that is true today. Not the one you hope for." },
    input: { type: "single_select", vocabulary_id } as Record<string, unknown>,
    condition,
    priority: "core",
    cost: 1,
  };
}

/** A stage, then "is money coming in" and its confirmation. */
function bank() {
  return {
    bank_version: "0.1.0",
    vocabularies: {
      stage: ["before", "open"],
      money: ["yes", "not_yet"],
      money_before: ["not_yet", "yes"],
      money_other: ["not_yet", "maybe"],
    },
    entity_schemas: {},
    questions: [
      question("1.5", "identity.stage", "stage", null),
      question("4.1y", "revenue.money", "money_before", before),
      question("4.1", "revenue.money", "money", { op: "not", term: before }),
    ],
  };
}

function lint(b: ReturnType<typeof bank>): string {
  const path = join(dir, "bank.json");
  writeFileSync(path, JSON.stringify(b), "utf8");
  try {
    return execFileSync(pythonCommand(), ["scripts/lint_bank.py", path], { encoding: "utf8" });
  } catch (error) {
    return (error as { stdout: string }).stdout;
  }
}
const at = (b: ReturnType<typeof bank>, i: number) => b.questions[i] as ReturnType<typeof question>;

describe("a question and its confirmation", () => {
  it("passes when no answer asks both", () => {
    expect(lint(bank())).toMatch(/^OK/);
  });

  it("fails when both could be asked, and says after which answer", () => {
    const b = bank();
    at(b, 2).condition = null;
    expect(lint(b)).toMatch(/one_field_asked_twice[\s\S]*4\.1y and 4\.1[\s\S]*before/);
  });

  it("fails when they overlap only while the earlier answer is missing", () => {
    const b = bank();
    at(b, 1).condition = { op: "not", term: { op: "eq", field: "identity.stage", value: "open" } };
    expect(lint(b)).toContain("one_field_asked_twice");
  });

  it("fails when the confirmation stores a code its question doesn't know", () => {
    const b = bank();
    at(b, 1).input.vocabulary_id = "money_other";
    expect(lint(b)).toContain("confirmation_stores_another_code");
  });

  it("fails when the confirmation stores another type", () => {
    const b = bank();
    at(b, 1).input = { type: "text" };
    expect(lint(b)).toContain("confirmation_stores_another_type");
  });
});

describe("a condition's operator", () => {
  it("passes for unknown, fails for one the evaluator can't read", () => {
    const b = bank();
    b.questions.push(
      question("5.1", "costs.x", "money", { op: "unknown", field: "identity.stage" }),
    );
    expect(lint(b)).toMatch(/^OK/);
    at(b, 3).condition = { op: "matches", field: "identity.stage" };
    expect(lint(b)).toContain("unknown_condition_operator");
  });
});
