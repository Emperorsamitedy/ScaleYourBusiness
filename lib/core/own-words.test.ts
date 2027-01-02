// The one reader of an answer in the owner's own words (data-model §3.4), over
// the shapes its readers hold their facts in. Each rule passes and fails once.

import { describe, expect, it } from "vitest";
import type { FactLike } from "./own-words";
import {
  answerWithWords,
  bareOther,
  besideWhich,
  isOwnersKind,
  kindFor,
  kindsFor,
  nearestKey,
  nearestNote,
  readNearestNote,
  saidBeside,
  saidFor,
  standsBeside,
  twinKey,
  withSaid,
  withWords,
  wordsFor,
} from "./own-words";

const TYPE = "identity.business_type";
const SELLS = "identity.sells";
const own = (label_raw: string) => ({ code: "other", label_raw });
const said = (value: unknown): FactLike => ({
  value,
  status: "answered",
  source: { kind: "owner_input" },
});
const near = (value: unknown, words: string, says: "same_kind" | "loosely" = "same_kind") => ({
  value,
  status: "inferred",
  source: { kind: "inferred", derived_from: [TYPE], method: "m" },
  note: nearestNote(says, words),
});

describe("wordsFor", () => {
  it("gives the words, from every shape a reader holds", () => {
    const fact = said(own("mobile dog grooming"));
    const words = "mobile dog grooming";
    expect(wordsFor(TYPE, new Map([[TYPE, fact]]))).toBe(words);
    expect(wordsFor(TYPE, { [TYPE]: fact })).toBe(words);
    expect(wordsFor(TYPE, [{ ...fact, field_key: TYPE }])).toBe(words);
    expect(wordsFor(TYPE, [{ ...fact, key: TYPE }])).toBe(words);
    expect(wordsFor(TYPE, (key) => (key === TYPE ? fact : undefined))).toBe(words);
    expect(wordsFor(TYPE, { [TYPE]: { value: own("mobile dog grooming") } })).toBe(words);
  });

  it("gives none for an option, a gap or nothing on record", () => {
    expect(wordsFor(TYPE, { [TYPE]: said({ code: "salon_beauty" }) })).toBeNull();
    expect(wordsFor(TYPE, { [TYPE]: said("salon_beauty") })).toBeNull();
    expect(wordsFor(TYPE, { [TYPE]: { value: own("x"), status: "superseded" } })).toBeNull();
    expect(wordsFor(TYPE, { [TYPE]: { value: null, status: "unknown" } })).toBeNull();
    expect(wordsFor(TYPE, {})).toBeNull();
  });

  it("reads an old twin while its choice is a bare other, and not after", () => {
    const twin = { [twinKey(TYPE)]: said("mobile dog grooming") };
    expect(wordsFor(TYPE, { ...twin, [TYPE]: said({ code: "other" }) })).toBe(
      "mobile dog grooming",
    );
    expect(
      wordsFor(SELLS, { [SELLS]: said(["services", "other"]), [twinKey(SELLS)]: said("x y") }),
    ).toBe("x y");
    // The choice moved on, or has words of its own: the twin is no longer read.
    expect(wordsFor(TYPE, { ...twin, [TYPE]: said({ code: "restaurant" }) })).toBeNull();
    expect(wordsFor(TYPE, { ...twin, [TYPE]: said(own("a kennel")) })).toBe("a kennel");
    expect(
      wordsFor(TYPE, {
        [TYPE]: said({ code: "other" }),
        [twinKey(TYPE)]: { value: null, status: "not_applicable" },
      }),
    ).toBeNull();
  });
});

describe("kindFor", () => {
  it("says an option is stated", () => {
    expect(kindFor(TYPE, { [TYPE]: said({ code: "salon_beauty" }) })).toEqual({
      code: "salon_beauty",
      basis: "stated",
      words: null,
      near: null,
    });
  });

  it("says what was only worked out from the words, and how near", () => {
    const facts = {
      [TYPE]: said(own("mobile dog grooming")),
      [nearestKey(TYPE)]: near({ code: "salon_beauty" }, "mobile dog grooming", "loosely"),
    };
    const kind = kindFor(TYPE, facts);
    expect(kind).toEqual({
      code: "salon_beauty",
      basis: "nearest",
      words: "mobile dog grooming",
      near: "loosely",
    });
    expect(isOwnersKind(kind)).toBe(false);
  });

  it("says confirmed once the owner said yes, in any of the ways a yes is kept", () => {
    const beside = (source: unknown, status = "answered") => ({
      [TYPE]: said(own("mobile dog grooming")),
      [nearestKey(TYPE)]: {
        ...near({ code: "salon_beauty" }, "mobile dog grooming"),
        ...{ source, status },
      },
    });
    const yes = { kind: "inferred", derived_from: [TYPE], method: "m", confirmed: true };
    for (const facts of [
      beside({ kind: "owner_input" }),
      beside({ kind: "conversation", utterance_id: "u" }),
      beside(yes, "inferred"),
    ]) {
      const kind = kindFor(TYPE, facts);
      expect(kind?.basis).toBe("confirmed");
      expect(isOwnersKind(kind)).toBe(true);
    }
  });

  it("gives nothing for a bare other, for none near, and for one the owner took away", () => {
    expect(kindFor(TYPE, { [TYPE]: said({ code: "other" }) })).toBeNull();
    expect(kindFor(TYPE, { [TYPE]: said(own("space rocks")) })).toBeNull();
    expect(
      kindFor(TYPE, {
        [TYPE]: said(own("space rocks")),
        [nearestKey(TYPE)]: {
          ...{ value: null, status: "not_applicable", source: { kind: "owner_input" } },
          note: nearestNote("none", "space rocks"),
        },
      }),
    ).toBeNull();
    expect(isOwnersKind(null)).toBe(false);
  });

  it("ignores a nearest left from other words, or beside an option", () => {
    const beside = { [nearestKey(TYPE)]: near({ code: "salon_beauty" }, "mobile dog grooming") };
    expect(kindFor(TYPE, { ...beside, [TYPE]: said(own("a ferry")) })).toBeNull();
    expect(kindFor(TYPE, { ...beside, [TYPE]: said({ code: "restaurant" }) })?.code).toBe(
      "restaurant",
    );
  });
});

describe("kindsFor a list", () => {
  it("gives what was ticked, then what the words are nearest to, each once", () => {
    const facts = {
      [SELLS]: said([{ code: "services" }, own("dog walking and leads")]),
      [nearestKey(SELLS)]: near(["services", "physical_products"], "dog walking and leads"),
    };
    expect(kindsFor(SELLS, facts).map((k) => [k.code, k.basis])).toEqual([
      ["services", "stated"],
      ["physical_products", "nearest"],
    ]);
  });

  it("gives none for an empty list", () => {
    expect(kindsFor(SELLS, { [SELLS]: said([]) })).toEqual([]);
  });
});

describe("the records beside an answer", () => {
  it("puts an old twin's words where they are kept now", () => {
    expect(
      answerWithWords(SELLS, {
        [SELLS]: said(["services", "other"]),
        [twinKey(SELLS)]: said("hay"),
      }),
    ).toEqual(["services", own("hay")]);
    expect(withWords({ code: "other" }, "hay")).toEqual(own("hay"));
    // Nothing to put in: the answer as it is.
    expect(answerWithWords(TYPE, { [TYPE]: said({ code: "restaurant" }) })).toEqual({
      code: "restaurant",
    });
  });

  it("knows a bare other from one with words", () => {
    expect(bareOther({ code: "other" })).toBe(true);
    expect(bareOther(["services", "other"])).toBe(true);
    expect(bareOther(own("hay"))).toBe(false);
    expect(bareOther(["services"])).toBe(false);
  });

  it("tells a record beside another from a fact of its own", () => {
    const holds = (key: string) => key === TYPE;
    expect(standsBeside(nearestKey(TYPE), () => false)).toBe(true);
    expect(standsBeside(twinKey(TYPE), holds)).toBe(true);
    expect(standsBeside(twinKey("a.b"), holds)).toBe(false);
    expect(standsBeside(TYPE, holds)).toBe(false);
    expect(besideWhich(nearestKey(TYPE))).toBe(TYPE);
    expect(besideWhich(TYPE)).toBeNull();
  });

  it("reads back the note it wrote, and no other", () => {
    for (const says of ["same_kind", "loosely", "owner", "none"] as const) {
      expect(readNearestNote(nearestNote(says, "a: b"))).toEqual({ says, words: "a: b" });
    }
    expect(readNearestNote("roughly")).toBeNull();
    expect(readNearestNote(null)).toBeNull();
  });
});

describe("what was typed beside an option", () => {
  it("is kept in the note whatever it says, and read back whole", () => {
    for (const words of [
      "only in summer",
      'she said "no"; in the owner\'s words: "x"',
      "\\ back",
    ]) {
      expect(saidBeside(withSaid("read from “x”", words))).toEqual({
        said: words,
        note: "read from “x”",
      });
      expect(saidBeside(withSaid(null, words))).toEqual({ said: words, note: null });
    }
    const fact = { ...said({ code: "yes" }), note: withSaid(null, "only in summer") };
    expect(saidFor("a.b", { "a.b": fact })).toBe("only in summer");
  });

  it("isn't there when nothing was, and another note is left alone", () => {
    expect(withSaid(null, null)).toBeNull();
    expect(withSaid("a note", null)).toBe("a note");
    expect(saidBeside("a note")).toEqual({ said: null, note: "a note" });
    expect(saidBeside(undefined)).toEqual({ said: null, note: null });
    expect(saidFor("a.b", { "a.b": said({ code: "yes" }) })).toBeNull();
  });
});
