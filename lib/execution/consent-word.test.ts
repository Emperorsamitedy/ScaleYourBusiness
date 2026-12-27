import { describe, expect, it } from "vitest";
import { LOCALES } from "../i18n/locales";
import { CONSENT_WORD, consentWord, consentWordMatches } from "./consent-word";
import { phraseHash } from "./meta-login";

describe("the word that gives write access", () => {
  it("is one word in every language, and the word shown is accepted", () => {
    for (const locale of LOCALES) {
      const word = consentWord(locale);
      expect(word).toMatch(/^\S+$/);
      expect(consentWordMatches(word)).toBe(true);
      expect(consentWordMatches(`  ${word.toUpperCase()} `)).toBe(true);
      expect(consentWordMatches(word.normalize("NFD"))).toBe(true);
    }
    expect(consentWord("en")).toBe("allow");
  });

  it("refuses anything else", () => {
    for (const typed of ["", " ", "yes", "allo", "allow instagram posting", "allow allow"]) {
      expect(consentWordMatches(typed)).toBe(false);
    }
  });

  it("every language's word is the same confirmation to a sign-in; another word isn't", () => {
    for (const locale of LOCALES) {
      expect(phraseHash(consentWord(locale))).toBe(phraseHash(CONSENT_WORD));
    }
    expect(phraseHash("yes")).not.toBe(phraseHash(CONSENT_WORD));
  });
});
