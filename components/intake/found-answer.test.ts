// What a question handed to Lex looks like (TASKS-TEDI 101): the tile beside
// "Not sure" where it is offered and only there, and the short check of what
// was found, with a yes and a no that weigh the same.

import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FoundCheck, IntakeQuestion } from "@/lib/intake/types";
import en from "../../messages/en.json";
import { FoundAnswer, siteOf } from "./FoundAnswer";
import { QuestionCard } from "./QuestionCard";

vi.mock("../../app/found-answer.css", () => ({}));

const draw = (node: React.ReactElement): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      node,
    ),
  );

const question: IntakeQuestion = {
  id: "3.4",
  section: "3",
  writes_to: "offers.strategic_id",
  prompt: "Which of your products or services do you most want to grow?",
  help: null,
  input_type: "single_select",
  options: [{ code: "a", label: "Mug" }],
  allow_unknown: true,
  priority: "important",
  cost: 1,
  already_read: null,
  unlocks: [],
} as unknown as IntakeQuestion;
const nothing = () => undefined;
const card = (over: Partial<IntakeQuestion>, onKeep?: () => void) =>
  draw(
    createElement(QuestionCard, {
      question: { ...question, ...over },
      left: 1,
      previous: null,
      leaving: false,
      serverError: null,
      onAnswer: nothing,
      onEntityRows: nothing,
      onBack: nothing,
      onClearError: nothing,
      ...(onKeep ? { onKeep } : {}),
    }),
  );

describe("the tile beside Not sure", () => {
  it("stands after it, in the same look", () => {
    const html = card({ can_look_up: true });
    expect(html.indexOf("Not sure")).toBeGreaterThan(-1);
    expect(html.indexOf("Lex, check it yourself")).toBeGreaterThan(html.indexOf("Not sure"));
  });

  it("stands after a list's own Not sure too", () => {
    const options = [
      { code: "growing", label: "Growing" },
      { code: "unsure", label: "Not sure" },
    ];
    const html = card({ options, allow_unknown: false, can_look_up: true });
    expect(html.match(/Not sure/g)).toHaveLength(1);
    expect(html.indexOf("Lex, check it yourself")).toBeGreaterThan(html.indexOf("Not sure"));
  });

  it("is not there when it is not offered, nor on an answer opened to change", () => {
    expect(card({})).not.toContain("check it yourself");
    expect(card({ can_look_up: true }, nothing)).not.toContain("check it yourself");
  });
});

describe("what was found", () => {
  const check = (from: FoundCheck["from"]): string =>
    draw(
      createElement(FoundAnswer, {
        check: { id: "x", question_id: "3.4", prompt: "Which one?", answer: "Bowl", from },
        look: "interview",
        onDecide: async () => null,
      }),
    );

  it("shows the answer, the site, and the words and page one press away", () => {
    const url = "https://www.fernhill.example/about";
    const html = check({ kind: "page", url, quote: "our bowls outsell all else" });
    expect(html).toContain("Bowl");
    expect(html).toContain("Found on fernhill.example");
    expect(html).toMatch(/<details[^>]*>.*our bowls outsell all else.*<\/details>/s);
    expect(html).toContain(`href="${url}"`);
    // One class for both: neither is the louder one.
    expect(html.match(/<button[^>]*class="act"/g)).toHaveLength(2);
  });

  it("offers nothing to press for a measurement, and never links what is no web address", () => {
    expect(check({ kind: "measured", where: "Measured by Shopify" })).not.toContain("<details");
    const html = check({ kind: "page", url: "javascript:alert(1)", quote: "a few words here" });
    expect(html).not.toContain("href=");
    expect(siteOf("not a url")).toBe("not a url");
  });
});
