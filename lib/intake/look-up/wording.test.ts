// A question asked again in other words (TASKS-TEDI 102): the model's
// wording must ask the same thing, and there is always one made by code.

import "dotenv/config";
import { describe, expect, it } from "vitest";
import { LOCALES } from "../../i18n/locales";
import { trFor } from "../../i18n/server-tr";
import type { InputSpec } from "../../interviewer/harness/answers";
import type { BankWording } from "./wording";
import { MAX_WORDING_CHARS, checkedWording, madeWording } from "./wording";

const STORAGE: BankWording = {
  prompt: "What does storage cost you per month?",
  help: "Rent for the unit, or the share of your own space the stock takes up.",
  input: { type: "money" } as InputSpec,
  options: [],
};
const GROW: BankWording = {
  prompt: "Which of your products or services do you most want to grow?",
  help: null,
  input: { type: "single_select" } as InputSpec,
  options: ["Speckled Mug", "Bowl"],
};
const said = (question: unknown, q = STORAGE) => checkedWording(JSON.stringify({ question }), q);

describe("the model's other wording", () => {
  it("is used when it asks the same thing, easier", () => {
    const easier = "Look at the rent for the unit. Roughly what do you pay for storage in a month?";
    expect(said(easier)).toBe(easier);
    const grow = "If you could sell more of just one of your products, which would it be?";
    expect(said(grow, GROW)).toBe(grow);
  });

  it("is dropped when it is no question, two, too long, or the same again", () => {
    expect(said("Tell me the storage cost per month.")).toBeNull();
    expect(said("What is storage per month? And the rent?")).toBeNull();
    expect(said(`What does storage cost per month${" and more".repeat(30)}?`)).toBeNull();
    expect(said("What does storage cost you, per month?")).toBeNull();
    expect(said(null)).toBeNull();
    expect(checkedWording("not json", STORAGE)).toBeNull();
  });

  it("is dropped when it brings a figure, another unit, another period or another subject", () => {
    expect(said("Is storage about 200 per month?")).toBeNull();
    expect(said("How many dollars does storage cost per month?")).toBeNull();
    expect(said("What share of rent goes on storage per month, in percent?")).toBeNull();
    expect(said("What does storage cost you per year?")).toBeNull();
    expect(said("What does storage cost you?")).toBeNull();
    expect(said("Who is your landlord per month?")).toBeNull();
  });
});

describe("the wording made by code", () => {
  it("starts with what to look at, asks the bank's question and says how little is enough", () => {
    expect(madeWording(STORAGE, trFor("en", "lookUp"), "en")).toBe(
      `${STORAGE.help} ${STORAGE.prompt} A rough answer is fine.`,
    );
    expect(madeWording(GROW, trFor("en", "lookUp"), "en")).toBe(
      `${GROW.prompt} Pick whatever comes closest.`,
    );
  });

  it("asks for a guess on a yes or a no, and never for what comes closest", () => {
    const list = {
      ...GROW,
      prompt: "Do you keep a list?",
      input: { type: "boolean" } as InputSpec,
    };
    const made = madeWording(list, trFor("en", "lookUp"), "en");
    expect(made).toBe("Do you keep a list? Your best guess is fine.");
    expect(made).not.toContain("closest");
  });

  it("leaves a long explanation behind the i", () => {
    const long = { ...STORAGE, help: `${"Think of everything ".repeat(12)}you pay.` };
    const made = madeWording(long, trFor("en", "lookUp"), "en");
    expect(made).not.toContain("Think of everything");
    expect(made.length).toBeLessThanOrEqual(MAX_WORDING_CHARS);
  });

  it("ends in the reader's language", () => {
    const ends = LOCALES.map((l) => madeWording(GROW, trFor(l, "lookUp"), l));
    expect(new Set(ends).size).toBe(LOCALES.length);
  });
});
