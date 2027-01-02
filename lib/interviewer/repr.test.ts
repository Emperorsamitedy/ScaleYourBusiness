// What the interviewer is shown of an answer: the person's words in full, and
// whose reading the nearest option is.

import { describe, expect, it } from "vitest";
import { MAX_OWN_WORDS } from "../core/enum-value";
import { nearestNote } from "../core/own-words";
import { ASKED_CHARS, answerRepr } from "./repr";

const KEY = "identity.business_type";
const own = (label_raw: string) => ({ code: "other", label_raw });

describe("an answer as the interviewer is shown it", () => {
  it("keeps own words whole, quoted, with the nearest as ScaleX's reading", () => {
    const words =
      "mobile dog grooming with two vans, mostly nervous and older dogs, by appointment";
    const facts = {
      [KEY]: { value: own(words) },
      [`${KEY}_nearest`]: {
        value: { code: "salon_beauty" },
        source: { kind: "inferred" },
        note: nearestNote("same_kind", words),
      },
    };
    const said = answerRepr(KEY, own(words), facts);
    expect(said).toContain(`"${words}"`);
    expect(said).toContain("as ScaleX reads it: salon_beauty");
    expect(answerRepr(KEY, own("a".repeat(MAX_OWN_WORDS)))).toContain("a".repeat(MAX_OWN_WORDS));
  });

  it("leaves out a nearest read from other words", () => {
    const facts = {
      [KEY]: { value: own("dog hotel") },
      [`${KEY}_nearest`]: {
        value: { code: "salon_beauty" },
        note: nearestNote("same_kind", "dog grooming"),
      },
    };
    expect(answerRepr(KEY, own("dog hotel"), facts)).not.toContain("salon");
  });

  it("shows a text up to its limit, and everything else short", () => {
    expect(answerRepr("identity.description", "We wash dogs.")).toBe('"We wash dogs."');
    expect(answerRepr("identity.description", "x".repeat(900)).length).toBeLessThan(310);
    expect(answerRepr("identity.stage", { code: "established" })).toBe('{"code":"established"}');
    const list = { entity_ids: Array(9).fill("x".repeat(36)) };
    expect(answerRepr("offers", list).length).toBe(80);
    expect(answerRepr("offers", list, { offers: { value: list } }, ASKED_CHARS).length).toBe(160);
  });
});
