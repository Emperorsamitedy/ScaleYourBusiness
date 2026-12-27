// The interview with Lex: how a question is answered in the conversation,
// and what goes back to the interview's own endpoint (interview-model.ts).

import { describe, expect, it } from "vitest";
import { gapCell } from "../../lib/intake/basis";
import type { EntityField, IntakeQuestion } from "../../lib/intake/types";
import {
  ROWS_MAX,
  anotherRow,
  askAgain,
  answerKind,
  asksForInterview,
  choicesOf,
  exchangeOf,
  fieldAnswered,
  fieldKind,
  interviewAsked,
  openingRead,
  rowDetail,
  rowGaps,
  rowWords,
  rowsPlan,
  startRows,
  typedAnswer,
  withOwnWords,
  withoutNewRow,
  withoutRow,
  withoutTakenBack,
} from "./interview-model";

const q = (input_type: IntakeQuestion["input_type"], options: [string, string][] = []) => ({
  input_type,
  options: options.map(([code, label]) => ({ code, label })),
});
/** A field left out on purpose ("Leave this out"). */
const LEFT = gapCell("skipped");
const WORDS = { yes: "Yes", no: "No" };

describe("the interview an address asks for", () => {
  const asked = (search: string) => interviewAsked(Object.fromEntries(new URLSearchParams(search)));
  const opens = (search: string) => {
    const start = asked(search);
    return start && openingRead(start);
  };

  it("begins at a named question, or goes back through what is open, or carries that on", () => {
    expect(opens("?interview=1&ask=8.1h")).toBe("/api/intake?ask=8.1h");
    expect(opens("?interview=1&again=start")).toBe("/api/intake?again=start");
    expect(opens("?interview=1&again=2026-12-26T08:00:00.000Z")).toBe(
      "/api/intake?again=2026-12-26T08%3A00%3A00.000Z",
    );
  });

  it("asks in the usual order when nothing is named, and not at all without interview=1", () => {
    expect(asked("?interview=1&ask=")).toEqual({ ask: null, again: null });
    expect(opens("?interview=1")).toBeNull();
    expect(asked("?again=start")).toBeNull();
    expect(interviewAsked({ interview: ["1", "2"], ask: undefined })).toEqual({
      ask: null,
      again: null,
    });
  });
});

describe("how a question is answered in the conversation", () => {
  it("presses for a choice, picks for several, types for the rest", () => {
    expect(answerKind(q("single_select"))).toBe("choice");
    expect(answerKind(q("boolean"))).toBe("choice");
    expect(answerKind(q("multi_select"))).toBe("many");
    expect(answerKind(q("text"))).toBe("words");
    expect(answerKind(q("long_text"))).toBe("words");
    expect(answerKind(q("number"))).toBe("figure");
    expect(answerKind(q("money"))).toBe("amount");
  });

  it("types a date, builds a table row by row, and takes files", () => {
    expect(answerKind(q("date"))).toBe("date");
    expect(answerKind(q("entity_list"))).toBe("rows");
    expect(answerKind(q("file"))).toBe("file");
  });

  it("gives the way to the form only for a kind it does not know", () => {
    expect(answerKind({ input_type: "signature" as IntakeQuestion["input_type"] })).toBe("form");
  });
});

describe("a date typed in the conversation (TASKS-TEDI 43)", () => {
  const box = { currency: null, locale: "en" as const, today: "2026-12-25" };
  it("goes back as precisely as it was typed", () => {
    const wire = (raw: string) => {
      const r = typedAnswer("date", raw, box);
      return r.ok && r.action.kind === "value" ? r.action.wire : null;
    };
    expect(wire("2021-03")).toBe("2021-03");
    expect(wire("today")).toBe("2026-12-25");
    expect(wire("2026 december")).toBe("2026-12");
    expect(wire(" dec 23 ")).toBe("2026-12-23");
  });

  it("names the other dates it could be, so they are shown before it is sent", () => {
    expect(typedAnswer("date", "12/24", box)).toEqual({
      ok: true,
      action: { kind: "value", wire: "2024-12" },
      others: ["2026-12-24"],
    });
    expect(typedAnswer("date", "03/04/2026", box)).toMatchObject({ others: ["2026-03-04"] });
    // One reading only: sent on the first press.
    expect(typedAnswer("date", "2021-03", box)).toEqual({
      ok: true,
      action: { kind: "value", wire: "2021-03" },
    });
    expect(typedAnswer("date", "12/24", { ...box, precision: "day" })).toEqual({
      ok: true,
      action: { kind: "value", wire: "2026-12-24" },
    });
  });

  it("says when it can't be read, needs the day, or is a 'not sure'", () => {
    expect(typedAnswer("date", "a while back", box)).toEqual({ ok: false, reason: "unreadable" });
    expect(typedAnswer("date", "2026 december", { ...box, precision: "day" })).toEqual({
      ok: false,
      reason: "needs_day",
    });
    expect(typedAnswer("date", "I don't know", box)).toEqual({ ok: false, reason: "unknown" });
    expect(typedAnswer("date", "  ", box)).toEqual({ ok: false, reason: "empty" });
  });
});

describe("zero and 'not sure', typed (TASKS-TEDI 41, 44)", () => {
  it("reads a zero said in words as 0", () => {
    expect(typedAnswer("figure", "none yet")).toEqual({
      ok: true,
      action: { kind: "value", wire: 0 },
    });
    expect(typedAnswer("amount", "ingyenes", { currency: "HUF", locale: "hu-HU" })).toEqual({
      ok: true,
      action: { kind: "value", wire: { amount_major: 0 } },
    });
  });

  it("keeps 'not sure' an unknown and 'n/a' unread: neither is zero", () => {
    expect(typedAnswer("amount", "Not sure")).toEqual({ ok: false, reason: "unknown" });
    expect(typedAnswer("figure", "n/a")).toEqual({ ok: false, reason: "unreadable" });
    // "450k" is not 450: it goes to the reader, never recorded without its letter.
    expect(typedAnswer("amount", "450k")).toEqual({ ok: false, reason: "unreadable" });
  });
});

describe("the buttons of a question", () => {
  it("are its options, each sending its own code", () => {
    expect(
      choicesOf(
        q("single_select", [
          ["retail", "Retail shop"],
          ["cafe", "Café"],
        ]),
        WORDS,
      ),
    ).toEqual([
      { id: "retail", label: "Retail shop", wire: "retail" },
      { id: "cafe", label: "Café", wire: "cafe" },
    ]);
  });

  it("are Yes and No for a yes-or-no question, sending true and false", () => {
    expect(choicesOf(q("boolean"), WORDS)).toEqual([
      { id: "yes", label: "Yes", wire: true },
      { id: "no", label: "No", wire: false },
    ]);
  });
});

describe("a typed answer", () => {
  it("is the words as typed, trimmed", () => {
    expect(typedAnswer("words", "  Harbour Lane Bakery ")).toEqual({
      ok: true,
      action: { kind: "value", wire: "Harbour Lane Bakery" },
    });
  });

  it("is a number for a figure, however the person writes it", () => {
    expect(typedAnswer("figure", "12")).toEqual({ ok: true, action: { kind: "value", wire: 12 } });
    expect(typedAnswer("figure", "12,5")).toEqual({
      ok: true,
      action: { kind: "value", wire: 12.5 },
    });
    expect(typedAnswer("figure", "1 234")).toEqual({
      ok: true,
      action: { kind: "value", wire: 1234 },
    });
  });

  it("is a decimal amount for money: the server turns it into minor units (rule 1)", () => {
    expect(typedAnswer("amount", "1,234.50")).toEqual({
      ok: true,
      action: { kind: "value", wire: { amount_major: 1234.5 } },
    });
    expect(typedAnswer("amount", "34")).toEqual({
      ok: true,
      action: { kind: "value", wire: { amount_major: 34 } },
    });
  });

  it("is never guessed: nothing typed, not a number, or a figure that reads two ways", () => {
    expect(typedAnswer("words", "   ")).toEqual({ ok: false, reason: "empty" });
    expect(typedAnswer("figure", "")).toEqual({ ok: false, reason: "empty" });
    expect(typedAnswer("figure", "about twelve")).toEqual({ ok: false, reason: "unreadable" });
    // Twelve hundred, or one point two?
    expect(typedAnswer("amount", "1.200")).toEqual({ ok: false, reason: "unclear" });
    expect(typedAnswer("figure", "12,000")).toEqual({ ok: false, reason: "unclear" });
    // A kind that is not typed at all.
    expect(typedAnswer("choice", "yes")).toEqual({ ok: false, reason: "unreadable" });
  });
});

describe("options picked, and the person's own words (TASKS-TEDI 100)", () => {
  const two = choicesOf(
    q("multi_select", [
      ["a", "Post"],
      ["c", "Courier"],
    ]),
    WORDS,
  );
  const own = { code: "other", label_raw: "by bike" };
  it("go back as their codes, the own words among them, and are said as they stand", () => {
    expect(withOwnWords(true, two, ["a", "c"], null)).toEqual({
      wire: ["a", "c"],
      said: "Post, Courier",
    });
    expect(withOwnWords(true, two, ["a"], "by bike")).toEqual({
      wire: ["a", own],
      said: "Post, by bike",
    });
  });
  it("own words stand in place of the one option; a yes is sent as true, not as its id", () => {
    expect(withOwnWords(false, two, ["a"], "by bike")).toEqual({ wire: own, said: "by bike" });
    expect(withOwnWords(false, choicesOf(q("boolean"), WORDS), ["yes"], null)).toEqual({
      wire: true,
      said: "Yes",
    });
  });
  it("a row says them as typed, never as a code", () => {
    const fields = [
      { key: "how", input_type: "single_select", options: [{ code: "other", label: "Other" }] },
    ] as unknown as EntityField[];
    const say = { yes: "Yes", no: "No", money: String, figure: String };
    expect(rowWords(fields, { how: own }, say)).toEqual(["by bike"]);
    expect(rowWords(fields, { how: "other" }, say)).toEqual(["Other"]);
  });
});

describe("what was asked and answered, kept beside the interview (TASKS-TEDI 46)", () => {
  const table = { id: "5.1", prompt: "Costs", answer: "Rent", answered: true, n: 1 };
  const row_field = { question_id: "5.1", field: "amount" };
  const amount = { id: "costs.x.amount", prompt: "Rent · Amount", row_field };
  it("a row's field stays tied to its table once answered, and goes with it", () => {
    const field = { ...exchangeOf(amount, "500", true), n: 2 };
    expect(field.of).toBe("5.1");
    const other = { ...exchangeOf({ id: "1.1", prompt: "Name" }, "Kiln", true), n: 3 };
    expect(withoutTakenBack([table, field, other], table)).toEqual([other]);
  });
  it("taking back one field leaves its table", () => {
    const field = { ...exchangeOf(amount, "500", true), n: 2 };
    expect(withoutTakenBack([table, field], field)).toEqual([table]);
  });
});

describe("“not sure” typed in a text box", () => {
  const box = { currency: null, locale: "en" as const, takesUnknown: true };
  it("is that answer where the box takes it", () => {
    expect(typedAnswer("words", "not sure", box)).toEqual({ ok: false, reason: "unknown" });
  });
  it("is plain words for a row's first field, and in a longer sentence", () => {
    const said = (wire: string) => ({ ok: true, action: { kind: "value", wire } });
    expect(typedAnswer("words", "Unknown")).toEqual(said("Unknown"));
    expect(typedAnswer("words", "Not sure, 30 days", box)).toEqual(said("Not sure, 30 days"));
  });
});

// A table of rows (what the business sells, its suppliers), built in the
// conversation: one row at a time, one field of it at a time.
describe("a table built in the conversation", () => {
  const field = (
    key: string,
    input_type: EntityField["input_type"],
    priority: EntityField["priority"] = "core",
    options: [string, string][] = [],
  ): EntityField => ({
    key,
    prompt: key,
    input_type,
    priority,
    currency: "EUR",
    options: options.map(([code, label]) => ({ code, label })),
  });
  const FIELDS = [
    field("name", "text"),
    field("price", "money"),
    field("kind", "single_select", "important", [
      ["good", "A product"],
      ["service", "A service"],
    ]),
    field("photo", "file", "optional"),
    field("since", "date", "optional"),
  ];
  const plan = rowsPlan(FIELDS)!;
  const SAY = {
    yes: "Yes",
    no: "No",
    money: (major: number, currency: string) => `${currency} ${major.toFixed(2)}`,
    figure: (n: number) => String(n),
  };

  it("asks the first field and the other core ones for every row, the rest only as detail", () => {
    expect(plan.anchor.key).toBe("name");
    expect(plan.core.map((f) => f.key)).toEqual(["name", "price"]);
    // A file inside a row is not asked; a date in a row is typed, as on the form.
    expect(plan.rest.map((f) => f.key)).toEqual(["kind", "since"]);
    expect(fieldKind(FIELDS[4]!)).toBe("words");
    expect(fieldKind(FIELDS[3]!)).toBeNull();
  });

  it("makes the first askable field the one a row needs when the bank marks none as core", () => {
    const loose = rowsPlan([field("photo", "file", "optional"), field("label", "text", "deep")])!;
    expect(loose.anchor.key).toBe("label");
    expect(loose.core.map((f) => f.key)).toEqual(["label"]);
    expect(loose.rest).toEqual([]);
    expect(rowsPlan([field("photo", "file")])).toBeNull();
  });

  it("builds a row field by field, and a field left out goes with it as left out (TASKS-TEDI 46)", () => {
    let d = startRows(plan);
    expect(d.asking).toBe("name");
    d = fieldAnswered(d, plan, "Speckled mug");
    expect(d.asking).toBe("price");
    d = fieldAnswered(d, plan, LEFT);
    expect(d).toEqual({
      rows: [{ name: "Speckled mug", price: LEFT }],
      current: null,
      asking: null,
      editing: null,
      detailed: false,
    });
  });

  it("adds a row, gives the last one its detail, and takes a row out", () => {
    let d = fieldAnswered(fieldAnswered(startRows(plan), plan, "Mug"), plan, { amount_major: 24 });
    d = anotherRow(d, plan);
    expect(d.asking).toBe("name");
    d = fieldAnswered(fieldAnswered(d, plan, "Plate"), plan, { amount_major: 31.5 });
    expect(d.rows).toHaveLength(2);

    // Detail is for the last row: its other fields, in order.
    d = rowDetail(d, plan);
    expect([d.asking, d.editing]).toEqual(["kind", 1]);
    d = fieldAnswered(d, plan, "good");
    expect(d.asking).toBe("since");
    d = fieldAnswered(d, plan, LEFT);
    expect(d.rows[1]).toEqual({
      name: "Plate",
      price: { amount_major: 31.5 },
      kind: "good",
      since: LEFT,
    });
    expect([d.current, d.detailed]).toEqual([null, true]);

    d = withoutRow(d, plan, 0);
    expect(d.rows.map((r) => r.name)).toEqual(["Plate"]);
    // With no row left, the first one is asked for again.
    expect(withoutRow(d, plan, 0)).toEqual(startRows(plan));
  });

  it("drops a row that was started and not wanted, and keeps the finished ones", () => {
    const done = fieldAnswered(fieldAnswered(startRows(plan), plan, "Mug"), plan, LEFT);
    // Stepped out at its first field, and after its first field was answered.
    expect(withoutNewRow(anotherRow(done, plan))).toEqual(done);
    const named = fieldAnswered(anotherRow(done, plan), plan, "Plate");
    expect(withoutNewRow(named).rows).toEqual([{ name: "Mug", price: LEFT }]);
    expect(withoutNewRow(named).asking).toBeNull();
  });

  it("has no row to drop at the first one, between rows, or while one is given its detail", () => {
    const first = startRows(plan);
    expect(withoutNewRow(first)).toBe(first);
    const done = fieldAnswered(fieldAnswered(first, plan, "Mug"), plan, LEFT);
    expect(withoutNewRow(done)).toBe(done);
    const detail = rowDetail(done, plan);
    expect(withoutNewRow(detail)).toBe(detail);
  });

  it("changes nothing when a step makes no sense where the table stands", () => {
    const building = fieldAnswered(startRows(plan), plan, "Mug"); // price is being asked
    expect(anotherRow(building, plan)).toBe(building);
    expect(rowDetail(building, plan)).toBe(building);
    expect(withoutRow(building, plan, 0)).toBe(building);
    const done = fieldAnswered(building, plan, LEFT);
    expect(fieldAnswered(done, plan, "stray")).toBe(done);
    expect(withoutRow(done, plan, 5)).toBe(done);
  });

  it("lists what a row left out, and asks one of them again without the rest (TASKS-TEDI 46)", () => {
    let d = fieldAnswered(fieldAnswered(startRows(plan), plan, "Mug"), plan, LEFT);
    d = fieldAnswered(fieldAnswered(anotherRow(d, plan), plan, "Plate"), plan, gapCell("unknown"));
    expect(d.rows.map((r) => rowGaps(FIELDS, r).map((g) => [g.field.key, g.gap]))).toEqual([
      [["price", "skipped"]],
      [["price", "unknown"]],
    ]);
    const again = askAgain(d, 0, "price");
    expect([again.asking, again.editing]).toEqual(["price", 0]);
    const done = fieldAnswered(again, plan, { amount_major: 24 });
    expect(done.rows[0]).toEqual({ name: "Mug", price: { amount_major: 24 } });
    expect([done.current, done.asking, done.detailed]).toEqual([null, null, false]);
    expect(rowGaps(FIELDS, done.rows[0]!)).toEqual([]);
    // Fails: no such row, or a field is being asked already.
    expect(askAgain(d, 5, "price")).toBe(d);
    expect(askAgain(again, 1, "price")).toBe(again);
  });

  it("is no row when its first field was left out", () => {
    expect(fieldAnswered(fieldAnswered(startRows(plan), plan, LEFT), plan, 3).rows).toEqual([]);
  });

  it("holds no more rows than the form's table", () => {
    let d = startRows(plan);
    for (let i = 0; i < ROWS_MAX; i++) {
      if (i > 0) d = anotherRow(d, plan);
      d = fieldAnswered(fieldAnswered(d, plan, `Item ${i}`), plan, LEFT);
    }
    expect(d.rows).toHaveLength(ROWS_MAX);
    expect(anotherRow(d, plan)).toBe(d);
  });

  it("says a row in words: a code by its label, money and figures as the screen formats them", () => {
    expect(
      rowWords(
        FIELDS,
        { name: "Plate", price: { amount_major: 31.5 }, kind: "good", since: "2021" },
        SAY,
      ),
    ).toEqual(["Plate", "EUR 31.50", "A product", "2021"]);
    expect(
      rowWords(
        [field("vegan", "boolean"), field("sizes", "number")],
        { vegan: false, sizes: 3 },
        SAY,
      ),
    ).toEqual(["No", "3"]);
    expect(
      rowWords(
        [
          field("tags", "multi_select", "core", [
            ["a", "Glazed"],
            ["b", "Matte"],
          ]),
        ],
        { tags: ["a", "b"] },
        SAY,
      ),
    ).toEqual(["Glazed, Matte"]);
  });
});

describe("asking for the interview in words", () => {
  it("starts it for a plain request", () => {
    for (const said of [
      "do the interview with me",
      "Let's do the interview",
      "start the interview",
      "Please continue my interview here",
      "Can you do the interview with me?",
      "could we start the interview now",
      "I'd like to do the interview with you",
      "I want to finish the interview",
      "interview me",
      "Ask me the questions",
      "ok, let’s do the interview",
    ]) {
      expect(asksForInterview(said), said).toBe(true);
    }
  });

  it("leaves a question about the interview, or a request for another time or place, to Lex", () => {
    for (const said of [
      "How do I do the interview?",
      "how long does the interview take",
      "Where is the interview?",
      "What is the interview for?",
      "Do I have to do the interview?",
      "Should I start the interview now?",
      "Can we do the interview later?",
      "start the interview on the form",
      "I did the interview yesterday",
      "what did I say in the interview",
      "",
      `do the interview ${"and tell me everything about my margins ".repeat(4)}`,
    ]) {
      expect(asksForInterview(said), said).toBe(false);
    }
  });
});
