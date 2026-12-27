// Which questions Lex looks for (TASKS-TEDI 101, 102), held to the bank itself.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canLookUp, lexDoes } from "./offered";

const { questions } = JSON.parse(readFileSync("specs/question-bank-v1.json", "utf8")) as {
  questions: { id: string; writes_to: string; input: { type: string; allow_unknown?: boolean } }[];
};
const q = (id: string) => questions.find((x) => x.id === id)!;

describe("the questions Lex looks for", () => {
  it("are those that take not sure, a list's own Not sure or Unsure included", () => {
    for (const id of ["2.1.2.2", "3.3", "4.1c", "4.3b", "11.1b", "12.3a"]) {
      expect(canLookUp(q(id)), id).toBe(true);
    }
  });

  it("are never one that needs an answer, a file, consent, or a wish or a plan", () => {
    for (const id of ["1.1", "5.4", "14.1", "6.4b", "3.4", "13.4", "13.5"]) {
      expect(canLookUp(q(id)), id).toBe(false);
    }
  });

  it("leaves out exactly these, by keys the bank has", () => {
    const by = (does: string) => questions.filter((x) => lexDoes(x) === does).map((x) => x.id);
    expect(by("nothing").sort()).toEqual(["14.1", "5.4", "6.4b"]);
    expect(by("rewords")).toHaveLength(9);
  });
});
