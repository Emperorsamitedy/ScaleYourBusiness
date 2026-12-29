// A list told in the person's own words, as drawn and as sent (TASKS-TEDI
// 153): the box first and the rows after it, on the form and with Lex; the
// names offered to tick; nothing of it on a list that takes no words.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import type { ChangeCard, EntityField, IntakeQuestion } from "@/lib/intake/types";
import { RowsAnswer } from "../chat/LexInterview";
import { NamesOffer } from "./NamesOffer";
import { QuestionCard } from "./QuestionCard";
import { anchorOf, namesToOffer, rowNamed, wordsAre } from "./in-words";

const field = (key: string, over: Partial<EntityField> = {}): EntityField => ({
  ...{ key, prompt: `The ${key}`, input_type: "text", options: [] },
  ...{ priority: "important", currency: "EUR", ...over },
});
const FIELDS = [field("name"), field("country")];
const EXAMPLE = "For example: mostly one shop.";
const question = (over: Partial<IntakeQuestion> = {}): IntakeQuestion =>
  ({
    ...{ id: "1.4.1.3", section: "offers", writes_to: "suppliers", prompt: "Who supplies you?" },
    ...{ input_type: "entity_list", options: [], help: null, currency: "EUR" },
    ...{ allow_unknown: true, allow_none: true, entity_schema: "supplier" },
    entity_fields: FIELDS,
    in_words: { example: EXAMPLE, said: null },
    ...over,
  }) as unknown as IntakeQuestion;
const wrap = (child: React.ReactElement) =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale: "en", messages: en, children: child }),
  );
const card = (q: IntakeQuestion, now?: ChangeCard["now"]) =>
  wrap(
    createElement(QuestionCard, {
      ...{ question: q, leaving: false, serverError: null, ...(now ? { now } : {}) },
      ...{ onAnswer: () => {}, onEntityRows: () => {}, onClearError: () => {} },
    } as never),
  );
const lex = (q: IntakeQuestion) =>
  wrap(
    createElement(RowsAnswer, {
      ...{ question: q, busy: false, onDraft: () => {}, onRows: () => {} },
    }),
  );
const { title, list } = en.intake.inWords;
const plain = question();
delete plain.in_words;

describe("the box for the person's own words", () => {
  it("comes first, with the rows one press away", () => {
    for (const out of [card(question()), lex(question())]) {
      expect(out).toContain(title);
      expect(out).toContain(`placeholder="${EXAMPLE}"`);
      expect(out.indexOf(title)).toBeLessThan(out.indexOf(list));
      expect(out).not.toContain("The name");
    }
  });

  it("isn't on a list that takes no words: its rows are there at once", () => {
    for (const out of [card(plain), lex(plain)]) {
      expect(out).not.toContain(title);
      expect(out).toContain("The name");
    }
  });

  it("holds what they wrote before, when they come back to it", () => {
    const back = question({ in_words: { example: EXAMPLE, said: "One wholesaler" } });
    expect(card(back)).toContain(">One wholesaler</textarea>");
    expect(lex(back)).toContain(">One wholesaler</textarea>");
  });

  it("opened to change, holds the words, and shows rows only when there are some", () => {
    const now = { kind: "rows", field: null, can_remove: true } as const;
    const wordsOnly = card(question(), { ...now, rows: [], words: "One wholesaler" });
    expect(wordsOnly).toContain(">One wholesaler</textarea>");
    expect(wordsOnly).not.toContain("The name");
    // Words are no "None": that tile isn't the answer.
    expect(wordsOnly).not.toContain('aria-pressed="true"');
    const none = card(question(), { ...now, rows: [], words: null });
    expect(none).toContain('aria-pressed="true"');
    const both = card(question(), {
      ...now,
      rows: [{ id: "a", cells: { name: "Nord" } }],
      words: "One wholesaler",
    });
    expect(both).toContain(">One wholesaler</textarea>");
    expect(both).toContain('value="Nord"');
    // One row on its own is only that row.
    const one = card(question(), {
      ...{ ...now, field: "name" },
      ...{ rows: [{ id: "a", cells: { name: "Nord" } }], words: null },
    });
    expect(one).not.toContain(title);
  });

  it("the first field of a row shows at once where the bank marks none as core", () => {
    const out = card(plain);
    expect(out).toContain("The name");
    expect(out).not.toContain("The country");
  });
});

describe("what the words are", () => {
  it("'not sure' and 'nobody' are the question's own answers, and '???' is none", () => {
    expect(wordsAre("Not sure", question())).toBe("unknown");
    expect(wordsAre("nobody", question())).toBe("none");
    expect(wordsAre("Senkitől.", question())).toBe("none");
    expect(wordsAre(" ?? ", question())).toBe("nothing");
  });

  it("anything else is kept, a refusal too, and 'nobody' where the list has no None", () => {
    expect(wordsAre("I don't want to say", question())).toBe("words");
    expect(wordsAre("nobody but Nord", question())).toBe("words");
    const noNone = question();
    delete noNone.allow_none;
    expect(wordsAre("nobody", noNone)).toBe("words");
  });

  it("with Lex, words not sent yet are there again after another question", () => {
    const kept = { rows: [], current: {}, asking: "name", editing: null, detailed: false };
    const out = wrap(
      createElement(RowsAnswer, {
        ...{ question: question(), busy: false, onDraft: () => {}, onRows: () => {} },
        kept: { ...kept, written: "Ten of them, starting with" },
      }),
    );
    expect(out).toContain(">Ten of them, starting with</textarea>");
  });
});

describe("the names offered", () => {
  it("leave out those on the list already, and stop where it is full", () => {
    expect(namesToOffer(["Nord", "Tímár"], FIELDS, ["timar"])).toEqual(["Nord"]);
    const full = Array.from({ length: 19 }, (_, i) => `row ${i}`);
    expect(namesToOffer(["Nord", "Tímár"], FIELDS, full)).toEqual(["Nord"]);
  });

  it("become a row by the field that names it, and only where that is text", () => {
    expect(rowNamed(FIELDS, "Nord")).toEqual({ name: "Nord" });
    const kinds = [field("kind", { input_type: "single_select", priority: "core" }), ...FIELDS];
    expect(anchorOf(kinds)?.key).toBe("kind");
    expect(rowNamed(kinds, "Nord")).toBeNull();
    expect(namesToOffer(["Nord"], kinds, [])).toEqual([]);
  });

  it("are not ticked until the person ticks them", () => {
    const draw = (ticked: string[]) =>
      wrap(
        createElement(NamesOffer, {
          ...{ names: ["Nord", "Tímár"], ticked, disabled: false, onTick: () => {} },
        }),
      );
    expect(draw([])).not.toContain("checked");
    expect(draw(["Nord"]).match(/checked/g)).toHaveLength(1);
  });
});
