// TASKS-TEDI 100 as drawn: the field for an answer of one's own stands under
// the tiles of every choice, and under nothing else; Next comes with an answer
// opened to change that is already in the person's words.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import type { ChangeCard, EntityField, IntakeQuestion } from "@/lib/intake/types";
import type { NearestShown } from "@/lib/intake/nearest-view";
import { SubField } from "./controls/EntityList";
import { OwnOffer } from "./controls/OwnAnswer";
import { NearestLine } from "./Nearest";
import { QuestionCard } from "./QuestionCard";
import { listedKey } from "./understand";

const OWN = en.intake.own.placeholder;
const question = (over: Partial<IntakeQuestion>): IntakeQuestion =>
  ({
    id: "q",
    section: "identity",
    writes_to: "x.y",
    prompt: "Who pays for shipping?",
    help: null,
    options: [
      { code: "customer_pays", label: "Customer pays" },
      { code: "business_pays", label: "Business pays" },
    ],
    allow_unknown: true,
    own_words: true,
    currency: "EUR",
    ...over,
  }) as IntakeQuestion;
const wrap = (child: React.ReactElement) =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale: "en", messages: en, children: child }),
  );
const card = (over: Partial<IntakeQuestion>, now?: ChangeCard["now"]) =>
  wrap(
    createElement(QuestionCard, {
      question: question(over),
      leaving: false,
      serverError: null,
      onAnswer: () => {},
      onEntityRows: () => {},
      onClearError: () => {},
      ...(now ? { now } : {}),
    } as never),
  );
const NEXT = `>${en.intake.question.next}</button>`;

describe("the field for an answer of one's own", () => {
  it("is under a yes or no, one choice and several, before 'Not sure'", () => {
    for (const input_type of ["boolean", "single_select", "multi_select"] as const) {
      const out = card({ input_type });
      expect(out, input_type).toContain(`placeholder="${OWN}"`);
      expect(out.indexOf(OWN), input_type).toBeLessThan(out.indexOf(en.intake.question.unknown));
    }
    // A single choice answers by its tile: Next waits for words.
    expect(card({ input_type: "single_select" })).not.toContain(NEXT);
  });

  it("isn't under a question that has a box already", () => {
    for (const input_type of ["text", "number", "money", "date"] as const) {
      expect(card({ input_type, options: [] }), input_type).not.toContain(OWN);
    }
  });

  it("holds the words again when the answer is opened, with no tile pressed", () => {
    const out = card(
      { input_type: "single_select" },
      { kind: "value", wire: { code: "other", label_raw: "free by bike" }, estimate: false },
    );
    expect(out).toContain('value="free by bike"');
    expect(out).not.toContain('aria-pressed="true"');
    expect(out).toContain(NEXT);
  });
});

describe("a tile that seems to say the same (TASKS-TEDI 152)", () => {
  const offer = (whole: boolean, onKeep: (() => void) | null) =>
    wrap(
      createElement(OwnOffer, {
        read: { words: "it's free", codes: ["business_pays"], value: "Business pays", whole },
        onTake: () => {},
        onKeep,
      }),
    );
  it("is asked about, with a way to take it and a way to keep the words", () => {
    const out = offer(true, () => {});
    expect(out).toContain("Do you mean “Business pays”?");
    expect(out).toContain(`>${en.intake.own.take}</button>`);
    expect(out).toContain(`>${en.intake.own.keep}</button>`);
    expect(offer(false, () => {})).toContain("Do you also mean “Business pays”?");
  });
  it("has no way to keep the words where only an option can be the answer", () => {
    expect(offer(true, null)).toContain(`>${en.intake.own.take}</button>`);
    expect(offer(true, null)).not.toContain(en.intake.own.keep);
  });
});

describe("why it has to be one of the options", () => {
  const closest = (decidesNext: boolean) =>
    wrap(
      createElement(OwnOffer, {
        read: {
          ...{ words: "a visit", codes: [], value: "", whole: false },
          closest: [{ code: "service", label: "Service" }],
        },
        ...{ decidesNext, onTake: () => {}, onKeep: null },
      }),
    );
  it("is what I ask next only where that depends on it, and the figures otherwise", () => {
    expect(closest(true)).toContain("what I ask next depends on it");
    expect(closest(false)).toContain("the figures depend on it");
    expect(closest(false)).not.toContain("ask next");
    expect(listedKey("notListed", true)).toBe("own.notListed");
    expect(listedKey("notListed", false)).toBe("own.notListedFigures");
  });
});

describe("what own words are closest to (data-model §3.4)", () => {
  const near = (basis: NearestShown["basis"], over: object = {}) =>
    wrap(
      createElement(NearestLine, {
        nearest: {
          ...{ key: "identity.business_type", words: "mobile dog grooming", codes: ["salon"] },
          ...{ text: "Salon and beauty", basis },
        },
        ...over,
      }),
    );
  const { nearestYes, nearestChange, nearestNo } = en.intake.own;
  it("is named as that, with a yes, a change and a no", () => {
    const out = near("nearest");
    expect(out).toContain("Closest on the list: Salon and beauty");
    for (const way of [nearestYes, nearestChange, nearestNo]) {
      expect(out, way).toContain(`>${way}</button>`);
    }
    expect(out).not.toContain("mobile dog grooming");
    expect(near("nearest", { showWords: true })).toContain("Your words: mobile dog grooming.");
  });
  it("asks for no yes once it was given, and for nothing where it is only read", () => {
    expect(near("confirmed")).not.toContain(nearestYes);
    expect(near("confirmed")).toContain(`>${nearestNo}</button>`);
    expect(near("nearest", { readOnly: true })).not.toContain("<button");
  });
});

describe("own words with nothing chosen beside them", () => {
  const { nearestYes, nearestNo, nearestOpen, nearestChoose } = en.intake.own;
  const open = (over: object = {}) =>
    wrap(
      createElement(NearestLine, {
        nearest: { key: "legal.entity_type", words: "KATA", codes: [], text: "", basis: "open" },
        ...over,
      }),
    );
  it("say so and offer the list, with nothing to say yes or no to", () => {
    expect(open()).toContain(nearestOpen);
    expect(open()).toContain(`>${nearestChoose}</button>`);
    for (const way of [nearestYes, nearestNo]) expect(open(), way).not.toContain(`>${way}<`);
  });
  it("say nothing where the list can't be opened", () => {
    expect(open({ readOnly: true })).toBe("");
  });
});

describe("a row's list", () => {
  const row = (over: Partial<EntityField>, value = "") =>
    wrap(
      createElement(SubField, {
        questionId: "5.1",
        field: {
          ...{ key: "cadence", prompt: "How often?", input_type: "single_select", currency: "EUR" },
          options: [{ code: "monthly", label: "Monthly" }],
          own_words: true,
          ...over,
        } as unknown as EntityField,
        value,
        onChange: () => {},
        onEnter: () => {},
        onEstimate: () => {},
      }),
    );
  it("ends with a way to type one's own answer, where the field can hold it", () => {
    expect(row({})).toContain(`>${en.intake.own.choose}</option>`);
    expect(row({})).not.toContain("<input");
    expect(row({}, "\u0000kept:now and then")).toContain('value="now and then"');
    expect(row({ own_words: undefined as never })).not.toContain(en.intake.own.choose);
  });
});
