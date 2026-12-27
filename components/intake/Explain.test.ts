// TASKS-TEDI 40: the "i" beside a question as drawn — a real button with a
// name and a state, the words under it only when open — and which Escape
// closes it.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "@/messages/en.json";
import { SubField } from "./controls/EntityList";
import { Explain, ExplainView, escapeCloses } from "./Explain";
import { WhereToLook } from "./WhereToLook";

const view = (open: boolean) =>
  renderToStaticMarkup(
    createElement(ExplainView, {
      id: "words",
      text: "The one on your sign. Not the registered one.",
      label: "What this question means",
      open,
      onToggle: () => {},
      children: createElement("h2", null, "What is it called?"),
    }),
  );

describe('the "i" as drawn', () => {
  it("is a named button that can never submit a form, closed at first", () => {
    const out = view(false);
    expect(out).toContain('type="button"');
    expect(out).toContain('aria-label="What this question means"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain("aria-controls");
    expect(out).not.toContain("The one on your sign");
  });

  it("opens its words after the question and names them to a screen reader", () => {
    const out = view(true);
    expect(out).toContain('aria-expanded="true"');
    expect(out).toContain('aria-controls="words"');
    expect(out).toMatch(/<h2>.*<\/h2><button.*<\/button><\/div><p[^>]*id="words">The one on/);
  });

  it("draws only the question where the bank has no words for it", () => {
    const bare = (text: string | null) =>
      renderToStaticMarkup(
        createElement(Explain, { text, label: "x", children: createElement("h2", null, "Name") }),
      );
    expect(bare(null)).toBe("<h2>Name</h2>");
    expect(bare("Two words.")).toContain("<button");
  });
});

describe("the way on under the words (TASKS-TEDI 51)", () => {
  const link = (writes_to: string) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        createElement(WhereToLook, { question: { writes_to } } as never),
      ),
    );

  it("leads from the advertising rules to where ScaleX looked them up, and nowhere else", () => {
    expect(link("legal.advertising_restrictions")).toContain('href="/site/outside"');
    expect(link("identity.name")).toBe("");
  });

  it("stands inside the opened words", () => {
    const out = renderToStaticMarkup(
      createElement(ExplainView, {
        id: "words",
        text: "Two words.",
        label: "x",
        open: true,
        onToggle: () => {},
        more: createElement("a", { href: "/there" }, "There"),
        children: createElement("h2", null, "Name"),
      }),
    );
    expect(out).toContain('id="words">Two words.<a href="/there">There</a></p>');
  });
});

describe("a table's field on the form", () => {
  const field = (help: string | null) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        createElement(SubField, {
          questionId: "7.1",
          field: {
            key: "orders",
            prompt: "Sales per month from this channel",
            help,
            input_type: "text",
            options: [],
            priority: "core",
            currency: "EUR",
          },
          value: "",
          onChange: () => {},
          onEnter: () => {},
          onEstimate: () => {},
        }),
      ),
    );

  it("has its name before its box, for a phone, with or without an i", () => {
    for (const help of ["How many people bought.", null]) {
      const out = field(help);
      expect(out).toMatch(
        /<span class="ix-sub-name" aria-hidden="true" data-field="[a-z_]+">Sales per month from this channel<\/span><input/,
      );
      // A screen reader hears the name once, from the box.
      expect(out).toContain('aria-label="Sales per month from this channel"');
      expect(out.includes("<button")).toBe(help !== null);
    }
  });
});

describe("Escape", () => {
  const root = {} as Node;
  /** An element whose nearest dialog, if any, does or doesn't hold the words. */
  const at = (dialog: "none" | "ours" | "another") =>
    ({
      closest: () => (dialog === "none" ? null : { contains: () => dialog === "ours" }),
    }) as unknown as EventTarget;
  const press = (key: string, target: EventTarget, isComposing = false) =>
    escapeCloses({ key, target, isComposing }, root);

  it("closes the words from anywhere on the page, or in the dialog they are in", () => {
    expect(press("Escape", at("none"))).toBe(true);
    expect(press("Escape", at("ours"))).toBe(true);
  });

  it("leaves another key, another dialog's Escape and a half-typed character alone", () => {
    expect(press("Enter", at("none"))).toBe(false);
    expect(press("Escape", at("another"))).toBe(false);
    expect(press("Escape", at("none"), true)).toBe(false);
  });
});
