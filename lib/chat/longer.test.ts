import { describe, expect, it } from "vitest";
import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { questionBefore, saysLonger } from "./longer";

const owner = (text: string, intent = "ask") => ({ role: "owner" as const, text, intent });
const lex = { role: "system" as const, text: "Short.", intent: null };

describe("the longer version (TASKS-TEDI 109)", () => {
  it("is the button's own words, in every language", () => {
    for (const l of LOCALES) expect(saysLonger(trFor(l, "chat")("longer"))).toBe(true);
    expect(saysLonger(" longer version. ")).toBe(true);
  });
  it("is nothing else that names a version", () => {
    expect(saysLonger("Write a longer version of the post")).toBe(false);
    expect(saysLonger("")).toBe(false);
  });
  it("is about the last question, pressed once or twice", () => {
    const asked = [owner("How did last week go?"), lex];
    expect(questionBefore(asked)).toBe("How did last week go?");
    expect(questionBefore([...asked, owner("Longer version"), lex])).toBe("How did last week go?");
  });
  it("is of no request, and of nothing in an empty thread", () => {
    expect(questionBefore([owner("How was it?"), lex, owner("Pause the ad", "request"), lex])).toBe(
      null,
    );
    expect(questionBefore([])).toBe(null);
  });
});
