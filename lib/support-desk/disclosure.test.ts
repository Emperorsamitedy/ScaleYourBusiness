// Rule 20: a reply the assistant drafted always says so, in the language the
// business's customers read.

import { describe, expect, it } from "vitest";
import { LOCALES } from "../i18n/locales";
import { replyDisclosure } from "./disclosure";
import { textToSend } from "./replies";

/** "Automatic" in each language: the word that says a machine wrote it. */
const AUTOMATIC: Record<(typeof LOCALES)[number], string> = {
  en: "automated assistant",
  "es-ES": "asistente automático",
  "de-DE": "automatischen Assistenten",
  "fr-FR": "assistant automatique",
  "hu-HU": "automatikus asszisztens",
  "ru-RU": "автоматический помощник",
  "zh-Hans": "自动助手",
};

describe("the reply's disclosure", () => {
  it("says an assistant drafted it and names the business, in each of the seven languages", () => {
    const lines = LOCALES.map((l) => replyDisclosure("Fernhill", l));
    expect(new Set(lines).size).toBe(LOCALES.length);
    for (const [i, l] of LOCALES.entries()) {
      expect(lines[i], l).toContain(AUTOMATIC[l]);
      expect(lines[i], l).toContain("Fernhill");
    }
  });

  it("ends every drafted reply, and is not on one the owner wrote", () => {
    for (const l of LOCALES) {
      expect(textToSend("Text.", true, "Fernhill", l), l).toBe(
        `Text.\n\n--\n${replyDisclosure("Fernhill", l)}`,
      );
      expect(textToSend("Text.", false, "Fernhill", l), l).toBe("Text.");
    }
  });
});
