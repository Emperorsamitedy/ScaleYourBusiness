// A table begun with Lex and left for another question comes back with the
// rows it had (TASKS-TEDI 46): "Answer it now" above it lost them.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import type { EntityField, IntakeQuestion } from "../../lib/intake/types";
import en from "../../messages/en.json";
import { RowsAnswer } from "./LexInterview";
import type { RowsDraft } from "./interview-model";

const field = (key: string, input_type: EntityField["input_type"]): EntityField => ({
  key,
  prompt: key === "name" ? "What is it called?" : "What does it sell for?",
  input_type,
  priority: "core",
  currency: "EUR",
  options: [],
});
const question = {
  id: "3.1",
  prompt: "List what the business sells.",
  input_type: "entity_list",
  options: [],
  currency: "EUR",
  entity_fields: [field("name", "text"), field("price", "money")],
} as unknown as IntakeQuestion;

const draw = (kept?: RowsDraft): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(RowsAnswer, {
        question,
        busy: false,
        kept,
        onDraft: () => undefined,
        onRows: () => undefined,
      }),
    ),
  );

describe("a table begun and not sent", () => {
  it("is drawn with the rows it had when the owner left it", () => {
    const html = draw({
      rows: [{ name: "Rye loaf", price: { amount_major: 4 } }],
      current: null,
      asking: null,
      editing: null,
      detailed: false,
    });
    expect(html).toContain("Rye loaf");
    expect(html).not.toContain("What is it called?");
  });
  it("starts at its first row when nothing was kept", () => {
    expect(draw()).toContain("What is it called?");
  });
});
