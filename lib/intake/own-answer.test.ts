// TASKS-TEDI 100: what plain code makes of words typed under a choice, and
// which choices can hold words of the person's own. No database, no model.

import { describe, expect, it } from "vitest";
import { MAX_OWN_WORDS, ownWordsIn, tidyWords } from "../core/enum-value";
import type { InputSpec } from "../interviewer/harness/answers";
import { coerceParsedValue } from "../parser/coerce";
import { valueSaysUnknown } from "./basis";
import { closedLists, decidesNext, takesOwnWords } from "./closed-lists";
import {
  UNSURE,
  afterReading,
  namedOptions,
  ownAnswer,
  ownOption,
  ownOptionWords,
  ownStep,
  ownWordsAmong,
  plainly,
  saidWith,
  saysAnything,
  unknownOption,
  unsureOffer,
} from "./own-answer";
import { saysLookItUp } from "./said-words";
import bank from "../../specs/question-bank-v1.json";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";

const PAYS = [
  { code: "customer_pays", label: "Customer pays" },
  { code: "business_pays", label: "Business pays" },
  { code: "free_over_threshold", label: "Free over a set order value" },
];
const YES_NO = [
  { code: "yes", label: "Yes" },
  { code: "no", label: "No" },
];
const ONE: InputSpec = { type: "single_select", vocabulary_id: "shipping_payer" };
const MANY: InputSpec = { type: "multi_select", vocabulary_id: "sells_type" };
const CODES = PAYS.map((o) => o.code);

describe("words that are an option already", () => {
  it("match its label however they are written, and never its code or a part of it", () => {
    expect(namedOptions("single_select", " business PAYS. ", PAYS)).toEqual(["business_pays"]);
    expect(namedOptions("single_select", "business_pays_x", PAYS)).toBeNull();
    expect(namedOptions("single_select", "it's free", PAYS)).toBeNull();
    expect(namedOptions("single_select", "", PAYS)).toBeNull();
  });

  it("are a yes or a no in all seven languages, on a yes/no question only", () => {
    for (const yes of ["yes", "Igen!", "ja", "Sí", "oui", "да", "是的"]) {
      expect(namedOptions("boolean", yes, YES_NO), yes).toEqual(["yes"]);
    }
    for (const no of ["no", "nem", "Nein", "non", "нет", "没有"]) {
      expect(namedOptions("boolean", no, YES_NO), no).toEqual(["no"]);
    }
    expect(namedOptions("boolean", "sometimes", YES_NO)).toBeNull();
    expect(
      namedOptions("single_select", "igen", [{ code: "yes", label: "It is open" }]),
    ).toBeNull();
  });

  it("are several, where several can be picked and each part is one", () => {
    expect(namedOptions("multi_select", "customer pays, Business pays", PAYS)).toEqual([
      "customer_pays",
      "business_pays",
    ]);
    expect(namedOptions("multi_select", "customer pays, by bike", PAYS)).toBeNull();
    expect(namedOptions("single_select", "customer pays, business pays", PAYS)).toBeNull();
  });

  it("'not sure' goes first, and words with nothing in them say nothing", () => {
    expect(plainly("single_select", "nem tudom", PAYS)).toEqual({ kind: "unknown" });
    expect(plainly("single_select", "it's free", PAYS)).toBeNull();
    expect(saysAnything("???")).toBe(false);
    expect(saysAnything("免费")).toBe(true);
    expect(unknownOption([...PAYS, { code: "unsure", label: "Unsure" }])).toBe("unsure");
    expect(unknownOption(PAYS)).toBeNull();
  });
});

describe("which choices can hold own words", () => {
  it("a list of ours can, and one of the person's own things; a yes or no and an offer's kind can't", () => {
    expect(takesOwnWords(ONE)).toBe(true);
    expect(takesOwnWords(MANY)).toBe(true);
    expect(takesOwnWords({ type: "boolean" })).toBe(false);
    expect(takesOwnWords({ type: "single_select", vocabulary_id: "__offers__" })).toBe(true);
    expect(takesOwnWords({ type: "single_select", vocabulary_id: "offer_kind" })).toBe(false);
    expect(takesOwnWords({ type: "text" })).toBe(false);
  });

  it("a list whose codes decide what is asked next can't, unless it has an 'Other' of its own", () => {
    const list = (writes_to: string) => {
      const q = bank.questions.find((x) => x.writes_to === writes_to)!;
      return takesOwnWords(q.input as InputSpec);
    };
    for (const field of [
      ...["revenue.generates_revenue", "identity.stage", "operations.status", "presence.type"],
      ...["offers.physical.holds_inventory", "marketing.advertising_status"],
      "customers.marketing_consent_status",
    ]) {
      expect(list(field), field).toBe(false);
    }
    for (const field of [
      ...["fulfilment.shipping_paid_by", "identity.sells", "identity.business_type"],
      ...["revenue.trend", "goals.growth_blocker"],
    ]) {
      expect(list(field), field).toBe(true);
    }
  });

  it("is read from the conditions themselves, however deep they stand", () => {
    const made = (condition: unknown, codes = ["a", "b"]) =>
      closedLists({
        vocabularies: { l: codes },
        questions: [
          { writes_to: "x.y", input: { type: "single_select", vocabulary_id: "l" } },
          { writes_to: "x.z", input: { type: "text" }, condition },
        ],
      }).has("l");
    const is = (value: string) => ({ op: "eq", field: "x.y", value });
    expect(made({ op: "and", terms: [{ op: "not", term: is("a") }] })).toBe(true);
    expect(made(is("a"), ["a", "other"])).toBe(false);
    expect(made(is("other"))).toBe(false);
    expect(made({ op: "answered", field: "x.y" })).toBe(false);
    expect(made(null)).toBe(false);
  });
});

describe("own words on their way in", () => {
  const take = (spec: InputSpec, wire: unknown) => coerceParsedValue(spec, wire, CODES, "EUR");

  it("are kept as typed, on one line, beside the ticked codes", () => {
    expect(take(ONE, ownAnswer("  it's free\n to all "))).toEqual({
      ok: true,
      value: { code: "other", label_raw: "it's free to all" },
    });
    expect(take(MANY, ["customer_pays", ownAnswer("by bike")])).toEqual({
      ok: true,
      value: [{ code: "customer_pays" }, { code: "other", label_raw: "by bike" }],
    });
  });

  it("with 'other' ticked too are the words alone; ticked with none it stays", () => {
    const codes = ["customer_pays", "other"];
    const said = (wire: unknown) => coerceParsedValue(MANY, wire, codes, "EUR");
    expect(said(["customer_pays", "other", ownAnswer("by bike")])).toEqual({
      ok: true,
      value: [{ code: "customer_pays" }, { code: "other", label_raw: "by bike" }],
    });
    expect(said(["customer_pays", "other"])).toEqual({
      ok: true,
      value: [{ code: "customer_pays" }, { code: "other" }],
    });
  });

  it("lose what they were read as nearest to: that is kept beside the answer, never in it", () => {
    const nearest = { codes: ["customer_pays"], near: "loosely" };
    expect(take(ONE, { ...ownAnswer("by bike"), nearest })).toEqual({
      ok: true,
      value: { code: "other", label_raw: "by bike" },
    });
  });

  it("are kept beside the person's own things, and refused when empty and when too long", () => {
    const records: InputSpec = { type: "single_select", vocabulary_id: "__offers__" };
    expect(take(records, ownAnswer("the gift sets"))).toMatchObject({
      value: { code: "other", label_raw: "the gift sets" },
    });
    expect(take(ONE, ownAnswer("?!"))).toMatchObject({ code: "expected_text" });
    expect(take(ONE, ownAnswer("a".repeat(MAX_OWN_WORDS)))).toMatchObject({ ok: true });
    expect(take(ONE, ownAnswer("a".repeat(MAX_OWN_WORDS + 1)))).toMatchObject({
      code: "words_too_long",
      values: { limit: MAX_OWN_WORDS },
    });
  });

  it("that were kept before the limit are no reason to refuse another tick, and new long ones are", () => {
    const several: InputSpec = { ...ONE, type: "multi_select" };
    const long = "we also ".repeat(30).trim();
    const again = (words: string) =>
      coerceParsedValue(several, [CODES[0]!, ownAnswer(words)], CODES, "EUR", [`${long}\n`]);
    expect(again(long)).toMatchObject({ ok: true });
    expect(again(`${long} more`)).toMatchObject({ code: "words_too_long" });
  });

  it("a code that isn't on the list is still refused, with or without words", () => {
    expect(take(ONE, "other")).toMatchObject({ code: "unknown_option" });
    expect(take(ONE, { code: "nonsense", label_raw: "x" })).toMatchObject({
      code: "unknown_option",
    });
    expect(take(MANY, [{ code: "customer_pays" }])).toMatchObject({ code: "unknown_option" });
  });

  it("'not sure' in them is not known, never an answer (rule 5)", () => {
    expect(valueSaysUnknown("single_select", ownAnswer("I don't know"))).toBe(true);
    expect(valueSaysUnknown("multi_select", [ownAnswer("nem tudom")])).toBe(true);
    expect(valueSaysUnknown("single_select", ownAnswer("it's free"))).toBe(false);
    expect(
      valueSaysUnknown("multi_select", [{ code: "customer_pays" }, ownAnswer("not sure")]),
    ).toBe(false);
  });
});

describe("own words on their way out", () => {
  it("are found in a choice, and a code has none", () => {
    expect(ownWordsIn(ownAnswer("it's free"))).toBe("it's free");
    expect(ownWordsIn({ code: "other" })).toBeNull();
    expect(ownWordsIn({ code: "mixed", label_raw: "x" })).toBeNull();
    expect(ownWordsAmong([{ code: "mixed" }, ownAnswer("by bike")])).toBe("by bike");
    expect(ownWordsAmong("by bike")).toBeNull();
  });
  it("carry nothing invisible that could turn or hide the text around them", () => {
    expect(tidyWords("free\u202e to\u200b\tall\u0000")).toBe("free to all");
    expect(tidyWords(" \n ")).toBe("");
  });
});

describe("what Next does with typed words", () => {
  const one = (text: string, over = {}) => ({
    ...{ type: "single_select", text, offered: PAYS, picked: [], takesUnknown: true },
    ...{ ownWords: true, canLookUp: true, decidesNext: false, ...over },
  });
  const many = (text: string, picked: string[]) => one(text, { type: "multi_select", picked });
  const FREE = { words: "it's free", codes: ["business_pays"], whole: true };

  it("records an option named outright, and has the reader look at anything else", () => {
    expect(ownStep(one("Business pays"), null)).toEqual({
      do: "send",
      codes: ["business_pays"],
      words: null,
    });
    expect(ownStep(one(" it's  free "), null)).toEqual({ do: "read", words: "it's free" });
    expect(ownStep(one("?!"), null)).toEqual({ do: "empty" });
    const long = "a ".repeat(MAX_OWN_WORDS).trim();
    expect(ownStep(one(long), null)).toEqual({ do: "too_long" });
    // Left as they were, on however many lines they stood.
    expect(ownStep(one(long), null, long.replace(" ", "\n"))).toMatchObject({ do: "send" });
  });

  it("an option that was read is only offered; Next records the words, never the option", () => {
    expect(afterReading(one("it's free"), "options")).toEqual({ do: "offer" });
    expect(ownStep(one("it's free"), FREE)).toEqual({ do: "send", codes: [], words: "it's free" });
    // Other words since: they are read anew.
    const changed = one("it's free on Sundays", { picked: [] });
    expect(ownStep(changed, FREE)).toEqual({ do: "read", words: "it's free on Sundays" });
  });

  it("several: the ticks are the person's own, and the words stay beside them", () => {
    const ticked = ["customer_pays", "business_pays"];
    expect(ownStep(many("it's free", ticked), FREE)).toEqual({
      do: "send",
      codes: ticked,
      words: "it's free",
    });
    expect(afterReading(many("it's free", ticked), "ticked")).toEqual({
      do: "send",
      codes: ticked,
      words: "it's free",
    });
    expect(ownStep(many("it's free", ["customer_pays"]), FREE)).toEqual({
      do: "send",
      codes: ["customer_pays"],
      words: "it's free",
    });
  });

  it("no option fits: the words are the answer, where one can hold them", () => {
    expect(afterReading(one("by bike"), "nothing")).toEqual({
      do: "send",
      codes: [],
      words: "by bike",
    });
    expect(afterReading(many("by bike", ["customer_pays"]), "nothing")).toEqual({
      do: "send",
      codes: ["customer_pays"],
      words: "by bike",
    });
    const yesNo = one("sometimes", { type: "boolean", offered: YES_NO, ownWords: false });
    expect(afterReading(yesNo, "nothing")).toEqual({ do: "not_yes_or_no" });
    expect(afterReading(one("the cup", { ownWords: false }), "nothing")).toEqual({
      do: "not_listed",
    });
  });

  it("words that couldn't be read are kept only on the next press, and read again where they can't be", () => {
    const unread = { words: "by bike", codes: [], whole: false };
    expect(afterReading(one("by bike"), "unread")).toEqual({ do: "unread", keeps: true });
    expect(ownStep(one("by bike"), unread)).toEqual({ do: "send", codes: [], words: "by bike" });
    expect(ownStep(many("by bike", ["customer_pays"]), unread)).toEqual({
      do: "send",
      codes: ["customer_pays"],
      words: "by bike",
    });
    // A closed list keeps nothing: it says so, and asks again.
    const closed = one("by bike", { ownWords: false });
    expect(afterReading(closed, "unread")).toEqual({ do: "unread", keeps: false });
    expect(ownStep(closed, null, "by bike")).toEqual({ do: "read", words: "by bike" });
  });

  it("a closed list never sends words, nor an option nobody pressed", () => {
    const closed = one("it's free", { type: "multi_select", ownWords: false });
    expect(ownStep(closed, FREE)).toEqual({ do: "take_or_choose" });
    const yes = { words: "every day", codes: ["yes"] };
    expect(ownStep(one("every day", { type: "boolean", ownWords: false }), yes)).toEqual({
      do: "take_or_choose",
    });
    const pressed = { ...closed, picked: ["business_pays"] };
    const send = { do: "send", codes: ["business_pays"], words: null };
    expect(ownStep(pressed, FREE)).toEqual(send);
    expect(afterReading(pressed, "ticked")).toEqual(send);
  });

  it("'look it up yourself' is the hand-over to Lex, never an answer", () => {
    for (const m of [de, en, es, fr, hu, ru, zh]) {
      expect(ownStep(one(m.intake.question.lookUp), null)).toEqual({ do: "look_up" });
    }
    for (const said of ["Check it yourself!", "you look it up", "can you look it up please"]) {
      expect(ownStep(one(said), null), said).toEqual({ do: "look_up" });
    }
    expect(ownStep(one("look it up", { canLookUp: false }), null)).toEqual({ do: "not_listed" });
    for (const said of ["Lex", "customers look it up in the shop", "a flexible plan", ""]) {
      expect(saysLookItUp(said), said).toBe(false);
    }
  });

  it("'not sure' is that answer, the list's own 'unsure', or nothing beside ticks", () => {
    expect(ownStep(one("not sure"), null)).toEqual({ do: "unknown" });
    const listed = [...PAYS, { code: "unsure", label: "I can't tell" }];
    expect(ownStep(one("not sure", { takesUnknown: false, offered: listed }), null)).toEqual({
      do: "send",
      codes: ["unsure"],
      words: null,
    });
    expect(ownStep(one("not sure", { takesUnknown: false }), null)).toEqual({ do: "empty" });
    expect(ownStep(many("not sure", ["customer_pays"]), null)).toEqual({
      do: "send",
      codes: ["customer_pays"],
      words: null,
    });
  });

  it("words read as not knowing are offered as 'not sure', and Next keeps them (TASKS-TEDI 152)", () => {
    const said = "ask my husband";
    expect(unsureOffer(one(said), "Not sure")).toEqual({ code: UNSURE, label: "Not sure" });
    const listed = [...PAYS, { code: "unsure", label: "I can't tell" }];
    const own = one(said, { takesUnknown: false, offered: listed });
    expect(unsureOffer(own, "Not sure")?.code).toBe("unsure");
    // Beside ticks, or where it isn't taken, there is nothing to offer.
    expect(unsureOffer(many(said, ["customer_pays"]), "Not sure")).toBeNull();
    expect(unsureOffer(one(said, { takesUnknown: false }), "Not sure")).toBeNull();
    const read = { words: said, codes: [UNSURE] };
    expect(ownStep(one(said), read)).toEqual({ do: "send", codes: [], words: said });
    expect(ownStep(one(said, { type: "boolean", ownWords: false }), read)).toEqual({
      do: "take_or_choose",
    });
  });

  it("where an option decides what is asked next, Next on an offer asks which it is", () => {
    const read = { words: "it's free", codes: ["business_pays"] };
    const deciding = one("it's free", { decidesNext: true });
    expect(ownStep(deciding, read)).toEqual({ do: "take_or_keep" });
    // Taken already, or nothing was offered: the words are saved.
    const ticked = { ...deciding, type: "multi_select", picked: ["business_pays"] };
    expect(ownStep(ticked, read)).toMatchObject({ do: "send", words: "it's free" });
    expect(ownStep(deciding, { ...read, codes: [] })).toMatchObject({ do: "send" });
    for (const field of ["identity.sells", "legal.entity_type"]) {
      expect(decidesNext(field), field).toBe(true);
    }
    // "Other" alone is compared: its words answer the question it brings.
    for (const field of ["fulfilment.shipping_paid_by", "identity.business_type"]) {
      expect(decidesNext(field), field).toBe(false);
    }
  });

  it("an answer opened to change and left alone is not read again", () => {
    expect(ownStep(one("by bike"), null, "by bike")).toEqual({
      do: "send",
      codes: [],
      words: "by bike",
    });
    expect(ownStep(one("by boat"), null, "by bike")).toEqual({ do: "read", words: "by boat" });
  });
});

describe("words typed under another choice, offered here", () => {
  const typed = ownOption("handmade candles");
  const take = (wire: unknown, codes = [...CODES, typed.code]) =>
    coerceParsedValue(ONE, wire, codes, "EUR");
  it("are those words once taken, and an option's code stays the option", () => {
    expect(ownOptionWords(typed.code)).toBe("handmade candles");
    expect(take(typed.code)).toEqual({ ok: true, value: ownAnswer("handmade candles") });
    expect(ownOptionWords("customer_pays")).toBeNull();
    expect(take("customer_pays")).toEqual({ ok: true, value: { code: "customer_pays" } });
  });
});

describe("words beside an option that can't hold them", () => {
  it("are kept with it when they say more than an option does", () => {
    expect(saidWith("boolean", "only in summer", YES_NO, false)).toBe("only in summer");
  });
  it("are not where they are the answer, an option, or nothing", () => {
    expect(saidWith("single_select", "only in summer", PAYS, true)).toBeNull();
    expect(saidWith("boolean", "Yes", YES_NO, false)).toBeNull();
    expect(saidWith("boolean", " ?! ", YES_NO, false)).toBeNull();
  });
});

describe("a list that only picks", () => {
  const closed = {
    ...{ type: "single_select", text: "we did until the move", offered: PAYS, picked: [] },
    ...{ takesUnknown: true, ownWords: false },
  } as unknown as Parameters<typeof afterReading>[0];
  it("offers what is closest, and says so when nothing is", () => {
    expect(afterReading(closed, "closest")).toEqual({ do: "offer" });
    expect(afterReading(closed, "nothing")).toEqual({ do: "not_listed" });
  });
});
